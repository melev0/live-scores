'use strict';
// node test/run.js   Serves this folder locally and answers for ESPN with small saved copies of its real data (test/data).
const fs = require('fs'), path = require('path'), http = require('http'), { chromium } = require('playwright');
const ROOT = path.join(__dirname, '..'), E = require('../espn.js'), P = require('../picks.js');
const file = n => fs.readFileSync(path.join(__dirname, 'data', n + '.json'), 'utf8'), data = n => JSON.parse(file(n));
let pass = 0; const bad = [];
const ok = (name, c, more) => { if (c) pass++; else { bad.push(name); console.log('FAIL', name, more === undefined ? '' : JSON.stringify(more)); } };
const is = (name, a, b) => ok(name, JSON.stringify(a) === JSON.stringify(b), { got: a, want: b });
const sum = (n, lg, f) => { const j = data(n); if (f) f(j); return E.parseSummary(j, E.league(lg)); };
const comp = j => j.header.competitions[0], stat = (j, who, col, v) => { for (const t of j.boxscore.players) for (const s of t.statistics) for (const a of s.athletes) if (a.athlete.displayName === who) { const i = (s.names || s.keys).indexOf(col); if (i >= 0) a.stats[i] = v; } };
const final = j => { comp(j).status = { type: { name: 'STATUS_FINAL', state: 'post', completed: true, shortDetail: 'Final' } }; };
const clock = (period, c) => j => { const s = comp(j).status; s.period = period; s.displayClock = c; };

