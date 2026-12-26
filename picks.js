'use strict';
// Reads a pick's label and grades it from live numbers. No page code here.
// The rule everywhere: say nothing rather than guess.
const PICKS = (E => {
  const SPORT = { nba: 'nba', nfl: 'nfl', nhl: 'nhl', cfb: 'cfb', 'college football': 'cfb', ncaaf: 'cfb', cbb: 'cbb', 'college hoops': 'cbb', 'college basketball': 'cbb', ncaab: 'cbb', epl: 'epl', 'premier league': 'epl', soccer: 'epl' };
  const lgOf = s => SPORT[String(s || '').trim().toLowerCase()] || '';
  // [what people write, the number it means]
  const STATS = [
    [/^(points?|pts)$/, 'pts'], [/^(rebounds?|rebs?)$/, 'reb'], [/^(assists?|ast)$/, 'ast'], [/^(threes?|three pointers?|3 pointers?|3s)( made)?$/, 'threes'],
    [/^steals?$/, 'stl'], [/^(blocks?|blocked shots?)$/, 'blk'], [/^turnovers?$/, 'tov'],
    [/^(passing|pass) (yards?|yds)$/, 'passYds'], [/^(passing|pass) (touchdowns?|tds?)$/, 'passTD'], [/^completions?$/, 'comp'],
    [/^(rushing|rush) (yards?|yds)$/, 'rushYds'], [/^(rushing|rush) (touchdowns?|tds?)$/, 'rushTD'], [/^(rushing attempts?|carries|carry)$/, 'carries'],
    [/^(receiving|rec) (yards?|yds)$/, 'recYds'], [/^(receptions?|catches|catch)$/, 'rec'], [/^(receiving|rec) (touchdowns?|tds?)$/, 'recTD'], [/^tackles?$/, 'tackles'], [/^sacks?$/, 'sacks'],
    [/^goals?$/, 'goals'], [/^shots? on (goal|target)$/, 'sog'], [/^shots?$/, 'shots'], [/^saves?$/, 'saves'], [/^hits?$/, 'hits'],
  ];
  function stats(text) {
    const t = text.toLowerCase().trim().replace(/-/g, ' ');
    if (/^(rushing|rush) (\+|and|&) (receiving|rec) (yards?|yds)$/.test(t)) return ['rushYds', 'recYds'];
    const out = t.split(/\s*(?:\+|&|\band\b)\s*/).map(p => (STATS.find(([re]) => re.test(p)) || [])[1]);
    return out.every(Boolean) && new Set(out).size === out.length ? out : null;
  }
  // label -> what it needs, or null when we can't be sure
  function parse(label) {
    const L = String(label || '').trim().replace(/\s+/g, ' '); let m;
    if ((m = /^(.+?) vs\.? (.+?) (under|over) (\d+(?:\.\d+)?)$/i.exec(L))) return { type: 'total', teams: [m[1], m[2]], under: /under/i.test(m[3]), n: +m[4] };
    if ((m = /^(.+?) (?:(under|over) (\d+(?:\.\d+)?)|(\d+)\+) (.+)$/i.exec(L))) {
      const s = stats(m[5]); if (!s) return null;
      const under = /under/i.test(m[2] || ''), n = m[4] ? +m[4] : under ? +m[3] : Math.floor(+m[3]) + 1;   // "over 24.5" needs 25
      return n > 0 ? { type: 'player', name: m[1], under, n, stats: s, what: m[5] } : null;
    }
    if ((m = /^(.+?) ([+-]\d+(?:\.\d+)?)$/.exec(L))) return { type: 'spread', team: m[1], n: +m[2] };
    if ((m = /^(.+?) not to win$/i.exec(L))) return { type: 'win', team: m[1], not: true };
    if ((m = /^(.+?) to win(?: by (\d+)\+)?$/i.exec(L))) return { type: 'win', team: m[1], by: +m[2] || 0 };
    return null;
  }

  // ---------- which game ----------
  const NICK = { cavs: 'cavaliers', mavs: 'mavericks', wolves: 'timberwolves', sixers: '76ers', blazers: 'trail blazers', bucs: 'buccaneers', pats: 'patriots', niners: '49ers', caps: 'capitals' };
  const isTeam = (t, name) => { const p = E.plain(name); return !!p && [t.abbr, t.name, t.short, t.loc, t.full].some(x => x && (E.plain(x) === p || E.plain(x) === NICK[p])); };
  const sides = (g, name) => ['home', 'away'].filter(s => isTeam(g[s], name));
  const versus = (g, a, b) => isTeam(g.home, a) && isTeam(g.away, b) || isTeam(g.home, b) && isTeam(g.away, a);
  const pair = s => { const m = /^\s*(.+?) (?:vs\.?|at|@) (.+?)\s*$/i.exec(String(s || '')); return m && [m[1], m[2]]; };
  // The one game this pick is about, or null. Two that fit = null.
  function match(pick, games) {
    const lg = lgOf(pick.s), p = parse(pick.l), v = pair(pick.g); let G = games.filter(g => !lg || g.lg === lg);
    if (v) G = G.filter(g => versus(g, v[0], v[1]));
    else if (p && p.type === 'total') G = G.filter(g => versus(g, p.teams[0], p.teams[1]));
    else if (p && p.team) G = G.filter(g => sides(g, p.team).length === 1);
    else return null;                                        // a player with no game: the page looks him up in the box scores
    if (G.length > 1) { const on = G.filter(g => g.state !== 'off'); if (on.length) G = on; }
    return G.length === 1 ? G[0] : null;
  }

  // ---------- grading ----------
  const END = g => g.state === 'post';
  const TAG = { hit: 'Hit', missed: 'Missed', pace: 'On pace', behind: 'Behind', live: 'Live', wait: 'Not started', void: 'Didn\u2019t play', push: 'Push', off: 'Off', none: '' };
  const EARLY = .2;                                            // before this much of the game is gone it's too soon to say
  const pace = (v, n, g, under) => {
    const gap = v - n * g.done, far = Math.abs(gap) >= 1;      // ahead of or behind an even pace, by at least one whole point, yard or steal
    if (g.done < EARLY) return 'live';
    if (under) return far && gap < -.1 * n * g.done ? 'pace' : far && gap > .1 * n * g.done ? 'behind' : 'live';
    return gap >= 0 ? 'pace' : far && gap < -.2 * n * g.done ? 'behind' : 'live';
  };
  const count = (v, n, g, under) => v >= n ? (under ? 'missed' : 'hit') : END(g) ? (under ? 'hit' : 'missed') : pace(v, n, g, under);
  const amount = x => x.toFixed(1).replace(/\.0$/, '');
  const plural = (v, what) => v === 1 && /^[a-z]+s$/.test(what) ? what.slice(0, -1) : v !== 1 && /^(points?|rebounds?|assists?|threes?|steals?|blocks?|receptions?|goals?|saves?)$/.test(what) ? what.replace(/s?$/, 's') : what;
  // -> {tag, now, pct}: pct is null when a bar would mean nothing. sum may be missing while it loads.
  function grade(label, g, sum) {
    const p = parse(label), out = (tag, now = '', pct = null) => ({ tag, now, pct });
    if (!g) return out('none');
    if (g.state === 'off') return out('off', g.clock || 'Postponed');
    if (!p) return out('none');
    const kind = E.league(g.lg).kind;
    if (p.type === 'player') {
      if (g.state === 'pre') return out('wait');
      if (!sum) return out('none', 'Loading the numbers');
      const box = sum.game, who = E.find(sum, p.name);        // the box score's own clock: it can be a few seconds behind the scoreboard
      if (who.length > 1) return out('none', 'Two players here have that name');
      if (p.stats.some(s => !E.NUMBERS[kind][s])) return out('none', 'ESPN doesn\u2019t list that number');
      if (!who.length) {
        if (!sum.groups.home.length && !sum.groups.away.length) return out('none', 'No player stats yet');
        return END(box) ? out('none', 'No stats listed for this player') : out('live', 'No stats yet');
      }
      if (who[0].dnp) return END(box) ? out('void') : out('live', 'Hasn\u2019t played yet');
      const vs = p.stats.map(s => E.value(sum, kind, who[0], s)); if (vs.includes(null)) return out('none', 'ESPN doesn\u2019t list that number');
      const v = vs.reduce((a, b) => a + b, 0), what = p.what.toLowerCase();
      return out(count(v, p.n, box, p.under), p.under ? `${v} ${plural(v, what)}, needs fewer than ${amount(p.n)}` : `${v} of ${p.n} ${plural(p.n, what)}`, Math.max(0, Math.min(1, v / p.n)));
    }
    const h = g.home.score, a = g.away.score;
    if (p.type === 'total' ? !versus(g, p.teams[0], p.teams[1]) : sides(g, p.team).length !== 1) return out('none');
    if (g.state === 'pre' || h === null || a === null) return out('wait');
    if (p.type === 'total') {
      const v = h + a, need = p.under ? p.n : Math.floor(p.n) + 1;
      return out(count(v, need, g, p.under), `${v} total ${kind === 'hockey' || kind === 'soccer' ? 'goals' : 'points'}, ${p.under ? 'needs fewer than ' + amount(p.n) : 'needs ' + need}`, Math.min(1, v / need));
    }
    const d = sides(g, p.team)[0] === 'home' ? h - a : a - h, by = p.by || 0;
    const room = p.type === 'spread' ? d + p.n : p.not ? .5 - d : by ? d - by + .5 : d;      // above 0 = it would hit right now
    const now = END(g) ? (d > 0 ? `Won by ${d}` : d < 0 ? `Lost by ${-d}` : 'Tied') : d > 0 ? `Up ${d}` : d < 0 ? `Down ${-d}` : 'Tied';
    const tied = d === 0 && p.type === 'win' && !p.not && !by && kind !== 'soccer';
    if (END(g)) return out(room > 0 ? 'hit' : room === 0 && (p.type === 'spread' || tied) ? 'push' : 'missed', now);
    const size = room * (kind === 'hockey' || kind === 'soccer' ? 3 : 1);                      // a goal is worth about a field goal
    const more = p.type === 'spread' ? room > 0 ? `, ${amount(room)} to spare` : room < 0 ? `, ${amount(-room)} short` : ', right on the line' : '';
    return out(g.done < EARLY ? 'live' : size >= 3 ? 'pace' : size <= -5 ? 'behind' : 'live', now + more);
  }

  // ---------- links: #w=<base64url of a UTF-8 JSON list of {l, g, s, t}> ----------
  const clean = (v, n) => typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n) : '';
  // what kind of pick it is, best first
  const KIND = ['Bet', 'Main', 'Parlay'], rank = t => (KIND.indexOf(t) + 4) % 4;
  const tidy = x => x && typeof x === 'object' && clean(x.l, 140) ? { l: clean(x.l, 140), g: clean(x.g, 80), s: clean(x.s, 40), ...(KIND.includes(x.t) ? { t: x.t } : {}) } : null;
  // Some links also open one game: #w=...&g=nba/401910187
  // The two parts are read on their own, so a mistake in the game never costs anyone their picks.
  const LINK = /#w=([\w-]+)(?:=|%3D)*(?=&|\s*$)/i;
  function gameIn(text) {
    const t = String(text || ''); if (!LINK.test(t)) return null;
    let g = (/&g=([^&\s]*)/.exec(t) || [])[1] || ''; try { g = decodeURIComponent(g); } catch { return null; }
    const m = /^([a-z]{2,5})\/(\d{1,20})\/?$/.exec(g.toLowerCase()); return m && E.league(m[1]) ? { lg: m[1], id: m[2] } : null;
  }
  // -> list of picks, or null when it isn't one of these links
  function decode(text) {
    const m = LINK.exec(String(text || '')); if (!m || m[1].length > 60000) return null;
    try {
      const b = atob(m[1].replace(/-/g, '+').replace(/_/g, '/')), j = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(b, c => c.charCodeAt(0))));
      return Array.isArray(j) ? j.slice(0, 200).map(tidy).filter(Boolean) : null;
    } catch { return null; }
  }
  return { parse, match, grade, decode, gameIn, rank, tidy, lgOf, TAG, sides };
})(typeof ESPN !== 'undefined' ? ESPN : require('./espn.js'));
if (typeof module !== 'undefined') module.exports = PICKS;
