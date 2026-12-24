/**
 * ATH Caja - Modo de prueba (?demo): datos inventados en el navegador. Nunca toca la base.
 *
 *   ?demo                 entra como administrador
 *   ?demo=trabajador      entra como trabajador
 *   ?demo=entrar          empieza en la pantalla de entrada (código y contraseña: demo)
 *
 * CAJA.prueba permite ensayar fallos: { red: true } corta la conexión, { otro(campo, valor) } escribe en el
 * borrador como si fuera otro equipo, { cierreDudoso: true } cierra la caja pero no llega la respuesta.
 */
(() => {
  'use strict';

  const CAJA = globalThis.CAJA;
  if (!CAJA.demo) return;
  const { fecha, esperar, ErrorDatos } = CAJA;

  const modo = new URLSearchParams(location.search).get('demo');
  let rol = modo === 'trabajador' ? 'trabajador' : 'admin';
  let dentro = modo !== 'entrar';
  let oyente = null;

  // ── Catálogo inventado
  const NOMBRES = [
    ['Anillado chico', 2.5, 41], ['Anillado grande', 4.5, 41], ['Archivador de palanca', 9.5, 3], ['Block A4 cuadriculado', 6, 5], ['Borrador blanco', 0.5, 6],
    ['Cartulina blanca', 0.7, 8], ['Cartulina de color', 0.8, 8], ['Cinta adhesiva', 1.5, 9], ['Clips (caja)', 2, 10], ['Compás metálico', 7.5, 11],
    ['Corrector líquido', 2.5, 12], ['Cuaderno A4', 6.5, 14], ['Cuaderno A5', 4, 14], ['Cúter', 2, 15], ['Engrapador', 12, 18],
    ['Escuadra 45°', 2.5, 19], ['Espiral 12 mm', 1, 40], ['Folder manila', 0.8, 21], ['Goma en barra', 3, 22], ['Grapas 26/6', 3.5, 23],
    ['Hojas A4 (100)', 4, 24], ['Hojas milimetradas', 0.3, 24], ['Impresión A3', 1, 45], ['Lapicero azul', 1, 27], ['Lapicero negro', 1, 27],
    ['Lapicero rojo', 1, 27], ['Lápiz 2B', 1, 28], ['Memoria USB 32 GB', 25, 30], ['Mica A4', 0.5, 31], ['Micas para fotocheck', 1.5, 31],
    ['Notas adhesivas', 3.5, 33], ['Papel bond A3', 0.4, 34], ['Papel fotográfico', 2, 34], ['Pilas AA (par)', 4.5, 35], ['Plumón para pizarra', 3.5, 36],
    ['Plumones finos (12)', 9, 36], ['Portaminas 0.5', 4, 37], ['Regla 30 cm', 1.5, 38], ['Resaltador', 2.5, 39], ['Sobre manila A4', 0.6, 42],
    ['Tajador', 0.5, 43], ['Tijera', 3.5, 44], ['Vinifan', 5, null],
  ];
  const productos = NOMBRES.map(([producto, precio, pg], i) => ({ id: i + 1, producto, precio, pg }));
  let sigItem = 1;
  let orden = [];
  let borrador = {};

  // ── Cierres inventados: 75 días, uno sin montos, un duplicado y un anulado
  let semilla = 20261120;
  const azar = () => (semilla = (semilla * 1664525 + 1013904223) % 4294967296) / 4294967296;
  const entre = (a, b) => Math.round((a + azar() * (b - a)) * 10) / 10;
  const cierres = [];
  const hoy = fecha.hoy();
  for (let i = 75; i >= 0; i--) {
    const f = fecha.sumar(hoy, -i);
    if (fecha.semana(f) === 0) continue;
    const items = NOMBRES.filter(() => azar() < 0.16).map(([nombre, precio], k) => {
      const cantidad = 1 + Math.floor(azar() * 5);
      return { producto_id: k + 1, nombre, cantidad, subtotal: Math.round(cantidad * precio * 100) / 100 };
    });
    const c = {
      id: 1000 + cierres.length, fecha: f, turno: azar() < 0.85 ? 'Mañana' : 'Tarde', operador: ['Ana', 'Luis', 'Rosa'][Math.floor(azar() * 3)],
      libreria: Math.round(items.reduce((a, x) => a + x.subtotal, 0) * 100) / 100, color: entre(15, 70), a3: azar() < 0.7 ? entre(3, 30) : null, scan: azar() < 0.5 ? entre(0.5, 8) : null,
      espiral: azar() < 0.6 ? entre(3, 30) : null, yape: entre(80, 260), efectivo: entre(90, 250), n_op: String(2 + Math.floor(azar() * 11)),
      anulado: false, anulado_motivo: null, items, created_at: f + 'T18:' + String(10 + Math.floor(azar() * 45)) + ':00Z',
    };
    if (i === 9) Object.assign(c, { yape: null, efectivo: null, color: null, a3: null, scan: null, espiral: null, n_op: '' });
    cierres.push(c);
    if (i === 4) cierres.push(Object.assign({}, c, { id: c.id + 1, created_at: f + 'T18:59:00Z' }));
    if (i === 12) Object.assign(c, { anulado: true, anulado_motivo: 'Prueba de un cierre' });
  }
  const conMontos = (c) => c.efectivo != null || c.yape != null;
  const vista = (c) => Object.assign({}, c, {
    completo: conMontos(c),
    venta: Math.round(((c.efectivo || 0) + (c.yape || 0)) * 100) / 100,
    ops_agente: /^\d+$/.test(c.n_op || '') ? Number(c.n_op) : null,
    posible_duplicado: conMontos(c) && cierres.some((d) => d.fecha === c.fecha && d.id !== c.id && !d.anulado && d.efectivo === c.efectivo && d.yape === c.yape),
  });

  // ── Contómetros inventados
  const IMPRESORAS = [
    { id: 'negro', nombre: 'NEGRO', modelo: 'Canon iR-ADV 8595 III', c: [['101', 'Total 1', 1263211], ['504', 'Lectura (Pequeño)', 126079]] },
    { id: 'c7570', nombre: 'CANON C7570', modelo: 'Canon iR-ADV C7570', c: [['101', 'Total 1', 1522611], ['102', 'Total 2', 1537919]] },
    { id: 'konica920', nombre: 'KONICA MINOLTA 920', modelo: 'Konica Minolta bizhub PRO 920', c: [['tc', 'Total Count', 12695477], ['op', 'Output Paper Count', 7795523]] },
  ];
  const lectura = (dias) => IMPRESORAS.map((i) => ({ id: i.id, nombre: i.nombre, modelo: i.modelo, ok: true, contadores: i.c.map(([clave, nombre, valor], j) => ({ clave, nombre, valor: valor - dias * (900 + j * 150) })) }));
  let lecturas = [[1, ''], [7, 'Cambio de tóner NEGRO'], [14, ''], [21, ''], [30, 'Inicio de mes']].map(([d, nota], i) => ({ id: 5 - i, fecha: new Date(Date.now() - d * 864e5).toISOString(), nota, impresoras: lectura(d) }));
  let pedido = null;

  // ── La base de mentira
  const prueba = (CAJA.prueba = { red: false, cierreDudoso: false, llamadas: [], otro: null });
  const turno = async (nombre, args) => {
    await esperar(60 + Math.random() * 90);
    prueba.llamadas.push([nombre, args]);
    if (prueba.red) throw new ErrorDatos('Sin conexión con la base. Revisa el internet e intenta de nuevo.', { red: true });
  };
  const copia = (v) => JSON.parse(JSON.stringify(v));
  const avisar = (tabla, fila) => setTimeout(() => oyente && !prueba.red && oyente.tabla(tabla, copia(fila || {})), 30);

  prueba.otro = (campo, valor) => {
    borrador[campo] = valor;
    avisar('caja_borrador', { id: 1, datos: borrador, origen: 'otro-equipo' });
  };
  prueba.cortar = (si) => {
    prueba.red = si;
    if (oyente) oyente[si ? 'cortado' : 'conectado']();
  };

  CAJA.datos = {
    async entrar(codigo, clave) {
      await turno('entrar', { codigo });
      if (codigo !== 'demo' || clave !== 'demo') throw new ErrorDatos('Código o contraseña incorrectos.', { estado: 400 });
      dentro = true;
    },
    async salir() {
      dentro = false;
      oyente = null;
    },
    haySesion: async () => dentro,
    codigo: () => 'demo',
    alCerrarse() {},
    async rol() {
      await turno('rol');
      return rol;
    },
    async productos() {
      await turno('productos');
      return copia(productos).sort((a, b) => a.producto.localeCompare(b.producto, 'es'));
    },
    async guardarProducto(p) {
      await turno('guardarProducto', p);
      if (!p.id) p = Object.assign({}, p, { id: productos.length + 1 });
      const i = productos.findIndex((x) => x.id === p.id);
      productos[i < 0 ? productos.length : i] = p;
      return copia(p);
    },
    async orden() {
      await turno('orden');
      return copia(orden);
    },
    async ajustar(id, delta) {
      await turno('ajustar', { id, delta });
      const p = productos.find((x) => x.id === id);
      const it = orden.find((x) => x.producto_id === id);
      if (it) it.cantidad += delta;
      else if (delta > 0) orden.push({ id: sigItem++, producto_id: id, nombre: p.producto, cantidad: delta, precio_unitario: p.precio });
      orden = orden.filter((x) => x.cantidad > 0);
      avisar('caja_items');
    },
    async borrador() {
      await turno('borrador');
      return copia(borrador);
    },
    async borradorSet(campo, valor, origen) {
      await turno('borradorSet', { campo, valor });
      if (valor.length > 60) throw new ErrorDatos('El valor es demasiado largo', { estado: 400, codigo: 'P0001' });
      if (valor === '') delete borrador[campo];
      else borrador[campo] = valor;
      avisar('caja_borrador', { id: 1, datos: borrador, origen });
    },
    async cerrar(p) {
      await turno('cerrar', p);
      const items = orden.map((i) => ({ producto_id: i.producto_id, nombre: i.nombre, cantidad: i.cantidad, subtotal: Math.round(i.cantidad * i.precio_unitario * 100) / 100 }));
      const id = 1 + Math.max(...cierres.map((c) => c.id));
      cierres.push({ id, fecha: fecha.hoy(), turno: p.turno, operador: p.operador, libreria: items.reduce((a, i) => a + i.subtotal, 0), color: p.color, a3: p.a3, scan: p.scan, espiral: p.espiral, yape: p.yape_plin, efectivo: p.total_manual, n_op: p.n_op, anulado: false, anulado_motivo: null, items, created_at: new Date().toISOString() });
      orden = [];
      borrador = {};
      avisar('caja_items');
      avisar('caja_borrador', { id: 1, datos: {}, origen: null });
      if (prueba.cierreDudoso) throw new ErrorDatos('Sin conexión con la base. Revisa el internet e intenta de nuevo.', { red: true });
      return { id, items };
    },
    async cierres(desde, hasta) {
      await turno('cierres', { desde, hasta });
      return copia(cierres.filter((c) => c.fecha >= desde && c.fecha <= hasta).map(vista));
    },
    async anular(id, motivo) {
      await turno('anular', { id, motivo });
      Object.assign(cierres.find((c) => c.id === id), { anulado: true, anulado_motivo: motivo });
    },
    async restaurar(id) {
      await turno('restaurar', { id });
      Object.assign(cierres.find((c) => c.id === id), { anulado: false, anulado_motivo: null });
    },
    async agente() {
      await turno('agente');
      return { configurado: true, visto_en: new Date().toISOString(), ahora: new Date().toISOString() };
    },
    async solicitarLectura() {
      await turno('solicitarLectura');
      const s = (pedido = { id: Date.now(), estado: 'pendiente', pedido_en: new Date().toISOString() });
      setTimeout(() => { s.estado = 'leyendo'; }, 1200);
      setTimeout(() => {
        const r = lectura(0);
        r[2] = { id: r[2].id, nombre: r[2].nombre, modelo: r[2].modelo, ok: false, error: 'Sin respuesta de la impresora' };
        Object.assign(s, { estado: 'listo', resuelto_en: new Date().toISOString(), resultado: { impresoras: r } });
      }, 2600);
      return s.id;
    },
    async solicitud() {
      await turno('solicitud');
      return copia(pedido);
    },
    async lecturas() {
      await turno('lecturas');
      return copia(lecturas).sort((a, b) => b.fecha.localeCompare(a.fecha));
    },
    async guardarLectura(solicitud, nota) {
      await turno('guardarLectura', { solicitud, nota });
      lecturas.push({ id: Date.now(), fecha: pedido.resuelto_en, nota, impresoras: pedido.resultado.impresoras, solicitud_id: solicitud });
    },
    async borrarLectura(id) {
      await turno('borrarLectura', { id });
      lecturas = lecturas.filter((l) => l.id !== id);
    },
    escuchar(o) {
      oyente = o;
      setTimeout(() => oyente === o && o.conectado(), 100);
    },
    dejarDeEscuchar() {
      oyente = null;
    },
  };
})();
