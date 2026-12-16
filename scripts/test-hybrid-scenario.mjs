// FFFL-03a host test: the pure part of hybrid-scenario.js (What-If picks, scenario files, team-view derivations, shared-focus merge)
// against the unchanged shared engine. Run from app/:  node scripts/test-hybrid-scenario.mjs
// Node built-ins only. engine.js, espn-overlay.js, odds-history.js and hybrid-scenario.js are loaded into one vm context with no DOM,
// and the input is built from the pinned scripts/fixtures/week-13/season-2026.json and espn-current.json. One PASS line per check; exit code 1 on any failure.
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

const app = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ctx = vm.createContext({});
for (const f of ['number-format.js', 'engine.js', 'espn-overlay.js', 'odds-history.js', 'hybrid-scenario.js']) {
  vm.runInContext(fs.readFileSync(path.join(app, f), 'utf8'), ctx, { filename: f });
}
const E = ctx.FFFL, S = ctx.FFFL_HYBRID_SCENARIO;
const readJSON = f => JSON.parse(fs.readFileSync(path.join(app, 'scripts/fixtures/week-13', f), 'utf8'));
const plain = x => JSON.parse(JSON.stringify(x));   // objects made inside the vm context have another Object.prototype: compare as plain JSON
const near = (x, y, tol = 1e-6) => Math.abs(x - y) <= tol;

let failed = 0, passed = 0;
function check(name, fn) {
  try { fn(); passed++; console.log('PASS ' + name); }
  catch (e) { failed++; console.log('FAIL ' + name + ': ' + (e && e.message ? e.message.split('\n')[0] : e)); }
}
function info(text) { console.log('INFO ' + text); }

// ---------------------------------------------------------------- loading
check('pure part loads with no DOM and exports FFFL_HYBRID_SCENARIO', () => {
  assert.equal(typeof ctx.document, 'undefined');
  assert.equal(typeof S, 'object');
  assert.equal(typeof S.mount, 'undefined', 'the UI part must not exist without a document');
  for (const k of ['buildInput', 'prepare', 'projectedScores', 'lockTie', 'importScenario', 'exportScenario', 'teamModel', 'mergeFocus', 'resultView', 'workerForecast']) assert.equal(typeof S[k], 'function', k);
});
check('run counts: 20000 baseline, 10000 worker, 5000 fallback', () => {
  assert.deepStrictEqual(plain(S.RUNS), { baseline: 20000, worker: 10000, fallback: 5000 });
});
check('formatting helpers follow app.js:2 (p rule, rec, n, seedsLabel, esc)', () => {
  assert.equal(S.p(null), '—'); assert.equal(S.p(0), '0%'); assert.equal(S.p(100), '100%'); assert.equal(S.p(0.05), '0.1%'); assert.equal(S.p(0.04), '<0.1%');
  assert.equal(S.p(99.95), '>99.9%'); assert.equal(S.p(12.34), '12.3%');
  assert.equal(S.rec({ wins: 9, losses: 4, ties: 0 }), '9–4'); assert.equal(S.rec({ wins: 8, losses: 4, ties: 1 }), '8–4–1');
  assert.equal(S.n(7), '7.0'); assert.equal(S.seedsLabel(7), '#7'); assert.equal(S.seedsLabel(8), '8th · Out');
  for (const [s, t] of [[9, '9th · Out'], [10, '10th · Out'], [11, '11th · Out'], [12, '12th · Out']]) assert.equal(S.seedsLabel(s), t);
  assert.equal(S.esc('<b a="1">&\'x</b>'), '&lt;b a=&quot;1&quot;&gt;&amp;&#39;x&lt;/b&gt;'); assert.equal(S.esc(null), '');
});

const snapshot = readJSON('season-2026.json'), espn = readJSON('espn-current.json');
const snapshotText = JSON.stringify(snapshot);

