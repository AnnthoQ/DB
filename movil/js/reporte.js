/**
 * ATH Caja - Reporte del cierre en PDF, sin librerías.
 *
 * Dos hojas con la misma geometría de siempre (se pega en el cuaderno): la tabla de productos en el orden del
 * Kardex y el resumen del turno. Sólo usa las letras propias del PDF (Helvetica) y líneas.
 *
 *   CAJA.reporte.hacer({ items, cierre, fecha, catalogo, cfg })  → Blob application/pdf (lanza si los márgenes no caben)
 */
(() => {
  'use strict';

  const CAJA = globalThis.CAJA;

  // Anchos de Helvetica (milésimas de cuerpo) para los códigos 32 a 255 de WinAnsi.
  const ANCHOS = {
    normal: '278 278 355 556 556 889 667 191 333 333 389 584 278 333 278 278 556 556 556 556 556 556 556 556 556 556 278 278 584 584 584 556 1015 667 667 722 722 667 611 778 722 278 500 667 556 833 722 778 667 778 722 667 611 722 667 944 667 667 611 278 278 278 469 556 333 556 556 500 556 556 278 556 556 222 222 500 222 833 556 556 556 556 333 500 278 556 500 722 500 500 500 334 260 334 584 278 556 278 222 556 333 1000 556 556 333 1000 667 333 1000 278 611 278 278 222 222 333 333 350 556 1000 333 1000 500 333 944 278 500 667 278 333 556 556 556 556 260 556 333 737 370 556 584 333 737 552 400 549 333 333 333 576 537 333 333 333 365 556 834 834 834 611 667 667 667 667 667 667 1000 722 667 667 667 667 278 278 278 278 722 722 778 778 778 778 778 584 778 722 722 722 722 667 667 611 556 556 556 556 556 556 889 500 556 556 556 556 278 278 278 278 556 556 556 556 556 556 556 549 611 556 556 556 556 500 556 500',
    negrita: '278 333 474 556 556 889 722 238 333 333 389 584 278 333 278 278 556 556 556 556 556 556 556 556 556 556 333 333 584 584 584 611 975 722 722 722 722 667 611 778 722 278 556 722 611 833 722 778 667 778 722 667 611 722 667 944 667 667 611 333 278 333 584 556 333 556 611 556 611 556 333 611 611 278 278 556 278 889 611 611 611 611 389 556 333 611 556 778 556 556 500 389 280 389 584 278 556 278 278 556 500 1000 556 556 333 1000 667 333 1000 278 611 278 278 278 278 500 500 350 556 1000 333 1000 556 333 944 278 500 667 278 333 556 556 556 556 280 556 333 737 370 556 584 333 737 552 400 549 333 333 333 576 556 333 333 333 365 556 834 834 834 611 722 722 722 722 722 722 1000 722 667 667 667 667 278 278 278 278 722 722 778 778 778 778 778 584 778 722 722 722 722 667 667 611 556 556 556 556 556 556 889 556 556 556 556 556 278 278 278 278 611 611 611 611 611 611 611 549 611 611 611 611 611 556 611 556',
  };
  for (const k of Object.keys(ANCHOS)) ANCHOS[k] = ANCHOS[k].split(' ').map(Number);
  ANCHOS.cursiva = ANCHOS.normal; // la oblicua mide lo mismo

  const CP1252 = { '€': 128, '‚': 130, 'ƒ': 131, '„': 132, '…': 133, '†': 134, '‡': 135, 'ˆ': 136, '‰': 137, 'Š': 138, '‹': 139, 'Œ': 140, 'Ž': 142, '‘': 145, '’': 146, '“': 147, '”': 148, '•': 149, '–': 150, '—': 151, '˜': 152, '™': 153, 'š': 154, '›': 155, 'œ': 156, 'ž': 158, 'Ÿ': 159 };
  const bytes = (t) => Array.from(String(t).normalize('NFC'), (c) => {
    const n = c.codePointAt(0);
    return CP1252[c] || (n >= 32 && n < 127) || (n >= 160 && n < 256) ? CP1252[c] || n : 63;
  });

  // ───────────────────────── Escritor de PDF ─────────────────────────

  const n2 = (v) => String(Math.round(v * 1000) / 1000);
  const FUENTES = { normal: 'F1', negrita: 'F2', cursiva: 'F3' };

  class Pdf {
    constructor(W, H, grosor) {
      Object.assign(this, { W, H, grosor, hojas: [], fuente: 'normal', cuerpo: 12 });
      this.hoja();
    }
    hoja() {
      this.hojas.push([n2(this.grosor) + ' w']);
    }
    letra(fuente, cuerpo) {
      this.fuente = fuente;
      this.cuerpo = cuerpo;
    }
    ancho(t) {
      return (bytes(t).reduce((a, b) => a + ANCHOS[this.fuente][b - 32], 0) * this.cuerpo) / 1000;
    }
    /** x, y: línea base, medidas desde la esquina superior izquierda. */
    texto(t, x, y, lado) {
      if (lado) x -= this.ancho(t) * (lado === 'centro' ? 0.5 : 1);
      const crudo = bytes(t).map((b) => (b === 40 || b === 41 || b === 92 ? '\\' : '') + String.fromCharCode(b)).join('');
      this.hojas[this.hojas.length - 1].push('BT /' + FUENTES[this.fuente] + ' ' + n2(this.cuerpo) + ' Tf ' + n2(x) + ' ' + n2(this.H - y) + ' Td (' + crudo + ') Tj ET');
    }
    linea(x1, y1, x2, y2) {
      this.hojas[this.hojas.length - 1].push(n2(x1) + ' ' + n2(this.H - y1) + ' m ' + n2(x2) + ' ' + n2(this.H - y2) + ' l S');
    }
    blob() {
      const objetos = [];
      const N = this.hojas.length;
      objetos[1] = '<</Type/Catalog/Pages 2 0 R>>';
      objetos[2] = '<</Type/Pages/Count ' + N + '/Kids[' + this.hojas.map((_, i) => 6 + i * 2 + ' 0 R').join(' ') + ']>>';
      ['Helvetica', 'Helvetica-Bold', 'Helvetica-Oblique'].forEach((f, i) => { objetos[3 + i] = '<</Type/Font/Subtype/Type1/BaseFont/' + f + '/Encoding/WinAnsiEncoding>>'; });
      this.hojas.forEach((h, i) => {
        const c = h.join('\n');
        objetos[6 + i * 2] = '<</Type/Page/Parent 2 0 R/MediaBox[0 0 ' + n2(this.W) + ' ' + n2(this.H) + ']/Resources<</Font<</F1 3 0 R/F2 4 0 R/F3 5 0 R>>>>/Contents ' + (7 + i * 2) + ' 0 R>>';
        objetos[7 + i * 2] = '<</Length ' + c.length + '>>stream\n' + c + '\nendstream';
      });
      let t = '%PDF-1.4\n%\xe2\xe3\xcf\xd3\n';
      const sitio = [];
      for (let i = 1; i < objetos.length; i++) {
        sitio[i] = t.length;
        t += i + ' 0 obj' + objetos[i] + 'endobj\n';
      }
      const xref = t.length;
      t += 'xref\n0 ' + objetos.length + '\n0000000000 65535 f \n';
      for (let i = 1; i < objetos.length; i++) t += String(sitio[i]).padStart(10, '0') + ' 00000 n \n';
      t += 'trailer<</Size ' + objetos.length + '/Root 1 0 R>>\nstartxref\n' + xref + '\n%%EOF';
      return new Blob([Uint8Array.from(t, (c) => c.charCodeAt(0))], { type: 'application/pdf' });
    }
  }

  // ───────────────────────── Medidas ─────────────────────────

  const CM = 28.3465;
  const PAPEL = { A4: [595.28, 841.89], A5: [419.53, 595.28] };
  const INICIAL = { papel: 'A5', escala: 'auto', soloOcupadas: true, h1: { sup: 3.5, inf: 4, izq: 3.5, der: 1 }, h2: { sup: 2.5, inf: 4, izq: 1, der: 2 } };
  const CLAVE = 'cfg'; // la misma de la caja anterior: conserva los ajustes de cada equipo

  const completar = (g) => Object.assign({}, INICIAL, g, { h1: Object.assign({}, INICIAL.h1, g && g.h1), h2: Object.assign({}, INICIAL.h2, g && g.h2) });

  /** Medidas según los ajustes. El diseño es para A4; s lo escala al papel elegido. */
  function medidas(cfg) {
    const [W, H] = PAPEL[cfg.papel] || PAPEL.A5;
    const s = cfg.escala === 'auto' ? W / PAPEL.A4[0] : cfg.escala / 100;
    const { h1: a, h2: b } = cfg;
    const L = a.izq * CM, T = a.sup * CM, RH = 15 * s, GAP = 18 * s;
    const bw = (W - L - a.der * CM - GAP) / 2;
    const mr = Math.floor((H - T - a.inf * CM - 30 * s) / RH);
    if (bw < 60 * s || mr < 3) throw new Error('Los márgenes de la hoja 1 dejan muy poco espacio para la tabla.');
    const L2 = b.izq * CM, R2 = W - b.der * CM, T2 = b.sup * CM;
    if (R2 - L2 < 200 * s || H - b.inf * CM - T2 < 300 * s) throw new Error('Los márgenes de la hoja 2 dejan muy poco espacio para el resumen.');
    return { W, H, s, L, T, RH, GAP, bw, mr, L2, R2, T2 };
  }

  /** Por página del Kardex, como el cuaderno; las que no tienen página van al final. */
  function ordenKardex(items, catalogo) {
    const porId = new Map(catalogo.map((p) => [p.id, p.pg]));
    const porNombre = new Map(catalogo.map((p) => [CAJA.norm(p.producto), p.pg]));
    const pg = (i) => {
      const v = porId.has(i.producto_id) ? porId.get(i.producto_id) : porNombre.get(CAJA.norm(i.nombre));
      return v == null || v === '' ? Infinity : Number(v);
    };
    // Dos «sin página» restan Infinity − Infinity = NaN: por eso se comparan antes de restar.
    return items.map((i) => [pg(i), i]).sort(([a, x], [b, y]) => (a === b ? 0 : a - b) || x.nombre.localeCompare(y.nombre, 'es')).map((x) => x[1]);
  }

  function hacer({ items, cierre: f, dia, catalogo, cfg }) {
    const { W, H, s, L, T, RH, GAP, bw, mr, L2, R2, T2 } = medidas(cfg);
    const d = new Pdf(W, H, 0.6 * s);
    const lineas = ordenKardex(items, catalogo);
    const total = lineas.reduce((a, i) => a + CAJA.cts(i.subtotal), 0) / 100;
    const cols = [0.5556, 0.1605, 0.2839].map((x) => bw * x);
    const recorta = (t, w) => {
      if (d.ancho(t) <= w) return t;
      while (t.length > 1 && d.ancho(t + '…') > w) t = t.slice(0, -1);
      return t.trimEnd() + '…';
    };
    /** Una columna de la tabla; con soloOcupadas, sólo las filas con producto. */
    const bloque = (x, its, arriba, filas) => {
      const n = cfg.soloOcupadas ? its.length : filas;
      if (!n) return;
      d.letra('normal', 8.5 * s);
      for (let i = 0; i < n; i++) {
        const y = arriba + i * RH;
        const it = its[i];
        if (it) {
          let cx = x;
          [recorta(it.nombre, cols[0] - 6 * s), String(Math.round(it.cantidad)), 'S/ ' + Number(it.subtotal).toFixed(2)].forEach((v, k) => {
            d.texto(v, cx + 3 * s, y + RH - 4 * s);
            cx += cols[k];
          });
        }
        d.linea(x, y + RH, x + bw, y + RH);
      }
      d.linea(x, arriba, x + bw, arriba);
      let cx = x;
      for (const w of [0, ...cols]) {
        cx += w;
        d.linea(cx, arriba, cx, arriba + RH * n);
      }
    };

    // Hoja 1 (y las que hagan falta): productos en dos columnas.
    let resto = lineas;
    for (let primera = true; ; primera = false) {
      if (!primera) {
        d.hoja();
        d.letra('cursiva', 8 * s);
        d.texto('(continuación)', L, T + RH - 4 * s);
      }
      const arriba = primera ? T : T + RH;
      const filas = primera ? mr : mr - 1;
      const izq = resto.slice(0, filas);
      bloque(L, izq, arriba, filas);
      bloque(L + bw + GAP, resto.slice(filas, 2 * filas), arriba, filas);
      resto = resto.slice(2 * filas);
      if (resto.length) continue;
      d.letra('negrita', 11 * s);
      d.texto('TOTAL : S/ ' + total.toFixed(2), L, arriba + RH * (cfg.soloOcupadas ? izq.length : filas) + 22 * s);
      break;
    }

    // Hoja 2: resumen. Sólo los montos ingresados; «Impresión» va siempre al final y en blanco (se llena a mano).
    d.hoja();
    const cx = (L2 + R2) / 2, y0 = T2 + 18 * s, y = y0 + 103 * s, fa = 26 * s;
    d.letra('negrita', 18 * s);
    d.texto('SENATI', cx, y0, 'centro');
    d.letra('normal', 14 * s);
    d.texto(CAJA.fecha.reporte(dia), cx, y0 + 26 * s, 'centro');
    d.letra('normal', 12 * s);
    d.texto('Turno: ' + f.turno + (f.operador ? ' — ' + f.operador : ''), cx, y0 + 48 * s, 'centro');
    const izq = ['Librería: S/ ' + total.toFixed(2)];
    const der = [];
    for (const [t, v] of [['Color: ', f.color], ['A3 : ', f.a3], ['Scan : ', f.scan], ['Espiral : ', f.espiral]]) if (v != null) izq.push(t + 'S/ ' + v.toFixed(2));
    izq.push('Impresión :');
    if (f.yape_plin != null) der.push('YAPE/PLIN', 'S/ ' + f.yape_plin.toFixed(2));
    if (f.n_op) der.push('N° OP.', f.n_op);
    izq.forEach((t, k) => d.texto(t, L2, y + k * fa));
    der.forEach((t, k) => d.texto(t, R2, y + k * fa, 'derecha'));
    if (f.total_manual != null) {
      d.letra('negrita', 15 * s);
      d.texto('TOTAL : S/ ' + f.total_manual.toFixed(2), cx, y + (Math.max(izq.length, der.length) - 1) * fa + 60 * s, 'centro');
    }
    return d.blob();
  }

  let cfg = completar(null);
  CAJA.reporte = {
    INICIAL, medidas, hacer,
    get cfg() {
      return cfg;
    },
    async cargarCfg() {
      cfg = completar(await CAJA.guardado.get(CLAVE));
    },
    async guardarCfg(nueva) {
      cfg = completar(nueva);
      await CAJA.guardado.set(CLAVE, cfg);
    },
    /** SENATI_CAJA_20261224_183005.pdf */
    nombre: (cuando = new Date()) => 'SENATI_CAJA_' + CAJA.fecha.de(cuando).replace(/-/g, '') + '_' + new Intl.DateTimeFormat('en-GB', { timeZone: 'America/Lima', hour: '2-digit', minute: '2-digit', second: '2-digit' }).format(new Date(cuando)).replace(/:/g, '') + '.pdf',
  };
})();
