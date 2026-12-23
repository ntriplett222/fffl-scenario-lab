// FFFL-UI8c host test: UI handoff Phase 8, part c (number rules: design 5; the one team-focus rule for a shared-lead award: card amendment user-decision-css-scope.md).
//   1 the formatter (number-format.js, loaded into a vm context): pct, pp, score, signed, grade, record, seed, minus on crafted input; the object is frozen;
//   2 the source text: the formatter file, the script tag, the publish list, the six hybrid modules and their toFixed exceptions;
//   3 the classic fallback: front-office.js and odds-tracker.js helpers (cut out of the source and run in a vm context) give today's text without the formatter, the new text with it;
//   4 carried design 3: the win, loss and tie spans, the team-focus toggle for the award buttons, the tie line of the Results page;
//   5 the FFFL-UI8c block of the hybrid stylesheet: one heading, tabular figures, and the one shared-lead focus rule.
// The stylesheet is read once, through the token resolver, so every var(--ds-...) is its value. This test has no browser: computed styles and the live pages are the operator's (N5, N6).
// Run from app/:  node scripts/test-ui-phase8c.mjs
// Node built-ins only (plus ./css-tokens.mjs). One PASS line per check; exit code 1 on any failure.
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { resolveTokens } from './css-tokens.mjs';

const app = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = f => fs.readFileSync(path.join(app, f), 'utf8');
const count = (s, sub) => s.split(sub).length - 1;
// check() prints only the first line of a failure message, so messages are one line and carry the actual value: show() is JSON on one line, cut at n characters.
const show = (v, n = 400) => { const s = String(JSON.stringify(v)); return s.length > n ? s.slice(0, n) + '...' : s; };
const eq = (actual, expected, what) => assert.equal(actual, expected, what + ': got ' + show(actual) + ', expected ' + show(expected));
const same = (actual, expected, what) => assert.deepEqual(actual, expected, what + ': got ' + show(actual) + ', expected ' + show(expected));

let failed = 0, passed = 0;
function check(name, fn) {
  try { fn(); passed++; console.log('PASS ' + name); }
  catch (e) { failed++; console.log('FAIL ' + name + ': ' + (e && e.message ? e.message.split('\n')[0] : e)); }
}

const css = resolveTokens(read('hybrid-preview.css'));
const HEAD_8B = '/* ===== FFFL-UI8b · visual rules ===== */';
const HEAD_8C = '/* ===== FFFL-UI8c · number rules ===== */';

const MINUS = '−', EN = '–', EM = '—', DOT = '·';   // U+2212 minus, U+2013 en dash, U+2014 em dash (missing value), U+00B7 middle dot

// ---------------------------------------------------------------- the formatter, in its own vm context (what the browser gets from the script tag)
const nfSrc = read('number-format.js');
const fmtCtx = vm.createContext({});
vm.runInContext(nfSrc, fmtCtx, { filename: 'number-format.js' });
const F = vm.runInContext('globalThis.FFFL_FORMAT', fmtCtx);

function rows(fnName, list) {
  for (const [args, want] of list) eq(F[fnName](...args), want, fnName + '(' + args.map(a => (typeof a === 'number' && a !== a) ? 'NaN' : show(a)).join(', ') + ')');
}

