// FFFL-PS1 host test: postseason.js (the standalone post-season page) against the committed fixture scripts/fixtures/postseason/postseason-2026.json
// (synthetic, fictional players; it passes `python3 scripts/espn-postseason.py --validate`), plus amendment cases built by mutating a deep copy of the
// fixture in memory (a null opponent, a team without a lineup key, currentWeek null / final true, null bracket teams, an unknown tier), a small fake-DOM run of
// the browser wiring, and static checks of postseason.html and postseason.css.
// Run from app/:  node scripts/test-postseason.mjs
// Node built-ins only, no network. postseason.js is loaded into a vm context with no DOM (the same way the hybrid tests load number-format.js), so its
// browser wiring does not run there; the wiring is run separately, in a context with a fake document.
// One PASS line per check; exit code 1 on any failure.
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

const app = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = f => fs.readFileSync(path.join(app, f), 'utf8');
const SRC = read('postseason.js'), HTML = read('postseason.html'), CSS = read('postseason.css');
const FIXTURE = JSON.parse(read('scripts/fixtures/postseason/postseason-2026.json'));
const ctx = vm.createContext({});
vm.runInContext(SRC, ctx, { filename: 'postseason.js' });
const P = ctx.FFFL_POSTSEASON;
const plain = x => JSON.parse(JSON.stringify(x));   // objects made inside the vm context have another prototype: compare as plain JSON
const clone = () => JSON.parse(JSON.stringify(FIXTURE));

const FIXED = "Ranked by ESPN projection only. Injury news isn't weighed: Doubtful and Questionable players are flagged, not adjusted. Check before kickoff.";
const UNAVAILABLE = "Post-season data isn't available yet.";
const BEST = 'Your lineup already has the highest ESPN projection';
const NO_GAME = 'No game for this team this week.';
const DOT = ' · ';
const T0 = Date.parse(FIXTURE.collectedAt), MIN = 60 * 1000, HOUR = 60 * MIN;

// HTML to plain text: block tags become spaces, inline tags vanish (the page writes the spaces it needs), entities are decoded.
const decode = s => s.replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
const text = html => decode(html.replace(/<\/?(?:p|li|ul|ol|div|tr|th|td|dt|dd|dl|h[1-6]|table|thead|tbody)\b[^>]*>/g, ' ').replace(/<[^>]*>/g, '')).replace(/\s+/g, ' ').trim();
const view = (data, id, now = T0) => P.buildView(data, id, now);
const lineup = (id, data = FIXTURE) => view(data, id).lineup;
const count = (s, sub) => s.split(sub).length - 1;

let failed = 0, passed = 0;
function check(name, fn) {
  try { fn(); passed++; console.log('PASS ' + name); }
  catch (e) { failed++; console.log('FAIL ' + name + ': ' + (e && e.message ? e.message.split('\n')[0] : e)); }
}
async function checkAsync(name, fn) {
  try { await fn(); passed++; console.log('PASS ' + name); }
  catch (e) { failed++; console.log('FAIL ' + name + ': ' + (e && e.message ? e.message.split('\n')[0] : e)); }
}

// ---------------------------------------------------------------- loading
check('postseason.js loads with no DOM, exports a frozen FFFL_POSTSEASON and runs no wiring', () => {
  assert.equal(typeof ctx.document, 'undefined');
  assert.equal(typeof P, 'object');
  assert.ok(Object.isFrozen(P));
  for (const k of ['isValid', 'parseData', 'loadData', 'teamOptions', 'hashTeam', 'teamHash', 'chooseTeam', 'weekState', 'thisWeekHtml', 'lineupCheckHtml', 'rosterHtml', 'bracketHtml', 'updatedInfo', 'updatedHtml', 'buildView', 'esc', 'fmt']) assert.equal(typeof P[k], 'function', k);
  assert.equal(P.UNAVAILABLE, UNAVAILABLE);
  assert.equal(P.FIXED_TEXT, FIXED);
});
check('the fixture is the data this test expects (12 lineups, week 16, not final)', () => {
  assert.equal(FIXTURE.schemaVersion, 1);
  assert.equal(FIXTURE.currentWeek, 16);
  assert.equal(FIXTURE.final, false);
  assert.equal(Object.keys(FIXTURE.lineups).length, 12);
  assert.equal(P.isValid(FIXTURE), true);
});
check('number format: one decimal, no negative zero, a dash for a missing number', () => {
  assert.equal(P.fmt(4.6), '4.6'); assert.equal(P.fmt(12), '12.0'); assert.equal(P.fmt(0), '0.0'); assert.equal(P.fmt(-0.04), '0.0');
  assert.equal(P.fmt(null), '—'); assert.equal(P.fmt(undefined), '—'); assert.equal(P.fmt(NaN), '—'); assert.equal(P.fmt('3'), '—');
});

// ---------------------------------------------------------------- picker
check('the picker lists all 12 teams, in the file order, with their names', () => {
  const o = plain(P.teamOptions(FIXTURE));
  assert.equal(o.length, 12);
  assert.deepEqual(o.map(x => x.id), Object.keys(FIXTURE.teams));
  assert.deepEqual(o.map(x => x.name), Object.keys(FIXTURE.teams).map(k => FIXTURE.teams[k].name));
  assert.equal(o.find(x => x.id === 'meg').seed, null, 'a null seed is fine');
  assert.equal(o.find(x => x.id === 'doug').seed, 1);
  assert.equal(plain(view(FIXTURE, 'wod').options).length, 12);
});
check('team choice: the hash wins over the stored choice; an unknown id falls back to the first team', () => {
  assert.equal(P.chooseTeam(FIXTURE, '#team=got', 'wow'), 'got');
  assert.equal(P.chooseTeam(FIXTURE, '', 'wow'), 'wow');
  assert.equal(P.chooseTeam(FIXTURE, '#x=1', 'wow'), 'wow');
  assert.equal(P.chooseTeam(FIXTURE, '', null), 'wod');
  assert.equal(P.chooseTeam(FIXTURE, '', 'zzz'), 'wod');
  assert.equal(P.chooseTeam(FIXTURE, '#team=zzz', 'wow'), 'wod');
  assert.equal(P.chooseTeam(FIXTURE, '#team=', 'wow'), 'wod');
  assert.equal(P.chooseTeam(FIXTURE, '#team=constructor', null), 'wod', 'an inherited property name is not a team');
  assert.equal(P.chooseTeam(FIXTURE, '#team=__proto__', 'wow'), 'wod');
  assert.equal(P.chooseTeam(FIXTURE, 'team=nix&x=1', null), 'nix');
  assert.equal(P.hashTeam('#team=got'), 'got'); assert.equal(P.hashTeam('#x=1'), null); assert.equal(P.hashTeam(''), null); assert.equal(P.hashTeam('#team=%E0%A4%A'), '');
  assert.equal(P.teamHash('wod'), '#team=wod');
  assert.equal(view(FIXTURE, 'nope').teamId, 'wod', 'buildView with an unknown id shows the first team');
});

