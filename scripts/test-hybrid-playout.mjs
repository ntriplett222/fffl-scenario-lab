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
check('a swing is rounded from the engine\'s own shares, not from a fraction of them', () => {
  // 20.5 rounds to 21%, but 100 * (1 - 79.5 / 100) is just under 20.5
  assert.equal(P.swingText({ share0: [79.5, 20.5], share: [68.5, 31.5] }, 1, 10000), '21% to 32%');
  const events = P.buildEvents(M).filter(e => e.t === 'play');
  events.forEach((e, n) => assert.deepEqual(e.share0, n ? events[n - 1].share : sim.winShare));
  // the biggest swings, the player of the game and the BIG SWING banner all use it
  assert.ok(source.includes('const pair = (s, e) => swingText(e, s, M.sim.runs);') && source.includes('swingText(ev, ev.s, M.sim.runs)'));
  assert.ok(!/chance\([^;]*wp0?\b/.test(source), 'a chance rounded from a fraction');
});
check('the status line\'s "needs" figure comes from the engine', () => {
  assert.ok(source.includes('F.toPass(E.sc[behind], E.sc[ld], left[ld].map(p => p.proj))'));
});
check('a finished week shows no injury labels; a week in play does', () => {
  const data = copy(FIXTURE);
  for (const w of [3, 16]) data.weeks[w].teams[X].lineup[0].status = 'QUESTIONABLE';
  assert.equal(data.weeks[3].phase, 'final');
  const past = P.buildModel(data, season, { ...sel, week: 3 }), now = P.buildModel(data, season, sel);
  assert.ok(!(P.lineupHtml(past, 0) + P.scorecardHtml(past, null)).includes('questionable'));
  assert.ok(P.lineupHtml(now, 0).includes('questionable') && P.scorecardHtml(now, null).includes('questionable'));
});
check('a week in play says that points already scored are not included, once a starter has points or is locked', () => {
  const data = copy(FIXTURE), line = /does not include points already scored this week/;
  for (const t of Object.values(data.weeks[16].teams)) for (const p of [...t.lineup, ...t.best]) { p.points = p.points === null ? null : 0; p.locked = false; }
  const shown = (change, week = 16) => {
    const d = copy(data); change(d.weeks[week].teams[Y].lineup[2]);
    return line.test(P.oddsHtml(P.buildModel(d, season, { ...sel, week })));
  };
  assert.equal(shown(() => {}), false, 'nothing played; 0 points is not played');
  assert.equal(shown(p => { p.points = 4.2; }), true, 'points');
  assert.equal(shown(p => { p.locked = true; }), true, 'locked');
  assert.equal(shown(p => { p.points = 4.2; p.locked = true; }, 3), false, 'a finished week');
  assert.match(P.howHtml(M), line);
});
check('the week and matchup are not stored, and stored ones are ignored; viewing choices are kept', () => {
  assert.deepEqual(P.storedPrefs({ week: 3, a: X, b: Y, kind: 'random', lineup: 'best', view: 'plain', still: true, speed: 2, skin: 'nord', sound: true, music: true }),
    { lineup: 'best', view: 'plain', still: true, speed: 2, skin: 'nord' });
  assert.deepEqual(P.storedPrefs(null), {});
  assert.ok(source.includes('Object.assign(P, storedPrefs(JSON.parse(') && source.includes('setItem(KEY, JSON.stringify(storedPrefs(P)))'));
  assert.equal((source.match(/localStorage\./g) || []).length, 2);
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

// WCAG 2 contrast. Each pair is a colour and the theme colours it is really drawn on (playout.css and the canvas in hybrid-playout.js).
const luminance = hex => {
  const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255).map(v => v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4);
  return .2126 * r + .7152 * g + .0722 * b;
};
const contrast = (a, b) => { const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x); return (hi + .05) / (lo + .05); };
function low(pairs, min, skins = Object.values(P.SKINS)) {
  const bad = [];
  for (const { name, c } of skins) for (const [fg, on] of pairs) for (const bg of on.split(' ')) {
    const front = fg.startsWith('#') ? fg : c[fg];
    assert.ok(/^#[0-9a-f]{6}$/.test(front) && /^#[0-9a-f]{6}$/.test(c[bg]), `${name}: ${fg} on ${bg}`);
    if (contrast(front, c[bg]) < min) bad.push(`${name}: ${fg} on ${bg} ${contrast(front, c[bg]).toFixed(2)}`);
  }
  return bad;
}
check('theme contrast: normal, faint, button, accent-button and warning text reach 4.5 to 1 in every theme', () => {
  assert.equal(Object.keys(P.SKINS).length, 12);
  assert.deepEqual(low([['ink', 'bg panel panel2 cur'], ['soft', 'bg panel panel2 cur'], ['onacc', 'acc'], ['warn', 'panel cur']], 4.5), []);
});
check('theme contrast: scoreboard, chart, bench and full-screen text reach 4.5 to 1 in every theme', () => {
  // the canvas's own fixed text colours (next to take a turn, at or over and under projection) are included
  assert.deepEqual(low([['sink', 'screen screen2 bench'], ['ssoft', 'screen screen2 bench'], ['smute', 'screen screen2 bench'], ['sacc', 'screen2'],
    ['#ffd23f', 'screen2 bench'], ['#9be564', 'screen2 bench'], ['#ff9a8a', 'screen2 bench']], 4.5), []);
  // in full screen the text outside the panels lies on screen2: dark themes keep their page colours, light themes switch to the scoreboard's
  assert.deepEqual(low([['ink', 'screen2'], ['soft', 'screen2']], 4.5, Object.values(P.SKINS).filter(s => !s.light)), []);
  assert.ok(css.includes('#watch.pw-lightskin .pw-fs>.pw-leadlab{color:var(--pw-sink)}') && css.includes('.pw-fs .pw-field{color:var(--pw-ssoft)}'));
  assert.ok(source.includes("box.classList.toggle('pw-lightskin', sk.light)"));
});
check('theme contrast: control borders and focus outlines reach 3 to 1 in every theme; the stylesheet\'s defaults are the default theme', () => {
  assert.deepEqual(low([['line', 'bg panel panel2 screen2'], ['acc', 'bg panel panel2 screen2']], 3), []);
  for (const [, key, value] of css.slice(0, css.indexOf('\n#watch{min-width')).matchAll(/--pw-(\w+):(#[0-9a-f]+)/g)) {
    const full = value.length === 4 ? '#' + [...value.slice(1)].map(x => x + x).join('') : value;
    assert.equal(full, P.SKINS.synthwave84.c[key], key);
  }
});

console.log(failed ? `${failed} failed, ${passed} passed` : `${passed} passed`);
process.exitCode = failed ? 1 : 0;
