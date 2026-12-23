// Card 45: the Watch a matchup view (hybrid-playout.js). Run from anywhere:  node scripts/test-hybrid-playout.mjs
// Uses the fixture lineups, never data/ (it changes during the day). Node built-ins only. One PASS line per check; exit code 1 on any failure.
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';

const app = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = f => fs.readFileSync(path.join(app, f), 'utf8');
for (const f of ['engine.js', 'number-format.js', 'hybrid-playout.js']) vm.runInThisContext(read(f), { filename: f });
const F = globalThis.FFFL, N = globalThis.FFFL_FORMAT, P = globalThis.FFFL_HYBRID_PLAYOUT;
const FIXTURE = JSON.parse(read('scripts/fixtures/lineups/lineups-2026.json'));
const source = read('hybrid-playout.js'), css = read('playout.css');

let failed = 0, passed = 0;
function check(name, fn) {
  try { fn(); passed++; console.log('PASS ' + name); }
  catch (e) { failed++; console.log('FAIL ' + name + ': ' + (e && e.message)); }
}
const copy = x => JSON.parse(JSON.stringify(x));
const texts = (html, attr) => [...html.matchAll(new RegExp(`data-${attr}="(\\d)">([^<]*)<`, 'g'))].map(m => m[2]);
const [X, Y] = Object.keys(FIXTURE.weeks[16].teams).sort();
const season = { teams: Object.keys(FIXTURE.weeks[16].teams).map(id => ({ id, name: 'Team ' + id })) };
const sel = { week: 16, a: X, b: Y, kind: 'typical', lineup: 'set' };
const M = P.buildModel(FIXTURE, season, sel);
const sim = F.simulateMatchup(FIXTURE, 16, X, Y);

