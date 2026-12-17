// FFFL-T1 host test: in the Front Office hindsight lineup results a tie is half a win, so a tied week whose unrestricted optimum beats the opponent "flips to a win".
//   1 the fixture: scripts/fixtures/t1-tie/front-office.json is the week-13 fixture with one tied matchup (week 5, doug 147 - wod 147; both optima above 147);
//   2 Lineups "Flips to a win?" cell: Yes (loss), Yes (from a tie) (tie), Tie only, "—", derived here from the scores and the optimum, not from the flags;
//   3 the weekly line ("Hindsight tie that flips to a win" and the old three texts) for every team in week 5 and in the latest week, and every week of the two tied teams;
//   4 the three "Reversible losses" KPIs (Lineups, Front Office summary, close games) keep their value; the subtitle "+N tie that flips to a win" shows only when N > 0, and is absent on the week-13 fixture;
//   5 the season-review "Review Week N" pick takes a tie-to-win week into account, and the old pick stays when there is none;
//   6 the Leaderboard column still counts losses only; the help text says a tie that flips to a win is shown separately and gains half a win;
//   7 amendment A1: the Record column sort key of hybrid-preview.js counts a tie as half a win ("6-5-3" sorts above "7-7" best-first); records without ties keep their key and order.
// The real front-office.js runs in a node:vm context on stand-in document / fetch objects (as test-ui-phase7c.mjs does); the real txParse / txSorted of hybrid-preview.js run in a vm.
// Run from app/:  node scripts/test-ui-t1.mjs     Node built-ins only. One PASS line per check; exit code 1 on any failure.
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

const app = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = f => fs.readFileSync(path.join(app, f), 'utf8');

let failed = 0, passed = 0;
function check(name, fn) {
  try { fn(); passed++; console.log('PASS ' + name); }
  catch (e) { failed++; console.log('FAIL ' + name + ': ' + (e && e.message ? e.message.split('\n')[0] : e)); }
}

// ---------------------------------------------------------------- sources and data
const foSrc = read('front-office.js');
const SEASON = JSON.parse(read('scripts/fixtures/week-13/season-2026.json'));
const P0 = JSON.parse(read('scripts/fixtures/week-13/front-office.json'));      // week 13, no tie
const PT = JSON.parse(read('scripts/fixtures/t1-tie/front-office.json'));       // the same with one tied matchup
const D = { season: SEASON.season, teams: SEASON.teams, regularSeasonWeeks: SEASON.regularSeasonWeeks, completedWeek: SEASON.completedWeek };
const IDS = D.teams.map(t => t.id);
const clone = x => JSON.parse(JSON.stringify(x));
const EPS = 1e-9;

// ---------------------------------------------------------------- the rules, written here from the scores and the optimum (not from the stored flags)
const resOf = z => z.actual > z.opponentPoints + EPS ? 'W' : Math.abs(z.actual - z.opponentPoints) <= EPS ? 'T' : 'L';
const covered = z => Number.isFinite(z.optimalPoints);
const kind = z => !covered(z) ? 'none'
  : resOf(z) === 'L' && z.optimalPoints > z.opponentPoints + EPS ? 'lossToWin'
  : resOf(z) === 'T' && z.optimalPoints > z.opponentPoints + EPS ? 'tieToWin'
  : resOf(z) === 'L' && Math.abs(z.optimalPoints - z.opponentPoints) <= EPS ? 'lossToTie' : 'none';
const CELL = { lossToWin: 'Yes', tieToWin: 'Yes (from a tie)', lossToTie: 'Tie only', none: '—' };
const LINE = { lossToWin: 'Hindsight-reversible loss', tieToWin: 'Hindsight tie that flips to a win', lossToTie: 'Could have tied in hindsight', none: 'No hindsight win conversion identified' };
const count = (list, k) => list.filter(z => kind(z) === k).length;
const closeOf = x => x.weeks.filter(z => covered(z) && Math.abs(z.actual - z.opponentPoints) <= 10);

