'use strict';
// Turns ESPN's plays into steps the live tracker can show: who has the ball, where it is, what happened.
// No page code here. Every spot comes from the feed. When the feed has none, the step has none either.
const CAST = (() => {
  const arr = v => Array.isArray(v) ? v : [];
  const str = v => typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '';
  const fin = v => typeof v === 'number' && Number.isFinite(v);
  const other = s => s === 'home' ? 'away' : s === 'away' ? 'home' : '';
  // Each surface in its own units: feet, yards, feet, metres
  const SIZE = { hoops: [94, 50], football: [120, 53.3], hockey: [200, 85], soccer: [105, 68] };
  const PTS = { 1: '+1', 2: '+2', 3: '+3' };

  // ---------- words ----------
  // {home} and {away} in a step's words stand for the team's name. The page fills them in.
  // "Victor Wembanyama" -> "Wembanyama", "A.St. Brown" -> "St. Brown", "Rodri" -> "Rodri"
  const last = n => { const m = /^[A-Za-z'\u2019]{1,4}\.(?=[A-Z][a-z'\u2019])/.exec(n); return m ? n.slice(m[0].length) : n.replace(/^\S+ (?=\S)/, ''); };
  const tag = (word, n, else_ = word) => n ? `${word}${last(n)}` : else_;

  // ---------- basketball ----------
  // A shot is (x: 0 to 50 across, y: feet out from the rim), seen from the shooting team's own basket.
  // The away team shoots at the left rim and the home team at the right one, all game.
  const RIM = 5.25;
  const rim = s => [s === 'away' ? RIM : 94 - RIM, 25];
  const DID = { Three: 'made a three', Dunk: 'dunked it', 'Two points': 'made a two', 'Missed three': 'missed a three', 'Missed shot': 'missed a shot', Rebound: 'got the rebound', Steal: 'got the steal' };
  const court = (s, c) => !s || !c || !fin(c.x) || !fin(c.y) || c.x < -1 || c.x > 51 || c.y < -RIM || c.y > 94 - RIM ? null : s === 'away' ? [RIM + c.y, 50 - c.x] : [94 - RIM - c.y, c.x];
  function hoops(P, x) {
    const out = [], nba = x.l.id === 'nba'; let poss = '', keep = false, end = '';
    for (const p of P) {
      const type = str((p.type || {}).text).replace(/\s+/g, ' '), text = str(p.text).replace(/\s+/g, ' '); if (/^substitution$/i.test(type)) continue;
      const s = x.side(p), o = other(s), c = p.coordinate, who = x.who(p), a = who[0] || '', was = poss, st = { k: 'note', side: s, own: '', at: null, who: a, say: '', was };
      const free = /free ?throw/i.test(type) || p.pointsAttempted === 1 && p.shootingPlay === true, foul = /foul|technical/i.test(type) && !/turnover/i.test(type);
      if (!free && !foul && !/time ?out|challenge|review|ejection/i.test(type)) keep = false;
      if (/jump ?ball/i.test(type)) { poss = /\blost by\b/i.test(text) ? o : /gains possession|\bwon by\b/i.test(text) ? s : ''; Object.assign(st, { k: 'tip', own: poss, say: 'Jump ball', who: '' }); }
      else if (free) {
        const m = /(\d) of (\d)/.exec(type) || /(\d) of (\d)/.exec(text), made = p.scoringPlay === true || /\bmakes\b/i.test(text), last = !m || m[1] === m[2], tech = /technical/i.test(type + text);
        Object.assign(st, { k: 'free', own: s, made, pts: 1, say: `Free throw${m ? ` ${m[1]} of ${m[2]}` : ''}${made ? '' : ', missed'}`, start: s ? `Free throw${m ? ` ${m[1]} of ${m[2]}` : ''}` : '', done: made ? 'Free throw is good' : 'Free throw missed', did: made ? 'made a free throw' : 'missed a free throw', claim: !tech });
        if (!tech) poss = !last || keep || /flagrant|clear path/i.test(type) ? s : made ? o : '';
      } else if (p.shootingPlay === true) {
        const made = p.scoringPlay === true, pts = p.pointsAttempted === 3 || /three point/i.test(text) ? 3 : 2, block = /(^|\s)blocks\s/i.test(text);
        Object.assign(st, { k: 'shot', own: s, made, pts, block, at: court(s, c), heave: /heave/i.test(type), say: made ? (pts === 3 ? 'Three' : /dunk/i.test(type + text) ? 'Dunk' : 'Two points') : block ? 'Blocked' : pts === 3 ? 'Missed three' : 'Missed shot', claim: true });
        if (block) { st.by = who[1] || ''; st.done = tag('Blocked by ', st.by, 'Blocked'); }
        st.start = `${a ? last(a) : `{${s}}`} ${pts === 3 ? 'shoots a three' : 'shoots'}`; if (!s) st.start = ''; poss = made ? o : ''; end = s;
      } else if (/rebound/i.test(type)) { poss = s; Object.assign(st, { k: 'reb', own: s, off: /offensive|dead/i.test(type), rim: end || s, say: a ? 'Rebound' : 'Team rebound' }); }   // its spot is only a copy of the shot's, so it isn't used
      else if (/block/i.test(type)) Object.assign(st, { k: 'block', own: o, say: 'Block' });
      else if (/^steal/i.test(type)) { poss = s; Object.assign(st, { k: 'steal', own: s, say: 'Steal' }); }
      else if (/turnover|traveling|dribble/i.test(type)) {
        const steal = / steals\)?/i.test(text) && who[1]; poss = o; end = '';
        Object.assign(st, { k: 'turn', own: s, of: steal ? o : '', claim: true, at: /back ?court|8-second|5-second/i.test(type) ? null : spot(s, c), say: steal ? 'Steal' : /offensive foul/i.test(type) ? 'Offensive foul' : 'Turnover', who: steal ? who[1] : a });
      } else if (foul) {
        const tech = /technical/i.test(type), off = /offensive|charge/i.test(type), at = off ? s : o; Object.assign(st, { k: 'foul', own: tech ? poss : at, say: tech ? 'Technical foul' : off ? 'Offensive foul' : 'Foul' });
        // the NBA's own spots are folded into half a court, so only fouls that can't be at the far end keep theirs. College measures from the fouler's basket.
        if (!tech) { st.at = nba ? (/shooting|offensive|charge|loose/i.test(type) ? court(at, c) : null) : spot(s, c); poss = o; if (/flagrant|take|clear path|away from/i.test(type)) keep = true; if (off) st.claim = true; }
      } else if (/^end|end (game|period)/i.test(type)) { poss = ''; keep = false; end = ''; Object.assign(st, { k: 'end', big: true, say: /game/i.test(type) ? 'Final' : `End of ${x.per(p)}` }); }
      else if (/time ?out/i.test(type)) Object.assign(st, { k: 'time', own: poss, big: true, who: '', say: s ? `{${s}} timeout` : 'Timeout' });
      else if (/challenge|review/i.test(type)) { if (/overturned/i.test(type)) poss = ''; Object.assign(st, { k: 'time', own: poss, big: true, say: 'Under review' }); }
      else Object.assign(st, { own: poss, say: /goaltending/i.test(type) ? 'Goaltending' : /kicked/i.test(type) ? 'Kicked ball' : /delay/i.test(type) ? 'Delay of game' : '' });
      // an offensive foul is written up twice, as a foul and then as a turnover: the second row says nothing new about who had it
      const b = out[out.length - 1]; if (st.k === 'turn' && b && b.k === 'foul' && b.side === s && b.clock === str((p.clock || {}).displayValue)) { st.claim = false; st.twin = true; }
      if (st.who && DID[st.say]) st.did = DID[st.say];
      out.push(step(p, x, st, poss));
    }
    return out;
    function spot(s, c) { return !nba && c && c.x === 25 && c.y === 0 ? null : court(s, c); }                  // college writes 25, 0 for "no spot"
  }

  // ---------- football ----------
  // yardLine counts from the home team's goal line. The home end zone is on the right.
  const yard = e => e && fin(e.yardLine) && e.yardLine >= 0 && e.yardLine <= 100 ? 110 - e.yardLine : null;
  const MID = 53.3 / 2, goal = s => s === 'home' ? 4 : 116;                                                       // the end zone this team scores in
  // ESPN lists nobody on a football play, so the names come from its own words: "D.Swift right tackle", "#17 B.Brown pass complete to #9 D.Spencer"
  const NAME = "(?:#\\d+ )?(\\p{Lu}[\\p{L}'\u2019]{0,4}\\.(?:(?:St\\.|Van|Von|De|La|Le|Del) ?)?\\p{Lu}[\\p{L}'\u2019-]+(?: (?:Jr|Sr)\\.| (?:II|III|IV)\\b)?)", FULL = "(\\p{Lu}[\\p{L}.'\u2019-]+(?: \\p{Lu}[\\p{L}.'\u2019-]+){1,3})", re = (s, f = 'u') => new RegExp(s, f);
  const RUN = re(NAME + ' (?:rush|left |right |up the|scrambles|kneels|to |middle|for |ran |pushed|FUMBLES)'), PASS = re(NAME + ' (?:pass|sacked|spiked)'), TO = re('pass [^.#(]*?(?:to|intended for) ' + NAME), INT = re('intercepted by ' + NAME, 'iu'), DOWN = re('^[^#]*kneel down by ' + NAME, 'iu'), REC = re('RECOVERED by [A-Z]+-' + NAME), KICK = re(NAME + ' (?:punt|kicks|kickoff|onside|\\d+ yard field goal|field goal)');
  const SHORT = re('^' + FULL + ' (-?\\d+) Yds? (pass from|Run|Rush|Field Goal|[\\p{L} ]*Return)(?: ' + FULL + ')?', 'iu'), BACK = re(NAME + ' (?:return|for) -?\\d+ yard', 'gu');
  function people(type, text) {
    const t = text.replace(/direct snap to [^.]+\.[^.]+\.\s+/i, '').replace(/\bPENALTY\b[^]*$/, ''), get = r => (r.exec(t) || [])[1] || '', s = SHORT.exec(t.trim());
    if (s) return /pass/i.test(s[3]) ? { by: s[4] || '', to: s[1], score: s[1] } : /return/i.test(s[3]) ? { by: '', to: '', score: s[1] } : { by: s[1], to: '', score: s[1] };
    const pass = get(PASS), by = pass || (/punt|kick|field goal/i.test(type) ? '' : get(DOWN) || get(RUN)) || get(KICK), to = pass ? get(TO) : '', until = t.search(/TOUCHDOWN/), back = until > 0 ? [...t.slice(0, until).matchAll(BACK)].pop() : null;
    return { by, to, int: get(INT), pass: !!pass, score: /passing/i.test(type) ? to : /rushing/i.test(type) ? by : back ? back[1] : to && !get(INT) ? to : get(REC) };
  }
  const ODD = { BLT: 'BAL', HST: 'HOU', CLV: 'CLE', ARZ: 'ARI', LA: 'LAR' };                                      // the league's own short names, where ESPN's differ
  const called = (x, t) => { t = str(t).trim(); return !t ? '' : ['home', 'away'].find(s => x.g && [t, ODD[t]].includes(x.g[s].abbr)) || x.is({ displayName: t }); };
  function football(P, x) {
    const out = []; let h = 0, a = 0;
    for (let p of P) {
      const type = str((p.type || {}).text), text = str(p.text), S = p.start || {}, N = p.end || {}, s = x.is(S.team) || x.is(p.team), e = x.is(N.team);
      const dip = /penalty|time ?out/i.test(type) && (p.homeScore < h || p.awayScore < a); if (dip) p = { ...p, homeScore: h, awayScore: a };        // a flag after a touchdown is listed without the extra point
      const hs = fin(p.homeScore) ? p.homeScore : h, as = fin(p.awayScore) ? p.awayScore : a, up = [hs - h, as - a], got = up[0] > 0 && up[0] === up[1] ? s : up[0] > Math.max(0, up[1]) ? 'home' : up[1] > 0 ? 'away' : '', n = got === 'home' ? hs - h : as - a; h = hs; a = as;               // a blocked extra point run back scores for both on one row
      if (/^official timeout$/i.test(type)) continue;
      const from = yard(S), flag = /penalty/i.test(text), to = e ? yard(N) : null, td = /touchdown/i.test(type) || p.scoringPlay === true && n >= 6, st = { side: s, own: s, who: x.who(p)[0] || '', at: from === null ? null : [from, MID], to: to === null ? null : [to, MID] };
      const yds = !flag && from !== null && to !== null && e === s ? Math.round((from - to) * (s === 'home' ? 1 : -1)) : null, far = yds === null ? '' : yds === 0 ? ', no gain' : `, ${yds} yard${Math.abs(yds) === 1 ? '' : 's'}`;
      const who = people(type, text), full = (n, t) => n && x.person ? x.person(n, t) || n : n, by = who.by, them = other(s); st.who = full(by, s) || st.who; st.mate = who.to ? full(who.to, s) : '';
      let poss = e, k = 'note', say = '', big = false, start = '', done = '';
      if (/kickoff/i.test(type)) { k = 'kick'; say = 'Kickoff'; if (by) done = tag('Kickoff by ', by); }
      else if (/field goal/i.test(type)) { const good = /good/i.test(type); k = 'fg'; say = good ? 'Field goal is good' : /block/i.test(type) ? 'Field goal blocked' : 'Field goal missed'; big = true; st.made = good; start = by ? `${last(by)} tries a field goal` : 'Field goal try'; if (good) { st.to = [goal(s), MID]; poss = ''; } }
      else if (/punt/i.test(type)) { k = 'kick'; say = /block/i.test(type) ? 'Punt blocked' : 'Punt'; start = by ? `${last(by)} punts` : 'Punt'; done = say === 'Punt' ? tag('Punt by ', by, 'Punt') : say; }
      else if (/intercept/i.test(type)) { k = 'flip'; st.mate = ''; say = 'Intercepted'; done = tag('Intercepted by ', who.int, say); big = true; }
      else if (/fumble|muffed/i.test(type)) { k = e && e !== s ? 'flip' : 'run'; say = !e ? 'Fumble' : e !== s ? `Fumble, {${e}} ball` : `Fumble, still {${e}} ball`; big = k === 'flip'; }
      else if (/sack/i.test(type)) { k = 'sack'; say = 'Sack' + far.replace('-', 'minus '); start = by ? `${last(by)} drops back` : 'Pass play'; done = by ? `${last(by)} sacked${far.replace('-', 'minus ')}` : say; }
      else if (/incomplet/i.test(type)) { k = 'inc'; say = 'Incomplete pass'; done = tag('Incomplete to ', who.to, say); }
      else if (/pass|reception/i.test(type)) { k = 'pass'; say = 'Pass' + far.replace('-', 'minus '); done = who.to ? `Pass to ${last(who.to)}${far.replace('-', 'minus ')}` : say; }
      else if (/rush/i.test(type)) { k = 'run'; say = 'Run' + far.replace('-', 'minus '); start = by ? `${last(by)} runs` : '{' + s + '} run'; done = by ? `${last(by)} run${far.replace('-', 'minus ')}` : say; }
      else if (/penalty/i.test(type)) { k = 'run'; const on = called(x, (/PENALTY on ([A-Z]{2,3})\b/.exec(text) || /PENALTY ([A-Z]{2,5}) /.exec(text) || [])[1]); say = 'Penalty'; done = on ? `Penalty on {${on}}` : say; st.who = st.mate = ''; st.about = ((/PENALTY on [^,]+, ([\p{L} -]+),/u.exec(text) || /PENALTY [A-Z]{2,5} +(\p{L}[\p{L} -]+?)(?= \(| \d|\.|$)/u.exec(text) || [])[1] || ' ').slice(0, 40); }
      else if (/safety/i.test(type)) { say = 'Safety'; big = true; }
      else if (/^end|two-minute/i.test(type)) { k = 'end'; big = true; say = /game/i.test(type) ? 'Final' : /half/i.test(type) ? 'Halftime' : /two-minute/i.test(type) ? 'Two-minute warning' : `End of ${x.per(p)}`; if (/half|game|regulation/i.test(type) || (p.period || {}).number > 4) poss = ''; st.at = st.to = null; }
      else if (/time ?out/i.test(type)) { const on = called(x, (/^Timeout (?:#\d+ by )?(.+?)(?:,? clock| at \d|[.,]|$)/i.exec(text) || [])[1]); k = 'time'; big = true; say = on ? `{${on}} timeout` : 'Timeout'; st.at = null; st.who = st.mate = ''; }
      else if (type) say = type;
      if (!start && (who.pass || /pass|intercept|incomplet/i.test(type))) start = by ? `${last(by)} throws` : 'Pass play';
      if (!start && by && k !== 'kick' && /fumble/i.test(type)) start = /punt/i.test(text) ? `${last(by)} punts` : `${last(by)} runs`;
      if (td) { const w = got || s; if (!start) start = /rush/i.test(type) && by ? `${last(by)} runs` : /kick/i.test(type) ? 'Kickoff' : /punt/i.test(type) ? 'Punt' : 'Big play'; big = true; say = 'Touchdown'; done = tag('Touchdown, ', who.score, say); if (w !== s) { st.who = full(who.score, w); st.mate = ''; } else if (!st.who) st.who = full(who.score, w); st.td = w; st.to = w ? [goal(w), MID] : null; poss = ''; }
      Object.assign(st, { k, say, big, start: k === 'note' ? '' : start, done, pts: got ? n : 0, claim: !/kickoff|time ?out|^end|warning/i.test(type) && !!x.is(S.team), was: out.length ? out[out.length - 1].poss : '' });
      const y = to, d = N.distance, line = poss && y !== null && fin(d) && d > 0 && str(N.downDistanceText) ? Math.max(10, Math.min(110, y + (poss === 'home' ? -d : d))) : null;
      const r = { ...step(p, x, st, poss), drive: str(p.drive), line, down: poss ? str(N.shortDownDistanceText) || str(N.downDistanceText).replace(/ at .*/, '') : '', spot: poss ? str(N.possessionText) : '', red: poss && y !== null ? (poss === 'home' ? y < 30 : y > 90) : false };
      // Nothing moves in a timeout or a break. College rows for those often carry an old spot, so they keep the one from the play before.
      const b = out[out.length - 1]; if (b && (k === 'time' || k === 'end' && poss)) Object.assign(r, { poss: b.poss, to: b.to, line: b.line, down: b.down, spot: b.spot, red: b.red, still: true });
      out.push(r);
    }
    return out;
  }

  // ---------- hockey ----------
  // Teams swap ends every period in the feed. Here the away net stays on the left and the home net on the right.
  function hockey(P, x) {
    let vote = 0; const per = p => +(p.period || {}).number || 0, so = p => per(p) > 4 && /^(SO|shootout)$/i.test(str((p.period || {}).displayValue));
    for (const p of P) { const s = x.side(p), c = p.coordinate; if (/^(shot|goal|missed)$/i.test(str((p.type || {}).text)) && s && c && fin(c.x) && c.x && !so(p)) vote += Math.sign(c.x) * (s === 'home' ? 1 : -1) * (per(p) % 2 ? 1 : -1); }
    const place = (p, s) => { const c = p.coordinate; if (!c || !fin(c.x) || !fin(c.y) || Math.abs(c.x) > 100 || Math.abs(c.y) > 43) return null; if (so(p)) return s ? [100 + Math.abs(c.x) * (s === 'home' ? -1 : 1), 42.5 + c.y] : null; if (Math.abs(vote) < 3) return null; const f = (vote > 0 ? -1 : 1) * (per(p) % 2 ? 1 : -1); return [100 + c.x * f, 42.5 + c.y * f]; };
    return P.map(p => {
      const type = str((p.type || {}).text), s = x.side(p), o = other(s), a = x.who(p)[0] || '', st = { k: 'note', side: s, own: s, who: a, at: place(p, s), say: '' }; if (/^(goal|shot|missed)$/i.test(type) && st.at) st.start = a ? `${last(a)} shoots` : `{${s}} shot`;
      const from = /^blocked$/i.test(type) && x.from ? x.from(a) : '';                                                                 // the shooter, who can be blocked by his own teammate too
      if (/^goal$/i.test(type)) Object.assign(st, { k: 'goal', made: true, big: true, pts: 1, say: 'Goal', done: tag('Goal, ', a, 'Goal') });
      else if (/^shot$/i.test(type)) Object.assign(st, { k: 'shot', say: 'Shot, saved' });
      else if (/^missed$/i.test(type)) Object.assign(st, { k: 'wide', say: 'Shot misses' });
      else if (/^blocked$/i.test(type)) Object.assign(st, { k: 'move', of: from || o, own: from || o, say: 'Shot blocked', done: tag('Blocked by ', x.who(p)[1], 'Shot blocked') });                                   
      else if (/face ?off/i.test(type)) Object.assign(st, { k: 'drop', say: 'Won the faceoff' });
      else if (/^hit$/i.test(type)) Object.assign(st, { k: 'move', own: '', say: 'Hit' });
      else if (/^takeaway$/i.test(type)) Object.assign(st, { k: 'move', say: 'Takeaway' });
      else if (/^giveaway$/i.test(type)) Object.assign(st, { k: 'move', own: '', say: 'Giveaway' });
      else if ((p.type || {}).penaltyMinutes !== undefined || (p.type || {}).penaltyType !== undefined) Object.assign(st, { k: 'pen', own: '', big: true, say: `Penalty, ${type.toLowerCase()}` });
      else if (/^period start/i.test(type)) Object.assign(st, { k: 'end', big: true, own: '', say: x.per(p) === 'SO' ? 'Shootout starts' : `${x.per(p)} starts`, at: SIZE.hockey.map(v => v / 2), open: true });
      else if (/end/i.test(type)) Object.assign(st, { k: 'end', big: true, own: '', at: null, say: /game/i.test(type) ? 'Final' : /shootout/i.test(type) || x.per(p) === 'SO' ? 'Shootout over' : `End of ${x.per(p)}` });
      else if (/stoppage/i.test(type)) Object.assign(st, { k: 'note', own: '', say: 'Whistle', at: null });
      const r = step(p, x, st, ''); r.tally = p.tally || null; return r;
    });
  }

  // ---------- soccer ----------
  // Spots are 0 to 100 toward the goal this team is attacking. Home attacks right.
  const pitch = (s, u, v) => !s || !fin(u) || !fin(v) || u < 0 || u > 100 || v < 0 || v > 100 ? null : s === 'home' ? [u * 1.05, (100 - v) * .68] : [(100 - u) * 1.05, v * .68];
  const SOC = { 'corner-awarded': ['spot', 'Corner'], offside: ['spot', 'Offside'], 'yellow-card': ['card', 'Yellow card', 1], 'red-card': ['card', 'Red card', 1], substitution: ['note', 'Substitution'], 'start-delay': ['note', 'Play stopped'], 'end-delay': ['note', 'Play is back on'], kickoff: ['end', 'Kickoff', 1], halftime: ['end', 'Halftime', 1], 'start-2nd-half': ['end', 'Second half', 1], 'end-regular-time': ['end', 'Full time', 1], foul: ['spot', 'Foul'], handball: ['spot', 'Handball'], retired: ['note', 'Off injured'], 'deleted-after-review': ['card', 'No goal after review', 1], 'x-free': ['note', 'Free kick'], 'x-added': ['note', 'Added time'], 'x-pen': ['card', 'Penalty', 1], 'x-lineups': ['note', 'Lineups are in'], 'penalty---missed': ['wide', 'Penalty missed', 1], 'penalty---saved': ['shot', 'Penalty saved', 1], 'shot-on-target': ['shot', 'Shot, saved'], 'shot-off-target': ['wide', 'Shot misses'], 'shot-blocked': ['spot', 'Shot blocked'], 'shot-hit-woodwork': ['wide', 'Off the woodwork'] };
  // The newest line often comes a few seconds before its details. Its own words still say what happened and to whom, just not where.
  const WORDS = [[/^Foul by (.+) \((.+)\)/, 'foul'], [/^Attempt saved\. (.+?) \((.+?)\)/, 'shot-on-target'], [/^Attempt missed\. (.+?) \((.+?)\)/, 'shot-off-target'], [/^Attempt blocked\. (.+?) \((.+?)\)/, 'shot-blocked'], [/^(.+) \((.+)\) is shown the yellow card/, 'yellow-card'], [/^(.+) \((.+)\) is shown the (?:second yellow|red) card/, 'red-card'], [/^Goal! .*?\d\. (.+?) \((.+?)\)/, 'goal'], [/^()Corner, (.+?)\./, 'corner-awarded'], [/^()Offside, (.+?)\./, 'offside'], [/^()Substitution, (.+?)\./, 'substitution'],
    [/^(.+) \((.+)\) wins a free kick/, 'x-free'], [/^Handball by (.+) \((.+)\)/, 'handball'], [/^Penalty conceded by (.+) \((.+)\)/, 'x-pen'], [/^Own Goal by (.+?), (.+?)\./, 'own-goal'], [/^()()First Half begins/, 'kickoff'], [/^()()Second Half begins/, 'start-2nd-half'], [/^()()First Half ends/, 'halftime'], [/^()()(?:Match|Second Half) ends/, 'end-regular-time'], [/^()()Fourth official has announced/, 'x-added'], [/^()()Lineups/, 'x-lineups']];
  const worded = text => { for (const [re, type] of WORDS) { const m = re.exec(text); if (m) return { type: { type }, words: true, team: m[2] ? { displayName: m[2] } : null, participants: m[1] ? [{ athlete: { displayName: m[1] } }] : [] }; } return {}; };
  function soccer(C, x) {
    const out = [], had = new Set();
    for (const c of C) {
      const w = worded(str(c.text)), q = c.play || w, id = str(q.id); let t = str((q.type || {}).type); if (!SOC[t] && !/goal|penalty|red-card/.test(t) && w.type) t = w.type.type; if (id && had.has(id)) continue; if (id) had.add(id);          // one foul is written up twice
      const own = /^own-goal/.test(t), g = /^(goal|penalty---scored)/.test(t) || own, s = q.words && own ? other(x.side(q)) : x.side(q), d = SOC[t] || (/red-card/.test(t) ? SOC['red-card'] : g ? ['goal', own ? 'Own goal' : /penalty/.test(t) ? 'Penalty scored' : 'Goal', 1] : /^penalty/.test(t) ? ['card', 'Penalty', 1] : /^var/.test(t) ? ['note', 'VAR check'] : ['note', '']);
      if (!d[1]) continue;                                                                                          // a line that says nothing about the play: the list below still has it
      const st = { k: d[0], say: d[1], big: !!d[2], side: s, own: own || /foul|offside|card|delay|subst|hand|pen$|var|review/.test(t) ? '' : s, who: x.who(q)[0] || '', at: pitch(s, q.fieldPositionX, q.fieldPositionY), to: pitch(s, q.fieldPosition2X, q.fieldPosition2Y), made: g, pts: g ? 1 : 0 };
      const n = st.who, added = t === 'x-added' && /(\d+) minutes?/.exec(str(c.text)); if (added) st.say = `${added[1]} minute${added[1] === '1' ? '' : 's'} added`;
      if (st.at && /^(shot|goal|wide)$/.test(st.k) && s) st.start = own ? 'Own goal' : /penalty/.test(t) ? tag('Penalty, ', n, 'Penalty') : n ? `${last(n)} shoots` : `{${s}} shot`;
      if (own) { st.og = true; if (s) st.about = `{${s}} goal${n ? `, off ${n}` : ''}`; } else if (st.k === 'goal') st.done = tag('Goal, ', n, st.say);      // the feed gives an own goal to the team that gains from it
      if (/^(kickoff|start-2nd-half)$/.test(t)) { st.at = SIZE.soccer.map(v => v / 2); st.open = true; }              // both halves start on the centre spot
      if (t === 'offside') st.to = null;
      out.push(step({ id: 'c' + str(c.sequence), text: c.text, clock: c.time || q.clock, period: q.period }, x, st, ''));
    }
    return out;
  }

  // ---------- shared ----------
  function step(p, x, st, poss) {
    const score = fin(p.homeScore) && fin(p.awayScore) ? { home: p.homeScore, away: p.awayScore } : null;
    const r = { id: str(p.id), text: str(p.text).slice(0, 400), clock: str((p.clock || {}).displayValue), per: x.per(p), score, poss, to: null, start: '', done: '', did: '', mate: '', about: '', of: '', open: false, big: false, made: false, pts: 0, ...st };
    r.sig = [r.k, r.side, r.poss, r.at, r.to, r.say, r.who, r.mate, r.done, score && score.home + '-' + score.away].join('|'); return r;
  }
  function shots(steps, kind) {
    const want = kind === 'hoops' ? s => s.k === 'shot' : kind === 'hockey' ? s => /^(shot|goal|wide)$/.test(s.k) : kind === 'soccer' ? s => /^(shot|goal|wide)$/.test(s.k) || s.say === 'Shot blocked' : () => false;
    return steps.filter(s => s.at && s.side && want(s)).map(s => ({ id: s.id, side: s.side, at: s.at, made: s.made, who: s.og ? '' : s.who, og: !!s.og, say: s.say, pts: s.pts, heave: s.heave && !s.made,      // last-second heaves that miss don't count in the box score either
      clock: [s.per, s.clock].filter(Boolean).join(' ') }));
  }
  // Home's chance after every play, 0 to 1, thinned to what a phone can show. null when the feed has none.
  function chance(j) {
    const W = arr(j.winprobability).filter(w => w && fin(w.homeWinPercentage) && w.homeWinPercentage >= 0 && w.homeWinPercentage <= 1); if (W.length < 2) return null;
    const last = W[W.length - 1], tie = fin(last.tiePercentage) ? last.tiePercentage : 0, n = Math.max(1, Math.ceil(W.length / 120)), pts = W.filter((_, i) => i % n === 0 || i === W.length - 1).map(w => w.homeWinPercentage);
    return { pts, home: last.homeWinPercentage, away: Math.max(0, 1 - last.homeWinPercentage - tie) };
  }
  // A clip's own page on ESPN, or nothing
  function page(u) { try { const x = new URL(str(u)); return x.protocol === 'https:' && !x.username && !x.password && !x.port && /^([a-z0-9-]+\.)*espn\.com$/.test(x.hostname) ? x.href : ''; } catch { return ''; } }
  function clips(j) {
    return arr(j.videos).map(v => v && ({ id: str(v.id), title: str(v.headline).slice(0, 160), secs: fin(v.duration) && v.duration > 0 ? Math.round(v.duration) : 0, at: Date.parse(v.originalPublishDate) || 0, href: page(((v.links || {}).web || {}).href), thumb: /^https:\/\/a\.espncdn\.com\/[\w./-]+$/.test(str(v.thumbnail)) ? v.thumbnail : '' })).filter(v => v && v.title && v.href).sort((a, b) => b.at - a.at).slice(0, 20);
  }
  // x: what espn.js already worked out: {l, side(play), is(team), who(play), per(play), raw}
  function read(j, x) {
    const steps = (x.l.kind === 'football' ? football : x.l.kind === 'soccer' ? soccer : x.l.kind === 'hockey' ? hockey : hoops)(x.raw, x).filter(s => s.id);
    return { steps: steps.slice(-60), shots: shots(steps, x.l.kind), all: x.all ? steps : null };
  }
  return { read, last, chance, clips, page, SIZE, RIM, rim, goal, other, PTS };
})();
if (typeof module !== 'undefined') module.exports = CAST;
