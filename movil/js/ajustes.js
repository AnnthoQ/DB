/** ATH Caja - Pantalla «Ajustes»: tema y hoja del reporte. Se guardan en este equipo. */
(() => {
  'use strict';

  const CAJA = globalThis.CAJA;
  const { h, aviso } = CAJA;
  const LADOS = [['sup', 'Superior'], ['inf', 'Inferior'], ['izq', 'Izquierdo'], ['der', 'Derecho']];

  let ui = null;

  async function cambiar(f) {
    const cfg = JSON.parse(JSON.stringify(CAJA.reporte.cfg));
    f(cfg);
    await CAJA.reporte.guardarCfg(cfg);
    comprobar();
  }

  function comprobar() {
    let mal = '';
    try {
      CAJA.reporte.medidas(CAJA.reporte.cfg);
    } catch (e) {
      mal = e.message;
    }
    ui.error.hidden = !mal;
    ui.error.textContent = mal;
    ui.previa.disabled = !!mal;
  }

  function vistaPrevia() {
    // Con la orden de ahora; si está vacía, con productos de ejemplo.
    const items = CAJA.orden.lineas.length ? CAJA.orden.lineas.map((i) => ({ producto_id: i.producto_id, nombre: i.nombre, cantidad: i.cantidad, subtotal: i.cantidad * i.precio_unitario }))
      : Array.from({ length: 12 }, (_, k) => ({ nombre: 'Producto de ejemplo ' + (k + 1), cantidad: (k % 3) + 1, subtotal: ((k % 3) + 1) * 1.5 }));
    const pdf = CAJA.reporte.hacer({ items, cierre: CAJA.cierre.leer(), dia: CAJA.fecha.hoy(), catalogo: CAJA.orden.catalogo, cfg: CAJA.reporte.cfg });
    CAJA.dialogo({ titulo: 'Vista previa del reporte', contenido: [h('p', { text: CAJA.orden.lineas.length ? 'Con la orden de este momento. La caja no se cierra.' : 'Con productos de ejemplo, porque la orden está vacía.' }), CAJA.salida.botones(pdf, 'vista-previa.pdf')] });
  }

  function pintar() {
    const cfg = CAJA.reporte.cfg;
    ui.tema.poner(CAJA.tema.preferencia);
    ui.papel.poner(cfg.papel);
    ui.escala.value = String(cfg.escala);
    ui.ocupadas.checked = cfg.soloOcupadas;
    for (const [i, hoja, lado] of ui.margenes) i.value = String(cfg[hoja][lado]);
    comprobar();
  }

  function montar(el) {
    ui = { margenes: [] };
    const linea = (nombre, control, nota) => h('div', { class: 'opcion' }, h('span', {}, h('b', { text: nombre }), nota ? h('small', { text: nota }) : null), control);
    ui.tema = CAJA.segmento([['oscuro', 'Oscuro'], ['claro', 'Claro'], ['auto', CAJA.dentro ? 'Como WhatsApp' : 'Como el equipo']], 'oscuro', (v) => CAJA.tema.elegir(v), 'Tema');
    ui.papel = CAJA.segmento([['A5', 'A5'], ['A4', 'A4']], 'A5', (v) => cambiar((c) => { c.papel = v; }), 'Papel');
    ui.escala = h('select', { onchange: (e) => cambiar((c) => { c.escala = e.target.value === 'auto' ? 'auto' : Number(e.target.value); }) }, h('option', { value: 'auto', text: 'Automática' }), [60, 70, 80, 90, 100].map((n) => h('option', { value: String(n), text: n + ' %' })));
    ui.ocupadas = h('input', { type: 'checkbox', role: 'switch', onchange: (e) => cambiar((c) => { c.soloOcupadas = e.target.checked; }) });
    const margenes = (hoja) => h('div', { class: 'margenes' }, LADOS.map(([lado, nombre]) => {
      const i = h('input', { type: 'number', step: '0.1', min: 0, max: 20, inputmode: 'decimal' });
      i.addEventListener('change', () => {
        const v = parseFloat(i.value);
        if (!(v >= 0 && v <= 20)) {
          aviso('Escribe un margen entre 0 y 20 cm.', { error: true });
          return pintar();
        }
        return cambiar((c) => { c[hoja][lado] = v; });
      });
      ui.margenes.push([i, hoja, lado]);
      return h('label', { class: 'campo' }, h('span', { text: nombre }), i);
    }));
    ui.error = h('p', { class: 'nota mal', role: 'alert', hidden: true });
    ui.previa = h('button', { class: 'primary', type: 'button', text: 'Vista previa', onclick: vistaPrevia });
    el.append(
      h('header', { class: 'vista-hd' }, h('h2', { text: 'Ajustes' })),
      h('div', { class: 'ajustes' },
        h('section', { class: 'card' }, h('h3', { text: 'Apariencia' }), linea('Tema', ui.tema, CAJA.ext ? 'Es el mismo de los paneles de ATH PRINT' : null)),
        h('section', { class: 'card' }, h('h3', { text: 'Reporte del cierre' }), linea('Papel', ui.papel), linea('Tamaño del contenido', h('label', {}, ui.escala)), linea('Sólo las filas con productos', ui.ocupadas, 'En la hoja 1'),
          h('div', { class: 'opcion' }, h('b', { text: 'Márgenes de la hoja 1, la tabla (cm)' })), margenes('h1'),
          h('div', { class: 'opcion' }, h('b', { text: 'Márgenes de la hoja 2, el resumen (cm)' })), margenes('h2'), ui.error,
          h('div', { class: 'fila fin' }, h('button', { class: 'pill', type: 'button', text: 'Restablecer', onclick: async () => {
            await CAJA.reporte.guardarCfg(CAJA.reporte.INICIAL);
            pintar();
            aviso('Reporte con los ajustes de siempre');
          } }), ui.previa))));
  }

  CAJA.vistas.ajustes = { nombre: 'Ajustes', icono: 'ajustes', montar, mostrar: pintar };
})();
