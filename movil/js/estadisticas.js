/**
 * ATH Caja - Pantalla «Estadísticas» (administradores): indicadores, gráficas y bitácora de cierres.
 *
 * Todo sale de la vista cierres_panel. Venta = efectivo + Yape/Plin. No cuentan los cierres anulados ni los que no
 * tienen ninguno de los dos montos (excluidos).
 */
(() => {
  'use strict';

  const CAJA = globalThis.CAJA;
  const { h, icono, sol, solSig, fmt, cts, fecha, plural, aviso, guardado, graficas } = CAJA;

  const RUBROS = [['libreria', 'Librería'], ['color', 'Color'], ['a3', 'A3'], ['scan', 'Scan'], ['espiral', 'Espiral']];
  const color = (k) => 'var(--c-' + k + ')';
  const RANGOS = [['hoy', 'Hoy'], ['ayer', 'Ayer'], ['7', '7 días'], ['14', '14 días'], ['30', '30 días'], ['mes', 'Este mes']];
  const ESTADOS = [['todos', 'Todos'], ['completo', 'Completos'], ['obs', 'Observados'], ['anulado', 'Anulados']];
  const HISTORIA = 63; // días antes del periodo: periodo anterior y 8 semanas para «mismo día de la semana»
  const CLAVE = 'caja_estadisticas';

  const est = { r: 'hoy', op: '', estado: 'todos', desde: '', hasta: '' };
  let filas = [];
  let ui = null;
  let vez = 0;

  // ───────────────────────── Cuentas ─────────────────────────

  function fijarRango() {
    const hoy = fecha.hoy();
    est.hasta = hoy;
    if (est.r === 'hoy') est.desde = hoy;
    else if (est.r === 'ayer') est.desde = est.hasta = fecha.sumar(hoy, -1);
    else if (est.r === 'mes') est.desde = hoy.slice(0, 8) + '01';
    else if (/^\d+$/.test(est.r)) est.desde = fecha.sumar(hoy, 1 - Number(est.r));
    else est.desde = est.hasta = est.r; // un día suelto
  }

  const normal = (r) => ({
    id: r.id, fecha: r.fecha, turno: r.turno || '', operador: r.operador || '', rubro: Object.fromEntries(RUBROS.map(([k]) => [k, cts(r[k])])),
    yape: cts(r.yape), efectivo: cts(r.efectivo), n_op: r.n_op || '', ops: r.ops_agente || 0, venta: cts(r.venta), completo: r.completo,
    anulado: r.anulado, motivo: r.anulado_motivo, dup: r.posible_duplicado, items: r.items || [], creado: r.created_at,
  });
  const delOperador = (r) => !est.op || r.operador === est.op;
  const cuenta = (r) => r.completo && !r.anulado && delOperador(r);
  const nada = () => ({ venta: 0, efectivo: 0, yape: 0, ops: 0, dias: 0, rubro: Object.fromEntries(RUBROS.map(([k]) => [k, 0])) });
  function acumular(t, d) {
    for (const k of ['venta', 'efectivo', 'yape', 'ops']) t[k] += d[k] || 0;
    for (const [k] of RUBROS) t.rubro[k] += d.rubro[k] || 0;
    return t;
  }
  function porDia() {
    const m = new Map();
    for (const r of filas) if (cuenta(r)) m.set(r.fecha, acumular(m.get(r.fecha) || nada(), r));
    return m;
  }
  function sumar(m, dias) {
    const t = nada();
    for (const f of dias) {
      if (!m.has(f)) continue;
      acumular(t, m.get(f));
      t.dias++;
    }
    return t;
  }
  /** Promedio de los mismos días de la semana, hasta 8 semanas atrás. */
  function mismoDia(m, f) {
    const v = [];
    for (let i = 1; i <= 8; i++) if (m.has(fecha.sumar(f, -7 * i))) v.push(m.get(fecha.sumar(f, -7 * i)).venta);
    return v.length ? { prom: Math.round(v.reduce((a, b) => a + b, 0) / v.length), n: v.length } : null;
  }
  const diasDe = (f, n) => n + ' ' + fecha.nombreDia(f) + (n > 1 && !fecha.nombreDia(f).endsWith('s') ? 's' : '');
  const pct = (a, b) => (b ? (a * 100) / b : null);
  const pctTxt = (p, signo) => (p == null ? '—' : (signo && p > 0 ? '+' : p < 0 ? '−' : '') + Math.abs(p).toLocaleString('en-US', { maximumFractionDigits: 1 }) + ' %');

  // ───────────────────────── Cargar ─────────────────────────

  async function cargar() {
    const mia = ++vez;
    fijarRango();
    pintarFiltros();
    ui.contenido.classList.add('cargando');
    try {
      const r = await CAJA.datos.cierres(fecha.sumar(est.desde, -HISTORIA), est.hasta);
      if (mia !== vez) return;
      filas = r.map(normal);
      pintar();
    } catch (e) {
      if (mia === vez) CAJA.fallo(e);
    } finally {
      if (mia === vez) ui.contenido.classList.remove('cargando');
    }
  }

  function pintarFiltros() {
    ui.rangos.poner(est.r);
    ui.dia.value = /^\d{4}-/.test(est.r) ? est.r : '';
    ui.dia.max = fecha.hoy();
    const n = fecha.rango(est.desde, est.hasta).length;
    ui.periodo.textContent = n === 1 ? fecha.larga(est.desde) : 'Del ' + fecha.larga(est.desde) + ' al ' + fecha.larga(est.hasta) + ' · ' + n + ' días';
  }

  function pintar() {
    const operadores = [...new Set(filas.map((r) => r.operador).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'es'));
    if (!operadores.includes(est.op)) est.op = '';
    ui.operador.replaceChildren(h('option', { value: '', text: 'Todos los operadores' }), ...operadores.map((o) => h('option', { value: o, text: o })));
    ui.operador.value = est.op;

    const m = porDia();
    const dias = fecha.rango(est.desde, est.hasta);
    const t = sumar(m, dias);
    const ventana = dias.length === 1 ? fecha.rango(fecha.sumar(est.desde, -13), est.desde) : dias;
    pintarAviso();
    pintarIndicadores(m, dias, t);
    pintarRubros(m, dias, t);
    pintarEvolucion(m, ventana);
    pintarComposicion(m, ventana);
    pintarPagos(m, ventana);
    pintarSemana(m, ventana);
    pintarBitacora();
  }

  const enPeriodo = (r) => r.fecha >= est.desde && r.fecha <= est.hasta && delOperador(r);

  function pintarAviso() {
    const de = filas.filter(enPeriodo);
    const exc = de.filter((r) => !r.completo && !r.anulado).length;
    const dup = de.filter((r) => r.dup && !r.anulado).length;
    const partes = [];
    if (exc) partes.push(plural(exc, 'cierre', 'cierres') + ' sin efectivo ni Yape, fuera de las cuentas');
    if (dup) partes.push(plural(dup, 'posible duplicado', 'posibles duplicados'));
    ui.aviso.hidden = !partes.length;
    ui.aviso.replaceChildren(h('span', { text: 'Por revisar: ' + partes.join(' · ') }), h('button', { class: 'pill', type: 'button', text: 'Ver en la bitácora', onclick: () => {
      est.estado = 'obs';
      pintarBitacora();
      ui.bitacora.scrollIntoView({ behavior: 'smooth' });
    } }));
  }

  function pintarIndicadores(m, dias, t) {
    const unDia = dias.length === 1;
    const k = (nombre, valor, detalle, clase) => h('div', { class: 'card indicador' }, h('small', { text: nombre }), h('b', { class: clase, text: valor }), h('span', { text: detalle }));
    const titulo = unDia ? 'Venta del día' : 'Venta del periodo';
    if (!t.dias) {
      ui.indicadores.replaceChildren(k(titulo, '—', unDia ? 'Sin cierres este día' : 'Sin cierres en este periodo'), ...['Variación', 'Yape / Plin', 'Efectivo', 'Operaciones de agente'].map((n) => k(n, '—', ' ')));
      return;
    }
    let dif = null;
    const notas = [];
    if (unDia) {
      const f = dias[0];
      const antes = [...m.keys()].filter((x) => x < f).sort().pop();
      const pm = mismoDia(m, f);
      if (antes) {
        dif = t.venta - m.get(antes).venta;
        notas.push(pctTxt(pct(dif, m.get(antes).venta), true) + ' que el ' + fecha.corta(antes));
      }
      if (pm) notas.push(pctTxt(pct(t.venta - pm.prom, pm.prom), true) + ' que el promedio de ' + diasDe(f, pm.n));
    } else {
      const n = dias.length;
      const ant = sumar(m, fecha.rango(fecha.sumar(est.desde, -n), fecha.sumar(est.desde, -1)));
      if (ant.dias) {
        dif = t.venta - ant.venta;
        notas.push(pctTxt(pct(dif, ant.venta), true) + ' que los ' + n + ' días anteriores');
      }
    }
    ui.indicadores.replaceChildren(
      k(titulo, sol(t.venta), unDia ? 'Efectivo + Yape / Plin' : plural(t.dias, 'día', 'días') + ' con cierres · ' + sol(Math.round(t.venta / t.dias)) + ' por día'),
      k('Variación', dif == null ? '—' : solSig(dif), notas.join(' · ') || 'Sin días anteriores para comparar', dif > 0 ? 'sube' : dif < 0 ? 'baja' : ''),
      k('Yape / Plin', sol(t.yape), pctTxt(pct(t.yape, t.venta)) + ' de la venta'),
      k('Efectivo', sol(t.efectivo), pctTxt(pct(t.efectivo, t.venta)) + ' de la venta'),
      k('Operaciones de agente', String(t.ops), unDia ? 'Pagos por POS' : (t.ops / t.dias).toLocaleString('en-US', { maximumFractionDigits: 1 }) + ' por día'));
  }

  // ───────────────────────── Gráficas ─────────────────────────

  const nombres = (v) => v.map((f) => ({ corta: fecha.corta(f), larga: fecha.larga(f) }));
  const corto = (c) => 'S/ ' + Math.round(c / 100).toLocaleString('en-US');
  const hay = (m, v) => v.some((f) => m.has(f));

  function pintarRubros(m, dias, t) {
    const unDia = dias.length === 1;
    const registrado = RUBROS.reduce((a, [k]) => a + t.rubro[k], 0);
    if (!registrado) return graficas.vacio(ui.rubros, t.dias ? 'Sin rubros registrados.' : 'Sin cierres en estos días.');
    const n = unDia ? 14 : dias.length;
    const ref = sumar(m, fecha.rango(fecha.sumar(est.desde, -n), fecha.sumar(est.desde, -1)));
    ui.rubrosNota.textContent = 'Parte de lo registrado (la impresión B/N no se registra). Las flechas comparan con ' + (unDia ? 'el promedio de los 14 días anteriores.' : 'el periodo anterior.');
    graficas.filas(ui.rubros, [...RUBROS].sort((a, b) => t.rubro[b[0]] - t.rubro[a[0]]).map(([k, nombre]) => {
      let cola = h('span', { class: 'flecha' });
      const antes = ref.dias ? ref.rubro[k] / ref.dias : 0;
      if (antes) {
        const d = ((t.rubro[k] / t.dias - antes) * 100) / antes;
        cola = h('span', { class: 'flecha ' + (d > 10 ? 'sube' : d < -10 ? 'baja' : ''), title: pctTxt(d, true) + ' por día', text: d > 10 ? '▲' : d < -10 ? '▼' : '=' });
      }
      return { nombre, color: color(k), valor: t.rubro[k], texto: sol(t.rubro[k]), detalle: pctTxt(pct(t.rubro[k], registrado)), cola };
    }));
    return undefined;
  }

  function pintarEvolucion(m, v) {
    ui.evolucionT.textContent = 'Venta por día · ' + v.length + ' días';
    if (!hay(m, v)) return graficas.vacio(ui.evolucion, 'Sin cierres en estos días.');
    const valores = v.map((f) => (m.has(f) ? m.get(f).venta : null));
    const con = valores.filter((x) => x != null);
    const promedio = Math.round(con.reduce((a, b) => a + b, 0) / con.length);
    ui.evolucionL.replaceChildren(graficas.leyenda([{ nombre: 'Venta', color: 'var(--c-venta)' }, { nombre: 'Promedio ' + sol(promedio), linea: true }]));
    return graficas.columnas(ui.evolucion, { dias: nombres(v), series: [{ nombre: 'Venta', color: 'var(--c-venta)', valores }], promedio, formato: sol, eje: corto, etiqueta: 'Venta de cada día, con el promedio' });
  }

  function pintarComposicion(m, v) {
    if (!hay(m, v)) return graficas.vacio(ui.composicion, 'Sin cierres en estos días.');
    const series = RUBROS.map(([k, nombre]) => ({ nombre, color: color(k), valores: v.map((f) => (m.has(f) ? m.get(f).rubro[k] : null)) }));
    ui.composicionL.replaceChildren(graficas.leyenda(series));
    return graficas.columnas(ui.composicion, { dias: nombres(v), series, formato: sol, eje: corto, etiqueta: 'Lo registrado cada día por rubro' });
  }

  function pintarPagos(m, v) {
    if (!hay(m, v)) return graficas.vacio(ui.pagos, 'Sin cierres en estos días.');
    const parte = (k) => v.map((f) => (m.has(f) && m.get(f).venta ? (m.get(f)[k] * 100) / m.get(f).venta : null));
    const series = [{ nombre: 'Yape / Plin', color: 'var(--c-yape)', valores: parte('yape') }, { nombre: 'Efectivo', color: 'var(--c-efectivo)', valores: parte('efectivo') }];
    ui.pagosL.replaceChildren(graficas.leyenda(series));
    return graficas.columnas(ui.pagos, {
      dias: nombres(v), series, max: 100, formato: (x) => pctTxt(x), eje: (x) => x + ' %', etiqueta: 'Parte de Yape y de efectivo en la venta de cada día',
      ayuda: (i) => { const d = m.get(v[i]); return d ? series.map((q, j) => [q.nombre, pctTxt(q.valores[i]) + ' · ' + sol(j ? d.efectivo : d.yape), q.color]) : [['', 'Sin cierres']]; },
    });
  }

  function pintarSemana(m, v) {
    const pm = v.map((f) => (m.has(f) ? mismoDia(m, f) : null));
    if (!pm.some(Boolean)) return graficas.vacio(ui.semana, 'Aún no hay semanas anteriores para comparar.');
    return graficas.columnas(ui.semana, {
      dias: nombres(v), series: [{ nombre: 'Diferencia', color: (x) => (x < 0 ? 'var(--c-menos)' : 'var(--c-mas)'), valores: v.map((f, i) => (pm[i] ? m.get(f).venta - pm[i].prom : null)) }],
      formato: solSig, eje: (x) => (x < 0 ? '−' : '') + corto(Math.abs(x)), etiqueta: 'Diferencia de cada día con el promedio de los mismos días de la semana',
      ayuda: (i) => (pm[i] ? [['Diferencia', solSig(m.get(v[i]).venta - pm[i].prom)], ['Promedio de ' + diasDe(v[i], pm[i].n), sol(pm[i].prom)]] : [['', 'Sin comparación']]),
    });
  }

  // ───────────────────────── Bitácora ─────────────────────────

  const estadoDe = (r) => (r.anulado ? ['Anulado', 'err', 'Motivo: ' + r.motivo] : !r.completo ? ['Excluido', '', 'Sin efectivo ni Yape: no entra en las estadísticas'] : r.dup ? ['¿Duplicado?', 'warn', 'Mismo efectivo y Yape que otro cierre del día'] : ['Completo', 'ok', '']);
  const pasa = {
    todos: () => true, completo: (r) => r.completo && !r.anulado && !r.dup, obs: (r) => !r.anulado && (!r.completo || r.dup), anulado: (r) => r.anulado,
  };
  const bitacora = () => filas.filter((r) => enPeriodo(r) && pasa[est.estado](r)).sort((a, b) => b.fecha.localeCompare(a.fecha) || b.id - a.id);
  const monto = (c) => (c == null ? '—' : fmt(c));

  function pintarBitacora() {
    ui.estados.poner(est.estado);
    const rs = bitacora();
    ui.cuerpo.replaceChildren(...rs.map((r) => {
      const [texto, clase, ayuda] = estadoDe(r);
      return h('tr', { class: r.anulado || !r.completo ? 'fuera' : null },
        h('td', { text: fecha.corta(r.fecha) + (r.turno && r.turno !== 'Mañana' ? ' · ' + r.turno : '') }), h('td', { text: r.operador || '—' }),
        RUBROS.map(([k]) => h('td', { class: 'num', text: monto(r.rubro[k]) })), h('td', { class: 'num', text: monto(r.yape) }), h('td', { class: 'num', text: monto(r.efectivo) }),
        h('td', { class: 'num', text: r.n_op || '—' }), h('td', { class: 'num fuerte', text: r.completo ? fmt(r.venta) : '—' }),
        h('td', {}, h('span', { class: 'chip ' + clase, text: texto, title: ayuda })), h('td', { class: 'acc' }, h('button', { class: 'pill', type: 'button', text: 'Ver', onclick: () => detalle(r) })));
    }));
    if (!rs.length) ui.cuerpo.append(h('tr', {}, h('td', { colspan: 13, class: 'vacio', text: 'No hay cierres con este filtro.' })));
  }

  function detalle(r) {
    const [texto, clase] = estadoDe(r);
    const dato = (n, v) => [h('dt', { text: n }), h('dd', {}, v)];
    const lib = r.items.reduce((a, i) => a + cts(i.subtotal), 0);
    let salida = null;
    if (r.items.length) {
      // El reporte se vuelve a armar igual que el día del cierre.
      const sueltos = (c) => (c == null ? null : c / 100);
      try {
        const pdf = CAJA.reporte.hacer({
          items: r.items, dia: r.fecha, catalogo: CAJA.orden.catalogo, cfg: CAJA.reporte.cfg,
          cierre: { turno: r.turno, operador: r.operador, color: sueltos(r.rubro.color), a3: sueltos(r.rubro.a3), scan: sueltos(r.rubro.scan), espiral: sueltos(r.rubro.espiral), yape_plin: sueltos(r.yape), n_op: r.n_op, total_manual: sueltos(r.efectivo) },
        });
        salida = [h('h3', { text: 'Reporte' }), CAJA.salida.botones(pdf, CAJA.reporte.nombre(r.creado))];
      } catch (e) {
        salida = h('p', { class: 'nota mal', text: e.message });
      }
    }
    CAJA.dialogo({
      titulo: 'Cierre ' + r.id + ' · ' + fecha.larga(r.fecha), ancho: 620,
      contenido: [
        h('dl', { class: 'datos' }, dato('Turno', r.turno || '—'), dato('Operador', r.operador || '—'), dato('Hora', r.creado ? fecha.hora(r.creado) : '—'), dato('Estado', h('span', { class: 'chip ' + clase, text: texto })),
          RUBROS.map(([k, n]) => dato(n, sol(r.rubro[k]))), dato('Yape / Plin', sol(r.yape)), dato('Efectivo', sol(r.efectivo)), dato('Operaciones', r.n_op || '—'), dato('Venta', r.completo ? sol(r.venta) : '—')),
        r.anulado ? h('p', { class: 'nota mal', text: 'Anulado: ' + r.motivo }) : null,
        salida,
        h('h3', { text: 'Librería · ' + plural(r.items.length, 'producto', 'productos') }),
        r.items.length ? h('div', { class: 'tabla corta' }, h('table', {}, h('tbody', {}, r.items.map((i) => h('tr', {}, h('td', { text: i.nombre }), h('td', { class: 'num', text: String(i.cantidad) }), h('td', { class: 'num', text: sol(cts(i.subtotal)) }))), h('tr', { class: 'fuerte' }, h('td', { text: 'Total' }), h('td'), h('td', { class: 'num', text: sol(lib) }))))) : h('p', { class: 'nota', text: 'Sin productos.' })].flat().filter(Boolean),
      botones: [{ texto: 'Cerrar' }, r.anulado ? { texto: 'Restaurar', principal: true, hacer: (d) => { d.cerrar(); restaurar(r); return false; } } : { texto: 'Anular cierre', principal: true, peligro: true, hacer: (d) => { d.cerrar(); anular(r); return false; } }],
    });
  }

  function anular(r) {
    const motivo = h('textarea', { maxlength: 200, rows: 3, placeholder: 'Duplicado del cierre anterior', value: r.dup ? 'Duplicado de otro cierre del mismo día' : '' });
    const error = h('p', { class: 'nota mal', role: 'alert', hidden: true });
    CAJA.dialogo({
      titulo: 'Anular el cierre ' + r.id,
      contenido: [h('p', { text: 'Del ' + fecha.larga(r.fecha) + (r.completo ? ', venta ' + sol(r.venta) : '') + '. Saldrá de las estadísticas y se puede restaurar.' }), h('label', { class: 'campo' }, h('span', { text: 'Motivo' }), motivo), error],
      botones: [{ texto: 'Cancelar' }, { texto: 'Anular cierre', principal: true, peligro: true, hacer: async () => {
        const t = motivo.value.trim();
        error.hidden = false;
        if (t.length < 3) {
          error.textContent = 'Escribe el motivo (al menos 3 letras).';
          return false;
        }
        try {
          await CAJA.datos.anular(r.id, t);
        } catch (e) {
          error.textContent = e.message;
          return false;
        }
        aviso('Cierre ' + r.id + ' anulado');
        cargar();
        return true;
      } }],
    });
    motivo.focus();
  }

  async function restaurar(r) {
    if (!(await CAJA.preguntar('¿Restaurar el cierre ' + r.id + '?', 'Volverá a contar en las estadísticas.', 'Restaurar'))) return;
    try {
      await CAJA.datos.restaurar(r.id);
      aviso('Cierre ' + r.id + ' restaurado');
      cargar();
    } catch (e) {
      CAJA.fallo(e);
    }
  }

  function exportar() {
    const rs = bitacora();
    if (!rs.length) return aviso('No hay cierres para exportar.', { error: true });
    const n = (c) => (c == null ? '' : (c / 100).toFixed(2));
    CAJA.bajarCsv([['id', 'fecha', 'turno', 'operador', ...RUBROS.map(([k]) => k), 'yape_plin', 'efectivo', 'n_operaciones_agente', 'venta', 'estado', 'motivo_anulacion'],
      ...rs.map((r) => [r.id, r.fecha, r.turno, r.operador, ...RUBROS.map(([k]) => n(r.rubro[k])), n(r.yape), n(r.efectivo), r.n_op, r.completo ? n(r.venta) : '', estadoDe(r)[0], r.anulado ? r.motivo : ''])], 'caja_' + est.desde + '_a_' + est.hasta + '.csv');
    return undefined;
  }

  // ───────────────────────── Pantalla ─────────────────────────

  function montar(el) {
    ui = {};
    const elegir = (r) => {
      est.r = r;
      guardado.set(CLAVE, { r });
      cargar();
    };
    ui.rangos = CAJA.segmento(RANGOS, est.r, elegir, 'Periodo');
    ui.dia = h('input', { type: 'date', 'aria-label': 'Un día', onchange: (e) => e.target.value && elegir(e.target.value) });
    ui.operador = h('select', { 'aria-label': 'Operador', onchange: (e) => { est.op = e.target.value; pintar(); } });
    ui.periodo = h('p', { class: 'periodo' });
    ui.aviso = h('div', { class: 'aviso', role: 'status', hidden: true });
    ui.indicadores = h('div', { class: 'indicadores' });
    ui.estados = CAJA.segmento(ESTADOS, est.estado, (v) => { est.estado = v; pintarBitacora(); }, 'Estado');
    ui.cuerpo = h('tbody');
    const grafica = (nombre, titulo, clase, nota) => {
      ui[nombre] = h('div', { class: 'grafica' });
      ui[nombre + 'L'] = h('div');
      ui[nombre + 'T'] = h('h3', { text: titulo });
      return h('section', { class: 'card ' + (clase || '') }, h('header', { class: 'card-hd' }, ui[nombre + 'T'], h('span', { class: 'grow' }), ui[nombre + 'L']), nota ? h('p', { class: 'nota', text: nota }) : null, ui[nombre]);
    };
    const rubros = grafica('rubros', 'Rubros');
    ui.rubros.classList.replace('grafica', 'hbars');
    ui.rubrosNota = h('p', { class: 'nota' });
    rubros.append(ui.rubrosNota);
    ui.bitacora = h('section', { class: 'card' },
      h('header', { class: 'card-hd' }, h('h3', { text: 'Bitácora de cierres' }), h('span', { class: 'grow' }), ui.estados, h('button', { class: 'pill con-icono', type: 'button', onclick: exportar }, icono('bajar', 14), 'Exportar a Excel')),
      h('div', { class: 'tabla' }, h('table', { class: 'bitacora' }, h('thead', {}, h('tr', {}, h('th', { text: 'Fecha' }), h('th', { text: 'Operador' }), RUBROS.map(([, n]) => h('th', { class: 'num', text: n })), ['Yape', 'Efectivo', 'Op.', 'Venta'].map((n) => h('th', { class: 'num', text: n })), h('th', { text: 'Estado' }), h('th', { 'aria-label': 'Acciones' }))), ui.cuerpo)));
    ui.contenido = h('div', { class: 'estadisticas' }, ui.aviso, ui.indicadores,
      h('div', { class: 'dos' }, rubros, grafica('evolucion', 'Venta por día')),
      h('div', { class: 'dos iguales' }, grafica('composicion', 'Qué se vendió cada día'), grafica('pagos', 'Yape y efectivo')),
      grafica('semana', 'Frente al mismo día de la semana', '', 'Venta de cada día menos el promedio de los mismos días de las 8 semanas anteriores.'), ui.bitacora);
    el.append(h('header', { class: 'vista-hd' }, h('h2', { text: 'Estadísticas' }), h('span', { class: 'grow' }), ui.rangos, ui.dia, ui.operador), ui.periodo, ui.contenido);
  }

  CAJA.vistas.estadisticas = {
    nombre: 'Estadísticas', icono: 'estadisticas', admin: true, montar,
    async mostrar() {
      const g = await guardado.get(CLAVE);
      if (g && RANGOS.some(([v]) => v === g.r)) est.r = g.r;
      cargar();
    },
  };
})();
