// FFFL-03b host test: the pure part of hybrid-league.js (Playoff picture, Standings, Power rankings, Results) and the shared baseline of
// hybrid-scenario.js, against the unchanged shared engine. Run from app/:  node scripts/test-hybrid-league.mjs
// Node built-ins only. engine.js, espn-overlay.js, odds-history.js, hybrid-scenario.js and hybrid-league.js are loaded into one vm context with
// no DOM, and the input is built from the pinned scripts/fixtures/week-13/season-2026.json and espn-current.json (the weekly comparison uses the pinned
// scripts/fixtures/week-13/history/week-12.json). Expectations are written separately from the module under test: they are recomputed here from engine calls and
// from the raw data with their own code. One PASS line per check; exit code 1 on any failure.
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { resolveTokens } from './css-tokens.mjs';

const app = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = f => fs.readFileSync(path.join(app, f), 'utf8');
const ctx = vm.createContext({});
for (const f of ['number-format.js', 'engine.js', 'espn-overlay.js', 'odds-history.js', 'hybrid-scenario.js', 'hybrid-league.js']) vm.runInContext(read(f), ctx, { filename: f });
const E = ctx.FFFL, S = ctx.FFFL_HYBRID_SCENARIO, L = ctx.FFFL_HYBRID_LEAGUE;
const readJSON = f => JSON.parse(read('scripts/fixtures/week-13/' + f));
const plain = x => JSON.parse(JSON.stringify(x));   // objects made inside the vm context have another Object.prototype: compare as plain JSON

let failed = 0, passed = 0;
function check(name, fn) {
  try { fn(); passed++; console.log('PASS ' + name); }
  catch (e) { failed++; console.log('FAIL ' + name + ': ' + (e && e.message ? e.message.split('\n')[0] : e)); }
}
async function acheck(name, fn) {
  try { await fn(); passed++; console.log('PASS ' + name); }
  catch (e) { failed++; console.log('FAIL ' + name + ': ' + (e && e.message ? e.message.split('\n')[0] : e)); }
}
function info(text) { console.log('INFO ' + text); }

// ---------------------------------------------------------------- loading
check('pure part loads with no DOM and exports FFFL_HYBRID_LEAGUE', () => {
  assert.equal(typeof ctx.document, 'undefined');
  assert.equal(typeof L, 'object');
  assert.equal(typeof L.mount, 'undefined', 'the UI part must not exist without a document');
  for (const k of ['overviewModel', 'standingsModel', 'cfpScore', 'rankingsModel', 'priorComparisonModel', 'loadPrior', 'resultsModel', 'priorUrl', 'rankingsSub', 'spoken']) assert.equal(typeof L[k], 'function', k);
  for (const k of ['sharedBaseline', 'hasBaseline', 'prepare']) assert.equal(typeof S[k], 'function', k);
});
check('hybrid-league.js without hybrid-scenario.js exports nothing (the preview reports the module as missing)', () => {
  const c2 = vm.createContext({});
  for (const f of ['engine.js', 'hybrid-league.js']) vm.runInContext(read(f), c2, { filename: f });
  assert.equal(typeof c2.FFFL_HYBRID_LEAGUE, 'undefined');
});
const leagueSrc = read('hybrid-league.js');
const leagueCode = leagueSrc.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '').replace(/\s\/\/ .*$/gm, '');   // code without comments
check('hybrid-league.js never touches storage; the Front Office link is the only grade content (choice B)', () => {
  for (const w of ['localStorage', 'sessionStorage', 'indexedDB', 'document.cookie']) assert.ok(!leagueCode.includes(w), w);
  assert.ok(!/front-office\.js|FFFL_FRONT_OFFICE|overviewGrades/.test(leagueCode), 'must not load or mount front-office.js');
  assert.equal(L.TEXT.gradesHref, 'index.html#foleague');
  assert.equal(L.TEXT.gradesLink, 'Leaderboard');
  assert.equal(leagueCode.split('index.html#foleague').length - 1, 1);
});

