// FFFL-04b host test: the pure part of hybrid-managers.js (the Managers comparison) and the shared baseline of hybrid-scenario.js, against the unchanged
// shared engine. Run from app/:  node scripts/test-hybrid-managers.mjs
// Node built-ins only. engine.js, espn-overlay.js, odds-history.js, hybrid-scenario.js and hybrid-managers.js are loaded into one vm context with no DOM,
// and the input is built from the pinned scripts/fixtures/week-13/season-2026.json and espn-current.json; the comparison cards read the pinned fixtures/week-13/front-office.json.
// Expectations are written separately from the module under test: they are recomputed here from the raw data and from engine calls with their own code.
// One PASS line per check; exit code 1 on any failure.
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { resolveTokens } from './css-tokens.mjs';

const app = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = f => fs.readFileSync(path.join(app, f), 'utf8');
const ctx = vm.createContext({});
for (const f of ['number-format.js', 'engine.js', 'espn-overlay.js', 'odds-history.js', 'hybrid-scenario.js', 'hybrid-managers.js']) vm.runInContext(read(f), ctx, { filename: f });
const E = ctx.FFFL, S = ctx.FFFL_HYBRID_SCENARIO, M = ctx.FFFL_HYBRID_MANAGERS;
const readJSON = f => JSON.parse(read('scripts/fixtures/week-13/' + f));
const plain = x => JSON.parse(JSON.stringify(x));   // objects made inside the vm context have another Object.prototype: compare as plain JSON (on BOTH sides)
const clone = x => JSON.parse(JSON.stringify(x));

let failed = 0, passed = 0;
function check(name, fn) {
  try { fn(); passed++; console.log('PASS ' + name); }
  catch (e) { failed++; console.log('FAIL ' + name + ': ' + (e && e.message ? e.message.split('\n')[0] : e)); }
}

// ---------------------------------------------------------------- loading
check('pure part loads with no DOM and exports FFFL_HYBRID_MANAGERS', () => {
  assert.equal(typeof ctx.document, 'undefined');
  assert.equal(typeof M, 'object');
  assert.equal(typeof M.mount, 'undefined', 'the UI part must not exist without a document');
  for (const k of ['streak', 'streakValue', 'tableRows', 'search', 'sortRows', 'validFrontOffice', 'cardModel']) assert.equal(typeof M[k], 'function', k);
  for (const k of ['sharedBaseline', 'hasBaseline', 'prepare']) assert.equal(typeof S[k], 'function', k);
});
check('hybrid-managers.js without hybrid-scenario.js exports nothing (the preview reports the module as missing)', () => {
  const c2 = vm.createContext({});
  for (const f of ['engine.js', 'hybrid-managers.js']) vm.runInContext(read(f), c2, { filename: f });
  assert.equal(typeof c2.FFFL_HYBRID_MANAGERS, 'undefined');
});
check('wording: the Manager column placeholder, the empty search text and the Front Office unavailable text', () => {
  assert.equal(M.TEXT.managerPlaceholder, 'Needs league access');
  assert.equal(M.TEXT.emptySearch, 'No managers match that search.');
  assert.equal(M.TEXT.searchLabel, 'Find a team or division');
  assert.equal(M.TEXT.clearSelection, 'Clear selection');
  assert.equal(M.TEXT.comparisonTitle, 'Manager comparison');
  assert.equal(M.TEXT.breakdown, 'Open manager breakdown');
  assert.equal(M.TEXT.computing, 'Computing the baseline forecast (' + (20000).toLocaleString() + ' modeled seasons)…');
  assert.ok(/Front Office data is unavailable/.test(M.TEXT.foUnavailable));
  assert.equal(M.rosterNote(13), 'Roster at Week 13 from weekly snapshots; lineup slots need league access');
  assert.deepStrictEqual(plain(M.TEXT.cardLinks.map(x => x[0])), ['frontoffice', 'fomoves', 'foopportunity']);
  assert.deepStrictEqual(plain(M.TEXT.cardLinks.map(x => x[1])), ['Report card', 'Roster moves', 'Skill & opportunity']);
});

// ---------------------------------------------------------------- input and the pinned snapshot
const snapshot = readJSON('season-2026.json'), espn = readJSON('espn-current.json'), fo = readJSON('front-office.json');
const input = S.buildInput(snapshot, { json: espn }), data = input.data;
check('input: pinned snapshot is week 13 of 14 with the ESPN overlay applied; front-office.json covers week 13', () => {
  assert.equal(input.label, 'ESPN-integrated forecast');
  assert.equal(data.completedWeek, 13); assert.equal(data.regularSeasonWeeks, 14); assert.equal(data.teams.length, 12);
  assert.equal(fo.completedWeek, 13); assert.equal(Object.keys(fo.teams).length, 12);
});