// ---------------------------------------------------------------- helpers (as test-ui-phase7c.mjs)
const live = h => { assert.equal(typeof h, 'string'); assert.ok(!h.includes('could not be loaded'), 'the view fell back to the error page (the render threw)'); return h; };
const regionOf = (html, label) => {
  live(html);
  const i = html.indexOf('aria-label="' + label + '"');
  assert.ok(i >= 0, 'region ' + label);
  const a = html.lastIndexOf('<div class="fo-scroll"', i), b = html.indexOf('</table></div>', i);
  assert.ok(a >= 0 && b > i, 'region bounds ' + label);
  return html.slice(a, b + '</table></div>'.length);
};
const cellsOf = tr => tr.split('</td>').slice(0, -1).map(c => c.replace(/^<td[^>]*>/, ''));
const rowsOf = h => [...h.matchAll(/<tr>([\s\S]*?)<\/tr>/g)].map(m => m[1]).filter(r => r.includes('<td')).map(cellsOf);
const headsOf = h => [...h.matchAll(/<th scope="col"([^>]*)>([^<]*)<\/th>/g)].map(m => m[2]);
const kpisOf = html => [...live(html).matchAll(/<div class="fo-kpi"><strong>([^<]*)<\/strong><span>([^<]*)<\/span>(?:<small>([^<]*)<\/small>)?<\/div>/g)].map(m => ({ value: m[1], label: m[2], sub: m[3] }));
const kpiOf = (html, label) => { const k = kpisOf(html).filter(x => x.label === label); assert.equal(k.length, 1, 'one KPI "' + label + '", found ' + k.length); return k[0]; };
const lineOf = html => { const m = live(html).match(/<p>Unrestricted comparison · ([^<]*?) · (\d+) provisional active scores<\/p>/); assert.ok(m, 'the weekly line'); return m[1]; };
const subOf = n => n > 0 ? `+${n} tie that flips to a win` : undefined;

// ---------------------------------------------------------------- the real front-office.js in a vm context
function mkEnv() {
  const listeners = [], els = {};
  const el = id => els[id] || (els[id] = { id, innerHTML: '', classList: { toggle() {} }, querySelectorAll: () => [] });
  const document = { getElementById: el, addEventListener: (type, fn, capture) => listeners.push({ type, fn, capture }), querySelector: () => null };
  let body = '';
  const context = vm.createContext({ document, fetch: async () => ({ ok: true, json: async () => JSON.parse(body) }) });
  vm.runInContext(foSrc, context, { filename: 'front-office.js' });
  context.FFFL_FRONT_OFFICE.compact = {};
  return {
    html: id => el(id).innerHTML,
    fire: (type, ev) => { for (const l of listeners) if (l.type === type) l.fn(ev); },
    async show(view, id, p) {
      body = JSON.stringify(p);
      await context.FFFL_FRONT_OFFICE.open(view, D, id, false);
      return el(view).innerHTML;
    }
  };
}
// the Lineups view of one team with a chosen week (the Week select fires a change event, as in the page)
async function lineups(p, id, week) {
  const env = mkEnv();
  const first = await env.show('folineups', id, p);
  if (week === undefined) return first;
  env.fire('change', { target: { id: 'foWeek', value: String(week) } });
  return env.html('folineups');
}

// ---------------------------------------------------------------- renders made before the checks (the checks are synchronous)
const LT = {}, L0 = {}, FT = {}, F0 = {}, OT = {}, O0 = {}, W5 = {};
for (const id of IDS) {
  LT[id] = await lineups(PT, id); L0[id] = await lineups(P0, id);
  FT[id] = await mkEnv().show('frontoffice', id, PT); F0[id] = await mkEnv().show('frontoffice', id, P0);
  if (PT.teams[id].assessment) OT[id] = await mkEnv().show('foopportunity', id, PT);
  if (P0.teams[id].assessment) O0[id] = await mkEnv().show('foopportunity', id, P0);
  W5[id] = await lineups(PT, id, 5);
}
const WEEKS_DOUG = {}, WEEKS_WOD = {};
for (let w = 1; w <= 13; w++) { WEEKS_DOUG[w] = await lineups(PT, 'doug', w); WEEKS_WOD[w] = await lineups(PT, 'wod', w); }

