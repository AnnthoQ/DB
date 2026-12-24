/**
 * ATH Caja - Pantalla «Contómetros» (administradores): pide al equipo de la oficina que lea los contadores de las
 * impresoras, los compara con la última lectura y guarda el historial.
 */
(() => {
  'use strict';

  const CAJA = globalThis.CAJA;
  const { h, icono, aviso, fallo, fecha, ocupado, esperar } = CAJA;
  const num = (n) => Number(n).toLocaleString('en-US');
  const signo = (n) => (n >= 0 ? '+' : '−') + num(Math.abs(n));

  let ui = null;
  let lecturas = [];
  let actual = null; // { solicitud, impresoras }
  let reloj = null;

  const contador = (l, imp, clave) => {
    const i = (l.impresoras || []).find((x) => x.id === imp);
    const c = i && i.ok && (i.contadores || []).find((x) => x.clave === clave);
    return c ? c.valor : null;
  };

  async function revisarOficina() {
    let texto = 'No se pudo revisar la oficina';
    let clase = '';
    try {
      const e = await CAJA.datos.agente();
      const hace = e.visto_en ? (new Date(e.ahora) - new Date(e.visto_en)) / 1000 : Infinity;
      if (!e.configurado) texto = 'El equipo de la oficina no está configurado';
      else if (hace < 30) [texto, clase] = ['Oficina conectada', 'ok'];
      else [texto, clase] = [e.visto_en ? 'Oficina sin conexión desde el ' + fecha.completa(e.visto_en) : 'La oficina aún no se ha conectado', 'warn'];
    } catch (e) {
      /* se dice que no se pudo */
    }
    ui.oficina.textContent = texto;
    ui.oficina.className = 'chip ' + clase;
  }

  function decir(texto, clase) {
    ui.estado.textContent = texto;
    ui.estado.className = 'nota ' + (clase || '');
  }

  async function pedirLectura() {
    actual = null;
    ui.actual.hidden = true;
    try {
      decir('Enviando el pedido…', 'gira');
      const id = await CAJA.datos.solicitarLectura();
      for (const fin = Date.now() + 100000; ;) {
        const s = await CAJA.datos.solicitud(id);
        if (s.estado === 'error') return decir(s.error || 'La lectura falló.', 'mal');
        if (s.estado === 'listo') {
          actual = { solicitud: id, impresoras: (s.resultado && s.resultado.impresoras) || [] };
          const malas = actual.impresoras.filter((i) => !i.ok).length;
          pintarActual();
          return decir('Lectura de las ' + fecha.hora(s.resuelto_en) + (malas ? ' · ' + CAJA.plural(malas, 'impresora no respondió', 'impresoras no respondieron') : '') + ' · Revísala y guárdala');
        }
        if (Date.now() > fin) return decir('El equipo de la oficina no respondió. Revisa que esté encendido.', 'mal');
        decir(s.estado === 'leyendo' ? 'Leyendo las impresoras…' : 'Esperando al equipo de la oficina…', 'gira');
        await esperar(1500);
      }
    } catch (e) {
      return decir(e.message, 'mal');
    } finally {
      revisarOficina();
    }
  }

  function pintarActual() {
    ui.impresoras.replaceChildren(...actual.impresoras.map((i) => h('div', { class: 'impresora' }, h('b', { text: i.nombre }), h('small', { text: i.modelo || '' }),
      i.ok ? (i.contadores || []).map((c) => {
        const previa = lecturas.find((l) => contador(l, i.id, c.clave) != null);
        const dif = previa ? c.valor - contador(previa, i.id, c.clave) : null;
        return h('div', { class: 'contador' }, h('span', { text: c.nombre }), h('strong', { text: num(c.valor) }), h('small', { class: dif < 0 ? 'baja' : '', text: previa ? signo(dif) + ' desde el ' + fecha.completa(previa.fecha) : 'Primera lectura' }));
      }) : h('p', { class: 'nota mal', text: i.error || 'No respondió.' }))));
    ui.guardar.disabled = !actual.impresoras.some((i) => i.ok);
    ui.guardar.textContent = 'Guardar lectura';
    ui.nota.value = '';
    ui.actual.hidden = false;
  }

  async function guardar() {
    try {
      await CAJA.datos.guardarLectura(actual.solicitud, ui.nota.value.trim() || null);
    } catch (e) {
      return fallo(e);
    }
    aviso('Lectura guardada');
    ui.actual.hidden = true;
    decir('');
    return cargar();
  }

  /** Una columna por impresora y contador, en el orden en que aparecieron. */
  function columnas() {
    const vistas = new Map();
    for (const l of [...lecturas].reverse()) for (const i of l.impresoras || []) for (const c of i.contadores || []) if (!vistas.has(i.id + '|' + c.clave)) vistas.set(i.id + '|' + c.clave, { imp: i.id, nombre: i.nombre, clave: c.clave, contador: c.nombre });
    return [...vistas.values()];
  }

  async function cargar() {
    try {
      lecturas = await CAJA.datos.lecturas();
    } catch (e) {
      return fallo(e);
    }
    const cols = columnas();
    ui.tabla.replaceChildren(
      h('thead', {}, h('tr', {}, h('th', { text: 'Fecha' }), h('th', { text: 'Nota' }), cols.map((c) => h('th', { class: 'num' }, h('b', { text: c.nombre }), h('small', { text: c.contador }))), h('th', { 'aria-label': 'Acciones' }))),
      h('tbody', {}, lecturas.map((l, i) => h('tr', {}, h('td', {}, ...((d) => [d[0], h('small', { text: d.slice(1).join(', ') })])(fecha.completa(l.fecha).split(', '))), h('td', { class: 'larga', text: l.nota || '' }), cols.map((c) => {
        const v = contador(l, c.imp, c.clave);
        const antes = lecturas[i + 1] ? contador(lecturas[i + 1], c.imp, c.clave) : null;
        return h('td', { class: 'num' }, v == null ? '—' : num(v), h('small', { text: v != null && antes != null ? signo(v - antes) : '' }));
      }), h('td', { class: 'acc' }, h('button', { class: 'pill', type: 'button', text: 'Borrar', onclick: (e) => ocupado(e.currentTarget, () => borrar(l)) }))))));
    ui.vacio.hidden = lecturas.length > 0;
    ui.tabla.hidden = !lecturas.length;
    ui.csv.disabled = !lecturas.length;
    return undefined;
  }

  async function borrar(l) {
    if (!(await CAJA.preguntar('¿Borrar esta lectura?', 'Es la del ' + fecha.completa(l.fecha) + '. No se puede deshacer, pero queda anotado en la auditoría.', 'Borrar', { peligro: true }))) return;
    try {
      await CAJA.datos.borrarLectura(l.id);
      aviso('Lectura borrada');
      await cargar();
    } catch (e) {
      fallo(e);
    }
  }

  function exportar() {
    const cols = columnas();
    CAJA.bajarCsv([['Fecha', 'Nota', ...cols.map((c) => c.nombre + ' · ' + c.contador)], ...lecturas.map((l) => [fecha.completa(l.fecha), l.nota, ...cols.map((c) => contador(l, c.imp, c.clave))])], 'contometros-' + fecha.hoy() + '.csv');
  }

  function montar(el) {
    ui = {};
    ui.oficina = h('span', { class: 'chip', text: 'Revisando la oficina…' });
    ui.pedir = h('button', { class: 'primary', type: 'button', text: 'Leer las impresoras' });
    ui.pedir.addEventListener('click', () => ocupado(ui.pedir, pedirLectura));
    ui.estado = h('p', { class: 'nota', role: 'status' });
    ui.impresoras = h('div', { class: 'impresoras' });
    ui.nota = h('input', { type: 'text', maxlength: 200, placeholder: 'Nota: inicio de mes, cambio de tóner…', 'aria-label': 'Nota de la lectura' });
    ui.guardar = h('button', { class: 'primary', type: 'button', text: 'Guardar lectura' });
    ui.guardar.addEventListener('click', () => ocupado(ui.guardar, guardar));
    ui.actual = h('div', { class: 'actual', hidden: true }, ui.impresoras, h('div', { class: 'fila' }, ui.nota, ui.guardar));
    ui.csv = h('button', { class: 'pill con-icono', type: 'button', onclick: exportar }, icono('bajar', 14), 'Exportar a Excel');
    ui.tabla = h('table', { class: 'lecturas' });
    ui.vacio = h('p', { class: 'vacio', text: 'Aún no hay lecturas guardadas.', hidden: true });
    el.append(
      h('header', { class: 'vista-hd' }, h('h2', { text: 'Contómetros' }), ui.oficina, h('span', { class: 'grow' }), ui.pedir),
      h('section', { class: 'card' }, h('p', { class: 'nota', text: 'El equipo de la oficina lee los contadores de las impresoras y los manda aquí.' }), ui.estado, ui.actual),
      h('section', { class: 'card' }, h('header', { class: 'card-hd' }, h('h3', { text: 'Lecturas guardadas' }), h('span', { class: 'grow' }), ui.csv), h('div', { class: 'tabla' }, ui.tabla), ui.vacio));
  }

  CAJA.vistas.contometros = {
    nombre: 'Contómetros', icono: 'contometros', admin: true, montar,
    mostrar() {
      revisarOficina();
      clearInterval(reloj);
      reloj = setInterval(revisarOficina, 15000);
      cargar();
    },
    ocultar: () => clearInterval(reloj),
  };
})();