// ================================================================ 1 the formatter
check('number-format.js defines only globalThis.FFFL_FORMAT: a frozen object with the sixteen functions', () => {
  eq(vm.runInContext('Object.keys(globalThis).sort().join(",")', fmtCtx), 'FFFL_FORMAT', 'global names set by loading number-format.js in an empty context');
  same(Object.keys(F).sort(), ['chance', 'diffSE', 'gap', 'grade', 'limit', 'minus', 'pct', 'pollSeed', 'pp', 'record', 'score', 'seed', 'signed', 'simLine', 'twoSE', 'withinNoise'], 'functions on FFFL_FORMAT');
  for (const k of Object.keys(F)) eq(typeof F[k], 'function', 'typeof FFFL_FORMAT.' + k);
  eq(Object.isFrozen(F), true, 'Object.isFrozen(FFFL_FORMAT)');
  let threw = false;
  try { F.pct = null; F.extra = 1; } catch (e) { threw = true; }   // strict module code: writing to a frozen object throws
  eq(threw, true, 'assigning to the frozen FFFL_FORMAT throws');
  eq(typeof F.pct, 'function', 'FFFL_FORMAT.pct after the write attempt');
  eq('extra' in F, false, 'a new property on FFFL_FORMAT after the write attempt');
});
check('pct (R1): 0 and 100 are bare, 1 decimal otherwise, <0.1% and >99.9% at the ends', () => {
  rows('pct', [[[0], '0%'], [[100], '100%'], [[52.64], '52.6%'], [[52.66], '52.7%'], [[0.04], '<0.1%'], [[0.05], '0.1%'], [[0.1], '0.1%'], [[99.96], '>99.9%'], [[99.94], '99.9%'],
    [[99.99], '>99.9%'], [[50], '50.0%'], [[7], '7.0%']]);
});
check('pct: missing and non-finite input is the em dash; numeric strings work; out-of-range and negative values keep their rounded text', () => {
  rows('pct', [[[null], EM], [[undefined], EM], [[NaN], EM], [[''], EM], [['abc'], EM], [[Infinity], EM], [[-Infinity], EM], [['52.64'], '52.6%'], [[120], '120.0%'], [[-10], MINUS + '10.0%'],
    [[-0.04], '<0.1%']]);
});
check('pp (R1/R4): signed difference in percentage points; a difference that rounds to zero has no sign', () => {
  rows('pp', [[[10], '+10.0 pp'], [[-5], MINUS + '5.0 pp'], [[0.04], '0.0 pp'], [[-0.04], '0.0 pp'], [[0], '0.0 pp'], [[1.25], '+1.3 pp'], [[-12.34], MINUS + '12.3 pp'], [[null], EM], [[NaN], EM]]);
});
check('score (R2/R4): 1 decimal, the minus sign U+2212, no negative zero, optional digits', () => {
  rows('score', [[[66], '66.0'], [[66.5], '66.5'], [[-3.25], MINUS + '3.3'], [[-3], MINUS + '3.0'], [[-0.04], '0.0'], [[0.04], '0.0'], [[0], '0.0'], [[1.234, 2], '1.23'], [[-0.45, 2], MINUS + '0.45'],
    [[5, 0], '5'], [[null], EM], [[undefined], EM], [[NaN], EM], [['66'], '66.0']]);
});
check('signed (R4): + for a positive, U+2212 for a negative, no sign at zero or when the rounded text is zero; digits 2', () => {
  rows('signed', [[[1.5], '+1.5'], [[-1.5], MINUS + '1.5'], [[0], '0.0'], [[0.04], '0.0'], [[-0.04], '0.0'], [[0.004, 2], '0.00'], [[-0.004, 2], '0.00'], [[1.234, 2], '+1.23'], [[-1.234, 2], MINUS + '1.23'],
    [[0.45, 2], '+0.45'], [[null], EM], [[NaN], EM]]);
});
check('grade (R3): letter and 1-decimal score; a missing part is left out; both missing is the em dash', () => {
  rows('grade', [[['B+', 86], 'B+ 86.0'], [['A', 93.46], 'A 93.5'], [['B+', null], 'B+'], [['B+', NaN], 'B+'], [['', 86], '86.0'], [[null, 86], '86.0'], [[null, null], EM], [['', undefined], EM]]);
});
check('record (R5): an en dash between the numbers; ties only when there are some', () => {
  rows('record', [[[6, 7], '6' + EN + '7'], [[6, 7, 1], '6' + EN + '7' + EN + '1'], [[6, 7, 0], '6' + EN + '7'], [[0, 13], '0' + EN + '13'], [[6, 7, undefined], '6' + EN + '7']]);
  assert.ok(!F.record(6, 7, 1).includes('-'), 'record(6, 7, 1) has no hyphen-minus: got ' + show(F.record(6, 7, 1)));
});
check('seed (R6): a seed in the field is #n, out of the field is the ordinal and "Out"', () => {
  rows('seed', [[[3, true], '#3'], [[1, true], '#1'], [[7, true], '#7'], [[8, false], '8th ' + DOT + ' Out'], [[12, false], '12th ' + DOT + ' Out'], [[8, undefined], '8th ' + DOT + ' Out'], [[null], EM], [[NaN, true], EM]]);
});
check('seed ordinals: 1st 2nd 3rd 4th, 11th 12th 13th, 21st 22nd 23rd', () => {
  const want = { 1: '1st', 2: '2nd', 3: '3rd', 4: '4th', 9: '9th', 10: '10th', 11: '11th', 12: '12th', 13: '13th', 21: '21st', 22: '22nd', 23: '23rd', 101: '101st', 111: '111th' };
  for (const n of Object.keys(want)) eq(F.seed(Number(n), false), want[n] + ' ' + DOT + ' Out', 'seed(' + n + ', false)');
});
check('minus (R4): a hyphen that starts a number becomes U+2212; a hyphen after a digit or a letter (record, range, word) is left alone', () => {
  rows('minus', [[['-5.0'], MINUS + '5.0'], [['x -3'], 'x ' + MINUS + '3'], [['(-4)'], '(' + MINUS + '4)'], [['6-7'], '6-7'], [['6-7-1'], '6-7-1'], [['a-3'], 'a-3'], [['W-3'], 'W-3'], [['no sign'], 'no sign'],
    [['-'], '-'], [['- 5'], '- 5'], [[''], ''], [[-5], MINUS + '5']]);
});
check('score and signed are toFixed(1) with the sign changed and no negative zero, for every multiple of 0.05 from -100 to 100', () => {
  const bad = [];
  for (let i = -2000; i <= 2000; i++) {
    const v = i / 20;
    let t = v.toFixed(1);
    if (Number(t) === 0) t = t.replace('-', '');
    const wantScore = t.replace('-', MINUS);
    const wantSigned = Number(t) === 0 ? t : t.charAt(0) === '-' ? MINUS + t.slice(1) : '+' + t;
    const gotScore = F.score(v), gotSigned = F.signed(v);
    if (gotScore !== wantScore || gotSigned !== wantSigned) bad.push(v + ': score ' + gotScore + ' (want ' + wantScore + '), signed ' + gotSigned + ' (want ' + wantSigned + ')');
  }
  same(bad.slice(0, 3), [], 'values where the formatter differs from toFixed(1) (' + bad.length + ' in all)');
});

