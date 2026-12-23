// FFFL-UI7a host test: UI handoff Phase 7, part a. Home designs 1-6 first; Playoffs and What-If designs 7-11 in the section at the end of this file.
//   1 hero band and no repeated destination in a Home phase (all four phases);   2 the merged "Playoff race" table (columns, seed order, cut after seed 7, "—" bye, no-odds state);
//   3 Regular Season: Gap, Win chance (read from the shared baseline's game for the focus team, computing and failed states, nothing started outside the phase, stale results dropped);
//   4 Roster depth (QB, K, D/ST counts from data/front-office.json, the no-data note);   5 the "More in Front Office" link list;   6 "Coming later" notes, no unavailable card on Home.
// The real source of hybrid-preview.js (state, el/add/a/pct, oddsFor/computeStandings and the panel builders through buildPhase) runs in a vm on a small fake DOM; hybrid-preview.css is checked as text.
// Run from app/:  node scripts/test-ui-phase7a.mjs
// Node built-ins only. One PASS line per check; exit code 1 on any failure. What needs a browser (heights, one-line fit, top alignment, the real forecast) is left to the operator (Z5).
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { resolveTokens } from './css-tokens.mjs';

const app = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = f => fs.readFileSync(path.join(app, f), 'utf8');

let failed = 0, passed = 0;
function check(name, fn) {
  try { fn(); passed++; console.log('PASS ' + name); }
  catch (e) { failed++; console.log('FAIL ' + name + ': ' + (e && e.message ? e.message.split('\n')[0] : e)); }
}

const js = read('hybrid-preview.js'), css = resolveTokens(read('hybrid-preview.css'));
const between = (a, b) => { const i = js.indexOf(a); assert.ok(i >= 0, 'found ' + a); const j = js.indexOf(b, i); assert.ok(j > i, 'found ' + b); return js.slice(i, j); };
const MINUS = '−';

// ---------------------------------------------------------------- a small fake DOM (what el(), add(), card(), table() and the builders use)
class N {
  constructor(tag) { this.tag = tag; this.className = ''; this.kids = []; this.parent = null; this.attrs = {}; this.style = {}; this._t = ''; }
  get firstChild() { return this.kids[0] || null; }
  get textContent() { return this.kids.length ? this.kids.map(k => k.textContent).join('') : this._t; }
  set textContent(v) { this._t = String(v); this.kids = []; }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  getAttribute(k) { return Object.prototype.hasOwnProperty.call(this.attrs, k) ? this.attrs[k] : null; }
  appendChild(c) { c.parent = this; this.kids.push(c); return c; }
  desc() { return this.kids.flatMap(k => [k, ...k.desc()]); }
  has(cls) { return this.className.split(' ').includes(cls); }
}
class T extends N { constructor(text) { super('#text'); this._t = String(text); } }
const doc = { createElement: tag => new N(tag), createTextNode: t => new T(t) };

// ---------------------------------------------------------------- fixtures
const ID = i => 't' + i, IDS = Array.from({ length: 12 }, (_, i) => ID(i + 1));
function mkSeason() {
  const teams = IDS.map((id, i) => ({ id, name: 'Team ' + (i + 1), division: i < 4 ? 'East' : i < 8 ? 'West' : 'North' }));
  const pair = (a, b, w) => ({ a: ID(a), b: ID(b), scoreA: 110 + a, scoreB: 90 - (w === 2 ? b : 0) });
  const w1 = [[1, 2], [3, 4], [5, 6], [7, 8], [9, 10], [11, 12]].map(([a, b]) => pair(a, b, 1));
  const w2 = [[1, 3], [2, 4], [5, 7], [6, 8], [9, 11], [10, 12]].map(([a, b]) => pair(a, b, 2));
  const w3 = [[1, 5], [3, 4], [2, 6], [7, 8], [9, 10], [11, 12]].map(([a, b]) => ({ a: ID(a), b: ID(b) }));
  return { teams, weeks: [{ week: 1, games: w1 }, { week: 2, games: w2 }, { week: 3, games: w3 }], completedWeek: 2, regularSeasonWeeks: 4, rules: { playoffTeams: 7, divisionChampionSeeds: 2 },
    projections: { week: 3, teams: { t3: { starter: 112.4 }, t4: { starter: 98.1 } } } };
}
// counts: 100%, 91.5%, ... 6.5% (team i has 20000 - 1700 i of 20000); byes: t1 30%, t2 0, t3 0.02%, t4-t11 0, t12 missing
function mkOdds(skipId) {
  const ids = IDS.filter(id => id !== skipId), idx = id => IDS.indexOf(id);
  return { ids, runs: 20000, at: 1, week: 2, kind: 'x', model: 'm', counts: ids.map(id => 20000 - 1700 * idx(id)), seeds: ids.map(id => id === 't1' ? [6000] : id === 't3' ? [4] : id === 't12' ? null : [0]) };
}
const DEPTH = (qb, k, ds) => [{ position: 'QB', weeksWithoutBackup: qb, weeksCovered: 13 }, { position: 'RB', weeksWithoutBackup: 0, weeksCovered: 13 }, { position: 'D/ST', weeksWithoutBackup: ds, weeksCovered: 13 }, { position: 'K', weeksWithoutBackup: k, weeksCovered: 13 }];
function mkFo() { return { completedWeek: 2, teams: { t3: { summary: { wins: 1, allPlayExpectedWins: 1.4, scheduleLuckWins: -0.4 }, assessment: { depth: DEPTH(0, 11, 9) } } } }; }

// the shared-baseline double: counts calls, caches by data object like hybrid-scenario.js, can fail
function mkScenario(games) {
  const S = { calls: { has: 0, shared: 0 }, cache: new Set(), fail: false, games,
    hasBaseline(input) { S.calls.has++; return !!input && S.cache.has(input.data); },
    sharedBaseline(input) { S.calls.shared++; if (S.fail) throw new Error('forecast failed'); S.cache.add(input.data); return { base: { games: S.games, runs: 20000, seed: 20261204 } }; } };
  return S;
}
const GAMES = [{ week: 3, a: 't1', b: 't5', pA: 70, pB: 30 }, { week: 3, a: 't3', b: 't4', pA: 61.3, pB: 38.4 }];

// the real source slices: state and routes, el/add/a/pct, parseOdds/oddsFor/computeStandings/recText, the panel builders through buildPhase
const SRC = [between('  var PHASES = ', '  function $(id)'), between('  function $(id)', '  function fmtShort'), between('  // Latest poll row', '  // ---- freshness'), between('  // ---- panel builders', '  function renderPhase()')].join('\n');
function mkEnv({ season = mkSeason(), odds = mkOdds(), fo = mkFo(), team = 't3', scenario = true, games = GAMES } = {}) {
  const timers = [], listeners = [];
  const ctx = vm.createContext({ document: doc, Node: N, setTimeout: (f, ms) => { timers.push({ f, ms }); return timers.length; },
    window: { addEventListener: (t, f) => listeners.push({ t, f }), removeEventListener: (t, f) => { const i = listeners.findIndex(x => x.t === t && x.f === f); if (i >= 0) listeners.splice(i, 1); } } });
  vm.runInContext(read('number-format.js'), ctx, { filename: 'number-format.js' });   // UI8c: the slice's pct() and recText() read FFFL_FORMAT
  vm.runInContext(SRC, ctx, { filename: 'hybrid-preview.js (Home slice)' });
  const S = scenario ? mkScenario(games) : null;
  if (S) ctx.FFFL_HYBRID_SCENARIO = S;
  ctx.st.season = season; ctx.st.standings = ctx.computeStandings(season); ctx.st.input = { data: season }; ctx.st.odds = odds; ctx.st.fo = fo; ctx.st.source = 'live';
  ctx.ui.team = team; ctx.ui.phase = 'season'; ctx.ui.view = 'home';
  const fire = () => timers.splice(0).forEach(t => t.f());
  return { ctx, S, timers, listeners, fire, build: ph => { ctx.ui.phase = ph; return ctx.buildPhase(ph); } };
}
const all = n => n.desc();
const hrefs = n => all(n).filter(x => x.tag === 'a').map(x => x.href);
const cardHrefs = n => all(n).filter(x => { if (x.tag !== 'a') return false; for (let q = x.parent; q; q = q.parent) if (q.has('home-questions')) return false; return true; }).map(x => x.href);   // UI10a: the question section is exempt from link-once
const titles = n => all(n).filter(x => x.tag === 'h2' && x.className === 'ribbon').map(x => x.textContent);
const cardOf = (n, title) => { const h = all(n).find(x => x.tag === 'h2' && x.textContent === title); assert.ok(h, 'card ' + title); return h.parent; };
const tiles = n => { const stats = all(n).find(x => x.tag === 'div' && x.has('mini-stats') && x.has('mini-4')); assert.ok(stats, 'the four-tile row'); return stats.kids.map(t => [t.kids[0].textContent, t.kids[1].textContent]); };
const raceTable = env => { const c = env.ctx.playoffRace(); const t = all(c).find(x => x.tag === 'table'); return { card: c, t, rows: all(t).filter(x => x.tag === 'tr' && x.parent.tag === 'tbody') }; };
const cell = (row, i) => row.kids[i].textContent;

