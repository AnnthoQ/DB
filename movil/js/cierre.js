/**
 * ATH Caja - Cierre del turno: el borrador compartido y el cierre con su reporte.
 *
 * Cada campo se guarda solo y por separado (gana el último). Lo que no se pudo enviar queda en una cola en este
 * equipo (sobrevive a recargas y cortes) y nunca se pisa el campo que se está escribiendo.
 */
(() => {
  'use strict';

  const CAJA = globalThis.CAJA;
  const { h, sol, aviso, fallo, ocupado, guardado, esperar } = CAJA;

  const CAMPOS = [
    ['turno', 'Turno', 'turno'], ['operador', 'Operador', 'texto'],
    ['color', 'Color S/', 'monto'], ['a3', 'A3 S/', 'monto'],
    ['scan', 'Scan S/', 'monto'], ['espiral', 'Espiral S/', 'monto'],
    ['yape_plin', 'Yape / Plin S/', 'monto'], ['n_op', 'N° de operaciones', 'texto'],
    ['total_manual', 'Total en efectivo S/', 'monto'],
  ];
  const TURNOS = ['Mañana', 'Tarde'];
  const COLA = 'borradorCola'; // la misma de la caja anterior
  const ORIGEN = crypto.randomUUID ? crypto.randomUUID() : String(Math.random()).slice(2); // para no hacer caso al propio eco
  const ESTADOS = {
    guardando: ['Guardando…', ''], ok: ['Guardado', 'ok'], sinred: ['Sin conexión: se guardará al volver', 'warn'],
    error: ['Un campo no se guardó', 'warn'], remoto: ['Cambiado en otro equipo', 'azul'],
  };

  const campo = {}; // nombre → input o select
  const relojes = {}; // campos que se están escribiendo
  const llegado = {}; // valores de otro equipo que llegaron con el campo en uso
  let cola = {};
  let enviando = false;
  let cerrando = false;
  let ui = null;
  let relojEstado = null;

  const vacio = (k) => (k === 'turno' ? TURNOS[0] : '');
  const pendiente = () => enviando || Object.keys(relojes).length > 0 || Object.keys(cola).length > 0;

  function estado(cual) {
    if (!ui) return;
    clearTimeout(relojEstado);
    ui.estado.hidden = false;
    ui.estado.textContent = ESTADOS[cual][0];
    ui.estado.className = 'chip estado ' + ESTADOS[cual][1];
    if (cual === 'remoto') relojEstado = setTimeout(() => estado(pendiente() ? 'guardando' : 'ok'), 2500);
  }

  // ───────────────────────── Borrador ─────────────────────────

  function poner(k, valor, resaltar) {
    const el = campo[k];
    const v = valor == null || valor === '' ? vacio(k) : String(valor);
    if (el === document.activeElement) {
      llegado[k] = v;
      return;
    }
    delete llegado[k];
    if (el.value === v) return;
    el.value = v;
    if (!resaltar) return;
    el.classList.remove('remoto');
    void el.offsetWidth; // vuelve a empezar la animación
    el.classList.add('remoto');
  }
  /** Lo que tiene cambios locales pendientes no se pisa: se guardará encima. */
  function aplicar(datos, resaltar) {
    for (const [k] of CAMPOS) if (!(k in cola) && !(k in relojes)) poner(k, datos[k], resaltar);
  }

  async function cargar() {
    if (!ui) return;
    const datos = await CAJA.datos.borrador();
    if (datos) aplicar(datos, false);
    if (Object.keys(cola).length) enviar();
    else if (!enviando) estado('ok');
  }

  /** Cambio que llega en tiempo real. */
  function deOtro(fila) {
    if (!ui || !fila || fila.origen === ORIGEN) return;
    const datos = typeof fila.datos === 'string' ? JSON.parse(fila.datos) : fila.datos || {};
    if (fila.origen == null && !Object.keys(datos).length) {
      // Se cerró la caja en otro equipo: lo que faltaba enviar de aquí ya no pertenece a este turno.
      vaciar();
      return;
    }
    aplicar(datos, true);
    estado(pendiente() ? 'guardando' : 'remoto');
  }

  const guardarCola = () => guardado.set(COLA, cola);

  async function enviar() {
    if (enviando || cerrando || !Object.keys(cola).length) return;
    enviando = true;
    estado('guardando');
    let mal = false;
    try {
      while (Object.keys(cola).length) {
        const [k, v] = Object.entries(cola)[0];
        try {
          await CAJA.datos.borradorSet(k, v, ORIGEN);
        } catch (e) {
          if (e.red || e.estado === 401) return estado('sinred');
          mal = true;
          aviso('No se pudo guardar «' + CAMPOS.find((c) => c[0] === k)[1] + '»: ' + e.message, { error: true });
        }
        if (cola[k] === v) delete cola[k]; // si cambió mientras se enviaba, va en la siguiente vuelta
        guardarCola();
        if (cerrando) return undefined;
      }
      estado(mal ? 'error' : 'ok');
    } finally {
      enviando = false;
    }
    return undefined;
  }

  function encolar(k) {
    clearTimeout(relojes[k]);
    delete relojes[k];
    cola[k] = campo[k].value.trim();
    guardarCola();
    enviar();
  }

  function vaciar() {
    for (const [k] of CAMPOS) {
      clearTimeout(relojes[k]);
      delete relojes[k];
      delete llegado[k];
      if (campo[k]) campo[k].value = vacio(k);
    }
    cola = {};
    guardarCola();
    estado('ok');
  }

  addEventListener('online', enviar);
  setInterval(enviar, 15000);

  // ───────────────────────── Cerrar ─────────────────────────

  function leer() {
    const monto = (k) => (campo[k].value === '' ? null : parseFloat(campo[k].value));
    return {
      turno: campo.turno.value, operador: campo.operador.value.trim(), color: monto('color'), a3: monto('a3'), scan: monto('scan'), espiral: monto('espiral'),
      impresion: null, yape_plin: monto('yape_plin'), n_op: campo.n_op.value.trim(), total_manual: monto('total_manual'),
    };
  }

  const dato = (nombre, valor) => [h('dt', { text: nombre }), h('dd', { text: valor })];

  async function cerrar() {
    const lineas = CAJA.orden.lineas.slice();
    if (!lineas.length) return aviso('No hay ventas registradas en este turno.', { error: true });
    try {
      CAJA.reporte.medidas(CAJA.reporte.cfg);
    } catch (e) {
      return aviso(e.message + ' Corrígelo en Ajustes.', { error: true });
    }
    for (const [k, nombre] of CAMPOS) if (campo[k].validity && !campo[k].validity.valid) return aviso('Revisa «' + nombre + '»: no es un monto válido.', { error: true });
    const f = leer();
    const c = (v) => (v == null ? '—' : sol(CAJA.cts(v)));
    const seguro = await CAJA.preguntar('¿Cerrar la caja?', [
      h('dl', { class: 'datos' }, dato('Turno', f.turno + (f.operador ? ' · ' + f.operador : '')), dato('Librería', sol(CAJA.orden.total())),
        dato('Color', c(f.color)), dato('A3', c(f.a3)), dato('Scan', c(f.scan)), dato('Espiral', c(f.espiral)), dato('Yape / Plin', c(f.yape_plin)), dato('Operaciones', f.n_op || '—'), dato('Efectivo', c(f.total_manual))),
      f.total_manual == null && f.yape_plin == null ? h('p', { class: 'nota mal', text: 'Falta el efectivo y el Yape: así el cierre no contará en las estadísticas.' }) : null,
      'Son ' + CAJA.plural(lineas.length, 'producto', 'productos') + '. La orden quedará vacía y saldrá el reporte en PDF.',
    ], 'Cerrar caja', { peligro: true });
    if (!seguro) return undefined;

    // Se espera al envío en curso: ningún valor viejo puede reaparecer después del cierre.
    cerrando = true;
    let items;
    try {
      for (let i = 0; enviando && i < 60; i++) await esperar(100);
      items = await cerrarEnLaBase(f, lineas);
      if (!items) return undefined;
      vaciar();
    } catch (e) {
      return fallo(e);
    } finally {
      cerrando = false;
      enviar();
    }

    let pdf = null;
    const nombre = CAJA.reporte.nombre();
    try {
      pdf = CAJA.reporte.hacer({ items, cierre: f, dia: CAJA.fecha.hoy(), catalogo: CAJA.orden.catalogo, cfg: CAJA.reporte.cfg });
      CAJA.bajarArchivo(pdf, nombre);
    } catch (e) {
      aviso('La caja se cerró, pero falló el reporte: ' + e.message, { error: true });
    }
    await CAJA.orden.animarCierre(f.turno);
    if (pdf) CAJA.dialogo({ titulo: 'Caja cerrada', contenido: [h('p', { text: 'El reporte se guardó en Descargas como ' + nombre + '.' }), CAJA.salida.botones(pdf, nombre)], botones: [{ texto: 'Listo', principal: true }] });
    return undefined;
  }

  /** Cierra y devuelve los productos del cierre. Si se corta la respuesta, mira en la base si llegó a cerrarse. */
  async function cerrarEnLaBase(f, lineas) {
    try {
      return (await CAJA.datos.cerrar(f)).items;
    } catch (e) {
      if (!e.red) throw e;
      aviso('Se cortó la conexión. Comprobando si la caja se cerró…');
      for (let i = 0; i < 6; i++) {
        await esperar(1500);
        let queda;
        try {
          queda = await CAJA.datos.orden();
        } catch (e2) {
          continue;
        }
        if (queda.length) throw new Error('No se cerró: la orden sigue abierta. Intenta de nuevo.');
        return lineas.map((i) => ({ producto_id: i.producto_id, nombre: i.nombre, cantidad: i.cantidad, subtotal: Math.round(i.cantidad * CAJA.cts(i.precio_unitario)) / 100 }));
      }
      throw new Error('No se sabe si la caja se cerró. Cuando vuelva el internet, mira la orden: si está vacía, se cerró.');
    }
  }

  // ───────────────────────── Pantalla ─────────────────────────

  function montar() {
    ui = {};
    ui.estado = h('span', { class: 'chip estado', role: 'status', hidden: true });
    ui.libreria = h('b', { text: sol(0) });
    const campos = CAMPOS.map(([k, nombre, tipo]) => {
      const el = (campo[k] = tipo === 'turno' ? h('select', {}, TURNOS.map((t) => h('option', { text: t }))) : h('input', tipo === 'monto' ? { type: 'number', step: '0.01', min: 0, inputmode: 'decimal', placeholder: '0.00' } : { type: 'text', maxlength: 60, autocomplete: 'off' }));
      el.addEventListener('input', () => {
        estado('guardando');
        clearTimeout(relojes[k]);
        relojes[k] = setTimeout(() => encolar(k), 600);
      });
      el.addEventListener('change', () => encolar(k)); // al salir del campo se guarda en el acto
      el.addEventListener('blur', () => {
        // Si no se tocó, se muestra lo que llegó de otro equipo mientras estaba en uso.
        if (!(k in llegado) || k in relojes || k in cola) return;
        const v = llegado[k];
        delete llegado[k];
        poner(k, v, true);
      });
      if (tipo === 'monto') el.addEventListener('wheel', () => el.blur(), { passive: true }); // la rueda no cambia montos
      return h('label', { class: 'campo' + (k === 'total_manual' ? ' ancho' : '') }, h('span', { text: nombre }), el);
    });
    const boton = h('button', { class: 'primary peligro ancho', type: 'button', text: 'Cerrar caja' });
    boton.addEventListener('click', () => ocupado(boton, cerrar));
    return h('section', { class: 'col cierre', 'aria-label': 'Cierre del turno' },
      h('header', { class: 'col-hd' }, h('h2', { text: 'Cierre del turno' }), h('span', { class: 'grow' }), ui.estado),
      h('div', { class: 'campos' }, h('div', { class: 'deuna ancho' }, h('span', { text: 'Librería (orden actual)' }), ui.libreria), campos, boton));
  }

  CAJA.cierre = {
    montar, cargar, deOtro, leer,
    async empezar() {
      cola = (await guardado.get(COLA)) || {};
    },
    libreria(c) {
      if (ui) ui.libreria.textContent = sol(c);
    },
    parar() {
      ui = null;
    },
  };
})();