// ---------------------------------------------------------------- 1 the fixture
check('1 fixture: the tie copy has exactly one tied matchup (week 5, doug and wod, 147-147, both optima above 147) and the week-13 fixture has no tied week', () => {
  for (const id of IDS) for (const z of P0.teams[id].weeks) assert.notEqual(resOf(z), 'T', 'week-13 fixture: ' + id + ' W' + z.week);
  const ties = IDS.flatMap(id => PT.teams[id].weeks.filter(z => resOf(z) === 'T').map(z => id + ' W' + z.week));
  assert.deepEqual(ties.sort(), ['doug W5', 'wod W5']);
  for (const [id, opp] of [['doug', 'wod'], ['wod', 'doug']]) {
    const z = PT.teams[id].weeks.find(x => x.week === 5);
    assert.equal(z.actual, 147); assert.equal(z.opponentPoints, 147); assert.equal(z.opponent, opp); assert.equal(z.result, 'T');
    assert.ok(z.optimalPoints > 147, id + ' optimum above the opponent');
    assert.equal(z.hindsightTieToWin, true); assert.equal(z.hindsightReversibleLoss, false);
  }
  assert.equal(PT.completedWeek, 13); assert.equal(D.completedWeek, 13);
  // the stored records agree with the scores
  for (const id of IDS) {
    const ws = PT.teams[id].weeks, s = PT.teams[id].summary;
    assert.deepEqual([s.wins, s.losses, s.ties], ['W', 'L', 'T'].map(r => ws.filter(z => resOf(z) === r).length), id + ' record');
    assert.equal(s.hindsightTieToWins, count(ws, 'tieToWin'), id + ' summary count');
    assert.equal(s.hindsightReversibleLosses, count(ws, 'lossToWin'), id + ' losses count');
  }
});

// ---------------------------------------------------------------- 2 the Lineups cell
check('2 Lineups "Flips to a win?" cell, tie copy (all 12 teams, every week): Yes / Yes (from a tie) / Tie only / "—" as derived from the scores; "Yes (from a tie)" appears exactly twice (doug W5, wod W5)', () => {
  const tieCells = [];
  for (const id of IDS) {
    const x = PT.teams[id], rows = rowsOf(regionOf(LT[id], 'Season lineup log'));
    assert.equal(rows.length, x.weeks.length, id);
    rows.forEach((cells, i) => {
      assert.equal(cells.length, 8);
      assert.equal(cells[6], CELL[kind(x.weeks[i])], id + ' W' + x.weeks[i].week);
      if (cells[6] === 'Yes (from a tie)') tieCells.push(id + ' W' + x.weeks[i].week);
    });
  }
  assert.deepEqual(tieCells.sort(), ['doug W5', 'wod W5']);
});
check('2 Lineups cell, week-13 fixture (all 12 teams): no "Yes (from a tie)"; the cells are the same as derived (Yes only for losses)', () => {
  let yes = 0;
  for (const id of IDS) {
    const x = P0.teams[id];
    rowsOf(regionOf(L0[id], 'Season lineup log')).forEach((cells, i) => { assert.equal(cells[6], CELL[kind(x.weeks[i])], id); assert.notEqual(cells[6], 'Yes (from a tie)'); if (cells[6] === 'Yes') yes++; });
  }
  assert.ok(yes > 0, 'the fixture has reversible losses');
});

// ---------------------------------------------------------------- 3 the weekly line
check('3 weekly line, tie copy: the tied week reads "Hindsight tie that flips to a win" for doug and wod; for every team, week 5 and the latest week read the text derived from the scores', () => {
  assert.equal(lineOf(WEEKS_DOUG[5]), 'Hindsight tie that flips to a win');
  assert.equal(lineOf(WEEKS_WOD[5]), 'Hindsight tie that flips to a win');
  for (const id of IDS) {
    const ws = PT.teams[id].weeks;
    assert.equal(lineOf(W5[id]), LINE[kind(ws.find(z => z.week === 5))], id + ' W5');
    assert.equal(lineOf(LT[id]), LINE[kind(ws.at(-1))], id + ' latest week');
  }
});
check('3 weekly line, doug and wod, every week: the old three texts stay for losses (reversible loss, could have tied, none) and for wins', () => {
  for (const [id, V] of [['doug', WEEKS_DOUG], ['wod', WEEKS_WOD]]) {
    const seen = new Set();
    for (const z of PT.teams[id].weeks) { assert.equal(lineOf(V[z.week]), LINE[kind(z)], id + ' W' + z.week); seen.add(lineOf(V[z.week])); }
    assert.ok(seen.has('Hindsight tie that flips to a win') && seen.has('No hindsight win conversion identified'), id + ' sees the new and the none text');
  }
  assert.ok(new Set(PT.teams.doug.weeks.map(z => LINE[kind(z)])).has('Hindsight-reversible loss'), 'doug also has a reversible loss');
});

