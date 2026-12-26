'use strict';
// The screens. Data comes from espn.js, grading from picks.js.
(() => {
  const E = ESPN, P = PICKS, $ = id => document.getElementById(id);
  const LIVE = 5e3, SLOW = 60e3, DONE = 600e3, TIMEOUT = 8e3, MAX_SUMS = 4;

  // ---------- drawing: compares with what is on the page and changes only what is different ----------
  // Text always goes in as text, never as HTML.
  const h = (t, a, ...c) => ({ t, a: a || {}, k: a && a.key, c: c.flat(9).filter(x => x !== null && x !== undefined && x !== false && x !== '') });
  const SVG = 'http://www.w3.org/2000/svg';
  function make(v) {
    if (typeof v !== 'object') { const n = document.createTextNode(v); n.$t = '#'; return n; }
    const n = v.t === 'svg' || v.t === 'path' ? document.createElementNS(SVG, v.t) : document.createElement(v.t);
    n.$t = v.t; n.$k = v.k; n.$a = {}; edit(n, v); return n;
  }
  function edit(n, v) {
    if (typeof v !== 'object') { v = String(v); if (n.data !== v) n.data = v; return; }
    for (const k in n.$a) if (!(k in v.a)) n.removeAttribute(k);
    for (const k in v.a) {
      const x = v.a[k]; if (k === 'key' || n.$a[k] === x) continue;
      if (k === 'src') n.hidden = false;
      if (x === null || x === undefined || x === false) n.removeAttribute(k); else n.setAttribute(k, x === true ? '' : x);
      if (k === 'value' && v.t === 'progress') n.value = x;
    }
    n.$a = v.a; draw(n, v.c);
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

  // ---------- state ----------
  const store = { get(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private mode: keep it in memory */ } } };
  const games = new Map(), boards = new Map(), sums = new Map(), jobs = new Map();   // boards: "nba:20261226" -> {ids, at}
  const S = { view: 'scores', lg: '', id: '', day: E.today(), auto: true, filter: 'all', tab: 'box', team: 'both', scoring: false, plays: 40, sort: {}, plg: '', pcat: '', psort: null, q: '', rows: 100, cap: 24, msg: '' };
  let picks = loadPicks();
  function loadPicks() { const a = store.get('picks', []); return Array.isArray(a) ? a.slice(0, 300).map(x => { const t = P.tidy(x); return t && { ...t, id: /^\d+$/.test(x.id) ? x.id : '', d: /^\d{8}$/.test(x.d) ? x.d : '', lg: E.league(x.lg) ? x.lg : '', on: /^\d{8}$/.test(x.on) ? x.on : E.today(), r: x.r && P.TAG[x.r.tag] !== undefined ? { tag: x.r.tag, now: String(x.r.now || ''), pct: typeof x.r.pct === 'number' ? x.r.pct : null, line: String(x.r.line || '') } : null }; }).filter(Boolean) : []; }
  const savePicks = () => store.set('picks', picks);

  // ---------- keeping the newest answer ----------
  // The scoreboard and a game's own page are cached separately by ESPN, so one can be a few seconds older than the other.
  // An older answer never replaces a newer one, unless it keeps coming back (a real correction).
  function take(g, from) {
    const p = games.get(g.id), total = x => (x.home.score || 0) + (x.away.score || 0);
    if (p) {
      const older = g.pos < p.pos || g.pos === p.pos && total(g) < total(p);
      if (older && g.state !== 'off') { p.no[from] = (p.no[from] || 0) + 1; if (p.no[from] < 3) return p; }
      if (from === 'sum') for (const s of ['home', 'away']) { const a = g[s], b = p[s]; a.logo = b.logo || a.logo; a.short = b.short || a.short; a.rank = b.rank || a.rank; a.rec = a.rec || b.rec; }
      if (from === 'sum') { g.note = g.note || p.note; g.last = g.last || p.last; g.down = g.down || (g.poss === p.poss ? p.down : ''); g.poss = g.poss || p.poss; g.red = p.red; g.tbd = p.tbd; g.at = p.at || g.at; }
      else for (const s of ['home', 'away']) if (!g[s].lines.length) g[s].lines = p[s].lines;
      g.bump = p.bump;
      if (p.state === 'in') for (const s of ['home', 'away']) if (g[s].score !== null && g[s].score !== p[s].score) { g.bump = { ...g.bump, [s]: Date.now() }; setTimeout(render, 2600); }
    }
    g.no = {}; games.set(g.id, g); return g;
  }
  const bumped = (g, s) => g.bump && Date.now() - g.bump[s] < 2500;

  // ---------- what to fetch, and when ----------
  const bkey = (lg, d) => `${lg}:${d}`;
  const onDay = (lg, d) => { const b = boards.get(bkey(lg, d)); return b ? b.ids.map(i => games.get(i)).filter(Boolean) : []; };
  const allDay = d => E.LEAGUES.flatMap(l => onDay(l.id, d));
  function boardJob(lg, d) {
    const G = onDay(lg, d), live = G.some(g => g.state === 'in'), over = G.length && G.every(g => g.state === 'post' || g.state === 'off');
    return { key: bkey(lg, d), every: live ? LIVE : over && d < E.today() ? DONE : SLOW, run: async sig => {
      const list = await E.board(lg, d, sig); for (const g of list) take(g, 'board');
      boards.set(bkey(lg, d), { ids: list.map(g => g.id), at: Date.now() });
    } };
  }
  function sumJob(lg, id, every) {
    return { key: 's:' + id, heavy: true, every, run: async sig => { const s = await E.summary(lg, id, sig); s.at = Date.now(); s.game = { ...s.game }; sums.set(id, s); take({ ...s.game, home: { ...s.game.home }, away: { ...s.game.away } }, 'sum'); } };
  }
  // a finished game is read once its own page says it's final, then hardly ever
  const sumEvery = (g, live) => g.state === 'in' ? live : (sums.get(g.id) || { game: {} }).game.state === 'post' ? DONE : SLOW / 4;
  const spread = G => LIVE * Math.max(1, Math.ceil(G.filter(g => g.state === 'in').length / MAX_SUMS));
  const started = g => g.state === 'in' || g.state === 'post';
  const liveFirst = G => [...G].sort((a, b) => (b.state === 'in') - (a.state === 'in') || a.at - b.at);

  function wanted() {
    const out = new Map(), add = j => { const o = out.get(j.key); if (!o || o.every > j.every) out.set(j.key, j); };
    if (S.view === 'scores') for (const l of E.LEAGUES) add(boardJob(l.id, S.day));
    if (S.view === 'game') {
      const g = games.get(S.id); add(sumJob(S.lg, S.id, g && g.state === 'in' ? LIVE : SLOW));
      if (g && g.at) add(boardJob(S.lg, E.etDay(g.at)));
    }
    if (S.view === 'players') {
      for (const l of E.LEAGUES) { const j = boardJob(l.id, S.day); if (l.id !== playerLg()) j.every = SLOW; add(j); }
      const G = playerGames(), every = spread(G); for (const g of G) add(sumJob(g.lg, g.id, sumEvery(g, every)));
    }
    if (S.view === 'picks') {
      const t = E.today(), need = [];
      for (const p of picks) {
        if (p.r && p.d < t) continue;
        if (p.id) { add(boardJob(p.lg, p.d)); const g = games.get(p.id); if (g && started(g) && (P.parse(p.l) || {}).type === 'player') need.push(g); continue; }
        const lgs = P.lgOf(p.s) ? [P.lgOf(p.s)] : E.LEAGUES.map(l => l.id);
        for (const lg of lgs) {
          add(boardJob(lg, t)); if (p.on < t) { const j = boardJob(lg, p.on); add(j); }
          if (boards.has(bkey(lg, t)) && p.g) { const j = boardJob(lg, ahead(t)); j.every = DONE; add(j); }      // listed a few days early
          if (!p.g && lgs.length === 1 && (P.parse(p.l) || {}).type === 'player') { const G = liveFirst(onDay(lg, t).filter(started)); if (G.length <= 30) need.push(...G); }
        }
      }
      const G = [...new Map(need.map(g => [g.id, g])).values()], every = spread(G); for (const g of G) add(sumJob(g.lg, g.id, sumEvery(g, every)));
    }
    return [...out.values()];
  }
  const ahead = t => `${E.addDays(t, 1)}-${E.addDays(t, 3)}`;

  function tick() {
    if (document.hidden) return;
    if (S.auto && S.day !== E.today()) { S.day = E.today(); later(); }
    const now = Date.now(); let heavy = [...jobs.values()].filter(j => j.busy && j.heavy).length;
    for (const w of wanted()) {
      const j = jobs.get(w.key) || { start: 0, fails: 0, okAt: 0 }; jobs.set(w.key, j); j.heavy = w.heavy;
      const wait = j.fails ? Math.max(Math.min(SLOW, LIVE * 2 ** (j.fails - 1)), 0) : w.every;
      if (j.busy || now - j.start < wait || w.heavy && heavy >= MAX_SUMS) continue;
      if (w.heavy) heavy++; go(w, j);
    }
    note();
  }
  function go(w, j) {
    const ac = new AbortController(), T = setTimeout(() => ac.abort(), TIMEOUT); j.busy = ac; j.start = Date.now();
    w.run(ac.signal).then(() => { j.fails = 0; j.okAt = Date.now(); j.late = false; }, () => { if (!j.dropped) j.fails++; }).finally(() => { clearTimeout(T); j.busy = null; j.dropped = false; later(); });
  }
  let clock = 0;
  function wake() { if (document.hidden || clock) return; for (const j of jobs.values()) { if (j.busy) continue; j.start = 0; j.fails = 0; } clock = setInterval(tick, 250); tick(); }
  function sleep() { clearInterval(clock); clock = 0; for (const j of jobs.values()) if (j.busy) { j.dropped = true; j.busy.abort(); } saveBoards(); }
  // the last scores seen, so the page has something to show before the first answer arrives
  function saveBoards() { const t = E.today(), b = [...boards].filter(([k]) => k.endsWith(':' + t)).map(([k, v]) => [k, v.at, v.ids.map(i => games.get(i)).filter(Boolean)]); if (b.length) store.set('seen', { t, b }); }
  function loadBoards() {
    const s = store.get('seen', null); if (!s || s.t !== E.today() || !Array.isArray(s.b)) return;
    try { for (const [k, at, G] of s.b) { if (!E.league(k.split(':')[0])) continue; for (const g of G) { g.no = {}; g.bump = null; g.home.logo = safe(g.home.logo); g.away.logo = safe(g.away.logo); games.set(g.id, g); } boards.set(k, { ids: G.map(g => g.id), at }); jobs.set(k, { start: 0, fails: 0, okAt: at }); } } catch { games.clear(); boards.clear(); }
  }
  const safe = u => /^https:\/\/a\.espncdn\.com\//.test(u) ? u : '';

  // "Last updated 40s ago": only when what you see is older than it should be
  function note() {
    const now = Date.now(); let old = 0, never = false;
    for (const w of wanted()) {
      const j = jobs.get(w.key); if (!j) continue;
      if (!j.okAt) { if (j.fails) never = true; continue; }
      const age = now - j.okAt; if (age > w.every + 12e3 && (j.fails || w.every <= LIVE * 3)) old = Math.max(old, age);
    }
    const off = navigator.onLine === false, s = Math.round(old / 1e3), ago = s < 90 ? `${s}s` : s < 5400 ? `${Math.round(s / 60)} min` : `${Math.round(s / 3600)} h`;
    const text = old ? `${off ? 'You\u2019re offline. ' : ''}Last updated ${ago} ago` : never ? (off ? 'You\u2019re offline. Trying again.' : 'Some scores can\u2019t load right now. Trying again.') : '';
    const n = $('note'); if (n.textContent !== text) n.textContent = text; n.hidden = !text;
  }

  // ---------- shared pieces ----------
  const tf = new Intl.DateTimeFormat([], { hour: 'numeric', minute: '2-digit' }), df = new Intl.DateTimeFormat([], { weekday: 'short', month: 'short', day: 'numeric' });
  const dayf = new Intl.DateTimeFormat([], { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' });
  const time = g => g.tbd ? 'Time TBD' : tf.format(g.at);
  const when = g => E.etDay(g.at) === E.today() ? time(g) : `${df.format(g.at)}, ${time(g)}`;
  const status = g => g.state === 'pre' ? when(g) : g.clock || (g.state === 'in' ? 'Live' : 'Final');
  const logo = t => t.logo ? h('img', { key: 'logo', src: t.logo, alt: '', width: 28, height: 28, loading: 'lazy', decoding: 'async' }) : h('span', { key: 'nologo', class: 'nologo', 'aria-hidden': 'true' });
  const team = (g, t) => t.short || t.name || t.abbr;
  const url = g => `#/game/${g.lg}/${g.id}`;
  const btn = (act, text, a) => h('button', { type: 'button', 'data-act': act, ...a }, text);
  const chips = (act, label, list, on) => h('div', { class: 'chips', role: 'group', 'aria-label': label, key: act }, list.map(([v, t]) => btn(act, t, { key: v, class: 'chip', 'data-v': v, 'aria-pressed': String(v === on) })));
  const empty = (t, ...more) => h('div', { class: 'empty', key: 'empty' }, h('p', null, t), more);
  const lede = (g, s) => { const o = g[s === 'home' ? 'away' : 'home'].score, m = g[s].score; return m === null ? '' : g.state === 'post' ? (g[s].won || m > o ? ' win' : ' lose') : m > o ? ' lead' : ''; };
  const line = g => started(g) ? g.order.map(s => `${g[s].abbr} ${g[s].score}`).join(', ') : g.order.map(s => g[s].abbr).join(g.lg === 'epl' ? ' vs ' : ' at ');
  const days = () => h('div', { class: 'days', key: 'days' }, btn('day', '\u2039', { key: 'p', class: 'arrow', 'data-v': '-1', 'aria-label': 'Day before' }),
    h('button', { type: 'button', key: 'd', class: 'day', 'data-act': 'today', 'aria-label': dayf.format(E.toDate(S.day)) + (S.day === E.today() ? ', today' : ', go to today') }, h('strong', null, S.day === E.today() ? 'Today' : dayf.format(E.toDate(S.day))), S.day === E.today() ? h('span', null, dayf.format(E.toDate(S.day))) : h('span', null, 'Back to today')),
    btn('day', '\u203a', { key: 'n', class: 'arrow', 'data-v': '1', 'aria-label': 'Day after' }));

  // ---------- 1. Scores ----------
  function row(g, s) {
    const t = g[s];
    return h('div', { class: 'team' + lede(g, s), key: s }, logo(t),
      h('span', { class: 'who' }, t.rank ? h('small', { class: 'rank' }, t.rank) : '', h('span', { class: 'tname' }, team(g, t)), g.poss === s ? h('span', { class: 'ball', role: 'img', 'aria-label': 'has the ball' }) : '', g.state === 'pre' && t.rec ? h('small', { class: 'rec' }, t.rec) : ''),
      t.score === null ? '' : h('span', { class: 'num' + (bumped(g, s) ? ' bump' : '') }, t.score));
  }
  const card = g => h('a', { class: 'card ' + g.state, href: url(g), key: g.id },
    h('div', { class: 'top' }, h('span', { class: 'lg' }, E.league(g.lg).name), h('span', { class: 'st' + (g.state === 'in' ? ' on' : '') }, status(g))),
    g.order.map(s => row(g, s)),
    g.state === 'in' && (g.down || g.last) ? h('p', { class: 'last' + (g.red ? ' red' : '') }, g.down ? h('b', null, g.down) : '', g.down && g.last ? ' ' : '', g.last) : g.note && g.state !== 'in' ? h('p', { class: 'last' }, g.note) : '');
  function scores() {
    const have = E.LEAGUES.filter(l => onDay(l.id, S.day).length), got = E.LEAGUES.filter(l => boards.has(bkey(l.id, S.day)));
    const f = have.some(l => l.id === S.filter) || got.length < E.LEAGUES.length ? S.filter : 'all';
    const G = allDay(S.day).filter(g => f === 'all' || g.lg === f).sort((a, b) => a.at - b.at), part = (t, k, L) => L.length ? h('section', { class: 'part', key: k }, h('h2', null, t, h('span', { class: 'n' }, L.length)), h('div', { class: 'cards' }, L.map(card))) : '';
    const failed = E.LEAGUES.filter(l => !boards.has(bkey(l.id, S.day)) && (jobs.get(bkey(l.id, S.day)) || {}).fails), waiting = got.length + failed.length < E.LEAGUES.length;
    return [h('h1', { key: 'h' }, 'Scores'), days(), have.length > 1 ? chips('filter', 'League', [['all', 'All'], ...have.map(l => [l.id, l.name])], f) : '',
      part('Live', 'in', G.filter(g => g.state === 'in')), part('Upcoming', 'pre', G.filter(g => g.state === 'pre')), part('Final', 'post', G.filter(g => g.state === 'post')), part('Called off', 'off', G.filter(g => g.state === 'off')),
      !G.length ? waiting ? ghosts() : failed.length ? empty(`Can\u2019t reach ${failed.map(l => l.name).join(', ')} right now.`, btn('retry', 'Try again', { class: 'btn' })) : empty('No games on this day.') : ''];
  }
  const ghosts = () => h('div', { class: 'cards ghosts', key: 'ghosts', role: 'status', 'aria-label': 'Loading' }, [1, 2, 3, 4].map(k => h('div', { class: 'card ghost', key: k })));

  // ---------- 2. Game ----------
  function sorted(rows, s) {                                                 // people who sat out stay at the bottom
    if (!s) return rows;
    const by = s.k === 'name' ? (a, b) => a.name.localeCompare(b.name) : (a, b) => { const x = cell(a.v[s.k]), y = cell(b.v[s.k]); return x === y ? 0 : x < y ? -1 : 1; };
    return [...rows].sort((a, b) => !!a.dnp - !!b.dnp || by(a, b) * s.dir);
  }
  const cell = x => { const m = /^(\d+):(\d\d)$/.exec(x || ''); if (m) return +m[1] * 60 + +m[2]; const n = parseFloat(String(x ?? '').replace('+', '')); return Number.isFinite(n) ? n : -Infinity; };
  const flip = (s, k) => s && s.k === k ? (s.dir === (k === 'name' ? 1 : -1) ? s.dir === 1 ? { k, dir: -1 } : { k, dir: 1 } : null) : { k, dir: k === 'name' ? 1 : -1 };
  const head = (act, k, t, s, extra) => h('th', { scope: 'col', key: k, class: k === 'name' ? 'name' : null, 'aria-sort': s && s.k === k ? (s.dir === 1 ? 'ascending' : 'descending') : null }, btn(act, t, { 'data-v': k, ...extra }));
  const listed = g => new Set(picks.filter(p => (p.id ? p.id === g.id : p.g && P.match(p, [g]))).map(p => P.parse(p.l)).filter(p => p && p.type === 'player').map(p => E.bare(p.name)));
  const pname = (r, g, mark, sub) => h('th', { scope: 'row', class: 'name' }, btn('want', [h('span', { class: 'pn' }, r.name), r.on ? h('span', { class: 'court', role: 'img', 'aria-label': E.league(g.lg).kind === 'soccer' ? 'on the pitch' : g.lg === 'nhl' ? 'on the ice' : 'on the court' }) : '', mark ? h('span', { class: 'mine' }, 'My pick') : '', sub ? h('small', null, sub) : ''], { 'data-n': r.name, 'data-g': g.id, title: 'Add to my picks' }));
  function table(g, side, x, mine) {
    const s = S.sort[x.key], cap = `${team(g, g[side])}, ${x.title}`;
    return h('div', { class: 'scroll', key: side + x.key, tabindex: 0, role: 'region', 'aria-label': cap }, h('table', null, h('caption', null, x.title === 'Players' ? team(g, g[side]) : [h('span', { class: 'cap' }, g[side].abbr), ' ', x.title]),
      h('thead', null, h('tr', null, head('sort', 'name', 'Player', s, { 'data-x': x.key }), x.cols.map(([k, t]) => head('sort', k, t, s, { 'data-x': x.key })))),
      h('tbody', null, sorted(x.rows, s).map(r => h('tr', { key: r.id, class: (r.starter ? 'starter' : '') + (r.dnp ? ' dnp' : '') + (mine.has(E.bare(r.name)) ? ' my' : '') },
        pname(r, g, mine.has(E.bare(r.name)), [r.pos, r.starter && g.lg !== 'nhl' && 'starter'].filter(Boolean).join(', ')),
        r.dnp ? h('td', { class: 'out', colspan: x.cols.length }, r.dnp) : x.cols.map(([k]) => h('td', { key: k, class: s && s.k === k ? 'by' : null }, r.v[k] || '\u2013'))))))) ;
  }
  function gameView() {
    const s = sums.get(S.id), g = games.get(S.id), j = jobs.get('s:' + S.id), back = h('a', { class: 'back', href: '#/scores', key: 'back' }, '\u2039 Scores');
    if (!g) return [back, h('h1', { key: 'h', class: 'sr' }, 'Game'), j && j.fails ? empty('This game can\u2019t load right now.', btn('retry', 'Try again', { class: 'btn' })) : ghosts()];
    const l = E.league(g.lg), n = Math.max(l.kind === 'soccer' ? 2 : l.n, g.home.lines.length, g.away.lines.length), per = [...Array(n).keys()].map(i => l.kind === 'soccer' ? ['1st', '2nd', 'ET', 'ET2', 'Pens'][i] || String(i + 1) : E.periodName(l, i + 1).replace(/^[QPH]/, ''));
    const side = t => h('div', { class: 'side' + lede(g, t), key: t }, logo(g[t]), h('span', { class: 'tname' }, team(g, g[t])), g[t].rec ? h('small', null, g[t].rec) : '', g.poss === t ? h('span', { class: 'ball', role: 'img', 'aria-label': 'has the ball' }) : '');
    const sc = t => g[t].score === null ? '' : h('span', { key: t, class: 'big' + lede(g, t) + (bumped(g, t) ? ' bump' : '') }, g[t].score);
    const [a, b] = g.order;
    return [back, h('h1', { key: 'h', class: 'sr' }, `${g[a].full || g[a].name} ${l.kind === 'soccer' ? 'vs' : 'at'} ${g[b].full || g[b].name}`),
      h('header', { class: 'board ' + g.state, key: 'board' }, side(a), h('div', { class: 'mid' }, h('div', { class: 'nums' }, sc(a), g[a].score !== null ? h('span', { class: 'dash', 'aria-hidden': 'true' }, '\u2013') : '', sc(b)), h('span', { class: 'st' + (g.state === 'in' ? ' on' : '') }, status(g)), h('span', { class: 'lg' }, l.name)), side(b),
        g.state === 'in' && (g.down || g.last) ? h('p', { class: 'last' + (g.red ? ' red' : '') }, g.down ? h('b', null, g.down + ' ') : '', g.last) : g.note ? h('p', { class: 'last' }, g.note) : ''),
      started(g) && (g.home.lines.length || g.away.lines.length) ? h('div', { class: 'scroll lines', key: 'lines', tabindex: 0, role: 'region', 'aria-label': 'Score by period' }, h('table', null, h('thead', null, h('tr', null, h('th', { scope: 'col', class: 'name' }, h('span', { class: 'sr' }, 'Team')), per.map((p, i) => h('th', { scope: 'col', key: i }, p)), h('th', { scope: 'col', key: 'T' }, 'T'))),
        h('tbody', null, g.order.map(t => h('tr', { key: t }, h('th', { scope: 'row', class: 'name' }, g[t].abbr), per.map((_, i) => h('td', { key: i }, g[t].lines[i] || '\u2013')), h('td', { key: 'T', class: 'by' }, g[t].score)))))) : '',
      h('div', { class: 'tabs', role: 'tablist', 'aria-label': 'Game details', key: 'tabs' }, [['box', 'Box score'], ['stats', 'Team stats'], ['plays', 'Plays']].map(([v, t]) => btn('tab', t, { key: v, role: 'tab', id: 'tab-' + v, 'data-v': v, 'aria-selected': String(S.tab === v), 'aria-controls': 'panel', tabindex: S.tab === v ? 0 : -1 }))),
      h('div', { id: 'panel', class: 'panel', role: 'tabpanel', 'aria-labelledby': 'tab-' + S.tab, key: 'panel-' + S.tab }, !s ? (j && j.fails ? empty('Player stats can\u2019t load right now. Trying again.') : ghosts()) : S.tab === 'box' ? box(g, s) : S.tab === 'stats' ? teamStats(g, s) : plays(g, s))];
  }
  function box(g, s) {
    const sides = g.order.filter(t => s.groups[t].length && (S.team === 'both' || S.team === t)), mine = listed(g);
    if (!g.order.some(t => s.groups[t].length)) return empty(g.state === 'pre' ? `Player stats show up here once it starts, ${when(g)}.` : 'ESPN has no player stats for this game.');
    return [chips('team', 'Team', [['both', 'Both'], ...g.order.map(t => [t, g[t].abbr])], S.team), sides.flatMap(t => s.groups[t].map(x => table(g, t, x, mine))), h('p', { class: 'hint', key: 'hint' }, 'Tap a column to sort. Tap a player to add him to My picks.')];
  }
  function teamStats(g, s) {
    if (!s.stats.length) return empty('ESPN has no team stats for this game yet.');
    const [a, b] = g.order;
    return h('table', { class: 'versus', key: 'v' }, h('caption', null, g.state === 'pre' ? 'This season' : 'This game'), h('thead', null, h('tr', null, h('th', { scope: 'col' }, g[a].abbr), h('th', { scope: 'col' }, h('span', { class: 'sr' }, 'Stat')), h('th', { scope: 'col' }, g[b].abbr))), h('tbody', null, s.stats.map(x => h('tr', { key: x.k }, h('td', null, x[a]), h('th', { scope: 'row' }, x.label), h('td', null, x[b])))));
  }
  function plays(g, s) {
    const L = s.plays.filter(p => !S.scoring || p.scoring); if (!s.plays.length) return empty(g.state === 'pre' ? 'Plays show up here once it starts.' : 'ESPN has no plays for this game.');
    return [chips('scoring', 'Which plays', [['', 'All plays'], ['1', 'Scoring']], S.scoring ? '1' : ''), !L.length ? empty('No scoring yet.') : h('ol', { class: 'plays', key: 'ol' }, L.slice(0, S.plays).map(p => h('li', { key: p.id, class: p.scoring ? 'scored' : null },
      h('span', { class: 'pt' }, [p.per, p.clock].filter(Boolean).join(' ')), h('div', { class: 'px' }, p.side || p.when ? h('small', null, [p.side && g[p.side].abbr, p.when].filter(Boolean).join(', ')) : '', h('span', null, p.text)), p.scoring && p.home !== null ? h('span', { class: 'ps' }, g.order.map(t => p[t]).join('\u2013')) : ''))),
    L.length > S.plays ? btn('more-plays', 'Show more plays', { key: 'more', class: 'btn' }) : ''];
  }

  // ---------- 3. Players ----------
  const TOP = {
    hoops: [['pts', 'Points'], ['reb', 'Rebounds'], ['ast', 'Assists'], ['threes', 'Threes'], ['stl', 'Steals'], ['blk', 'Blocks']],
    football: [['passYds', 'Passing yards'], ['rushYds', 'Rushing yards'], ['recYds', 'Receiving yards']],
    hockey: [['goals', 'Goals'], ['ast', 'Assists'], ['pts', 'Points'], ['sog', 'Shots on goal'], ['saves', 'Saves']],
    soccer: [['goals', 'Goals'], ['ast', 'Assists'], ['shots', 'Shots'], ['saves', 'Saves']],
  };
  function playerLg() {
    const have = E.LEAGUES.filter(l => onDay(l.id, S.day).length); if (have.some(l => l.id === S.plg)) return S.plg;
    const n = (l, f) => onDay(l.id, S.day).filter(f).length, by = f => have.filter(l => n(l, f)).sort((a, b) => n(b, f) - n(a, f))[0];
    return (by(g => g.state === 'in') || by(g => g.state === 'post') || have[0] || {}).id || '';
  }
  const playerGames = () => liveFirst(onDay(playerLg(), S.day).filter(started)).slice(0, S.cap);
  function players() {
    const lg = playerLg(), l = E.league(lg), have = E.LEAGUES.filter(x => onDay(x.id, S.day).length), top = [h('h1', { key: 'h' }, 'Players'), days(), have.length > 1 ? chips('plg', 'League', have.map(x => [x.id, x.name]), lg) : ''];
    if (!l) return [...top, E.LEAGUES.every(x => boards.has(bkey(x.id, S.day))) ? empty('No games on this day.') : E.LEAGUES.every(x => boards.has(bkey(x.id, S.day)) || (jobs.get(bkey(x.id, S.day)) || {}).fails) ? empty('Can\u2019t reach the scores right now.', btn('retry', 'Try again', { class: 'btn' })) : ghosts()];
    const all = onDay(lg, S.day).filter(started), G = playerGames(), ready = G.filter(g => sums.has(g.id)), cats = new Map();
    for (const g of ready) for (const t of g.order) for (const x of sums.get(g.id).groups[t]) { const c = cats.get(x.key) || { title: x.title, cols: [], rows: [] }; for (const q of x.cols) if (!c.cols.some(o => o[0] === q[0])) c.cols.push(q); for (const r of x.rows) if (!r.dnp) c.rows.push({ ...r, key: g.id + t + r.id, g, side: t }); cats.set(x.key, c); }
    if (!cats.size) return [...top, !all.length ? empty('No games have started yet.', h('p', { class: 'hint' }, onDay(lg, S.day).some(g => g.state === 'pre') ? `First start: ${when(onDay(lg, S.day).filter(g => g.state === 'pre').sort((a, b) => a.at - b.at)[0])}` : '')) : ready.length < G.length ? ghosts() : empty('ESPN has no player stats for these games.')];
    const order = l.kind === 'football' ? ['passing', 'rushing', 'receiving', 'defensive', 'interceptions', 'kicking', 'punting', 'kickReturns', 'puntReturns', 'fumbles'] : [...cats.keys()].sort().reverse(), keys = order.filter(k => cats.has(k)), key = cats.has(S.pcat) ? S.pcat : keys[0], c = cats.get(key);
    const N = E.NUMBERS[l.kind], first = { passing: 'passingYards', rushing: 'rushingYards', receiving: 'receivingYards', kicking: 'totalKickingPoints', skaters: 'points' }[key] || c.cols.map(q => q[0]).find(k => k !== 'MIN');
    const s = S.psort && (S.psort.k === 'name' || c.cols.some(q => q[0] === S.psort.k)) ? S.psort : { k: first, dir: -1 }, q = E.plain(S.q);
    const rows = sorted(c.rows.filter(r => !q || E.plain(r.name).includes(q) || E.plain(r.g[r.side].full).includes(q) || E.plain(r.g[r.side].abbr) === q), s), mine = new Map(ready.map(g => [g.id, listed(g)]));
    const boardsTop = TOP[l.kind].map(([k, t]) => { const [cat, col] = N[k], x = cats.get(cat); return [k, t, x ? x.rows.filter(r => E.num(r.v[col]) > 0).sort((a, b) => E.num(b.v[col]) - E.num(a.v[col])).slice(0, 3) : [], cat, col]; }).filter(x => x[2].length);
    return [...top, h('div', { class: 'leaders', key: 'leaders', tabindex: 0, role: 'region', 'aria-label': 'Leaders' }, boardsTop.map(([k, t, L, cat, col]) => h('button', { type: 'button', class: 'leader', key: k, 'data-act': 'lead', 'data-v': col, 'data-x': cat }, h('h2', null, t), L.map(r => h('span', { class: 'lrow', key: r.key }, h('span', { class: 'pn' }, r.name), h('small', null, r.g[r.side].abbr), h('b', null, String(r.v[col]).split(/[-/]/)[0])))))),
      h('label', { class: 'search', key: 'search' }, h('span', { class: 'sr' }, 'Search players or teams'), h('input', { id: 'q', type: 'search', placeholder: 'Search players or teams', autocomplete: 'off', spellcheck: 'false', enterkeyhint: 'search' })),
      keys.length > 1 ? chips('pcat', 'Table', keys.map(k => [k, cats.get(k).title]), key) : '',
      rows.length ? h('div', { class: 'scroll', key: 'table', tabindex: 0, role: 'region', 'aria-label': 'All players' }, h('table', null, h('caption', { class: 'sr' }, `${l.name} players, ${c.title}`), h('thead', null, h('tr', null, head('psort', 'name', 'Player', s), c.cols.map(([k, t]) => head('psort', k, t, s)))),
        h('tbody', null, rows.slice(0, S.rows).map(r => h('tr', { key: r.key, class: mine.get(r.g.id).has(E.bare(r.name)) ? 'my' : null }, pname(r, r.g, mine.get(r.g.id).has(E.bare(r.name)), `${r.g[r.side].abbr}, ${r.g.clock}`), c.cols.map(([k]) => h('td', { key: k, class: s.k === k ? 'by' : null }, r.v[k] || '\u2013'))))))) : empty(`Nobody here matches \u201c${S.q}\u201d.`),
      h('p', { class: 'hint', key: 'count' }, `${rows.length} players from ${ready.length} of ${all.length} games`), rows.length > S.rows ? btn('more-rows', 'Show more players', { key: 'mr', class: 'btn' }) : '', all.length > G.length ? btn('more-games', 'Load more games', { key: 'mg', class: 'btn' }) : ''];
  }

  // ---------- 4. My picks ----------
  // Ties each pick to its one real game, so tomorrow's game between the same teams can't change it.
  function settle() {
    const t = E.today(); let dirty = false;
    for (const p of picks) {
      if (!p.id) {
        const pool = d => (P.lgOf(p.s) ? [P.lgOf(p.s)] : E.LEAGUES.map(l => l.id)).flatMap(lg => onDay(lg, d));
        let g = P.match(p, pool(t)) || p.on < t && P.match(p, pool(p.on)) || (p.g ? P.match(p, pool(ahead(t))) : null);
        const q = P.parse(p.l);
        if (!g && !p.g && q && q.type === 'player' && P.lgOf(p.s)) {        // no game given: only if exactly one game has him
          const G = pool(t).filter(started), hit = G.filter(x => sums.has(x.id) && E.find(sums.get(x.id), q.name).length === 1); if (hit.length === 1 && G.every(x => sums.has(x.id))) g = hit[0];
        }
        if (g) { p.id = g.id; p.lg = g.lg; p.d = E.etDay(g.at); dirty = true; }
      }
      const g = games.get(p.id); if (!g || g.state !== 'post' && g.state !== 'off') continue;
      const s = sums.get(p.id), player = (P.parse(p.l) || {}).type === 'player'; if (player && g.state === 'post' && (!s || s.game.state !== 'post')) continue;
      const v = P.grade(p.l, g, s), r = { tag: v.tag, now: v.now, pct: v.pct, line: `${line(g)}, ${status(g)}` };
      if (JSON.stringify(r) !== JSON.stringify(p.r)) { p.r = r; dirty = true; }
    }
    if (dirty) savePicks();
  }
  function pickRow(p, i) {
    const g = games.get(p.id), old = !g && p.r, v = old ? p.r : P.grade(p.l, g, sums.get(p.id)), tag = P.TAG[v.tag], over = !g && !old;
    const lgs = P.lgOf(p.s) ? [P.lgOf(p.s)] : E.LEAGUES.map(l => l.id), looked = lgs.every(x => boards.has(bkey(x, E.today()))), t0 = p.id && !g;
    const text = old ? p.r.line : g ? (started(g) ? `${line(g)}, ${status(g)}` : `${line(g)}, ${status(g)}`) : [p.g, t0 || !looked ? 'Looking for the game' : 'No game found yet'].filter(Boolean).join(', ');
    return h('li', { class: 'pick ' + v.tag, key: 'p' + i },
      h('div', { class: 'ptop' }, h('strong', null, p.l), tag ? h('span', { class: 'tag ' + v.tag }, tag) : '', btn('drop', h('svg', { viewBox: '0 0 24 24', 'aria-hidden': 'true' }, h('path', { d: 'M6 6l12 12M18 6L6 18' })), { class: 'x', 'data-v': i, 'aria-label': `Remove ${p.l}` })),
      v.now ? h('p', { class: 'now' }, v.now) : '', v.pct !== null && !over ? h('progress', { max: 1, value: v.pct, 'aria-label': 'How close' }) : '',
      g ? h('a', { class: 'glink', href: url(g) }, text) : h('p', { class: 'glink' }, text));
  }
  function picksView() {
    const L = picks.map((p, i) => ({ p, i, st: (games.get(p.id) || {}).state || (p.r ? 'post' : 'none') })), n = k => L.filter(x => { const g = games.get(x.p.id); return (g ? P.grade(x.p.l, g, sums.get(g.id)) : x.p.r || {}).tag === k; }).length;
    const part = (t, k, f) => { const A = L.filter(f); return A.length ? h('section', { class: 'part', key: k }, h('h2', null, t, h('span', { class: 'n' }, A.length)), h('ul', { class: 'picks' }, A.map(x => pickRow(x.p, x.i)))) : ''; };
    const paste = h('details', { class: 'paste', key: 'paste' }, h('summary', null, 'Have a picks link?'), h('label', null, 'Paste it here', h('input', { id: 'paste', type: 'url', autocomplete: 'off' })), btn('paste', 'Load picks', { class: 'btn' }));
    const msg = h('p', { class: 'msg', role: 'status', key: 'msg' }, S.msg);
    if (!picks.length) return [h('h1', { key: 'h' }, 'My picks'), msg, empty('Nothing here yet. Add a player line and watch it move while the game is on.', btn('add', 'Add a player line', { class: 'btn main' })), paste];
    const sum = [[n('hit'), 'hit'], [n('missed'), 'missed'], [L.filter(x => x.st === 'in').length, 'in play now']].filter(x => x[0]).map(x => x.join(' ')).join(', ');
    return [h('h1', { key: 'h' }, 'My picks'), msg, h('div', { class: 'bar', key: 'bar' }, h('p', null, sum || `${picks.length} on the list`), btn('add', 'Add a line', { class: 'btn main' })),
      part('Live', 'in', x => x.st === 'in'), part('Upcoming', 'pre', x => x.st === 'pre' || x.st === 'none'), part('Finished', 'post', x => x.st === 'post' || x.st === 'off'),
      L.some(x => x.st === 'post') ? btn('clear', 'Remove finished', { key: 'clear', class: 'btn' }) : '', paste];
  }
  function addPicks(list) {
    let n = 0; const t = E.today();
    for (const x of list) if (picks.length < 300 && !picks.some(p => p.l === x.l && p.g === x.g && p.s === x.s && (!p.d || p.d >= t))) { picks.push({ ...x, id: '', d: '', lg: '', on: t, r: null }); n++; }
    savePicks(); return n;
  }
  // Picks that came in the address: save them, then take them out of the address bar.
  function fromUrl() {
    if (!location.hash.startsWith('#w=')) return false;
    const list = P.decode(location.hash); history.replaceState({ picks: 1 }, '', location.pathname + location.search);
    if (list) { const n = addPicks(list); S.msg = n ? `${n} pick${n === 1 ? '' : 's'} added.` : 'Those picks are already here.'; } else S.msg = 'That picks link didn\u2019t work.';
    return true;
  }
  const FORM = {
    hoops: ['points', 'rebounds', 'assists', 'threes', 'steals', 'blocks', 'points + rebounds + assists', 'points + rebounds', 'points + assists', 'rebounds + assists', 'turnovers'],
    football: ['passing yards', 'passing touchdowns', 'rushing yards', 'receiving yards', 'receptions', 'rushing + receiving yards', 'completions', 'carries', 'rushing touchdowns', 'receiving touchdowns', 'tackles', 'sacks'],
    hockey: ['goals', 'assists', 'points', 'shots on goal', 'saves', 'hits', 'blocks'], soccer: ['goals', 'assists', 'shots', 'shots on target', 'saves'],
  };
  const everyone = lg => { const out = new Map(); for (const g of onDay(lg, E.today())) { const s = sums.get(g.id); if (s) for (const t of g.order) for (const x of s.groups[t]) for (const r of x.rows) out.set(r.name, g); } return out; };
  const options = (el, list) => el.replaceChildren(...list.map(([v, t]) => { const o = document.createElement('option'); o.value = v; if (t !== undefined) o.textContent = t; return o; }));
  let formGame = '';
  function openAdd(name, id) {
    const g = games.get(id); formGame = g ? g.id : ''; options($('add-lg'), E.LEAGUES.map(l => [l.id, l.name]));
    $('add-lg').value = g ? g.lg : playerLg() || 'nba'; $('add-name').value = name || ''; $('add-n').value = ''; $('add-err').textContent = ''; formLg(); $('add').showModal(); $(name ? 'add-n' : 'add-name').focus();
  }
  function formLg() { const lg = $('add-lg').value; options($('add-stat'), FORM[E.league(lg).kind].map(s => [s, s[0].toUpperCase() + s.slice(1)])); options($('add-names'), [...everyone(lg).keys()].map(n => [n])); }
  function submitAdd() {
    const lg = $('add-lg').value, name = $('add-name').value.trim(), raw = $('add-n').value.trim(), under = $('add-dir').value === 'under', n = Number(raw), err = t => { $('add-err').textContent = t; };
    if (!name) return err('Type a player\u2019s name.');
    if (!/^\d+(\.\d+)?$/.test(raw) || !(n > 0)) return err('Type a number above 0.');
    let g = games.get(formGame); if (g && (g.lg !== lg || !sums.has(g.id) || !E.find(sums.get(g.id), name).length)) g = null;
    if (!g) g = [...everyone(lg)].filter(([k]) => E.bare(k) === E.bare(name)).map(x => x[1])[0];
    const item = P.tidy({ l: `${name} ${under ? `under ${n}` : `${Math.ceil(n)}+`} ${$('add-stat').value}`, g: g ? `${g.away.abbr} vs ${g.home.abbr}` : '', s: E.league(lg).name });
    if (!item || !P.parse(item.l)) return err('That name won\u2019t work here.');
    const added = addPicks([item]); if (g && added) { const p = picks[picks.length - 1]; p.id = g.id; p.lg = g.lg; p.d = E.etDay(g.at); savePicks(); }
    S.msg = added ? `Added ${item.l}.` : 'That one is already on your list.'; $('add').close(); if (S.view === 'picks') render(); else later();
  }

  // ---------- putting it on the page ----------
  const VIEWS = { scores, game: gameView, players, picks: picksView }, at = {};
  let queued = 0;
  const later = () => { if (!queued) queued = requestAnimationFrame(() => { queued = 0; render(); }); };
  function render() { settle(); draw($(S.view), VIEWS[S.view]().flat(9).filter(x => x !== '' && x !== null && x !== undefined && x !== false)); note(); }
  function route() {
    const from = S.view + S.id; at[from] = window.scrollY;
    const m = /^#\/game\/([a-z]+)\/(\d{1,20})$/.exec(location.hash), v = (/^#\/(scores|players|picks)$/.exec(location.hash) || [])[1];
    if (location.hash === '#main') return $('main').focus();
    if (fromUrl()) { S.view = 'picks'; S.id = ''; }
    else if (m && E.league(m[1])) { if (S.id !== m[2]) { Object.assign(S, { tab: 'box', team: 'both', sort: {}, plays: 40, scoring: false }); at['game' + m[2]] = 0; } S.view = 'game'; S.lg = m[1]; S.id = m[2]; }
    else { S.view = v || (history.state && history.state.picks ? 'picks' : 'scores'); S.id = ''; if (S.view !== 'picks') S.msg = ''; }
    for (const k in VIEWS) $(k).hidden = k !== S.view;
    if (S.view !== 'game') $('game').replaceChildren();
    for (const a of document.querySelectorAll('[data-nav]')) { const on = a.dataset.nav === (S.view === 'game' ? 'scores' : S.view); if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); }
    document.title = { scores: 'Live scores', game: 'Game', players: 'Players', picks: 'My picks' }[S.view]; render();
    const h1 = $(S.view).querySelector('h1'); if (S.view === 'game' && h1) document.title = h1.textContent;
    if (from !== S.view + S.id) window.scrollTo(0, at[S.view + S.id] || 0);
    if (!document.hidden && clock) tick();
  }
  const ACT = {
    day: b => { S.day = E.addDays(S.day, +b.dataset.v); S.auto = S.day === E.today(); S.cap = 24; }, today: () => { S.day = E.today(); S.auto = true; },
    filter: b => { S.filter = b.dataset.v; }, tab: b => { S.tab = b.dataset.v; }, team: b => { S.team = b.dataset.v; }, scoring: b => { S.scoring = !!b.dataset.v; S.plays = 40; },
    sort: b => { const x = b.dataset.x; S.sort[x] = flip(S.sort[x], b.dataset.v); }, psort: b => { const k = b.dataset.v, a = b.closest('th').getAttribute('aria-sort'); S.psort = { k, dir: a === 'descending' ? 1 : a === 'ascending' ? -1 : k === 'name' ? 1 : -1 }; },
    plg: b => { Object.assign(S, { plg: b.dataset.v, pcat: '', psort: null, rows: 100, cap: 24 }); }, pcat: b => { S.pcat = b.dataset.v; S.psort = null; S.rows = 100; }, lead: b => { S.pcat = b.dataset.x; S.psort = { k: b.dataset.v, dir: -1 }; S.rows = 100; },
    'more-plays': () => { S.plays += 60; }, 'more-rows': () => { S.rows += 150; }, 'more-games': () => { S.cap += 24; },
    retry: () => { for (const j of jobs.values()) if (j.fails) { j.start = 0; j.fails = 0; } },
    want: b => openAdd(b.dataset.n, b.dataset.g), add: () => openAdd(), 'add-close': () => $('add').close(),
    drop: b => { const p = picks.splice(+b.dataset.v, 1)[0]; savePicks(); S.msg = p ? `Removed ${p.l}.` : ''; const n = $('picks').querySelector('[data-act=add]'); if (n) n.focus(); },
    clear: () => { picks = picks.filter(p => { const g = games.get(p.id); return g ? g.state !== 'post' : !p.r; }); savePicks(); S.msg = 'Finished picks removed.'; },
    paste: () => { const i = $('paste'), L = P.decode(i.value); if (!L) { S.msg = 'That picks link didn\u2019t work.'; return; } const n = addPicks(L); i.value = ''; S.msg = n ? `${n} pick${n === 1 ? '' : 's'} added.` : 'Those picks are already here.'; },
  };
  document.addEventListener('click', e => { const b = e.target.closest('[data-act]'); if (!b || !ACT[b.dataset.act]) return; ACT[b.dataset.act](b); render(); if (!document.hidden && clock) tick(); });
  document.addEventListener('input', e => { if (e.target.id === 'q') { S.q = e.target.value.slice(0, 60); S.rows = 100; later(); } });
  document.addEventListener('keydown', e => {
    if (e.target.getAttribute && e.target.getAttribute('role') === 'tab' && /^Arrow(Left|Right)$/.test(e.key)) { const t = [...e.target.parentNode.children], n = t[(t.indexOf(e.target) + (e.key === 'ArrowRight' ? 1 : -1) + t.length) % t.length]; n.click(); n.focus(); e.preventDefault(); }
  });
  document.addEventListener('error', e => { if (e.target.tagName === 'IMG') e.target.hidden = true; }, true);
  $('add-form').addEventListener('submit', e => { e.preventDefault(); submitAdd(); });
  $('add-lg').addEventListener('change', () => { formGame = ''; formLg(); });
  document.addEventListener('visibilitychange', () => document.hidden ? sleep() : wake());
  window.addEventListener('pagehide', sleep); window.addEventListener('pageshow', wake); window.addEventListener('online', () => { for (const j of jobs.values()) j.start = 0; });
  window.addEventListener('storage', e => { if (e.key === 'picks') { picks = loadPicks(); later(); } });
  window.addEventListener('hashchange', route);
  loadBoards(); route(); wake();
})();
