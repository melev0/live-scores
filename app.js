'use strict';
// The screens. Data comes from espn.js, grading from picks.js.
(() => {
  const E = ESPN, P = PICKS, { h, draw } = DRAW, T = TRACK, $ = id => document.getElementById(id);
  const LIVE = 5e3, SLOW = 60e3, DONE = 600e3, TIMEOUT = 8e3, MAX_SUMS = 4;

  // ---------- state ----------
  const store = { get(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private mode: keep it in memory */ } } };
  const games = new Map(), boards = new Map(), sums = new Map(), jobs = new Map();   // boards: "nba:20261226" -> {ids, at}
  const S = { view: 'scores', lg: '', id: '', day: E.today(), auto: true, filter: 'all', tab: '', team: 'both', only: '', plays: 40, court: '', shotSide: 'both', shotWho: '', head: '', sort: {}, plg: '', pcat: '', psort: null, q: '', rows: 100, cap: 24, msg: '' };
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
    return { key: 's:' + id, heavy: true, every, run: async sig => { const s = await E.summary(lg, id, sig), was = sums.get(id);
      if (was && s.game.pos < was.game.pos && s.game.state !== 'off' && (was.old = (was.old || 0) + 1) < 3) return;      // an older copy: the ball must not jump back
      s.at = Date.now(); s.game = { ...s.game }; sums.set(id, s); take({ ...s.game, home: { ...s.game.home }, away: { ...s.game.away } }, 'sum'); } };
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
    return h('div', { class: 'team' + lede(g, s), key: s }, h('span', { class: 'patch', vars: { '--tc': T.colors(g)[s].fill } }, logo(t)),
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
  // The picks on this game, bets first, and how each one stands
  const here = g => picks.filter(p => p.id ? p.id === g.id : p.g && P.match(p, [g])).map(p => ({ p, q: P.parse(p.l), v: P.grade(p.l, g, sums.get(g.id)) })).sort((a, b) => P.rank(a.p.t) - P.rank(b.p.t));
  function listed(g) { const out = new Map(); for (const x of here(g)) if (x.q && x.q.type === 'player') { const k = E.bare(x.q.name); if (out.has(k)) out.get(k).more++; else out.set(k, { ...x, name: k, more: 0 }); } return out; }
  const chip = p => h('span', { class: 'mine ' + (p.t || '') }, p.t || 'My pick'), kindTag = m => chip(m.p), stands = m => [m.v.now, m.v.tag !== 'live' && P.TAG[m.v.tag] && P.TAG[m.v.tag].toLowerCase()].filter(Boolean).join(', ') + (m.more ? `, and ${m.more} more` : '');
  const pname = (r, g, mark, sub) => h('th', { scope: 'row', class: 'name' }, btn('want', [h('span', { class: 'pn' }, r.name), r.on ? h('span', { class: 'court', role: 'img', 'aria-label': E.league(g.lg).kind === 'soccer' ? 'on the pitch' : g.lg === 'nhl' ? 'on the ice' : 'on the court' }) : '', mark ? kindTag(mark) : '', sub ? h('small', null, sub) : '', mark && stands(mark) ? h('small', { class: 'how ' + mark.v.tag }, stands(mark)) : ''], { 'data-n': r.name, 'data-g': g.id, title: 'Add to my picks' }));
  function table(g, side, x, mine) {
    const s = S.sort[x.key], cap = `${team(g, g[side])}, ${x.title}`;
    return h('div', { class: 'scroll', key: side + x.key, tabindex: 0, role: 'region', 'aria-label': cap }, h('table', null, h('caption', null, x.title === 'Players' ? team(g, g[side]) : [h('span', { class: 'cap' }, g[side].abbr), ' ', x.title]),
      h('thead', null, h('tr', null, head('sort', 'name', 'Player', s, { 'data-x': x.key }), x.cols.map(([k, t]) => head('sort', k, t, s, { 'data-x': x.key })))),
      h('tbody', null, sorted(x.rows, s).map(r => h('tr', { key: r.id, class: (r.starter ? 'starter' : '') + (r.dnp ? ' dnp' : '') + (mine.has(E.bare(r.name)) ? ' my' : '') },
        pname(r, g, mine.get(E.bare(r.name)), [r.pos, r.starter && g.lg !== 'nhl' && 'starter'].filter(Boolean).join(', ')),
        r.dnp ? h('td', { class: 'out', colspan: x.cols.length }, r.dnp) : x.cols.map(([k]) => h('td', { key: k, class: s && s.k === k ? 'by' : null }, r.v[k] || '\u2013'))))))) ;
  }
  const tint = g => { const c = T.colors(g); return { '--home': c.home.mark, '--away': c.away.mark, '--homef': c.home.fill, '--awayf': c.away.fill, '--homeo': c.home.on, '--awayo': c.away.on }; };
  function gameView() {
    const s = sums.get(S.id), g = games.get(S.id), j = jobs.get('s:' + S.id), back = h('a', { class: 'back', href: '#/scores', key: 'back' }, '\u2039 Scores');
    if (!g) return [back, h('h1', { key: 'h', class: 'sr' }, 'Game'), j && j.fails ? empty('This game can\u2019t load right now.', btn('retry', 'Try again', { class: 'btn' })) : ghosts()];
    const l = E.league(g.lg), tab = S.tab || (g.state === 'in' ? 'cast' : 'box'); if (s && !S.tab) S.tab = tab;                       // a live game opens on Gamecast. After that the tab only changes when you tap it.
    const n = Math.max(l.kind === 'soccer' ? 2 : l.n, g.home.lines.length, g.away.lines.length), per = [...Array(n).keys()].map(i => l.kind === 'soccer' ? ['1st', '2nd', 'ET', 'ET2', 'Pens'][i] || String(i + 1) : E.periodName(l, i + 1).replace(/^[QPH]/, ''));
    const side = t => h('div', { class: 'side' + lede(g, t), key: t }, h('span', { class: 'tname' }, team(g, g[t])), g.poss === t ? h('span', { class: 'ball', role: 'img', 'aria-label': 'has the ball' }) : '', g[t].rec ? h('small', null, g[t].rec) : '');
    const sc = t => g[t].score === null ? '' : h('span', { key: t, class: 'big' + lede(g, t) + (bumped(g, t) ? ' bump' : '') }, g[t].score);
    const [a, b] = g.order, c = T.colors(g), half = (t, k) => h('span', { class: 'half ' + k, key: k, vars: { '--tc': c[t].fill } }, logo(g[t]));
    const lines = () => started(g) && (g.home.lines.length || g.away.lines.length) ? h('div', { class: 'scroll lines', key: 'lines', tabindex: 0, role: 'region', 'aria-label': 'Score by period' }, h('table', null, h('thead', null, h('tr', null, h('th', { scope: 'col', class: 'name' }, h('span', { class: 'sr' }, 'Team')), per.map((p, i) => h('th', { scope: 'col', key: i }, p)), h('th', { scope: 'col', key: 'T' }, 'T'))),
      h('tbody', null, g.order.map(t => h('tr', { key: t }, h('th', { scope: 'row', class: 'name' }, g[t].abbr), per.map((_, i) => h('td', { key: i }, g[t].lines[i] || '\u2013')), h('td', { key: 'T', class: 'by' }, g[t].score)))))) : '';
    return [h('div', { class: 'gtop', key: 'back' }, back, h('span', { class: 'lg' }, l.name)), h('h1', { key: 'h', class: 'sr' }, `${g[a].full || g[a].name} ${l.kind === 'soccer' ? 'vs' : 'at'} ${g[b].full || g[b].name}`),
      h('header', { class: 'board ' + g.state, key: 'board' }, h('div', { class: 'poster', key: 'poster' }, half(a, 'l'), half(b, 'r'), h('div', { class: 'mid', key: 'mid' }, h('div', { class: 'nums' }, sc(a), g[a].score !== null ? h('span', { class: 'dash', 'aria-hidden': 'true' }, '\u2013') : '', sc(b)), h('span', { class: 'st' + (g.state === 'in' ? ' on' : '') }, status(g)))),
        h('div', { class: 'names', key: 'names' }, side(a), side(b))),
      h('div', { class: 'tabs', role: 'tablist', 'aria-label': 'Game details', key: 'tabs' }, [['cast', 'Gamecast'], ['box', 'Box score'], ['stats', 'Team stats'], ['plays', 'Plays']].map(([v, t]) => btn('tab', t, { key: v, role: 'tab', id: 'tab-' + v, 'data-v': v, 'aria-selected': String(tab === v), 'aria-controls': 'panel', tabindex: tab === v ? 0 : -1 }))),
      h('div', { id: 'panel', class: 'panel', role: 'tabpanel', 'aria-labelledby': 'tab-' + tab, key: 'panel-' + tab, vars: tint(g) }, tab === 'cast' && s && s.plays.length ? '' : [lately(g), lines()], !s ? (j && j.fails ? empty('Player stats can\u2019t load right now. Trying again.') : ghosts()) : tab === 'cast' ? cast(g, s, lines) : tab === 'box' ? [strip(g), box(g, s)] : tab === 'stats' ? teamStats(g, s) : plays(g, s)),
      s && tab !== 'cast' ? clips(s) : '', newer(s)];
  }

  // Above the tabs nothing changes from tab to tab, so they stay under your thumb. This goes below them.
  const lately = g => g.state === 'in' && (g.down || g.last) ? h('p', { class: 'last' + (g.red ? ' red' : ''), key: 'last' }, g.down ? h('b', null, g.down + ' ') : '', g.last) : g.note ? h('p', { class: 'last', key: 'last' }, g.note) : '';

  // ---------- Gamecast ----------
  // The score after a play. In a shootout ESPN's plays carry the shootout's own score, so it says so.
  const after = (g, p) => p.tally ? h('b', { class: 'ps so' }, h('small', null, 'Shootout'), ' ', g.order.map(t => p.tally[t]).join('\u2013')) : p.home !== null ? h('b', { class: 'ps' }, g.order.map(t => p[t]).join('\u2013')) : '';
  const stamp = (g, p) => (g.lg === 'epl' && p.clock ? [p.clock] : [p.per, p.clock]).filter(Boolean).join(' ');
  const courtOf = (g, s) => S.court || (g.state === 'post' && s.cast.shots.length ? 'shots' : 'live');
  function cast(g, s, lines) {
    if (g.state === 'pre') return empty(`Gamecast starts when the game does, ${when(g)}.`);
    const kind = E.league(g.lg).kind, last = s.plays[0], view = S.court = courtOf(g, s), p = last && last.scoring ? after(g, last) : '', hint = kind === 'hockey' || kind === 'soccer' ? 'ESPN\u2019s plays. Teams attack away from their logo.' : 'Follows ESPN\u2019s plays. In between, just who has the ball.';
    const stage = !s.cast.steps.length ? '' : h('section', { class: 'cast', key: 'cast', 'aria-label': view === 'live' ? 'Live tracker' : 'Shot chart' },
      view === 'live' ? h('div', { class: 'strip', key: 'strip', keep: true }) : tally(g, s),
      h('div', { class: 'stage ' + kind, key: 'stage' }, T.floor(g, kind), g.order.map((t, i) => h('span', { class: 'end ' + (['l', 'r'][kind === 'football' ? 9 : i] || 'none'), key: 'e' + t }, logo(g[t]))), view === 'live' ? h('div', { class: 'action', key: 'live', keep: true, 'aria-hidden': 'true' }) : dots(g, s, kind)),
      h('div', { class: 'under', key: 'under' }, s.cast.shots.length ? h('div', { class: 'seg', role: 'group', 'aria-label': 'What the picture shows' }, [['live', g.state === 'in' ? 'Live' : 'Last plays'], ['shots', 'Shots']].map(([v, t]) => btn('court', t, { key: v, 'data-v': v, 'aria-pressed': String(view === v) }))) : h('p', { class: 'hint', key: 'hint' }, hint), view === 'live' ? btn('replay', 'Replay', { class: 'btn small', key: 'replay', 'aria-label': 'Replay the last few plays' }) : ''),
      view === 'shots' ? shotFilters(g, s) : s.cast.shots.length ? h('p', { class: 'hint', key: 'hint' }, hint) : '');
    return [stage, last ? h('div', { class: 'lastplay', key: 'lastplay' }, h('small', null, 'Last play' + (stamp(g, last) ? ', ' + stamp(g, last) : '')), h('p', null, last.text, ' ', p)) : '', strip(g), chanceLine(g, s), clips(s), lines(), plays(g, s)];
  }
  // What the tracker's top line says. part 0: a play begins, with the score as it was. 1: how it ended. 2: waiting, so who has the ball.
  let shown = '', spoke = null, scored = '';
  function onStep(step, back, part, fill) {
    const n = $('game').querySelector('.strip'), g = games.get(S.id); if (!n || !g) return; const kind = E.league(g.lg).kind, ball = kind === 'hoops' || kind === 'football', name = t => t ? team(g, g[t]) : '', c = T.colors(g), from = step.of || step.side;
    const wait = part === 2 && ball && step.poss, t = wait ? step.poss : step.td || (kind === 'football' && step.k === 'end' ? '' : from), end = step.done || step.say;
    const title = wait ? `${name(step.poss)} ball${step.down ? ', ' + step.down : ''}` : fill(part === 0 ? step.start : end) || (g.state === 'in' ? 'In play' : status(g));
    const who = step.who, him = step.mate ? `${who} to ${step.mate}` : [who, name(from)].filter(Boolean).join(', ');
    const did = () => {                                                                                        // "Randle (BKN) made a two": his team is named whenever it isn't the one with the ball now
      if (kind === 'football') return [fill(end), step.spot && `Ball on ${step.spot}`].filter(Boolean).join('. ');
      const his = from && from !== step.poss ? ` (${g[from].abbr})` : '', say = x => who ? x + his + (step.did ? ' ' + step.did : ', ' + step.say.toLowerCase()) : fill(step.say) + (his && step.k !== 'time' ? `, ${name(from)}` : ''), full = say(who);
      return full.length > 34 && who ? say(CAST.last(who)) : full;
    };
    const sub = wait ? did() : fill(step.about) || (step.k === 'time' || step.k === 'end' ? step.poss ? `${name(step.poss)} ball` : '' : him), so = step.tally;
    const score = part === 0 ? shown : so ? g.order.map(x => so[x]).join('\u2013') : step.score ? g.order.map(x => step.score[x]).join('\u2013') : ''; shown = score;
    n.classList.toggle('back', back);
    draw(n, [h('span', { class: 'patch', key: 'patch', vars: { '--tc': t ? c[t].fill : 'transparent' } }, t ? logo(g[t]) : ''), h('div', { class: 'say', key: 'say' }, h('b', null, title), h('span', { class: step.red && part ? 'hot' : null }, sub || '\u00a0')), h('div', { class: 'at', key: 'at' }, score ? h('b', null, score) : '', h('span', null, back ? 'Replay' : so ? 'Shootout' : stamp(g, step)))]);
    if (part === 1 && !back && (step.made || step.td)) scored = `${title}. ${sub}`; if (part === 2 && !back) speak(g, step, title, sub, name);
  }
  // For a screen reader: scores and changes of possession, once each. Not every play.
  function speak(g, step, title, sub, name) {
    const was = spoke, goal = scored; scored = ''; spoke = { game: g.id, id: step.id, poss: step.poss }; if (!was || was.game !== g.id) { $('live').textContent = ''; return; }
    const turned = was.id !== step.id && step.poss && step.poss !== was.poss; if (!goal && !turned) return;
    const now = step.score || { home: g.home.score, away: g.away.score }, text = [goal, turned && (goal ? title : `${title}. ${sub}`), goal && !step.tally && g.order.map(t => `${name(t)} ${now[t]}`).join(', ')].filter(Boolean).join('. '); if ($('live').textContent !== text) $('live').textContent = text;
  }
  const shotList = s => s.cast.shots.filter(x => (S.shotSide === 'both' || x.side === S.shotSide) && (!S.shotWho || x.who === S.shotWho));
  function dots(g, s, kind) {
    const L = shotList(s), n = L.filter(x => !x.og).length, r = { hoops: .95, hockey: 1.9, soccer: 1.3 }[kind], new1 = s.cast.shots[s.cast.shots.length - 1], at = x => ({ cx: x.at[0].toFixed(1), cy: x.at[1].toFixed(1) });
    return h('svg', { class: 'floor dots', key: 'dots', viewBox: `0 0 ${CAST.SIZE[kind].join(' ')}`, role: 'img', 'aria-label': `${n} shots, ${L.filter(x => x.made).length} ${kind === 'hoops' ? 'made' : 'goals'}` }, L.map(x => h('circle', { key: x.id, class: `shot ${x.side}${x.made ? ' made' : ''}`, r, ...at(x) })), L.includes(new1) ? h('circle', { key: 'newest', class: 'newest', r: r * 2.1, ...at(new1) }) : '');
  }
  function tally(g, s) {
    const L = shotList(s).filter(x => !x.heave), kind = E.league(g.lg).kind, of = f => { const A = L.filter(f); return `${A.filter(x => x.made).length} of ${A.length}`; };
    return h('div', { class: 'strip', key: 'tally' }, g.order.filter(t => S.shotSide === 'both' || S.shotSide === t).map(t => h('div', { class: 'say', key: t }, h('b', null, h('i', { class: 'key ' + t }), `${g[t].abbr} ${kind === 'hoops' ? of(x => x.side === t) : L.filter(x => x.side === t && !x.og).length + ' shots'}`), h('span', null, kind === 'hoops' ? `Threes ${of(x => x.side === t && x.pts === 3)}` : `${L.filter(x => x.side === t && x.made).length} scored`))));
  }
  function shotFilters(g, s) {
    const names = [...new Set(s.cast.shots.filter(x => S.shotSide === 'both' || x.side === S.shotSide).map(x => x.who).filter(Boolean))].sort((a, b) => a.localeCompare(b)), L = shotList(s), x = L[L.length - 1];
    return [chips('shotSide', 'Shots by team', [['both', 'Both'], ...g.order.map(t => [t, g[t].abbr])], S.shotSide), h('label', { key: 'who' }, h('span', { class: 'sr' }, 'Shots by player'), h('select', { id: 'shot-who' }, [['', 'Every player'], ...names.map(n => [n, n])].map(([v, t]) => h('option', { key: v, value: v, selected: v === S.shotWho }, t)))),
      h('p', { class: 'hint', key: 'shot-hint' }, `Filled went in, hollow missed.${x ? ` Latest: ${[x.who, x.say.toLowerCase(), x.clock].filter(Boolean).join(', ')}.` : ''}`)];
  }
  // "10 of 10 assists" -> "10 of 10": the pick right beside it already says of what
  const brief = t => t.replace(/^(-?\d+ of [\d.]+) .*$/, '$1').replace(/^(-?\d+) [^,]*, needs (fewer than )?/, (_, n, u) => `${n}, ${u ? 'under' : 'needs'} `).replace(/, (?:[\d.]+ (?:to spare|short)|right on the line)$/, '');
  function strip(g) {
    const L = here(g); if (!L.length) return '';
    return h('ul', { class: 'mystrip', key: 'mystrip', 'aria-label': 'My picks on this game' }, L.slice(0, 8).map(({ p, v }, i) => h('li', { key: p.l + i, class: v.tag }, chip(p), h('div', null, h('b', null, p.l), v.now ? h('small', null, brief(v.now)) : ''), P.TAG[v.tag] ? h('span', { class: 'tag ' + v.tag }, P.TAG[v.tag]) : '')), L.length > 8 ? h('li', { key: 'more' }, h('a', { class: 'glink', href: '#/picks' }, `See all ${L.length}`)) : '');
  }
  function chanceLine(g, s) {
    const w = s.chance; if (!w) return ''; const f = w.home === w.away ? '' : w.home > w.away ? 'home' : 'away', n = w.pts.length - 1, pc = v => v > .99 && v < 1 ? '99%' : `${Math.round(v * 100)}%`;
    return h('section', { class: 'chance', key: 'chance' }, h('div', { class: 'head' }, h('h2', null, 'Win chance'), h('b', null, f ? `${team(g, g[f])} ${pc(w[f])}` : 'Even')), h('div', { class: 'graph' }, h('svg', { viewBox: '0 0 100 40', preserveAspectRatio: 'none', role: 'img', 'aria-label': f ? `${team(g, g[f])} are favoured, ${pc(w[f])}` : 'Even' }, h('path', { class: 'half', d: 'M0 20H100' }), h('path', { class: 'curve', d: w.pts.map((v, i) => `${i ? 'L' : 'M'}${(i / n * 100).toFixed(1)} ${(38 - v * 36).toFixed(1)}`).join('') })), h('span', { class: 'up' }, g.home.abbr), h('span', { class: 'dn' }, g.away.abbr)));
  }
  const clips = s => s.clips.length ? h('section', { class: 'clips', key: 'clips' }, h('h2', null, 'Highlights'), h('ul', null, s.clips.map(c => h('li', { key: c.id }, h('a', { href: c.href, target: '_blank', rel: 'noreferrer noopener' }, c.thumb ? h('img', { src: c.thumb, alt: '', loading: 'lazy', decoding: 'async' }) : '', h('span', null, c.title), h('small', null, h('svg', { viewBox: '0 0 24 24', 'aria-hidden': 'true' }, h('path', { d: 'M7 4l13 8-13 8z' })), c.secs ? `${Math.floor(c.secs / 60)}:${String(c.secs % 60).padStart(2, '0')}` : 'Watch', h('span', { class: 'sr' }, ', opens ESPN'))))))) : '';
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
  // Does this play mention him? Football writes "J.Love", so that counts too when only one player here fits it.
  const short = new WeakMap();
  function initials(s) { let m = short.get(s); if (!m) { m = new Map(); const seen = new Set(); for (const t of ['home', 'away']) for (const x of s.groups[t]) for (const r of x.rows) { if (seen.has(t + r.id)) continue; seen.add(t + r.id); const w = E.bare(r.name).split(' '), k = w.length > 1 ? w[0][0] + w[w.length - 1] : ''; m.set(k, (m.get(k) || 0) + 1); } short.set(s, m); } return m; }
  function mention(p, mine, s) {
    if (!mine.size) return null; if (p.words === undefined) { p.words = ` ${E.plain(p.text)} `; p.names = p.who.map(E.bare); }
    for (const [name, m] of mine) { const w = name.split(' '), k = w.length > 1 ? w[0][0] + w[w.length - 1] : ''; if (p.names.includes(name) || p.words.includes(` ${name} `) || k && p.words.includes(` ${k} `) && initials(s).get(k) === 1) return m; }
    return null;
  }
  // While you read down the list, new plays wait behind a button instead of pushing it down.
  let unread = 0;
  const reading = () => { const n = $('game').querySelector('.feed'); return !!n && window.scrollY > 60 && n.getBoundingClientRect().top < window.innerHeight * .5; };
  const newer = s => s && unread ? btn('newest', unread === 1 ? '1 new play' : `${unread} new plays`, { key: 'newer', class: 'newer' }) : '';
  const ORD = ['', '1st', '2nd', '3rd', '4th'];
  function title(p, g, s) {
    const l = E.league(g.lg), d = l.kind === 'football' && s.heads.get(p.grp); if (d) return [d.side && team(g, g[d.side]), d.text].filter(Boolean).join(', ');
    const n = +/\d+$/.exec(p.per || ''); return !p.per ? '' : /^Q/.test(p.per) ? `${ORD[n]} quarter` : /^P/.test(p.per) ? `${ORD[n]} period` : /^H/.test(p.per) || l.kind === 'soccer' && p.per !== 'ET' ? `${/^H/.test(p.per) ? ORD[n] : p.per} half` : p.per === 'SO' ? 'Shootout' : 'Overtime' + (n > 1 ? ' ' + n : '');
  }
  function plays(g, s) {
    if (!s.plays.length) return empty(g.state === 'pre' ? 'Plays show up here once it starts.' : 'ESPN has no plays for this game.');
    const mine = listed(g), first = s.plays[0].id; let from = S.head ? s.plays.findIndex(p => p.id === S.head) : 0; if (from < 0 || !reading()) from = 0;
    const fresh = new Set(from || !S.head || S.head === first ? [] : s.plays.slice(0, Math.max(0, s.plays.findIndex(p => p.id === S.head))).map(p => p.id)); if (!from) S.head = first;
    const want = S.only === '1' ? p => p.scoring : S.only === 'mine' ? p => mention(p, mine, s) : () => true, L = s.plays.slice(from).filter(want), secs = [];
    unread = s.plays.slice(0, from).filter(want).length;
    for (const p of L.slice(0, S.plays)) { const k = String(p.grp); if (!secs.length || secs[secs.length - 1].k !== k) secs.push({ k, p, L: [] }); secs[secs.length - 1].L.push(p); }
    const row = p => { const m = mention(p, mine, s); return h('li', { key: p.id, class: [p.scoring && 'scored', m && 'my', fresh.has(p.id) && 'fresh'].filter(Boolean).join(' ') || null },
      h('span', { class: 'pt' }, p.clock || p.per), p.side ? h('span', { class: 'pl' }, logo(g[p.side])) : h('span', { class: 'pl' }), h('div', { class: 'px' }, p.when ? h('small', null, p.when) : '', h('span', null, p.text), m ? h('small', { class: 'how ' + m.v.tag }, kindTag(m), ' ', stands(m)) : ''), p.scoring ? after(g, p) : ''); };
    return h('section', { class: 'feed', key: 'feed' }, chips('scoring', 'Which plays', [['', 'All plays'], ['1', 'Scoring'], ...(mine.size ? [['mine', 'My players']] : [])], S.only),
      !L.length ? empty(S.only === 'mine' ? 'None of your players yet.' : 'No scoring yet.') : h('div', { class: 'plays', key: 'plays' }, secs.map((x, i) => h('section', { key: x.k + (secs.findIndex(y => y.k === x.k) < i ? '-' + i : '') }, h('h3', null, title(x.p, g, s)), h('ol', null, x.L.map(row))))),
      L.length > S.plays ? btn('more-plays', 'Show more', { key: 'more', class: 'btn' }) : '');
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
        h('tbody', null, rows.slice(0, S.rows).map(r => h('tr', { key: r.key, class: mine.get(r.g.id).has(E.bare(r.name)) ? 'my' : null }, pname(r, r.g, mine.get(r.g.id).get(E.bare(r.name)), `${r.g[r.side].abbr}, ${r.g.clock}`), c.cols.map(([k]) => h('td', { key: k, class: s.k === k ? 'by' : null }, r.v[k] || '\u2013'))))))) : empty(`Nobody here matches \u201c${S.q}\u201d.`),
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
      h('div', { class: 'ptop' }, p.t ? chip(p) : '', h('strong', null, p.l), tag ? h('span', { class: 'tag ' + v.tag }, tag) : '', btn('drop', h('svg', { viewBox: '0 0 24 24', 'aria-hidden': 'true' }, h('path', { d: 'M6 6l12 12M18 6L6 18' })), { class: 'x', 'data-v': i, 'aria-label': `Remove ${p.l}` })),
      v.now ? h('p', { class: 'now' }, v.now) : '', v.pct !== null && !over ? h('progress', { max: 1, value: v.pct, 'aria-label': 'How close' }) : '',
      g ? h('a', { class: 'glink', href: url(g) }, text) : h('p', { class: 'glink' }, text));
  }
  function picksView() {
    const L = picks.map((p, i) => ({ p, i, st: (games.get(p.id) || {}).state || (p.r ? 'post' : 'none') })), n = k => L.filter(x => { const g = games.get(x.p.id); return (g ? P.grade(x.p.l, g, sums.get(g.id)) : x.p.r || {}).tag === k; }).length;
    const part = (t, k, f) => { const A = L.filter(f).sort((a, b) => P.rank(a.p.t) - P.rank(b.p.t)); return A.length ? h('section', { class: 'part', key: k }, h('h2', null, t, h('span', { class: 'n' }, A.length)), h('ul', { class: 'picks' }, A.map(x => pickRow(x.p, x.i)))) : ''; };
    const paste = h('details', { class: 'paste', key: 'paste' }, h('summary', null, 'Have a picks link?'), h('label', null, 'Paste it here', h('input', { id: 'paste', type: 'url', autocomplete: 'off' })), btn('paste', 'Load picks', { class: 'btn' }));
    const msg = h('p', { class: 'msg', role: 'status', key: 'msg' }, S.msg);
    if (!picks.length) return [h('h1', { key: 'h' }, 'My picks'), msg, empty('Nothing here yet. Add a player line and watch it move while the game is on.', btn('add', 'Add a player line', { class: 'btn main' })), paste];
    const sum = [[n('hit'), 'hit'], [n('missed'), 'missed'], [L.filter(x => x.st === 'in').length, 'in play now']].filter(x => x[0]).map(x => x.join(' ')).join(', ');
    return [h('h1', { key: 'h' }, 'My picks'), msg, h('div', { class: 'bar', key: 'bar' }, h('p', null, sum || `${picks.length} on the list`), btn('add', 'Add a line', { class: 'btn main' })),
      part('Live', 'in', x => x.st === 'in'), part('Upcoming', 'pre', x => x.st === 'pre' || x.st === 'none'), part('Finished', 'post', x => x.st === 'post' || x.st === 'off'),
      L.some(x => x.st === 'post') ? btn('clear', 'Remove finished', { key: 'clear', class: 'btn' }) : '', paste];
  }
  function addPicks(list) {
    let n = 0; const t = E.today(), same = x => { const p = picks.find(p => p.l === x.l && p.g === x.g && p.s === x.s && (!p.d || p.d >= t)); if (p && x.t) p.t = x.t; return !!p; };
    for (const x of list) if (picks.length < 300 && !same(x)) { picks.push({ ...x, id: '', d: '', lg: '', on: t, r: null }); n++; }
    savePicks(); return n;
  }
  // Picks that came in the address: save them, then take them out of the address bar.
  function fromUrl() {
    if (!location.hash.startsWith('#w=')) return false;
    const list = P.decode(location.hash), open = list && P.gameIn(location.hash); history.replaceState({ picks: 1 }, '', location.pathname + location.search + (open ? '#/scores' : ''));
    if (list) { const n = addPicks(list); S.msg = n ? `${n} pick${n === 1 ? '' : 's'} added.` : 'Those picks are already here.'; } else S.msg = 'That picks link didn\u2019t work.';
    if (open) history.pushState(null, '', `#/game/${open.lg}/${open.id}`);                                    // the scores sit behind it, so Back goes there
    return open ? 'game' : 'picks';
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
  function render() { settle(); const keep = holding(); draw($(S.view), VIEWS[S.view]().flat(9).filter(x => x !== '' && x !== null && x !== undefined && x !== false)); keep(); track(); note(); }
  // When something above grows or shrinks, what you're reading stays where it is. iPhones don't do this by themselves.
  function holding() {
    if (S.view !== 'game' || window.scrollY < 60) return () => {}; const n = [...$('game').querySelectorAll('.panel > :not(.feed), .feed li')].find(e => e.getBoundingClientRect().bottom > 80), was = n && n.getBoundingClientRect().top;
    return () => { if (!n || !n.isConnected) return; const d = n.getBoundingClientRect().top - was; if (Math.abs(d) >= 1) window.scrollBy(0, d); };
  }
  function track() {
    const n = S.view === 'game' ? $('game').querySelector('.action') : null, g = games.get(S.id), s = sums.get(S.id); if (!n || !g || !s) return T.unmount();
    const c = T.colors(g); T.mount(n, E.league(g.lg).kind, g.id, { home: { ...c.home, name: team(g, g.home) }, away: { ...c.away, name: team(g, g.away) } }, onStep); T.feed(s.cast.steps);
  }
  function route() {
    const from = S.view + S.id; at[from] = window.scrollY;
    const came = fromUrl(), m = /^#\/game\/([a-z]+)\/(\d{1,20})$/.exec(location.hash), v = (/^#\/(scores|players|picks)$/.exec(location.hash) || [])[1];
    if (location.hash === '#main') return $('main').focus();
    if (came === 'picks') { S.view = 'picks'; S.id = ''; }
    else if (m && E.league(m[1])) { if (S.id !== m[2]) { Object.assign(S, { tab: '', team: 'both', sort: {}, plays: 40, only: '', court: '', shotSide: 'both', shotWho: '', head: '' }); unread = 0; at['game' + m[2]] = 0; } S.view = 'game'; S.lg = m[1]; S.id = m[2]; }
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
    filter: b => { S.filter = b.dataset.v; }, tab: b => { S.tab = b.dataset.v; S.head = ''; unread = 0; }, team: b => { S.team = b.dataset.v; }, scoring: b => { S.only = b.dataset.v; S.plays = 40; },
    court: b => { S.court = b.dataset.v; }, replay: () => T.replay(), shotSide: b => { S.shotSide = b.dataset.v; S.shotWho = ''; },
    newest: () => { S.head = ''; unread = 0; const n = $('game').querySelector('.feed'); if (n) { S.head = (((sums.get(S.id) || {}).plays || [])[0] || {}).id || ''; window.scrollTo({ top: window.scrollY + n.getBoundingClientRect().top - 70 }); } },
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
  document.addEventListener('change', e => { if (e.target.id === 'shot-who') { S.shotWho = e.target.value; later(); } });
  window.addEventListener('scroll', () => { if (unread && !reading()) later(); }, { passive: true });
  document.addEventListener('keydown', e => {
    if (e.target.getAttribute && e.target.getAttribute('role') === 'tab' && /^Arrow(Left|Right)$/.test(e.key)) { const t = [...e.target.parentNode.children], n = t[(t.indexOf(e.target) + (e.key === 'ArrowRight' ? 1 : -1) + t.length) % t.length]; n.click(); n.focus(); e.preventDefault(); }
  });
  document.addEventListener('error', e => {                                                                     // no dark version of a crest: the usual one, then none
    const n = e.target; if (n.tagName !== 'IMG') return; if (n.src.includes('/soccer/500-dark/')) n.src = n.src.replace('/soccer/500-dark/', '/soccer/500/'); else n.hidden = true;
  }, true);
  $('add-form').addEventListener('submit', e => { e.preventDefault(); submitAdd(); });
  $('add-lg').addEventListener('change', () => { formGame = ''; formLg(); });
  document.addEventListener('visibilitychange', () => document.hidden ? sleep() : wake());
  window.addEventListener('pagehide', sleep); window.addEventListener('pageshow', wake); window.addEventListener('online', () => { for (const j of jobs.values()) j.start = 0; });
  window.addEventListener('storage', e => { if (e.key === 'picks') { picks = loadPicks(); later(); } });
  window.addEventListener('hashchange', route);
  loadBoards(); route(); wake();
})();