// ================================================================ 2 the source text
const HYBRID = ['hybrid-preview.js', 'hybrid-scenario.js', 'hybrid-league.js', 'hybrid-managers.js', 'hybrid-data.js', 'hybrid-impact.js'];
check('number-format.js: no enhanceTables(, no tx- class, no aria-sort, no DOM, storage or network call', () => {
  eq(count(nfSrc, 'enhanceTables('), 0, 'enhanceTables( in number-format.js');
  same(nfSrc.match(/tx-[A-Za-z][\w-]*/g) || [], [], 'tx- plus a letter in number-format.js');
  eq(count(nfSrc, 'aria-sort'), 0, 'aria-sort in number-format.js');
  for (const w of ['fetch(', 'document.', 'localStorage', 'sessionStorage', 'XMLHttpRequest', 'require(', 'import(']) eq(count(nfSrc, w), 0, w + ' in number-format.js');
});
check('index.html loads number-format.js exactly once, after espn-overlay.js and before front-office.js', () => {
  const html = read('index.html');
  const tag = '<script src="number-format.js"></script>';
  eq(count(html, 'number-format.js'), 1, 'occurrences of number-format.js in index.html');
  eq(count(html, tag), 1, 'script tags ' + tag);
  const at = html.indexOf(tag);
  const fo = /<script[^>]*\bsrc="front-office\.js"[^>]*>/.exec(html), esp = /<script[^>]*\bsrc="espn-overlay\.js"[^>]*>/.exec(html);
  assert.ok(fo && esp, 'index.html has the front-office.js and espn-overlay.js script tags: ' + show([!!fo, !!esp]));
  assert.ok(esp.index < at && at < fo.index, 'order of the tags: espn-overlay.js at ' + esp.index + ', number-format.js at ' + at + ', front-office.js at ' + fo.index);
});
check('the publish workflow copies number-format.js in its cp list, once', () => {
  const yml = read('.github/workflows/espn-publish.yml');
  const cp = yml.split('\n').filter(l => /^\s*cp\s/.test(l) && l.includes('_site/') && l.includes(' index.html '));
  eq(cp.length, 1, 'cp lines that copy the app files (index.html ... _site/)');
  const tokens = cp[0].trim().split(/\s+/);
  for (const f of ['number-format.js', 'front-office.js', 'odds-tracker.js', 'hybrid-preview.js', 'index.html']) assert.ok(tokens.includes(f), 'the cp line lists ' + f + ': ' + show(tokens));
  eq(tokens.filter(t => t === 'number-format.js').length, 1, 'number-format.js in the cp list');
  eq(count(yml, 'number-format.js'), 1, 'occurrences of number-format.js in the workflow');
});
check('each hybrid module calls FFFL_FORMAT (the functions it needs are named)', () => {
  const need = {
    'hybrid-preview.js': ['chance', 'simLine', 'pollSeed', 'record', 'seed', 'score', 'signed'],   // card 44: every chance on this page is simulated, so it calls chance(), not pct()
    'hybrid-scenario.js': ['pct', 'score', 'record', 'seed'],
    'hybrid-league.js': ['pct', 'signed', 'pp'],
    'hybrid-managers.js': ['pct'],
    'hybrid-data.js': ['score'],
    'hybrid-impact.js': ['pp'],
  };
  same(Object.keys(need).sort(), [...HYBRID].sort(), 'modules in the table');
  for (const f of HYBRID) {
    const src = read(f);
    assert.ok(count(src, 'FFFL_FORMAT') >= 1, f + ' mentions FFFL_FORMAT: ' + count(src, 'FFFL_FORMAT') + ' times');
    for (const fn of need[f]) assert.ok(src.includes('FFFL_FORMAT.' + fn + '('), f + ' calls FFFL_FORMAT.' + fn + '(: not found');
  }
});
// The toFixed calls that stay in the six hybrid modules, each with its reason (build-2b-ii.md, "Exceptions kept"): none is displayed text that the rules cover.
const TOFIXED_OK = [
  { file: 'hybrid-scenario.js', marker: 'style="height:${v.toFixed(2)}%"', why: 'CSS height of a seed-chart bar (style attribute, not text)' },
  { file: 'hybrid-scenario.js', marker: "Math.min(100, Number(v) || 0)).toFixed(2) + '%'", why: 'CSS width helper, used only in style="width:" (not text)' },
  { file: 'hybrid-league.js', marker: 'function cfpScore(', why: 'cfpScore: half-even rounding of the power score, which is never negative; its last toFixed(1) is the exception the card names' },
];
check('no toFixed( remains in the six hybrid modules outside the listed exceptions (two CSS widths and cfpScore)', () => {
  const allowed = [], offenders = [];
  for (const f of HYBRID) {
    read(f).split('\n').forEach((line, i) => {
      if (!line.includes('toFixed(')) return;
      const ok = TOFIXED_OK.find(e => e.file === f && line.includes(e.marker));
      (ok ? allowed : offenders).push(f + ':' + (i + 1) + (ok ? ' [' + ok.why + ']' : ' ' + line.trim().slice(0, 90)));
    });
  }
  same(offenders, [], 'toFixed( lines outside the exceptions; exceptions found: ' + show(allowed, 700));
  eq(allowed.length, TOFIXED_OK.length, 'exception lines found: ' + show(allowed, 700));
});
// Correction round (attempt 2), C2: the n helper of hybrid-data.js is cut out of the source and run against the real formatter. Only null shows "0.0" (Number(null)); undefined and NaN show the em dash.
check('hybrid-data.js: its n helper shows null as 0.0 and undefined, NaN and text as the em dash (R2, adjudication 7)', () => {
  const src = read('hybrid-data.js');
  const m = /^\s*const n = (x => root\.FFFL_FORMAT\.score\(x === null \? 0 : x\));\s*$/m.exec(src);
  assert.ok(m, 'hybrid-data.js has the line "const n = x => root.FFFL_FORMAT.score(x === null ? 0 : x);"');
  eq(count(src, 'x == null ? 0'), 0, 'the loose "x == null ? 0" in hybrid-data.js');
  const n = vm.runInContext('(function (root) { return ' + m[1] + '; })(globalThis)', fmtCtx);
  const got = [null, undefined, NaN, 'abc', 0, 66, -3, -0.04, 66.5].map(v => n(v));
  same(got, ['0.0', EM, EM, EM, '0.0', '66.0', MINUS + '3.0', '0.0', '66.5'], 'n(null, undefined, NaN, "abc", 0, 66, -3, -0.04, 66.5)');
});
// Correction round (attempt 2), C3: hybrid-impact.js runs in a vm context with a stub of FFFL_HYBRID_SCENARIO; impactModel() is called with crafted play values. The class comes from the ROUNDED text of the cell.
check('hybrid-impact.js: the up/down class follows the rounded impact text; a change that shows 0.0 pp has no class (R4, sign from the rounded value)', () => {
  const stub = { esc: s => String(s), px: x => String(x), cx: x => String(x), simNote: () => '', n: x => String(x), RUNS: { baseline: 20000 }, sharedBaseline: () => null };
  const c = vm.createContext({ FFFL_HYBRID_SCENARIO: stub });
  vm.runInContext(nfSrc, c, { filename: 'number-format.js' });
  vm.runInContext(read('hybrid-impact.js'), c, { filename: 'hybrid-impact.js' });
  const I = vm.runInContext('globalThis.FFFL_HYBRID_IMPACT', c);
  assert.ok(I && typeof I.impactModel === 'function', 'FFFL_HYBRID_IMPACT.impactModel exists after loading hybrid-impact.js: ' + show(Object.keys(I || {})));
  // id: [live play, pregame play, impact text, class]
  const cases = {
    a: [30, 20, '+10.0 pp', 'up'], b: [20, 25, MINUS + '5.0 pp', 'down'], c: [20, 20.04, '0.0 pp', ''], d: [20.04, 20, '0.0 pp', ''], e: [20, 20, '0.0 pp', ''],
    f: [20.06, 20, '+0.1 pp', 'up'], g: [20, 20.06, MINUS + '0.1 pp', 'down'], h: [20, 20.03, '0.0 pp', ''],
  };
  const ids = Object.keys(cases);
  const state = { state: 'live', counts: { final: 1 }, starterCount: 9, score: 10, projected: 100, remainingFraction: 0.5 };
  const m = {
    data: { liveModel: { teams: Object.fromEntries(ids.map(id => [id, state])) }, teams: ids.map(id => ({ id, name: id.toUpperCase() })) },
    base: { teams: ids.map(id => ({ id, play: cases[id][0] })) },
  };
  const rowsOut = I.impactModel(m, { teams: ids.map(id => ({ id, play: cases[id][1] })) });
  eq(rowsOut.length, ids.length, 'rows from impactModel');
  for (const id of ids) {
    const r = rowsOut.find(x => x.id === id);
    assert.ok(r, 'row ' + id + ' exists');
    eq(r.impact, cases[id][2], 'impact text of row ' + id);
    eq(r.cls, cases[id][3], 'class of row ' + id + ' (impact ' + show(r.impact) + ')');
  }
  eq(read('hybrid-impact.js').includes("cls: diff > 0 ? 'up' : diff < 0 ? 'down' : ''"), false, 'the old class expression from the raw diff in hybrid-impact.js');
});

