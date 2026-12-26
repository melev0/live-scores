'use strict';
const DRAW = (() => {
  // ---------- drawing: compares with what is on the page and changes only what is different ----------
  // Text always goes in as text, never as HTML.
  const h = (t, a, ...c) => ({ t, a: a || {}, k: a && a.key, c: c.flat(9).filter(x => x !== null && x !== undefined && x !== false && x !== '') });
  const SVG = 'http://www.w3.org/2000/svg', SHAPES = new Set(['svg', 'path', 'circle', 'ellipse', 'rect', 'line', 'polyline', 'g', 'text']);
  function make(v) {
    if (typeof v !== 'object') { const n = document.createTextNode(v); n.$t = '#'; return n; }
    const n = SHAPES.has(v.t) ? document.createElementNS(SVG, v.t) : document.createElement(v.t);
    n.$t = v.t; n.$k = v.k; n.$a = {}; edit(n, v); return n;
  }
  function edit(n, v) {
    if (typeof v !== 'object') { v = String(v); if (n.data !== v) n.data = v; return; }
    for (const k in n.$a) if (!(k in v.a)) n.removeAttribute(k);
    for (const k in v.a) {
      const x = v.a[k]; if (k === 'key' || k === 'keep' || n.$a[k] === x) continue;
      if (k === 'vars') { for (const c in x) if (!n.$a.vars || n.$a.vars[c] !== x[c]) n.style.setProperty(c, x[c]); continue; }     // colours, set from script: the page allows no inline styles
      if (k === 'src') n.hidden = false;
      if (x === null || x === undefined || x === false) n.removeAttribute(k); else n.setAttribute(k, x === true ? '' : x);
      if (k === 'value' && v.t === 'progress') n.value = x;
    }
    n.$a = v.a; if (!v.a.keep) draw(n, v.c);                          // keep: what's inside belongs to someone else
  }
  function draw(el, vs) {
    const old = [...el.childNodes], keyed = new Map(), free = [];
    for (const n of old) n.$k === undefined || n.$k === null ? free.push(n) : keyed.set(n.$k, n);
    const use = new Set(), next = vs.map(v => {
      const t = typeof v === 'object' ? v.t : '#', key = typeof v === 'object' ? v.k : null;
      let n; if (key !== undefined && key !== null) { n = keyed.get(key); if (n && (n.$t !== t || use.has(n))) n = null; } else { const i = free.findIndex(x => x.$t === t); if (i >= 0) n = free.splice(i, 1)[0]; }
      if (n) edit(n, v); else n = make(v); use.add(n); return n;
    });
    for (const n of old) if (!use.has(n)) n.remove();
    let at = el.firstChild;
    for (const n of next) {
      if (n === at) { at = at.nextSibling; continue; }
      if (at && at.nextSibling === n) { const x = at; at = n.nextSibling; el.appendChild(x); if (!at) at = x; continue; }   // one item moved down
      el.insertBefore(n, at);
    }
  }
  return { h, draw };
})();
