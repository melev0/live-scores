'use strict';
// The live tracker: draws the court, field, rink or pitch and moves the ball from play to play.
// Only transforms and opacity are animated, so the phone's graphics chip does the work.
const TRACK = (() => {
  const { h } = DRAW, C = CAST;

  // ---------- team colours that stay readable on black ----------
  const BONE = '#f3ede1', rgb = c => [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16)), hex = a => '#' + a.map(v => Math.round(v).toString(16).padStart(2, '0')).join('');
  const lum = c => { const [r, g, b] = rgb(c).map(x => (x /= 255) <= .03928 ? x / 12.92 : ((x + .055) / 1.055) ** 2.4); return .2126 * r + .7152 * g + .0722 * b; };
  const ratio = (a, b) => (Math.max(lum(a), lum(b)) + .05) / (Math.min(lum(a), lum(b)) + .05), gap = (a, b) => Math.hypot(...rgb(a).map((v, i) => v - rgb(b)[i]));
  function lift(c) { for (let i = 0; i < 12 && ratio(c, '#1f1d1a') < 4.6; i++) c = hex(rgb(c).map(v => v + (255 - v) * .14)); return c; }
  const cache = new Map();
  // {home, away}: fill = the team's own colour, mark = the same, bright enough for lines and dots, on = text on top of fill
  function colors(g) {
    const k = [g.home.color, g.home.alt, g.away.color, g.away.alt].join(); if (cache.has(k)) return cache.get(k);
    const one = (t, avoid) => { const list = [t.color, t.alt].filter(Boolean), c = list.find(x => !avoid || gap(lift(x), avoid) > 110) || (avoid && gap(BONE, avoid) > 110 ? BONE : avoid ? '#8f897d' : list[0] || BONE); return c; };
    const H = one(g.home), A = one(g.away, lift(H)), set = c => ({ fill: c, mark: lift(c), on: ratio('#ffffff', c) >= 4.5 ? '#ffffff' : ratio('#12110f', c) >= 4.5 ? '#12110f' : '#ffffff' });
    const v = { home: set(H), away: set(A) }; if (cache.size > 200) cache.clear(); cache.set(k, v); return v;
  }

  // ---------- the surfaces, from above ----------
  const ln = (x1, y1, x2, y2, cls) => h('line', { x1, y1, x2, y2, class: cls }), box = (x, y, width, height, cls, rx) => h('rect', { x, y, width, height, class: cls, rx }), ring = (cx, cy, r, cls) => h('circle', { cx, cy, r, class: cls });
  const flipped = (W, ...c) => [h('g', null, c), h('g', { transform: `rotate(180 ${W[0] / 2} ${W[1] / 2})` }, c)];
  const FLOOR = {
    hoops(g) {
      const W = C.SIZE.hoops, nba = g.lg === 'nba', arc = nba ? 'M0 3H14.2A23.75 23.75 0 0 1 14.2 47H0' : 'M0 3.35H9.9A22.15 22.15 0 0 1 9.9 46.65H0', lane = nba ? 16 : 12;
      return [ln(47, 0, 47, 50), ring(47, 25, 6), ...flipped(W, box(0, 25 - lane / 2, 19, lane, 'lane'), h('path', { d: 'M19 19A6 6 0 0 1 19 31' }), h('path', { d: arc }), h('path', { d: 'M4 21H5.25A4 4 0 0 1 5.25 29H4' }), ln(4, 22, 4, 28, 'heavy'), ring(5.25, 25, .8, 'rim'))];
    },
    football(g) {
      const L = [], [w, ht] = C.SIZE.football; for (let x = 10; x <= 110; x += 5) L.push(ln(x, 0, x, ht, x % 10 ? 'thin' : null));
      for (let x = 20; x <= 100; x += 10) L.push(h('text', { x, y: ht - 4, class: 'yd' }, String(50 - Math.abs(60 - x))));
      return [box(0, 0, 10, ht, 'ez a'), box(w - 10, 0, 10, ht, 'ez h'), L, h('text', { x: 0, y: 0, class: 'ezt a', transform: `translate(5 ${ht / 4}) rotate(-90)` }, g.away.abbr), h('text', { x: 0, y: 0, class: 'ezt', transform: `translate(${w - 5} ${ht / 4}) rotate(90)` }, g.home.abbr)];
    },
    hockey() { return [ln(100, 0, 100, 85, 'heavy'), ln(75, 0, 75, 85), ln(125, 0, 125, 85), ring(100, 42.5, 15), ...flipped(C.SIZE.hockey, ln(11, 4, 11, 81), h('path', { d: 'M11 39.5H8V45.5H11M11 36.5H15A6 6 0 0 1 15 48.5H11', class: 'lane' }), ring(31, 20.5, 15), ring(31, 64.5, 15))]; },
    soccer() { return [ln(52.5, 0, 52.5, 68), ring(52.5, 34, 9.15), ...flipped(C.SIZE.soccer, box(0, 13.85, 16.5, 40.3), box(0, 24.84, 5.5, 18.32), box(-.1, 30.34, 1.4, 7.32, 'lane'), h('path', { d: 'M16.5 26.7A9.15 9.15 0 0 1 16.5 41.3' }))]; },
  };
  const floor = (g, kind) => h('svg', { key: 'floor', class: 'floor', viewBox: `0 0 ${C.SIZE[kind].join(' ')}`, 'aria-hidden': 'true' }, FLOOR[kind](g));

  // ---------- moving things ----------
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  let host = null, el = {}, kind = '', id = '', px = 1, watch = null, sight = null, seen = false, team = {}, tell = () => {};
  let q = [], cur = null, past = [], ids = new Set(), sigs = '', timer = 0, busy = false, back = false, said = '', popOff = 0, bigOff = 0, at = [0, 0], running = new Set(), stays = [];
  const [EASE, OUT, FLY] = ['cubic-bezier(.4,0,.2,1)', 'cubic-bezier(.2,.7,.3,1)', 'linear'];
  const T = (p, z = 0) => `translate3d(${(p[0] * px).toFixed(1)}px,${(p[1] * px).toFixed(1)}px,0)${z ? ` scale(${z})` : ''}`;
  // The ball itself is never cut in half by the edge
  const EDGE = 8, B = p => { const w = C.SIZE[kind][0] * px, t = C.SIZE[kind][1] * px, x = Math.max(EDGE, Math.min(w - EDGE, p[0] * px)), y = Math.max(EDGE, Math.min(t - EDGE, p[1] * px)); return `translate3d(${x.toFixed(1)}px,${y.toFixed(1)}px,0)`; };
  const fill = t => t.replace(/\{(home|away)\}/g, (_, s) => (team[s] && team[s].name) || '');
  const mk = (cls, into) => { const n = document.createElement('i'); n.className = cls; (into || host).append(n); return n; };
  function go(n, frames, ms, easing = 'linear', delay = 0) {
    if (calm.matches || !n.animate) return; const a = n.animate(frames, { duration: ms, easing, delay, fill: delay ? 'backwards' : 'none' }); running.add(a); a.onfinish = a.oncancel = () => running.delete(a);
  }
  const wait = (ms, f) => { const k = setTimeout(() => { stays = stays.filter(x => x !== k); try { f(); } catch (e) { console.error(e); } }, calm.matches ? 0 : ms); stays.push(k); };
  function halt() { clearTimeout(timer); clearTimeout(popOff); clearTimeout(bigOff); for (const k of stays) clearTimeout(k); stays = []; for (const a of [...running]) a.cancel(); running.clear(); busy = false; if (host) for (const n of [el.pop, el.big]) n.hidden = true; }
  // Move the ball. up: how high it goes on the way, in the surface's own units.
  function move(p, ms, up = 0, easing = EASE) {
    const a = B(at); at = p; el.ball.style.transform = B(p); go(el.ball, [{ transform: a }, { transform: B(p) }], ms, up ? FLY : easing);
    if (up) go(el.lift, [{ transform: 'translateY(0) scale(1)', easing: 'cubic-bezier(.2,.6,.5,1)' }, { transform: `translateY(${-up * px}px) scale(1.3)`, easing: 'cubic-bezier(.5,0,.8,.4)', offset: .5 }, { transform: 'translateY(0) scale(1)' }], ms);
  }
  const color = (n, s) => { const c = team[s]; n.style.setProperty('--tc', c ? c.mark : 'var(--soft)'); n.style.setProperty('--tf', c ? c.fill : 'var(--ink)'); n.style.setProperty('--on', c ? c.on : 'var(--bg)'); };
  function pulse(p, s) { el.ring.style.transform = T(p); color(el.ring, s); go(el.ring, [{ transform: T(p, .4), opacity: 1 }, { transform: T(p, 2.6), opacity: 0 }], 620, OUT); }
  // Both kinds of label go away by themselves, so an old one never sits on the court. The banner for a break stays until play goes on.
  function pop(text, p, s) {
    clearTimeout(popOff); popOff = setTimeout(() => { go(el.pop, [{ opacity: 1 }, { opacity: 0 }], 200); popOff = setTimeout(() => { el.pop.hidden = true; }, calm.matches ? 0 : 180); }, 1200);
    el.pop.firstChild.textContent = fill(text); el.pop.hidden = false; color(el.pop, s); const w = host.clientWidth, half = el.pop.firstChild.offsetWidth / 2 + 6, x = Math.max(half, Math.min(w - half, p[0] * px)), y = Math.max(30, p[1] * px - 18); el.pop.style.transform = `translate3d(${x}px,${y}px,0)`; go(el.pop, [{ transform: `translate3d(${x}px,${y + 14}px,0) scale(.6)`, opacity: 0 }, { transform: `translate3d(${x}px,${y}px,0) scale(1)`, opacity: 1 }], 200, OUT);
  }
  function banner(text, s, stay) {
    clearTimeout(bigOff); if (!stay) bigOff = setTimeout(() => { el.big.hidden = true; }, 1700);
    el.big.firstChild.textContent = fill(text); el.big.hidden = false; color(el.big, s); el.big.classList.toggle('team', !!s); go(el.big, [{ transform: 'translate3d(-14%,0,0)', opacity: 0 }, { transform: 'none', opacity: 1 }], 260, OUT);
  }
  const LEFT = () => kind === 'hoops' || kind === 'soccer' ? 'away' : 'home';                                                       // who scores at the left end
  function glow(s) { const left = LEFT(); el.gl.classList.toggle('on', s === left); el.gr.classList.toggle('on', !!s && s !== left); }                // the end this team is attacking
  const plane = (n, x) => { n.classList.toggle('on', x !== null && x !== undefined); if (x !== null && x !== undefined) n.style.transform = T([x, 0]); };

  const holds = s => s.k === 'end' && !s.open || s.k === 'time' && kind === 'hoops';
  // Where a shot ends up on the ice or the pitch
  function lands(s) { const W = C.SIZE[kind], right = (s.side === 'home') === (kind === 'soccer'), gx = kind === 'soccer' ? (right ? W[0] : 0) : right ? 189 : 11, mid = W[1] / 2; return s.to || (s.k === 'wide' ? [gx + (right ? 6 : -6), mid + (s.at[1] > mid ? 8 : -8)] : [gx, mid]); }

  // ---------- one play ----------
  // Returns how long it takes, in ms.
  function act(s) {
    const net = s.side ? C.rim(s.side) : null, toward = (a, b, d) => { const n = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [a[0] + (b[0] - a[0]) / n * d, a[1] + (b[1] - a[1]) / n * d]; };
    el.pop.hidden = el.big.hidden = true; el.ball.classList.remove('idle', 'gone'); glow(s.own); const flat = [C.SIZE[kind][0] / 2, C.SIZE[kind][1] / 2]; let t = 0;
    if (s.big && s.k !== 'goal' && s.k !== 'fg' && !s.td) { if (s.k !== 'flip') banner(s.say, s.k === 'pen' || s.k === 'card' ? s.side : '', holds(s)); t = 1100; }
    if (kind === 'hoops') {
      if ((s.k === 'shot' || s.k === 'free') && net) {
        const from = s.k === 'free' ? [net[0] + (s.side === 'away' ? 13.75 : -13.75), 25] : s.at; let a = 0; if (from) { a = Math.hypot(from[0] - at[0], from[1] - at[1]) < 2 ? 80 : 340; move(from, a); wait(a, () => pulse(from, s.side)); }
        const far = from ? Math.hypot(from[0] - net[0], from[1] - net[1]) : 20, fly = s.k === 'free' ? 420 : 330 + Math.min(far, 40) * 8;
        wait(a + 40, () => {
          if (s.block) { const p = toward(from || at, net, Math.min(4, far / 2)); move(p, 200, 3); wait(200, () => { pulse(p, C.other(s.side)); pop('Blocked', p, C.other(s.side)); score(s); move(toward(p, flat, 7), 260); }); return; }
          move(net, fly, 5 + Math.min(far, 32) * .32);
          wait(fly, () => { if (s.made) { color(el.net, s.side); el.net.style.transform = T(net); go(el.net, [{ transform: T(net, .5), opacity: 1 }, { transform: T(net, 1.9), opacity: 0 }], 520, OUT); pop('+' + s.pts, net, s.side); } else { move([net[0] + (s.side === 'away' ? 5 : -5), 25 + (net[1] >= (from || net)[1] ? 4 : -4)], 240, 2.5); pop('Miss', net, ''); } score(s); });
        });
        return a + fly + 420;
      }
      if (s.k === 'reb') { const r = C.rim(s.rim || s.side), p = [r[0] + (r[0] < 47 ? 6 : -6), 25]; move(p, 260, 2); wait(200, () => pulse(p, s.side)); return 620; }
      if (s.at) { move(s.at, 340); wait(340, () => { pulse(s.at, s.k === 'turn' || s.k === 'foul' ? C.other(s.side) : s.side); pop(s.say, s.at, s.k === 'turn' ? s.poss : ''); }); return 900; }
      if (s.k === 'tip') { move(flat, 300); wait(300, () => pulse(flat, s.poss)); return 800; }
      if (s.k === 'turn') { pop(s.say, at, s.poss); return 800; }
      return t || (s.say ? 600 : 250);
    }
    if (kind === 'football') {
      if (s.still) { score(s); return t || 700; }
      if (s.at) move(s.at, Math.abs(s.at[0] - at[0]) < 1 ? 60 : 260); if (!s.to && !s.at) { score(s); return t || 500; } const a = s.at ? 280 : 0, to = s.to || s.at, d = Math.abs(to[0] - (s.at || at)[0]);
      const ms = s.k === 'kick' ? 900 : s.k === 'fg' ? 850 : s.k === 'pass' || s.k === 'flip' ? 480 + d * 6 : 380 + d * 8;
      wait(a, () => {
        if (s.k === 'inc') { move(at, 420, 7); go(el.dot, [{ opacity: 1 }, { opacity: .25 }, { opacity: 1 }], 700); }
        else if (s.k === 'fg') move(s.made ? to : s.at || to, ms, 12); else move(to, ms, s.k === 'kick' ? 15 : s.k === 'pass' || s.k === 'flip' ? 5 + d * .16 : 0);
        wait(s.k === 'inc' ? 420 : ms, () => { score(s); lines(s); if (s.td) banner(s.say, s.td); else if (s.k === 'flip') banner(s.say, s.poss); else if (s.k === 'fg') banner(s.say, s.made ? s.side : ''); else { pulse(at, s.poss); if (s.say && !s.big) pop(s.say, at, s.side); } });
      });
      return a + (s.k === 'inc' ? 420 : ms) + (s.td || s.k === 'fg' ? 1300 : s.big ? 900 : 520);
    }
    // hockey and soccer
    if (!s.at || !s.side && !s.open) { if (s.k === 'goal') { banner(s.say, s.side); score(s); return 1500; } return t || (s.say ? 550 : 250); }
    move(s.at, 340); if (s.open) return t || 850;
    wait(340, () => pulse(s.at, s.side));
    if (s.k === 'goal' || s.k === 'shot' || s.k === 'wide') {
      const p = lands(s); wait(380, () => { move(p, 300, kind === 'soccer' ? 3 : 0, 'cubic-bezier(.3,.3,.7,1)'); wait(300, () => { score(s); if (s.k === 'goal') { color(el.net, s.side); el.net.style.transform = T(p); go(el.net, [{ transform: T(p, .5), opacity: 1 }, { transform: T(p, 4), opacity: 0 }], 700, OUT); banner(s.say, s.side); } else pop(s.say, p, s.side); }); });
      return s.k === 'goal' ? 2100 : 1150;
    }
    wait(340, () => pop(s.say, s.at, s.side)); return t || 850;
  }
  // Told twice per play: 0 as it starts, with the score before it, and 1 when it's done. 2 is the wait for the next one.
  const show = (s, part) => { said = s.id + part; tell(s, back, part, fill); }, score = s => { if (said !== s.id + 1) show(s, 1); };
  function lines(s) { if (kind !== 'football') return; const on = s.poss && s.to; plane(el.los, on ? s.to[0] : null); plane(el.first, on ? s.line : null); glow(s.red ? s.poss : ''); el.gl.classList.toggle('hot', s.red); el.gr.classList.toggle('hot', s.red);
    // the drive so far, from where it began to where it is
    const a = on && past.find(p => p.drive && p.drive === s.drive && p.side === s.poss && p.at && p.k !== 'kick'), from = a ? a.at[0] : null; el.bar.classList.toggle('on', from !== null);
    if (from !== null) { color(el.bar, s.poss); el.bar.style.transform = `${T([Math.min(from, s.to[0]), 0])} scaleX(${Math.max(.01, Math.abs(from - s.to[0]) * px / 100).toFixed(3)})`; } }
  // Where things stand after a play, with nothing left to play
  function rest(s, ms) {
    if (!s) return; show(s, 2); const c = [C.SIZE[kind][0] / 2, C.SIZE[kind][1] / 2]; let p = null;
    if (kind === 'hoops') { glow(s.poss); if (s.poss) p = s.poss === 'away' ? [30, 25] : [64, 25]; else if (s.k === 'end' || s.k === 'tip') p = c; }        // waits out front, on the half that team attacks
    else if (kind === 'football') { lines(s); p = s.td || s.k === 'fg' && s.made ? s.to : s.to || s.at; }
    else { glow(''); p = s.k === 'end' ? c : s.at && s.side && /^(shot|goal|wide)$/.test(s.k) ? lands(s) : s.to || s.at; }
    if (p && (p[0] !== at[0] || p[1] !== at[1])) move(p, ms); el.ball.classList.toggle('idle', kind === 'hoops' && !!s.poss && s.k !== 'time'); el.ball.classList.toggle('gone', kind === 'hoops' && !s.poss && !/shot|free/.test(s.k) || s.k === 'end' && !s.open || !p && kind !== 'hoops' && s.k !== 'goal');       // no spot in the feed: no ball, rather than an old one
    if (kind !== 'football' && ms === 0) { el.pop.hidden = true; el.big.hidden = !holds(s); if (!el.big.hidden) banner(s.say, '', true); }
  }

  // ---------- working through what's new ----------
  const awake = () => host && seen && !document.hidden;
  function next() {
    clearTimeout(timer); if (busy || !awake()) return;
    if (q.length > 6) { const skip = q.splice(0, q.length - 2); cur = skip[skip.length - 1]; halt(); rest(cur, 0); }                   // too far behind: catch up in one go
    const s = q.shift(); if (!s) { if (back) { back = false; cur = past[past.length - 1] || cur; } if (cur) rest(cur, 900); return; }
    busy = true; cur = s; let ms = 500; show(s, s.start ? 0 : 1);
    try { ms = act(s); } catch (e) { console.error(e); halt(); busy = true; score(s); }                                                                     // an odd row in the feed: say it and go on
    if (!q.length && s.start) ms += 500;                                                                                             // the newest play: time to read how it ended
    timer = setTimeout(() => { busy = false; score(s); next(); }, calm.matches ? 500 : Math.max(280, ms * (q.length > 3 ? .7 : 1)));
  }
  function jump() { q = []; back = false; halt(); cur = past[past.length - 1] || null; if (cur) { if (kind === 'football' && !cur.at && !cur.to) { const b = [...past].reverse().find(s => s.to || s.at); if (b) rest(b, 0); } rest(cur, 0); } }
  function wakeUp() { if (awake()) { if (!busy) q.length ? next() : cur && show(cur, 2); } else if (host) { const more = q.length || busy; halt(); if (more) { q = []; jump(); } } }
  function feed(steps) {
    if (!host) return; const sig = steps.map(s => s.id + s.sig).join(); if (sig === sigs) return; sigs = sig;
    let from = -1; steps.forEach((s, i) => { if (ids.has(s.id)) from = i; }); const first = !past.length, fresh = first ? [] : from < 0 ? null : steps.slice(from + 1); past = steps; ids = new Set(steps.map(s => s.id));
    const now = new Map(steps.map(s => [s.id, s])); q = q.map(s => now.get(s.id)).filter(Boolean);                                // corrected or withdrawn before we got to it
    if (!fresh || first) return jump();
    if (!fresh.length) { if (!busy && !q.length && !back) jump(); return; }                                                          // a correction: just show it right
    q.push(...fresh); if (!awake()) return jump(); if (!busy) next();
  }
  function replay() { if (!host || !past.length) return; const L = past.filter(s => s.say).slice(-5), i = past.indexOf(L[0]); halt(); back = true; q = [...L]; if (i > 0) rest(past[i - 1], 0); next(); }
  function fit() { if (!host) return; const w = host.clientWidth; if (!w) return; const n = w / C.SIZE[kind][0]; if (Math.abs(n - px) < .001) return; px = n; if (past.length) { if (busy || q.length) { q = []; } jump(); } }
  function mount(n, k, key, colours, onStep) {
    tell = onStep; if (host === n && id === key) { if (JSON.stringify(colours) !== JSON.stringify(team)) { team = colours; paint(); if (cur && !busy) show(cur, 2); } return; }
    unmount(); host = n; kind = k; id = key; team = colours; n.replaceChildren(); at = [C.SIZE[k][0] / 2, C.SIZE[k][1] / 2]; tell = onStep;
    el.gl = mk('glow l'); el.gr = mk('glow r'); el.bar = mk('drive'); el.los = mk('los'); el.first = mk('first'); el.net = mk('net'); el.ring = mk('pulse'); el.ball = mk('dotbox gone'); el.drift = mk('drift', el.ball); el.shade = mk('shade', el.drift); el.lift = mk('lift', el.drift); el.dot = mk('dot ' + k, el.lift); el.pop = mk('pop'); el.pop.append(document.createElement('b')); el.big = mk('banner'); el.big.append(document.createElement('b')); el.pop.hidden = el.big.hidden = true; paint();
    px = 0; watch = new ResizeObserver(fit); watch.observe(n); fit(); el.ball.style.transform = B(at);
    seen = true; sight = new IntersectionObserver(L => { seen = L[L.length - 1].isIntersecting; wakeUp(); }); sight.observe(n);
  }
  function paint() { const left = LEFT(); color(el.gl, left); color(el.gr, C.other(left)); }
  function unmount() { if (!host) return; halt(); watch.disconnect(); sight.disconnect(); host = null; el = {}; q = []; past = []; ids = new Set(); sigs = ''; cur = null; back = false; said = ''; id = ''; }
  document.addEventListener('visibilitychange', wakeUp);
  return { colors, floor, mount, unmount, feed, replay, get state() { return { waiting: q.length, busy, replay: back, at: [...at], id: cur && cur.id, poss: cur && cur.poss }; } };
})();
