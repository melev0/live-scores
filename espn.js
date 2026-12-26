'use strict';
// Fetches ESPN's public JSON and turns it into plain objects. Nothing here touches the page.
// Every string that comes out is untrusted text: the screens only ever write it as text.
const ESPN = (C => {
  const BASE = 'https://site.api.espn.com/apis/site/v2/sports/';
  // len = seconds in a period, n = periods in a normal game
  const LEAGUES = [
    { id: 'nba', name: 'NBA', path: 'basketball/nba', kind: 'hoops', len: 720, n: 4 },
    { id: 'nfl', name: 'NFL', path: 'football/nfl', kind: 'football', len: 900, n: 4 },
    { id: 'nhl', name: 'NHL', path: 'hockey/nhl', kind: 'hockey', len: 1200, n: 3 },
    { id: 'cfb', name: 'CFB', path: 'football/college-football', q: '&groups=80', kind: 'football', len: 900, n: 4 },
    { id: 'cbb', name: 'CBB', path: 'basketball/mens-college-basketball', q: '&groups=50', kind: 'hoops', len: 1200, n: 2 },
    { id: 'epl', name: 'EPL', path: 'soccer/eng.1', kind: 'soccer', len: 5400, n: 1 },
  ];
  const league = id => LEAGUES.find(l => l.id === id);
  const arr = v => Array.isArray(v) ? v : [];
  const str = v => typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '';
  const num = v => { const n = parseFloat(str(v).replace('+', '')); return Number.isFinite(n) ? n : 0; };
  const hex = v => /^[0-9a-f]{6}$/i.test(str(v)) ? '#' + str(v).toLowerCase() : '';
  const idOf = v => /^\d{1,20}$/.test(str(v)) ? str(v) : '';

  // ---------- days ----------
  const etf = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' });
  const etDay = t => etf.format(t).replace(/\D/g, '');               // 20261226, US Eastern
  const today = () => etDay(Date.now() - 5 * 3600e3);                // late games still belong to last night until 5 am Eastern
  const toDate = d => new Date(Date.UTC(+d.slice(0, 4), +d.slice(4, 6) - 1, +d.slice(6, 8), 12));
  const addDays = (d, n) => { const t = toDate(d); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10).replace(/-/g, ''); };

  // ---------- network ----------
  async function get(url, signal) {
    // no-store: the browser's own copy would hide changes for a few extra seconds
    const r = await fetch(url, { signal, cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer' });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return r.json();
  }
  async function board(lg, dates, signal) {
    const l = league(lg), j = await get(`${BASE}${l.path}/scoreboard?dates=${dates}${l.q || ''}`, signal);
    if (!j || !Array.isArray(j.events)) throw new Error('Not a scoreboard');
    return j.events.map(e => { try { return game(e, l); } catch { return null; } }).filter(Boolean);
  }
  async function summary(lg, id, signal) {
    const l = league(lg), j = await get(`${BASE}${l.path}/summary?event=${id}`, signal);
    if (!j || !j.header || !arr(j.header.competitions).length) throw new Error('Not a game');
    return parseSummary(j, l);
  }

  // ---------- pictures: ESPN's own host only, and small ----------
  function image(u, px = 80) {
    u = str(u);
    if (!/^https:\/\/a\.espncdn\.com\/[\w./-]+$/.test(u)) return '';
    const p = u.slice('https://a.espncdn.com'.length);
    return p.startsWith('/i/') ? `https://a.espncdn.com/combiner/i?img=${p}&w=${px}&h=${px}` : u;
  }

  // ---------- games ----------
  const secs = s => { const m = /^(\d+):(\d+)/.exec(s); return m ? +m[1] * 60 + +m[2] : parseInt(s, 10) || 0; };
  // e: a scoreboard event, or a summary's header (same shape, fewer fields)
  function game(e, l) {
    const c = arr(e.competitions)[0], S = e.status || c.status || {}, t = S.type || {}, id = idOf(e.id);
    const H = arr(c.competitors).find(x => x.homeAway === 'home'), A = arr(c.competitors).find(x => x.homeAway === 'away');
    if (!id || !H || !A) return null;
    let state = ['pre', 'in', 'post'].includes(t.state) ? t.state : 'pre';
    if (/POSTPONED|CANCELED|CANCELLED|ABANDONED|FORFEIT/.test(str(t.name)) || (state === 'post' && t.completed === false)) state = 'off';
    const period = +S.period || 0, sit = c.situation || {}, last = sit.lastPlay || {}, soccer = l.kind === 'soccer';
    // seconds left in the period; for soccer, seconds played
    const left = soccer ? (/HALFTIME/.test(str(t.name)) ? 2700 : Math.min(secs(str(S.displayClock)) * 60 || +S.clock || 0, 5400)) : Math.min(secs(str(S.displayClock)), l.len);
    // how much of the game is gone, 0 to 1. Overtime counts as "nearly over", never over.
    const gone = soccer ? left : Math.min(period, l.n) * l.len - (period <= l.n ? left : 0);
    const done = state === 'post' ? 1 : state !== 'in' ? 0 : Math.max(0, Math.min(.995, gone / (l.len * l.n)));
    const team = x => {
      const T = x.team || {}, L = arr(T.logos), pick = r => (L.find(g => arr(g.rel).includes(r)) || {}).href;
      const rank = +(x.curatedRank && x.curatedRank.current) || +x.rank || 0;
      return {
        color: hex(T.color), alt: hex(T.alternateColor),
        id: idOf(T.id || x.id), abbr: str(T.abbreviation), name: str(T.name) || str(T.shortDisplayName) || str(T.displayName), short: str(T.shortDisplayName),
        loc: str(T.location), full: str(T.displayName), logo: image(T.logoDark || pick('dark') || (soccer ? str(T.logo).replace('/soccer/500/', '/soccer/500-dark/') : T.logo) || pick('default')),
        score: state === 'pre' || state === 'off' ? null : num(x.score), won: x.winner === true, rank: rank > 0 && rank < 26 ? rank : 0,
        rec: str((arr(x.records)[0] || arr(x.record)[0] || {}).summary), lines: arr(x.linescores).map(v => str(v.displayValue) || str(v.value)),
      };
    };
    // Colleges go by their school. The scoreboard says "James Madison" where a game's own page says "Dukes".
    const college = l.id === 'cfb' || l.id === 'cbb', fix = t => { if (college && t.loc && (!t.short || t.short === t.name)) t.short = t.loc; return t; };
    const home = fix(team(H)), away = fix(team(A)), pid = str(sit.possession);
    const sd = str(t.shortDetail) || str(t.detail), m = /^(.+?) - (.+)$/.exec(sd);
    return {
      id, lg: l.id, at: Date.parse(e.date || c.date) || 0, tbd: c.timeValid === false || /TBD/.test(sd), state, home, away, period, done,
      order: soccer ? ['home', 'away'] : ['away', 'home'],
      clock: state === 'in' && m ? `${m[2]} ${m[1]}` : state === 'pre' ? '' : sd || (state === 'post' ? 'Final' : ''),
      poss: state !== 'in' ? '' : pid && pid === home.id || H.possession === true ? 'home' : pid && pid === away.id || A.possession === true ? 'away' : '',
      down: state === 'in' ? str(sit.downDistanceText) || str(sit.shortDownDistanceText) : '', red: sit.isRedZone === true,
      last: state === 'in' ? str(last.text) || (soccer ? soccerLast(c, home, away) : '') : '', note: str((arr(c.notes)[0] || {}).headline),
      // position in the game, to tell an older answer from a newer one
      pos: { pre: 0, in: 1, post: 2, off: 3 }[state] * 1e6 + (state === 'in' ? (soccer ? left : period * 1e4 + l.len - left) : 0),
    };
  }
  function soccerLast(c, home, away) {
    const d = arr(c.details).slice(-1)[0]; if (!d) return '';
    const who = str((arr(d.athletesInvolved)[0] || {}).displayName), T = str((d.team || {}).id) === home.id ? home : away;
    return `${str((d.clock || {}).displayValue)} ${str((d.type || {}).text)}${who ? ', ' + who : ''} (${T.abbr})`.trim();
  }

  // ---------- one game's full detail ----------
  const HOOPS = ['MIN', 'PTS', 'REB', 'AST', 'FG', '3PT', 'FT', 'STL', 'BLK', 'TO', 'PF', '+/-', 'OREB', 'DREB'];
  const FOOT = [['passing', 'Passing'], ['rushing', 'Rushing'], ['receiving', 'Receiving'], ['defensive', 'Defense'], ['interceptions', 'Interceptions'], ['kicking', 'Kicking'], ['punting', 'Punting'], ['kickReturns', 'Kick returns'], ['puntReturns', 'Punt returns'], ['fumbles', 'Fumbles']];
  const SKATE = [['goals', 'G'], ['assists', 'A'], ['points', 'PTS'], ['plusMinus', '+/-'], ['shotsTotal', 'SOG'], ['hits', 'HIT'], ['blockedShots', 'BLK'], ['timeOnIce', 'TOI'], ['powerPlayTimeOnIce', 'PP TOI'], ['shortHandedTimeOnIce', 'SH TOI'], ['shifts', 'SHFT'], ['takeaways', 'TK'], ['giveaways', 'GV'], ['faceoffsWon', 'FW'], ['faceoffsLost', 'FL'], ['shotsMissed', 'MISS'], ['penaltyMinutes', 'PIM']];
  const GOALIE = [['saves', 'SV'], ['shotsAgainst', 'SA'], ['goalsAgainst', 'GA'], ['savePct', 'SV%'], ['timeOnIce', 'TOI'], ['evenStrengthSaves', 'EV SV'], ['powerPlaySaves', 'PP SV'], ['shortHandedSaves', 'SH SV'], ['penaltyMinutes', 'PIM']];
  const SOCCER = [['totalGoals', 'G'], ['goalAssists', 'A'], ['totalShots', 'SH'], ['shotsOnTarget', 'SOT'], ['foulsCommitted', 'FC'], ['foulsSuffered', 'FS'], ['yellowCards', 'YC'], ['redCards', 'RC'], ['ownGoals', 'OG'], ['saves', 'SV'], ['goalsConceded', 'GA']];
  // What a pick or a leader board calls a number -> where it is: [table, column]
  const NUMBERS = {
    hoops: { pts: ['players', 'PTS'], reb: ['players', 'REB'], ast: ['players', 'AST'], threes: ['players', '3PT'], stl: ['players', 'STL'], blk: ['players', 'BLK'], tov: ['players', 'TO'] },
    football: { passYds: ['passing', 'passingYards'], passTD: ['passing', 'passingTouchdowns'], comp: ['passing', 'completions/passingAttempts'], rushYds: ['rushing', 'rushingYards'], rushTD: ['rushing', 'rushingTouchdowns'], carries: ['rushing', 'rushingAttempts'], recYds: ['receiving', 'receivingYards'], rec: ['receiving', 'receptions'], recTD: ['receiving', 'receivingTouchdowns'], tackles: ['defensive', 'totalTackles'], sacks: ['defensive', 'sacks'] },
    hockey: { goals: ['skaters', 'goals'], ast: ['skaters', 'assists'], pts: ['skaters', 'points'], sog: ['skaters', 'shotsTotal'], shots: ['skaters', 'shotsTotal'], hits: ['skaters', 'hits'], blk: ['skaters', 'blockedShots'], saves: ['goalies', 'saves'] },
    soccer: { goals: ['players', 'totalGoals'], ast: ['players', 'goalAssists'], shots: ['players', 'totalShots'], sog: ['players', 'shotsOnTarget'], saves: ['players', 'saves'] },
  };

  function parseSummary(j, l, all) {
    const h = j.header, g = game({ id: h.id, date: h.competitions[0].date, competitions: h.competitions }, l);
    if (!g) throw new Error('Not a game');
    const live = g.state === 'in', ice = new Set();
    if (live) for (const t of arr(j.onIce)) for (const x of arr(t.entries)) if (str((x.whereabouts || {}).name) === 'ROSTER_WHEREABOUTS_IN_PLAY') ice.add(str(x.athleteid));
    const person = (a, more) => {
      const P = a.athlete || {}, name = str(P.displayName) || 'Unknown player';
      return { id: idOf(P.id) || name, name, pos: str((P.position || a.position || {}).abbreviation), num: str(P.jersey || a.jersey), starter: false, on: false, dnp: '', v: {}, ...more };
    };
    const zip = (keys, stats) => Object.fromEntries(arr(keys).map((k, i) => [str(k), str(arr(stats)[i])]).filter(([, v]) => v !== ''));
    const groups = { home: [], away: [] };
    const sideOf = id => !str(id) ? '' : str(id) === g.home.id ? 'home' : str(id) === g.away.id ? 'away' : '';

    for (const t of arr((j.boxscore || {}).players)) {
      const side = sideOf((t.team || {}).id), S = arr(t.statistics); if (!side) continue;
      if (l.kind === 'hoops') {
        const s = S[0]; if (!s) continue;
        const names = (arr(s.names).length ? s.names : arr(s.labels)).map(str), cols = [...HOOPS.filter(k => names.includes(k)), ...names.filter(k => !HOOPS.includes(k))].map(k => [k, k]);
        const rows = arr(s.athletes).map(a => {
          const has = arr(a.stats).length > 0, why = str(a.reason);
          return person(a, { starter: a.starter === true, on: live && a.active === true && has, v: zip(names, a.stats), dnp: has ? '' : live ? 'Not in yet' : why ? 'DNP, ' + why.toLowerCase() : 'Did not play' });
        });
        if (rows.length) groups[side].push({ key: 'players', title: 'Players', cols, rows });
      } else if (l.kind === 'football') {
        for (const [key, title] of FOOT) {
          const s = S.find(x => x.name === key); if (!s || !arr(s.athletes).length) continue;
          groups[side].push({ key, title, cols: arr(s.labels).map((b, i) => [str(arr(s.keys)[i]) || str(b), str(b)]), rows: s.athletes.map(a => person(a, { v: zip(s.keys, a.stats) })) });
        }
      } else if (l.kind === 'hockey') {
        const from = ks => S.filter(s => ks.includes(s.name)).flatMap(s => arr(s.athletes).map(a => {
          const v = zip(s.keys, a.stats);
          if (v.goals !== undefined && s.name !== 'goalies') v.points = String(num(v.goals) + num(v.assists));
          return person(a, { v, on: ice.has(str((a.athlete || {}).id)), dnp: arr(a.stats).length ? '' : live ? 'Not in yet' : 'Did not play' });
        }));
        for (const [key, title, cols, ks] of [['skaters', 'Skaters', SKATE, ['forwards', 'defenses', 'skaters']], ['goalies', 'Goalies', GOALIE, ['goalies']]]) { const rows = from(ks); if (rows.length) groups[side].push({ key, title, cols, rows }); }
      }
    }
    if (l.kind === 'soccer') for (const t of arr(j.rosters)) {        // soccer keeps its players somewhere else
      const side = ['home', 'away'].find(s => s === t.homeAway), R = arr(t.roster); if (!side || !R.length) continue;
      groups[side].push({ key: 'players', title: 'Players', cols: SOCCER, rows: R.map(a => {
        const v = Object.fromEntries(arr(a.stats).map(s => [str(s.name), str(s.displayValue)])), came = g.state !== 'pre' && (a.starter === true || a.subbedIn === true);
        if (((a.position || {}).abbreviation) !== 'G') { delete v.saves; delete v.goalsConceded; }
        return person(a, { v: came ? v : {}, starter: a.starter === true, on: live && came && a.subbedOut !== true, dnp: came ? '' : g.state === 'post' ? 'Did not play' : a.starter ? 'Starting' : 'On the bench' });
      }) });
    }
    for (const s of ['home', 'away']) for (const x of groups[s])      // starters first, people who sat out last
      x.rows = x.rows.map((r, i) => [r, i]).sort((a, b) => !!a[0].dnp - !!b[0].dnp || b[0].starter - a[0].starter || a[1] - b[1]).map(r => r[0]);

    // team stats, side by side
    const T = side => { const t = arr((j.boxscore || {}).teams).find(x => sideOf((x.team || {}).id) === side) || {}; return arr(t.statistics).filter(s => s && str(s.name)); };
    const ta = new Map(T('away').map(s => [s.name, s])), had = new Set(), stats = [];
    for (const s of T('home')) {
      const k = s.name, o = ta.get(k); if (!o || had.has(k)) continue; had.add(k);
      if (l.kind === 'soccer' && /Pct$/.test(k) && k !== 'possessionPct') continue;       // ESPN rounds these to 0.9, which says nothing
      const pc = k === 'possessionPct' ? '%' : '', b = str(s.label) || k;
      stats.push({ k, label: /^[A-Z ]{5,}$/.test(b) ? b[0] + b.slice(1).toLowerCase() : b, home: str(s.displayValue) + pc, away: str(o.displayValue) + pc });
    }

    // plays, newest first
    const kindOf = c => str(((c.play || {}).type || {}).type), byName = new Map(['home', 'away'].flatMap(t => [g[t].full, g[t].name, g[t].short, g[t].loc].filter(Boolean).map(n => [plain(n), t]))), names = new Map();
    for (const t of ['home', 'away']) for (const x of groups[t]) for (const r of x.rows) names.set(r.id, r.name);
    const is = t => t ? sideOf(t.id) || (t.id ? '' : byName.get(plain(t.displayName)) || '') : '', per = p => l.kind === 'hockey' && (p.period || {}).number > 4 ? p.so ? 'SO' : 'OT' + (p.period.number - 3) : periodName(l, +(p.period || {}).number || 0);
    const who = p => arr(p.participants).map(x => str(((x || {}).athlete || {}).displayName) || names.get(str(((x || {}).athlete || {}).id)) || '').filter(Boolean).slice(0, 6);
    const drives = l.kind === 'football' ? [...arr((j.drives || {}).previous), (j.drives || {}).current].filter(d => d && typeof d === 'object') : [];
    const real = v => arr(v).filter(x => x && typeof x === 'object');
    // Hockey's plays count the clock up while the scoreboard counts it down, and in a shootout their score is the shootout's.
    const puck = p => {
      const n = +(p.period || {}).number || 0, so = n > 4 && /^(SO|shootout)$/i.test(str((p.period || {}).displayValue)), m = /^(\d+):(\d\d)$/.exec(str((p.clock || {}).displayValue));
      const len = n > 3 && (h.season || {}).type !== 3 ? 300 : 1200, left = m ? len - m[1] * 60 - m[2] : -1;
      return { ...p, so, clock: { displayValue: so ? '' : left < 0 ? str((p.clock || {}).displayValue) : `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}` }, ...(so ? { homeScore: undefined, awayScore: undefined, tally: typeof p.homeScore === 'number' && typeof p.awayScore === 'number' ? { home: p.homeScore, away: p.awayScore } : null } : {}) };
    };
    const raw = l.kind === 'football' ? drives.flatMap((d, i) => real(d.plays).map(p => ({ ...p, team: p.team || d.team, drive: str(d.id) || 'd' + i })))
      : l.kind === 'soccer' ? real(j.commentary).map(c => ({ id: 'c' + str(c.sequence), text: c.text, clock: c.time, period: (c.play || {}).period, team: (c.play || {}).team, participants: (c.play || {}).participants, scoringPlay: /^(goal|own-goal|penalty---scored)/.test(kindOf(c)) })) : l.kind === 'hockey' ? real(j.plays).map(puck) : real(j.plays);
    const heads = new Map(drives.map((d, i) => [str(d.id) || 'd' + i, { side: is(d.team), text: [str(d.description), str(d.displayResult)].filter(Boolean).join(', ') }]));
    const seen = new Map(), plays = [];
    for (const p of raw) {
      const id = str(p.id), text = str(p.text).replace(/\s+/g, ' ').slice(0, 600); if (!text) continue;
      const v = { id, text, clock: str((p.clock || {}).displayValue), per: per(p), grp: p.drive || (p.period || {}).number || '', side: is(p.team), who: who(p), scoring: p.scoringPlay === true, away: p.awayScore === undefined ? null : num(p.awayScore), home: p.homeScore === undefined ? null : num(p.homeScore), when: str((p.start || {}).downDistanceText), tally: p.tally || null };
      if (seen.has(id)) plays[seen.get(id)] = v; else { seen.set(id, plays.length); plays.push(v); }               // the same play twice: the later one is the fix
    }
    // "D.Swift" in a play -> "D'Andre Swift" in the box score, when only one player on that team fits
    const initial = n => { const w = bare(n).split(' '); return w.length > 1 ? w[0][0] + w.slice(1).join('') : w[0]; }, squad = { home: new Map(), away: new Map() };
    const fullName = (n, s) => {
      if (!squad.ready) { squad.ready = true; for (const t of ['home', 'away']) { const ids = new Set(); for (const x of groups[t]) for (const r of x.rows) if (!ids.has(r.id)) { ids.add(r.id); const k = initial(r.name); squad[t].set(k, squad[t].has(k) ? '' : r.name); } } }
      return (squad[s] && squad[s].get(bare(n).replace(/ /g, ''))) || '';
    };
    const from = n => ['home', 'away'].filter(t => groups[t].some(x => x.rows.some(r => r.name === n))).join('').replace('homeaway', '');
    // the live tracker, the shot chart, the win chance and the clips. A surprise in here never costs anyone the box score.
    const extra = (f, none) => { try { return f(); } catch { return none; } }, last = new Map();
    const once = l.kind === 'soccer' ? real(j.commentary) : raw.filter(p => str(p.id)).filter((p, i, A) => { if (!last.size) A.forEach((q, k) => last.set(str(q.id), k)); return last.get(str(p.id)) === i; });
    const cast = extra(() => C.read(j, { l, g, is, side: p => is(p.team), who, per, person: fullName, from, raw: once, all }), { steps: [], shots: [] });
    return { id: g.id, game: g, groups, stats, plays: plays.reverse(), heads, cast, chance: extra(() => C.chance(j), null), clips: extra(() => C.clips(j), []) };
  }
  function periodName(l, n) {
    if (!n) return '';
    if (l.kind === 'soccer') return n < 3 ? ['1st', '2nd'][n - 1] : 'ET';
    if (n > l.n) return l.id === 'nhl' && n === 5 ? 'SO' : 'OT' + (n > l.n + 1 ? n - l.n : '');
    return (l.n === 4 ? 'Q' : l.id === 'nhl' ? 'P' : 'H') + n;
  }

  // ---------- reading numbers back out ----------
  // Names without accents, dots or Jr., so "Nikola Jokic" finds "Nikola Jokić"
  const plain = s => str(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[øłđßæ]/g, c => ({ ø: 'o', ł: 'l', đ: 'd', ß: 'ss', æ: 'ae' }[c])).replace(/[.'\u2019`]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
  const bare = s => plain(s).replace(/ (jr|sr|ii|iii|iv|v)$/, '');
  // Everyone with that name in one game: [{side, name, dnp, on, rows: {table: row}}]
  function find(sum, name) {
    const out = new Map(), want = bare(name); if (!want) return [];
    for (const side of ['away', 'home']) for (const x of sum.groups[side]) for (const r of x.rows) if (bare(r.name) === want) {
      const k = side + r.id, p = out.get(k) || { side, name: r.name, dnp: r.dnp, on: r.on, rows: {} }; p.rows[x.key] = r; out.set(k, p);
    }
    const all = [...out.values()], exact = all.filter(p => plain(p.name) === plain(name));
    return exact.length === 1 ? exact : all;
  }
  // One number. null = we can't tell. Listed, but not in that table = 0.
  function value(sum, kind, person, stat) {
    const at = (NUMBERS[kind] || {})[stat]; if (!at) return null;
    const r = person.rows[at[0]]; if (!r) return kind === 'football' ? 0 : null;
    return stat === 'saves' && r.v.saves === undefined ? null : num(r.v[at[1]]);
  }
  return { LEAGUES, NUMBERS, league, board, summary, game, parseSummary, image, etDay, today, toDate, addDays, plain, bare, find, value, num, periodName };
})(typeof CAST !== 'undefined' ? CAST : require('./cast.js'));
if (typeof module !== 'undefined') module.exports = ESPN;