// ---------------------------------------------------------------- 4 the KPI subtitles
const OPP = 'Reversible losses';
check('4 Lineups KPI "Reversible losses", tie copy (12 teams): the value is the loss count; the subtitle "+N tie that flips to a win" shows exactly when N > 0 (doug 1, wod 1, the others none)', () => {
  let subs = 0;
  for (const id of IDS) {
    const ws = PT.teams[id].weeks, k = kpiOf(LT[id], OPP), n = count(ws, 'tieToWin');
    assert.equal(k.value, String(count(ws, 'lossToWin')), id + ' value');
    assert.equal(k.sub, subOf(n), id + ' subtitle');
    if (k.sub) subs++;
  }
  assert.equal(subs, 2); assert.equal(kpiOf(LT.doug, OPP).sub, '+1 tie that flips to a win'); assert.equal(kpiOf(LT.wod, OPP).sub, '+1 tie that flips to a win');
});
check('4 Front Office summary KPI "Hindsight-reversible losses", tie copy (12 teams): same value and subtitle rule', () => {
  for (const id of IDS) {
    const ws = PT.teams[id].weeks, k = kpiOf(FT[id], 'Hindsight-reversible losses');
    assert.equal(k.value, String(count(ws, 'lossToWin')), id); assert.equal(k.sub, subOf(count(ws, 'tieToWin')), id);
  }
});
check('4 close-game KPI "Reversible losses" (Skill & opportunity), tie copy: the value is the close reversible losses; the subtitle shows exactly when a close tie flips to a win (doug, wod)', () => {
  const ids = Object.keys(OT);
  assert.ok(ids.length >= 2 && 'doug' in OT && 'wod' in OT);
  for (const id of ids) {
    const cl = closeOf(PT.teams[id]), k = kpiOf(OT[id], OPP);
    assert.equal(k.value, String(count(cl, 'lossToWin')), id + ' value'); assert.equal(k.sub, subOf(count(cl, 'tieToWin')), id + ' subtitle');
    assert.equal(PT.teams[id].assessment.criticalTieToWins, count(cl, 'tieToWin'), id + ' stored count agrees');
  }
  assert.equal(kpiOf(OT.doug, OPP).sub, '+1 tie that flips to a win');
});
check('4 week-13 fixture (no tied week, no tie-to-win field): all three KPIs have no subtitle and the same values as the data, so the page renders as before', () => {
  for (const id of IDS) {
    const ws = P0.teams[id].weeks;
    assert.equal('hindsightTieToWins' in P0.teams[id].summary, false); assert.equal(ws.some(z => 'hindsightTieToWin' in z), false);
    for (const [html, label] of [[L0[id], OPP], [F0[id], 'Hindsight-reversible losses']]) { const k = kpiOf(html, label); assert.equal(k.value, String(P0.teams[id].summary.hindsightReversibleLosses), id); assert.equal(k.sub, undefined, id + ' ' + label); }
  }
  for (const id of Object.keys(O0)) { const k = kpiOf(O0[id], OPP); assert.equal(k.value, String(P0.teams[id].assessment.criticalReversibleLosses), id); assert.equal(k.sub, undefined, id + ' close games'); }
  assert.ok(Object.keys(O0).length > 0);
});
{
  const C = clone(PT); C.teams.doug.summary.hindsightTieToWins = 0; delete C.teams.doug.assessment.criticalTieToWins;
  const l = await lineups(C, 'doug'), f = await mkEnv().show('frontoffice', 'doug', C), o = await mkEnv().show('foopportunity', 'doug', C);
  check('4 crafted counts: 0 or missing gives no subtitle on all three KPIs; 3 gives "+3 tie that flips to a win"', () => {
    assert.equal(kpiOf(l, OPP).sub, undefined); assert.equal(kpiOf(f, 'Hindsight-reversible losses').sub, undefined); assert.equal(kpiOf(o, OPP).sub, undefined);
  });
  const C3 = clone(PT); C3.teams.doug.summary.hindsightTieToWins = 3; C3.teams.doug.assessment.criticalTieToWins = 3;
  const l3 = await lineups(C3, 'doug'), f3 = await mkEnv().show('frontoffice', 'doug', C3), o3 = await mkEnv().show('foopportunity', 'doug', C3);
  check('4 crafted counts: a stored 3 shows "+3 tie that flips to a win" on all three KPIs (the subtitle takes the stored count)', () => {
    for (const [h, lab] of [[l3, OPP], [f3, 'Hindsight-reversible losses'], [o3, OPP]]) assert.equal(kpiOf(h, lab).sub, '+3 tie that flips to a win');
  });
}