// ================================================================ 3 the classic fallback (the shared files work with and without number-format.js)
// Approach: the helper lines are cut out of the source text and run in a vm context. front-office.js: the two helper lines at the top of the module (FF, wt, num, signed, pct, record, signClass).
// odds-tracker.js: the pctText and rawDelta lines, with stubs for metric, finite and seedMetric. The rest of both files (the mounts) is checked as source text.
const foSrc = read('front-office.js');
const foAt = foSrc.indexOf('const FF=()=>globalThis.FFFL_FORMAT;'), foEnd = foSrc.indexOf('\n', foSrc.indexOf('const signClass='));
const foHelpers = foAt >= 0 && foEnd > foAt ? foSrc.slice(foAt, foEnd) : '';
function loadFo(withFormat) {
  const c = vm.createContext({});
  if (withFormat) vm.runInContext(nfSrc, c, { filename: 'number-format.js' });
  return vm.runInContext(foHelpers + '\n;({ num, signed, pct, wt, record, signClass })', c, { filename: 'front-office.js (helpers)' });
}
const otSrc = read('odds-tracker.js');
const otAt = otSrc.indexOf('const FF=()=>root.FFFL_FORMAT'), otEnd = otSrc.indexOf(' const fmt=', otAt);
const otRaw = otSrc.indexOf('const rawDelta='), otRawEnd = otSrc.indexOf('\n', otRaw);
function loadOt(withFormat) {
  const c = vm.createContext({});
  if (withFormat) vm.runInContext(nfSrc, c, { filename: 'number-format.js' });
  const stubs = 'var root=globalThis; var metric="play"; const finite=Number.isFinite, seedMetric=m=>m==="expected"||m==="likely"||m==="projected";\n';
  const code = stubs + otSrc.slice(otAt, otEnd) + '\n' + otSrc.slice(otRaw, otRawEnd) + '\n;({ pctText, rawDelta, setMetric: m => { metric = m; } })';
  return vm.runInContext(code, c, { filename: 'odds-tracker.js (helpers)' });
}
check('the helper lines of front-office.js and odds-tracker.js were found in the source', () => {
  assert.ok(foAt >= 0 && foEnd > foAt && foHelpers.length > 300 && foHelpers.length < 3000, 'front-office.js helper slice: from ' + foAt + ' to ' + foEnd + ', length ' + foHelpers.length);
  assert.ok(otAt >= 0 && otEnd > otAt && otRaw > otEnd && otRawEnd > otRaw, 'odds-tracker.js helper slices: pctText ' + otAt + '-' + otEnd + ', rawDelta ' + otRaw + '-' + otRawEnd);
});
check('classic fallback, front-office.js without number-format.js: num, signed, pct, wt, signClass give today\'s text (hyphen minus, 2-decimal pct, ${v}%)', () => {
  const h = loadFo(false);
  eq(h.num(66), '66.0', 'num(66)'); eq(h.num(-3.25), '-3.3', 'num(-3.25)'); eq(h.num(5, 0), '5', 'num(5, 0)'); eq(h.num(1.5, 2), '1.50', 'num(1.5, 2)'); eq(h.num(NaN), EM, 'num(NaN)');
  eq(h.signed(1.5), '+1.5', 'signed(1.5)'); eq(h.signed(-1.5), '-1.5', 'signed(-1.5)'); eq(h.signed(0), '0.0', 'signed(0)'); eq(h.signed(0.04), '+0.0', 'signed(0.04)');
  eq(h.pct(61.1), '61.10%', 'pct(61.1)'); eq(h.pct(0), '0.00%', 'pct(0)'); eq(h.pct(NaN), EM, 'pct(NaN)');
  eq(h.wt(90), '90%', 'wt(90)'); eq(h.wt(100), '100%', 'wt(100)'); eq(h.wt(87.5), '87.5%', 'wt(87.5)');
  eq(h.record({ wins: 6, losses: 7, ties: 1 }), '6' + EN + '7' + EN + '1', 'record(6-7-1)');
  eq(h.signClass(1.5), '<span class="fo-pos">+1.5</span>', 'signClass(1.5)'); eq(h.signClass(-1.5), '<span class="fo-neg">-1.5</span>', 'signClass(-1.5)'); eq(h.signClass(0), '0.0', 'signClass(0)');
  eq(h.signClass(NaN), EM, 'signClass(NaN)');
});
check('front-office.js with number-format.js: num, signed, pct, wt and signClass follow the rules (U+2212, 1-decimal percentages, no sign at a rounded zero)', () => {
  const h = loadFo(true);
  eq(h.num(66), '66.0', 'num(66)'); eq(h.num(-3.25), MINUS + '3.3', 'num(-3.25)'); eq(h.num(5, 0), '5', 'num(5, 0) (counts keep toFixed(0))'); eq(h.num(1.5, 2), '1.50', 'num(1.5, 2)'); eq(h.num(-0.45, 2), MINUS + '0.45', 'num(-0.45, 2)');
  eq(h.num(NaN), EM, 'num(NaN)');
  eq(h.signed(1.5), '+1.5', 'signed(1.5)'); eq(h.signed(-1.5), MINUS + '1.5', 'signed(-1.5)'); eq(h.signed(0.04), '0.0', 'signed(0.04)'); eq(h.signed(-0.04), '0.0', 'signed(-0.04)');
  eq(h.pct(61.1), '61.1%', 'pct(61.1)'); eq(h.pct(0), '0%', 'pct(0)'); eq(h.pct(100), '100%', 'pct(100)'); eq(h.pct(0.04), '<0.1%', 'pct(0.04)'); eq(h.pct(99.96), '>99.9%', 'pct(99.96)'); eq(h.pct(NaN), EM, 'pct(NaN)');
  eq(h.wt(90), '90.0%', 'wt(90)'); eq(h.wt(100), '100%', 'wt(100)');
  eq(h.signClass(1.5), '<span class="fo-pos">+1.5</span>', 'signClass(1.5)'); eq(h.signClass(-1.5), '<span class="fo-neg">' + MINUS + '1.5</span>', 'signClass(-1.5)');
  eq(h.signClass(-0.04), '0.0', 'signClass(-0.04): a rounded zero has no sign and no class'); eq(h.signClass(0.04), '0.0', 'signClass(0.04)');
  eq(h.record({ wins: 6, losses: 7, ties: 0 }), '6' + EN + '7', 'record(6-7)');
});
check('front-office.js source: weights through wt(), grades at 1 decimal with the formatter and 2 or digits without, and the regression text of the weight sentence', () => {
  for (const w of ['wt(x.reportCard.coveredWeight)', 'wt(reportWeights.management)', 'wt(reportWeights.season)', 'wt(reportWeights.recent)', 'wt(g.weight)', 'wt(p.teams[id].reportCard.coveredWeight)']) {
    assert.ok(foSrc.includes(w), 'front-office.js has ' + w);
  }
  assert.ok(foSrc.includes('wt(c.coveredWeight)} of management category weight available.'), 'the coverage sentence keeps the space after "of": not found');
  eq(count(foSrc, 'ofmanagement'), 0, 'occurrences of the text "ofmanagement"');
  assert.ok(foSrc.includes('num(g.score,FF()?1:digits)'), 'gradeMark: score at 1 decimal with the formatter, digits without');
  eq(count(foSrc, 'num(original.score,FF()?1:2)'), 2, 'priorScore and scoreChanged compare the original score at FF()?1:2');
  eq(count(foSrc, 'num(grade.score,FF()?1:2)'), 1, 'scoreChanged compares the new grade score at FF()?1:2');
  assert.ok(foSrc.includes('num(Math.abs(p.roundPeerDelta),FF()?1:2)'), 'starter points: 1 decimal with the formatter, 2 without');
});
check('classic fallback, odds-tracker.js: without number-format.js pctText and rawDelta give today\'s text; with it, the rules', () => {
  const a = loadOt(false);
  eq(a.pctText(52.64), '52.6%', 'no formatter: pctText(52.64)'); eq(a.pctText(0), '0.0%', 'no formatter: pctText(0)'); eq(a.pctText(100), '100.0%', 'no formatter: pctText(100)'); eq(a.pctText(0.04), '0.0%', 'no formatter: pctText(0.04)');
  eq(a.rawDelta(1.2), '+1.2 pp', 'no formatter: rawDelta(1.2)'); eq(a.rawDelta(-1.2), '-1.2 pp', 'no formatter: rawDelta(-1.2)'); eq(a.rawDelta(0), '0.0 pp', 'no formatter: rawDelta(0)'); eq(a.rawDelta(NaN), EM, 'no formatter: rawDelta(NaN)');
  a.setMetric('expected');
  eq(a.rawDelta(-0.5), '-0.50 seed', 'no formatter, seed metric: rawDelta(-0.5)');
  const b = loadOt(true);
  eq(b.pctText(52.64), '52.6%', 'formatter: pctText(52.64)'); eq(b.pctText(0), '0%', 'formatter: pctText(0)'); eq(b.pctText(100), '100%', 'formatter: pctText(100)'); eq(b.pctText(0.04), '<0.1%', 'formatter: pctText(0.04)');
  eq(b.pctText(99.96), '>99.9%', 'formatter: pctText(99.96)');
  eq(b.rawDelta(1.2), '+1.2 pp', 'formatter: rawDelta(1.2)'); eq(b.rawDelta(-1.2), MINUS + '1.2 pp', 'formatter: rawDelta(-1.2)'); eq(b.rawDelta(0.04), '0.0 pp', 'formatter: rawDelta(0.04)'); eq(b.rawDelta(NaN), EM, 'formatter: rawDelta(NaN)');
  b.setMetric('expected');
  eq(b.rawDelta(-0.5), MINUS + '0.50 seed', 'formatter, seed metric: rawDelta(-0.5)'); eq(b.rawDelta(0.004), '0.0 seed', 'formatter, seed metric: rawDelta(0.004)'); eq(b.rawDelta(0.5), '+0.50 seed', 'formatter, seed metric: rawDelta(0.5)');
});
check('odds-tracker.js source: chanceText feeds the table, recovered samples, matrix and seed distribution; the only toFixed(1)+\'%\' left is the fallback inside pctText', () => {
  eq(count(otSrc, "toFixed(1)+'%'"), 1, "occurrences of toFixed(1)+'%'");
  eq(count(otSrc, 'pctText('), 1, 'calls of pctText( (the fallback of chanceText)');
  eq(count(otSrc, 'chanceText('), 4, 'calls of chanceText( (fmt, recovered samples table, fmtPct, seed distribution)');
  assert.ok(otSrc.includes('const chanceText=v=>FF()?FF().chance(v,H.RUNS):pctText(v);'), 'chanceText rounds by the poll runs');
  assert.ok(otSrc.includes("pctText=v=>FF()?FF().pct(v):v.toFixed(1)+'%'"), 'pctText takes the formatter when present and toFixed(1) otherwise');
  assert.ok(otSrc.includes('<b>${chanceText(v)}</b>'), 'the seed distribution value goes through chanceText');
});