// ---------------------------------------------------------------- input (app.js:15 refresh)
let input;
check('input: snapshot validated, ESPN overlay applied with the original label', () => {
  input = S.buildInput(snapshot, { json: espn });
  assert.equal(input.label, 'ESPN-integrated forecast');
  assert.ok(input.data.espnOverlay, 'overlay missing');
  assert.equal(input.data.completedWeek, snapshot.completedWeek);
  const pr = input.data.projections;
  assert.equal(pr.week, snapshot.completedWeek + 1);
  for (const t of input.data.teams) { assert.ok(Number.isFinite(pr.teams[t.id].starter)); assert.equal(pr.teams[t.id].note, 'ESPN current starters; no estimated substitutions'); }
  assert.equal(JSON.stringify(snapshot), snapshotText, 'buildInput must not change its argument');
});
const data = input.data;
check('input: overlay missing, failed or invalid keeps the snapshot with the original wording', () => {
  assert.equal(S.buildInput(snapshot).label, 'Published snapshot');
  assert.equal(S.buildInput(snapshot, { missing: true }).label, 'Published snapshot');
  assert.equal(S.buildInput(snapshot, { failed: true }).label, 'Published snapshot (ESPN overlay unavailable or invalid)');
  const bad = plain(espn); bad.baselineKey = 'x';
  const r = S.buildInput(snapshot, { json: bad });
  assert.equal(r.label, 'Published snapshot (ESPN overlay unavailable or invalid)');
  assert.equal(r.data.espnOverlay, undefined);
  assert.equal(S.buildInput(snapshot, { json: null }).label, 'Published snapshot (ESPN overlay unavailable or invalid)');
});
check('input: an invalid snapshot is rejected (the caller falls back to the bundled copy)', () => {
  const bad = plain(snapshot); bad.weeks[0] = { week: 1 };
  assert.throws(() => S.buildInput(bad, { json: espn }));
  assert.throws(() => S.bundledInput(undefined));
  const emb = vm.runInContext('typeof FFFL_EMBEDDED', ctx);
  assert.equal(emb, 'undefined'); // embedded.js is not loaded here; bundledInput is checked with the snapshot as a stand-in
  assert.equal(S.bundledInput(snapshot).label, 'Bundled offline snapshot');
});
check('status line: original wording, stale marker after the poll window', () => {
  const at = Date.parse(data.espnOverlay.collectedAt), mins = (data.espnOverlay.pollMinutes || 5) + 15;
  const fresh = S.statusLine(data, input.label, 20000, at + 1000), stale = S.statusLine(data, input.label, 20000, at + (mins + 1) * 60000);
  const head = `ESPN-integrated forecast · Week ${data.completedWeek} finalized · ${data.asOf} · ${(20000).toLocaleString()} modeled seasons · ESPN checked ${new Date(at).toLocaleString()}`;
  assert.ok(fresh.startsWith(head), fresh);
  assert.ok(!fresh.includes('stale'));
  assert.ok(stale.includes(' (stale: refresh overdue) · '), stale);
  assert.ok(/ · (live-conditioned|pre-game) model · \d+ min target$/.test(fresh), fresh);
  assert.equal(S.statusLine(snapshot, 'Published snapshot', 20000), `Published snapshot · Week ${snapshot.completedWeek} finalized · ${snapshot.asOf} · ${(20000).toLocaleString()} modeled seasons`);
});