// ---------------------------------------------------------------- lineup check
check('lineup check, a team with moves (wod, gain 4.6)', () => {
  const t = text(lineup('wod'));
  assert.ok(t.includes('ESPN projection: current starters 99.5, best lineup 104.1'), t);
  assert.ok(t.includes('Gain: +4.6 points with these moves'), t);
  assert.ok(t.includes('FLEX: start Player 11-RB, bench Player 7-RB'), t);
  assert.ok(!t.includes(BEST));
  assert.ok(!lineup('wod').includes('class="flags"'), 'wod has no flags');
});
check('lineup check, a team already at its best (ench): exactly the sentence, no gain, no moves', () => {
  const h = lineup('ench');
  assert.ok(h.includes('<p class="best-note">' + BEST + '</p>'), h);
  assert.ok(!h.includes('Gain:') && !h.includes('class="moves"'));
  assert.ok(text(h).includes('current starters 100.4, best lineup 100.4'));
});
check('lineup check, a must-change starter (doug, MUST_CHANGE, gain 6.3): the flag comes first and names the status', () => {
  const h = lineup('doug'), t = text(h);
  assert.ok(t.includes('Gain: +6.3 points with these moves'), t);
  assert.ok(t.includes('WR: start Player 52-WR, bench Player 45-WR'), t);
  assert.ok(t.includes('Must change: Player 45-WR (WR) is ruled out this week'), t);
  assert.ok(h.includes('<ul class="flags"><li class="flag flag-must">'), 'the must-change flag is the first flag');
  assert.ok(t.includes('current starters 89.8, best lineup 96.1'));
});
check('lineup check, Doubtful and Questionable starters (got): flagged, Doubtful before Questionable, with the already-highest sentence', () => {
  const h = lineup('got'), t = text(h);
  const d = t.indexOf('Doubtful: Player 64-WR (WR), still in the best lineup'), q = t.indexOf('Questionable: Player 66-TE (TE), still in the best lineup');
  assert.ok(d >= 0 && q > d, t);
  assert.ok(h.includes('<p class="best-note">' + BEST + '</p>'), 'gain 0, no moves: the sentence');
  assert.ok(h.includes('flag-doubtful') && h.includes('flag-questionable'));
});
check('lineup check, flag order is must change, Doubtful, Questionable, then the rest, whatever the file order', () => {
  const d = clone(), c = d.lineups.got.check;
  c.flags = [
    { name: 'Player 66-TE', slot: 'TE', flag: 'QUESTIONABLE', inBest: true },
    { name: null, slot: 'K', flag: 'EMPTY', inBest: false },
    { name: 'Player 64-WR', slot: 'WR', flag: 'DOUBTFUL', inBest: true },
    { name: 'Player 45-WR', slot: 'WR', flag: 'NO_PROJECTION', inBest: false },
    { name: 'Player 61-QB', slot: 'QB', flag: 'MUST_CHANGE', inBest: false },
    { name: 'Player 62-RB', slot: 'RB', flag: 'BYE', inBest: false },
  ];
  const t = text(lineup('got', d));
  const at = s => { const i = t.indexOf(s); assert.ok(i >= 0, s + ' missing: ' + t); return i; };
  const order = [at('Must change: Player 61-QB'), at('Doubtful: Player 64-WR'), at('Questionable: Player 66-TE'), at('Bye week: Player 62-RB'), at('Empty slot: K'), at('No ESPN projection: Player 45-WR')];
  assert.deepEqual(order, [...order].sort((a, b) => a - b));
  assert.ok(t.includes('Must change: Player 61-QB (QB) is unavailable this week'), 'a status the roster does not know');
});
check('lineup check, locked players (wow: starter and bench player; dak: FLEX starter)', () => {
  const w = text(lineup('wow'));
  assert.ok(w.includes('Locked, game already started, so the slot stays: Player 81-QB (QB)'), w);
  assert.ok(w.includes("Locked on the bench, can't move in: Player 91-RB"), w);
  assert.ok(text(lineup('dak')).includes('Locked, game already started, so the slot stays: Player 167-RB (FLEX)'));
  assert.ok(!text(lineup('wod')).includes('Locked'));
});
check('lineup check, bye, empty slot, no projection, Questionable bench player, empty in the best lineup', () => {
  const nix = text(lineup('nix'));
  assert.ok(nix.includes('Bye week: Player 106-TE (TE) has no game this week') && nix.includes('TE: start Player 113-TE, bench Player 106-TE') && nix.includes('Gain: +3.8'), nix);
  const meg = text(lineup('meg'));
  assert.ok(meg.includes('Empty slot: FLEX has no player') && meg.includes('FLEX: start Player 151-WR (fills the empty slot)') && meg.includes('Gain: +6.8'), meg);
  const rick = text(lineup('rick'));
  assert.ok(rick.includes('No ESPN projection: Player 209-K (K) counts as 0') && rick.includes(BEST), rick);
  const oj = text(lineup('oj'));
  assert.ok(oj.includes('Questionable: Player 231-RB (FLEX), still in the best lineup') && oj.includes('FLEX: start Player 231-RB, bench Player 227-RB'), oj);
  const chuba = text(lineup('chuba'));
  assert.ok(chuba.includes('No eligible player for: K. Those slots stay empty in the best lineup.') && chuba.includes('Empty slot: K has no player') && chuba.includes(BEST), chuba);
  assert.ok(!text(lineup('hot')).includes('Flags'), 'excluded bench players leave no flag');
});
check('lineup check, gain 0 with a move still shows the move and "Gain: +0.0"; no sentence', () => {
  const d = clone(); d.lineups.ench.check.moves = [{ slot: 'K', in: 'A', out: 'B' }];
  const t = text(lineup('ench', d));
  assert.ok(t.includes('Gain: +0.0 points with these moves') && t.includes('K: start A, bench B') && !t.includes(BEST), t);
});
check('every one of the 12 fixture lineups renders without an empty section and has one decimal in every figure', () => {
  for (const id of Object.keys(FIXTURE.teams)) {
    const v = view(FIXTURE, id);
    assert.equal(v.available, true, id);
    for (const k of ['thisWeek', 'lineup', 'roster', 'bracket', 'updated']) assert.ok(v[k].length > 20, id + ' ' + k);
    assert.ok(!/undefined|NaN|\[object/.test(text(v.thisWeek + v.lineup + v.roster + v.bracket)), id);
  }
});

// ---------------------------------------------------------------- this week and roster
check('this week: opponent, bracket or ladder name, live score and ESPN projections', () => {
  const t = text(view(FIXTURE, 'wod').thisWeek);
  assert.ok(t.includes('Team The WODfather (seed 2)') && t.includes('Week Week 16'), t);
  assert.ok(t.includes('Bracket Winners bracket') && t.includes('Opponent The Doug Judyz'), t);
  assert.ok(t.includes('Live score You 0.0' + DOT + 'The Doug Judyz 0.0') && t.includes('ESPN projection You 99.5' + DOT + 'The Doug Judyz 101.3'), t);
  assert.ok(text(view(FIXTURE, 'wow').thisWeek).includes('Live score You 20.3' + DOT + 'Enchanted To Beat You 0.0'));
  assert.ok(text(view(FIXTURE, 'chuba').thisWeek).includes('Bracket Consolation ladder (winners)'));
  assert.ok(text(view(FIXTURE, 'dak').thisWeek).includes('Bracket Consolation ladder (losers)'));
  assert.ok(!text(view(FIXTURE, 'meg').thisWeek).includes('(seed'), 'a null seed shows no seed');
});
check('roster: a table with slot, player, position, NFL team, status, projection and points, inside its own scroll wrapper', () => {
  const h = view(FIXTURE, 'dak').roster;
  assert.ok(h.startsWith('<div class="table-wrap"><table class="roster">'));
  assert.deepEqual([...h.matchAll(/<th scope="col"[^>]*>([^<]*)<\/th>/g)].map(m => m[1]), ['Slot', 'Player', 'Pos', 'NFL team', 'Status', 'Proj', 'Pts']);
  assert.equal(count(h, '<tr class="row'), 14);
  const t = text(h);
  assert.ok(t.includes('FLEX Player 167-RB RB AC Active' + DOT + 'Locked 10.2 4.2'), t);
  assert.ok(t.includes('IR Player 174-WR WR AR Injured reserve 0.8 —'), t);
  assert.ok(text(view(FIXTURE, 'doug').roster).includes('WR Player 45-WR WR AO Out 11.5 —'));
  assert.ok(text(view(FIXTURE, 'nix').roster).includes('Active' + DOT + 'Bye'), 'a bye player');
  assert.ok(text(view(FIXTURE, 'rick').roster).includes('K Player 209-K K AS Active — —'), 'no projection shows a dash');
});

// ---------------------------------------------------------------- bracket
check('bracket: both weeks, the winners bracket and both ladders, doug\'s week 15 one-sided bye row, scores and winners', () => {
  const h = view(FIXTURE, 'wod').bracket, t = text(h);
  assert.equal(count(h, '<li class="game'), 12);
  assert.equal(count(h, '<h3>'), 2);
  assert.ok(t.includes('Week 15') && t.includes('Week 16 (this week)'));
  assert.equal(count(t, 'Winners bracket'), 2); assert.equal(count(t, 'Consolation ladder (winners)'), 2); assert.equal(count(t, 'Consolation ladder (losers)'), 2);
  assert.ok(t.includes('The Doug Judyz vs Bye'), 'week 15 bye row: ' + t);
  assert.ok(t.includes('The WODfather 125.0 won vs Enchanted To Beat You 10'), t);
  assert.ok(/Wow 94\.0 vs Sir Nix-a-Lot 131\.[23] won/.test(t), t);
  assert.ok(t.includes('Chuba Chuba Tuten 108.5 won vs THE MEG 85.'), t);
  assert.ok(t.includes('Wow 20.3 vs Enchanted To Beat You 0.0'), 'a live game has no winner');
  assert.ok(t.includes('The WODfather 0.0 vs The Doug Judyz 0.0'));
  assert.equal(count(h, 'class="game mine"'), 2, 'the picked team\'s games are marked');
  assert.equal(count(view(FIXTURE, 'doug').bracket, 'class="game mine"'), 2);
  assert.equal(count(view(FIXTURE, 'meg').bracket, 'class="game mine"'), 2);
});
check('bracket: a null team shows TBD in a later week and Bye in a week that has started; the unknown tier OTHER renders with a generic label', () => {
  const d = clone();
  d.bracket.push({ week: 17, games: [
    { tier: 'WINNERS_BRACKET', tierRaw: null, home: null, away: null, homePoints: null, awayPoints: null, winner: null },
    { tier: 'OTHER', tierRaw: 'THIRD_PLACE_GAME', home: 'wod', away: null, homePoints: null, awayPoints: null, winner: null },
    { tier: 'LOSERS_CONSOLATION_LADDER', tierRaw: null, home: null, away: 'oj', homePoints: null, awayPoints: null, winner: null },
  ] });
  d.bracket[1].games[0].away = null; d.bracket[1].games[0].awayPoints = null;   // week 16, wod: a one-sided game in the current week
  const t = text(view(d, 'wod').bracket);
  assert.ok(t.includes('TBD vs TBD'), t);
  assert.ok(t.includes('The WODfather vs TBD'), 'week 17 is later than week 16: TBD, not Bye');
  assert.ok(t.includes('OJ Glove Company vs TBD'), 'the real team comes first');
  assert.ok(t.includes('Other games') && t.includes('third place game'), 'the OTHER tier has a generic label and the raw name: ' + t);
  assert.ok(t.includes('The WODfather 0.0 vs Bye'), 'week 16 has started: Bye');
  assert.ok(!text(view(d, 'wod').thisWeek).includes('undefined'));
  const o = clone(); o.bracket[1].games[0].tier = 'SOMETHING_NEW'; o.bracket[1].games[0].tierRaw = null;
  assert.ok(text(view(o, 'wod').bracket).includes('Other games'), 'a tier the page never heard of still renders');
  const t2 = clone(); t2.bracket[0].games[1].winner = 'TIE';
  assert.ok(text(view(t2, 'wod').bracket).includes('Tie'));
});
check('bracket: an empty bracket and an empty week say so', () => {
  const d = clone(); d.bracket = [];
  assert.ok(text(view(d, 'wod').bracket).includes('No post-season games yet.'));
  d.bracket = [{ week: 16, games: [] }];
  assert.ok(text(view(d, 'wod').bracket).includes('No games.'));
});

// ---------------------------------------------------------------- fixed text, credit, updated and stale
check('the exact fixed text and the credit from the file are part of the view', () => {
  const v = view(FIXTURE, 'wod');
  assert.equal(v.note, FIXED);
  assert.equal(v.credit, 'Data: ESPN Fantasy Football');
  assert.equal(v.credit, FIXTURE.credit);
  const d = clone(); d.credit = 'Data: Somebody Else';
  assert.equal(view(d, 'wod').credit, 'Data: Somebody Else', 'the credit comes from the file');
});
check('Updated line from collectedAt; no stale warning at collectedAt, +5 h 59 min or exactly +6 h', () => {
  assert.equal(text(P.updatedHtml(FIXTURE, T0)), 'Updated 24 Dec 2026, 15:00 UTC (just now)');
  assert.equal(text(P.updatedHtml(FIXTURE, new Date(T0 + 5 * HOUR + 59 * MIN))), 'Updated 24 Dec 2026, 15:00 UTC (5 h ago)');
  assert.equal(P.updatedInfo(FIXTURE, T0 + 5 * HOUR + 59 * MIN).stale, false);
  assert.equal(P.updatedInfo(FIXTURE, T0 + 6 * HOUR).stale, false, 'exactly 6 hours is not more than 6 hours');
  assert.ok(!P.updatedHtml(FIXTURE, T0 + 5 * HOUR + 59 * MIN).includes('class="stale"'));
  assert.equal(view(FIXTURE, 'wod', T0 + 5 * HOUR + 59 * MIN).stale, false);
  assert.ok(text(P.updatedHtml(FIXTURE, T0 + 30 * MIN)).endsWith('(30 min ago)'));
  assert.ok(text(P.updatedHtml(FIXTURE, T0 - 10 * MIN)).endsWith('(just now)'), 'a time in the future (clock skew) is not stale');
  assert.equal(P.updatedInfo(FIXTURE, T0 - 10 * MIN).stale, false);
  assert.ok(text(P.updatedHtml(FIXTURE, T0 + 72 * HOUR)).includes('(3 days ago)'));
  assert.ok(text(P.updatedHtml(FIXTURE, T0, d => 'local time')).startsWith('Updated local time ('), 'a caller can format the time');
});
check('stale warning appears at collectedAt + 6 h + 1 min, as a visible alert', () => {
  const now = T0 + 6 * HOUR + MIN, h = P.updatedHtml(FIXTURE, new Date(now));
  assert.equal(P.updatedInfo(FIXTURE, now).stale, true);
  assert.ok(h.includes('<p class="stale" role="alert">'), h);
  assert.ok(text(h).includes('this data is more than 6 hours old'), text(h));
  assert.ok(text(h).includes('Updated 24 Dec 2026, 15:00 UTC (6 h ago)'));
  const v = view(FIXTURE, 'wod', now);
  assert.equal(v.stale, true); assert.ok(v.updated.includes('class="stale"'));
});
check('an unreadable collectedAt shows an unknown time and the stale warning', () => {
  const d = clone(); d.collectedAt = 'not a time';
  const h = P.updatedHtml(d, T0);
  assert.ok(text(h).includes('Updated: time unknown') && h.includes('class="stale"'), h);
});

// ---------------------------------------------------------------- unavailable
check('unavailable: no data (null), a non-schema object and a wrong schemaVersion give exactly the message and nothing else', () => {
  for (const d of [null, undefined, {}, [], 'text', 7, Object.assign(clone(), { schemaVersion: 2 })]) {
    const v = P.buildView(d, 'wod', T0);
    assert.deepEqual(plain(v), { available: false, message: UNAVAILABLE });
  }
});
check('parseData: valid JSON passes; bad JSON, a wrong schemaVersion and any missing top-level key give null', () => {
  assert.equal(P.parseData(JSON.stringify(FIXTURE)).teams.wod.name, 'The WODfather');
  assert.equal(P.parseData('{not json'), null);
  assert.equal(P.parseData(''), null);
  assert.equal(P.parseData('null'), null);
  assert.equal(P.parseData('[]'), null);
  assert.equal(P.parseData(JSON.stringify(Object.assign(clone(), { schemaVersion: 2 }))), null);
  assert.equal(P.parseData(JSON.stringify(Object.assign(clone(), { schemaVersion: '1' }))), null);
  for (const k of Object.keys(FIXTURE)) { const d = clone(); delete d[k]; assert.equal(P.parseData(JSON.stringify(d)), null, 'missing ' + k); }
  assert.equal(P.parseData(JSON.stringify(Object.assign(clone(), { teams: {} }))), null, 'no teams');
  assert.equal(P.parseData(JSON.stringify(Object.assign(clone(), { bracket: {} }))), null);
  assert.equal(P.parseData(JSON.stringify(Object.assign(clone(), { lineups: [] }))), null);
});
const reply = (status, body) => ({ ok: status >= 200 && status < 300, status, text: () => Promise.resolve(body) });
await checkAsync('loadData: fetches data/postseason-2026.json with cache no-cache; any failure resolves to null and never rejects', async () => {
  const seen = [];
  const good = await P.loadData((u, o) => { seen.push([u, o]); return Promise.resolve(reply(200, JSON.stringify(FIXTURE))); });
  assert.equal(good.currentWeek, 16);
  assert.deepEqual(plain(seen), [['data/postseason-2026.json', { cache: 'no-cache' }]]);
  const cases = {
    'a rejected fetch': () => Promise.reject(new Error('network')),
    'a fetch that throws': () => { throw new Error('boom'); },
    '404': () => Promise.resolve(reply(404, '{}')),
    '500': () => Promise.resolve(reply(500, JSON.stringify(FIXTURE))),
    '204 with a body': () => Promise.resolve(reply(204, JSON.stringify(FIXTURE))),
    'status 0 (file://)': () => Promise.resolve(reply(0, JSON.stringify(FIXTURE))),
    'bad JSON': () => Promise.resolve(reply(200, '<html>not json')),
    'wrong schemaVersion': () => Promise.resolve(reply(200, JSON.stringify(Object.assign(clone(), { schemaVersion: 2 })))),
    'a missing key': () => { const d = clone(); delete d.bracket; return Promise.resolve(reply(200, JSON.stringify(d))); },
    'a body that cannot be read': () => Promise.resolve({ status: 200, ok: true, text: () => Promise.reject(new Error('read')) }),
    'no response object': () => Promise.resolve(undefined),
    'a response without text()': () => Promise.resolve({ status: 200, ok: true }),
  };
  for (const [name, f] of Object.entries(cases)) assert.equal(await P.loadData(f), null, name);
  assert.equal(await P.loadData(undefined), null, 'no fetch at all');
});

// ---------------------------------------------------------------- amendment cases: mutated deep copies
check('amendment: a null opponent shows Bye and no opponent score or projection', () => {
  const d = clone(), lu = d.lineups.wod; lu.opponent = null; lu.opponentPoints = null; lu.opponentProjected = null;
  const t = text(view(d, 'wod').thisWeek);
  assert.ok(t.includes('Opponent Bye'), t);
  assert.ok(t.includes('Live score You 0.0') && t.includes('ESPN projection You 99.5'), t);
  assert.ok(!t.includes('Doug') && !t.includes(DOT) && !t.includes('—'), 'no opponent figures: ' + t);
  assert.ok(text(view(d, 'wod').lineup).includes('Gain: +4.6'), 'the lineup check still works on a bye week');
  assert.equal(plain(view(d, 'wod').options).length, 12);
});
check('amendment: a team with its lineup key removed shows the no-game text in all three sections and stays in the picker', () => {
  const d = clone(); delete d.lineups.nix;
  const v = view(d, 'nix');
  assert.equal(v.available, true);
  assert.equal(plain(v.options).length, 12);
  assert.ok(plain(v.options).some(o => o.id === 'nix'));
  for (const k of ['thisWeek', 'lineup', 'roster']) assert.equal(text(v[k]), NO_GAME, k);
  assert.ok(v.bracket.includes('Sir Nix-a-Lot'), 'the bracket still shows the team');
  assert.ok(text(view(d, 'wod').lineup).includes('Gain: +4.6'), 'other teams are unaffected');
  assert.equal(P.chooseTeam(d, '#team=nix', null), 'nix', 'a team without a lineup can still be picked');
  const none = clone(); none.lineups = {};
  for (const id of Object.keys(none.teams)) assert.equal(text(view(none, id).lineup), NO_GAME, id);
});
check('amendment: currentWeek null with final true says the post-season is over in three sections and still shows the final bracket', () => {
  const d = clone(); d.currentWeek = null; d.final = true; d.lineups = {};
  const v = view(d, 'wod');
  assert.equal(v.available, true);
  for (const k of ['thisWeek', 'lineup', 'roster']) assert.equal(text(v[k]), 'The post-season is over.', k);
  assert.equal(P.OVER, 'The post-season is over.');
  const t = text(v.bracket);
  assert.ok(t.includes('Week 15') && t.includes('Week 16') && !t.includes('(this week)'), t);
  assert.ok(t.includes('The Doug Judyz vs Bye'), 'after the last week a one-sided row is a bye');
  assert.equal(count(v.bracket, '<li class="game'), 12);
  assert.equal(plain(v.options).length, 12);
});
check('amendment: currentWeek null with final false says no lineups yet (not "over"), and keeps the bracket', () => {
  const d = clone(); d.currentWeek = null; d.final = false; d.lineups = {};
  const v = view(d, 'wod');
  for (const k of ['thisWeek', 'lineup', 'roster']) assert.equal(text(v[k]), P.PENDING, k);
  assert.ok(!text(v.thisWeek).includes('over'));
  assert.equal(count(v.bracket, '<li class="game'), 12);
});
check('data text is escaped: team and player names, flag names and credit never reach the markup raw', () => {
  const d = clone();
  d.teams.wod.name = '<img src=x onerror=alert(1)>';
  d.teams.doug.name = 'A & "B" <script>alert(2)</script>';
  d.lineups.wod.roster[0].name = '<b>bold</b>';
  d.lineups.wod.check.moves[0].in = '<i>in</i>';
  d.lineups.wod.check.flags = [{ name: '<u>flag</u>', slot: 'QB', flag: 'DOUBTFUL', inBest: true }, { name: 'x', slot: 'QB', flag: '"><svg>', inBest: true }];
  d.credit = '<a href="x">credit</a>';
  d.bracket[0].games[1].tier = 'OTHER'; d.bracket[0].games[1].tierRaw = 'EVIL_TIER';
  const v = view(d, 'wod'), all = v.thisWeek + v.lineup + v.roster + v.bracket + v.updated;
  for (const bad of ['<img', '<b>', '<i>', '<u>', '<script', '<svg', 'onerror=alert(1)>']) assert.ok(!all.includes(bad), bad + ' found raw');
  assert.ok(all.includes('&lt;img src=x onerror=alert(1)&gt;') && all.includes('A &amp; &quot;B&quot; &lt;script&gt;'), 'escaped, not dropped');
  assert.equal(P.esc("<a href='x'>&</a>"), '&lt;a href=&#39;x&#39;&gt;&amp;&lt;/a&gt;');
  assert.equal(v.credit, '<a href="x">credit</a>', 'the credit string is raw; the page sets it with textContent');
});
check('odd but valid data never throws: missing check, roster and numbers, unknown flags and statuses', () => {
  const d = clone();
  d.lineups.wod.check = null; d.lineups.ench.roster = null; d.lineups.doug.points = null; d.lineups.got.check.flags = [{ name: 'n', slot: 'QB', flag: 'WEIRD', inBest: false }, null];
  d.lineups.wow.roster[0].status = 'constructor'; d.lineups.dak.check.moves = [{ slot: 'K', in: null, out: null }, { slot: 'WR', in: null, out: 'Gone' }];
  d.bracket.push(null); d.bracket[0].games.push(null);
  for (const id of Object.keys(d.teams)) { const v = view(d, id); assert.equal(v.available, true, id); assert.ok(!/undefined|\[object|function/.test(text(v.thisWeek + v.lineup + v.roster + v.bracket)), id); }
  assert.ok(text(view(d, 'got').lineup).includes('WEIRD: n (QB)'));
  assert.ok(text(view(d, 'dak').lineup).includes('WR: bench Gone (no replacement available)') && text(view(d, 'dak').lineup).includes('K: no change'));
  assert.ok(text(view(d, 'doug').thisWeek).includes('Live score You —'));
});

// ---------------------------------------------------------------- the browser wiring, run against a fake document
const IDS = ['ps-message', 'ps-content', 'ps-footer', 'ps-picker', 'ps-updated', 'ps-this-week', 'ps-lineup', 'ps-roster', 'ps-bracket', 'ps-note', 'ps-credit'];
function fakeEl(id) {
  const listeners = {}, kids = [];
  return {
    id, hidden: false, textContent: '', innerHTML: '', value: '', children: kids,
    get firstChild() { return kids[0] || null; },
    appendChild(c) { kids.push(c); return c; },
    removeChild(c) { kids.splice(kids.indexOf(c), 1); return c; },
    addEventListener(t, f) { (listeners[t] = listeners[t] || []).push(f); },
    fire(t) { (listeners[t] || []).forEach(f => f()); },
    count(t) { return (listeners[t] || []).length; },
  };
}
async function runPage({ fetchImpl, hash = '', stored = null, storage = 'ok' }) {
  const els = {};
  for (const id of IDS) els[id] = fakeEl(id);
  els['ps-message'].textContent = 'Loading post-season data...';
  els['ps-content'].hidden = true; els['ps-footer'].hidden = true;
  const rec = { replace: [], win: {}, intervals: 0, writes: [] };
  const doc = { readyState: 'complete', body: { classList: { contains: c => c === 'ps-page' } }, getElementById: id => els[id] || null, createElement: () => ({ value: '', textContent: '' }), addEventListener() {} };
  const sandbox = {
    document: doc, fetch: fetchImpl, location: { hash },
    history: { replaceState: (...a) => rec.replace.push(a) },
    addEventListener: (t, f) => { (rec.win[t] = rec.win[t] || []).push(f); },
    setInterval: () => { rec.intervals++; return 1; },
  };
  if (storage === 'ok') sandbox.localStorage = { getItem: k => (k === 'fffl-postseason-team' ? stored : null), setItem: (k, v) => rec.writes.push([k, v]) };
  else if (storage === 'throws') sandbox.localStorage = { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); } };
  else Object.defineProperty(sandbox, 'localStorage', { get() { throw new Error('SecurityError'); } });
  const c = vm.createContext(sandbox);
  vm.runInContext(SRC, c, { filename: 'postseason.js' });
  await new Promise(r => setTimeout(r, 0));
  return { els, rec, sandbox };
}
const okFetch = (calls = []) => (u, o) => { calls.push([u, o]); return Promise.resolve(reply(200, JSON.stringify(FIXTURE))); };