// ================================================================ 4 carried design 3 (results and team focus): the hooks in the JS
check('front-office.js: the report card outcome word and the season log result carry ds-win, ds-loss or ds-tie (word or letter only)', () => {
  for (const s of ['<span class="ds-win">Won</span>', '<span class="ds-loss">Lost</span>', '<span class="ds-tie">Tied</span>']) assert.ok(foSrc.includes(s), 'front-office.js has ' + s);
  assert.ok(foSrc.includes("'Result unavailable vs'"), "the no-result text 'Result unavailable vs' is a plain string");
  assert.ok(foSrc.includes("['W','L','T'].includes(z.result)?`<span class=\"ds-${z.result==='W'?'win':z.result==='L'?'loss':'tie'}\">${z.result}</span>`:esc(z.result)"), 'the Lineups season log wraps W, L and T in ds-win, ds-loss and ds-tie and escapes any other value');
});
check('front-office.js: the focus toggle puts ds-team-focus on the .fo-award team buttons whose team is the focus id', () => {
  assert.ok(foSrc.includes("root.querySelectorAll('.fo-award .fo-team[data-fo-team]').forEach(b=>b.classList.toggle('ds-team-focus',b.dataset.foTeam===id))"), 'the ds-team-focus toggle for .fo-award .fo-team[data-fo-team]: not found');
  eq(count(foSrc, 'ds-team-focus'), 1, 'occurrences of ds-team-focus in front-office.js');
  assert.ok(foSrc.indexOf("classList.toggle('focused'") < foSrc.indexOf("classList.toggle('ds-team-focus'"), 'ds-team-focus is set after the focused toggle');
});
check('hybrid-league.js: a final tie line gets ds-tie, a win gets pv-win, a loss pv-lose, an unplayed line none', () => {
  const src = read('hybrid-league.js');
  assert.ok(src.includes("const line = (id, text, side, res) => `<div class=\"pv-line${!res ? '' : res === 'tie' ? ' ds-tie' : res === side ? ' pv-win' : ' pv-lose'}\">"), 'the line() helper with the ds-tie branch: not found');
  eq(count(src, "' ds-tie'"), 1, "occurrences of ' ds-tie' in hybrid-league.js");
});

