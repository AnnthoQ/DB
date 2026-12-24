/** ATH Caja - Pantalla «Productos» (administradores): precios, nombres y página del Kardex; alta de productos. */
(() => {
  'use strict';

  const CAJA = globalThis.CAJA;
  const { h, icono, sol, cts, norm, aviso } = CAJA;
  const MAX_PRECIO = 999.99; // lo que admite la base

  let ui = null;

  function pintar() {
    const t = norm(ui.buscador.value).split(' ').filter(Boolean);
    const lista = CAJA.orden.catalogo.filter((p) => t.every((x) => p._n.includes(x)));
    ui.cuenta.textContent = lista.length + ' de ' + CAJA.orden.catalogo.length;
    ui.cuerpo.replaceChildren(...lista.map((p) => h('tr', {},
      h('td', { text: p.producto }),
      h('td', { class: 'num' }, p.precio > 0 ? sol(cts(p.precio)) : h('span', { class: 'chip warn', text: 'sin precio' })),
      h('td', { class: 'num', text: p.pg == null ? '—' : String(p.pg) }),
      h('td', { class: 'acc' }, h('button', { class: 'pill', type: 'button', text: 'Editar', onclick: () => editar(p) })))));
    if (!lista.length) ui.cuerpo.append(h('tr', {}, h('td', { colspan: 4, class: 'vacio', text: 'No hay productos con ese nombre.' })));
  }

  function editar(p) {
    const nombre = h('input', { type: 'text', maxlength: 100, value: p ? p.producto : '', required: true });
    const precio = h('input', { type: 'number', step: '0.01', min: 0, max: MAX_PRECIO, inputmode: 'decimal', value: p ? Number(p.precio).toFixed(2) : '' });
    const pg = h('input', { type: 'number', step: 1, min: 0, inputmode: 'numeric', value: p && p.pg != null ? String(p.pg) : '' });
    const error = h('p', { class: 'nota mal', role: 'alert', hidden: true });
    const mal = (t) => {
      error.textContent = t;
      error.hidden = false;
      return false;
    };
    const guardar = async () => {
      const producto = nombre.value.trim().replace(/\s+/g, ' ');
      const valor = parseFloat(precio.value);
      const pagina = pg.value === '' ? null : Number(pg.value);
      if (!producto) return mal('Escribe el nombre del producto.');
      if (!(valor >= 0 && valor <= MAX_PRECIO)) return mal('Escribe un precio entre 0 y ' + MAX_PRECIO + '.');
      if (pagina != null && !(Number.isInteger(pagina) && pagina >= 0)) return mal('La página del Kardex es un número entero.');
      if (CAJA.orden.catalogo.some((x) => x._n === norm(producto) && (!p || x.id !== p.id))) return mal('Ya hay un producto con ese nombre.');
      try {
        await CAJA.datos.guardarProducto({ id: p ? p.id : undefined, producto, precio: Math.round(valor * 100) / 100, pg: pagina });
      } catch (e) {
        return mal(e.message);
      }
      aviso(p ? 'Producto actualizado' : 'Producto agregado');
      await CAJA.orden.sincronizar().catch(CAJA.fallo);
      pintar();
      return true;
    };
    const d = CAJA.dialogo({
      titulo: p ? 'Editar producto' : 'Producto nuevo',
      contenido: [
        h('div', { class: 'campos' }, h('label', { class: 'campo ancho' }, h('span', { text: 'Nombre' }), nombre), h('label', { class: 'campo' }, h('span', { text: 'Precio S/' }), precio), h('label', { class: 'campo' }, h('span', { text: 'Página del Kardex' }), pg)),
        error, p ? h('p', { class: 'nota', text: 'El precio nuevo vale para las próximas ventas; los cierres anteriores no cambian.' }) : null].filter(Boolean),
      botones: [{ texto: 'Cancelar' }, { texto: 'Guardar', principal: true, hacer: guardar }],
    });
    for (const i of [nombre, precio, pg]) i.addEventListener('keydown', (e) => e.key === 'Enter' && d.principal.click());
    (p ? precio : nombre).focus();
    if (p) precio.select();
  }

  function montar(el) {
    ui = {};
    ui.cuenta = h('span', { class: 'meta' });
    ui.buscador = h('input', { type: 'search', class: 'buscador', placeholder: 'Buscar producto…', autocomplete: 'off', spellcheck: 'false', 'aria-label': 'Buscar producto', oninput: pintar });
    ui.cuerpo = h('tbody');
    el.append(
      h('header', { class: 'vista-hd' }, h('h2', { text: 'Productos' }), ui.cuenta, h('span', { class: 'grow' }), h('label', { class: 'busca' }, icono('buscar', 16), ui.buscador), h('button', { class: 'primary', type: 'button', text: 'Producto nuevo', onclick: () => editar(null) })),
      h('div', { class: 'card tabla' }, h('table', { class: 'fija' }, h('thead', {}, h('tr', {}, h('th', { text: 'Producto' }), h('th', { class: 'num', text: 'Precio' }), h('th', { class: 'num', text: 'Kardex' }), h('th', { 'aria-label': 'Acciones' }))), ui.cuerpo)));
  }

  CAJA.vistas.productos = { nombre: 'Productos', icono: 'productos', admin: true, montar, mostrar: pintar };
})();