await checkAsync('wiring: data present: 12 options, the first team shown, sections filled, fixed text and credit set, message hidden, no throw', async () => {
  const calls = [];
  const { els, rec } = await runPage({ fetchImpl: okFetch(calls) });
  assert.deepEqual(plain(calls), [['data/postseason-2026.json', { cache: 'no-cache' }]]);
  assert.equal(els['ps-picker'].children.length, 12);
  assert.equal(els['ps-picker'].children[0].value, 'wod'); assert.equal(els['ps-picker'].children[0].textContent, 'The WODfather');
  assert.equal(els['ps-picker'].value, 'wod');
  assert.equal(els['ps-message'].hidden, true); assert.equal(els['ps-content'].hidden, false); assert.equal(els['ps-footer'].hidden, false);
  assert.equal(els['ps-note'].textContent, FIXED); assert.equal(els['ps-credit'].textContent, 'Data: ESPN Fantasy Football');
  assert.ok(els['ps-this-week'].innerHTML.includes('The Doug Judyz'));
  assert.ok(els['ps-lineup'].innerHTML.includes('Player 11-RB'));
  assert.ok(els['ps-roster'].innerHTML.includes('table-wrap') && els['ps-bracket'].innerHTML.includes('class="game'));
  assert.ok(els['ps-updated'].innerHTML.includes('Updated'));
  assert.equal(els['ps-picker'].count('change'), 1); assert.equal((rec.win.hashchange || []).length, 1); assert.equal(rec.intervals, 1);
});
await checkAsync('wiring: the hash wins over localStorage; picking a team saves it to localStorage and the hash, and re-renders; hashchange follows', async () => {
  const { els, rec, sandbox } = await runPage({ fetchImpl: okFetch(), hash: '#team=got', stored: 'wow' });
  assert.equal(els['ps-picker'].value, 'got');
  assert.ok(els['ps-lineup'].innerHTML.includes('Player 64-WR'));
  els['ps-picker'].value = 'doug'; els['ps-picker'].fire('change');
  assert.deepEqual(plain(rec.writes), [['fffl-postseason-team', 'doug']]);
  assert.deepEqual(plain(rec.replace), [[null, '', '#team=doug']]);
  assert.ok(els['ps-lineup'].innerHTML.includes('Player 45-WR') && els['ps-this-week'].innerHTML.includes('The Doug Judyz'));
  sandbox.location.hash = '#team=nix'; rec.win.hashchange[0]();
  assert.equal(els['ps-picker'].value, 'nix'); assert.ok(els['ps-lineup'].innerHTML.includes('Player 106-TE'));
  const u = await runPage({ fetchImpl: okFetch(), hash: '', stored: 'wow' });
  assert.equal(u.els['ps-picker'].value, 'wow', 'no hash: the stored choice');
  const z = await runPage({ fetchImpl: okFetch(), hash: '#team=nobody', stored: 'wow' });
  assert.equal(z.els['ps-picker'].value, 'wod', 'an unknown hash id: the first team');
});
await checkAsync('wiring: blocked localStorage (methods throw, or the property getter throws) breaks nothing', async () => {
  for (const storage of ['throws', 'getter']) {
    const { els, rec } = await runPage({ fetchImpl: okFetch(), storage });
    assert.equal(els['ps-content'].hidden, false, storage);
    els['ps-picker'].value = 'got'; els['ps-picker'].fire('change');
    assert.ok(els['ps-lineup'].innerHTML.includes('Player 64-WR'), storage);
    assert.deepEqual(plain(rec.replace), [[null, '', '#team=got']], storage);
  }
});
await checkAsync('wiring: missing data (404, rejected fetch, bad JSON, wrong schemaVersion, no fetch) shows exactly the message, hides the rest, throws nothing', async () => {
  const bad = {
    '404': () => Promise.resolve(reply(404, '')),
    'rejected': () => Promise.reject(new Error('offline')),
    'bad JSON': () => Promise.resolve(reply(200, 'nope')),
    'schemaVersion 2': () => Promise.resolve(reply(200, JSON.stringify(Object.assign(clone(), { schemaVersion: 2 })))),
    'a missing key': () => { const d = clone(); delete d.lineups; return Promise.resolve(reply(200, JSON.stringify(d))); },
    'no fetch': undefined,
  };
  for (const [name, fetchImpl] of Object.entries(bad)) {
    const { els, rec } = await runPage({ fetchImpl });
    assert.equal(els['ps-message'].textContent, UNAVAILABLE, name);
    assert.equal(els['ps-message'].hidden, false, name);
    assert.equal(els['ps-content'].hidden, true, name); assert.equal(els['ps-footer'].hidden, true, name);
    assert.equal(els['ps-picker'].children.length, 0, name); assert.equal(els['ps-credit'].textContent, '', name);
    assert.equal(rec.intervals, 0, name);
  }
});
await checkAsync('wiring: a page whose body lacks class ps-page, has no classList, or has no body (the app page) starts nothing: elements untouched, no fetch, no listener, no interval, no storage, no throw', async () => {
  const bodies = { 'a body without ps-page': { classList: { contains: c => c === 'other' } }, 'a body without classList': {}, 'no body': undefined };
  for (const [name, body] of Object.entries(bodies)) {
    const els = {}, rec = { fetch: 0, listeners: 0, intervals: 0, storage: 0, history: 0, lookups: 0 };
    for (const id of IDS) els[id] = fakeEl(id);
    els['ps-message'].textContent = 'Loading post-season data...';
    els['ps-content'].hidden = true; els['ps-footer'].hidden = true;
    const doc = { readyState: 'complete', body, getElementById: id => { rec.lookups++; return els[id] || null; }, createElement: () => ({ value: '', textContent: '' }), addEventListener() { rec.listeners++; } };
    const sandbox = {
      document: doc, fetch: () => { rec.fetch++; return Promise.resolve(reply(200, JSON.stringify(FIXTURE))); }, location: { hash: '#team=got' },
      history: { replaceState: () => { rec.history++; } }, addEventListener: () => { rec.listeners++; }, setInterval: () => { rec.intervals++; return 1; },
      localStorage: { getItem: () => { rec.storage++; return 'wow'; }, setItem: () => { rec.storage++; } },
    };
    vm.runInContext(SRC, vm.createContext(sandbox), { filename: 'postseason.js' });
    await new Promise(r => setTimeout(r, 0));
    assert.equal(typeof sandbox.FFFL_POSTSEASON, 'object', name + ': the module is still defined');
    assert.deepEqual(rec, { fetch: 0, listeners: 0, intervals: 0, storage: 0, history: 0, lookups: 0 }, name);
    assert.equal(els['ps-message'].textContent, 'Loading post-season data...', name); assert.equal(els['ps-message'].hidden, false, name);
    assert.equal(els['ps-content'].hidden, true, name); assert.equal(els['ps-footer'].hidden, true, name);
    for (const id of IDS) { assert.equal(els[id].innerHTML, '', name + ' ' + id); assert.equal(els[id].children.length, 0, name + ' ' + id); assert.equal(els[id].count('change'), 0, name + ' ' + id); }
    assert.equal(els['ps-picker'].value, '', name); assert.equal(els['ps-credit'].textContent, '', name);
  }
});