// ---------------------------------------------------------------- independent expectations (own code, raw data, engine calls)
const esc2 = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
// UI8c R1 (own code, not the module's): 1 decimal; exact 0 and 100 are bare; a value whose 1-decimal text is 0.0 or 100.0 shows <0.1% / >99.9%
function pctText(x) {
  if (x == null) return '—';
  if (x === 0) return '0%';
  if (x === 100) return '100%';
  const t = x.toFixed(1);
  if (Number(t) === 0) return '<0.1%';
  if (t === '100.0') return '>99.9%';
  return t + '%';
}
// R7 (card 44): the rounding of a simulated chance, written out independently (runs: how many it was counted over).
function chanceText(x, runs = 20000) {
  if (x == null || x === 0 || x === 100) return pctText(x);
  const two = 200 * Math.sqrt(x / 100 * (1 - x / 100) / runs);
  if (x < 1 || x > 99) return two <= 0.2 + 1e-9 ? pctText(x) : x < 1 ? '<1%' : '>99%';
  return Math.round(x) + '%' + (two <= 1 + 1e-9 ? '' : ' ± ' + Math.ceil(two - 1e-9));
}
// UI8c R2 + R4: 1 decimal; a rounded zero has no sign; a negative uses U+2212
const scoreText = x => { const t = x.toFixed(1); return Number(t) === 0 ? '0.0' : t.charAt(0) === '-' ? '−' + t.slice(1) : t; };
const near = (a, b) => Math.abs(a - b) < 1e-9;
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
function results(d, id) {                                                    // one W, L or T per finalized game, in week order
  const out = [];
  for (const wk of d.weeks) {
    if (wk.week > d.completedWeek) continue;
    for (const g of wk.games) {
      if (g.a !== id && g.b !== id) continue;
      const mine = g.a === id ? g.scoreA : g.scoreB, theirs = g.a === id ? g.scoreB : g.scoreA;
      out.push(mine > theirs ? 'W' : mine < theirs ? 'L' : 'T');
    }
  }
  return out;
}
function runText(res) {                                                      // the trailing run, scanned from the end
  if (!res.length) return '—';
  const last = res[res.length - 1];
  let k = res.length - 1;
  while (k > 0 && res[k - 1] === last) k--;
  return last + (res.length - k);
}
const signed = t => t === '—' ? 0 : t[0] === 'W' ? Number(t.slice(1)) : t[0] === 'L' ? -Number(t.slice(1)) : 0;
const rawTally = tally(data), rawSeeded = seeded(rawTally);
const recordText = t => t.wins + '–' + t.losses + (t.ties ? '–' + t.ties : '');

// The reference baseline, computed here BEFORE the call counter is installed: the same forecast the original runs at app.js:10-13.
const ref = E.forecast(data, {}, 20000);
const refCounts = ref.teams.map(t => t.distribution.map(x => Math.round(x * ref.runs / 100)));
const refPlaces = ctx.FFFL_ODDS.projectedSeeds(ref.teams, refCounts);
const refPlace = id => refPlaces[ref.teams.findIndex(t => t.id === id)];
const refPlay = id => ref.teams.find(t => t.id === id).play;