// ---------------------------------------------------------------- baseline and cases
const m = S.prepare(data);
const base = m.base, gs = E.future(data);
const g = gs;                       // the remaining games, in engine order
const under = x => (S.favoriteOf(data, base, x) === x.a ? x.b : x.a);
const winners = ov => Object.fromEntries(Object.entries(ov).map(([k, o]) => [k, o.winner]));
check('baseline: prepare() runs 20000 modeled seasons and places all twelve teams', () => {
  assert.equal(base.runs, 20000);
  assert.ok(gs.length >= 4, 'need at least four remaining games for the opposite-picks case');
  assert.equal(m.projectedField.length, 12);
  assert.deepStrictEqual(plain(m.projectedField.map(t => t.seed)), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
  assert.equal(m.actual.length, 12); assert.equal(m.ranking.length, 12);
});

const cases = {};
check('cases: unpicked, forced upset, exact tie, exact scores, opposite picks, all model favorites, cleared week', () => {
  cases.unpicked = {};
  cases.upset = S.togglePick({}, g[0].key, under(g[0]));
  cases.tie = S.lockTie(data, base, {}, g[1].key);
  cases.scores = S.applyScores({}, g[2].key, '110.5', '98');
  const second = g[Math.min(4, g.length - 1)];                       // two games, one pick for each side: first game's a, second game's b
  cases.opposite = S.togglePick(S.togglePick({}, g[3].key, g[3].a), second.key, second.b);
  cases.favorites = S.modelFavorites(data, base, {});
  cases.cleared = S.clearWeek(data, S.modelFavorites(data, base, {}), 'all');
  assert.deepStrictEqual(plain(cases.cleared), {});
  assert.equal(Object.keys(cases.favorites).length, gs.length);
  assert.equal(Object.keys(cases.opposite).length, 2);
  for (const k of Object.keys(cases.favorites)) assert.ok(cases.favorites[k].winner);
  assert.notEqual(g[3].key, second.key);
  assert.equal(cases.opposite[g[3].key].winner, g[3].a); assert.equal(cases.opposite[second.key].winner, second.b);
});

// Specification of app.js:53 written out independently of the module under test.
function specScores(game, ov) {
  const ft = id => base.teams.find(t => t.id === id);
  let a = E.center(data, ft(game.a), game.week), b = E.center(data, ft(game.b), game.week);
  const o = ov[game.key] || {};
  if (Number.isFinite(o.a) && Number.isFinite(o.b)) return [o.a, o.b];
  if (o.winner === game.a && a <= b) a = b + .5;
  if (o.winner === game.b && b <= a) b = a + .5;
  return [a, b];
}
// Separately built overrides for the same seven cases (no call into the module under test): used for the independent checks below.
const ctr = (game, side) => E.center(data, base.teams.find(t => t.id === game[side]), game.week);
const literals = (() => {
  const second = g[Math.min(4, g.length - 1)], [tx, ty] = specScores(g[1], {}), tv = Math.round(tx + ty) / 2;
  return {
    unpicked: {},
    upset: { [g[0].key]: { winner: ctr(g[0], 'a') >= ctr(g[0], 'b') ? g[0].b : g[0].a } },
    tie: { [g[1].key]: { a: tv, b: tv } },
    scores: { [g[2].key]: { a: 110.5, b: 98 } },
    opposite: { [g[3].key]: { winner: g[3].a }, [second.key]: { winner: second.b } },
    favorites: Object.fromEntries(gs.map(game => [game.key, { winner: ctr(game, 'a') >= ctr(game, 'b') ? game.a : game.b }])),
    cleared: {}
  };
})();
check('the module builds the same overrides as separately written literals for all seven cases', () => {
  for (const name of Object.keys(literals)) assert.deepStrictEqual(plain(cases[name]), plain(literals[name]), name);
});
check('score rules match app.js:53 for every game in every case (winner-only +0.5, exact scores, tie)', () => {
  for (const [name, ov] of Object.entries(cases)) for (const game of gs) assert.deepStrictEqual(plain(S.projectedScores(data, base, ov, game)), plain(specScores(game, ov)), `${name} ${game.key}`);
  const up = cases.upset, game = g[0], [x, y] = S.projectedScores(data, base, up, game), und = under(game);
  assert.ok(und === game.a ? x > y : y > x, 'the picked underdog must win the projected score');
  const [x0, y0] = S.projectedScores(data, base, {}, game);
  assert.ok(und === game.a ? x0 <= y0 : y0 <= x0, 'unpicked, the favorite leads');
  assert.equal(S.cardWinner(game, up[game.key]), und);
  assert.equal(S.cardWinner(game, {}), ''); assert.equal(S.cardWinner(game, undefined), '');
});
check('tie lock is Math.round(x+y)/2 of the projected scores, and exact scores decide cardWinner (app.js:51-52, :67)', () => {
  const game = g[1], [x, y] = S.projectedScores(data, base, {}, game), v = Math.round((x + y)) / 2, o = cases.tie[game.key];
  assert.deepStrictEqual(plain(o), { a: v, b: v });
  assert.equal(S.cardWinner(game, o), 'tie');
  assert.equal(S.cardWinner(g[2], cases.scores[g[2].key]), g[2].a);
  assert.equal(S.cardWinner(g[2], { a: 90, b: 98 }), g[2].b);
  // a winner pick first, then Lock tie: the tie uses the pick-adjusted projected scores
  const picked = S.togglePick({}, game.key, under(game)), [px_, py_] = S.projectedScores(data, base, picked, game);
  assert.deepStrictEqual(plain(S.lockTie(data, base, picked, game.key)[game.key]), { a: Math.round(px_ + py_) / 2, b: Math.round(px_ + py_) / 2 });
  assert.throws(() => S.lockTie(data, base, {}, '99:no:pe'));
});
check('exact-score input parsing: both fields required and finite (app.js:67)', () => {
  assert.equal(S.parseScores('', '5'), null); assert.equal(S.parseScores('5', ''), null); assert.equal(S.parseScores('x', '5'), null); assert.equal(S.parseScores('Infinity', '5'), null);
  assert.deepStrictEqual(plain(S.parseScores('0', '0')), { a: 0, b: 0 }); assert.deepStrictEqual(plain(S.parseScores('101.5', '99')), { a: 101.5, b: 99 });
  assert.throws(() => S.applyScores({}, g[0].key, '', '3'), /Enter both scores first/);
});
check('pick toggling: tap again returns to the model; inputs are never mutated; clear and clear-week', () => {
  const frozen = Object.freeze({});
  const a = S.togglePick(frozen, g[0].key, g[0].a);
  assert.equal(a[g[0].key].winner, g[0].a);
  assert.deepStrictEqual(plain(S.togglePick(a, g[0].key, g[0].a)), {});
  assert.equal(S.togglePick(a, g[0].key, g[0].b)[g[0].key].winner, g[0].b);
  assert.deepStrictEqual(plain(S.clearPick(a, g[0].key)), {});
  assert.equal(S.lockedCount(a), 1);
  const fav = S.modelFavorites(data, base, {});
  assert.deepStrictEqual(plain(S.clearWeek(data, fav, 9999)), plain(fav), 'clearing a week with no games changes nothing');
  assert.deepStrictEqual(plain(S.clearWeek(data, fav, gs[0].week)), {});
  assert.equal(S.favoriteOf(data, base, g[0]) === g[0].a || S.favoriteOf(data, base, g[0]) === g[0].b, true);
  for (const game of gs) { const w = fav[game.key].winner; assert.equal(w, S.favoriteOf(data, base, game)); }
});

// ---------------------------------------------------------------- projected bracket and standings (app.js:57)
check('result view wiring: order equals FFFL.deterministic (same call, so a wiring check only); unpicked equals the baseline projection', () => {
  for (const [name, ov] of Object.entries(cases)) {
    const v = S.resultView(m, ov, null, data.teams[0].id), det = E.deterministic(data, ov);
    assert.deepStrictEqual(plain(v.order.map(t => [t.id, t.seed, t.wins, t.losses, t.ties])), plain(det.map(t => [t.id, t.seed, t.wins, t.losses, t.ties])), name);
    assert.deepStrictEqual(plain(v.rows.map(r => r.id)), plain(det.map(t => t.id)), name);
    assert.equal(v.rows.reduce((s, r) => s + r.delta, 0), 0, name + ': seed changes are a permutation');
  }
  const v0 = S.resultView(m, {}, undefined, data.teams[0].id);
  assert.ok(v0.rows.every(r => r.delta === 0));
  assert.equal(v0.odds, base, 'unpicked: odds are the baseline forecast');
  assert.deepStrictEqual(plain(v0.order.map(t => t.id)), plain(base.projected.map(t => t.id)));
  assert.equal(S.resultView(m, cases.upset, null, data.teams[0].id).odds, null, 'locked picks without a forecast show pending odds');
});
// Independent recomputation of the projected standings: finalized records from E.standings, each remaining game decided by the expected-score
// centers (specScores) and the pick rules, then wins + ties/2, points for, id; the two division leaders take seeds 1-2 (engine rules, not its code).
function specOrder(ov) {
  const ts = E.standings(data), by = Object.fromEntries(ts.map(t => [t.id, t]));
  for (const game of gs) {
    const [x, y] = specScores(game, ov), a = by[game.a], b = by[game.b];
    a.pf += x; a.pa += y; b.pf += y; b.pa += x;
    if (x > y) { a.wins++; b.losses++; } else if (y > x) { b.wins++; a.losses++; } else { a.ties++; b.ties++; }
  }
  const score = t => t.wins + t.ties / 2, cmp = (p, q) => score(q) - score(p) || q.pf - p.pf || p.id.localeCompare(q.id);
  const sorted = ts.slice().sort(cmp), champs = [...new Set(sorted.map(t => t.division))].map(dv => sorted.find(t => t.division === dv)).sort(cmp);
  return champs.concat(sorted.filter(t => !champs.includes(t)));
}
check('projected order and records equal an independent recomputation (standings + expected-score centers + tiebreaks) for every case', () => {
  for (const [name, ov] of Object.entries(cases)) {
    const spec = specOrder(literals[name]), v = S.resultView(m, ov, null, data.teams[0].id);
    assert.deepStrictEqual(plain(v.order.map(t => [t.id, t.seed, t.wins, t.losses, t.ties])), plain(spec.map((t, i) => [t.id, i + 1, t.wins, t.losses, t.ties])), name);
    for (let i = 0; i < spec.length; i++) assert.ok(near(v.order[i].pf, spec[i].pf), `${name}: PF of ${spec[i].id}`);
  }
  assert.deepStrictEqual(plain(base.projected.map(t => t.id)), plain(specOrder({}).map(t => t.id)), 'the baseline projection (unpicked) is the same order');
});
check('forced upset: the underdog gains a win and the favorite loses one in the projected standings', () => {
  const game = g[0], und = under(game), fav = und === game.a ? game.b : game.a;
  const d0 = E.deterministic(data, {}), d1 = E.deterministic(data, cases.upset), get = (d, id) => d.find(t => t.id === id);
  assert.equal(get(d1, und).wins, get(d0, und).wins + 1); assert.equal(get(d1, fav).wins, get(d0, fav).wins - 1);
  assert.equal(S.resultView(m, cases.upset, null, und).watch.record, S.rec(get(d1, und)));
});
check('exact tie: both teams get a tie in the projected standings', () => {
  const game = g[1], d0 = E.deterministic(data, {}), d1 = E.deterministic(data, cases.tie), get = (d, id) => d.find(t => t.id === id);
  for (const id of [game.a, game.b]) assert.equal(get(d1, id).ties, get(d0, id).ties + 1);
});
check('status text wording (pending, error, conditional, baseline)', () => {
  assert.equal(S.statusText(true, '', 1, null, base), 'Updating conditional playoff odds…');
  assert.equal(S.statusText(false, 'boom', 1, null, base), 'boom');
  assert.equal(S.statusText(false, '', 2, { runs: 10000 }, base), 'Conditional odds · ' + (10000).toLocaleString() + ' simulations');
  assert.equal(S.statusText(false, '', 0, base, base), 'Baseline model · ' + (20000).toLocaleString() + ' simulations');
  assert.equal(S.statusText(false, '', 2, null, base), 'Conditional odds · 0 simulations');
});

// ---------------------------------------------------------------- forecasts: invariants for every case, exact parity for two
function invariants(f, name) {
  const n = f.teams.length;
  assert.equal(n, 12, name);
  for (let slot = 0; slot < n; slot++) assert.ok(near(f.teams.reduce((s, t) => s + t.distribution[slot], 0), 100), `${name}: slot ${slot + 1} sums to 100%`);
  for (const t of f.teams) assert.ok(near(t.distribution.reduce((s, x) => s + x, 0), 100), `${name}: ${t.id} distribution sums to 100%`);
  assert.ok(near(f.teams.reduce((s, t) => s + t.play, 0), 700), `${name}: seven qualifiers per run (play sums to 700%)`);
  assert.ok(near(f.teams.reduce((s, t) => s + t.bye, 0), 100), `${name}: one bye per run`);
  assert.ok(near(f.teams.reduce((s, t) => s + t.top4, 0), 400), `${name}: four top seeds per run`);
  for (const t of f.teams) assert.ok(near(t.play, t.distribution.slice(0, 7).reduce((s, x) => s + x, 0)), `${name}: play is the top seven`);
}
const f2000 = {};
check('forecast per case: seven qualifiers and one bye in every run total; picks decide games', () => {
  for (const [name, ov] of Object.entries(cases)) {
    const f = f2000[name] = E.forecast(data, ov, 2000);
    invariants(f, name);
    assert.deepStrictEqual(plain(f.projected.map(t => t.id)), plain(E.deterministic(data, ov).map(t => t.id)), name + ': forecast.projected is the deterministic order');
    for (const game of f.games) {
      const o = ov[game.key];
      if (!o) continue;
      if (Number.isFinite(o.a) && Number.isFinite(o.b)) {
        if (o.a === o.b) assert.ok(game.pA === 0 && game.pB === 0, `${name}: an exact tie is neither side's win`);
        else assert.ok(o.a > o.b ? game.pA === 100 : game.pB === 100, `${name}: exact scores decide ${game.key}`);
      } else assert.equal(o.winner === game.a ? game.pA : game.pB, 100, `${name}: the picked winner wins every run of ${game.key}`);
    }
  }
});
// The worker wrapper itself is validate + forecast, so equality is only meaningful across the request path: the module's request (JSON-cloned like
// the worker's structured clone, data validated again) against a direct FFFL.forecast on a separate copy of the data with separately built overrides.
info('worker parity: all 7 cases x 2 forecasts x 10000 runs (every case is checked, so no case is skipped)');
check('worker request path equals a direct FFFL.forecast(copy of data, separately built overrides, 10000) exactly, for all seven cases', () => {
  const before = JSON.stringify(data), dataCopy = plain(data);
  for (const [name, ov] of Object.entries(cases)) {
    const req = S.workerRequest(data, ov);
    assert.equal(req.runs, 10000);
    assert.deepStrictEqual(plain(req.overrides), plain(literals[name]), name + ': request overrides');
    const viaWorker = S.workerForecast(JSON.parse(JSON.stringify(req))), direct = E.forecast(dataCopy, plain(literals[name]), 10000);
    assert.equal(direct.runs, 10000);
    assert.deepStrictEqual(plain(viaWorker), plain(direct), name);
    invariants(direct, name + ' (10000)');
  }
  assert.equal(JSON.stringify(data), before, 'forecasting must not change the input data');
});
check('main-thread fallback uses 5000 runs and equals FFFL.forecast(data, overrides, 5000)', () => {
  const ov = cases.upset, f = S.fallbackForecast(data, ov);
  assert.equal(f.runs, 5000);
  assert.deepStrictEqual(plain(f), plain(E.forecast(data, ov, 5000)));
});
check('result view with a forecast: odds per team and the watch card', () => {
  const f = f2000.upset, watchId = data.teams[3].id, v = S.resultView(m, cases.upset, f, watchId);
  for (const r of v.rows) assert.equal(r.play, f.teams.find(t => t.id === r.id).play);
  assert.equal(v.watch.id, watchId); assert.equal(v.watch.play, f.teams.find(t => t.id === watchId).play);
  assert.equal(v.rows.filter(r => r.watched).length, 1);
  assert.equal(v.watch.seed, v.order.find(t => t.id === watchId).seed);
  assert.equal(S.resultView(m, cases.upset, f, 'nobody').watch.id, v.order[0].id, 'unknown watch id falls back to the first seed like app.js:57');
});

// ---------------------------------------------------------------- scenario files (app.js:67)
check('import accepts an original-format export round trip', () => {
  for (const [name, ov] of Object.entries(cases)) {
    const file = JSON.parse(JSON.stringify(S.exportScenario(data, ov)));
    assert.deepStrictEqual(Object.keys(file), ['season', 'completedWeek', 'overrides'], name);
    assert.equal(file.season, data.season); assert.equal(file.completedWeek, data.completedWeek);
    assert.deepStrictEqual(plain(S.importScenario(data, file)), plain(ov), name);
  }
  for (const k of Object.keys(cases.favorites)) assert.match(k, /^\d+:[-a-z0-9]+:[-a-z0-9]+$/, 'game keys are week:a:b');
});
check('import rejects a different snapshot, an unknown key and an invalid override, leaving the current picks unchanged', () => {
  const current = Object.freeze({ ...cases.favorites }), snap = JSON.stringify(current), game = g[0], good = { winner: game.a };
  const bad = {
    'other completedWeek': { season: data.season, completedWeek: data.completedWeek + 1, overrides: { [game.key]: good } },
    'other season': { season: data.season + 1, completedWeek: data.completedWeek, overrides: { [game.key]: good } },
    'no overrides': { season: data.season, completedWeek: data.completedWeek },
    'overrides not an object': { season: data.season, completedWeek: data.completedWeek, overrides: 'x' },
    'unknown key': { season: data.season, completedWeek: data.completedWeek, overrides: { '99:aa:bb': good } },
    'past game key': { season: data.season, completedWeek: data.completedWeek, overrides: { [`1:${data.weeks[0].games[0].a}:${data.weeks[0].games[0].b}`]: good } },
    'winner not in the game': { season: data.season, completedWeek: data.completedWeek, overrides: { [game.key]: { winner: 'nobody' } } },
    'one score only': { season: data.season, completedWeek: data.completedWeek, overrides: { [game.key]: { a: 100 } } },
    'non-finite score': { season: data.season, completedWeek: data.completedWeek, overrides: { [game.key]: { a: 100, b: null } } },
    'null override': { season: data.season, completedWeek: data.completedWeek, overrides: { [game.key]: null } },
    'one bad entry among good ones': { season: data.season, completedWeek: data.completedWeek, overrides: { [game.key]: good, [g[1].key]: { winner: 'nobody' } } },
    'not an object': null
  };
  for (const [name, file] of Object.entries(bad)) {
    let overrides = current;
    try { overrides = S.importScenario(data, file); assert.fail('accepted'); } catch (e) { assert.notEqual(e.message, 'accepted', name + ' was accepted'); assert.match(e.message, /different snapshot|Invalid scenario game/, name); }
    assert.equal(overrides, current, name + ': state must be untouched');
    assert.equal(JSON.stringify(current), snap, name);
  }
  assert.throws(() => S.importScenario(data, bad['unknown key']), /Invalid scenario game/);
  assert.throws(() => S.importScenario(data, bad['other completedWeek']), /different snapshot/);
});

// ---------------------------------------------------------------- team views (app.js:49)
check('team views for every team: schedule, pivotal game, rooting rows, spoiler rows and thresholds', () => {
  const kinds = { clinched: [], bubble: [], spoiler: [] };
  for (const t of data.teams) {
    const tm = S.teamModel(m, t.id), ft = base.teams.find(x => x.id === t.id), mine = base.games.filter(x => x.a === t.id || x.b === t.id);
    assert.equal(tm.schedule.length, mine.length, t.id);
    assert.equal(tm.projectedSeed, m.projectedField.find(x => x.id === t.id).seed);
    assert.equal(tm.focus, ft.play >= 95 ? (m.actual.find(x => x.id === t.id).seed <= 2 ? 'bye' : 'top4') : 'play');
    assert.equal(tm.metricName, tm.focus === 'bye' ? 'No. 1 seed' : tm.focus === 'top4' ? 'Top-four seed' : 'Playoffs');
    if (mine.length) {
      assert.equal(tm.schedule.filter(x => x.pivotal).length, 1, t.id + ': exactly one Pivotal game');
      const maxSwing = Math.max(...mine.map(x => Math.abs(S.seedImpact(x, t.id))));
      assert.equal(Math.abs(S.seedImpact(tm.critical, t.id)), maxSwing, t.id);
      const next = mine[0], weekGames = base.games.filter(x => x.week === next.week);
      assert.equal(tm.guide.length, weekGames.length, t.id + ': one rooting row per game of the next week');
      for (let i = 1; i < tm.guide.length; i++) assert.ok(tm.guide[i - 1].impact >= tm.guide[i].impact, t.id + ': rooting rows sorted by impact');
      for (const r of tm.guide) {
        const x = r.g.conditional[0].teams[t.id][tm.focus], y = r.g.conditional[1].teams[t.id][tm.focus];
        assert.equal(r.impact, Math.abs(x - y)); assert.equal(r.who, x >= y ? r.g.a : r.g.b);
      }
      for (const x of tm.schedule) {
        assert.equal(x.opp, x.g.a === t.id ? x.g.b : x.g.a);
        assert.equal(x.prob, x.g.a === t.id ? x.g.pA : x.g.pB);
        const wi = x.g.conditional[x.g.a === t.id ? 0 : 1].teams[t.id], li = x.g.conditional[x.g.a === t.id ? 1 : 0].teams[t.id];
        assert.equal(x.win, wi); assert.equal(x.loss, li);
        assert.equal(x.swing, wi.meanSeed == null || li.meanSeed == null ? 0 : li.meanSeed - wi.meanSeed);
      }
    }
    assert.equal(tm.showSpoilers, ft.play < 75 || (data.standingsCheck[t.id].espnPlayoffPct ?? 100) < 75, t.id);
    for (const s of tm.spoilers) { assert.ok(s.own < 10, t.id + ' own benefit under 10 pp'); assert.ok(s.ob - s.oa >= 10, t.id + ' opponent impact at least 10 pp'); }
    // every game that meets both thresholds is listed
    const expected = mine.filter(x => {
      const o = x.a === t.id ? x.b : x.a, of = base.teams.find(y => y.id === o).play >= 95 ? (m.actual.find(y => y.id === o).seed <= 2 ? 'bye' : 'top4') : 'play';
      const own = (x.conditional[x.a === t.id ? 0 : 1].teams[t.id].play) - (x.conditional[x.a === t.id ? 1 : 0].teams[t.id].play);
      const oa = x.conditional[x.a === t.id ? 0 : 1].teams[o][of], ob = x.conditional[x.a === t.id ? 1 : 0].teams[o][of];   // opponent's odds if this team wins / loses
      return own < 10 && ob - oa >= 10;
    }).length;
    assert.equal(tm.spoilers.length, expected, t.id + ': spoiler rows');
    if (ft.play >= 95) kinds.clinched.push(t.id); else if (ft.play >= 5 && ft.play < 95) kinds.bubble.push(t.id);
    if (tm.showSpoilers) kinds.spoiler.push(t.id + (tm.spoilers.length ? `(${tm.spoilers.length} rows)` : '(no rows)'));
  }
  info('teams with play >= 95 %: ' + kinds.clinched.join(', '));
  info('bubble teams (5-95 %): ' + kinds.bubble.join(', '));
  info('teams showing the spoiler watch: ' + kinds.spoiler.join(', '));
});

// ---------------------------------------------------------------- shared focus (decision 4, choice B)
check('shared focus merge: only `focus` changes; width, favorites and other fields are kept; absent key becomes {focus}', () => {
  const orig = '{"focus":"dak","favorites":["dak","got"],"width":"standard","extra":{"a":1}}';
  const next = JSON.parse(S.mergeFocus(orig, 'got'));
  assert.deepStrictEqual(plain(next), { focus: 'got', favorites: ['dak', 'got'], width: 'standard', extra: { a: 1 } });
  assert.deepStrictEqual(Object.keys(next), ['focus', 'favorites', 'width', 'extra'], 'key order kept');
  assert.deepStrictEqual(plain(JSON.parse(S.mergeFocus(null, 'got'))), { focus: 'got' });
  assert.deepStrictEqual(plain(JSON.parse(S.mergeFocus('{"width":"wide"}', 'got'))), { width: 'wide', focus: 'got' });
  assert.deepStrictEqual(plain(JSON.parse(S.mergeFocus('null', 'got'))), { focus: 'got' });
  assert.deepStrictEqual(plain(JSON.parse(S.mergeFocus('[1,2]', 'got'))), { focus: 'got' });
  assert.equal(S.mergeFocus('{not json', 'got'), null, 'unparseable text is left alone');
});

// ---------------------------------------------------------------- correction round
check('score field values are escaped (XSS payload in an imported override cannot reach the attribute)', () => {
  const game = g[0], payload = 'x" autofocus onfocus="alert(1)', tags = '<img src=x onerror=alert(1)>';
  const file = { season: data.season, completedWeek: data.completedWeek, overrides: { [game.key]: { winner: game.a, a: payload, b: tags } } };
  const imported = S.importScenario(data, file);                   // like the original, a valid winner makes the entry acceptable
  const a = S.scoreFieldValue(imported[game.key], 'a'), b = S.scoreFieldValue(imported[game.key], 'b');
  assert.ok(!a.includes('"') && !b.includes('<') && !b.includes('>'), a + ' | ' + b);
  assert.equal(a, 'x&quot; autofocus onfocus=&quot;alert(1)');
  assert.equal(b, '&lt;img src=x onerror=alert(1)&gt;');
  assert.equal(S.scoreFieldValue({ a: 110.5 }, 'a'), '110.5'); assert.equal(S.scoreFieldValue({ a: 0 }, 'a'), '0');
  assert.equal(S.scoreFieldValue({ winner: 'x' }, 'a'), ''); assert.equal(S.scoreFieldValue(undefined, 'b'), '');
});
check('status text is rewritten only when it changes (live region helper)', () => {
  assert.equal(S.textIfChanged('Baseline model · 20,000 simulations', 'Baseline model · 20,000 simulations'), null);
  assert.equal(S.textIfChanged('', 'Updating conditional playoff odds…'), 'Updating conditional playoff odds…');
  assert.equal(S.textIfChanged('Updating conditional playoff odds…', 'Conditional odds · 10,000 simulations'), 'Conditional odds · 10,000 simulations');
  assert.equal(S.textIfChanged('a', ''), '');
});
check('default team focus order: original focus, own saved team, dak, first team', () => {
  const ids = data.teams.map(t => t.id), other = ids.find(id => id !== 'dak'), third = ids.find(id => id !== 'dak' && id !== other);
  assert.ok(ids.includes('dak') && ids[0] !== 'dak', 'pinned data: dak exists and is not the first team (the case the fix is about)');
  assert.equal(S.defaultFocus(ids, other, third), other);          // portal focus wins
  assert.equal(S.defaultFocus(ids, 'nobody', third), third);       // then the preview's own team
  assert.equal(S.defaultFocus(ids, undefined, undefined), 'dak');  // fresh profile: the original's default
  assert.equal(S.defaultFocus(ids, null, 'nobody'), 'dak');
  assert.equal(S.defaultFocus(['x', 'y'], null, null), 'x');       // no dak in the data: first team
});
check('week-scoped clearWeek on a two-week slate: picks in the other week survive', () => {
  const d2 = plain(snapshot);
  d2.completedWeek = snapshot.completedWeek - 1;
  for (const k of ['projections', 'projectionWeeks', 'liveModel', 'espnOverlay']) delete d2[k];
  for (const game of d2.weeks[d2.completedWeek].games) { game.scoreA = null; game.scoreB = null; }
  d2.standingsCheck = Object.fromEntries(E.standings(d2).map(t => [t.id, { wins: t.wins, losses: t.losses, ties: t.ties, pf: t.pf, pa: t.pa, espnPlayoffPct: null }]));
  E.validate(d2);
  const m2 = S.prepare(d2, 1000), weeks = S.weeksOf(d2);
  assert.deepStrictEqual(plain(weeks), [d2.completedWeek + 1, d2.completedWeek + 2]);
  const all = S.modelFavorites(d2, m2.base, {}), w1 = weeks[0], w2 = weeks[1], keysOf = (ov, w) => Object.keys(ov).filter(k => k.startsWith(w + ':')).length;
  assert.equal(Object.keys(all).length, 12);
  const noW1 = S.clearWeek(d2, all, w1), noW2 = S.clearWeek(d2, all, w2);
  assert.equal(keysOf(noW1, w1), 0); assert.equal(keysOf(noW1, w2), 6);
  assert.equal(keysOf(noW2, w2), 0); assert.equal(keysOf(noW2, w1), 6);
  assert.deepStrictEqual(plain(S.clearWeek(d2, all, 'all')), {});
  assert.equal(Object.keys(all).length, 12, 'the input overrides are not mutated');
  assert.throws(() => S.importScenario(d2, S.exportScenario(data, cases.favorites)), /different snapshot/);
  assert.deepStrictEqual(plain(S.importScenario(d2, JSON.parse(JSON.stringify(S.exportScenario(d2, all))))), plain(all));
  const tm = S.teamModel(m2, d2.teams[0].id);
  assert.equal(tm.schedule.length, 2); assert.equal(tm.guide.length, 6, 'rooting rows cover only the next week');
});

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) { console.log('FAILED'); process.exitCode = 1; } else console.log('ALL PASS');