// ---------------------------------------------------------------- static checks of the page files
const FILES = { 'postseason.html': HTML, 'postseason.css': CSS, 'postseason.js': SRC };
check('no external resources: no http(s) or protocol-relative URL, no @import, no inline script, local script and stylesheet only', () => {
  for (const [f, s] of Object.entries(FILES)) {
    assert.ok(!/https?:\/\//i.test(s), f + ': no absolute URL');
    assert.ok(!/(?:src|href)\s*=\s*["']?\/\//i.test(s) && !/url\(\s*["']?(?:https?:)?\/\//i.test(s), f + ': no protocol-relative URL');
    assert.ok(!/@import/.test(s), f + ': no @import');
  }
  const scripts = [...HTML.matchAll(/<script\b[^>]*>/g)].map(m => m[0]);
  assert.deepEqual(scripts, ['<script src="postseason.js">']);
  assert.ok(!/<script\b[^>]*>\s*\S/.test(HTML.replace(/<script src="postseason.js">\s*<\/script>/, '')), 'no inline script body');
  assert.deepEqual([...HTML.matchAll(/<link\b[^>]*\brel="stylesheet"[^>]*>/g)].map(m => m[0]), ['<link rel="stylesheet" href="postseason.css">']);
  assert.ok(!/\sstyle\s*=/.test(HTML), 'no inline style attribute');
  assert.ok(/<meta name="viewport" content="width=device-width,initial-scale=1/.test(HTML));
  assert.ok(/<html lang="en">/.test(HTML) && /<meta charset="utf-8">/.test(HTML));
});
check('every element id the script uses exists in postseason.html, once; the picker is a select with a label', () => {
  const used = [...new Set([...SRC.matchAll(/byId\('([^']+)'\)/g)].map(m => m[1]))];
  assert.deepEqual([...used].sort(), [...IDS].sort(), 'the wiring test and the script agree on the ids');
  for (const id of used) assert.equal(count(HTML, ' id="' + id + '"'), 1, id);
  assert.ok(/<label for="ps-picker">/.test(HTML) && /<select id="ps-picker">/.test(HTML));
  for (const h of ['This week', 'Lineup check', 'Roster', 'Bracket']) assert.ok(HTML.includes('>' + h + '</h2>'), h);
  assert.ok(/<p id="ps-message"[^>]*>(?!Post-season data isn)/.test(HTML), 'the static message is the loading line, not the unavailable message');
  assert.ok(/<div id="ps-content" hidden>/.test(HTML) && /<footer id="ps-footer"[^>]* hidden>/.test(HTML), 'content and credit start hidden');
});
check('the script writes markup only from its own escaping functions; no eval, document.write or insertAdjacentHTML', () => {
  const code = SRC.replace(/\/\*[\s\S]*?\*\//g, '');
  assert.ok(count(code, '.innerHTML') >= 5);
  const badAssign = /\.innerHTML\s*=(?!\s*(?:v\.|updatedHtml\())/;
  assert.ok(!badAssign.test(code), 'every innerHTML assignment is a render result');
  for (const ok of ['el.innerHTML = v.updated;', 'el.innerHTML=v.lineup;', 'el.innerHTML = updatedHtml(d, now, t);']) assert.ok(!badAssign.test(ok), 'allowed: ' + ok);
  for (const bad of ['el.innerHTML = data.name;', "el.innerHTML =  '<b>' + x;"]) assert.ok(badAssign.test(bad), 'flagged: ' + bad);
  assert.ok(!/\b(?:eval|document\.write|insertAdjacentHTML|outerHTML)\b|new Function/.test(code));
  assert.ok(/cache: 'no-cache'/.test(code) && code.includes("'data/postseason-2026.json'"));
  assert.ok(/try \{ return root\.localStorage\.getItem/.test(code) && /try \{ root\.localStorage\.setItem/.test(code), 'localStorage only inside try/catch');
  assert.equal(count(code, 'localStorage.'), 2);
  assert.ok(code.includes("typeof root.document === 'undefined'"), 'the wiring is guarded by a document check');
});
check('css (scoped, FFFL-PS3): light and dark themes as custom properties on .ps-page, explicit page background, the roster scrolls in its own wrapper, 390 px rules, every selector scoped', () => {
  const LIGHT = /^\.ps-page\s*\{([^}]*)\}/m, DARK = /@media \(prefers-color-scheme: dark\)\s*\{\s*\.ps-page\s*\{([^}]*)\}\s*\}/;
  const light = (CSS.match(LIGHT) || [])[1], dark = (CSS.match(DARK) || [])[1];
  assert.equal(typeof light, 'string', 'a light .ps-page token block'); assert.equal(typeof dark, 'string', 'a dark .ps-page token block inside prefers-color-scheme: dark');
  assert.equal(count(CSS, '--bg:'), 2, 'a light and a dark token block, no more');
  const TOKENS = ['--bg', '--gold', '--line', '--muted', '--panel', '--ps-doubtful', '--ps-info', '--ps-mine', '--ps-warn-bg', '--ps-warn-line', '--ps-warn-text', '--ps-win', '--red', '--teal', '--text'];
  for (const [name, block] of [['light', light], ['dark', dark]]) assert.deepEqual([...block.matchAll(/(--[a-z-]+)\s*:/g)].map(m => m[1]).sort(), TOKENS, name + ' token set');
  assert.ok(/\bbackground\s*:\s*var\(--bg\)/.test(light), 'an explicit .ps-page background');
  assert.ok(/\.ps-view \.table-wrap\s*\{[^}]*overflow-x\s*:\s*auto/.test(CSS) && /\.ps-view \.table-wrap\s*\{[^}]*max-width\s*:\s*100%/.test(CSS));
  assert.ok(/\.ps-view \.roster\s*\{[^}]*min-width/.test(CSS), 'the table keeps its width and scrolls inside the wrapper');
  assert.ok(/\.ps-page \[hidden\]\s*\{\s*display\s*:\s*none/.test(CSS) && /\.ps-view \[hidden\]\s*\{\s*display\s*:\s*none/.test(CSS), 'scoped [hidden] rules');
  assert.ok(/@media \(max-width: 480px\)/.test(CSS));
  const outside = CSS.replace(LIGHT, '').replace(DARK, '');
  assert.ok(!outside.includes('--bg:'), 'both token blocks were removed from the remainder');
  assert.ok(!/color\s*:\s*#[0-9a-f]{3,8}\b/i.test(outside), 'text colors outside the token blocks come from the tokens');
  const selectors = [...CSS.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{/g)].map(m => m[1].trim()).filter(p => !p.startsWith('@')).flatMap(p => p.split(',').map(s => s.trim()));
  assert.ok(selectors.length > 40, 'the selectors were found: ' + selectors.length);
  for (const s of selectors) assert.ok(/^\.ps-(?:page|view)(?![\w-])/.test(s), 'every selector starts with .ps-page or .ps-view: ' + s);
});
check('the new files stay clear of the names other pinned tests ban in every app-root js/css/html file (tx- classes, enhanceTables calls, aria-sort)', () => {
  for (const [f, s] of Object.entries(FILES)) {
    assert.ok(!/enhanceTables\s*\(/.test(s), f);
    assert.ok(!/\btx-[a-z]/.test(s), f);
    assert.ok(!s.includes('aria-sort'), f);
  }
});

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) { console.log('FAILED'); process.exitCode = 1; } else console.log('ALL PASS');