// ---------------------------------------------------------------- wording is the original's (app.js source is the reference)
const appSrc = read('app.js');
const inSrc = s => appSrc.includes(s) || appSrc.includes(s.replace(/&/g, '&amp;'));
check('static titles, subtitles, headers and notes appear verbatim in app.js', () => {
  const T = L.TEXT;
  for (const k of ['fieldTitle', 'fieldSub', 'expectedSummary', 'expectedNote', 'bracketTitle', 'watchTitle', 'watchSub', 'watchEmpty', 'standingsTitle', 'standingsSub',
    'rankingsTitle', 'historyTitle', 'historyNote', 'priorTitle', 'howTitle', 'howNote', 'resultsTitle']) assert.ok(inSrc(T[k]), k + ': ' + T[k]);
  for (const h of [...T.fieldHeads, ...T.expectedHeads, ...T.standingsHeads.filter(x => x !== 'Division')]) assert.ok(appSrc.includes("'" + h + "'"), 'header ' + h);   // UI7b 5: Division is new (no app.js counterpart)
  for (const [a, b] of T.howMetrics) assert.ok(appSrc.includes(`metric('${a}','${b}')`), a + ' ' + b);
  assert.ok(appSrc.includes('aria-label="' + T.resultsLabel + '"'));
  for (const k of ['loading', 'none', 'unavailable']) assert.ok(appSrc.includes(L.PRIOR[k]), k);
  for (const h of ['Rank', 'Team', 'Trend', 'Record', 'All-play', 'SOR surplus', 'PF', 'Score']) assert.ok(appSrc.includes("'" + h + "'"), 'rankings header ' + h);
});
check('the three weekly-comparison wordings and the added Results line, as literals', () => {
  assert.equal(L.PRIOR.loading, 'Loading previous-week archive…');
  assert.equal(L.PRIOR.none, 'No prior completed week.');
  assert.equal(L.PRIOR.unavailable, 'Previous-week archive unavailable. Ranking trends above still use completed game history.');
  assert.equal(L.TEXT.notPlayed, 'Not played yet');
  assert.equal(L.TEXT.computing, 'Computing the baseline forecast (' + (20000).toLocaleString() + ' modeled seasons)…');
});

// ---------------------------------------------------------------- input (app.js:15 refresh) and the pinned snapshot
const snapshot = readJSON('season-2026.json'), espn = readJSON('espn-current.json');
const input = S.buildInput(snapshot, { json: espn }), data = input.data;
check('input: pinned snapshot is week 13 of 14 with the ESPN overlay applied', () => {
  assert.equal(input.label, 'ESPN-integrated forecast');
  assert.equal(data.completedWeek, 13); assert.equal(data.regularSeasonWeeks, 14); assert.equal(data.teams.length, 12);
  assert.ok(data.weeks.some(w => w.week > data.completedWeek), 'needs weeks after the completed week');
});

// ---------------------------------------------------------------- independent expectations (own code, raw data, engine calls)
const lit = t => `${t.wins}–${t.losses}${t.ties ? '–' + t.ties : ''}`;       // record text, written out
function tally(d) {                                                          // standings from the raw weeks
  const r = Object.fromEntries(d.teams.map(t => [t.id, { id: t.id, division: t.division, wins: 0, losses: 0, ties: 0, pf: 0, pa: 0 }]));
  for (const wk of d.weeks) {
    if (wk.week > d.completedWeek) continue;
    for (const g of wk.games) {
      const a = r[g.a], b = r[g.b];
      a.pf += g.scoreA; a.pa += g.scoreB; b.pf += g.scoreB; b.pa += g.scoreA;
      if (g.scoreA > g.scoreB) { a.wins++; b.losses++; } else if (g.scoreB > g.scoreA) { b.wins++; a.losses++; } else { a.ties++; b.ties++; }
    }
  }
  return r;
}
function seeded(r) {                                                         // division winners first, then record and points for
  const wt = t => t.wins + t.ties / 2, cmp = (a, b) => wt(b) - wt(a) || b.pf - a.pf || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  const sorted = Object.values(r).sort(cmp), divs = [...new Set(sorted.map(t => t.division))];
  const champs = divs.map(dv => sorted.find(t => t.division === dv)).sort(cmp);
  return champs.concat(sorted.filter(t => !champs.includes(t)));
}
const trendText = d => d > 0 ? '↑' + d : d < 0 ? '↓' + (-d) : '—';
const dirText = d => d > 0 ? 'up' : d < 0 ? 'down' : '';
// UI8c (own code, not the module's): R1 percentage text, R4 signed text with the sign taken from the ROUNDED value (zero has no sign, a negative uses U+2212)
function pctText(x) {
  if (x == null) return '—';
  if (x === 0) return '0%';
  if (x === 100) return '100%';
  const t = x.toFixed(1);
  if (Number(t) === 0) return '<0.1%';
  if (t === '100.0') return '>99.9%';
  return t + '%';
}
function signedText(x, digits) {
  const t = x.toFixed(digits), r = Number(t);
  return r === 0 ? (0).toFixed(digits) : r > 0 ? '+' + t : '−' + t.slice(1);
}
const ppText = d => signedText(d, 1) + ' pp';
function halfEven(power) {                                                   // one decimal of power*1000, ties to even
  const x = power * 1000, fl = Math.floor(x), fr = x - fl;
  const r = Math.abs(fr - 0.5) < 1e-9 ? (fl % 2 === 0 ? fl : fl + 1) : Math.round(x);
  return (r / 10).toFixed(1);
}
const rawTally = tally(data), rawSeeded = seeded(rawTally);

