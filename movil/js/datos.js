/**
 * ATH Caja - Datos: Supabase sin librerías.
 *
 * Inicio de sesión (Auth), lectura y funciones de la base (PostgREST) y avisos en tiempo real (Realtime por
 * websocket). Son las mismas tablas y funciones que usaba la caja anterior: las dos pueden trabajar a la vez.
 * Todo lo demás de la caja habla sólo con CAJA.datos; en ?demo lo sustituye demo.js.
 */
(() => {
  'use strict';

  const CAJA = globalThis.CAJA;
  const { guardado } = CAJA;

  const base = document.querySelector('meta[name="ath-base"]').content;
  const SB = /SB='([^']+)'/.exec(base)[1];
  const KEY = /KEY='([^']+)'/.exec(base)[1];

  const CLAVE = 'caja_sesion';
  const CLAVE_VIEJA = 'sb-' + new URL(SB).hostname.split('.')[0] + '-auth-token'; // la de la caja anterior (web)
  const PLAZO = 20000;
  const MARGEN_S = 90; // se renueva la sesión un poco antes de que caduque

  /** red: true = no se sabe si llegó (sin conexión o el servidor no respondió); se puede reintentar. */
  class ErrorDatos extends Error {
    constructor(mensaje, { estado = 0, codigo = '', red = false } = {}) {
      super(mensaje);
      this.estado = estado;
      this.codigo = codigo;
      this.red = red;
    }
  }
  const SIN_RED = 'Sin conexión con la base. Revisa el internet e intenta de nuevo.';

  async function pedir(ruta, { metodo = 'GET', cuerpo, cabeceras = {}, credencial = KEY } = {}) {
    const corte = new AbortController();
    const reloj = setTimeout(() => corte.abort(), PLAZO);
    let r;
    let texto;
    try {
      r = await fetch(SB + ruta, {
        method: metodo,
        headers: Object.assign({ apikey: KEY, Authorization: 'Bearer ' + credencial }, cuerpo === undefined ? {} : { 'Content-Type': 'application/json' }, cabeceras),
        body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo),
        signal: corte.signal,
        cache: 'no-store',
      });
      texto = await r.text();
    } catch (e) {
      throw new ErrorDatos(SIN_RED, { red: true });
    } finally {
      clearTimeout(reloj);
    }
    let v = null;
    try {
      v = texto ? JSON.parse(texto) : null;
    } catch (e) {
      /* una página de error del servidor, no JSON */
    }
    if (r.ok) return v;
    if (r.status >= 500 || !v) throw new ErrorDatos('El servidor no respondió bien (' + r.status + '). Intenta de nuevo.', { estado: r.status, red: true });
    throw new ErrorDatos(v.message || v.msg || v.error_description || 'Error ' + r.status, { estado: r.status, codigo: String(v.code || v.error_code || v.error || '') });
  }

  // ───────────────────────── Sesión ─────────────────────────

  let sesion = null; // { access_token, refresh_token, expires_at (s), user: { id, email } }
  let alCerrarse = null;

  const limpia = (s) => ({ access_token: s.access_token, refresh_token: s.refresh_token, expires_at: s.expires_at || Math.floor(Date.now() / 1000) + (s.expires_in || 3600), user: { id: s.user && s.user.id, email: s.user && s.user.email } });

  async function guardarSesion(s) {
    sesion = s;
    if (s) await guardado.set(CLAVE, s);
    else await guardado.quitar(CLAVE);
  }

  async function leerSesion() {
    let s = await guardado.get(CLAVE);
    if (!s && !CAJA.ext) {
      // Quien ya había entrado en la caja anterior no tiene que volver a poner su contraseña.
      s = await guardado.get(CLAVE_VIEJA);
      if (s && s.refresh_token) {
        s = limpia(s);
        await guardado.set(CLAVE, s);
        await guardado.quitar(CLAVE_VIEJA);
      }
    }
    sesion = s && s.refresh_token ? s : null;
    return sesion;
  }

  const fresca = (s) => s && s.expires_at - MARGEN_S > Date.now() / 1000;

  /** Credencial válida; la renueva si va a caducar. Sólo una pestaña la renueva a la vez (el pase se usa una vez). */
  async function credencial(forzar) {
    if (!sesion) throw new ErrorDatos('Inicia sesión para continuar.', { estado: 401 });
    if (!forzar && fresca(sesion)) return sesion.access_token;
    const usada = sesion.access_token;
    const renovar = async () => {
      const otra = await guardado.get(CLAVE); // quizá ya la renovó otra pestaña
      if (otra && otra.access_token !== usada && fresca(otra)) {
        sesion = otra;
        return;
      }
      try {
        const s = await pedir('/auth/v1/token?grant_type=refresh_token', { metodo: 'POST', cuerpo: { refresh_token: sesion.refresh_token } });
        await guardarSesion(limpia(s));
      } catch (e) {
        if (e.red) throw e;
        await guardarSesion(null);
        if (alCerrarse) alCerrarse();
        throw new ErrorDatos('Tu sesión terminó. Vuelve a entrar.', { estado: 401 });
      }
    };
    if (navigator.locks) await navigator.locks.request(CLAVE, renovar);
    else await renovar();
    tiempoReal.credencial(sesion.access_token);
    return sesion.access_token;
  }

  /** Petición con la sesión del usuario. Si la credencial caducó, la renueva y repite una vez. */
  async function con(ruta, opciones) {
    try {
      return await pedir(ruta, Object.assign({ credencial: await credencial() }, opciones));
    } catch (e) {
      if (e.estado !== 401 || !sesion) throw e;
      return pedir(ruta, Object.assign({ credencial: await credencial(true) }, opciones));
    }
  }
  const leer = (tabla, consulta) => con('/rest/v1/' + tabla + '?' + new URLSearchParams(consulta));
  const funcion = (nombre, args = {}) => con('/rest/v1/rpc/' + nombre, { metodo: 'POST', cuerpo: args });

  // ───────────────────────── Tiempo real ─────────────────────────

  const tiempoReal = (() => {
    const TEMA = 'realtime:caja';
    const TABLAS = [['*', 'caja_items'], ['UPDATE', 'caja_borrador']];
    let ws = null;
    let oyente = null; // { tabla(nombre, fila), conectado(), cortado() }
    let ref = 0;
    let latido = null;
    let espera = null;
    let intentos = 0;
    let vivo = true;

    const manda = (tema, evento, contenido) => {
      if (ws && ws.readyState === 1) ws.send(JSON.stringify({ topic: tema, event: evento, payload: contenido, ref: String(++ref), join_ref: tema === TEMA ? '1' : undefined }));
    };

    async function conectar() {
      clearTimeout(espera);
      if (!oyente) return;
      let llave;
      try {
        llave = await credencial();
      } catch (e) {
        if (e.red) reintentar();
        return;
      }
      if (!oyente) return;
      soltar();
      const este = (ws = new WebSocket(SB.replace(/^http/, 'ws') + '/realtime/v1/websocket?apikey=' + encodeURIComponent(KEY) + '&vsn=1.0.0'));
      este.onopen = () => {
        vivo = true;
        manda(TEMA, 'phx_join', { config: { broadcast: { ack: false, self: false }, presence: { key: '' }, postgres_changes: TABLAS.map(([event, table]) => ({ event, schema: 'public', table })), private: false }, access_token: llave });
        latido = setInterval(() => {
          if (!vivo) return este.close(); // el latido anterior no tuvo respuesta: la conexión está muerta
          vivo = false;
          manda('phoenix', 'heartbeat', {});
        }, 25000);
      };
      este.onmessage = (ev) => {
        let m;
        try {
          m = JSON.parse(ev.data);
        } catch (e) {
          return;
        }
        vivo = true;
        if (!oyente || este !== ws) return;
        if (m.event === 'system' && m.payload && m.payload.extension === 'postgres_changes' && m.payload.status === 'ok') {
          intentos = 0;
          oyente.conectado();
        } else if (m.topic === TEMA && m.event === 'postgres_changes' && m.payload && m.payload.data) oyente.tabla(m.payload.data.table, m.payload.data.record || null);
        else if (m.topic === TEMA && (m.event === 'phx_error' || m.event === 'phx_close')) este.close();
        else if (m.topic === TEMA && m.event === 'phx_reply' && m.payload && m.payload.status === 'error') este.close();
      };
      este.onclose = () => {
        if (este !== ws) return;
        soltar();
        if (!oyente) return;
        oyente.cortado();
        reintentar();
      };
    }

    function soltar() {
      clearInterval(latido);
      const viejo = ws;
      ws = null;
      if (viejo && viejo.readyState < 2) viejo.close();
    }
    function reintentar() {
      clearTimeout(espera);
      espera = setTimeout(conectar, Math.min(30000, 1000 * 2 ** intentos++));
    }
    addEventListener('online', () => {
      if (oyente && !ws) conectar();
    });

    return {
      escuchar(o) {
        oyente = o;
        intentos = 0;
        conectar();
      },
      dejar() {
        oyente = null;
        clearTimeout(espera);
        soltar();
      },
      credencial: (t) => manda(TEMA, 'access_token', { access_token: t }),
    };
  })();

  // ───────────────────────── Lo que usa la caja ─────────────────────────

  CAJA.ErrorDatos = ErrorDatos;
  CAJA.datos = {
    /** Entra con el código de siempre (la cuenta es <código>@inv.local). */
    async entrar(codigo, clave) {
      try {
        const s = await pedir('/auth/v1/token?grant_type=password', { metodo: 'POST', cuerpo: { email: codigo.trim() + '@inv.local', password: clave } });
        await guardarSesion(limpia(s));
      } catch (e) {
        if (e.estado === 400 || e.estado === 422) throw new ErrorDatos('Código o contraseña incorrectos.', { estado: e.estado });
        if (e.estado === 429) throw new ErrorDatos('Demasiados intentos seguidos. Espera un minuto.', { estado: 429 });
        throw e;
      }
    },
    async salir() {
      tiempoReal.dejar();
      const s = sesion;
      await guardarSesion(null);
      if (s) await pedir('/auth/v1/logout?scope=local', { metodo: 'POST', credencial: s.access_token }).catch(() => null);
    },
    haySesion: async () => !!(await leerSesion()),
    codigo: () => ((sesion && sesion.user && sesion.user.email) || '').split('@')[0],
    alCerrarse(f) {
      alCerrarse = f;
    },
    /** 'admin' | 'trabajador' | 'usuario' | null (cuenta desactivada). */
    rol: () => funcion('rol_actual'),

    productos: () => leer('productos', { select: 'id,producto,precio,pg', order: 'producto' }),
    /** Crea (sin id) o cambia un producto. Sólo administradores: lo decide la base. */
    async guardarProducto({ id, producto, precio, pg }) {
      const cuerpo = { producto, precio, pg };
      const r = await con('/rest/v1/productos' + (id ? '?id=eq.' + Number(id) : ''), { metodo: id ? 'PATCH' : 'POST', cuerpo, cabeceras: { Prefer: 'return=representation' } });
      if (!r || !r.length) throw new ErrorDatos('La base no aceptó el cambio: hace falta una cuenta de administrador.', { estado: 403 });
      return r[0];
    },

    orden: () => leer('caja_items', { select: 'id,producto_id,nombre,cantidad,precio_unitario', cierre_id: 'is.null', order: 'id' }),
    ajustar: (producto, delta) => funcion('caja_ajustar', { p_producto: producto, p_delta: delta }),
    async borrador() {
      const r = await leer('caja_borrador', { select: 'datos', id: 'eq.1' });
      return r && r[0] ? r[0].datos || {} : null;
    },
    borradorSet: (campo, valor, origen) => funcion('caja_borrador_set', { p_campo: campo, p_valor: valor, p_origen: origen }),
    /** Cierra la caja: guarda el cierre, vacía la orden y el borrador. { id, items } */
    cerrar: (p) => funcion('caja_cerrar', { p }),

    cierres: (desde, hasta) => con('/rest/v1/cierres_panel?select=*&fecha=gte.' + desde + '&fecha=lte.' + hasta + '&order=fecha,id'),
    anular: (id, motivo) => funcion('caja_cierre_anular', { p_id: id, p_motivo: motivo }),
    restaurar: (id) => funcion('caja_cierre_restaurar', { p_id: id }),

    agente: () => funcion('contometro_estado_agente'),
    solicitarLectura: () => funcion('contometro_solicitar'),
    async solicitud(id) {
      const r = await leer('contometro_solicitudes', { select: 'id,estado,resultado,error,pedido_en,resuelto_en', id: 'eq.' + id });
      if (!r || !r[0]) throw new ErrorDatos('El pedido de lectura ya no existe.');
      return r[0];
    },
    lecturas: () => leer('contometro_lecturas', { select: 'id,fecha,nota,impresoras,solicitud_id', order: 'fecha.desc', limit: '60' }),
    guardarLectura: (solicitud, nota) => funcion('contometro_guardar', { p_solicitud: solicitud, p_nota: nota }),
    borrarLectura: (id) => funcion('contometro_borrar', { p_id: id }),

    /** oyente = { tabla(nombre, fila), conectado(), cortado() } */
    escuchar: tiempoReal.escuchar,
    dejarDeEscuchar: tiempoReal.dejar,
  };
})();
