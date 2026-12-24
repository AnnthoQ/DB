/**
 * ATH Caja - Pantalla «Caja»: catálogo con buscador a la izquierda, orden del turno al centro y cierre a la derecha
 * (cierre.js). La orden es una sola y la comparten todos los equipos en tiempo real.
 */
(() => {
  'use strict';

  const CAJA = globalThis.CAJA;
  const { h, icono, sol, cts, norm, aviso, fallo, ocupado, plural, guardado } = CAJA;

  const MUCHAS = 20; // más unidades de una vez piden confirmación
  const CATALOGO_MS = 5 * 60 * 1000;

  let catalogo = []; // { id, producto, precio, pg, _n }
  let orden = []; // { id, producto_id, nombre, cantidad, precio_unitario }
  let animando = false; // el tiempo real no repinta a mitad de la animación del cierre
  let vez = 0; // la lectura más nueva de la orden gana
  let ui = null;
  let reloj = null;

  const total = () => orden.reduce((a, i) => a + Math.round(i.cantidad * cts(i.precio_unitario)), 0);

  // ───────────────────────── Buscar ─────────────────────────

  function distancia(a, b) {
    let ant = Array.from({ length: b.length + 1 }, (_, j) => j);
    for (let i = 1; i <= a.length; i++) {
      const fila = [i];
      for (let j = 1; j <= b.length; j++) fila[j] = a[i - 1] === b[j - 1] ? ant[j - 1] : 1 + Math.min(ant[j], fila[j - 1], ant[j - 1]);
      ant = fila;
    }
    return ant[b.length];
  }

  /** Cuánto se parece lo escrito a un producto (0 = igual); 9 por palabra que no se parece a nada. */
  function parecido(palabras, p) {
    const suyas = p._n.split(' ');
    return palabras.reduce((suma, t) => {
      const m = Math.min(...suyas.map((x) => Math.min(distancia(t, x), distancia(t, x.slice(0, t.length)))));
      return suma + (m > Math.ceil(t.length / 3) ? 9 : m);
    }, 0);
  }

  function buscar(texto) {
    const palabras = norm(texto).split(' ').filter(Boolean);
    if (!palabras.length) return { lista: catalogo };
    const lista = catalogo.filter((p) => palabras.every((t) => p._n.includes(t)));
    if (lista.length) return { lista: lista.sort((a, b) => b._n.startsWith(palabras[0]) - a._n.startsWith(palabras[0])) };
    const cerca = catalogo.map((p) => [parecido(palabras, p), p]).filter(([n]) => n < 9).sort((a, b) => a[0] - b[0]);
    return { lista: cerca.slice(0, 5).map(([, p]) => p), sugerencia: true };
  }

  // ───────────────────────── Catálogo ─────────────────────────

  function ponerCatalogo(lista) {
    catalogo = lista.map((p) => Object.assign({}, p, { _n: norm(p.producto) }));
    pintarCatalogo();
  }

  async function sincronizar() {
    const lista = await CAJA.datos.productos();
    ponerCatalogo(lista);
    guardado.set('caja_catalogo', lista);
  }

  function fila(p) {
    const n = h('input', { type: 'number', min: 1, step: 1, value: '1', inputmode: 'numeric', 'aria-label': 'Cantidad de ' + p.producto, onfocus: (e) => e.target.select() });
    const paso = (d) => () => { n.value = String(Math.max(1, (parseInt(n.value, 10) || 1) + d)); };
    const boton = h('button', { class: 'pill vender', type: 'button', text: 'Vender' });
    const vender = () => ocupado(boton, async () => {
      const c = Number(n.value);
      if (!Number.isInteger(c) || c < 1) return aviso('La cantidad debe ser un número entero, 1 o más.', { error: true });
      if (c > MUCHAS && !(await CAJA.preguntar('¿Vender ' + c + ' unidades?', p.producto + ' · ' + sol(c * cts(p.precio)), 'Vender ' + c))) return;
      if (!(await ajustar(p.id, c))) return;
      aviso(c + ' × ' + p.producto, { accion: { texto: 'Deshacer', hacer: () => ajustar(p.id, -c) } });
      if (navigator.vibrate) navigator.vibrate(25);
      n.value = '1';
      ui.buscador.value = '';
      pintarCatalogo();
      cerrarBuscador();
      if (!estrecha()) ui.buscador.focus();
    });
    boton.addEventListener('click', vender);
    n.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') vender();
    });
    return h('li', { class: 'prod' },
      h('div', { class: 'que' }, h('b', { text: p.producto }), h('small', { text: sol(cts(p.precio)) + (p.pg ? ' · Kardex pág. ' + p.pg : '') })),
      h('div', { class: 'stepper' }, h('button', { type: 'button', 'aria-label': 'Menos', onclick: paso(-1) }, icono('menos', 14)), n, h('button', { type: 'button', 'aria-label': 'Más', onclick: paso(1) }, icono('mas', 14))),
      boton);
  }

  function pintarCatalogo() {
    if (!ui) return;
    const { lista, sugerencia } = buscar(ui.buscador.value);
    ui.cuenta.textContent = !catalogo.length ? '' : ui.buscador.value.trim() && !sugerencia ? lista.length + ' de ' + catalogo.length : plural(catalogo.length, 'producto', 'productos');
    ui.lista.replaceChildren(...lista.map(fila));
    ui.lista.scrollTop = 0;
    ui.nota.hidden = !!catalogo.length && !sugerencia;
    ui.nota.textContent = !catalogo.length ? 'Cargando el catálogo…' : lista.length ? 'No hay nada con ese nombre. ¿Será alguno de estos?' : 'No se encontró ningún producto con ese nombre.';
  }

  // ───────────────────────── Orden ─────────────────────────

  /** Suma o resta unidades. false si no se pudo (y dice por qué). */
  async function ajustar(id, delta) {
    try {
      await CAJA.datos.ajustar(id, delta);
      await cargarOrden();
      return true;
    } catch (e) {
      fallo(e);
      cargarOrden().catch(() => null); // si no se sabe si llegó, se muestra lo que hay de verdad
      return false;
    }
  }

  async function cargarOrden() {
    const mia = ++vez;
    const r = await CAJA.datos.orden();
    if (mia !== vez || animando) return;
    orden = r;
    pintarOrden();
  }

  function pintarOrden() {
    if (!ui) return;
    ui.total.textContent = sol(total());
    CAJA.cierre.libreria(total());
    ui.unidades.textContent = orden.length ? plural(orden.reduce((a, i) => a + i.cantidad, 0), 'unidad', 'unidades') : '';
    if (!orden.length) return ui.lineas.replaceChildren(h('li', { class: 'vacio', text: 'Aún no hay ventas en este turno.' }));
    ui.lineas.replaceChildren(...orden.map((i) => {
      const cambiar = (d) => (e) => ocupado(e.currentTarget, () => ajustar(i.producto_id, d));
      const quitar = (e) => ocupado(e.currentTarget, async () => {
        if (await ajustar(i.producto_id, -i.cantidad)) aviso('Quitado: ' + i.nombre, { accion: { texto: 'Deshacer', hacer: () => ajustar(i.producto_id, i.cantidad) } });
      });
      return h('li', { class: 'linea' },
        h('div', { class: 'que' }, h('b', { text: i.nombre }), h('small', { text: sol(cts(i.precio_unitario)) + ' c/u' })),
        h('div', { class: 'stepper' },
          h('button', { type: 'button', 'aria-label': 'Quitar uno', onclick: i.cantidad > 1 ? cambiar(-1) : quitar }, icono('menos', 14)),
          h('span', { text: String(i.cantidad) }),
          h('button', { type: 'button', 'aria-label': 'Agregar uno', onclick: cambiar(1) }, icono('mas', 14))),
        h('strong', { text: sol(Math.round(i.cantidad * cts(i.precio_unitario))) }),
        h('button', { class: 'quitar', type: 'button', title: 'Quitar', 'aria-label': 'Quitar ' + i.nombre, onclick: quitar }, icono('cerrar', 14)));
    }));
  }

  /** Sello «CAJA CERRADA» sobre la orden; las líneas salen y el total baja a cero. */
  async function animarCierre(turno) {
    const quieto = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const pausa = (ms) => CAJA.esperar(quieto ? 0 : ms);
    const antes = total();
    animando = true;
    ui.tarjeta.scrollIntoView({ block: 'nearest' });
    const sello = h('div', { class: 'sello' }, 'CAJA CERRADA', h('small', { text: CAJA.fecha.reporte(CAJA.fecha.hoy()) + ' · ' + turno }));
    ui.tarjeta.append(sello);
    ui.tarjeta.classList.add('cerrada');
    await pausa(1300);
    ui.lineas.classList.add('sale');
    // setTimeout y no requestAnimationFrame: así termina aunque la página quede en segundo plano.
    for (let k = 0; k <= 20 && !quieto; k++) {
      ui.total.textContent = sol(Math.round(antes * (1 - k / 20) ** 2));
      await CAJA.esperar(30);
    }
    orden = [];
    animando = false;
    pintarOrden();
    ui.lineas.classList.remove('sale');
    ui.tarjeta.classList.remove('cerrada');
    await pausa(700);
    sello.remove();
    cargarOrden().catch(() => null);
  }

  // ───────────────────────── Pantalla ─────────────────────────

  const estrecha = () => matchMedia('(max-width: 860px)').matches;

  // En el teléfono el catálogo se abre a pantalla completa con «Registrar producto».
  function abrirBuscador() {
    ui.catalogo.classList.add('abierto');
    history.pushState({ buscar: 1 }, '');
    ui.buscador.focus();
  }
  function cerrarBuscador() {
    if (!ui.catalogo.classList.contains('abierto')) return;
    ui.catalogo.classList.remove('abierto');
    if (history.state && history.state.buscar) history.back();
  }
  addEventListener('popstate', () => ui && ui.catalogo.classList.remove('abierto'));

  function montar(el) {
    ui = {};
    ui.buscador = h('input', { type: 'search', class: 'buscador', placeholder: 'Buscar producto…', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', enterkeyhint: 'search', 'aria-label': 'Buscar producto', oninput: pintarCatalogo });
    ui.buscador.addEventListener('keydown', (e) => {
      // Enter pasa a la cantidad del primer resultado; otro Enter lo vende.
      if (e.key !== 'Enter' || !ui.buscador.value.trim()) return;
      const n = ui.lista.querySelector('input');
      if (n) n.focus();
    });
    ui.cuenta = h('span', { class: 'meta' });
    ui.nota = h('p', { class: 'nota' });
    ui.lista = h('ul', { class: 'productos' });
    ui.catalogo = h('section', { class: 'col catalogo', 'aria-label': 'Productos' },
      h('header', { class: 'col-hd' }, h('h2', { text: 'Productos' }), ui.cuenta, h('span', { class: 'grow' }), h('button', { class: 'round solo-tel', type: 'button', 'aria-label': 'Volver', onclick: cerrarBuscador }, icono('cerrar', 15))),
      h('label', { class: 'busca' }, icono('buscar', 16), ui.buscador), ui.nota, ui.lista);

    ui.unidades = h('span', { class: 'meta' });
    ui.lineas = h('ul', { class: 'lineas' });
    ui.total = h('b', { text: sol(0) });
    ui.tarjeta = h('section', { class: 'col orden', 'aria-label': 'Orden actual' },
      h('header', { class: 'col-hd' }, h('h2', { text: 'Orden actual' }), ui.unidades),
      ui.lineas, h('div', { class: 'total' }, h('span', { text: 'Total' }), ui.total));

    el.append(h('div', { class: 'caja' }, ui.catalogo, ui.tarjeta, CAJA.cierre.montar()),
      h('button', { class: 'primary registrar solo-tel', type: 'button', text: 'Registrar producto', onclick: abrirBuscador }));
    pintarCatalogo();
    pintarOrden();
  }

  async function empezar() {
    const guardada = await guardado.get('caja_catalogo');
    if (guardada && guardada.length) ponerCatalogo(guardada);
    const r = await Promise.allSettled([sincronizar(), cargarOrden(), CAJA.cierre.cargar()]);
    const mal = r.find((x) => x.status === 'rejected');
    if (mal) fallo(mal.reason);
    clearInterval(reloj);
    reloj = setInterval(() => refrescar(), CATALOGO_MS);
  }
  const refrescar = () => Promise.allSettled([sincronizar(), cargarOrden(), CAJA.cierre.cargar()]);

  CAJA.orden = {
    empezar, refrescar, sincronizar, cargarOrden, animarCierre, total,
    parar() {
      clearInterval(reloj);
      catalogo = [];
      orden = [];
      ui = null;
    },
    get lineas() {
      return orden;
    },
    get catalogo() {
      return catalogo;
    },
  };
  CAJA.vistas.caja = { nombre: 'Caja', icono: 'caja', montar, mostrar: () => !estrecha() && ui.buscador.focus() };
})();
