/**
 * ATH Caja - Sacar el reporte: imprimirlo por el programa ATH PRINT (dentro de la extensión), verlo o guardarlo.
 *
 * Usa el mismo cliente que los paneles de fotos y documentos (src/ath-host.js) y las mismas impresoras de
 * «Mis impresoras». En la web no hay programa: queda ver y guardar.
 */
(() => {
  'use strict';

  const CAJA = globalThis.CAJA;
  const { h, guardado } = CAJA;
  const PARTE = 512 * 1024;
  const CLAVE = 'caja_impresora';

  const host = () => globalThis.__WAI && globalThis.__WAI.host;
  if (CAJA.ext) document.head.append(h('script', { src: '../src/ath-host.js' }));

  const base64 = (blob) => new Promise((ok, mal) => {
    const r = new FileReader();
    r.onload = () => ok(String(r.result).split(',')[1] || '');
    r.onerror = () => mal(r.error);
    r.readAsDataURL(blob);
  });
  const sha256 = async (blob) => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', await blob.arrayBuffer())), (b) => b.toString(16).padStart(2, '0')).join('');

  /** Impresoras que se pueden usar: { lista: [nombre], elegida } o null si no hay programa. */
  async function impresoras() {
    if (!host() || !(await host().ready())) return null;
    const r = await host().call('doc_printers', {});
    host().sawVersion(r.version);
    const cfg = (await guardado.get('wai_docs_printer_cfg')) || {};
    const lista = (r.printers || []).filter((p) => !(cfg[p] && cfg[p].hidden));
    const antes = await guardado.get(CLAVE);
    return { lista, elegida: lista.includes(antes) ? antes : lista.includes(r.default) ? r.default : lista[0] || '' };
  }

  /** Manda el PDF a tamaño real, en B/N y a una cara. Lanza si falla; { code: 'duda' } si no se sabe cómo terminó. */
  async function mandar(pdf, impresora, papel, avance) {
    const w = host();
    const key = await sha256(pdf);
    avance('Enviando al programa…');
    const n = Math.max(1, Math.ceil(pdf.size / PARTE));
    for (let i = 0; i < n; i++) await w.call('doc_put', { key, name: 'cierre.pdf', mime: 'application/pdf', part: { i, n }, data: await base64(pdf.slice(i * PARTE, (i + 1) * PARTE)) }, 90000);
    let st = await w.call('doc_convert', { key, profile: 'normal' });
    while (st.state === 'cola' || st.state === 'convirtiendo') {
      await CAJA.esperar(200);
      st = await w.call('doc_status', { key });
    }
    if (st.state === 'error') throw new Error(st.error || 'el programa no pudo leer el reporte');
    const titulo = 'Cierre de caja ' + CAJA.fecha.hoy();
    st = await w.print({
      items: [{ key, pages: [], name: titulo }], printer: impresora, duplex: 'simple', color: false, blankBetween: false, copies: 1, title: titulo,
      layout: { mode: 'normal', sizing: 'real', paper: papel.toLowerCase(), orientation: 'auto' },
    }, (s) => avance(w.printLabel(s)));
    if (st.state === 'duda') throw Object.assign(new Error('Se perdió el contacto con el programa. Mira la impresora antes de repetir.'), { code: 'duda' });
    if (st.state === 'error') throw new Error((st.error || 'no se pudo imprimir') + (st.done ? '. Salieron ' + st.done + ' de ' + st.total + ' hojas' : ''));
  }

  function ver(pdf) {
    const url = URL.createObjectURL(pdf);
    if (!window.open(url, '_blank')) CAJA.aviso('Permite las ventanas emergentes para ver el PDF.', { error: true });
    setTimeout(() => URL.revokeObjectURL(url), 120000);
  }

  /** Botones para un reporte: Imprimir (con su impresora), Ver y Guardar. Nodo listo para poner en un diálogo. */
  function botones(pdf, nombre) {
    const estado = h('p', { class: 'nota', role: 'status', hidden: true });
    const decir = (t, mal) => {
      estado.hidden = !t;
      estado.textContent = t;
      estado.classList.toggle('mal', !!mal);
    };
    const caja = h('div', { class: 'salida' });
    const guardar = h('button', { class: 'pill', type: 'button', text: 'Guardar PDF', onclick: () => CAJA.bajarArchivo(pdf, nombre) });
    const mirar = h('button', { class: 'pill', type: 'button', text: 'Ver PDF', onclick: () => ver(pdf) });
    caja.append(h('div', { class: 'fila' }, mirar, guardar), estado);
    impresoras().then((r) => {
      if (!r || !r.lista.length) return;
      const lista = h('select', { 'aria-label': 'Impresora', onchange: (e) => guardado.set(CLAVE, e.target.value) }, r.lista.map((p) => h('option', { value: p, text: p, selected: p === r.elegida })));
      const boton = h('button', { class: 'primary', type: 'button', text: 'Imprimir' });
      boton.addEventListener('click', () => CAJA.ocupado(boton, async () => {
        try {
          await mandar(pdf, lista.value, CAJA.reporte.cfg.papel, (t) => { boton.textContent = t; });
          decir('Enviado a ' + lista.value + '.');
        } catch (e) {
          decir((e.code === 'duda' ? '' : 'No se pudo imprimir: ') + e.message, true);
        } finally {
          boton.textContent = 'Imprimir';
        }
      }));
      caja.prepend(h('div', { class: 'fila' }, lista, boton));
    }).catch(() => null);
    return caja;
  }

  CAJA.salida = { botones, ver };
})();
