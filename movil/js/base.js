/**
 * ATH Caja - Piezas comunes: DOM, iconos, dinero, fechas, avisos, diálogos y lo que se guarda en este equipo.
 *
 * La caja es una sola página con dos sitios donde vive: dentro de la extensión (se abre encima de WhatsApp Web,
 * ver src/caja.js) y en la web (GitHub Pages, ver tools/armar-caja-web.py). Lo que cambia entre los dos sale de
 * CAJA.ext. Sin librerías: JavaScript plano que entiende Chrome 100.
 */
(() => {
  'use strict';

  const CAJA = (globalThis.CAJA = { vistas: {} });
  const SVG = 'http://www.w3.org/2000/svg';

  /** true dentro de la extensión de Chrome. */
  CAJA.ext = (() => {
    try {
      return location.protocol === 'chrome-extension:' && !!chrome.runtime.id;
    } catch (e) {
      return false;
    }
  })();
  /** ?demo: datos inventados en el navegador; nunca toca la base. */
  CAJA.demo = new URLSearchParams(location.search).has('demo');
  /** true cuando va metida en otra página (WhatsApp Web). */
  CAJA.dentro = window.parent !== window;

  // ───────────────────────── DOM ─────────────────────────

  /** h('button', { class, text, onclick, dataset, style, ...atributos }, ...hijos). Sin innerHTML. */
  function h(tag, props, ...kids) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(props || {})) {
      if (v == null || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k === 'text') el.textContent = v;
      else if (k === 'value') el.value = v;
      else if (k === 'dataset') Object.assign(el.dataset, v);
      else if (k === 'style') {
        for (const [p, val] of Object.entries(v)) {
          if (p.startsWith('--')) el.style.setProperty(p, val);
          else el.style[p] = val;
        }
      } else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
      else el.setAttribute(k, v === true ? '' : String(v));
    }
    for (const kid of kids.flat(2)) if (kid != null && kid !== false) el.append(kid);
    return el;
  }

  /** Elemento SVG: s('rect', { x, y, ... }, ...hijos). */
  function s(tag, attrs, ...kids) {
    const el = document.createElementNS(SVG, tag);
    for (const [k, v] of Object.entries(attrs || {})) if (v != null) el.setAttribute(k, String(v));
    for (const kid of kids.flat()) if (kid != null) el.append(kid);
    return el;
  }

  const ICONOS = {
    caja: ['M6 13l1.4-6.2a1.5 1.5 0 0 1 1.5-1.2h6.2a1.5 1.5 0 0 1 1.5 1.2L18 13', 'M5.5 13h13a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2z', 'M10 16.5h4M9.5 9.2h5'],
    cierre: ['M6 3h12v18l-3-2-3 2-3-2-3 2z', 'M9 8h6M9 12h6'],
    productos: ['M4 7.5L12 3l8 4.5v9L12 21l-8-4.5z', 'M4 7.5l8 4.5 8-4.5M12 12v9'],
    estadisticas: ['M4 20h16', 'M7 20v-7M12 20V6M17 20v-10'],
    contometros: ['M7 8V4h10v4', 'M5.5 8h13a2 2 0 0 1 2 2v4.5a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2V10a2 2 0 0 1 2-2z', 'M7 13.5h10V20H7z'],
    ajustes: ['M4 7h9M17 7h3M4 17h3M11 17h9', 'M17 7a2 2 0 1 1-4 0 2 2 0 0 1 4 0z', 'M11 17a2 2 0 1 1-4 0 2 2 0 0 1 4 0z'],
    salir: ['M10 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h4', 'M15 8l4 4-4 4M19 12H9'],
    buscar: ['M17 11a6 6 0 1 1-12 0 6 6 0 0 1 12 0z', 'M20 20l-4.7-4.7'],
    cerrar: ['M6 6l12 12M18 6L6 18'],
    menos: ['M5 12h14'],
    mas: ['M12 5v14M5 12h14'],
    izquierda: ['M15 6l-6 6 6 6'],
    derecha: ['M9 6l6 6-6 6'],
    listo: ['M5 12.5l4.5 4.5L19 7.5'],
    imprimir: ['M7 8V4h10v4', 'M5.5 8h13a2 2 0 0 1 2 2v4.5a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2V10a2 2 0 0 1 2-2z', 'M7 13.5h10V20H7z'],
    bajar: ['M12 4v11M7.5 11l4.5 4.5 4.5-4.5', 'M5 20h14'],
  };

  function icono(nombre, tam = 18) {
    return s(
      'svg',
      { viewBox: '0 0 24 24', width: tam, height: tam, fill: 'none', stroke: 'currentColor', 'stroke-width': 1.8, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' },
      ICONOS[nombre].map((d) => s('path', { d })),
    );
  }

  /** «ATH» con las letras del logotipo, como en los paneles de ATH PRINT. */
  function marca(sub = 'CAJA') {
    return h(
      'div',
      { class: 'brand', role: 'img', 'aria-label': 'ATH ' + sub },
      s('svg', { class: 'b-ath', viewBox: '0 0 3.3 1', 'aria-hidden': 'true' }, s('path', {
        'fill-rule': 'evenodd',
        d: 'M0 1L1.12 1L0.56 0ZM0.324 0.81L0.796 0.81L0.56 0.389ZM1.24 0L1.24 0.2L1.61 0.2L1.61 1L1.81 1L1.81 0.2L2.18 0.2L2.18 0ZM2.3 1L2.5 1L2.5 0.595L3.1 0.595L3.1 1L3.3 1L3.3 0L3.1 0L3.1 0.405L2.5 0.405L2.5 0L2.3 0Z',
      })),
      h('span', { class: 'b-sub', text: sub }),
    );
  }

  // ───────────────────────── Dinero: siempre en céntimos enteros ─────────────────────────

  const cts = (v) => (v == null || v === '' ? null : Math.round(Number(v) * 100));
  const fmt = (c) => (c / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const sol = (c) => (c == null ? '—' : 'S/ ' + fmt(c));
  const solSig = (c) => (c > 0 ? '+' : c < 0 ? '−' : '') + 'S/ ' + fmt(Math.abs(c));
  const plural = (n, uno, varios) => n + ' ' + (n === 1 ? uno : varios);

  // ───────────────────────── Fechas: siempre en hora de Lima ─────────────────────────

  const ZONA = 'America/Lima';
  const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
  const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
  const isoLima = (d) => new Intl.DateTimeFormat('en-CA', { timeZone: ZONA, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
  const dia = (f) => new Date(f + 'T12:00:00Z');
  const fecha = {
    hoy: () => isoLima(new Date()),
    de: (instante) => isoLima(new Date(instante)),
    sumar(f, n) {
      const d = dia(f);
      d.setUTCDate(d.getUTCDate() + n);
      return d.toISOString().slice(0, 10);
    },
    rango(a, b) {
      const r = [];
      for (let f = a; f <= b; f = fecha.sumar(f, 1)) r.push(f);
      return r;
    },
    semana: (f) => dia(f).getUTCDay(),
    nombreDia: (f) => DIAS[dia(f).getUTCDay()],
    corta: (f) => dia(f).getUTCDate() + ' ' + MESES[dia(f).getUTCMonth()].slice(0, 3),
    larga: (f) => DIAS[dia(f).getUTCDay()] + ' ' + dia(f).getUTCDate() + ' de ' + MESES[dia(f).getUTCMonth()],
    /** «Jueves 24 de diciembre del 2026»: la del reporte impreso. */
    reporte(f) {
      const t = DIAS[dia(f).getUTCDay()] + ' ' + dia(f).getUTCDate() + ' de ' + MESES[dia(f).getUTCMonth()] + ' del ' + dia(f).getUTCFullYear();
      return t[0].toUpperCase() + t.slice(1);
    },
    hora: (instante) => new Intl.DateTimeFormat('es-PE', { timeZone: ZONA, hour: '2-digit', minute: '2-digit' }).format(new Date(instante)),
    completa: (instante) => new Intl.DateTimeFormat('es-PE', { timeZone: ZONA, day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }).format(new Date(instante)),
  };

  // ───────────────────────── Texto ─────────────────────────

  /** Sin tildes ni mayúsculas, para buscar. */
  const norm = (t) => (t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

  // ───────────────────────── Guardado en este equipo ─────────────────────────
  //
  // En la extensión, chrome.storage.local: es de la extensión y WhatsApp no lo puede leer. En la web, localStorage.

  const guardado = {
    get(clave) {
      if (CAJA.ext) return new Promise((r) => chrome.storage.local.get([clave], (x) => r(chrome.runtime.lastError ? undefined : x[clave])));
      try {
        const v = localStorage.getItem(clave);
        return Promise.resolve(v == null ? undefined : JSON.parse(v));
      } catch (e) {
        return Promise.resolve(undefined);
      }
    },
    set(clave, valor) {
      if (CAJA.ext) return new Promise((r) => chrome.storage.local.set({ [clave]: valor }, () => r(void chrome.runtime.lastError)));
      try {
        localStorage.setItem(clave, JSON.stringify(valor));
      } catch (e) {
        /* sin sitio o bloqueado: sólo se pierde el recuerdo */
      }
      return Promise.resolve();
    },
    quitar(clave) {
      if (CAJA.ext) return new Promise((r) => chrome.storage.local.remove(clave, () => r(void chrome.runtime.lastError)));
      try {
        localStorage.removeItem(clave);
      } catch (e) {
        /* nada */
      }
      return Promise.resolve();
    },
  };

  // ───────────────────────── Avisos y diálogos ─────────────────────────

  let avisoEl = null;
  let avisoT = null;
  /** Aviso corto abajo. accion = { texto, hacer } añade un botón (p. ej. Deshacer). */
  function aviso(texto, { error = false, accion = null } = {}) {
    clearTimeout(avisoT);
    if (avisoEl) avisoEl.remove();
    const el = (avisoEl = h('div', { class: 'toast' + (error ? ' err' : ''), role: error ? 'alert' : 'status' }, h('span', { text: texto })));
    if (accion) el.append(h('button', { type: 'button', text: accion.texto, onclick: () => { el.remove(); accion.hacer(); } }));
    document.body.append(el);
    avisoT = setTimeout(() => el.remove(), accion ? 6000 : error ? 5000 : 2600);
  }
  const quitarAviso = () => avisoEl && avisoEl.remove();
  const fallo = (e) => aviso((e && e.message) || String(e), { error: true });

  /**
   * Diálogo sobre el panel. contenido: nodos; botones: [{ texto, principal, peligro, hacer }] (hacer puede devolver
   * false para no cerrar). Esc y tocar fuera cierran. Devuelve { cerrar, el }.
   */
  let abierto = null;
  function dialogo({ titulo, contenido = [], botones = [], ancho = 440, alCerrar = null }) {
    if (abierto) abierto.cerrar();
    quitarAviso(); // si no, taparía los botones del diálogo
    const antes = document.activeElement;
    const cerrar = () => {
      if (abierto !== d) return;
      abierto = null;
      velo.remove();
      if (antes && antes.isConnected) antes.focus();
      if (alCerrar) alCerrar();
    };
    const pie = h('footer', { class: 'dlg-ft' }, botones.map((b) => {
      const el = h('button', { type: 'button', class: (b.principal ? 'primary' : 'pill') + (b.peligro ? ' peligro' : ''), text: b.texto });
      el.addEventListener('click', () => ocupado(el, async () => {
        if (!b.hacer || (await b.hacer(d)) !== false) cerrar();
      }));
      return el;
    }));
    const caja = h('div', { class: 'dlg', role: 'dialog', 'aria-modal': 'true', 'aria-label': titulo, tabindex: '-1', style: { width: 'min(' + ancho + 'px, 100%)' } },
      h('header', { class: 'dlg-hd' }, h('h2', { text: titulo }), h('button', { class: 'round', type: 'button', 'aria-label': 'Cerrar', onclick: () => cerrar() }, icono('cerrar', 15))),
      h('div', { class: 'dlg-bd' }, contenido),
      botones.length ? pie : null);
    const velo = h('div', { class: 'velo', onpointerdown: (e) => { if (e.target === velo) cerrar(); } }, caja);
    const d = { cerrar, el: caja, principal: null };
    d.principal = pie.querySelector('.primary');
    abierto = d;
    document.body.append(velo);
    caja.focus();
    return d;
  }
  const hayDialogo = () => !!abierto;
  const cerrarDialogo = () => abierto && abierto.cerrar();

  /** Pregunta de sí o no. Promesa de booleano. */
  function preguntar(titulo, lineas, si, { peligro = false } = {}) {
    return new Promise((resolver) => {
      let r = false;
      const d = dialogo({
        titulo,
        contenido: [lineas].flat().filter(Boolean).map((t) => (typeof t === 'string' ? h('p', { text: t }) : t)),
        botones: [{ texto: 'Cancelar' }, { texto: si, principal: true, peligro, hacer: () => { r = true; } }],
        alCerrar: () => resolver(r),
      });
      if (d.principal) d.principal.focus();
    });
  }

  /** Bloquea el botón mientras corre f: un doble toque no puede hacer dos veces lo mismo. */
  async function ocupado(boton, f) {
    if (boton.disabled) return undefined;
    boton.disabled = true;
    try {
      return await f();
    } finally {
      boton.disabled = false;
    }
  }

  // ───────────────────────── Piezas ─────────────────────────

  /** Botones de una sola elección, como los de la barra de impresión. opciones: [[valor, texto, título?]]. */
  function segmento(opciones, actual, elegir, etiqueta) {
    const el = h('div', { class: 'seg', role: 'group', 'aria-label': etiqueta });
    const pintar = (v) => { for (const b of el.children) b.setAttribute('aria-pressed', String(b.dataset.v === String(v))); };
    for (const [v, texto, titulo] of opciones) el.append(h('button', { type: 'button', text: texto, title: titulo, dataset: { v: String(v) }, onclick: () => { pintar(v); elegir(v); } }));
    pintar(actual);
    el.poner = pintar;
    return el;
  }

  function bajarArchivo(blob, nombre) {
    const a = h('a', { href: URL.createObjectURL(blob), download: nombre });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }

  /** CSV con BOM: Excel lo abre con tildes. */
  function bajarCsv(filas, nombre) {
    const q = (v) => {
      const t = v == null ? '' : String(v);
      return /[",;\n]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t;
    };
    bajarArchivo(new Blob(['\ufeff' + filas.map((f) => f.map(q).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' }), nombre);
  }

  Object.assign(CAJA, {
    h, s, icono, marca, cts, fmt, sol, solSig, plural, fecha, norm, guardado,
    aviso, quitarAviso, fallo, dialogo, hayDialogo, cerrarDialogo, preguntar, ocupado, segmento, bajarArchivo, bajarCsv,
    esperar: (ms) => new Promise((r) => setTimeout(r, ms)),
  });
})();