// ================================================================ design 1: hero and destinations
const LK = L => ({
  playoffs: [L.overview, L.whatif, L.trends, L.seeding, L.standings, L.rankings, L.managers, L.office, L.leaderboard, L.awards],
  season: [L.schedule, L.team, L.rooting, L.lineups, L.trends, L.seeding, L.standings, L.rankings, L.managers, L.office, L.leaderboard, L.awards],
  draft: [L.draft, L.moves, L.managers, L.opportunity, L.office, L.leaderboard, L.awards],
  review: [L.office, L.luck, L.opportunity, L.lineups, L.managers] });
check('1: each phase links every destination (href) at most once across all cards, and exactly the planned set', () => {
  const env = mkEnv(), want = LK(env.ctx.L);
  for (const ph of ['playoffs', 'season', 'draft', 'review']) {
    const h = cardHrefs(env.build(ph));
    assert.equal(new Set(h).size, h.length, ph + ': no repeated href ' + h.join(' '));
    assert.deepEqual([...h].sort(), [...want[ph]].sort(), ph + ': the planned destinations');
  }
});
check('1: the same holds with no odds and no Front Office data (the cards keep their text, no link is added)', () => {
  const env = mkEnv({ odds: null, fo: null }), want = LK(env.ctx.L);
  for (const ph of ['playoffs', 'season', 'draft', 'review']) {
    const h = cardHrefs(env.build(ph));
    assert.equal(new Set(h).size, h.length, ph + ': no repeated href');
    assert.deepEqual([...h].sort(), [...want[ph]].sort(), ph + ': same destinations');
  }
});
check('1: the hero is the first child (a band above the grids) with eyebrow, H1, one one-line body paragraph and exactly two buttons, in every phase', () => {
  const env = mkEnv();
  for (const ph of ['playoffs', 'season', 'draft', 'review']) {
    const w = env.build(ph), h = w.kids[0];
    assert.ok(h.tag === 'section' && h.has('lead-card'), ph + ': the first child is the hero');
    assert.deepEqual(h.kids.map(k => k.tag + '.' + k.className), ['div.eyebrow', 'h1.', 'p.', 'p.season-pill', 'div.action-row'], ph);
    const body = h.kids[2].textContent;
    assert.ok(body.length > 20 && body.length <= 95 && !/\n/.test(body), ph + ': one short line (' + body.length + ' characters)');
    assert.equal(h.kids[4].kids.filter(k => k.tag === 'a').length, 2, ph + ': two buttons');
    assert.equal(w.kids.filter(k => k.has && k.has('lead-card')).length, 1, ph + ': one hero');
  }
});
check('1: Playoff Race drops the "What if…?" card and its sentence is the hero body; no Quick odds / Standings now card; the other phases have none of them either', () => {
  const env = mkEnv(), w = env.build('playoffs');
  assert.equal(w.kids[0].kids[2].textContent, 'Pick winners for the remaining games and see the bracket and your odds change.');
  for (const ph of ['playoffs', 'season', 'draft', 'review']) for (const t of titles(env.build(ph))) assert.ok(!['What if…?', 'Quick odds', 'Standings now'].includes(t), ph + ': ' + t);
  assert.deepEqual(titles(env.build('playoffs')), ['Team spotlight · Team 3', 'Favorite teams', 'Front Office', 'Playoff race']);
  assert.deepEqual(titles(env.build('season')), ['Next game and lineup', 'Team spotlight · Team 3', 'Favorite teams', 'Playoff race', 'Front Office']);
  assert.deepEqual(titles(env.build('draft')), ['Draft & keeper evidence', 'Roster depth', 'Your season · Team 3', 'Front Office']);
  assert.deepEqual(titles(env.build('review')), ['Your season · Team 3', 'Schedule luck', 'More in Front Office']);
});
check('1: a card left without a link keeps its text and figures (spotlight, season summary); the Offseason hero keeps Draft & keepers first and Draft & keepers is linked once', () => {
  const env = mkEnv(), p = env.build('playoffs'), d = env.build('draft');
  const sp = cardOf(p, 'Team spotlight · Team 3'); assert.equal(hrefs(sp).length, 0); assert.ok(sp.textContent.includes('Chance to make the playoffs') && sp.textContent.includes('Record'));
  const ss = cardOf(d, 'Your season · Team 3'); assert.equal(hrefs(ss).length, 0); assert.ok(ss.textContent.includes('Points for') && ss.textContent.includes('Standing: #'));
  assert.equal(hrefs(d).filter(h => h === env.ctx.L.draft).length, 1);
  assert.equal(hrefs(d.kids[0])[0], env.ctx.L.draft);
});
check('1 CSS: the hero is a compact band (no 240px minimum, two columns: text and buttons), stacks below 900px; the source puts it above the grids', () => {
  assert.ok(!/\.lead-card\{[^}]*min-height/.test(css), 'no min-height on the hero');
  assert.ok(css.includes('.panel.lead-card{margin:0 0 16px;padding:12px 20px}'));
  assert.ok(css.includes('.lead-card>h1{grid-column:1;font-size:clamp(26px,2.6vw,34px);line-height:1.1}'));
  assert.ok(css.includes('.panel.lead-card>.action-row{grid-column:2;grid-row:1/4;margin:0;justify-content:flex-end}'));
  assert.ok(/\.lead-card\{[^}]*display:grid;grid-template-columns:minmax\(0,1fr\) auto/.test(css));
  assert.ok(css.includes('.lead-card{grid-template-columns:minmax(0,1fr)}.panel.lead-card{margin-bottom:12px}.panel.lead-card>.action-row{grid-column:1;grid-row:auto;'), 'one column at 900px and below');
  const bp = between('  function buildPhase(ph) {', '  function renderPhase()');
  assert.ok(!/grid\('dashboard', hero\(/.test(bp), 'the hero is not inside a grid');
});

// ================================================================ design 2: the merged Playoff race table
check('2: one "Playoff race" card, one table (label Playoff race, class race-table) with the columns Seed, Team, Record, PF, Playoff %, Bye % and 12 rows in seed order', () => {
  const env = mkEnv(), r = raceTable(env), ord = Array.from(env.ctx.st.standings.ordered);
  assert.equal(r.card.kids[0].textContent, 'Playoff race');
  assert.equal(all(r.card).filter(x => x.tag === 'table').length, 1);
  const region = all(r.card).find(x => x.has('table-region'));
  assert.equal(region.getAttribute('aria-label'), 'Playoff race'); assert.ok(r.t.has('simple-table') && r.t.has('race-table'));
  assert.deepEqual(all(r.t).filter(x => x.tag === 'th').map(x => x.textContent), ['Seed', 'Team', 'Record', 'PF', 'Playoff %', 'Bye %']);
  assert.equal(r.rows.length, 12);
  assert.deepEqual(r.rows.map(x => cell(x, 0)), ord.map((t, i) => String(i + 1)));
  assert.deepEqual(r.rows.map(x => cell(x, 1).replace(' (focus)', '')), ord.map(t => t.name));
  assert.deepEqual(r.rows.map(x => cell(x, 2)), ord.map(t => env.ctx.recText(t)));
  assert.deepEqual(r.rows.map(x => cell(x, 3)), ord.map(t => t.pf.toFixed(1)));
  assert.equal(r.rows[0].kids.length, 6);
});
check('2: the cut class is on the seed-8 row only (the line under seed 7); another playoff field size moves it; a field that holds every team has none', () => {
  const env = mkEnv(), r = raceTable(env);
  assert.deepEqual(r.rows.map(x => x.has('cut')), [false, false, false, false, false, false, false, true, false, false, false, false]);
  assert.ok(r.card.textContent.includes('The line under seed 7 is the playoff cutoff: seeds below it are outside the field.'));
  const s5 = mkSeason(); s5.rules.playoffTeams = 5;
  const e5 = mkEnv({ season: s5 }), r5 = raceTable(e5);
  assert.deepEqual(r5.rows.map(x => x.has('cut')).map((b, i) => b ? i : -1).filter(i => i >= 0), [5]); assert.ok(r5.card.textContent.includes('under seed 5'));
  const s12 = mkSeason(); s12.rules.playoffTeams = 12;
  const r12 = raceTable(mkEnv({ season: s12 })); assert.equal(r12.rows.filter(x => x.has('cut')).length, 0); assert.ok(!r12.card.textContent.includes('The line under seed'));
});
check('2: the focus row carries "focused" and "(focus)"; a cut row that is also the focus row carries both classes', () => {
  const env = mkEnv(), r = raceTable(env), foc = r.rows.filter(x => x.has('focused'));
  assert.equal(foc.length, 1); assert.equal(cell(foc[0], 1), 'Team 3 (focus)');
  const ord = Array.from(env.ctx.st.standings.ordered), eighth = ord[7].id, e8 = mkEnv({ team: eighth }), r8 = raceTable(e8);
  assert.equal(r8.rows[7].className, 'focused cut');
});
check('2: Playoff % keeps its bar and shows the percentage; a 0% bye and a missing bye read "—"; a small bye reads <0.1%; a team missing from the poll reads "—" in both odds columns with no bar', () => {
  const env = mkEnv(), r = raceTable(env), by = name => r.rows.find(x => cell(x, 1).replace(' (focus)', '') === name);
  const bar = row => all(row.kids[4]).find(x => x.has('bar'));
  assert.equal(cell(by('Team 1'), 4), '100%'); assert.equal(bar(by('Team 1')).kids[0].style.width, '100%'); assert.equal(cell(by('Team 1'), 5), '30%');
  assert.equal(cell(by('Team 2'), 4), '92%'); assert.equal(bar(by('Team 2')).kids[0].style.width, '91.5%'); assert.equal(cell(by('Team 2'), 5), '—', '0% bye');
  assert.equal(cell(by('Team 3'), 5), '<0.1%', 'a bye under 0.1% is not zero');
  assert.equal(cell(by('Team 12'), 4), '7%'); assert.equal(cell(by('Team 12'), 5), '—', 'no seed row for this team');
  const e5 = mkEnv({ odds: mkOdds('t5') }), r5 = raceTable(e5), t5 = r5.rows.find(x => cell(x, 1).startsWith('Team 5'));
  assert.equal(cell(t5, 4), '—'); assert.equal(cell(t5, 5), '—'); assert.equal(all(t5).filter(x => x.has('bar')).length, 0); assert.equal(r5.rows.length, 12, 'the team stays in the table');
  const noSeeds = mkOdds(); noSeeds.seeds = null; const rn = raceTable(mkEnv({ odds: noSeeds })); assert.deepEqual(rn.rows.map(x => cell(x, 5)), Array(12).fill('—'), 'a poll without a seed matrix: every bye is "—"');
});
check('2: no odds: both odds columns are "—" in every row, no bar, the "Odds unavailable" note stays (bundled copy wording too), the table and the five links stay', () => {
  const env = mkEnv({ odds: null }), r = raceTable(env);
  assert.deepEqual(r.rows.map(x => cell(x, 4)), Array(12).fill('—')); assert.deepEqual(r.rows.map(x => cell(x, 5)), Array(12).fill('—'));
  assert.equal(all(r.t).filter(x => x.has('bar')).length, 0);
  const note = all(r.card).find(x => x.has('callout') && x.has('unavailable')); assert.ok(note && note.textContent === 'Odds unavailable: the published poll history could not be loaded.');
  assert.equal(r.rows.length, 12); assert.ok(r.card.textContent.includes('Seeds after week 2 (record, then points for).'), 'no poll sentence in the caption');
  env.ctx.st.source = 'bundled'; assert.ok(raceTable(env).card.textContent.includes('(it is not part of the bundled offline copy).'));
  assert.equal(hrefs(r.card).length, 5);
  assert.ok(!all(raceTable(mkEnv()).card).some(x => x.has('callout')), 'with odds there is no note');
});
check('2: the card links Playoff Trends, Seeding, Standings, Power rankings and Managers (in that order); Regular Season uses the same card and has no Quick odds', () => {
  const env = mkEnv(), L = env.ctx.L;
  assert.deepEqual(hrefs(env.ctx.playoffRace()), [L.trends, L.seeding, L.standings, L.rankings, L.managers]);
  assert.deepEqual(titles(env.build('season')).filter(t => /race|odds/i.test(t)), ['Playoff race']);
  assert.ok(!/function quickOdds|function standingsCard|function whatIfCard/.test(js));
  assert.ok(raceTable(env).card.textContent.includes('odds from the latest published poll (week 2)'));
});
check('2 CSS: the cutoff line is drawn above the cut row of the race table in the default order only; the phone rule follows the new label', () => {
  assert.ok(css.includes('.race-table tr.cut td{border-top:2px solid var(--gold)}') && css.includes('.race-table.tx-sorted tr.cut td{border-top:0}'));
  assert.ok(css.indexOf('.race-table.tx-sorted') < css.indexOf('FFFL-04b'), 'before the scoped blocks (test-ui-phase4a counts .tx-sorted)');
  assert.ok(css.includes('@media(max-width:420px){[aria-label="Playoff race"] .bar{display:none}}') && !css.includes('Quick playoff odds'));
});

// ================================================================ design 3: Regular Season matchup, Gap, Win chance
check('3: Gap = your projected starters minus theirs, one decimal, "+" for a lead, a real minus sign (U+2212), "0.0" without sign, "—" when either total is missing or not a number', () => {
  const c = mkEnv().ctx, g = (a, b) => c.gapText({ a: { starter: a }, b: { starter: b } }, 'a', 'b');
  assert.equal(g(112.4, 98.1), '+14.3'); assert.equal(g(98.1, 112.4), MINUS + '14.3'); assert.ok(g(98.1, 112.4).charCodeAt(0) === 0x2212 && !g(98.1, 112.4).includes('-'));
  assert.equal(g(100, 100), '0.0'); assert.equal(g(100, 100.04), '0.0', 'a gap that rounds to zero has no sign'); assert.equal(g(100.04, 100), '0.0'); assert.equal(g(100, 100.06), MINUS + '0.1');
  assert.equal(g(0, 5), MINUS + '5.0');
  for (const bad of [NaN, null, undefined, '5', Infinity]) { assert.equal(g(bad, 90), '—'); assert.equal(g(90, bad), '—'); }
  assert.equal(c.gapText(null, 'a', 'b'), '—'); assert.equal(c.gapText({}, 'a', 'b'), '—'); assert.equal(c.gapText({ a: { starter: 1 } }, 'a', 'b'), '—'); assert.equal(c.gapText({ a: 5, b: 6 }, 'a', 'b'), '—');
});
check('3: the next-game card shows four tiles (Your / Their projected starters, Gap, Win chance), the headline "vs …" in .matchup-head (not .readout), links Rooting guide and Lineups only; Gap from either side', () => {
  const env = mkEnv(), w = env.build('season'), card = cardOf(w, 'Next game and lineup');
  assert.deepEqual(tiles(card), [['112.4', 'Your projected starters'], ['98.1', 'Their projected starters'], ['+14.3', 'Gap'], ['…', 'Win chance (computing)']]);
  const head = all(card).find(x => x.has('matchup-head')); assert.equal(head.textContent, 'vs Team 4'); assert.ok(!all(card).some(x => x.has('readout')));
  assert.deepEqual(hrefs(card), [env.ctx.L.rooting, env.ctx.L.lineups]);
  const e4 = mkEnv({ team: 't4' }), t4 = tiles(cardOf(e4.build('season'), 'Next game and lineup'));
  assert.deepEqual(t4.slice(0, 3), [['98.1', 'Your projected starters'], ['112.4', 'Their projected starters'], [MINUS + '14.3', 'Gap']]);
  const noPr = mkSeason(); noPr.projections = null; assert.deepEqual(tiles(cardOf(mkEnv({ season: noPr }).build('season'), 'Next game and lineup')).slice(0, 3), [['—', 'Your projected starters'], ['—', 'Their projected starters'], ['—', 'Gap']]);
  const one = mkSeason(); delete one.projections.teams.t4; assert.equal(tiles(cardOf(mkEnv({ season: one }).build('season'), 'Next game and lineup'))[2][0], '—');
});
check('3: Win chance: "…" and "Win chance (computing)" first, nothing computed until the timer (30 ms, after paint) fires; then pA for the focus team on side a, whole %, label "Win chance"', () => {
  const env = mkEnv(), w = env.build('season'), card = cardOf(w, 'Next game and lineup'), tile = all(card).find(x => x.has('mini-4')).kids[3];
  assert.deepEqual([tile.kids[0].textContent, tile.kids[1].textContent], ['…', 'Win chance (computing)']);
  assert.deepEqual([env.S.calls.shared, env.timers.length, env.timers[0].ms], [0, 1, 30], 'one timer, nothing started yet');
  env.fire();
  assert.equal(env.S.calls.shared, 1); assert.deepEqual([tile.kids[0].textContent, tile.kids[1].textContent], ['61%', 'Win chance']);
  assert.deepEqual(tiles(card)[3], ['61%', 'Win chance'], 'the same tile node in the page was updated, the page was not rebuilt');
  assert.equal(env.timers.length, 0);
});
check('3: Win chance for the focus team on side b reads pB (38%), and a baseline game listed the other way round is matched by team', () => {
  const e4 = mkEnv({ team: 't4' }); e4.build('season'); e4.fire();
  assert.equal(tiles(cardOf(e4.build('season'), 'Next game and lineup'))[3][0], '38%', 'second build reads the cache at once');
  const sw = mkEnv({ games: [{ week: 3, a: 't4', b: 't3', pA: 38.4, pB: 61.3 }] }); const w = sw.build('season'); sw.fire();
  assert.equal(tiles(w)[3][0], '61%', 't3 is side b in the baseline: pB');
  const other = mkEnv({ team: 't4', games: [{ week: 3, a: 't4', b: 't3', pA: 38.4, pB: 61.3 }] }); const w2 = other.build('season'); other.fire();
  assert.equal(tiles(w2)[3][0], '38%');
});
check('3: a cached baseline is read at once (no timer, no second forecast); the number formats like the Playoff picture (0%, <0.1%, >99.9%, 100%)', () => {
  const env = mkEnv(); env.S.cache.add(env.ctx.st.input.data);
  assert.equal(tiles(env.build('season'))[3][0], '61%'); assert.deepEqual([env.timers.length, env.S.calls.shared], [0, 1]);
  const fmt = v => { const e = mkEnv({ games: [{ week: 3, a: 't3', b: 't4', pA: v, pB: 0 }] }); e.S.cache.add(e.ctx.st.input.data); return tiles(e.build('season'))[3][0]; };
  assert.deepEqual([0, 0.04, 0.05, 99.95, 100, 50].map(fmt), ['0%', '<0.1%', '0.1%', '>99.9%', '100%', '50%']);   // UI8c R1: 0.05 rounds to 0.1; 0.04 and 99.95 still show <0.1% / >99.9%
});
check('3: a failed forecast shows "—" with the label "Win chance", is not retried for the same input, and a new input tries again; a missing game or a non-number is "—" too', () => {
  const env = mkEnv(); env.S.fail = true; const w = env.build('season'); env.fire();
  assert.deepEqual(tiles(w)[3], ['—', 'Win chance']); assert.equal(env.S.calls.shared, 1);
  const w2 = env.build('season'); assert.deepEqual(tiles(w2)[3], ['—', 'Win chance']); assert.deepEqual([env.timers.length, env.S.calls.shared], [0, 1], 'same input: no retry');
  env.ctx.st.input = { data: env.ctx.st.season }; env.S.fail = false; const w3 = env.build('season'); assert.deepEqual(tiles(w3)[3], ['…', 'Win chance (computing)']); env.fire(); assert.deepEqual(tiles(w3)[3], ['61%', 'Win chance']);
  const none = mkEnv({ games: [] }); const w4 = none.build('season'); none.fire(); assert.deepEqual(tiles(w4)[3], ['—', 'Win chance']);
  const nan = mkEnv({ games: [{ week: 3, a: 't3', b: 't4', pA: NaN, pB: 1 }] }); const w5 = nan.build('season'); nan.fire(); assert.deepEqual(tiles(w5)[3], ['—', 'Win chance']);
  const noMod = mkEnv({ scenario: false }); const w6 = noMod.build('season'); assert.deepEqual([tiles(w6)[3], noMod.timers.length], [['—', 'Win chance'], 0], 'no shared-baseline module: "—", nothing scheduled');
});
check('3: no forecast and no cache read on the other three phases, and a Regular Season request is dropped when the phase, the snapshot or the focus changed before the timer', () => {
  const env = mkEnv();
  for (const ph of ['playoffs', 'draft', 'review']) env.build(ph);
  assert.deepEqual([env.S.calls.shared, env.S.calls.has, env.timers.length], [0, 0, 0]);
  const w = env.build('season'); env.build('draft'); env.fire(); assert.equal(env.S.calls.shared, 0, 'phase changed'); assert.deepEqual(tiles(w)[3], ['…', 'Win chance (computing)']);
  const w2 = env.build('season'); env.ctx.ui.phase = 'draft'; env.fire(); assert.equal(env.S.calls.shared, 0, 'ui.phase changed without a rebuild');
  const w3 = env.build('season'); env.ctx.ui.team = 't5'; env.fire(); assert.equal(env.S.calls.shared, 0, 'focus changed'); env.ctx.ui.team = 't3';
  const w4 = env.build('season'); env.ctx.st.input = { data: env.ctx.st.season }; env.fire(); assert.equal(env.S.calls.shared, 0, 'snapshot changed');
  const a1 = env.build('season'), a2 = env.build('season'); assert.equal(env.timers.length, 2); env.fire();
  assert.equal(env.S.calls.shared, 1, 'only the newest request ran (the second one found the cache stale-free)'); assert.deepEqual(tiles(a2)[3], ['61%', 'Win chance']); assert.deepEqual(tiles(a1)[3], ['…', 'Win chance (computing)']);
});
check('3: while another page is shown the forecast waits for the next hash change, then starts once the Home page is the view; the listener removes itself', () => {
  const env = mkEnv(); env.ctx.ui.view = 'standings'; const w = env.build('season'); env.fire();
  assert.deepEqual([env.S.calls.shared, env.listeners.length], [0, 1]); assert.equal(env.listeners[0].t, 'hashchange');
  env.listeners[0].f(); assert.deepEqual([env.listeners.length, env.timers.length], [0, 1]);
  env.ctx.ui.view = 'trends'; env.fire(); assert.deepEqual([env.S.calls.shared, env.listeners.length], [0, 1], 'still not Home: waits again');
  env.ctx.ui.view = 'home'; env.listeners[0].f(); env.fire(); assert.equal(env.S.calls.shared, 1); assert.deepEqual(tiles(w)[3], ['61%', 'Win chance']);
});
check('3: a team with no game left shows the plain note, no tiles, and starts nothing', () => {
  const s = mkSeason(); s.weeks[2].games = s.weeks[2].games.filter(g => g.a !== 't3' && g.b !== 't3');
  const env = mkEnv({ season: s }), card = cardOf(env.build('season'), 'Next game and lineup');
  assert.ok(card.textContent.includes('No remaining regular-season game for Team 3')); assert.ok(!all(card).some(x => x.has('mini-4')));
  assert.deepEqual([env.timers.length, env.S.calls.shared], [0, 0]);
});
check('3 CSS and source: the headline is smaller than the hero H1 at every window width from 360 to 3840px; four tiles in a row, two by two at 760px and below; the Front Office card is top-aligned; the Front Office card builder marks it', () => {
  const clamp = (lo, v, hi) => Math.max(lo, Math.min(v, hi));
  assert.ok(css.includes('.matchup-head{font-size:clamp(20px,2vw,28px);') && css.includes('.lead-card>h1{grid-column:1;font-size:clamp(26px,2.6vw,34px);'));
  for (let w = 360; w <= 3840; w++) assert.ok(clamp(20, 0.02 * w, 28) < clamp(26, 0.026 * w, 34), 'width ' + w);
  assert.ok(css.includes('.mini-stats.mini-4{grid-template-columns:repeat(4,minmax(0,1fr))}') && css.includes('@media(max-width:760px){.mini-stats.mini-4{grid-template-columns:1fr 1fr}}'));
  assert.ok(css.includes('.phase-grid>.fo-card{align-self:start}'));
  const env = mkEnv(); for (const ph of ['playoffs', 'season', 'draft']) assert.ok(cardOf(env.build(ph), 'Front Office').has('fo-card'), ph);
  assert.equal(css.split('.readout{').length - 1, 2, 'no extra .readout rule (test-ui-phase6 pins two)');
  assert.ok(between('  function nextGame() {', '  // UI7a design 3: Gap').indexOf("'readout'") < 0, 'the headline is not a .readout');
});
check('3 source: the forecast is started in one place after a 30 ms timer, only through the shared baseline module, and nothing is stored', () => {
  const ws = between('  function winStart(req) {', '  function winBegin(req) {');
  assert.ok(ws.includes('setTimeout(function () {') && ws.includes('}, 30);') && !/setInterval|localStorage|FFFL\.forecast|new Worker/.test(ws));
  const wr = between('  function winRead(req) {', '  function winRun(req) {');
  assert.ok(wr.includes('globalThis.FFFL_HYBRID_SCENARIO.sharedBaseline(req.input)') && /q\.week === req\.week/.test(wr) && wr.includes('x.a === req.team ? x.pA : x.pB'));
  assert.equal((js.match(/sharedBaseline\(/g) || []).length >= 1, true);
  assert.ok(between('  function buildPhase(ph) {', "    if (ph === 'playoffs')").includes('win = null;'));
});

// ================================================================ design 4: Roster depth
check('4: Roster depth lists QB, K and D/ST of the focus team as "<n> of <weeksCovered> weeks without a backup" (that order), with one link to Skill & opportunity', () => {
  const env = mkEnv(), c = env.ctx.rosterDepth(), lis = all(c).filter(x => x.tag === 'li');
  assert.equal(c.kids[0].textContent, 'Roster depth');
  assert.deepEqual(lis.map(x => x.textContent), ['QB 0 of 13 weeks without a backup', 'K 11 of 13 weeks without a backup', 'D/ST 9 of 13 weeks without a backup']);
  assert.deepEqual(hrefs(c), [env.ctx.L.opportunity]);
  env.ctx.ui.team = 't5'; env.ctx.st.fo.teams.t5 = { assessment: { depth: DEPTH(2, 13, 0).map(z => ({ ...z, weeksCovered: 14 })) } };
  assert.deepEqual(all(env.ctx.rosterDepth()).filter(x => x.tag === 'li').map(x => x.textContent), ['QB 2 of 14 weeks without a backup', 'K 13 of 14 weeks without a backup', 'D/ST 0 of 14 weeks without a backup']);
});
check('4: the counts equal data/front-office.json for every team (the positions are named QB, K and D/ST there)', () => {
  const fo = JSON.parse(read('scripts/fixtures/week-13/front-office.json')), env = mkEnv({ fo }), ids = Object.keys(fo.teams);
  assert.ok(ids.length >= 12);
  for (const id of ids) {
    const depth = fo.teams[id].assessment.depth, by = p => depth.find(z => z.position === p), want = ['QB', 'K', 'D/ST'].map(p => p + ' ' + by(p).weeksWithoutBackup + ' of ' + by(p).weeksCovered + ' weeks without a backup');
    env.ctx.ui.team = id; assert.deepEqual(all(env.ctx.rosterDepth()).filter(x => x.tag === 'li').map(x => x.textContent), want, id);
  }
});
check('4: without usable Front Office data the card shows one unavailable line (and keeps its one link); a position that is missing or malformed reads "not in the report"', () => {
  const note = 'Roster depth unavailable: data/front-office.json could not be read for this team.';
  for (const fo of [null, {}, { teams: {} }, { teams: { t3: {} } }, { teams: { t3: { assessment: {} } } }, { teams: { t3: { assessment: { depth: 'x' } } } }, { teams: { t3: { assessment: { depth: [{ position: 'RB', weeksWithoutBackup: 1, weeksCovered: 13 }] } } } },
    { teams: { t3: { assessment: { depth: [{ position: 'QB', weeksWithoutBackup: 'a', weeksCovered: 13 }, null] } } } }]) {
    const env = mkEnv({ fo }), c = env.ctx.rosterDepth();
    assert.equal(all(c).filter(x => x.tag === 'li').length, 0, JSON.stringify(fo)); assert.ok(c.textContent.includes(note)); assert.deepEqual(hrefs(c), [env.ctx.L.opportunity]);
  }
  const part = mkFo(); part.teams.t3.assessment.depth = part.teams.t3.assessment.depth.filter(z => z.position !== 'K');
  const env = mkEnv({ fo: part }); assert.deepEqual(all(env.ctx.rosterDepth()).filter(x => x.tag === 'li').map(x => x.textContent), ['QB 0 of 13 weeks without a backup', 'K not in the report', 'D/ST 9 of 13 weeks without a backup']);
});

// ================================================================ design 5: Season Review
check('5: Season Review has one "More in Front Office" card with a link list (Lineups, Managers, each with its one-line description) and the Coming later note; the three old cards are gone', () => {
  const env = mkEnv(), w = env.build('review'), c = cardOf(w, 'More in Front Office'), L = env.ctx.L, lis = all(c).filter(x => x.tag === 'li');
  assert.deepEqual(lis.map(x => [x.kids[0].tag, x.kids[0].href, x.kids[0].textContent, x.kids[1].tag]), [['a', L.lineups, 'Lineups', 'span'], ['a', L.managers, 'Managers', 'span']]);
  assert.deepEqual(lis.map(x => x.kids[1].textContent), ['Weekly legal lineups for each team; injury impact is a section of the Report card.', 'Compare all 12 teams side by side with their Front Office evidence.']);
  const note = all(c).filter(x => x.has('coming-later')); assert.equal(note.length, 1);
  assert.ok(note[0].textContent.startsWith('Coming later: individual decision grades'));
  const t = titles(w); for (const old of ['Injuries and lineups', 'Managers comparison', 'Individual decision grades']) assert.ok(!t.includes(old), old);
  assert.equal(c.parent.className, 'wide phase-grid');
  assert.deepEqual(hrefs(cardOf(w, 'Schedule luck')), [L.opportunity], 'the Schedule luck button is the hero\'s');
});

// ================================================================ design 6: Coming later notes, no unavailable card
check('6: the Coming later notes are one muted line each (Player news, Draft board and live draft tracking, Individual decision grades): no card, no button, no link, no error class', () => {
  const env = mkEnv(), want = { season: 'Coming later: player news and injury-based lineup advice', draft: 'Coming later: draft board and live draft tracking', review: 'Coming later: individual decision grades' };
  for (const [ph, text] of Object.entries(want)) {
    const w = env.build(ph), notes = all(w).filter(x => x.has('coming-later'));
    assert.equal(notes.length, 1, ph); assert.equal(notes[0].tag, 'p'); assert.equal(notes[0].className, 'home-note coming-later'); assert.ok(notes[0].textContent.startsWith(text), ph + ': ' + notes[0].textContent);
    assert.equal(notes[0].kids.length, 0, 'plain text'); assert.ok(!notes[0].textContent.includes('\n') && notes[0].textContent.length < 200, 'one sentence');
  }
  assert.equal(all(env.build('playoffs')).filter(x => x.has('coming-later')).length, 0);
  const w = env.build('draft'), note = all(w).find(x => x.has('coming-later')); assert.equal(note.parent, w, 'draft and season notes are lines between the grids, not cards');
});
check('6: no "Not available yet" text and no unavailable callout or card on any Home phase with full data; unavailable() is gone from the source', () => {
  const env = mkEnv();
  for (const ph of ['playoffs', 'season', 'draft', 'review']) {
    const w = env.build(ph);
    assert.ok(!w.textContent.includes('Not available yet'), ph); assert.ok(!all(w).some(x => x.has('unavailable')), ph + ': no unavailable class');
    assert.ok(!titles(w).some(t => ['Player news', 'Draft board and live draft tracking', 'Individual decision grades'].includes(t)), ph + ': not a card title');
  }
  assert.ok(!js.includes('Not available yet') && !/function unavailable\(|[^.\w]unavailable\(/.test(js));
  assert.ok(js.includes('function later(text)') && js.includes("'Coming later: '"));
});
check('6 CSS: the Coming later note is muted 13px text with no border, background or error colour; the card note variant keeps its own top margin', () => {
  const m = /\.home-note\{([^}]*)\}/.exec(css); assert.ok(m, '.home-note rule');
  assert.ok(m[1].includes('color:var(--muted)') && m[1].includes('font-size:13px') && !/border|background|--red|#ffaba2/.test(m[1]));
  assert.ok(css.includes('.panel .home-note{margin:10px 0 0}'));
});
check('storage and files: no new storage key and no new runtime file from step 2a', () => {
  assert.deepEqual([...new Set([...js.matchAll(/'(fffl-[a-z0-9-]+)'/g)].map(x => x[1]))].sort(), ['fffl-hybrid-preview-v1', 'fffl-portal-v1']);
  assert.equal((js.match(/localStorage\.setItem/g) || []).length, 3);
});

// ================================================================ STEP 2b (designs 7-11): added here by step 2b
// 7 matchup watch split bar (hybrid-league.js);  8 Playoff Trends no-change note and disclosure class, 9 Seeding case and selected-row tint (odds-tracker.js);
// 10 Live impact note and "Show all teams" (hybrid-impact.js);  11 What-If x button only on picked cards, focus rule (hybrid-scenario.js).
// The real source of each module runs in a vm with small stubs (no DOM beyond what the code touches); needs a browser (rendered widths, tint, equal heights, focus) is left to the operator (Z6, Z7).
const league = read('hybrid-league.js'), tracker = read('odds-tracker.js'), impact = read('hybrid-impact.js'), scen = read('hybrid-scenario.js');
const slice = (src, a, b) => { const i = src.indexOf(a); assert.ok(i >= 0, 'found ' + a); const j = src.indexOf(b, i); assert.ok(j > i, 'found ' + b); return src.slice(i, j); };
const stripComments = s => String(s).replace(/\/\*[\s\S]*?\*\//g, '').replace(/^[ \t]*\/\/.*$/gm, '');   // block comments and whole-line // comments only; a mid-line // (a URL in a string) stays
const escH = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// ---- design 7: Matchup watch split bar (hybrid-league.js watch builder, run with stubbed link/px/p/esc/plainName)
const WATCH_SRC = slice(league, 'const watch = om.watch.empty', 'return panel(TEXT.fieldTitle');
function watchHtml(om) {
  const ctx = vm.createContext({ om: { runs: 20000, ...om }, link: id => `<button class="pv-link">${id}</button>`, esc: s => String(s), plainName: id => 'Team ' + id, simNote: () => '' });
  vm.runInContext(read('number-format.js') + '\nvar ch = FFFL_FORMAT.chance, cx = ch;', ctx);
  return vm.runInContext('(function(){' + WATCH_SRC + '; return watch; })()', ctx);
}
const WGAMES = [{ a: 't1', b: 't5', pA: 70, pB: 30, bar: 70 }, { a: 't3', b: 't4', pA: 48.2, pB: 47.9, bar: 48.2 }];
const watchGames = h => h.split('<div class="pv-match">').slice(1);
const segsOf = h => [...h.matchAll(/<i class="pv-seg pv-seg-([ab])" style="width:([0-9.]+)%"><\/i>/g)].map(m => [m[1], Number(m[2])]);
check('7: each game has one split bar: team A segment = pA from the left, team B segment = pB from the right (a before b in the markup); a tie remainder is the gap (widths sum below 100)', () => {
  const g = watchGames(watchHtml({ watch: { weeks: [{ week: 3, games: WGAMES }] } }));
  assert.equal(g.length, 2);
  assert.deepEqual(segsOf(g[0]), [['a', 70], ['b', 30]]);
  assert.deepEqual(segsOf(g[1]), [['a', 48.2], ['b', 47.9]]);
  assert.ok(Math.abs(100 - (48.2 + 47.9) - 3.9) < 1e-9, 'a 3.9 point tie remainder stays unfilled');
  assert.equal((g[0].match(/class="pv-bar pv-split"/g) || []).length, 1);
});
check('7: each team name is at its own end of the bar with its percentage (A: name then %, B: % then name); the old combined "A vs B" line is gone', () => {
  const g = watchGames(watchHtml({ watch: { weeks: [{ week: 3, games: WGAMES }] } }));
  assert.ok(g[0].includes('<span class="pv-end pv-end-a"><button class="pv-link">t1</button> <b class="pv-odds">70%</b></span><span class="pv-end pv-end-b"><b class="pv-odds">30%</b> <button class="pv-link">t5</button></span>'));
  assert.ok(g[1].includes('<b class="pv-odds">48%</b></span><span class="pv-end pv-end-b"><b class="pv-odds">48%</b>'));
  assert.ok(!g[0].includes(' vs ') && !g[0].includes('pv-line'));
  assert.ok(g[0].indexOf('pv-ends') < g[0].indexOf('pv-split'));
});
check('7: the aria-label text is unchanged (same expression in the source; "Win probability: A 70%, B 30%"); the model still carries bar = pA; the empty state is unchanged', () => {
  const g = watchGames(watchHtml({ watch: { weeks: [{ week: 3, games: WGAMES }] } }));
  assert.ok(g[0].includes('role="img" aria-label="Win probability: Team t1 70%, Team t5 30%"'));
  assert.ok(league.includes("esc('Win probability: ' + plainName(g.a) + ' ' + ch(g.pA, om.runs) + ', ' + plainName(g.b) + ' ' + ch(g.pB, om.runs))"));
  assert.ok(league.includes('bar: g.pA'));
  assert.equal(watchHtml({ watch: { empty: 'No games left', weeks: [] } }), '<p class="pv-muted">No games left</p>');
});
check('7 CSS: A teal and B gold (tokens), the bar is a flex row with space between (the gap in the middle), names/percentages row above it, the old single teal fill rule stays for other bars', () => {
  assert.ok(css.includes('.pv-bar.pv-split{display:flex;justify-content:space-between}'));
  assert.ok(css.includes('.pv-bar .pv-seg-a{background:var(--teal)}') && css.includes('.pv-bar .pv-seg-b{background:var(--gold)}'));
  assert.ok(css.includes('.pv-ends{display:flex;align-items:baseline;justify-content:space-between'));
  assert.ok(css.includes('.pv-bar i{display:block;height:100%;background:var(--teal)}'));
});

// ---- designs 8 and 9: odds-tracker.js (loaded with a stub FFFL_ODDS; a test hook is appended to the source in the vm only)
function loadTracker() {
  const H = { RUNS: 20000, value: (r, i, m) => m === 'play' ? r[4][i] / 200 : r[4][i] / 10000, projectedSeeds: teams => teams.map((t, i) => i + 1), validate: x => x };
  const ctx = vm.createContext({ FFFL_ODDS: H });
  const src = tracker.replace('root.FFFL_ODDS_TRACKER={', 'root.__T={flatNote,outlook,recovery,set:o=>{if(o.base)base=o.base;if(o.range)range=o.range;if(o.metric)metric=o.metric;if(o.chosen)chosen=o.chosen;if(o.outlookChosen)outlookChosen=o.outlookChosen;if(o.recovered)recovered=o.recovered}};root.FFFL_ODDS_TRACKER={');
  assert.notEqual(src, tracker, 'hook inserted');
  vm.runInContext(src, ctx, { filename: 'odds-tracker.js' });
  return ctx.__T;
}
const TIDS = Array.from({ length: 12 }, (_, i) => 't' + (i + 1));
const TBASE = { season: 2026, teams: TIDS.map((id, i) => ({ id, name: i === 0 ? 'The Doug Judyz' : 'Team Number ' + (i + 1) })) };
const prow = (time, counts, week = 3, model = 'm1', matrix = null) => [time, week, 'live', model, counts, matrix];
const FLAT = Array(12).fill(10000);
const bumped = (i, by) => FLAT.map((v, j) => j === i ? v + by : v);
check('8: the no-change note shows when every shown team is flat over the range ("No change in the last 24 hours", muted, above the chart) and is absent with movement in any shown team', () => {
  const T = loadTracker(); T.set({ base: TBASE, range: '24', metric: 'play' });
  const note = T.flatNote([prow(1000, FLAT), prow(2000, FLAT)], ['t1', 't2'], TIDS);
  assert.equal(note, '<p class="muted odds-flat-note" data-odds-flat>No change in the last 24 hours</p>');
  assert.equal(T.flatNote([prow(1000, FLAT), prow(2000, bumped(0, 1000))], ['t1', 't2'], TIDS), '', 't1 moved 5 pp');
  assert.ok(T.flatNote([prow(1000, FLAT), prow(2000, bumped(2, 1000))], ['t1', 't2'], TIDS).includes('No change in the last 24 hours'), 'only t3 moved and t3 is not shown: still flat');
  assert.equal(T.flatNote([prow(1000, FLAT), prow(2000, bumped(2, 1000))], ['t1', 't3'], TIDS), '', 'a shown team moved');
});
check('8: the range label follows the preset (1 hour, 3 hours, 6 hours, 24 hours, 7 days), All history and a custom range have their own wording; the default range is 24 hours', () => {
  const T = loadTracker(), rows = [prow(1000, FLAT), prow(2000, FLAT)];
  const text = r => { T.set({ base: TBASE, range: r, metric: 'play' }); return T.flatNote(rows, ['t1'], TIDS).replace(/<[^>]*>/g, ''); };
  assert.deepEqual(['1', '3', '6', '24', '168', 'all', 'custom'].map(text), ['No change in the last hour', 'No change in the last 3 hours', 'No change in the last 6 hours', 'No change in the last 24 hours', 'No change in the last 7 days', 'No change in the full history', 'No change in the selected range']);
  assert.ok(tracker.includes("range=preset='24'"), 'default range stays 24 hours');
});
check('8: no note for a single poll, no selected team, no comparable team (week changed), a change that shows as +0.1 pp or more; a change under 0.05 pp (shows 0.0) counts as flat; seed metrics use 0.005', () => {
  const T = loadTracker(); T.set({ base: TBASE, range: '24', metric: 'play' });
  assert.equal(T.flatNote([prow(1000, FLAT)], ['t1'], TIDS), '');
  assert.equal(T.flatNote([prow(1000, FLAT), prow(2000, FLAT)], [], TIDS), '');
  assert.equal(T.flatNote([prow(1000, FLAT, 3), prow(2000, FLAT, 4)], ['t1'], TIDS), '', 'different finalized week: not comparable');
  assert.ok(T.flatNote([prow(1000, FLAT), prow(2000, bumped(0, 8))], ['t1'], TIDS).includes('No change'), '0.04 pp');
  assert.equal(T.flatNote([prow(1000, FLAT), prow(2000, bumped(0, 12))], ['t1'], TIDS), '', '0.06 pp');
  T.set({ metric: 'expected' });
  assert.ok(T.flatNote([prow(1000, FLAT), prow(2000, bumped(0, 40))], ['t1'], TIDS).includes('No change'), '0.004 seed');
  assert.equal(T.flatNote([prow(1000, FLAT), prow(2000, bumped(0, 100))], ['t1'], TIDS), '', '0.01 seed');
});
check('8 source: the note sits directly above the chart container in render(); the Recovered disclosure uses the page\'s disclosure class (trend-disclosure) and a plain summary, and html and class reach classic.html with the module (no style sheet needed)', () => {
  assert.ok(tracker.includes('${flatNote(rows,selected,ids)}<div data-trend-plot></div>'));
  assert.ok(tracker.includes('<details class="trend-disclosure" data-odds-recovery><summary>Recovered December 3 live-preview history'));
  assert.ok(!/class="panel" data-odds-recovery/.test(tracker));
  assert.ok((tracker.match(/<details class="trend-disclosure" id="trend-/g) || []).length >= 3);
  const T = loadTracker();
  T.set({ base: TBASE, chosen: new Set(['t1']), recovered: { samples: [{ at: '2026-12-03T10:00:00Z', run: 1, odds: { t1: 50 } }, { at: '2026-12-03T11:00:00Z', run: 2, odds: { t1: 51 } }] } });
  assert.ok(T.recovery().startsWith('<details class="trend-disclosure" data-odds-recovery><summary>Recovered December 3 live-preview history (rounded, separate from published odds)</summary>'));
  assert.ok(read('scripts/fixtures/classic-original.html').includes('odds-tracker.js'), 'the original page (kept as a fixture since FFFL-UI10b) loads the same module');
});
const MATRIX = Array.from({ length: 12 }, () => Array(12).fill(1666));
const seedRows = chosen => { const T = loadTracker(); T.set({ base: TBASE, outlookChosen: new Set(chosen) }); const html = T.outlook(prow(1000, FLAT, 3, 'm1', MATRIX)); return { html, rows: html.match(/<tr class="[^"]*"[^>]*><th scope="row"[^>]*>[^<]*<\/th>/g) || [] }; };
check('9: Seeding team names are in normal case (inline text-transform:none on every row header, text unchanged; column headers keep the sheet\'s uppercase)', () => {
  const { html, rows } = seedRows(['t2']);
  assert.equal(rows.length, 12);
  for (const r of rows) assert.ok(r.includes('text-transform:none;letter-spacing:normal;font-size:12px'), r);
  assert.ok(rows.some(r => r.includes('>The Doug Judyz</th>')) && rows.some(r => r.includes('>Team Number 2</th>')));
  assert.ok(html.includes('<th scope="col">Team</th>') && html.includes('<th scope="col">#1</th>'));
});
check('9: rows of the teams selected in Team Playoff Outlooks get a teal row tint from design tokens (inline, so classic.html shows it); other rows have none; with and without the focus team selected', () => {
  const sel = seedRows(['t2', 't3']).rows.filter(r => r.includes('odds-outlook-selected-row'));
  assert.equal(sel.length, 2);
  for (const r of sel) assert.ok(r.includes('background:color-mix(in srgb,var(--teal) 14%,transparent)') && r.includes('background:color-mix(in srgb,var(--teal) 24%,var(--panel));text-transform:none'), r);
  const none = seedRows([]).rows;
  assert.ok(none.every(r => r.startsWith('<tr class="">') && !r.includes('color-mix')));
  const withFocus = seedRows(['t1']).rows, focusRow = withFocus.find(r => r.includes('The Doug Judyz'));   // t1 is the focus team of this fixture
  assert.ok(focusRow.includes('odds-outlook-selected-row') && focusRow.includes('color-mix'));
  assert.ok(!seedRows(['t2']).rows.find(r => r.includes('The Doug Judyz')).includes('color-mix'), 'the focus team not selected: no tint');
});
check('9 CSS: a row that is both selected and the focus row (tr.tx-focus, set by hybrid-preview.js txFocus; UI7b 13, was tr.focused) keeps the gold-bar mark and gets a combined teal-and-gold name cell, distinct from the plain focus colour', () => {
  assert.ok(css.includes('.odds-heat tr.tx-focus.odds-outlook-selected-row th{background:color-mix(in srgb,var(--gold) 14%,color-mix(in srgb,var(--teal) 24%,var(--panel)))!important}'));
  assert.ok(!css.includes('.odds-heat tr.focused.odds-outlook-selected-row'), 'the selector no longer targets tr.focused');
  assert.ok(js.includes("classList.toggle('tx-focus'"), 'hybrid-preview.js sets the class tx-focus the selector uses');
  assert.ok(css.includes('.tx-can tr.focused .tx-pin-first,.tx-can tr.watched .tx-pin-first{box-shadow:inset 3px 0 0 var(--gold)}'), 'the focus bar rule is untouched');
  assert.ok(css.includes('.tx-can tbody tr.focused .tx-pin,.tx-can tbody tr.watched .tx-pin{background:#173943}'), 'the plain focus colour differs from the combined one');
});

// ---- design 10: hybrid-impact.js build() with stubbed shared baseline and forecast
function mountImpact(live, pre) {
  const ids = TIDS, states = Object.fromEntries(ids.map(id => [id, { state: 'Live', counts: { final: 1 }, starterCount: 9, score: 100, projected: 110, remainingFraction: 0.5 }]));
  const data = { liveModel: { teams: states }, teams: ids.map((id, i) => ({ id, name: 'Team ' + (i + 1) })) };
  const input = { data }, base = { data, base: { runs: 20000, seed: 20261204, teams: ids.map(id => ({ id, play: live[id] ?? 50 })) } }, pregame = { runs: 20000, teams: ids.map(id => ({ id, play: pre[id] ?? 50 })) };
  const H = { esc: escH, px: v => v.toFixed(1) + '%', n: v => v.toFixed(1), RUNS: { baseline: 20000 }, sharedBaseline: () => base, hasBaseline: () => true,
    cx: (v, runs) => escH(ctx.FFFL_FORMAT.chance(v, runs)), simNote: () => '' };
  const C = { innerHTML: '', replaceChildren() {} };
  const ctx = vm.createContext({ FFFL_HYBRID_SCENARIO: H, FFFL: { copy: o => ({ ...o }), forecast: () => pregame }, document: { createElement: () => ({ appendChild() {} }) }, setTimeout: f => { f(); return 0; } });
  vm.runInContext(read('number-format.js'), ctx, { filename: 'number-format.js' });   // UI8c: the pp text and isFlat read FFFL_FORMAT
  vm.runInContext(impact, ctx, { filename: 'hybrid-impact.js' });
  ctx.FFFL_HYBRID_IMPACT.mount({ container: C, getInput: () => input }).open();
  return { html: C.innerHTML, I: ctx.FFFL_HYBRID_IMPACT };
}
// UI8b design 3: the team name in the first cell is <span class="ds-team"> (class "ds-team ds-team-focus" for the focus team) instead of bare text.
const tbodyNames = h => [...h.matchAll(/<tr><td><span class="ds-team(?: ds-team-focus)?">(Team \d+)<\/span><\/td>/g)].map(m => m[1]);
check('10: with no change anywhere (every row 0.0 pp) one line replaces the table and the 12 rows sit inside a "Show all teams" disclosure, in the model order', () => {
  const { html, I } = mountImpact({}, {});
  assert.equal(I.TEXT.noLive, "No live scoring yet: each team's change appears here once games start.");
  assert.ok(html.includes(`<p class="pv-small im-note">${escH(I.TEXT.noLive)}</p><details class="pv-details im-all"><summary>Show all teams</summary><div class="table-region"`));
  assert.equal((html.match(/<table/g) || []).length, 1);
  const d0 = html.indexOf('<details'), d1 = html.indexOf('</details>'), t0 = html.indexOf('<table');
  assert.ok(d0 < t0 && t0 < d1, 'the only table is inside the disclosure');
  assert.equal(tbodyNames(html.slice(d0, d1)).length, 12);
  assert.ok(html.indexOf('<p>') < html.indexOf('im-note'), 'the intro stays above the note');
});
check('10: when a change exists the table is shown as before (no note, no disclosure) and rows are sorted by impact size; isFlat treats -0.04 as flat, 0.06 as not, and an empty list as not flat', () => {
  const { html, I } = mountImpact({ t5: 60, t9: 40 }, { t5: 50, t9: 45 });
  assert.ok(!html.includes('im-note') && !html.includes('<details') && !html.includes('Show all teams'));
  assert.ok(html.includes('<div class="table-region" role="region" tabindex="0"') && html.includes('<table class="simple-table lg-table im-table">'));
  assert.deepEqual(tbodyNames(html).slice(0, 4), ['Team 5', 'Team 9', 'Team 1', 'Team 2']);
  assert.equal(tbodyNames(html).length, 12);
  assert.ok(html.includes('+10.0 pp') && html.includes('−5.0 pp'));   // UI8c R4: the real minus sign
  assert.ok(I.isFlat([{ diff: -0.04 }, { diff: 0 }]) && !I.isFlat([{ diff: 0 }, { diff: 0.06 }]) && !I.isFlat([]));
});
check('10 CSS: the note and the disclosure are scoped to #page-impact', () => {
  assert.ok(css.includes('#page-impact .im-note{') && css.includes('#page-impact .im-all{'));
  assert.ok(!/localStorage/.test(stripComments(impact + league)), 'no storage in these modules');
});
check('10 CSS: the storage check reads code only: the league header comment names localStorage, stripComments removes it, and keeps a string with // on a code line', () => {
  assert.ok(/localStorage/.test(league), 'the raw league source names localStorage in its header comment');
  assert.ok(!/localStorage/.test(stripComments(impact + league)));
  const src = '/* a localStorage\n   block */\n  // localStorage whole line\nconst u = \'https://x/localStorage\'; // trailing\n';
  const out = stripComments(src);
  assert.ok(out.includes("const u = 'https://x/localStorage';"), out);
  assert.equal((out.match(/localStorage/g) || []).length, 1, out);
  assert.ok(!out.includes('block') && !out.includes('whole line'), out);
});

// ---- design 11: hybrid-scenario.js card markup and the focus rule
const CARD_SRC = '`' + slice(scen, '<article class="wi-card', '[[g.a, a, f.pA]') + " ''";
const cardHtml = (winner, extra = {}) => vm.runInContext('(function(winner,o,k,g,name,isScores){return ' + CARD_SRC + '})', vm.createContext({}))(winner, {}, 'k1', { a: 'ta', b: 'tb' }, id => 'Team ' + id, () => false);
check('11: the x (wi-clear) is rendered only on a card with a pick (winner, tie or scores); an unpicked card has no x and no disabled attribute at all', () => {
  const picked = cardHtml('ta'), tie = cardHtml('tie'), none = cardHtml(null);
  for (const h of [picked, tie]) assert.ok(h.includes('<button type="button" class="wi-clear" data-clearpick="k1" data-fid="clear:k1" aria-label="Clear selection: Team ta vs Team tb">×</button></div>'), h);
  assert.ok(!none.includes('wi-clear') && !none.includes('disabled') && !none.includes('×'));
  assert.ok(none.includes('MODEL DEFAULT') && none.includes('<div class="wi-meta"><span>') && !picked.includes('disabled'));
  assert.ok(!/wi-clear[^`]*disabled/.test(scen), 'the source has no disabled x');
});
check('11: after a clear (mouse or keyboard: both are a click on data-clearpick, handled once) focus goes to that matchup\'s first team button; the rule no longer needs a disabled x, and a missing card falls back to the list', () => {
  assert.ok(scen.includes('if (d.clearpick) { S.overrides = api.clearPick(S.overrides, d.clearpick)'));
  const src = slice(scen, 'function restoreFocus(a) {', 'function keepFocus');
  const run = (found, cards, a) => {
    const focused = [], list = { focus: () => focused.push('list') };
    const ctx = vm.createContext({ findFid: () => found, C: { scenario: { querySelectorAll: () => cards } }, $: () => list });
    vm.runInContext(src + ';this.restoreFocus=restoreFocus;', ctx); ctx.restoreFocus(a); return focused;
  };
  const btn = { focus: () => { btn.hit = true; } }, card = { dataset: { machineGame: 'k1' }, querySelector: s => s === '.wi-pick' ? btn : null };
  run(null, [{ dataset: { machineGame: 'k0' }, querySelector: () => null }, card], { fid: 'clear:k1', game: 'k1' });
  assert.equal(btn.hit, true, 'the x of k1 is gone: first team button of k1');
  btn.hit = false; const kept = { focus: () => { kept.hit = true; } };
  run(kept, [card], { fid: 'clear:k1', game: 'k1' }); assert.ok(kept.hit && !btn.hit, 'a control that still exists keeps focus');
  assert.deepEqual(run(null, [], { fid: 'clear:k1', game: 'k1' }), ['list'], 'the matchup is gone (Locked picks only): the list');
  assert.ok(scen.includes('a cleared pick has no × button any more'));
});
check('11 CSS: cards of one grid row stretch to equal height (align-items:stretch), and the top line has the same minimum height with or without the x (42px, the global button height)', () => {
  assert.ok(css.includes('.wi-grid{align-items:stretch}.wi-card{align-self:stretch}.wi-meta{min-height:42px}'));
  assert.ok(css.indexOf('.wi-meta{min-height:42px}') > css.indexOf('.wi-meta{display:flex'), 'after the base rule');
  assert.ok(/\.wi-grid\{display:grid/.test(css) && !/\.wi-grid\{[^}]*align-items:(start|center|end)/.test(css));
});

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) { console.log('FAILED'); process.exitCode = 1; } else console.log('ALL PASS');