// ---------------------------------------------------------------- 5 the season-review pick
const pickOf = html => { const m = [...live(html).matchAll(/<button data-fo-week="(\d+)">Review Week (\d+) ›<\/button>/g)]; assert.ok(m.length <= 1, 'at most one Review Week button'); if (!m.length) return null; assert.equal(m[0][1], m[0][2]); return +m[0][1]; };
const expectedPick = x => {
  const flagged = x.weeks.filter(z => kind(z) === 'lossToWin' || kind(z) === 'tieToWin');
  let best = null;
  for (const z of flagged) if (best === null || Math.round((z.optimalPoints - z.actual) * 1000) > Math.round((best.optimalPoints - best.actual) * 1000)) best = z;
  return best ? best.week : null;
};
const ONLY_TIE = clone(PT);
for (const z of ONLY_TIE.teams.wod.weeks) if (z.week !== 5) { z.hindsightReversibleLoss = false; z.hindsightTieToWin = false; }
const NONE = clone(ONLY_TIE);
NONE.teams.wod.weeks.find(z => z.week === 5).hindsightTieToWin = false;
const SR_ONLY = await mkEnv().show('frontoffice', 'wod', ONLY_TIE), SR_NONE = await mkEnv().show('frontoffice', 'wod', NONE);
check('5 season review "Review Week N", tie copy (every team that has a season review): the pick is the flagged week (loss or tie that flips) with the largest hindsight gap, first on a tie of gaps', () => {
  let n = 0;
  for (const id of IDS) { if (!PT.teams[id].seasonReview || !PT.teams[id].reportCard) continue; n++; assert.equal(pickOf(FT[id]), expectedPick(PT.teams[id]), id); }
  assert.ok(n >= 10, 'teams with a season review: ' + n);
});
check('5 season review, crafted: wod with only the tied week flagged picks Week 5 (the tie-to-win week); with that flag removed too there is no Review Week row', () => {
  assert.equal(PT.teams.wod.weeks.find(z => z.week === 5).result, 'T');
  assert.equal(pickOf(SR_ONLY), 5);
  assert.equal(pickOf(SR_NONE), null);
});
check('5 season review, week-13 fixture: the pick is the reversible loss with the largest gap, as before (no tie-to-win week exists)', () => {
  for (const id of IDS) if (P0.teams[id].seasonReview && P0.teams[id].reportCard) assert.equal(pickOf(F0[id]), expectedPick(P0.teams[id]), id);
});

// ---------------------------------------------------------------- 6 Leaderboard and help
{
  const LB = await mkEnv().show('foleague', 'doug', PT);
  check('6 Leaderboard "Reversible losses" column, tie copy: still the loss count per team (a tie that flips is not counted)', () => {
    const reg = regionOf(LB, 'League comparison'), i = headsOf(reg).indexOf('Reversible losses');
    assert.ok(i >= 0);
    const got = rowsOf(reg).map(c => c[i]).sort(), want = IDS.map(id => String(count(PT.teams[id].weeks, 'lossToWin'))).sort();
    assert.deepEqual(got, want);
    assert.equal(PT.teams.doug.summary.hindsightReversibleLosses, count(PT.teams.doug.weeks, 'lossToWin'));
  });
}
check('6 help text: the "Hindsight-reversible losses" entry (found by "Flips to a win?" and "Reversible losses") says a tie that would have flipped to a win is shown separately ("Yes (from a tie)") and gains half a win; the old sentence is gone; aliases kept', () => {
  const src = read('metric-help.js');
  const a = src.indexOf('const entries=[]'), b = src.indexOf('let dialog,');
  assert.ok(a >= 0 && b > a);
  const lookup = vm.runInContext('(function(){' + src.slice(a, b) + '\nreturn lookup;})()', vm.createContext({}), { filename: 'metric-help.js (lookup)' });
  const e = lookup('Flips to a win?');
  assert.ok(e && e.label === 'Hindsight-reversible losses');
  assert.equal(lookup('Reversible losses'), e); assert.equal(lookup('Reversible?'), e);
  const d = String(e.definition);
  assert.ok(d.startsWith('Losses where a legal optimal lineup from the weekly roster would have outscored the actual opponent.'), d);
  assert.ok(d.includes('A tie that would have flipped to a win is shown separately (“Yes (from a tie)”) and gains half a win.'), d);
  assert.ok(!d.includes('A tie is separate'), d);
});

