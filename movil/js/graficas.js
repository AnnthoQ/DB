/**
 * ATH Caja - Gráficas en SVG: barras (una serie, apiladas o por encima y debajo de cero) con guía al pasar el puntero.
 *
 *   CAJA.graficas.columnas(contenedor, { dias, series, promedio, formato, max, ayuda, etiqueta })
 *     dias:   [{ corta, larga }]
 *     series: [{ nombre, color, valores: [número | null] }]   apiladas si hay más de una
 *     color puede ser una función (valor) => color
 *   CAJA.graficas.filas(contenedor, [{ nombre, color, valor, texto, detalle }])
 */
(() => {
  'use strict';

  const CAJA = globalThis.CAJA;
  const { h, s } = CAJA;

  /** Marcas redondas (1, 2 o 5 × 10ⁿ) que cubren de `lo` a `hi`. */
  function marcas(lo, hi, cuantas = 4) {
    const crudo = (hi - lo || 1) / cuantas;
    const p = 10 ** Math.floor(Math.log10(crudo));
    const paso = [1, 2, 5, 10].map((m) => m * p).find((v) => v >= crudo);
    const r = [];
    for (let v = Math.floor(lo / paso) * paso; v < hi + paso * 0.999; v += paso) r.push(Math.round(v * 1e6) / 1e6);
    return r;
  }

  const vacio = (c, texto) => c.replaceChildren(h('p', { class: 'vacio', text: texto }));

  /** Barra con la punta redondeada y la base recta. y0: base; y1: punta. */
  function barra(x, ancho, y0, y1, r) {
    const alto = Math.abs(y1 - y0);
    const k = Math.min(r, ancho / 2, alto);
    const d = y1 < y0 ? -1 : 1;
    return 'M' + x + ' ' + y0 + 'V' + (y1 - d * k) + 'Q' + x + ' ' + y1 + ' ' + (x + k) + ' ' + y1 + 'H' + (x + ancho - k) + 'Q' + (x + ancho) + ' ' + y1 + ' ' + (x + ancho) + ' ' + (y1 - d * k) + 'V' + y0 + 'Z';
  }

  const observados = new WeakMap();
  const vigia = new ResizeObserver((es) => {
    for (const e of es) {
      const o = observados.get(e.target);
      if (o && Math.abs(o.ancho - e.contentRect.width) > 1) dibujar(e.target, o.datos);
    }
  });

  function columnas(c, datos) {
    vigia.observe(c);
    dibujar(c, datos);
  }

  function dibujar(c, datos) {
    const { dias, series, promedio = null, formato = String, eje = formato, max = null, ayuda, etiqueta } = datos;
    const W = c.clientWidth;
    const H = c.clientHeight || 230;
    observados.set(c, { ancho: W, datos });
    if (W < 40) return; // todavía oculta: la dibuja el vigía al aparecer
    const M = { izq: 58, der: 8, sup: 10, inf: 24 };
    const sumas = dias.map((_, i) => series.reduce((a, x) => a + Math.max(0, x.valores[i] || 0), 0));
    const bajos = dias.map((_, i) => series.reduce((a, x) => a + Math.min(0, x.valores[i] || 0), 0));
    const ms = max != null ? marcas(0, max * 0.98) : marcas(Math.min(0, ...bajos), Math.max(promedio || 0, ...sumas, 0.01));
    const lo = ms[0];
    const hi = ms[ms.length - 1];
    const y = (v) => M.sup + ((hi - v) / (hi - lo)) * (H - M.sup - M.inf);
    const hueco = (W - M.izq - M.der) / dias.length;
    const ancho = Math.max(2, Math.min(24, hueco * 0.66));
    const x = (i) => M.izq + hueco * (i + 0.5);

    const raiz = s('svg', { viewBox: '0 0 ' + W + ' ' + H, width: W, height: H, role: 'img', 'aria-label': etiqueta });
    for (const v of ms) {
      raiz.append(s('line', { class: v === 0 ? 'eje' : 'guia', x1: M.izq, x2: W - M.der, y1: y(v), y2: y(v) }));
      raiz.append(s('text', { class: 'marca', x: M.izq - 8, y: y(v) + 4, 'text-anchor': 'end' }, eje(v)));
    }
    const cada = Math.ceil(46 / hueco);
    dias.forEach((d, i) => {
      if ((dias.length - 1 - i) % cada !== 0) return;
      const justo = x(i) + 20 > W; // la última, en columnas muy finas, se saldría
      raiz.append(s('text', { class: 'marca', x: justo ? W - 1 : x(i), y: H - 6, 'text-anchor': justo ? 'end' : 'middle' }, d.corta));
    });
    dias.forEach((_, i) => {
      let base = 0;
      const partes = series.map((q) => [q, q.valores[i]]).filter(([, v]) => v);
      partes.forEach(([q, v], k) => {
        const ultima = k === partes.length - 1;
        const y0 = y(base) - (k ? 2 : 0); // 2 px de fondo entre tramos
        base += v;
        const y1 = y(base);
        if (Math.abs(y1 - y(base - v)) < (k ? 2.5 : 0.5)) return;
        const color = typeof q.color === 'function' ? q.color(v) : q.color;
        raiz.append(s('path', { d: barra(x(i) - ancho / 2, ancho, y0, y1, ultima ? 4 : 0), style: 'fill:' + color }));
      });
    });
    if (promedio != null) raiz.append(s('line', { class: 'promedio', x1: M.izq, x2: W - M.der, y1: y(promedio), y2: y(promedio) }));

    // Guía: una franja por día, más ancha que la barra.
    const franja = s('rect', { class: 'franja', y: M.sup, width: hueco, height: H - M.sup - M.inf, visibility: 'hidden' });
    raiz.prepend(franja);
    const nube = h('div', { class: 'nube', hidden: true });
    let en = -1;
    const mostrar = (i) => {
      if (i === en) return;
      en = i;
      nube.hidden = i < 0;
      franja.setAttribute('visibility', i < 0 ? 'hidden' : 'visible');
      if (i < 0) return;
      franja.setAttribute('x', x(i) - hueco / 2);
      const filas = ayuda ? ayuda(i) : series.map((q) => [q.nombre, q.valores[i] == null ? '—' : formato(q.valores[i]), q.color]);
      nube.replaceChildren(h('b', { text: dias[i].larga }), ...filas.map(([n, v, color]) => h('span', {}, color ? h('i', { style: { background: color } }) : null, n ? h('em', { text: n }) : null, h('strong', { text: v }))));
      const w = nube.offsetWidth;
      nube.style.left = Math.max(0, Math.min(W - w, x(i) - w / 2)) + 'px';
      nube.style.top = '4px';
    };
    raiz.setAttribute('tabindex', '0');
    raiz.addEventListener('pointermove', (e) => {
      const px = e.clientX - raiz.getBoundingClientRect().left;
      mostrar(px < M.izq || px > W - M.der ? -1 : Math.min(dias.length - 1, Math.floor((px - M.izq) / hueco)));
    });
    raiz.addEventListener('pointerleave', () => mostrar(-1));
    raiz.addEventListener('blur', () => mostrar(-1));
    raiz.addEventListener('keydown', (e) => {
      const paso = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0;
      if (!paso) return;
      e.preventDefault();
      mostrar(Math.max(0, Math.min(dias.length - 1, en < 0 ? dias.length - 1 : en + paso)));
    });
    c.replaceChildren(raiz, nube);
  }

  const leyenda = (series) => h('div', { class: 'leyenda' }, series.map((q) => h('span', {}, h('i', { class: q.linea ? 'raya' : null, style: q.linea ? {} : { background: q.color } }), q.nombre)));

  /** Barras horizontales con su nombre y su valor al lado. */
  function filas(c, datos) {
    const max = Math.max(...datos.map((d) => d.valor), 1);
    c.replaceChildren(...datos.map((d) => h('div', { class: 'hbar', title: d.ayuda },
      h('span', { class: 'n', text: d.nombre }),
      h('span', { class: 'pista' }, h('i', { style: { width: (d.valor / max) * 100 + '%', background: d.color } })),
      h('b', { text: d.texto }), h('small', { text: d.detalle }), d.cola || null)));
  }

  CAJA.graficas = { columnas, filas, vacio, leyenda };
})();