// ---------- 1. Reading labels and grading, no browser ----------
function grading() {
  const live = sum('sum-nba-live', 'nba', clock(2, '0:00')), fin = sum('sum-nba-final', 'nba'), nfl = sum('sum-nfl-final', 'nfl'), nhl = sum('sum-nhl-final', 'nhl'), epl = sum('sum-epl-live', 'epl'), cbb = sum('sum-cbb-final', 'cbb'), cfb = sum('sum-cfb-live', 'cfb'), pre = sum('sum-nba-pre', 'nba');
  const nflLive = sum('sum-nfl-final', 'nfl', j => { comp(j).status = { period: 2, displayClock: '0:00', type: { name: 'STATUS_IN_PROGRESS', state: 'in', completed: false, shortDetail: '0:00 - 2nd' } }; });
  const T = (name, label, s, tag, now) => { const v = P.grade(label, s.game, s); ok(`${name}: ${label}`, v.tag === tag && (now === undefined || v.now === now), v); };
  // finals: hits, misses and the exact edge
  T('final', 'Victor Wembanyama 41+ points', fin, 'hit', '41 of 41 points'); T('final', 'Victor Wembanyama 42+ points', fin, 'missed'); T('final', 'Victor Wembanyama under 42 points', fin, 'hit'); T('final', 'Victor Wembanyama under 41 points', fin, 'missed');
  T('final', 'Victor Wembanyama over 40.5 points', fin, 'hit'); T('final', 'Victor Wembanyama over 41 points', fin, 'missed'); T('final', 'Victor Wembanyama under 41.5 points', fin, 'hit');
  T('final', 'Karl-Anthony Towns 28+ points + rebounds + assists', fin, 'hit'); T('final', 'Karl Anthony Towns 29+ points + rebounds + assists', fin, 'missed'); T('final', 'Devin Vassell 3+ threes', fin, 'hit'); T('final', 'Stephon Castle 1+ steal', fin, 'hit'); T('final', 'Tobias Harris under 3 blocks', fin, 'hit');
  T('final', 'Jordan McLaughlin 4+ assists', fin, 'void'); T('final', 'Jordan McLaughlin under 4 assists', fin, 'void'); T('final', 'Nobody Atall under 4 assists', fin, 'none');
  T('final', 'Spurs to win', fin, 'hit', 'Won by 2'); T('final', 'Knicks to win', fin, 'missed'); T('final', 'Knicks not to win', fin, 'hit'); T('final', 'Spurs to win by 3+', fin, 'missed'); T('final', 'Spurs to win by 2+', fin, 'hit');
  T('final', 'Knicks +2.5', fin, 'hit'); T('final', 'Knicks +2', fin, 'push'); T('final', 'Knicks +1.5', fin, 'missed'); T('final', 'Spurs -1.5', fin, 'hit'); T('final', 'Spurs -2.5', fin, 'missed');
  T('final', 'San Antonio vs New York under 184.5', fin, 'hit'); T('final', 'San Antonio vs New York under 184', fin, 'missed'); T('final', 'San Antonio vs New York over 183.5', fin, 'hit'); T('final', 'Boston vs New York under 184.5', fin, 'none');
  // while it's on: an over is hit the moment it's reached, an under only at the end
  T('live', 'Trae Young 6+ assists', live, 'hit'); T('live', 'Trae Young 7+ assists', live, 'pace', '6 of 7 assists'); T('live', 'Trae Young under 6 assists', live, 'missed'); T('live', 'Trae Young under 7 assists', live, 'behind'); T('live', 'Trae Young under 30 points', live, 'pace');
  T('live', 'Ja Morant 40+ points', live, 'behind'); T('live', 'Scoot Henderson 1+ steal', live, 'live'); T('live', 'Yang Hansen 3+ threes', live, 'live', 'Hasn\u2019t played yet'); T('live', 'Wizards to win', live, 'pace', 'Up 14'); T('live', 'Trail Blazers +13.5', live, 'live', 'Down 14, 0.5 short'); T('live', 'Trail Blazers to win', live, 'behind');
  T('early', 'Ja Morant 40+ points', sum('sum-nba-live', 'nba', clock(1, '6:00')), 'live');
  // football
  T('nfl', 'Jordan Love under 25 rushing yards', nfl, 'hit', '4 rushing yards, needs fewer than 25'); T('nfl', 'Jordan Love 2+ passing touchdowns', nfl, 'hit'); T('nfl', 'Jordan Love 3+ passing touchdowns', nfl, 'missed'); T('nfl', 'Jordan Love 270+ passing yards', nfl, 'hit'); T('nfl', 'Luther Burden 4+ receptions', nfl, 'missed'); T('nfl', 'Luther Burden 3+ receptions', nfl, 'hit'); T('nfl', 'Mark Redman 1+ receptions', nfl, 'missed');
  T('nfl', 'Savion Williams under 5 rushing yards', nfl, 'hit', '0 rushing yards, needs fewer than 5'); T('nfl', 'D\u2019Andre Swift 80+ rushing + receiving yards', nfl, 'hit'); T('nfl', 'Josh Allen under 25 rushing yards', nfl, 'none', 'No stats listed for this player'); T('nfl', 'Josh Allen under 25 rushing yards', nflLive, 'live', 'No stats yet'); T('nfl', 'Savion Williams 105+ receiving yards', nflLive, 'hit'); T('nfl', 'Savion Williams under 106 receiving yards', nflLive, 'behind');
  T('nfl', 'Bears +1.5', nfl, 'hit'); T('nfl', 'Packers +1.5', nfl, 'missed'); T('nfl', 'Bears 3+ threes', nfl, 'none');
  T('cfb', 'Virginia +3.5', cfb, 'pace', 'Tied, 3.5 to spare'); T('cfb', 'Virginia to win', cfb, 'live'); T('cfb', 'Nicco Marchiol 5+ rushing yards', cfb, 'behind', '-10 of 5 rushing yards');
  T('nhl', 'Dylan Holloway 7+ shots on goal', nhl, 'hit'); T('nhl', 'Jake Guentzel 1+ goal', nhl, 'hit'); T('nhl', 'Jake Guentzel 1+ points', nhl, 'hit'); T('nhl', 'Joel Hofer 30+ saves', nhl, 'missed'); T('nhl', 'Dylan Holloway 1+ saves', nhl, 'none'); T('nhl', 'Lightning +1.5', nhl, 'hit'); T('nhl', 'Blues to win', nhl, 'hit');
  T('epl', 'Alexander Isak 6+ shots', epl, 'hit'); T('epl', 'Jeremy Jacquet 1+ goals', epl, 'live'); T('epl', 'James McConnell 1+ goals', epl, 'live', 'Hasn\u2019t played yet'); T('epl', 'Hull not to win', epl, 'pace');
  const draw = sum('sum-epl-live', 'epl', j => { final(j); for (const c of comp(j).competitors) c.score = '1'; }); T('draw', 'Liverpool to win', draw, 'missed'); T('draw', 'Hull not to win', draw, 'hit');
  const tie = sum('sum-nfl-final', 'nfl', j => { for (const c of comp(j).competitors) c.score = '20'; }); T('tie', 'Bears to win', tie, 'push');
  T('cbb', 'Louisiana vs LSU under 150.5', cbb, 'hit'); T('cbb', 'LSU to win', cbb, 'hit'); T('cbb', 'Mo Dioubate 12+ rebounds', cbb, 'hit'); T('pre', 'Hawks to win', pre, 'wait'); T('pre', 'Trae Young 4+ assists', pre, 'wait');
  const pp = sum('sum-nba-final', 'nba', j => { comp(j).status.type = { name: 'STATUS_POSTPONED', state: 'post', completed: false, shortDetail: 'Postponed' }; }); T('off', 'Spurs to win', pp, 'off', 'Postponed'); T('off', 'Victor Wembanyama 5+ points', pp, 'off');
  const twin = sum('sum-nba-final', 'nba', j => { for (const t of j.boxscore.players) t.statistics[0].athletes[3].athlete.displayName = 'Jalen Williams'; }); T('twins', 'Jalen Williams 4+ assists', twin, 'none');
  // accents, dots and Jr.
  const acc = sum('sum-nba-final', 'nba', j => { j.boxscore.players[0].statistics[0].athletes[1].athlete.displayName = 'Nikola Joki\u0107'; j.boxscore.players[1].statistics[0].athletes[1].athlete.displayName = 'V.J. Edgecombe Jr.'; });
  T('names', 'Nikola Jokic under 12 rebounds', acc, 'missed'); T('names', 'VJ Edgecombe 4+ assists', acc, 'missed');
  for (const l of ['Steals and blocks combo', 'Kansas under 70.5', 'LeBron James 20+ (at Wagner)', 'Lakers to win the 1st quarter', 'Josh Allen 1+ touchdowns', 'Ty 0+ points', 'x'.repeat(500), '', '+', 'Trae Young 25+ points + points']) ok('never guessed: ' + l.slice(0, 40), P.parse(l) === null && P.grade(l, fin.game, fin).tag === 'none');
  // which game
  const g = (id, a, h, lg) => ({ ...fin.game, id, lg, away: { ...fin.game.away, abbr: a[0], loc: a[1], name: a[2], short: a[2], full: a[1] + ' ' + a[2] }, home: { ...fin.game.home, abbr: h[0], loc: h[1], name: h[2], short: h[2], full: h[1] + ' ' + h[2] } });
  const G = [g('1', ['DEN', 'Denver', 'Nuggets'], ['LAC', 'LA', 'Clippers'], 'nba'), g('2', ['DEN', 'Denver', 'Broncos'], ['KC', 'Kansas City', 'Chiefs'], 'nfl'), g('3', ['KSU', 'Kansas State', 'Wildcats'], ['UK', 'Kentucky', 'Wildcats'], 'cbb'), g('4', ['BSU', 'Boise State', 'Broncos'], ['X', 'Xavier', 'Musketeers'], 'cbb')];
  const M = (l, s, gg) => (P.match({ l, s: s || '', g: gg || '' }, G) || {}).id || null;
  is('match by abbreviations', M('Nikola Jokic under 12 rebounds', 'NBA', 'DEN vs LAC'), '1'); is('match, other way round', M('a 1+ steal', 'NBA', 'LAC vs DEN'), '1'); is('Broncos, NFL', M('Broncos to win', 'NFL'), '2'); is('Broncos, two sports: not guessed', M('Broncos to win'), null); is('Wildcats vs Wildcats: not guessed', M('Wildcats to win', 'College hoops'), null); is('Kentucky is clear', M('Kentucky to win', 'College hoops'), '3'); is('total by school', M('Boise State vs Xavier under 150.5', 'College hoops'), '4'); is('wrong game', M('Broncos to win', 'NFL', 'DEN vs LV'), null);
  // links
  const link = v => '#w=' + Buffer.from(typeof v === 'string' ? v : JSON.stringify(v)).toString('base64url');
  is('link, UTF-8', P.decode(link([{ l: 'Luka Don\u010di\u0107 30+ points', g: 'LAL vs PHI', s: 'NBA' }])), [{ l: 'Luka Don\u010di\u0107 30+ points', g: 'LAL vs PHI', s: 'NBA' }]);
  is('broken links', ['#w=', '#w=%%%', link('{'), link({ l: 'x' }), '#/picks', '#w=' + 'A'.repeat(70000)].map(P.decode), [null, null, null, null, null, null]); is('bad rows dropped', P.decode(link([null, 5, { l: 7 }, { l: ' ' }, { l: 'ok', g: 4 }])), [{ l: 'ok', g: '', s: '' }]); is('at most 200', P.decode(link(Array(500).fill({ l: 'a' }))).length, 200);
  is('pictures only from ESPN', ['https://a.espncdn.com.evil.com/i/x.png', 'http://a.espncdn.com/i/x.png', 'javascript:alert(1)', 'https://a.espncdn.com/i/x.png?a=1&b', null].map(u => E.image(u)), ['', '', '', '', '']);
  is('days across the new year', [E.addDays('20261231', 1), E.addDays('20270101', -1), E.etDay(Date.parse('2026-12-27T03:30Z'))], ['20270101', '20261231', '20261226']);
  ok('starters first, did-not-play last', fin.groups.home[0].rows.slice(0, 5).every(r => r.starter) && !!fin.groups.home[0].rows.at(-1).dnp); is('five on the court each', ['home', 'away'].map(s => live.groups[s][0].rows.filter(r => r.on).length), [5, 5]);
}