// ================================================================ a small rule parser (comments stripped, @media blocks walked, comma lists split); the same as test-ui-phase8b.mjs
const stripComments = s => s.replace(/\/\*[\s\S]*?\*\//g, '');
const norm = s => String(s).replace(/\s+/g, ' ').trim();
const compact = v => String(v).replace(/\s+/g, '').toLowerCase();

function splitTop(s, sep) {   // split at sep, outside (), [] and quotes
  const out = [];
  let depth = 0, quote = '', cur = '';
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quote) {
      cur += c;
      if (c === '\\') { i++; cur += s[i] || ''; }
      else if (c === quote) quote = '';
      continue;
    }
    if (c === '"' || c === "'") { quote = c; cur += c; continue; }
    if (c === '(' || c === '[') depth++;
    else if (c === ')' || c === ']') depth--;
    if (c === sep && depth <= 0) { out.push(cur); cur = ''; continue; }
    cur += c;
  }
  out.push(cur);
  return out;
}
function parseDecls(body) {
  const out = [];
  for (const part of splitTop(body, ';')) {
    const k = part.indexOf(':');
    if (k < 0) continue;
    const prop = part.slice(0, k).trim().toLowerCase();
    let value = part.slice(k + 1).trim(), important = false;
    const m = /\s*!\s*important\s*$/i.exec(value);
    if (m) { important = true; value = value.slice(0, m.index).trim(); }
    if (prop) out.push({ prop, value, important });
  }
  return out;
}
function parseRules(text) {
  const src = stripComments(text);
  const out = [];
  const walk = (from, to, media) => {
    let pos = from;
    while (pos < to) {
      const open = src.indexOf('{', pos);
      if (open < 0 || open >= to) break;
      let depth = 1, j = open + 1;
      while (j < to && depth > 0) { if (src[j] === '{') depth++; else if (src[j] === '}') depth--; j++; }
      const innerEnd = depth === 0 ? j - 1 : j;
      const prelude = src.slice(pos, open).split(';').pop().trim();
      if (prelude.startsWith('@')) { if (/^@(?:media|supports|layer)\b/i.test(prelude)) walk(open + 1, innerEnd, norm(prelude)); }
      else out.push({ selectors: splitTop(prelude, ',').map(norm).filter(Boolean), body: src.slice(open + 1, innerEnd), media });
      pos = j;
    }
  };
  walk(0, src.length, '');
  return out.map(r => Object.assign({}, r, { decls: parseDecls(r.body) }));
}
const hasSel = (r, sel) => r.selectors.includes(norm(sel));
const val = d => d ? compact(d.value) + (d.important ? '!important' : '') : null;
// the class, attribute and pseudo-class count of a selector (its middle specificity figure): .a, [b], :c each count one
const classCount = sel => (String(sel).match(/\.[\w-]+|\[[^\]]*\]|:(?!:)[\w-]+/g) || []).length;