// ---------------------------------------------------------------- 7 amendment A1: the Record column sort key
const hp = read('hybrid-preview.js');
const fnSrc = name => {
  const i = hp.indexOf('  function ' + name + '(');
  assert.ok(i >= 0, 'found ' + name);
  const eol = hp.indexOf('\n', i), first = hp.slice(i, eol);
  return first.trimEnd().endsWith('{') ? hp.slice(i, hp.indexOf('\n  }\n', i) + 4) : first;
};
const sorter = vm.createContext({});
vm.runInContext(['txParse', 'txBestAsc', 'txSorted'].map(fnSrc).join('\n') + '\nthis.txParse = txParse; this.txSorted = txSorted;', sorter, { filename: 'hybrid-preview.js (Record sort key)' });
const EN = '–';
const keyOf = s => { const p = sorter.txParse(s, 'Record'); assert.ok(p && typeof p.v === 'number', 'a number for ' + s); return p.v; };
// best-first order of record cells through the real txSorted (a numeric column, highest first), rows given in default order
const bestFirst = (recs, dir = 'best') => {
  const col = { kind: 'num', low: false, vals: recs.map(keyOf) };
  return Array.from(sorter.txSorted(col, recs, dir));
};
const oldKey = s => { const m = /^(\d+)\s*[–-]\s*(\d+)(?:\s*[–-]\s*\d+)?$/.exec(s); return m[1] * 1000 - m[2]; };   // the key before FFFL-T1
check('7 A1: sorting "6-5-3" and "7-7" best-first puts "6-5-3" first (7.5 win points against 7); worst-first puts "7-7" first', () => {
  assert.deepEqual(bestFirst(['7-7', '6-5-3']), ['6-5-3', '7-7']);
  assert.deepEqual(bestFirst(['6-5-3', '7-7']), ['6-5-3', '7-7']);
  assert.deepEqual(bestFirst(['6-5-3', '7-7'], 'worst'), ['7-7', '6-5-3']);
  assert.deepEqual(bestFirst(['6' + EN + '5' + EN + '3', '7' + EN + '7']), ['6' + EN + '5' + EN + '3', '7' + EN + '7'], 'with en dashes');
  assert.equal(keyOf('6-5-3'), 7495); assert.equal(keyOf('7-7'), 6993); assert.equal(keyOf('7' + EN + '6' + EN + '1'), 7494);
});
check('7 A1: the key is (wins + ties/2) * 1000 - losses; one tie is half a win, equal win points order by fewer losses, a zero third number changes nothing', () => {
  assert.ok(keyOf('7-6-1') > keyOf('7-6') && keyOf('7-6-1') < keyOf('8-6'), 'a tie is worth less than a win');
  assert.equal(keyOf('7-5-2'), keyOf('8-5'), '7-5-2 is 8 win points and 5 losses, the same as 8-5');
  assert.ok(keyOf('7-4-2') > keyOf('8-5'), 'equal win points: fewer losses first');
  assert.equal(keyOf('8-6-0'), keyOf('8-6'));
  assert.equal(keyOf('5-3-4'), (5 + 2) * 1000 - 3);
});
check('7 A1: records without ties keep exactly their old key and their old order (9-5, 8-6, 8-5, 13-0, 0-13, 10-3)', () => {
  const recs = ['9-5', '8-6', '8-5', '13-0', '0-13', '10-3', '9' + EN + '5'];
  for (const s of recs) assert.equal(keyOf(s), oldKey(s), s);
  const rows = ['9-5', '8-6', '8-5', '13-0', '0-13', '10-3'];
  const old = rows.map((s, k) => ({ s, k, v: oldKey(s) })).sort((a, b) => (b.v - a.v) || a.k - b.k).map(x => x.s);
  assert.deepEqual(bestFirst(rows), old);
  assert.deepEqual(bestFirst(['9-5', '8-6', '8-5']), ['9-5', '8-5', '8-6']);
});
check('7 A1: a weeks range stays text (the header "Weeks held" skips the record rule), as before', () => {
  assert.deepEqual(JSON.parse(JSON.stringify(sorter.txParse('3' + EN + '5', 'Weeks held'))), { s: '3' + EN + '5' });
});

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) { console.log('FAILED'); process.exitCode = 1; } else console.log('ALL PASS');