// ---------- 2. The page itself ----------
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function browser() {
  const srv = http.createServer((q, s) => { const u = decodeURIComponent(q.url.split('?')[0]); if (!u.startsWith('/live-scores/')) { s.writeHead(404); return s.end(); } fs.readFile(path.join(ROOT, u.slice(13) || 'index.html'), (e, b) => { s.writeHead(e ? 404 : 200, { 'content-type': TYPES[path.extname(u) || '.html'] || 'text/plain' }); s.end(b); }); });
  await new Promise(r => srv.listen(0, '127.0.0.1', r)); const URL0 = `http://127.0.0.1:${srv.address().port}/live-scores/`, b = await chromium.launch();
  const NAME = { 'basketball/nba': 'nba', 'football/nfl': 'nfl', 'hockey/nhl': 'nhl', 'football/college-football': 'cfb', 'basketball/mens-college-basketball': 'cbb', 'soccer/eng.1': 'epl' };
  const SUMS = { 401910187: 'sum-nba-live', 401909097: 'sum-nba-final', 401874417: 'sum-cfb-live', 401873141: 'sum-nfl-final', 401892983: 'sum-nhl-final', 401878733: 'sum-epl-live', 401921813: 'sum-cbb-final', 401910188: 'sum-nba-pre' };
  const BOARDS = { '20261226': { nba: 'board-nba', nfl: 'board-nfl', nhl: 'board-nhl', cfb: 'board-cfb', epl: 'board-epl' }, '20261225': { nba: 'board-nba-1225', nfl: 'board-nfl-1225' }, '20261222': { nhl: 'board-nhl-1222', cbb: 'board-cbb' } };
  // One pretend ESPN per page: W.edit changes what it says, W.fail / W.delay break it
  async function open(o = {}) {
    const c = await b.newContext({ viewport: { width: 390, height: 844 }, timezoneId: 'America/Los_Angeles', locale: 'en-US', serviceWorkers: 'block', ...o.ctx }), p = await c.newPage();
    const W = { log: [], errors: [], fail: () => false, delay: () => 0, edit: (k, j) => j, busy: new Map(), overlap: 0, most: 0, other: [] };
    p.on('console', m => { if (/Content Security|Refused|TypeError|ReferenceError/.test(m.text())) W.errors.push(m.text()); }); p.on('pageerror', e => W.errors.push(e.message));
    await c.route(u => !u.href.startsWith(URL0), async r => {
      const u = new URL(r.request().url()); if (u.origin === 'https://a.espncdn.com') return r.fulfill({ body: PNG, contentType: 'image/png' });
      if (u.origin !== 'https://site.api.espn.com') { W.other.push(u.href); return r.abort(); }
      const m = /sports\/(.+)\/(scoreboard|summary)$/.exec(u.pathname), lg = NAME[m[1]], id = u.searchParams.get('event'), d = u.searchParams.get('dates'), key = id || `${lg}:${d}`;
      W.log.push({ key, t: Date.now() }); const n = (W.busy.get(key) || 0) + 1; W.busy.set(key, n); if (n > 1) W.overlap++; W.most = Math.max(W.most, [...W.busy].filter(([k, v]) => v && /^\d+$/.test(k)).length);
      try {
        await sleep(W.delay(key)); if (W.fail(key)) return await r.fulfill({ status: 503, body: 'no', headers: { 'access-control-allow-origin': '*' } });
        const f = id ? SUMS[id] : (BOARDS[d] || {})[lg], j = W.edit(key, f ? data(f) : { events: [] }) || {};
        await r.fulfill({ json: j, headers: { 'access-control-allow-origin': '*' } });
      } catch { /* the page gave up on it */ } finally { W.busy.set(key, W.busy.get(key) - 1); }
    });
    await p.clock.install({ time: new Date(o.time || '2026-12-26T18:46:00Z') });
    if (o.setup) o.setup(W);
    await p.goto(URL0 + (o.hash || '')); return { p, c, W, count: k => W.log.filter(x => x.key === k).length, text: s => p.locator(s).innerText(), hide: v => p.evaluate(v => { Object.defineProperty(document, 'hidden', { value: v, configurable: true }); document.dispatchEvent(new Event('visibilitychange')); }, v) };
  }
  const wLink = L => '#w=' + Buffer.from(JSON.stringify(L.map(([l, g, s]) => ({ l, g, s })))).toString('base64url');
  const ev = (j, id) => j.events.find(e => e.id === id), setScore = (x, side, v) => { x.competitors.find(c => c.homeAway === side).score = String(v); };
  const wide = p => p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

  { // Scores
    const { p, W, count, c } = await open({ setup: W => { W.delay = k => k.startsWith('nhl') ? 1500 : 0; } });
    await p.waitForSelector('.card.in'); ok('first scores show before every league has answered', !(await p.locator('.chip[data-v=nhl]').count()));
    await p.waitForSelector('.chip[data-v=nhl]'); is('only leagues with games', await p.locator('.chip').allInnerTexts(), ['All', 'NBA', 'NFL', 'NHL', 'CFB', 'EPL']);
    is('live, then upcoming, then final', (await p.locator('#scores h2').allInnerTexts()).map(t => t.replace(/\W*\d+$/, '')), ['Live', 'Upcoming', 'Final']);
    ok('start time in the visitor\u2019s own zone', /12:30\sPM/.test(await p.locator('a[href="#/game/nba/401910188"]').innerText()), await p.locator('a[href="#/game/nba/401910188"]').innerText());
    ok('last play shown', (await p.locator('.card.in[href*="nba"] .last').innerText()).length > 5); ok('winner stands out', await p.locator('.card.post .win').count() > 0); ok('logos from ESPN only', (await p.locator('img').evaluateAll(a => a.every(i => i.src.startsWith('https://a.espncdn.com/')))));
    await p.click('.chip[data-v=nfl]'); is('filter', await p.locator('.card').count(), 2); await p.click('.chip[data-v=all]');
    await p.evaluate(() => { window.scrollTo(0, 500); window.kept = document.querySelector('a[href="#/game/nba/401910188"]'); });
    W.delay = () => 0; let changed = 0; const lat = [];
    for (let i = 0; i < 5; i++) { // how long from ESPN changing to the page showing it
      await sleep(700 + i * 830); const v = 60 + i; changed = Date.now(); W.edit = (k, j) => { if (k === 'nba:20261226') setScore(ev(j, '401910187').competitions[0], 'home', v); return j; };
      await p.waitForFunction(v => document.querySelector('a[href="#/game/nba/401910187"]').textContent.includes(String(v)), v, { polling: 50, timeout: 9000 }); lat.push(Date.now() - changed); if (!i) { ok('a changed score lights up', await p.locator('.card .bump').count() === 1); }
    }
    ok('changes show within about 5 seconds', Math.max(...lat) < 6200, lat); console.log('delay from ESPN changing to the page showing it, ms:', lat.join(', '), 'average', Math.round(lat.reduce((a, b) => a + b) / lat.length));
    ok('the light goes out', await p.waitForFunction(() => !document.querySelector('.bump'), null, { timeout: 5000 }).then(() => true, () => false));
    ok('scrolling and page parts stay put', await p.evaluate(() => window.scrollY === 500 && window.kept.isConnected));
    W.edit = (k, j) => { if (k === 'nba:20261226') { const e = ev(j, '401910187'); e.status.period = 1; e.status.displayClock = '5:00'; setScore(e.competitions[0], 'home', 11); } return j; }; await sleep(5600); ok('an older answer never replaces a newer one', /64/.test(await p.locator('a[href="#/game/nba/401910187"]').innerText()));
    ok('live leagues about every 5 seconds, quiet ones every minute', count('nba:20261226') >= 5 && count('nfl:20261226') === 1 && count('nhl:20261226') === 1, [count('nba:20261226'), count('nfl:20261226')]); is('never two at once', W.overlap, 0); is('no other sites', W.other, []);
    await p.click('[data-act=day][data-v="-1"]'); await p.waitForSelector('a[href="#/game/nba/401909097"]'); ok('day arrows', /Dec 25/.test(await p.locator('.day').innerText())); await p.click('.day'); await p.waitForSelector('.card.in');
    await p.click('[data-act=day][data-v="1"]'); await p.waitForSelector('.empty'); ok('empty day', /No games/.test(await p.locator('.empty').innerText())); is('no errors', W.errors, []); await c.close();
  }
  { // Possession, delays and a postponed game
    const { p, W, c } = await open({ setup: W => { W.edit = (k, j) => { if (k === 'cfb:20261226') { const g = j.events[0]; g.competitions[0].situation = { possession: g.competitions[0].competitors[0].team.id, downDistanceText: '3rd & 4 at UVA 35', isRedZone: true, lastPlay: { text: 'Run for 6 yards' } }; g.status = { period: 3, displayClock: '9:10', type: { state: 'in', name: 'STATUS_IN_PROGRESS', shortDetail: '9:10 - 3rd' } }; const o = j.events[1]; o.status.type = { state: 'post', name: 'STATUS_POSTPONED', completed: false, shortDetail: 'Postponed' }; } return j; }; } });
    await p.waitForSelector('.ball'); ok('possession and down', /3rd & 4 at UVA 35/.test(await p.locator('.card.in[href*=cfb]').innerText()) && await p.locator('.ball').count() === 1); is('postponed is not a final', await p.locator('.card.off').count(), 1); is('no errors', W.errors, []); await c.close();
  }
  { // One game
    const { p, W, c, count } = await open({ hash: '#/game/nba/401910187' }); await p.waitForSelector('tbody .name button'); is('the box score has everyone', await p.locator('.panel tbody tr').count(), 26);
    is('every NBA column', (await p.locator('.panel table').first().locator('thead button').allInnerTexts()), ['Player', 'MIN', 'PTS', 'REB', 'AST', 'FG', '3PT', 'FT', 'STL', 'BLK', 'TO', 'PF', '+/-', 'OREB', 'DREB']); is('on the court', await p.locator('.court').count(), 10); ok('score by period', /36/.test(await p.locator('.lines').innerText()));
    await p.locator('.panel thead button', { hasText: /^PTS$/ }).first().click(); const col = () => p.locator('.panel table').first().locator('tbody tr:not(.dnp) td:nth-child(3)').allInnerTexts(); let v = (await col()).map(Number);
    ok('tap to sort, most first', v.length > 5 && v.every((x, i) => !i || v[i - 1] >= x), v); ok('did-not-play stay last', await p.locator('.panel table').first().locator('tbody tr').last().evaluate(e => e.classList.contains('dnp')));
    await p.locator('.panel .scroll').first().evaluate(e => { e.scrollLeft = 120; }); await p.evaluate(() => window.scrollTo(0, 300));
    W.edit = (k, j) => { if (k === '401910187') stat(j, 'Toumani Camara', 'PTS', '33'); return j; }; await p.waitForFunction(() => document.querySelector('.panel tbody tr td:nth-child(3)').textContent === '33', null, { timeout: 8000 });
    ok('a refresh keeps the sort, both scrolls and the tab', await p.evaluate(() => window.scrollY === 300 && document.querySelector('.panel .scroll').scrollLeft === 120 && document.querySelector('.panel th[aria-sort=descending]').textContent.includes('PTS')));
    ok('the name column stays while the table scrolls', await p.locator('.panel .scroll').first().evaluate(e => Math.abs(e.querySelector('tbody .name').getBoundingClientRect().left - e.getBoundingClientRect().left) < 2));
    await p.click('#tab-stats'); ok('team stats', /Field Goal %/.test(await p.locator('.versus').innerText())); await p.keyboard.press('ArrowRight'); await p.waitForSelector('.plays li'); is('arrow keys move between tabs', await p.evaluate(() => document.activeElement.id), 'tab-plays'); await sleep(5500); is('the open tab stays', await p.locator('#tab-plays').getAttribute('aria-selected'), 'true');
    await p.click('.chip[data-v="1"]'); ok('scoring plays only', await p.locator('.plays li:not(.scored)').count() === 0); ok('only this league is fetched', count('nfl:20261226') === 0 && count('401910187') >= 3); is('no errors', W.errors, []); await c.close();
  }
  for (const [lg, id, words, rows] of [['nfl', '401873141', ['Passing', 'Rushing', 'Receiving', 'Defense', 'Kicking', 'Jordan Love', 'QBR'], 60], ['cfb', '401874417', ['Passing', 'Defense', 'Nicco Marchiol'], 40], ['nhl', '401892983', ['Skaters', 'Goalies', 'TOI', 'SV%', 'Joel Hofer'], 38], ['cbb', '401921813', ['Mo Dioubate', 'MIN', 'Did not play'], 20], ['epl', '401878733', ['Alexander Isak', 'SOT', 'On the bench'], 40], ['nba', '401910188', ['Player stats show up here once it starts'], 0]]) {
    const { p, W, c } = await open({ hash: `#/game/${lg}/${id}` }); await p.waitForSelector('.panel table, .panel .empty'); const t = await p.locator('.panel').evaluate(e => e.textContent); is(`${lg} box score`, words.filter(w => !t.includes(w)), []); ok(`${lg} players`, await p.locator('.panel tbody tr').count() >= rows, await p.locator('.panel tbody tr').count());
    await p.click('#tab-plays'); ok(`${lg} plays`, lg === 'nba' || await p.locator('.plays li').count() > 5); is(`${lg} no errors`, W.errors, []); await c.close();
  }
  { // Players
    const { p, W, c } = await open({ hash: '#/players' }); await p.waitForSelector('.leader'); await p.click('.chip[data-v=nba]'); await p.waitForFunction(() => document.querySelectorAll('.leader').length === 6);
    is('leaders', (await p.locator('.leader h2').allInnerTexts()), ['Points', 'Rebounds', 'Assists', 'Threes', 'Steals', 'Blocks']); ok('top scorer', /Alex Sarr/.test(await p.locator('.leader').first().innerText())); ok('best first in the table', /Alex Sarr/.test(await p.locator('#players tbody tr').first().innerText()));
    await p.fill('#q', 'holid'); await p.waitForFunction(() => document.querySelectorAll('#players tbody tr').length === 1); await sleep(5500); is('search survives a refresh', [await p.inputValue('#q'), await p.locator('#players tbody tr').count(), await p.evaluate(() => document.activeElement.id)], ['holid', 1, 'q']);
    await p.fill('#q', 'zzz'); await p.waitForSelector('#players .empty'); await p.fill('#q', ''); await p.locator('.leader', { hasText: 'Rebounds' }).click(); ok('a leader card sorts the table', /Clingan/.test(await p.locator('#players tbody tr').first().innerText()));
    await p.click('.chip[data-v=cfb]'); await p.waitForFunction(() => (document.querySelector('.leader h2') || {}).textContent === 'Passing yards'); await p.locator('.chip', { hasText: 'Rushing' }).click(); ok('football tables', /Middlebrook/.test(await p.locator('#players tbody tr').first().innerText())); await p.click('.chip[data-v=nhl]'); await p.waitForSelector('#players .empty'); ok('nothing started yet', /No games have started/.test(await p.locator('#players .empty').innerText())); is('no errors', W.errors, []); await c.close();
  }
  { // Players on a day with many games: a few at a time
    const { p, W, c } = await open({ hash: '#/players', setup: W => { W.delay = k => /^\d+$/.test(k) ? 150 : 0; W.edit = (k, j) => { if (k === 'nba:20261226') { const g = ev(j, '401910187'); j.events = Array.from({ length: 30 }, (_, i) => ({ ...structuredClone(g), id: String(9000 + i) })); } else if (/^\d{4}$/.test(k)) { j = data('sum-nba-live'); j.header.id = k; } return j; }; } });
    await p.waitForFunction(() => /24 of 30 games/.test(document.querySelector('#players').textContent), null, { timeout: 15000 }); ok('at most 4 games at a time', W.most <= 4 && W.most > 1, W.most); is('first 24 games only', new Set(W.log.filter(x => /^9\d{3}$/.test(x.key)).map(x => x.key)).size, 24); await p.locator('[data-act=more-games]').click(); await p.waitForFunction(() => /30 of 30 games/.test(document.querySelector('#players').textContent), null, { timeout: 15000 }); is('never two at once', W.overlap, 0); await c.close();
  }
  { // My picks
    const L = [['Trae Young 6+ assists', 'POR vs WSH', 'NBA'], ['Trae Young under 6 assists', 'POR vs WSH', 'NBA'], ['Alex Sarr under 40 rebounds', 'POR vs WSH', 'NBA'], ['Yang Hansen 4+ points', 'POR vs WSH', 'NBA'], ['Wizards to win', 'POR vs WSH', 'NBA'], ['Virginia +3.5', 'NU vs UVA', 'College football'], ['Colts +6.5', 'CIN vs IND', 'NFL'], ['Steals and blocks combo', 'POR vs WSH', 'NBA'], ['Lakers to win', 'LAL vs SAC', 'NBA']];
    const { p, W, c, count } = await open({ hash: wLink(L) }); await p.waitForFunction(() => document.querySelectorAll('#picks progress').length >= 3); is('the address bar is clean', p.url(), URL0); is('nothing about picks was sent', W.log.filter(x => /Young|w=/.test(x.key)).length + W.other.length, 0);
    const row = l => p.locator('.pick', { has: p.locator('strong', { hasText: new RegExp('^' + l.replace(/[+]/g, '\\+') + '$') }) }), tag = async l => (await row(l).locator('.tag').count()) ? row(l).locator('.tag').innerText() : '';
    is('tags', await Promise.all(L.map(x => tag(x[0]))), ['Hit', 'Missed', 'On pace', 'Live', 'On pace', 'On pace', 'Not started', '', '']); ok('unknown label: just text and the score', /POR 26, WSH 40/.test(await row('Steals and blocks combo').innerText()) && !(await row('Steals and blocks combo').locator('progress').count())); ok('no game: says so', /No game found/.test(await row('Lakers to win').innerText()), await row('Lakers to win').innerText());
    ok('only what the picks need', count('401910187') >= 1 && count('401874417') === 0 && count('epl:20261226') === 0);
    W.edit = (k, j) => { if (k === '401910187') { stat(j, 'Yang Hansen', 'PTS', '0'); stat(j, 'Alex Sarr', 'REB', '40'); } return j; }; await p.waitForFunction(() => [...document.querySelectorAll('.pick')].find(x => x.textContent.includes('Sarr')).textContent.includes('Missed'), null, { timeout: 8000 }); ok('an under is missed the moment it is reached', true);
    await p.reload(); await p.waitForSelector('.pick'); is('saved, and still on My picks', await p.locator('.pick').count(), 9);
    await p.goto(URL0 + '#/game/nba/401910187'); await p.waitForSelector('.mine'); is('marked in the box score', await p.locator('.my').count(), 3);
    await p.locator('.name button', { hasText: 'Jrue Holiday' }).click(); await p.fill('#add-n', 'abc'); await p.click('#add-form .main'); ok('bad number explained', /number/.test(await p.locator('#add-err').innerText())); await p.fill('#add-n', '2'); await p.selectOption('#add-stat', 'steals'); await p.click('#add-form .main'); await p.waitForFunction(() => document.querySelectorAll('.my').length === 4); await p.click('[data-nav=picks]'); await p.waitForSelector('.pick.hit'); ok('added by hand', await tag('Jrue Holiday 2+ steals') === 'Hit');
    await p.click('[data-act=add]'); await p.selectOption('#add-lg', 'nfl'); ok('stats follow the league', (await p.locator('#add-stat').innerText()).includes('Passing yards')); await p.click('[data-act=add-close]'); await row('Lakers to win').locator('.x').click(); is('removed', await p.locator('.pick').count(), 9);
    await p.goto(URL0 + wLink([L[0], ['Colts to win', 'CIN vs IND', 'NFL']])); await p.waitForFunction(() => document.querySelectorAll('.pick').length === 10); is('a second link adds, without doubles', await p.locator('.pick').count(), 10); await p.goto(URL0 + '#w=zzz'); ok('a broken link is explained', /didn\u2019t work/.test(await p.locator('.msg').innerText()));
    // it ends
    W.edit = (k, j) => { if (k === '401910187') { final(j); } if (k === 'nba:20261226') { ev(j, '401910187').status = { period: 4, displayClock: '0:00', type: { name: 'STATUS_FINAL', state: 'post', completed: true, shortDetail: 'Final' } }; } return j; }; await p.waitForFunction(() => /Finished/.test(document.querySelector('#picks').textContent) && [...document.querySelectorAll('.pick')].some(x => x.textContent.includes('Sarr') && x.textContent.includes('Hit')), null, { timeout: 20000 }); is('at the end', [await tag('Alex Sarr under 40 rebounds'), await tag('Yang Hansen 4+ points'), await tag('Wizards to win')], ['Hit', 'Didn\u2019t play', 'Hit']);
    await p.click('[data-act=clear]'); is('finished ones removed', await p.locator('.pick.hit').count(), 0); is('no errors', W.errors, []); await c.close();
  }
  { // A player with no game given is only matched if exactly one game has him. Yesterday's result stays put.
    const { p, W, c } = await open({ hash: wLink([['Jrue Holiday 2+ steals', '', 'NBA']]) }); ok('found by name', await p.waitForSelector('.pick.hit', { timeout: 8000 }).then(() => true, () => false));
    await p.evaluate(() => localStorage.setItem('picks', JSON.stringify([{ l: 'Spurs to win', g: 'NY vs SA', s: 'NBA', id: '401909097', d: '20261225', lg: 'nba', on: '20261225', r: { tag: 'hit', now: 'Won by 2', pct: null, line: 'SA 93, NY 91, Final' } }]))); W.log.length = 0; await p.reload(); await p.waitForSelector('.pick.hit'); await sleep(800); is('an old result asks for nothing', W.log.length, 0); await c.close();
  }
  { const { p, c } = await open({ hash: '#/picks' }); ok('friendly when empty', /Nothing here yet/.test(await p.locator('#picks').innerText())); await c.close(); }
  { // Errors, then recovery
    const { p, W, c, count } = await open(); await p.waitForSelector('.card.in'); await sleep(400); const before = await p.locator('.card.in[href*=nba]').innerText(); W.fail = () => true; const n = count('nba:20261226'); await p.clock.runFor(60000); await sleep(300);
    const tries = count('nba:20261226') - n; ok('backs off while ESPN is down', tries >= 3 && tries <= 5, tries); is('the last good numbers stay', await p.locator('.card.in[href*=nba]').innerText(), before); ok('says how old they are', /Last updated \d+s ago/.test(await p.locator('#note').innerText()), await p.locator('#note').innerText());
    W.fail = () => false; await p.clock.runFor(61000); await p.waitForFunction(() => document.querySelector('#note').hidden, null, { timeout: 5000 }); ok('recovers', true); W.edit = () => ({ nonsense: 1 }); await p.clock.runFor(6000); ok('nonsense is an error, not an empty day', await p.locator('.card').count() > 5); await c.close();
    const o = await open({ setup: W => { W.fail = () => true; } }); await o.p.waitForSelector('#scores .empty'); ok('nothing at all: says so', /Can\u2019t reach/.test(await o.p.locator('#scores .empty').innerText())); o.W.fail = () => false; await o.p.click('[data-act=retry]'); await o.p.waitForSelector('.card.in'); ok('try again works', true); await o.c.close();
    const q = await open({ setup: W => { W.delay = k => k.startsWith('nba') ? 30000 : 0; } }); await q.p.waitForSelector('.card.in'); await q.p.clock.runFor(8500); await sleep(200); await q.p.clock.runFor(7000); await sleep(200); ok('a stuck request is dropped and tried again', q.count('nba:20261226') >= 2, q.count('nba:20261226')); await q.c.close();
  }
  { // Hidden tab
    const { p, W, c, count, hide } = await open(); await p.waitForSelector('.card.in'); await sleep(500); await hide(true); const n = W.log.length; await p.clock.runFor(30000); await sleep(200); is('a hidden tab asks for nothing', W.log.length, n); await hide(false); await sleep(400); ok('and refreshes at once on return', count('nba:20261226') >= 2 && count('nfl:20261226') === 2, [count('nba:20261226'), count('nfl:20261226')]);
    W.delay = () => 1500; await p.reload(); await p.waitForSelector('.card.in', { timeout: 900 }).then(() => ok('last seen scores show straight away', true), () => ok('last seen scores show straight away', false)); await c.close();
  }
  { // Hostile text
    const evil = '<img src=x onerror="window.pwned=1"><script>window.pwned=1</script>', { p, W, c } = await open({ hash: wLink([[evil + ' 3+ points', evil, evil], ['"><svg onload=window.pwned=1>', 'POR vs WSH', 'NBA']]), setup: W => { W.edit = (k, j) => { const s = JSON.stringify(j); if (k === 'nba:20261226') { const e = ev(j, '401910187'), t = e.competitions[0].competitors[0]; t.team.shortDisplayName = evil; t.team.logo = t.team.logoDark = 'javascript:window.pwned=1'; e.competitions[0].situation.lastPlay.text = evil; } if (k === '401910187') { const a = j.boxscore.players[0].statistics[0].athletes[0]; a.athlete.displayName = evil; a.athlete.id = '"><b>'; a.stats[1] = evil; j.plays.at(-1).text = evil; j.boxscore.teams[0].statistics[0].label = evil; } return s && j; }; } });
    await p.waitForSelector('.pick'); await sleep(300); await p.goto(URL0 + '#/scores'); await p.waitForSelector('.card.in'); for (const v of ['#/players', '#/game/nba/401910187']) { await p.goto(URL0 + v); await p.waitForSelector('tbody tr'); } await p.click('#tab-stats'); await p.click('#tab-plays'); await sleep(200);
    is('hostile text is only text', await p.evaluate(() => [window.pwned === undefined, document.querySelectorAll('main script, main [onerror], main svg:not([viewBox])').length, [...document.images].every(i => i.src.startsWith('https://a.espncdn.com/'))]), [true, 0, true]); ok('and is shown as written', (await p.locator('.plays').innerText()).includes('<img src=x')); is('no errors', W.errors, []); is('no other sites', W.other, []); await c.close();
  }
  { // Sizes, taps, contrast
    const L = [['Trae Young 25+ points + rebounds + assists', 'POR vs WSH', 'NBA'], ['Averyveryverylongnamewithoutanyspacesatallinit to win', 'POR vs WSH', 'NBA']], { p, c } = await open({ hash: wLink(L) }); await p.waitForSelector('.pick');
    for (const w of [320, 390, 768, 1280]) for (const v of ['#/scores', '#/players', '#/picks', '#/game/nba/401910187', '#/game/nfl/401873141', '#/game/epl/401878733']) {
      await p.setViewportSize({ width: w, height: 800 }); await p.goto(URL0 + v); await p.waitForSelector(v === '#/picks' ? '.pick' : v === '#/scores' ? '.card' : 'tbody tr'); is(`no sideways scroll, ${w} ${v}`, await wide(p), 0);
      if (v.includes('game/nba')) for (const t of ['stats', 'plays']) { await p.click('#tab-' + t); is(`no sideways scroll, ${w} ${t}`, await wide(p), 0); }
      if (w === 390) {
        is(`44px taps, ${v}`, await p.evaluate(() => [...document.querySelectorAll('main a, main button, main input, main summary, nav a')].filter(e => e.offsetParent).map(e => [e.className || e.textContent.slice(0, 20), Math.round(e.getBoundingClientRect().height)]).filter(x => x[1] < 44)), []);
        is(`contrast, ${v}`, await p.evaluate(() => { const cv = document.createElement('canvas').getContext('2d', { willReadFrequently: true }), rgb = s => { cv.clearRect(0, 0, 1, 1); cv.fillStyle = s; cv.fillRect(0, 0, 1, 1); return [...cv.getImageData(0, 0, 1, 1).data]; }, lum = c => { const [r, g, b] = c.map(x => (x /= 255) <= .03928 ? x / 12.92 : ((x + .055) / 1.055) ** 2.4); return .2126 * r + .7152 * g + .0722 * b; }, out = new Set();
          for (const e of document.querySelectorAll('body *')) { if (!e.offsetParent || ![...e.childNodes].some(n => n.nodeType === 3 && n.data.trim())) continue; let b = e, c; while (b && (c = rgb(getComputedStyle(b).backgroundColor))[3] < 255) b = b.parentElement; const x = lum(rgb(getComputedStyle(e).color)), y = lum(b ? c : [12, 13, 12]), r = (Math.max(x, y) + .05) / (Math.min(x, y) + .05); if (r < 4.5) out.add(`${e.className || e.tagName} ${r.toFixed(2)}`); } return [...out]; }), []);
      }
    }
    await p.goto(URL0 + '#/scores'); await p.waitForSelector('.card'); await p.locator('.chip').first().focus(); await p.keyboard.press('Tab'); ok('focus is visible', await p.evaluate(() => getComputedStyle(document.activeElement).outlineStyle === 'solid')); await c.close();
    const r = await open({ ctx: { reducedMotion: 'reduce' }, setup: W => { W.delay = () => 2000; } }); await r.p.waitForSelector('.ghost'); is('reduced motion', await r.p.locator('.ghost').first().evaluate(e => getComputedStyle(e).animationName), 'none'); await r.c.close();
  }
  await b.close(); srv.close();
}
const size = d => fs.readdirSync(d, { withFileTypes: true }).reduce((n, f) => n + (f.isDirectory() ? size(path.join(d, f.name)) : fs.statSync(path.join(d, f.name)).size), 0);
(async () => {
  grading(); const g = pass + bad.length; ok('test data under 400 KB', size(path.join(__dirname, 'data')) < 400e3); await browser();
  console.log(`${pass} passed, ${bad.length} failed (${g} on reading and grading, the rest on data and the page)`); process.exit(bad.length ? 1 : 0);
})().catch(e => { console.error(e); console.log(`stopped after ${pass} passed, ${bad.length} failed`); process.exit(1); });