const blockAt = css.indexOf(HEAD_8C);
const block = blockAt >= 0 ? css.slice(blockAt) : '';
const blockRules = parseRules(block);
const FOCUS_SEL = '.fo-award.focused .fo-team[data-fo-team].ds-team-focus';
const OLDER_SEL = '.fo-award.focused .fo-team[data-fo-team]:only-of-type';

// ================================================================ 5 the FFFL-UI8c block of the stylesheet
check('the parser handles crafted input (comments, comma lists, !important, attribute selectors), and the block is found', () => {
  const rs = parseRules('/* a{color:red} */.a,.b [c="x,y"]{color:var(--teal)!important;font-weight:700}.d{}');
  same(rs.map(r => r.selectors), [['.a', '.b [c="x,y"]'], ['.d']], 'selector lists of the crafted text');
  same(rs[0].decls, [{ prop: 'color', value: 'var(--teal)', important: true }, { prop: 'font-weight', value: '700', important: false }], 'declarations of the crafted rule');
  eq(classCount(FOCUS_SEL), 5, 'class count of ' + FOCUS_SEL); eq(classCount(OLDER_SEL), 5, 'class count of ' + OLDER_SEL); eq(classCount('.fo-team[data-fo-team]'), 2, 'class count of the plain team button rule');
  assert.ok(blockAt > 0 && block.length > 100, 'the FFFL-UI8c heading is in the stylesheet: found at ' + blockAt + ', block length ' + block.length);
});
check('the FFFL-UI8c heading appears once, after the FFFL-UI8b heading, and the tag appears nowhere else', () => {
  eq(count(css, HEAD_8C), 1, 'exact FFFL-UI8c headings');
  eq(count(css, 'FFFL-UI8c'), 1, 'occurrences of the text FFFL-UI8c');
  const at8b = css.indexOf(HEAD_8B);
  assert.ok(at8b >= 0 && at8b < blockAt, 'the FFFL-UI8b heading comes before the FFFL-UI8c heading: UI8b at ' + at8b + ', UI8c at ' + blockAt);
  eq(css.endsWith('\n'), true, 'the stylesheet ends with a line break');
});
check('the block holds exactly two rules: the tabular-figures rule and the one shared-lead focus rule', () => {
  eq(blockRules.length, 2, 'rules in the FFFL-UI8c block: ' + show(blockRules.map(r => r.selectors)));
  eq(blockRules.filter(r => r.media).length, 0, 'rules inside a media query in the block');
  eq(blockRules.filter(r => r.selectors.some(s => s.includes('ds-team-focus'))).length, 1, 'rules with ds-team-focus in the block');
});
check('tabular figures: one rule sets font-variant-numeric: tabular-nums on the six listed selectors and nothing else', () => {
  const r = blockRules[0];
  same(r.selectors, ['.pv-metric b', '.mini-stats strong', '.fo-award-value', '.fo-total', '.fo-swap b', '.fo-grade-head strong'], 'selectors of the tabular rule');
  same(r.decls, [{ prop: 'font-variant-numeric', value: 'tabular-nums', important: false }], 'declarations of the tabular rule');
});
check('shared-lead focus rule: one rule, selector .fo-award.focused .fo-team[data-fo-team].ds-team-focus, colour teal and weight 700, both !important, nothing else', () => {
  const r = blockRules.find(x => hasSel(x, FOCUS_SEL));
  assert.ok(r, 'a rule with the selector ' + FOCUS_SEL + ' in the block: found selectors ' + show(blockRules.map(x => x.selectors)));
  same(r.selectors, [FOCUS_SEL], 'selector list of the focus rule (one selector)');
  same(r.decls.map(d => d.prop + ':' + val(d)), ['color:var(--teal)!important', 'font-weight:700!important'], 'declarations of the focus rule');
});
check('shared-lead focus rule: its specificity is at least that of the older single-leader rule and it comes after it, so it wins the plain team-button rule (all three carry !important)', () => {
  const olderAt = css.indexOf(OLDER_SEL), plainAt = css.indexOf('.fo-team[data-fo-team]{'), newAt = css.lastIndexOf(FOCUS_SEL);
  assert.ok(olderAt > 0 && plainAt > 0 && newAt > blockAt, 'positions: plain rule ' + plainAt + ', older rule ' + olderAt + ', new rule ' + newAt + ', block ' + blockAt);
  assert.ok(plainAt < newAt && olderAt < newAt, 'the focus rule is after the plain team-button rule and the older rule: plain ' + plainAt + ', older ' + olderAt + ', new ' + newAt);
  assert.ok(classCount(FOCUS_SEL) >= classCount(OLDER_SEL), 'class count of the focus rule ' + classCount(FOCUS_SEL) + ' against the older rule ' + classCount(OLDER_SEL));
  assert.ok(classCount(FOCUS_SEL) > classCount('.fo-team[data-fo-team]'), 'class count of the focus rule ' + classCount(FOCUS_SEL) + ' against the plain team-button rule ' + classCount('.fo-team[data-fo-team]'));
});
check('the FFFL-UI8c block sets only font-variant-numeric, color and font-weight: no size, spacing, radius, background or border', () => {
  const props = [...new Set(blockRules.flatMap(r => r.decls.map(d => d.prop)))].sort();
  same(props, ['color', 'font-variant-numeric', 'font-weight'], 'properties set in the block');
  const imp = blockRules.flatMap(r => r.decls.filter(d => d.important).map(d => d.prop));
  same(imp, ['color', 'font-weight'], '!important declarations in the block (only the focus rule has them)');
});
check('the FFFL-UI8c block has no .tx-, .tabbar or .sheet selector and no older task tag (colour literals are the 8a test\'s: this file reads the resolved stylesheet)', () => {
  const names = block.match(/\.(?:tx-|tabbar|sheet)[\w-]*/g) || [];
  same(names, [], 'selectors with .tx-, .tabbar or .sheet in the block');
  const tags = block.match(/FFFL-UI8a|FFFL-UI8b|FFFL-04b|FFFL-03c|FFFL-03d|FFFL-UI7b|FFFL-UI7c/g) || [];
  same(tags, [], 'older task tags in the block');
});

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