// The reference baseline, computed here BEFORE the call counter is installed: the same forecast the original runs at app.js:10-13.
const ref = E.forecast(data, {}, 20000);
const refCounts = ref.teams.map(t => t.distribution.map(x => Math.round(x * ref.runs / 100)));
const refPlaces = ctx.FFFL_ODDS.projectedSeeds(ref.teams, refCounts);
const refField = ref.teams.map((t, i) => ({ t, seed: refPlaces[i] })).sort((a, b) => a.seed - b.seed);

// ---------------------------------------------------------------- one shared baseline (decision 1, D2, D5)
const realForecast = E.forecast, calls = [];
E.forecast = function (...a) { calls.push(a[2]); return realForecast.apply(this, a); };
let m;
check('shared baseline: two accessor calls plus the Playoff picture start exactly one 20,000-run forecast', () => {
  assert.equal(S.hasBaseline(input), false);
  assert.equal(S.hasBaseline(undefined), false);
  calls.length = 0;
  m = S.sharedBaseline(input);
  const again = S.sharedBaseline(input), sameData = S.sharedBaseline({ data: input.data, label: 'another label' });
  const om = L.overviewModel(m), om2 = L.overviewModel(S.sharedBaseline(input));
  assert.equal(again, m); assert.equal(sameData, m); assert.equal(om2.field.length, om.field.length);
  assert.deepStrictEqual(plain(calls), [20000], 'forecast calls (run counts): ' + JSON.stringify(calls));
  assert.equal(S.hasBaseline(input), true);
});
check('shared baseline equals the reference forecast and projected field (same arguments as app.js:10-13)', () => {
  assert.equal(JSON.stringify(m.base), JSON.stringify(ref));
  assert.deepStrictEqual(plain(m.projectedField.map(t => t.id)), plain(refField.map(x => x.t.id)));
  assert.deepStrictEqual(plain(refPlaces.slice().sort((a, b) => a - b)), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
});
check('a failed prepare is not cached, and a new data object gets its own baseline slot', () => {
  const bad = { data: {}, label: 'x' };
  assert.throws(() => S.sharedBaseline(bad));
  assert.equal(S.hasBaseline(bad), false);
  assert.equal(S.hasBaseline(S.buildInput(snapshot, { json: espn })), false);
});
const input2 = S.buildInput(snapshot, { json: espn });
await acheck('Standings, Power rankings, Results and the weekly comparison never start a forecast or a baseline', async () => {
  calls.length = 0;
  L.standingsModel(input2.data); const rk = L.rankingsModel(input2.data); L.resultsModel(input2.data); L.cfpScore(0.5);
  const fetched = [];
  await L.loadPrior(input2.data, rk.ranking, async url => { fetched.push(url); return { ok: false }; });
  assert.deepStrictEqual(plain(calls), [], 'forecast calls: ' + JSON.stringify(calls));
  assert.equal(S.hasBaseline(input2), false);
  assert.deepStrictEqual(fetched, ['data/history/week-12.json']);
});
E.forecast = realForecast;     // the counter is no longer needed

// ---------------------------------------------------------------- Playoff picture (app.js:44, :35, :36-43)
const om = L.overviewModel(m);
check('projected field: order, seed, chance of this seed, playoffs, current record and the ESPN column', () => {
  assert.equal(om.field.length, 12);
  om.field.forEach((r, i) => {
    const x = refField[i], t = x.t;
    assert.equal(r.id, t.id); assert.equal(r.seed, i + 1); assert.equal(r.seed, x.seed);
    assert.equal(r.chance, t.distribution[x.seed - 1], r.id + ' chance of this seed');
    assert.equal(r.play, t.play, r.id + ' playoffs');
    assert.equal(r.record, lit(rawTally[t.id]), r.id + ' current record');
    const ep = data.standingsCheck[t.id].espnPlayoffPct;
    assert.equal(r.espn, pctText(ep), r.id + ' ESPN');
  });
});
check('Division chips on seeds 1-2 only; the cut line is on seed 8 only', () => {
  assert.deepStrictEqual(plain(om.field.map(r => r.division)), [true, true, false, false, false, false, false, false, false, false, false, false]);
  assert.deepStrictEqual(plain(om.field.map(r => r.cut)), [false, false, false, false, false, false, false, true, false, false, false, false]);
});
check('ESPN column: missing odds read "—"; 0, small and near-100 values print as they are with a % (not clamped)', () => {
  const d2 = plain(data), ids = om.field.map(r => r.id);
  d2.standingsCheck[ids[0]].espnPlayoffPct = null; d2.standingsCheck[ids[1]].espnPlayoffPct = 0;
  d2.standingsCheck[ids[2]].espnPlayoffPct = 99.96; d2.standingsCheck[ids[3]].espnPlayoffPct = 0.04; d2.standingsCheck[ids[4]].espnPlayoffPct = 100;
  delete d2.standingsCheck[ids[5]].espnPlayoffPct;
  const r = L.overviewModel({ ...m, data: d2 }).field.map(x => x.espn);
  assert.deepStrictEqual(plain(r.slice(0, 6)), ['—', '0%', '>99.9%', '<0.1%', '100%', '—']);   // UI8c R1: one decimal, near-0 and near-100 as <0.1% / >99.9%
});
check('expected-score standings equal base.projected (place, team, forecast record)', () => {
  assert.equal(om.expected.length, 12);
  om.expected.forEach((r, i) => {
    const t = ref.projected[i];
    assert.equal(r.id, t.id); assert.equal(r.seed, t.seed); assert.equal(r.place, '#' + t.seed);
    assert.equal(r.record, `${t.wins}–${t.losses}${t.ties ? '–' + t.ties : ''}`);
  });
});
check('projected first round: 1 bye, 2 v 7, 3 v 6, 4 v 5 by projected field order', () => {
  const ids = refField.map(x => x.t.id);
  assert.equal(om.bracket.bye.id, ids[0]); assert.equal(om.bracket.bye.label, '#1 · BYE');
  assert.deepStrictEqual(plain(om.bracket.games), [
    { label: '#2 vs #7', a: ids[1], b: ids[6] }, { label: '#3 vs #6', a: ids[2], b: ids[5] }, { label: '#4 vs #5', a: ids[3], b: ids[4] }
  ]);
});
check('upcoming matchup watch: weeks, games, both win probabilities and the bar equal base.games', () => {
  const weeks = []; for (const g of ref.games) if (!weeks.includes(g.week)) weeks.push(g.week);
  assert.ok(weeks.length >= 1 && weeks.every(w => w > data.completedWeek));
  assert.deepStrictEqual(plain(om.watch.weeks.map(w => w.week)), weeks);
  assert.equal(om.watch.empty, null);
  let total = 0;
  om.watch.weeks.forEach(w => {
    const exp = ref.games.filter(g => g.week === w.week);
    assert.equal(w.games.length, exp.length); total += exp.length;
    w.games.forEach((g, i) => { assert.equal(g.a, exp[i].a); assert.equal(g.b, exp[i].b); assert.equal(g.pA, exp[i].pA); assert.equal(g.pB, exp[i].pB); assert.equal(g.bar, exp[i].pA); });
  });
  assert.equal(total, ref.games.length);
});
check('no upcoming games: the original empty-state wording', () => {
  const none = L.overviewModel({ ...m, base: { ...m.base, games: [] } });
  assert.deepStrictEqual(plain(none.watch.weeks), []);
  assert.equal(none.watch.empty, 'No upcoming matchups in this snapshot.');
});

// ---------------------------------------------------------------- Standings
check('current standings equal FFFL.seeds(FFFL.standings(d)) and the independent tally (seed today, record, PF, PA, cut line)', () => {
  const sm = L.standingsModel(data), eng = E.seeds(E.standings(data));
  assert.equal(sm.length, 12);
  sm.forEach((r, i) => {
    assert.equal(r.id, eng[i].id); assert.equal(r.seed, eng[i].seed); assert.equal(r.seed, i + 1);
    assert.equal(r.id, rawSeeded[i].id, 'independent seeding order');
    const t = rawTally[r.id];
    assert.equal(r.record, lit(t)); assert.ok(Math.abs(r.pf - t.pf) < 1e-9); assert.ok(Math.abs(r.pa - t.pa) < 1e-9);
    assert.equal(r.cut, i === 7);
  });
});

// ---------------------------------------------------------------- Power rankings (app.js:45-46)
check('cfpScore: half-even on exact halves, ordinary rounding elsewhere, float noise absorbed', () => {
  assert.equal(L.cfpScore(0.0125), '1.2');     // x*1000 = 12.5 -> 12 (Math.round would give 1.3)
  assert.equal(L.cfpScore(0.0135), '1.4');     // 13.5 -> 14
  assert.equal(L.cfpScore(0.0225), '2.2');     // 22.5 -> 22 (Math.round: 2.3)
  assert.equal(L.cfpScore(0.0285), '2.8');     // 28.5 or 28.499999999999996 -> 28
  assert.equal(L.cfpScore(0.12345), '12.3');   // 123.45 -> 123
  assert.equal(L.cfpScore(0.5), '50.0'); assert.equal(L.cfpScore(0), '0.0'); assert.equal(L.cfpScore(0.9996), '100.0');
});
const ranking = E.cfps(data), previous = E.cfps({ ...data, completedWeek: data.completedWeek - 1 }), projected = E.projectedCFP(data);
const rm = L.rankingsModel(data);
check('power rankings: columns, subtitle, rank, previous rank, trend, record, all-play, SOR, PF, score, projected rank', () => {
  assert.deepStrictEqual(plain(rm.columns), ['Rank', 'Team', 'W12', 'Since W12', 'Record', 'All-play', 'SOR surplus', 'PF', 'Score', 'W14 projected rank']);   // UI7b 6
  assert.equal(rm.hasPrev, true);
  assert.equal(rm.sub, 'Current ranks use finalized games; projected final rank uses expected scoring distributions, not playoff seeds. Since W12 = change from Week 12 to Week 13. All weeks are recalculated using the same formula.');
  assert.equal(rm.rows.length, 12);
  rm.rows.forEach((r, i) => {
    const t = ranking[i], old = previous.find(x => x.id === t.id), delta = old.rank - t.rank;
    assert.equal(r.id, t.id); assert.equal(r.rank, t.rank);
    assert.equal(r.prevRank, old.rank); assert.equal(r.delta, delta); assert.equal(r.trend, trendText(delta)); assert.equal(r.dir, dirText(delta));
    assert.equal(r.trendSpoken, delta > 0 ? 'up ' + delta : delta < 0 ? 'down ' + (-delta) : 'no change');
    assert.equal(r.record, `${t.wins}–${t.losses}${t.ties ? '–' + t.ties : ''}`); assert.equal(r.record, lit(rawTally[t.id]));
    assert.equal(r.allPlay, 100 * t.allPlay); assert.equal(r.sorText, signedText(t.sor, 2));
    assert.equal(r.pf, t.pf); assert.equal(r.score, halfEven(t.power)); assert.equal(r.projectedRank, projected.find(x => x.id === t.id).rank);
  });
});
check('trend arrows follow the previous week for another completed week (11 to 12) and the column header moves with it', () => {
  const kinds = new Set(rm.rows.map(r => r.dir));
  info('trend kinds in the pinned week 12 to 13 data: ' + [...kinds].map(k => k || 'unchanged').join(', '));
  const r12 = L.rankingsModel({ ...data, completedWeek: 12 }), p11 = E.cfps({ ...data, completedWeek: 11 }), c12 = E.cfps({ ...data, completedWeek: 12 });
  r12.rows.forEach((r, i) => { const old = p11.find(x => x.id === c12[i].id); assert.equal(r.trend, trendText(old.rank - c12[i].rank)); });
  assert.equal(r12.columns[2], 'W11');
});
check('ranking history: last four weeks (W10-W13), rank per week and movement', () => {
  assert.deepStrictEqual(plain(rm.history.columns), ['Team', 'W10', 'W11', 'W12', 'W13', 'Since W10']);   // UI7b 6
  assert.deepStrictEqual(plain(rm.history.weeks), [10, 11, 12, 13]);
  const byWeek = { 10: E.cfps({ ...data, completedWeek: 10 }), 11: E.cfps({ ...data, completedWeek: 11 }), 12: E.cfps({ ...data, completedWeek: 12 }), 13: ranking };
  assert.equal(rm.history.rows.length, 12);
  rm.history.rows.forEach((r, i) => {
    const id = ranking[i].id, ranks = [10, 11, 12, 13].map(w => byWeek[w].find(x => x.id === id).rank), delta = ranks[0] - ranks[3];
    assert.equal(r.id, id); assert.deepStrictEqual(plain(r.ranks), ranks);
    assert.equal(r.delta, delta); assert.equal(r.movement, trendText(delta)); assert.equal(r.dir, dirText(delta));
    assert.equal(r.movementSpoken, delta > 0 ? 'up ' + delta : delta < 0 ? 'down ' + (-delta) : 'no change');
  });
});
check('first completed week: no previous-week column, no previous ranks, one history week', () => {
  const r1 = L.rankingsModel({ ...data, completedWeek: 1 });
  assert.equal(r1.hasPrev, false);
  assert.deepStrictEqual(plain(r1.columns), ['Rank', 'Team', 'Trend', 'Record', 'All-play', 'SOR surplus', 'PF', 'Score', 'W14 projected rank']);
  assert.ok(r1.rows.every(r => r.prevRank === null && r.trend === '—' && r.dir === ''));
  assert.deepStrictEqual(plain(r1.history.columns), ['Team', 'W1', 'Movement']);
  assert.ok(r1.history.rows.every(r => r.movement === '—'));
});

// ---------------------------------------------------------------- Weekly snapshot comparison (app.js:47)
const wk12Text = read('scripts/fixtures/week-13/history/week-12.json');
const old12 = E.validate(JSON.parse(wk12Text));
check('weekly comparison with the pinned week-12 archive: records, PF added, ESPN then and now, Odds change, source note', () => {
  const pm = L.priorComparisonModel(data, old12, ranking), raw = JSON.parse(wk12Text), oldT = tally(raw);
  assert.deepStrictEqual(plain(pm.columns), ['Team', 'W12 record', 'W13 record', 'PF added', 'ESPN odds then', 'ESPN odds now', 'Odds Δ']);
  assert.equal(pm.rows.length, 12);
  pm.rows.forEach((r, i) => {
    const t = ranking[i], a = raw.standingsCheck[t.id].espnPlayoffPct, b = data.standingsCheck[t.id].espnPlayoffPct, delta = a == null || b == null ? null : b - a;
    assert.equal(r.id, t.id); assert.equal(r.oldRecord, lit(oldT[t.id])); assert.equal(r.record, lit(rawTally[t.id]));
    assert.ok(Math.abs(r.pfAdded - (rawTally[t.id].pf - oldT[t.id].pf)) < 1e-9);
    assert.equal(r.then, a); assert.equal(r.now, b); assert.equal(r.delta, delta);
    assert.equal(r.deltaText, delta == null ? '—' : ppText(delta)); assert.equal(r.dir, dirText(delta));
  });
  assert.equal(typeof raw.sourceNotes[0], 'string'); assert.ok(raw.sourceNotes[0].length > 0);
  assert.equal(pm.note, raw.sourceNotes[0]);
});
check('weekly comparison edge cases: missing ESPN odds, unchanged and negative changes, fallback source note', () => {
  const old2 = plain(old12), ids = ranking.map(t => t.id);
  old2.standingsCheck[ids[0]].espnPlayoffPct = null;
  old2.standingsCheck[ids[1]].espnPlayoffPct = data.standingsCheck[ids[1]].espnPlayoffPct;                    // unchanged
  old2.standingsCheck[ids[2]].espnPlayoffPct = (data.standingsCheck[ids[2]].espnPlayoffPct ?? 0) + 3;          // fell by 3
  old2.sourceNotes = [''];
  const pm = L.priorComparisonModel(data, old2, ranking);
  assert.equal(pm.rows[0].deltaText, '—'); assert.equal(pm.rows[0].delta, null);
  if (data.standingsCheck[ids[1]].espnPlayoffPct != null) { assert.equal(pm.rows[1].deltaText, '0.0 pp'); assert.equal(pm.rows[1].dir, ''); }
  if (data.standingsCheck[ids[2]].espnPlayoffPct != null) { assert.equal(pm.rows[2].deltaText, '−3.0 pp'); assert.equal(pm.rows[2].dir, 'down'); }
  assert.equal(pm.note, 'Archived source snapshot.');
  const old3 = plain(old12); delete old3.sourceNotes;
  assert.equal(L.priorComparisonModel(data, old3, ranking).note, 'Archived source snapshot.');
  const old4 = plain(old12); old4.sourceNotes = ['Second note', 'ignored'];
  assert.equal(L.priorComparisonModel(data, old4, ranking).note, 'Second note');
});
const okFetch = async () => ({ ok: true, json: async () => JSON.parse(wk12Text) });
await acheck('weekly comparison loading: the archive URL and no-cache, then ok, none, unavailable', async () => {
  assert.equal(L.priorUrl(data), 'data/history/week-12.json');
  const seen = [];
  const ok = await L.loadPrior(data, ranking, async (url, o) => { seen.push([url, o.cache]); return okFetch(); });
  assert.equal(ok.state, 'ok'); assert.equal(ok.model.rows.length, 12);
  assert.deepStrictEqual(seen, [['data/history/week-12.json', 'no-cache']]);
  const d1 = { ...data, completedWeek: 1 }; let fetched = 0;
  const none = await L.loadPrior(d1, ranking, async () => { fetched++; return okFetch(); });
  assert.equal(none.state, 'none'); assert.equal(none.text, 'No prior completed week.'); assert.equal(fetched, 0, 'no request without a prior week');
  const bad = [
    ['HTTP error', async () => ({ ok: false })],
    ['network error', async () => { throw new Error('offline'); }],
    ['not valid JSON', async () => ({ ok: true, json: async () => { throw new SyntaxError('bad json'); } })],
    ['invalid snapshot', async () => ({ ok: true, json: async () => ({ weeks: [{ week: 1 }] }) })],
    ['archive without the teams', async () => ({ ok: true, json: async () => { const j = JSON.parse(wk12Text); delete j.standingsCheck; return j; } })]
  ];
  for (const [what, f] of bad) {
    const r = await L.loadPrior(data, ranking, f);
    assert.equal(r.state, 'unavailable', what);
    assert.equal(r.text, 'Previous-week archive unavailable. Ranking trends above still use completed game history.', what);
  }
});

// ---------------------------------------------------------------- Results (app.js:58-59)
check('results: one option per week, "· final" through the completed week, default week, scores per game', () => {
  const rs = L.resultsModel(data);
  assert.equal(rs.defaultWeek, 13); assert.equal(rs.options.length, data.weeks.length);
  rs.options.forEach((o, i) => {
    const w = data.weeks[i], final = w.week <= 13;
    assert.equal(o.week, w.week); assert.equal(o.label, 'Week ' + w.week + (final ? ' · final' : ''));
    assert.equal(o.final, final); assert.equal(o.selected, w.week === 13); assert.equal(o.notPlayed, !final);
    assert.equal(o.games.length, w.games.length);
    o.games.forEach((g, j) => {
      const x = w.games[j];
      assert.equal(g.a, x.a); assert.equal(g.b, x.b);
      assert.equal(g.scoreA, x.scoreA == null ? '—' : x.scoreA); assert.equal(g.scoreB, x.scoreB == null ? '—' : x.scoreB);
    });
  });
  assert.equal(rs.options.filter(o => o.selected).length, 1);
  assert.equal(rs.options.find(o => o.week === 13).label, 'Week 13 · final');
  assert.equal(rs.options.find(o => o.week === 14).label, 'Week 14');
});
check('results: unplayed games show "—" and only weeks after the completed week carry the Not played yet flag', () => {
  const rs = L.resultsModel(data), played = rs.options.filter(o => o.week <= 13), future = rs.options.filter(o => o.week > 13);
  assert.ok(played.length === 13 && future.length >= 1);
  assert.ok(played.every(o => !o.notPlayed && o.games.every(g => typeof g.scoreA === 'number' && typeof g.scoreB === 'number')), 'played weeks have numeric scores');
  assert.ok(future.every(o => o.notPlayed && o.games.every(g => g.scoreA === '—' && g.scoreB === '—')), 'future weeks show — and no projected score');
});
check('results: a 0 score stays 0, a null score is "—", and the default follows the completed week', () => {
  const d3 = plain(data); d3.weeks[0].games[0].scoreA = 0; d3.weeks[0].games[0].scoreB = null;
  const g = L.resultsModel(d3).options[0].games[0];
  assert.strictEqual(g.scoreA, 0); assert.strictEqual(g.scoreB, '—');
  const r2 = L.resultsModel({ ...data, completedWeek: 2 });
  assert.equal(r2.defaultWeek, 2);
  assert.deepStrictEqual(plain(r2.options.slice(0, 4).map(o => [o.label, o.notPlayed, o.selected])), [['Week 1 · final', false, false], ['Week 2 · final', false, true], ['Week 3', true, false], ['Week 4', true, false]]);
});

// ---------------------------------------------------------------- routes, links and R1 (static checks of the preview files)
const html = read('index.html'), js = read('hybrid-preview.js'), css = resolveTokens(read('hybrid-preview.css')), scen = read('hybrid-scenario.js');
check('preview page (UI2): each new route has a page with h1, no "View in original app" link (FFFL-UI10b), no Back to Home, and a sub-page chip (plus its group nav item) inside the preview', () => {
  const titles = { overview: 'Playoff picture', standings: 'Standings', rankings: 'Power rankings', results: 'Results' }, groupNav = { overview: ['Playoffs', 'overview trends seeding impact postseason'], standings: ['League', 'standings rankings results watch managers'] };
  for (const [id, title] of Object.entries(titles)) {
    assert.ok(html.includes(`<div id="page-${id}" class="ported-view hidden">`), 'page ' + id);
    assert.ok(html.includes(`<h1 class="pv-title">${title}</h1>`), 'h1 ' + id);
    assert.ok(!html.includes(`<a class="orig-link" href="classic.html#${id}">View in original app ↗</a>`) && !html.includes(`href="classic.html#${id}"`), 'no original link ' + id);   // FFFL-UI10b
    assert.ok(html.includes(`<div id="${id}" class="ported-body view">`), 'container ' + id);
    assert.ok(html.includes(`<a class="button" id="sub-${id}" data-view="${id}" href="index.html#${id}">${title}</a>`), 'chip ' + id);
    if (groupNav[id]) assert.ok(html.includes(`<a href="index.html#${id}" id="nav-${id}" data-views="${groupNav[id][1]}">${groupNav[id][0]}</a>`), 'group nav item ' + id);
    else assert.ok(!html.includes(`id="nav-${id}"`), 'no nav item for ' + id);
    assert.ok(new RegExp(`\\b${id}: '${id}'`).test(js), 'ROUTES ' + id);
    assert.ok(new RegExp(`\\b${id}: \\{ title: '${title} · FFFL Scenario Lab', skip: 'Skip to ${title} content'`).test(js), 'PAGE ' + id);
    assert.ok(js.includes(`${id}: 'index.html#${id}'`), 'Home link ' + id);
  }
  assert.ok(!html.includes('Back to Home'), 'UI2: the logo and the Home group lead home');
  assert.ok(js.includes("seeding: 'index.html#seeding'") && js.includes("impact: 'index.html#impact'"), 'Seeding and Live impact open the preview');
  assert.ok(js.includes("leaderboard: 'index.html#foleague'") && js.includes("office: 'index.html#frontoffice'"), 'Front Office links open the preview');
});
check('sub-navigation: League on Standings, Power rankings, Results and (UI2) Managers; Playoffs on all four Playoffs views; script order', () => {
  assert.ok(html.includes('<nav id="league-subnav"') && html.includes('<nav id="playoffs-subnav"'));
  const league = html.slice(html.indexOf('<nav id="league-subnav"'), html.indexOf('</nav>', html.indexOf('<nav id="league-subnav"')));
  for (const id of ['standings', 'rankings', 'results', 'watch', 'managers']) assert.ok(league.includes(`data-view="${id}" href="index.html#${id}"`), id);
  const po = html.slice(html.indexOf('<nav id="playoffs-subnav"'), html.indexOf('</nav>', html.indexOf('<nav id="playoffs-subnav"')));
  for (const s of ['href="index.html#overview"', 'href="index.html#trends"', 'href="index.html#seeding"', 'href="index.html#impact"']) assert.ok(po.includes(s), s);
  assert.ok(js.includes("$('playoffs-subnav').classList.toggle('hidden', !(v === 'overview' || v === 'trends' || v === 'seeding' || v === 'impact' || v === 'postseason'));"), 'Playoffs sub-navigation on all five Playoffs views (FFFL-PS3 added Post-season)');
  assert.ok(js.includes("$('league-subnav').classList.toggle('hidden', !(v === 'standings' || v === 'rankings' || v === 'results' || v === 'watch' || v === 'managers'))"), 'UI2: the League chips also show on Managers');
  const tr = html.slice(html.indexOf('<section id="trends-page"'), html.indexOf('</section>', html.indexOf('<section id="trends-page"')));
  assert.ok(!tr.includes('subnav') && !tr.includes('Playoff picture'), 'nothing is added to the Trends page');
  const i1 = html.indexOf('<script src="hybrid-scenario.js">'), i2 = html.indexOf('<script src="hybrid-league.js">'), i3 = html.indexOf('<script src="hybrid-preview.js">');
  assert.ok(i1 > 0 && i1 < i2 && i2 < i3, 'script order');
  assert.ok(js.includes('if (league) league.focusChanged(id);'), 'team focus changes reach the league views');
});
check('no new storage key or field in the preview scripts (only fffl-portal-v1 focus and fffl-hybrid-preview-v1)', () => {
  const keys = new Set([...js.matchAll(/'(fffl-[a-z0-9-]+)'/g)].map(x => x[1]));
  assert.deepStrictEqual([...keys].sort(), ['fffl-hybrid-preview-v1', 'fffl-portal-v1']);
  assert.equal((js.match(/localStorage\.setItem/g) || []).length, 3, 'the two existing writes plus the UI4a table write (tableSave)');
});
check('R1 (CSS): the preview uppercases no title, chip or metric label the original does not; table headers follow the original', () => {
  const rule = sel => { const m1 = css.match(new RegExp(sel.replace(/[.[\]()]/g, '\\$&') + '\\{[^}]*\\}')); assert.ok(m1, sel); return m1[0]; };
  assert.ok(!rule('.pv-chip').includes('text-transform'), '.pv-chip');
  assert.ok(!rule('.ribbon').includes('text-transform'), '.ribbon');
  assert.ok(rule('#ported-page .panel>h2.ribbon').includes('display:block'), 'a panel title is block-level like the original h2');
  assert.ok(!rule('.pv-metric span').includes('display'), '.pv-metric span is inline like the original .metric span');
  assert.ok(!rule('.pv-metric b').includes('text-transform'));
  assert.ok(!rule('#ported-page .pv-link').includes('text-transform'));
  assert.ok(!rule('.pv-odds').includes('text-transform') && !rule('.pv-row').includes('text-transform'));
  assert.ok(rule('.lg-table th').includes('text-transform:uppercase'), 'the original th is uppercase (style.css th)');
  assert.ok(rule('.pv-sr').includes('clip'));
});
check('R1 (markup): the schedule and rooting empty states are bare text nodes as in app.js:49, not paragraphs', () => {
  assert.ok(scen.includes(".join('') : 'Regular season complete.') + sourceNote();"), 'schedule empty state');
  assert.ok(scen.includes("</p>' : 'No remaining games.') +"), 'rooting empty state');
  assert.ok(!scen.includes("'<p>No remaining games.</p>'"));
  assert.ok(appSrc.includes(":'Regular season complete.')") && appSrc.includes(":'No remaining games.')"));
});

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) { console.log('FAILED'); process.exitCode = 1; } else console.log('ALL PASS');