// ---------------------------------------------------------------- one shared baseline (decision 1, choice B)
const realForecast = E.forecast, calls = [];
E.forecast = function (...a) { calls.push(a[2]); return realForecast.apply(this, a); };
let m, rows;
check('shared baseline: sharedBaseline called more than once and tableRows (twice) cause exactly one 20,000-run forecast', () => {
  assert.equal(S.hasBaseline(input), false);
  calls.length = 0;
  m = S.sharedBaseline(input);
  const again = S.sharedBaseline(input), sameData = S.sharedBaseline({ data: input.data, label: 'another label' });
  rows = M.tableRows(m, data);
  const rows2 = M.tableRows(S.sharedBaseline(input), data);
  M.sortRows(M.search(rows2, 'a'), 'odds', true);
  assert.equal(again, m); assert.equal(sameData, m);
  assert.equal(rows2.length, rows.length);
  assert.deepStrictEqual(plain(calls), [20000], 'forecast calls (run counts): ' + JSON.stringify(calls));
  assert.equal(S.hasBaseline(input), true);
});
check('the baseline behind the table is the reference forecast (same arguments as app.js:10-13)', () => {
  assert.equal(JSON.stringify(m.base), JSON.stringify(ref));
  assert.deepStrictEqual(plain(refPlaces.slice().sort((a, b) => a - b)), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
});

// ---------------------------------------------------------------- table cells for all 12 teams
check('streak: independent recomputation from the weeks agrees for all 12 teams (and is a run of one result type)', () => {
  for (const t of data.teams) {
    const want = runText(results(data, t.id));
    assert.equal(M.streak(data, t.id), want, t.id);
    assert.match(want, /^[WLT][1-9][0-9]*$/);
    assert.equal(M.streakValue(want), signed(want), t.id);
  }
});
check('streak: synthetic games (trailing run, a tie, ignored future week, no finalized game)', () => {
  const g = (a, b, x, y) => ({ a, b, scoreA: x, scoreB: y });
  const mk = (scores, cw) => ({ completedWeek: cw, weeks: scores.map((s, i) => ({ week: i + 1, games: [g('a', 'b', s[0], s[1])] })) });
  assert.equal(M.streak(mk([[10, 5], [3, 8], [7, 7], [99, 1]], 3), 'a'), 'T1');       // week 4 is not final
  assert.equal(M.streak(mk([[10, 5], [10, 5], [3, 8], [3, 8], [3, 8]], 5), 'a'), 'L3');
  assert.equal(M.streak(mk([[10, 5], [10, 5], [3, 8], [3, 8], [3, 8]], 5), 'b'), 'W3');  // the other side of the same games
  assert.equal(M.streak(mk([[1, 2], [2, 1], [4, 3], [9, 2]], 4), 'a'), 'W3');
  assert.equal(M.streak(mk([[10, 5]], 0), 'a'), '—');
  assert.equal(M.streak(mk([[10, 5]], 1), 'zzz'), '—');                                   // a team with no game
  assert.deepStrictEqual([M.streakValue('W3'), M.streakValue('L2'), M.streakValue('T1'), M.streakValue('—')], [3, -2, 0, 0]);
});
check('table cells: every cell of all 12 rows (team, division, Manager placeholder, record, PF, PA, seed, projected place, odds, streak)', () => {
  assert.equal(rows.length, 12);
  assert.deepStrictEqual(plain(rows.map(r => r.id)), plain(data.teams.map(t => t.id)));
  for (const t of data.teams) {
    const r = rows.find(x => x.id === t.id), raw = rawTally[t.id], cur = rawSeeded.findIndex(x => x.id === t.id) + 1;
    assert.equal(r.name, t.name); assert.equal(r.division, t.division);
    assert.equal(r.manager, 'Needs league access', t.id);
    assert.equal(r.record, recordText(raw), t.id);
    assert.equal(r.wins, raw.wins); assert.equal(r.losses, raw.losses); assert.equal(r.ties, raw.ties);
    assert.ok(near(r.pf, raw.pf), t.id + ' pf'); assert.ok(near(r.pa, raw.pa), t.id + ' pa');
    assert.equal(r.seed, cur, t.id + ' seed today');
    assert.equal(r.place, refPlace(t.id), t.id + ' projected place');
    assert.equal(r.odds, refPlay(t.id), t.id + ' odds');
    assert.equal(r.oddsText, esc2(chanceText(refPlay(t.id))), t.id + ' odds text');
    assert.equal(r.streak, runText(results(data, t.id)), t.id);
    assert.equal(r.streakValue, signed(r.streak), t.id);
  }
  assert.deepStrictEqual(plain(rows.map(r => r.place).sort((a, b) => a - b)), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
  assert.deepStrictEqual(plain(rows.map(r => r.seed).sort((a, b) => a - b)), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
  assert.ok(rows.every(r => r.manager === M.TEXT.managerPlaceholder));
});

// ---------------------------------------------------------------- search
const divisions = [...new Set(data.teams.map(t => t.division))];
const idsOf = list => plain(list.map(r => r.id));
check('search: team name, division, case-insensitive, surrounding whitespace, partial text, empty query', () => {
  const before = idsOf(rows);
  for (const t of data.teams) {
    const want = plain(data.teams.filter(x => x.name.toLowerCase().includes(t.name.toLowerCase()) || x.division.toLowerCase().includes(t.name.toLowerCase())).map(x => x.id));
    assert.deepStrictEqual(idsOf(M.search(rows, t.name)), want, t.name);
    assert.deepStrictEqual(idsOf(M.search(rows, t.name.toUpperCase())), want, 'upper ' + t.name);
    assert.deepStrictEqual(idsOf(M.search(rows, '  ' + t.name.toLowerCase() + ' \t')), want, 'padded ' + t.name);
    assert.ok(want.includes(t.id));
  }
  for (const dv of divisions) {
    const want = data.teams.filter(x => x.division === dv).map(x => x.id);
    assert.ok(want.length >= 1);
    for (const q of [dv, dv.toUpperCase(), dv.toLowerCase(), ' ' + dv + ' ']) {
      const got = idsOf(M.search(rows, q));
      for (const id of want) assert.ok(got.includes(id), dv + ' ' + id);
      assert.deepStrictEqual(got, plain(data.teams.filter(x => x.name.toLowerCase().includes(q.trim().toLowerCase()) || x.division.toLowerCase().includes(q.trim().toLowerCase())).map(x => x.id)));
    }
  }
  const first = data.teams[0].name;
  assert.deepStrictEqual(idsOf(M.search(rows, first.slice(0, 3).toUpperCase())), plain(data.teams.filter(x => x.name.toLowerCase().includes(first.slice(0, 3).toLowerCase()) || x.division.toLowerCase().includes(first.slice(0, 3).toLowerCase())).map(x => x.id)));
  for (const q of ['', '   ', null, undefined]) assert.deepStrictEqual(idsOf(M.search(rows, q)), before, JSON.stringify(q));
  assert.deepStrictEqual(idsOf(rows), before, 'search must not change its input');
});
check('search: an empty result, and the Manager placeholder is not searched', () => {
  assert.deepStrictEqual(idsOf(M.search(rows, 'zzz-no-such-team')), []);
  assert.deepStrictEqual(idsOf(M.search(rows, 'Needs league access')), []);
  assert.deepStrictEqual(idsOf(M.search(rows, 'league')), plain(data.teams.filter(x => (x.name + '|' + x.division).toLowerCase().split('|').some(s => s.includes('league'))).map(x => x.id)));
});

// ---------------------------------------------------------------- sort
const KEYS = { seed: r => r.place, name: r => r.name, division: r => r.division, record: r => [r.wins + r.ties / 2, r.pf], pf: r => r.pf, pa: r => r.pa, streak: r => signed(r.streak), odds: r => r.odds };
function cmpVal(x, y) {
  if (Array.isArray(x)) { for (let i = 0; i < x.length; i++) { const c = cmpVal(x[i], y[i]); if (c) return c; } return 0; }
  if (typeof x === 'string') return x.localeCompare(y);
  return x < y ? -1 : x > y ? 1 : 0;
}
check('sort: every key in both directions is ordered by that key, with ties in projected-place order', () => {
  assert.deepStrictEqual(plain(M.SORT_KEYS.slice().sort()), Object.keys(KEYS).sort());
  const before = idsOf(rows);
  for (const [key, val] of Object.entries(KEYS)) {
    for (const desc of [false, true]) {
      const out = M.sortRows(rows, key, desc), label = key + (desc ? ' desc' : ' asc');
      assert.deepStrictEqual(idsOf(out).slice().sort(), before.slice().sort(), label + ' is a permutation');
      assert.equal(out.length, 12);
      for (let i = 1; i < out.length; i++) {
        const c = cmpVal(val(out[i - 1]), val(out[i]));
        assert.ok(desc ? c >= 0 : c <= 0, label + ' out of order at ' + i);
        if (c === 0) assert.ok(out[i - 1].place < out[i].place, label + ' tie at ' + i + ' is not in projected-place order');
      }
    }
  }
  assert.deepStrictEqual(idsOf(rows), before, 'sortRows must not change its input');
  assert.deepStrictEqual(idsOf(M.sortRows(rows, 'seed', false)), plain(rows.slice().sort((a, b) => a.place - b.place).map(r => r.id)));
  assert.deepStrictEqual(idsOf(M.sortRows(rows, 'seed', true)), plain(rows.slice().sort((a, b) => b.place - a.place).map(r => r.id)));
  assert.ok(M.sortRows(rows, 'division', false).some((r, i, a) => i && r.division === a[i - 1].division), 'the real data has division ties to exercise the stable order');
});
check('sort: a forced tie keeps projected-place order in both directions, whatever the input order; record breaks by wins + ties/2 then PF', () => {
  const mk = (id, place, o) => ({ id, name: 'Same', division: 'D', wins: 5, losses: 5, ties: 0, pf: 100, pa: 100, streakValue: 0, streak: 'W1', odds: 50, place, ...o });
  const tied = [mk('x', 3), mk('y', 1), mk('z', 2), mk('w', 4)];
  for (const key of Object.keys(KEYS)) {
    for (const desc of [false, true]) {
      for (const input of [tied, tied.slice().reverse(), [tied[2], tied[0], tied[3], tied[1]]]) {
        assert.deepStrictEqual(idsOf(M.sortRows(input, key, desc)), key === 'seed' && desc ? ['w', 'x', 'z', 'y'] : ['y', 'z', 'x', 'w'], key + (desc ? ' desc' : ' asc'));
      }
    }
  }
  const a = mk('a', 1, { wins: 5, ties: 2, pf: 1000 }), b = mk('b', 2, { wins: 6, ties: 0, pf: 900 }), c = mk('c', 3, { wins: 6, ties: 0, pf: 900 }), d = mk('d', 4, { wins: 6, ties: 1, pf: 10 });
  // wins + ties/2: a = 6, b = c = 6, d = 6.5. Equal weight 6: PF decides (b, c = 900 < a = 1000), b and c tie on both and fall back to place.
  assert.deepStrictEqual(idsOf(M.sortRows([d, c, b, a], 'record', false)), ['b', 'c', 'a', 'd']);
  assert.deepStrictEqual(idsOf(M.sortRows([d, c, b, a], 'record', true)), ['d', 'a', 'b', 'c']);
});

// ---------------------------------------------------------------- Front Office validity (front-office.js:15, plus the newer-than-snapshot rule)
check('validFrontOffice: the pinned file is valid; a missing object, wrong season, wrong team count, wrong schemaVersion and completedWeek > d.completedWeek are not', () => {
  assert.equal(M.validFrontOffice(fo, data), true);
  assert.equal(M.validFrontOffice(undefined, data), false);
  assert.equal(M.validFrontOffice(null, data), false);
  assert.equal(M.validFrontOffice({}, data), false);
  assert.equal(M.validFrontOffice('text', data), false);
  assert.equal(M.validFrontOffice({ ...clone(fo), season: 2025 }, data), false);
  assert.equal(M.validFrontOffice({ ...clone(fo), schemaVersion: 2 }, data), false);
  assert.equal(M.validFrontOffice({ ...clone(fo), schemaVersion: undefined }, data), false);
  const fewer = clone(fo); delete fewer.teams[data.teams[0].id];
  assert.equal(M.validFrontOffice(fewer, data), false, 'wrong team count');
  const more = clone(fo); more.teams.extra = clone(fo.teams[data.teams[0].id]);
  assert.equal(M.validFrontOffice(more, data), false, 'one team too many');
  const swapped = clone(fo); swapped.teams.zzz = swapped.teams[data.teams[0].id]; delete swapped.teams[data.teams[0].id];
  assert.equal(M.validFrontOffice(swapped, data), false, 'right count, unknown team id');
  assert.equal(M.validFrontOffice({ ...clone(fo), teams: null }, data), false);
  assert.equal(M.validFrontOffice(fo, { ...data, completedWeek: 12 }), false, 'file newer than the snapshot');
  assert.equal(M.validFrontOffice({ ...clone(fo), completedWeek: 14 }, data), false);
  assert.equal(M.validFrontOffice({ ...clone(fo), completedWeek: 1.5 }, data), false);
  assert.equal(M.validFrontOffice({ ...clone(fo), completedWeek: 0 }, data), false);
  assert.equal(M.validFrontOffice({ ...clone(fo), completedWeek: 15 }, data), false);
  const weeks = clone(fo); weeks.teams[data.teams[1].id].weeks.pop();
  assert.equal(M.validFrontOffice(weeks, data), false, 'weeks length must equal completedWeek');
  for (const k of ['draft', 'stints', 'departures', 'trades']) {
    const bad = clone(fo); bad.teams[data.teams[2].id][k] = {};
    assert.equal(M.validFrontOffice(bad, data), false, k + ' must be an array');
  }
  const nosum = clone(fo); delete nosum.teams[data.teams[3].id].summary;
  assert.equal(M.validFrontOffice(nosum, data), false, 'summary is required');
});
check('validFrontOffice: an older but valid file (completedWeek 12 against a week-13 snapshot) is valid and the card says so', () => {
  const older = clone(fo); older.completedWeek = 12;
  for (const t of data.teams) { older.teams[t.id].weeks.pop(); }
  assert.equal(M.validFrontOffice(older, data), true);
  const id = data.teams[0].id, cm = M.cardModel(older, data, id);
  assert.equal(cm.week, 12); assert.equal(cm.rosterWeek, 12); assert.equal(cm.stale, true);
  assert.equal(M.staleNote(12, 13), 'Front Office data covers week 12, not week 13.');
  assert.deepStrictEqual(plain(cm.roster.map(r => r.name)), older.teams[id].stints.filter(s => s.lastObservedWeek === 12).map(s => s.name).sort((x, y) => x.localeCompare(y)));
  assert.equal(M.cardModel(fo, data, id).stale, false);
});
check('invalid or missing Front Office data: no card model is built, and the table rows still work without it', () => {
  const id = data.teams[0].id;
  assert.equal(M.cardModel(undefined, data, id), null);
  assert.equal(M.cardModel(null, data, id), null);
  assert.equal(M.cardModel({ ...clone(fo), season: 2025 }, data, id), null);
  assert.equal(M.cardModel({ ...clone(fo), schemaVersion: 2 }, data, id), null);
  assert.equal(M.cardModel(fo, { ...data, completedWeek: 12 }, id), null);
  assert.equal(M.cardModel(fo, data, 'no-such-team'), null);
  const fewer = clone(fo); delete fewer.teams[data.teams[0].id];
  assert.equal(M.cardModel(fewer, data, data.teams[1].id), null);
  const again = M.tableRows(m, data);
  assert.equal(again.length, 12);
  assert.deepStrictEqual(plain(again), plain(rows));
  assert.deepStrictEqual(calls.length, 1, 'still one forecast');
});

// ---------------------------------------------------------------- comparison-card figures, from the pinned front-office.json
const LABELS = { draft: 'Draft', keeper: 'Keeper', waiver: 'Waivers', free_agent: 'Free agency', trade: 'Trade', unknown: 'Unverified source' };
check('card figures for all 12 teams: acquisitions, departures, trades, points by source, coverage and the Week 13 roster with sources', () => {
  for (const t of data.teams) {
    const x = fo.teams[t.id], cm = M.cardModel(fo, data, t.id);
    assert.ok(cm, t.id);
    let acq = 0, unk = 0;
    for (const s of x.stints) { if (s.source === 'waiver' || s.source === 'free_agent' || s.source === 'trade') acq++; if (s.source === 'unknown') unk++; }
    assert.equal(cm.acquisitions, acq, t.id + ' acquisitions'); assert.equal(cm.unverified, unk, t.id + ' unverified');
    assert.equal(cm.departures, x.departures.length, t.id + ' departures'); assert.equal(cm.trades, x.trades.length, t.id + ' trades');
    assert.deepStrictEqual(plain(cm.sources.map(s => s.key)), ['draft', 'keeper', 'waiver', 'free_agent', 'trade', 'unknown']);
    assert.deepStrictEqual(plain(cm.sources.map(s => s.label)), ['Draft', 'Keeper', 'Waivers', 'Free agency', 'Trade', 'Unverified source']);
    for (const s of cm.sources) {
      assert.equal(s.points, x.summary.pointsBySource[s.key], t.id + ' ' + s.key);
      assert.equal(s.text, scoreText(x.summary.pointsBySource[s.key]) + ' pts', t.id + ' ' + s.key + ' text');
    }
    const cov = x.reportCard && typeof x.reportCard.coveredWeight === 'number' ? pctText(x.reportCard.coveredWeight) : '—';
    assert.equal(cm.coverage, cov, t.id + ' coverage');
    assert.equal(cm.rosterWeek, 13); assert.equal(cm.week, 13); assert.equal(cm.stale, false);
    const want = x.stints.filter(s => s.lastObservedWeek === 13).map(s => ({ name: s.name, source: s.source, how: LABELS[s.source] }));
    want.sort((p, q) => p.name.localeCompare(q.name));
    assert.ok(want.length > 0, t.id + ' has a Week 13 roster');
    assert.deepStrictEqual(plain(cm.roster), want, t.id + ' roster');
  }
  assert.ok(data.teams.some(t => M.cardModel(fo, data, t.id).acquisitions > 0), 'the pinned data has acquisitions');
});
check('card figures: coverage is "—" when reportCard.coveredWeight is absent; an unverified-source stint is reported apart from acquisitions', () => {
  const copy = clone(fo), id = data.teams[0].id;
  copy.teams[id].reportCard = {};
  assert.equal(M.cardModel(copy, data, id).coverage, '—');
  delete copy.teams[id].reportCard;
  assert.equal(M.cardModel(copy, data, id).coverage, '—');
  const base = M.cardModel(fo, data, id);
  copy.teams[id].stints.push({ name: 'Zed Unverified', source: 'unknown', firstObservedWeek: 5, lastObservedWeek: 13 });
  copy.teams[id].stints.push({ name: 'Aaron Departed', source: 'waiver', firstObservedWeek: 2, lastObservedWeek: 6 });
  const cm = M.cardModel(copy, data, id);
  assert.equal(cm.unverified, base.unverified + 1);
  assert.equal(cm.acquisitions, base.acquisitions + 1, 'only the waiver stint counts as an acquisition');
  assert.ok(cm.roster.some(r => r.name === 'Zed Unverified' && r.how === 'Unverified source'));
  assert.ok(!cm.roster.some(r => r.name === 'Aaron Departed'), 'a stint that ended before Week 13 is not on the Week 13 roster');
});
check('card figures: the record, PF, PA and streak are the season snapshot\'s (table rows), not the Front Office file\'s', () => {
  const id = data.teams[0].id, cm = M.cardModel(fo, data, id);
  for (const k of ['record', 'pf', 'pa', 'streak', 'wins', 'losses', 'seed', 'place']) assert.ok(!(k in cm), k + ' must not be in the Front Office card model');
  const bent = clone(fo); bent.teams[id].summary.wins = 99; bent.teams[id].summary.points = 1; bent.teams[id].summary.pointsAgainst = 2;
  assert.deepStrictEqual(plain(M.tableRows(m, data).find(r => r.id === id)), plain(rows.find(r => r.id === id)));
  assert.deepStrictEqual(plain(M.cardModel(bent, data, id)), plain(cm), 'the Front Office wins, points and pointsAgainst fields are not read');
});

// ---------------------------------------------------------------- malformed stints (a file that passes validFrontOffice but has odd stint entries)
check('malformed stints: null, {} and a stint without a source are skipped; the card figures and the table are unchanged', () => {
  const id = data.teams[0].id, x = fo.teams[id];
  const bad = clone(fo);
  bad.teams[id] = { ...clone(x), stints: [null, {}, { name: 'X' }, ...clone(x.stints), { source: 'waiver', lastObservedWeek: 13 }, 'text', 42, [], { name: 7, source: 'waiver' }, { name: 'Y', source: null }] };
  assert.ok(Array.isArray(bad.teams[id].stints) && bad.teams[id].stints.length === x.stints.length + 9);
  assert.equal(M.validFrontOffice(bad, data), true, 'the file is still valid');
  let cm;
  assert.doesNotThrow(() => { cm = M.cardModel(bad, data, id); });
  const good = M.cardModel(fo, data, id);
  assert.ok(cm && good);
  assert.equal(cm.acquisitions, good.acquisitions, 'acquisitions');
  assert.equal(cm.unverified, good.unverified, 'unverified');
  assert.equal(cm.roster.length, good.roster.length, 'roster length');
  assert.deepStrictEqual(plain(cm.roster.map(r => r.name)), plain(good.roster.map(r => r.name)), 'roster names');
  assert.ok(!cm.roster.some(r => r.name === 'X' || r.name === 'Y'), 'a malformed stint is not on the roster');
  assert.deepStrictEqual(plain(cm), plain(good), 'every other card figure is unchanged');
  for (const t of data.teams) assert.doesNotThrow(() => M.cardModel(bad, data, t.id), t.id);
  assert.deepStrictEqual(plain(M.tableRows(m, data)), plain(rows), 'tableRows is unaffected');
});

// ---------------------------------------------------------------- identity fields in the published files are never read (placed after the call-count test: this builds a second input)
check('identity injection: owner, display name, email and manager fields added to every team reach no table row or card; the Manager cell stays "Needs league access"', () => {
  const INJECTED = ['Injected Owner', 'Injected Name', 'x@example.com', 'Injected Manager'];
  const snap2 = clone(snapshot), fo2 = clone(fo);
  const mark = t => { t.owner = 'Injected Owner'; t.displayName = 'Injected Name'; t.email = 'x@example.com'; t.manager = 'Injected Manager'; };
  assert.ok(Array.isArray(snap2.teams) && snap2.teams.length === 12);
  snap2.teams.forEach(mark);
  Object.values(fo2.teams).forEach(mark);
  assert.ok(JSON.stringify(snap2).includes('Injected Owner') && JSON.stringify(fo2).includes('Injected Manager'), 'the fields were injected');
  const input2 = S.buildInput(snap2, { json: espn }), data2 = input2.data;
  assert.equal(M.validFrontOffice(fo2, data2), true);
  const m2 = S.sharedBaseline(input2), rows3 = M.tableRows(m2, data2);
  assert.equal(rows3.length, 12);
  for (const r of rows3) {
    assert.equal(r.manager, 'Needs league access', r.id);
    const js3 = JSON.stringify(r);
    for (const s of INJECTED) assert.ok(!js3.includes(s), r.id + ' row contains ' + s);
  }
  for (const t of data2.teams) {
    const cm = M.cardModel(fo2, data2, t.id);
    assert.ok(cm, t.id);
    const js3 = JSON.stringify(cm);
    for (const s of INJECTED) assert.ok(!js3.includes(s), t.id + ' card contains ' + s);
  }
  assert.deepStrictEqual(plain(rows3.map(r => [r.id, r.name, r.record, r.pf, r.pa, r.streak])), plain(rows.map(r => [r.id, r.name, r.record, r.pf, r.pa, r.streak])), 'the same figures as the unmodified input');
});

// ---------------------------------------------------------------- static checks of the source and the preview files
const src = read('hybrid-managers.js');
check('hybrid-managers.js: no manager-identity field is named, and nothing is stored', () => {
  for (const w of ['owner', 'email', 'swid', 'memberId', 'displayName', 'localStorage', 'sessionStorage']) assert.ok(!src.toLowerCase().includes(w.toLowerCase()), w);
  for (const w of ['indexedDB', 'document.cookie']) assert.ok(!src.includes(w), w);
  assert.ok(!/front-office\.js"|FFFL_FRONT_OFFICE/.test(src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')), 'does not load or mount front-office.js');
});
check('hybrid-managers.js: the table cells are all escaped; only static markup reaches innerHTML unescaped', () => {
  assert.ok(src.includes('esc(r.name)') && src.includes('esc(r.division)') && src.includes('esc(r.record)') && src.includes('streakCell(r.streak)') && src.includes('${esc(s)}</span>') && src.includes(': esc(s);'));   // UI8b 4: the streak cell goes through streakCell, which still escapes the text (in the coloured span and in the plain case)
  assert.ok(src.includes('esc(cm.coverage)') && src.includes('esc(r.name)') && src.includes('esc(r.how)'));
});
const html = read('index.html'), js = read('hybrid-preview.js'), css = resolveTokens(read('hybrid-preview.css'));
check('preview page (UI2): #managers has a page with the h1 "Managers", no "View ... in original app" links (FFFL-UI10b), no Back to Home, the container and a League chip (no nav item)', () => {
  assert.ok(html.includes('<div id="page-managers" class="ported-view hidden">'));
  assert.ok(html.includes('<h1 class="pv-title">Managers</h1>') && !html.includes('League managers</h1>'));
  assert.ok(!html.includes('View Standings in original app') && !html.includes('View Leaderboard in original app') && !html.replace(/<!--[\s\S]*?-->/g, '').includes('classic.html'), 'FFFL-UI10b: the two original-app links are gone, and no classic.html outside HTML comments');
  assert.ok(html.includes('<div id="managers" class="ported-body view">'));
  const page = html.slice(html.indexOf('<div id="page-managers"'), html.indexOf('<div id="managers"'));
  assert.ok(!page.includes('Back to Home') && !page.includes('in the original app'), 'the old link pair is gone');
  assert.ok(html.includes('<a class="button" id="sub-managers" data-view="managers" href="index.html#managers">Managers</a>') && !html.includes('id="nav-managers"'), 'Managers is the fourth League chip');
  assert.ok(html.indexOf('id="page-managers"') > html.indexOf('<section id="ported-page"') && html.indexOf('id="page-managers"') < html.indexOf('<section id="fo-page"'), 'inside #ported-page');
  assert.ok(/\bmanagers: 'managers'/.test(js), 'ROUTES');
  assert.ok(/\bmanagers: \{ title: 'Managers · FFFL Scenario Lab', skip: 'Skip to Managers content', target: 'ported-page'/.test(js), 'PAGE');
  assert.ok(js.includes("managers: 'index.html#managers'"), 'link table');
  assert.ok(js.includes('a(\'Managers\', L.managers'), 'Home link');
});
check('script order, mount and focus changes; the existing league lines are unchanged', () => {
  const i1 = html.indexOf('<script src="hybrid-league.js">'), i2 = html.indexOf('<script src="hybrid-managers.js">'), i3 = html.indexOf('<script src="hybrid-preview.js">');
  assert.ok(i1 > 0 && i1 < i2 && i2 < i3, 'script order');
  assert.ok(js.includes('if (league) league.focusChanged(id);'));
  assert.ok(js.includes('if (managers) managers.focusChanged(id);'));
  assert.ok(js.includes("$('playoffs-subnav').classList.toggle('hidden', !(v === 'overview' || v === 'trends' || v === 'seeding' || v === 'impact' || v === 'postseason'));"));
  assert.ok(js.includes("$('league-subnav').classList.toggle('hidden', !(v === 'standings' || v === 'rankings' || v === 'results' || v === 'watch' || v === 'managers'))"), 'UI2: the League chips also show on Managers');
  assert.equal((js.match(/mountManagers\(\)/g) || []).length, 3, 'definition and the two mount paths');
  assert.ok(js.indexOf('mountLeague();') < js.indexOf('mountManagers();'));
});
check('O1: the nav label and the header comment list every view that stays in the page', () => {
  const label = html.match(/<nav class="shell-nav" aria-label="([^"]*)"/)[1], head = html.slice(0, html.indexOf('<html'));
  for (const v of ['Home', 'Playoff picture', 'Playoff Trends', 'What-If', 'Teams', 'Standings', 'Power rankings', 'Results', 'Front Office', 'Managers']) {
    assert.ok(label.includes(v), 'aria-label ' + v);
    assert.ok(head.includes(v), 'header comment ' + v);
  }
  assert.ok(!/original app/i.test(label), 'UI2: the aria-label no longer names the original app (no Original app item)');
});
check('O5: only the Front Office sub-navigation uses same-document #<id> hrefs; every other link is unchanged', () => {
  const nav = html.slice(html.indexOf('<nav id="subnav"'), html.indexOf('</nav>', html.indexOf('<nav id="subnav"')));
  for (const id of ['frontoffice', 'foleague', 'fodraft', 'fomoves', 'folineups', 'foluck', 'foopportunity', 'foawards']) {
    assert.ok(nav.includes(`id="sub-${id}" data-view="${id}" href="#${id}"`), id);
    assert.ok(!nav.includes(`href="index.html#${id}"`), 'old href ' + id);
  }
  assert.equal((nav.match(/<a /g) || []).length, 8);
  for (const id of ['team', 'schedule', 'rooting', 'overview', 'standings', 'rankings', 'results']) assert.ok(html.includes(`data-view="${id}" href="index.html#${id}"`), 'unchanged ' + id);
  assert.ok(html.includes('<a href="index.html#frontoffice" id="nav-frontoffice"'));
});
check('no new storage key or field in the preview scripts (only fffl-portal-v1 focus and fffl-hybrid-preview-v1)', () => {
  const keys = new Set([...js.matchAll(/'(fffl-[a-z0-9-]+)'/g)].map(x => x[1]));
  assert.deepStrictEqual([...keys].sort(), ['fffl-hybrid-preview-v1', 'fffl-portal-v1']);
  assert.equal((js.match(/localStorage\.setItem/g) || []).length, 3, 'the two existing writes plus the UI4a table write (tableSave)');
});
check('CSS: the Managers rules are scoped to #page-managers (or mg-* classes), cards stack at 599px and below', () => {
  const block = css.slice(css.indexOf('FFFL-04b'));
  assert.ok(block.length > 100, 'a FFFL-04b block exists');
  assert.ok(/\.mg-cards\{[^}]*grid-template-columns:repeat\(auto-fit/.test(block), 'auto-fit grid');
  assert.ok(/@media\(max-width:599px\)\{[^}]*\.mg-cards\{[^}]*grid-template-columns:minmax\(0,1fr\)/.test(block), 'stacked at 599px');
  assert.ok(/overflow-x:hidden|min-width:0/.test(block));
});
check('phase cards: the stale Managers card is gone; Season Review and Offseason & Draft link to the Managers view; no stale Front Office wording', () => {
  assert.ok(!js.includes('The managers view with display names and roster detail needs league access and is not available yet.'), 'stale text');
  assert.ok(!js.includes("unavailable('Managers comparison'"), 'no unavailable Managers card');
  assert.ok(!js.includes('in the original Front Office view'), 'stale wording');
  const iOff = js.indexOf("hero('Offseason & Draft"), iRev = js.indexOf("hero('Season Review"), iEnd = js.indexOf('return w;', iRev);
  assert.ok(iOff > 0 && iRev > iOff && iEnd > iRev, 'phase branches found in order');
  const off = js.slice(iOff, iRev), review = js.slice(iRev, iEnd);
  assert.ok(review.includes("['Managers', L.managers, 'Compare all 12 teams side by side with their Front Office evidence.']"), 'Season Review link');
  assert.ok(review.includes("moreFrontOffice([['Lineups', L.lineups,"), 'Season Review card is the More in Front Office link list (UI7a)');
  assert.ok(off.includes("['Managers', L.managers]"), 'Offseason link');
  assert.ok(off.includes('Pick and keeper returns compared with same-round peers, in Front Office.'), 'Offseason wording');
  assert.ok(off.includes("['Draft & keepers', L.draft], ['Roster moves', L.moves]"), 'the two existing links stay first');
});

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) { console.log('FAILED'); process.exitCode = 1; } else console.log('ALL PASS');