check('numbers on screen: win shares, projected points and the run\'s totals are the engine\'s for the fixed seed', () => {
  const html = P.oddsHtml(M);
  assert.equal(M.sim.seed, sim.seed);
  assert.deepEqual(texts(html, 'share'), sim.winShare.map(x => N.chance(x, sim.runs)));
  assert.deepEqual(texts(html, 'projected'), sim.projected.map(x => N.score(x, 1)));
  const { run } = F.typicalRun(sim);
  assert.equal(M.run, run);
  assert.deepEqual(texts(P.scorecardHtml(M, null), 'total'), [0, 1].map(s => N.score(sim.totals[s][run], 1)));
});
check('playback events: every starter once, with the engine\'s points, running score, win chance and lead changes', () => {
  const events = P.buildEvents(M), plays = events.filter(e => e.t === 'play');
  const timeline = F.runTimeline(sim, M.run).filter(p => !sim.lineups[p.side][p.index].empty);
  assert.deepEqual(plays.map(e => [e.s, e.j, e.v, e.score, e.share, e.leadChange, e.need]),
    timeline.map(p => [p.side, p.index, p.points, p.score, p.winShare, p.leadChange, p.needs]));
  assert.equal(events[0].t, 'slot');
  assert.equal(events.at(-1).t, 'final');
  assert.deepEqual(plays.at(-1).score, M.totals);
});
check('run choice and optimal lineups come from the engine', () => {
  assert.equal(P.buildModel(FIXTURE, season, { ...sel, kind: 'underdog' }, { keep: M.sim }).run, F.underdogRun(sim).run);
  assert.equal(P.buildModel(FIXTURE, season, { ...sel, kind: 'random' }, { keep: M.sim, rng: F.rng(5) }).run, F.randomRun(sim, 5).run);
  const best = P.buildModel(FIXTURE, season, { ...sel, lineup: 'best' });
  assert.deepEqual(best.sim.projected, F.simulateMatchup(FIXTURE, 16, X, Y, { lineup: 'best' }).projected);
  assert.match(P.lineupNote(best), /^Optimal lineups/);
});
check('picker: the default week is the current one, else the latest; real matchups first; teams without one are listed and can be picked', () => {
  assert.equal(P.weekList(FIXTURE).initial, 16);
  assert.equal(P.weekList({ weeks: { 1: { phase: 'final' }, 2: { phase: 'final' } } }).initial, 2);
  const lineups = { weeks: { 4: { phase: 'current', teams: { a: { opponent: 'b' }, b: { opponent: 'a' }, c: { opponent: null }, d: {} } } } };
  assert.deepEqual(P.weekMatchups(lineups, 4), { games: [['a', 'b']], idle: ['c', 'd'] });
  assert.deepEqual(P.validSelection(lineups, {}, 'b'), { week: 4, a: 'b', b: 'a', kind: 'typical', lineup: 'set' });
  assert.deepEqual(P.validSelection(lineups, { a: 'c', b: 'd' }).a, 'c');
  assert.equal(P.validSelection(lineups, { week: 99, a: 'a', b: 'a' }).b, 'b');
});
check('a player with no projection counts as 0 and is labelled; an empty slot is labelled', () => {
  const data = copy(FIXTURE), lineup = data.weeks[16].teams[X].lineup;
  lineup[0].projection = null;
  Object.assign(lineup[1], { name: null, position: null, nflTeam: null, kickoff: null, projection: null, points: null });
  const m = P.buildModel(data, season, sel);
  assert.equal(m.players[0][0].points, 0);
  const html = P.lineupHtml(m, 0);
  assert.match(html, /no projection/);
  assert.match(html, /Empty slot/);
  assert.ok(!P.buildEvents(m).some(e => e.t === 'play' && e.s === 0 && e.j === 1), 'no play for an empty slot');
});
check('the decoration line is next to the action, finished weeks are called simulations, and "How this works" lists the spreads, seed and fallbacks', () => {
  assert.match(P.oddsHtml(M), /The football is decoration, and one run is not a forecast\./);
  const past = P.buildModel(FIXTURE, season, { ...sel, week: 3 });
  assert.match(P.oddsHtml(past), /not the real results/);
  const how = P.howHtml(M);
  for (const [position, s] of Object.entries(M.sim.spreads)) assert.ok(how.includes(`${position} ${Math.round(s.spread * 100)}%`), position);
  assert.ok(how.includes(String(sim.seed)) && how.includes('10,000'), 'seed and runs');
  assert.match(how, /What-If uses each team's past scores/);
  const bare = P.howHtml(P.buildModel({ weeks: { 16: FIXTURE.weeks[16] } }, season, sel));
  assert.match(bare, /\(fallback\)/);
});
check('every name is escaped', () => {
  const data = copy(FIXTURE), bad = '<img src=x onerror="a()">';
  data.weeks[16].teams[X].lineup[0].name = bad;
  data.weeks[16].teams[X].lineup[0].nflTeam = bad;
  data.credit = bad;
  const m = P.buildModel(data, { teams: [{ id: X, name: bad }, { id: Y, name: bad }] }, { ...sel, kind: 'underdog' });
  const html = P.oddsHtml(m) + P.lineupHtml(m, 0) + P.lineupHtml(m, 1) + P.slotsHtml(m, m.slots.map(() => true)) + P.scorecardHtml(m, { s: 0, j: 0 }) + P.howHtml(m);
  assert.ok(!html.includes('<img'), 'an unescaped name');
  assert.ok(html.includes('&lt;img'));
});
check('no outside requests, no NFL kits or jersey numbers, no pct() for a chance', () => {
  for (const [file, text] of [['hybrid-playout.js', source], ['playout.css', css]]) assert.ok(!/https?:|\/\/fonts\.|@import|url\(/.test(text.replace(/url\(#pw-sw[ab]\)/g, '')), file);
  assert.equal((source.match(/\bfetch\(/g) || []).length, 1, 'one request');
  assert.ok(source.includes("FILE = 'data/lineups-2026.json'") && source.includes('win.fetch(FILE'));
  assert.ok(!/NFLK|JERSEY|window\.claude|FFFL_FORMAT\.pct/.test(source));
});
check('a missing or unreadable lineup file has a plain notice', () => {
  assert.match(P.TEXT.missing, /have not been published/);
  assert.match(P.TEXT.unreadable, /could not be loaded\. Reload the page to try again\./);
  assert.ok(source.includes('r.status === 404') && source.includes('message(e && e.missing ? TEXT.missing : TEXT.unreadable)'));
});
check('sound and music start off, are not stored, and no AudioContext is made while both are off', () => {
  assert.ok(source.includes('let soundOn = false, musicOn = false;'));
  assert.ok(source.includes('if (!soundOn && !musicOn) return null;'));
  assert.equal((source.match(/new \(win\.AudioContext/g) || []).length, 1);
  assert.ok(!/P\.(sound|music)/.test(source), 'stored');
});
check('every style rule is scoped to the view', () => {
  const bare = css.replace(/\/\*[\s\S]*?\*\//g, '').replace(/@media[^{]*\{/g, '');
  const selectors = [...bare.matchAll(/([^{}]+)\{[^{}]*\}/g)].flatMap(m => m[1].split(',')).map(s => s.trim()).filter(Boolean);
  assert.ok(selectors.length > 50);
  assert.deepEqual(selectors.filter(s => !s.startsWith('#watch')), []);
});
check('page wiring: route, menu, script and style links, and both files in the published list', () => {
  const html = read('index.html'), js = read('hybrid-preview.js'), yml = read('.github/workflows/espn-publish.yml');
  assert.ok(html.includes('<link rel="stylesheet" href="playout.css">') && html.includes('<script src="hybrid-playout.js"></script>'));
  assert.ok(html.includes('<h1 class="pv-title">Watch a matchup</h1>') && html.includes('data-view="watch" href="index.html#watch">Watch</a>'));
  assert.ok(js.includes("watch: 'watch'") && js.includes('playout.leave()'), 'leaving the view stops it');
  const cp = yml.split('\n').find(l => /^\s*cp index\.html /.test(l)).split(/\s+/);
  assert.ok(cp.includes('hybrid-playout.js') && cp.includes('playout.css'));
});

console.log(failed ? `${failed} failed, ${passed} passed` : `${passed} passed`);
process.exitCode = failed ? 1 : 0;
