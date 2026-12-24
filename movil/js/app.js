/**
 * ATH Caja - Arranque: tema, entrada con código, columna lateral con las pantallas y conexión en tiempo real.
 *
 * Dentro de WhatsApp la abre src/caja.js en un marco: esta página avisa al cerrar y recibe «mostrar», «ocultar» y
 * el tema de WhatsApp. No se fía de nada más que venga de fuera (la página de alrededor no es nuestra).
 */
(() => {
  'use strict';

  const CAJA = globalThis.CAJA;
  const { h, icono, marca, guardado, datos } = CAJA;
  const raiz = document.getElementById('raiz');
  const WHATSAPP = 'https://web.whatsapp.com';

  let vista = null; // nombre de la pantalla abierta
  let rol = null;
  let shell = null;
  let visible = true;

  // ───────────────────────── Tema ─────────────────────────

  const TEMAS = ['oscuro', 'claro', 'auto'];
  const sistema = matchMedia('(prefers-color-scheme: dark)');
  let temaFuera = new URLSearchParams(location.search).get('tema'); // 'dark' | 'light': el de WhatsApp
  CAJA.tema = {
    preferencia: 'oscuro',
    aplicar() {
      const p = CAJA.tema.preferencia;
      const oscuro = p === 'auto' ? (temaFuera ? temaFuera === 'dark' : sistema.matches) : p === 'oscuro';
      document.documentElement.dataset.theme = oscuro ? 'dark' : 'light';
      document.querySelector('meta[name="theme-color"]').content = oscuro ? '#1c1c1e' : '#f5f5f7';
    },
    elegir(v) {
      CAJA.tema.preferencia = v;
      CAJA.tema.aplicar();
      guardado.set('wai_theme', v); // la misma preferencia de los paneles de ATH PRINT
    },
    async cargar() {
      const v = await guardado.get('wai_theme');
      if (TEMAS.includes(v)) CAJA.tema.preferencia = v;
      else if (!CAJA.ext) CAJA.tema.preferencia = ((await guardado.get('cfg')) || {}).tema === 'claro' ? 'claro' : 'oscuro'; // caja anterior
      CAJA.tema.aplicar();
    },
  };
  sistema.addEventListener('change', CAJA.tema.aplicar);

  // ───────────────────────── Dentro de WhatsApp ─────────────────────────

  const avisarFuera = (que) => CAJA.dentro && window.parent.postMessage({ athCaja: que }, WHATSAPP);
  const cerrarPanel = () => avisarFuera('cerrar');

  addEventListener('message', (e) => {
    if (!CAJA.dentro || e.source !== window.parent || !e.data) return;
    const { athCaja: que, tema } = e.data;
    if (tema === 'dark' || tema === 'light') {
      temaFuera = tema;
      CAJA.tema.cargar();
    }
    if (que === 'ocultar') {
      visible = false;
      if (vista && CAJA.vistas[vista].ocultar) CAJA.vistas[vista].ocultar();
    } else if (que === 'mostrar' && !visible) {
      visible = true;
      if (!shell) return;
      CAJA.orden.refrescar();
      CAJA.vistas[vista].mostrar();
    }
  });

  addEventListener('keydown', (e) => {
    const limpio = !e.ctrlKey && !e.metaKey && !e.shiftKey;
    // Los atajos de los paneles también valen con la caja abierta.
    const atajo = CAJA.dentro && e.altKey && limpio && { KeyC: 'alternar', KeyP: 'fotos', KeyD: 'documentos' }[e.code];
    if (atajo) {
      e.preventDefault();
      avisarFuera(atajo);
    } else if (e.key === 'Escape' && limpio && !e.altKey) {
      if (CAJA.hayDialogo()) CAJA.cerrarDialogo();
      else if (e.target.type === 'search' && e.target.value) return; // Esc borra primero lo buscado
      else if (CAJA.dentro) cerrarPanel();
      else return;
      e.preventDefault();
    }
  });

  const botonCerrar = () => (CAJA.dentro ? h('button', { class: 'round x', type: 'button', title: 'Volver a WhatsApp (Esc)', 'aria-label': 'Volver a WhatsApp', onclick: cerrarPanel }, icono('cerrar', 15)) : null);

  // ───────────────────────── Entrada ─────────────────────────

  function entrada(mensaje) {
    parar();
    const codigo = h('input', { type: 'text', autocomplete: 'username', autocapitalize: 'off', spellcheck: 'false', required: true });
    const clave = h('input', { type: 'password', autocomplete: 'current-password', required: true });
    const error = h('p', { class: 'nota mal', role: 'alert', hidden: !mensaje, text: mensaje || '' });
    const boton = h('button', { class: 'primary', type: 'submit', text: 'Entrar' });
    const form = h('form', { class: 'card entrada' }, marca(), h('h1', { text: 'Librería SENATI' }), h('label', { class: 'campo' }, h('span', { text: 'Código' }), codigo), h('label', { class: 'campo' }, h('span', { text: 'Contraseña' }), clave), error, boton);
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      // Con el botón bloqueado, varios toques seguidos no mandan varias entradas.
      CAJA.ocupado(boton, async () => {
        boton.textContent = 'Entrando…';
        error.hidden = true;
        try {
          await datos.entrar(codigo.value, clave.value);
          clave.value = '';
          await comprobar();
        } catch (e2) {
          error.textContent = e2.message;
          error.hidden = false;
        } finally {
          boton.textContent = 'Entrar';
        }
      });
    });
    raiz.replaceChildren(h('div', { class: 'puerta' }, botonCerrar(), form));
    codigo.focus();
  }

  function espera(texto, reintentar) {
    raiz.replaceChildren(h('div', { class: 'puerta' }, botonCerrar(), h('div', { class: 'card entrada' }, marca(), h('p', { class: 'nota' + (reintentar ? '' : ' gira'), text: texto }), reintentar ? h('button', { class: 'primary', type: 'button', text: 'Intentar de nuevo', onclick: reintentar }) : null)));
  }

  /** Mira qué puede hacer la cuenta y abre la caja. */
  async function comprobar() {
    rol = await datos.rol();
    if (rol !== 'admin' && rol !== 'trabajador') {
      await datos.salir();
      throw new Error('Esta cuenta no tiene acceso a la caja.');
    }
    await montar();
  }

  // ───────────────────────── Caja abierta ─────────────────────────

  const permitidas = () => Object.entries(CAJA.vistas).filter(([, v]) => !v.admin || rol === 'admin');

  function abrir(nombre) {
    if (vista === nombre) return;
    if (vista && CAJA.vistas[vista].ocultar) CAJA.vistas[vista].ocultar();
    vista = nombre;
    CAJA.quitarAviso();
    for (const [k, el] of Object.entries(shell.vistas)) el.hidden = k !== nombre;
    for (const b of shell.nav.children) {
      if (b.dataset.vista === nombre) b.setAttribute('aria-current', 'page');
      else b.removeAttribute('aria-current');
    }
    CAJA.vistas[nombre].mostrar();
  }

  function conexion(si) {
    if (!shell) return;
    shell.red.className = 'red ' + (si ? 'ok' : 'warn');
    shell.red.textContent = si ? 'En línea' : 'Sin conexión';
  }

  async function montar() {
    await Promise.all([CAJA.reporte.cargarCfg(), CAJA.cierre.empezar()]);
    shell = { vistas: {}, red: h('span', { class: 'red', text: 'Conectando…' }) };
    const main = h('main', { class: 'main' });
    for (const [k, v] of permitidas()) {
      const el = (shell.vistas[k] = h('div', { class: 'vista v-' + k, hidden: true }));
      v.montar(el);
      main.append(el);
    }
    shell.nav = h('nav', { 'aria-label': 'Pantallas' }, permitidas().map(([k, v]) => h('button', { type: 'button', dataset: { vista: k }, onclick: () => abrir(k) }, icono(v.icono, 18), h('span', { text: v.nombre }))));
    raiz.replaceChildren(h('div', { class: 'panel' },
      h('aside', { class: 'side' }, marca(), h('div', { class: 'local' }, h('small', { text: 'Librería' }), h('b', { text: 'SENATI' })), shell.nav, h('span', { class: 'grow' }),
        CAJA.demo ? h('span', { class: 'chip warn', text: 'Modo de prueba' }) : null,
        h('div', { class: 'cuenta' }, h('div', {}, h('b', { text: datos.codigo() }), shell.red), h('button', { class: 'round', type: 'button', title: 'Salir', 'aria-label': 'Salir de la cuenta', onclick: salir }, icono('salir', 15)))),
      botonCerrar(), main));
    vista = null;
    // En la web, #estadisticas o #contometros abren esa pantalla (son las direcciones antiguas).
    const pedida = location.hash.slice(1);
    abrir(shell.vistas[pedida] ? pedida : 'caja');
    datos.escuchar({
      tabla(nombre, fila) {
        if (nombre === 'caja_items') CAJA.orden.cargarOrden().catch(() => null);
        else if (nombre === 'caja_borrador') CAJA.cierre.deOtro(fila);
      },
      // Al volver la conexión se lee todo otra vez: pudo haber cambios mientras tanto.
      conectado() {
        conexion(true);
        CAJA.orden.cargarOrden().catch(() => null);
        CAJA.cierre.cargar().catch(() => null);
      },
      cortado: () => conexion(false),
    });
    await CAJA.orden.empezar();
  }

  function parar() {
    if (!shell) return;
    if (vista && CAJA.vistas[vista].ocultar) CAJA.vistas[vista].ocultar();
    datos.dejarDeEscuchar();
    CAJA.orden.parar();
    CAJA.cierre.parar();
    CAJA.cerrarDialogo();
    shell = null;
    vista = null;
  }

  async function salir() {
    if (!(await CAJA.preguntar('¿Salir de la cuenta?', 'La orden y el cierre a medias quedan guardados para el siguiente que entre.', 'Salir'))) return;
    parar();
    await datos.salir();
    guardado.quitar('caja_catalogo');
    entrada();
  }

  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && shell && visible) CAJA.orden.refrescar();
  });

  async function arrancar() {
    await CAJA.tema.cargar();
    datos.alCerrarse(() => entrada('Tu sesión terminó. Vuelve a entrar.'));
    if (!(await datos.haySesion())) return entrada();
    espera('Abriendo la caja…');
    try {
      await comprobar();
    } catch (e) {
      if (e.red) return espera(e.message, arrancar);
      if (!e.estado || e.estado !== 401) entrada(e.message);
    }
    return undefined;
  }

  avisarFuera('lista');
  arrancar();
})();
