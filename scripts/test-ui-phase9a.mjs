// FFFL-UI9a host test: UI handoff Phase 9, part a (data loading: design 4 and N3).
//   1 the source text: no "?t=" and no "no-store" in the six hybrid data files; every data fetch revalidates ("cache: 'no-cache'"), with two named exceptions;
//   2 hybrid-preview.js: load() no longer reads data/front-office.json; loadFo(), ensureFo(), init() and renderPhase() (the shared loader and who calls it);
//   3 behaviour in a vm: the loader slice of hybrid-preview.js (loadFo and ensureFo) runs against a mock fetch: one request, a fresh parsed object per call, retry after a failure;
//   4 behaviour in a vm: the Front Office loader slice of hybrid-managers.js (opts.loadFrontOffice, else its own no-cache fetch);
//   5 front-office.js: both fetch sites read globalThis.FFFL_LOAD_FRONT_OFFICE when it is set, else their own no-cache fetch (source text);
//   6 the Home cards (Schedule luck, Roster depth) show "Loading Front Office data…" while st.foLoading is true.
// Not covered here: front-office.js run in a vm WITHOUT the global (its own fetch and resp.json()) is test-ui-phase7c.mjs; the browser (network tab, 304 replies, the late re-render) is the operator's.
// This test does not read hybrid-preview.css. It has no browser and no network: fetch is a mock.
// Run from app/:  node scripts/test-ui-phase9a.mjs
// Node built-ins only. One PASS line per check; exit code 1 on any failure.
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

const app = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = f => fs.readFileSync(path.join(app, f), 'utf8');
const count = (s, sub) => s.split(sub).length - 1;
// check() prints only the first line of a failure message, so messages are one line and carry the actual value: show() is JSON on one line, cut at n characters.
const show = (v, n = 400) => { const s = String(JSON.stringify(v)); return s.length > n ? s.slice(0, n) + '...' : s; };
const eq = (actual, expected, what) => assert.equal(actual, expected, what + ': got ' + show(actual) + ', expected ' + show(expected));
const same = (actual, expected, what) => assert.deepEqual(actual, expected, what + ': got ' + show(actual) + ', expected ' + show(expected));

let failed = 0, passed = 0;
async function check(name, fn) {
  try { await fn(); passed++; console.log('PASS ' + name); }
  catch (e) { failed++; console.log('FAIL ' + name + ': ' + (e && e.message ? e.message.split('\n')[0] : e)); }
}

// text between two markers (the start marker included); the test fails loudly when a marker is missing
function slice(src, a, b) {
  const i = src.indexOf(a);
  assert.ok(i >= 0, 'marker not found: ' + a);
  const j = src.indexOf(b, i + a.length);
  assert.ok(j > i, 'end marker not found after "' + a + '": ' + b);
  return src.slice(i, j);
}
const FILES = ['hybrid-preview.js', 'hybrid-managers.js', 'hybrid-data.js', 'hybrid-league.js', 'front-office.js', 'odds-tracker.js'];
const SRC = {};
for (const f of FILES) SRC[f] = read(f);
const pre = SRC['hybrid-preview.js'], mgr = SRC['hybrid-managers.js'], fo = SRC['front-office.js'];

// ---------------------------------------------------------------- source scans
function bannedLines(src) {
  const out = [];
  src.split('\n').forEach((l, i) => { if (l.includes('?t=') || l.includes('no-store')) out.push((i + 1) + ': ' + l.trim().slice(0, 100)); });
  return out;
}
// The text between the parentheses of a call: i is the index just after "(". String literals are skipped (backslash escapes honoured).
function callArgs(src, i) {
  let depth = 1, j = i, q = null;
  for (; j < src.length; j++) {
    const ch = src[j];
    if (q) { if (ch === '\\') j++; else if (ch === q) q = null; continue; }
    if (ch === "'" || ch === '"' || ch === '`') q = ch;
    else if (ch === '(') depth++;
    else if (ch === ')') { depth--; if (depth === 0) break; }
  }
  assert.ok(depth === 0, 'unbalanced call at index ' + i);
  return src.slice(i, j);
}
// every fetch( and fetchFn( call in the text, with its argument text and line number
function fetchCalls(src) {
  const out = [], re = /\b(fetch|fetchFn)\(/g;
  let m;
  while ((m = re.exec(src))) out.push({ fn: m[1], args: callArgs(src, m.index + m[0].length), line: src.slice(0, m.index).split('\n').length });
  return out;
}
// The only fetch calls without their own cache option; each has a reason, and the list is compared exactly.
const EXCEPTIONS = [
  { file: 'hybrid-preview.js', args: "'data/history/' + value", why: 'archiveSwitch(): an archive entry is fetched as the original app.js:68 does (plain fetch, no cache option; test-hybrid-switch.mjs pins it); not a Front Office or live-data request' },
  { file: 'hybrid-league.js', args: 'url, o', why: 'mount(): (url, o) => fetch(url, o) passes the option through; the one caller, loadPrior(), calls fetchFn(priorUrl(data), { cache: \'no-cache\' }) (scanned as a fetchFn call below)' }
];
const EXPECTED_CALLS = { 'hybrid-preview.js': 4, 'hybrid-managers.js': 1, 'hybrid-data.js': 1, 'hybrid-league.js': 2, 'front-office.js': 2, 'odds-tracker.js': 3 };

await check('source: none of the six hybrid data files contains "?t=" or "no-store" (app.js, a classic-only file, is not checked)', () => {
  const found = {};
  for (const f of FILES) found[f] = bannedLines(SRC[f]);
  for (const f of FILES) if (found[f].length) console.log('  found in ' + f + ': ' + found[f].join(' | '));
  same(found, Object.fromEntries(FILES.map(f => [f, []])), 'lines with "?t=" or "no-store" per file');
});

await check('source: every fetch( / fetchFn( call in the six files passes cache: \'no-cache\', except the two named pass-through or archive calls', () => {
  const missing = [], used = [], total = {};
  for (const f of FILES) {
    const calls = fetchCalls(SRC[f]);
    total[f] = calls.length;
    for (const c of calls) {
      if (/cache\s*:\s*'no-cache'/.test(c.args)) continue;
      const ex = EXCEPTIONS.find(e => e.file === f && e.args === c.args.trim());
      if (ex) used.push(f + ':' + c.line + ' ' + c.fn + '(' + c.args.trim() + ')'); else missing.push(f + ':' + c.line + ' ' + c.fn + '(' + c.args.trim().slice(0, 80) + ')');
    }
  }
  for (const e of EXCEPTIONS) console.log('  EXCEPTION ' + e.file + ' fetch(' + e.args + '): ' + e.why);
  same(missing, [], 'fetch calls without cache: \'no-cache\' that are not on the exception list');
  same(used.length, EXCEPTIONS.length, 'exception calls found (' + used.join(' | ') + ')');
  same(total, EXPECTED_CALLS, 'number of fetch( and fetchFn( calls per file (a new request needs a decision here)');
});

await check('source: the data requests keep their exact URLs, with no query string', () => {
  const urls = ['data/season-2026.json', 'data/odds-history.json', 'data/espn-current.json', 'data/front-office.json', 'data/history/index.json', 'data/recovered-live-preview.json'];
  const all = FILES.map(f => SRC[f]).join('\n');
  for (const u of urls) eq(all.includes("'" + u + "'"), true, 'the literal \'' + u + '\' appears (no ?t= suffix)');
  eq(/data\/[A-Za-z0-9\/_.-]+\.json'\s*\+/.test(all), false, 'a data/....json literal followed by + (a query string being built)');
});

// ================================================================ 2 hybrid-preview.js
await check('hybrid-preview.js: load() no longer reads data/front-office.json; the file has exactly one front-office.json request, inside loadFo()', () => {
  const loadSrc = slice(pre, 'function load() {', '// ---- snapshot switching');
  eq(loadSrc.includes('front-office'), false, 'load() mentions front-office');
  eq(/st\.fo\s*=\s*r\[/.test(loadSrc), false, 'load() assigns st.fo from a Promise.all result');
  eq(loadSrc.includes('foText = null; foGen++; st.fo = null; st.foLoading = false; st.foState = undefined;'), true, 'load() resets the loader state first');
  eq(count(pre, "fetch('data/front-office.json'"), 1, "count of fetch('data/front-office.json' in hybrid-preview.js");
  eq(slice(pre, 'function loadFo() {', '// Home cards that read st.fo').includes("fetch('data/front-office.json', { cache: 'no-cache' })"), true, 'that fetch is inside loadFo()');
  eq(count(pre, "soft('data/front-office.json')"), 0, "count of soft('data/front-office.json')");
});

await check('hybrid-preview.js: loadFo() keeps one text promise, parses per call, clears it on failure; ensureFo() has the three guards', () => {
  const loader = slice(pre, 'var foText = null, foGen = 0;', 'function validSeason(');
  const lf = slice(pre, 'function loadFo() {', '// Home cards that read st.fo');
  eq(lf.includes("{ cache: 'no-cache' }"), true, "loadFo uses { cache: 'no-cache' }");
  eq(lf.includes('r.text()'), true, 'loadFo keeps the response text (r.text())');
  eq(lf.includes('r.json()'), false, 'loadFo calls r.json()');
  eq(count(lf, 'JSON.parse(t)'), 1, 'count of JSON.parse(t) in loadFo (once per call)');
  eq(lf.includes("if (!r.ok) throw new Error('HTTP ' + r.status);"), true, 'loadFo turns an HTTP error into a rejection');
  eq(count(lf, 'if (foText === p) foText = null;'), 2, 'count of clear-if-still-mine (fetch failure, parse failure) in loadFo');
  eq(lf.includes('p.catch('), true, 'loadFo clears on a rejected fetch (p.catch)');
  eq(/if \(st\.fo \|\| st\.foLoading \|\| st\.foState\) return;/.test(loader), true, 'ensureFo returns when st.fo, st.foLoading or st.foState is set');
  eq(loader.includes('if (gen !== foGen) return;'), true, 'ensureFo ignores a settle that a later load() has superseded');
});

await check('hybrid-preview.js: init() sets globalThis.FFFL_LOAD_FRONT_OFFICE = loadFo once, before wiring, load() and every mount*()', () => {
  eq(count(pre, 'globalThis.FFFL_LOAD_FRONT_OFFICE = loadFo;'), 1, 'count of the assignment');
  eq(count(pre, 'FFFL_LOAD_FRONT_OFFICE ='), 1, 'count of any assignment to FFFL_LOAD_FRONT_OFFICE');
  const initAt = pre.indexOf('function init() {');
  assert.ok(initAt >= 0, 'function init() { not found');
  const body = pre.slice(initAt);
  const setAt = body.indexOf('globalThis.FFFL_LOAD_FRONT_OFFICE = loadFo;');
  eq(setAt > 0, true, 'the assignment is inside init() (index ' + setAt + ')');
  const first = body.slice(0, setAt);
  eq(/wire[A-Za-z]*\(\)|renderPhase\(\)|load\(\)|mount[A-Za-z]*\(\)/.test(first), false, 'a call before the assignment inside init(): ' + show(first.slice(first.indexOf('{') + 1).trim()));
  eq(setAt < body.indexOf('load().then'), true, 'assignment before load().then');
  eq(setAt < body.indexOf('mountManagers();'), true, 'assignment before mountManagers();');
});

await check('hybrid-preview.js: renderPhase() calls ensureFo() only for the Season Review and Offseason phases, after the loading and no-season returns, before buildPhase', () => {
  eq(pre.includes("draft: 'Offseason & Draft'") && pre.includes("review: 'Season Review'"), true, 'PHASES names draft = Offseason & Draft and review = Season Review');
  eq(count(pre, 'ensureFo();'), 1, 'count of ensureFo(); calls in the file');
  const rp = slice(pre, 'function renderPhase() {', 'function loadingState()');
  const call = "if (ui.phase === 'review' || ui.phase === 'draft') ensureFo();";
  eq(count(rp, call), 1, 'the guarded call inside renderPhase');
  const at = rp.indexOf(call);
  eq(at > rp.indexOf('if (ui.loading)') && at > rp.indexOf('if (!st.season || !st.standings)') && at < rp.indexOf('buildPhase(ui.phase)'), true, 'order: loading return, no-season return, ensureFo, buildPhase');
});

await check('hybrid-preview.js: refresh() text is unchanged (it still calls load() and nothing about Front Office), as test-hybrid-switch.mjs pins it', () => {
  const m = /function refresh\(\) \{\s*var prev = st\.input;\s*return load\(\)\.then\(function \(\) \{ if \(st\.input !== prev\) afterSwitch\(prev\); \}\);\s*\}/.exec(pre);
  eq(!!m, true, 'refresh() matches the pinned text');
  eq(/front|foText|ensureFo|loadFo/i.test(m ? m[0] : ''), false, 'refresh() text mentions Front Office');
});

await check('hybrid-preview.js: mountManagers() hands the shared loader to the Managers view as loadFrontOffice: loadFo', () => {
  const mm = slice(pre, 'function mountManagers() {', 'function impactMessage(');
  eq(count(mm, 'loadFrontOffice: loadFo,'), 1, 'count of loadFrontOffice: loadFo, in mountManagers');
  eq(mm.indexOf('loadFrontOffice: loadFo,') > mm.indexOf('Mg.mount({'), true, 'the option is inside the Mg.mount({ ... }) call');
});

// ================================================================ 3 behaviour: the loader slice of hybrid-preview.js
// The slice from "var foText" to "function validSeason(" is evaluated inside a function whose parameters are the page's fetch, st, ui and renderPhase.
const LOADER_SRC = slice(pre, 'var foText = null, foGen = 0;', 'function validSeason(');
const makeHarness = vm.runInContext(
  '(function (fetch, st, ui, renderPhase) {\n' + LOADER_SRC + '\nreturn { loadFo: loadFo, ensureFo: ensureFo, reset: function () { foText = null; foGen++; } };\n})',
  vm.createContext({}), { filename: 'hybrid-preview.js (loader slice)' });

const tick = () => new Promise(r => setImmediate(r));   // a macrotask: every pending promise callback has run when it returns
const deferred = () => { let resolve, reject; const promise = new Promise((a, b) => { resolve = a; reject = b; }); return { promise, resolve, reject }; };
async function rejection(pr, what) {
  try { await pr; } catch (e) { return e; }
  throw new Error(what + ': expected a rejection, got a value');
}
const FO = JSON.stringify({ generatedAt: 'g', teams: { dak: { summary: { scheduleLuckWins: 1.5, allPlayExpectedWins: 8.25 } }, bos: { summary: { scheduleLuckWins: -0.5, allPlayExpectedWins: 7 } } } });
// responses record which reader the code used: used = ['text'] or ['json']
function okResp(body) { const used = [], r = { ok: true, status: 200, used, text: () => { used.push('text'); return Promise.resolve(body); }, json: () => { used.push('json'); return Promise.resolve().then(() => JSON.parse(body)); } }; return Promise.resolve(r); }
function httpResp(status) { return Promise.resolve({ ok: false, status, used: [], text: () => Promise.resolve(''), json: () => Promise.resolve({}) }); }
const netFail = () => Promise.reject(new Error('network down'));
// steps: functions returning the response promise; the last one repeats. f.calls records { url, o } for every request.
function mkFetch(...steps) {
  const calls = [];
  const f = (url, o) => { calls.push({ url, o }); return steps[Math.min(calls.length - 1, steps.length - 1)](); };
  f.calls = calls;
  return f;
}
function mkLoader(f, st, ui, renderPhase) { return makeHarness(f, st || {}, ui || {}, renderPhase || (() => {})); }
function mkHome(phase, f) {
  const H = { st: { season: {}, fo: null, foLoading: false, foState: undefined }, ui: { loading: false, phase }, renders: [] };
  // the real renderPhase() calls ensureFo() again for review and offseason: the stub does the same, to show a failure does not loop
  H.L = mkLoader(f, H.st, H.ui, () => { H.renders.push({ fo: H.st.fo, loading: H.st.foLoading, state: H.st.foState }); if (H.ui.phase === 'review' || H.ui.phase === 'draft') H.L.ensureFo(); });
  return H;
}

await check('loadFo (vm): two calls, one request: URL exactly data/front-office.json, only the cache option, set to no-cache; the text is read, not json()', async () => {
  const f = mkFetch(() => okResp(FO)), L = mkLoader(f);
  const a = await L.loadFo(), b = await L.loadFo();
  eq(f.calls.length, 1, 'requests after two sequential loadFo() calls');
  eq(f.calls[0].url, 'data/front-office.json', 'request URL');
  same(Object.keys(f.calls[0].o), ['cache'], 'request option names');
  eq(f.calls[0].o.cache, 'no-cache', 'request cache option');
  eq(JSON.stringify(a), FO, 'first result');
  eq(JSON.stringify(b), FO, 'second result');
  const g = mkFetch(() => okResp(FO)), M = mkLoader(g);
  await Promise.all([M.loadFo(), M.loadFo(), M.loadFo()]);
  eq(g.calls.length, 1, 'requests after three concurrent loadFo() calls');
});

await check('loadFo (vm): every call resolves to its own object: changing one result changes no other', async () => {
  const f = mkFetch(() => okResp(FO)), L = mkLoader(f);
  const a = await L.loadFo();
  a.teams.dak.summary.scheduleLuckWins = 99; a.teams.extra = { x: 1 }; delete a.generatedAt; a.teams.bos.summary.sorted = [3, 2, 1].sort();
  const b = await L.loadFo(), c = await L.loadFo();
  eq(a === b || b === c || a === c, false, 'two loadFo() results are the same object');
  eq(a.teams === b.teams || b.teams === c.teams, false, 'two results share the teams object');
  eq(JSON.stringify(b), FO, 'result after another result was changed');
  eq(JSON.stringify(c), FO, 'third result');
  b.teams.dak.summary.scheduleLuckWins = -7;
  eq(JSON.stringify(c), FO, 'third result after the second was changed');
  eq(f.calls.length, 1, 'requests');
});

await check('loadFo (vm): a rejected fetch rejects every waiting call, and the next call fetches again (then keeps the good result)', async () => {
  const f = mkFetch(netFail, () => okResp(FO)), L = mkLoader(f);
  const p1 = L.loadFo(), p2 = L.loadFo();
  const [e1, e2] = await Promise.all([rejection(p1, 'first'), rejection(p2, 'second')]);
  eq(e1.message + '/' + e2.message, 'network down/network down', 'both concurrent calls share the failure');
  eq(f.calls.length, 1, 'requests for two concurrent calls that fail');
  await tick();
  const ok = await L.loadFo();
  eq(f.calls.length, 2, 'requests after the retry call');
  eq(JSON.stringify(ok), FO, 'result of the retry');
  await L.loadFo();
  eq(f.calls.length, 2, 'requests after a later call (the good result is kept)');
});

await check('loadFo (vm): an HTTP error and an unparseable body each reject, and each is retried by the next call', async () => {
  const f = mkFetch(() => httpResp(503), () => okResp('{not json'), () => okResp(FO)), L = mkLoader(f);
  const e1 = await rejection(L.loadFo(), 'HTTP 503');
  eq(e1.message, 'HTTP 503', 'message for an HTTP error');
  await tick();
  const e2 = await rejection(L.loadFo(), 'bad body');
  eq(/JSON|token|Unexpected|property/i.test(e2.message), true, 'message for an unparseable body: ' + show(e2.message));
  eq(f.calls.length, 2, 'requests after the two failures');
  await tick();
  eq(JSON.stringify(await L.loadFo()), FO, 'third call result');
  eq(f.calls.length, 3, 'requests after the third call');
  await L.loadFo();
  eq(f.calls.length, 3, 'requests after the fourth call');
});

await check('loadFo (vm): load() resets it (the next call fetches again); an older request that fails later does not clear the newer one', async () => {
  const f = mkFetch(() => okResp(FO)), L = mkLoader(f);
  await L.loadFo();
  L.reset();
  await L.loadFo();
  eq(f.calls.length, 2, 'requests after reset');
  const d1 = deferred(), g = mkFetch(() => d1.promise, () => okResp(FO)), M = mkLoader(g);
  const first = M.loadFo();
  M.reset();
  await M.loadFo();
  eq(g.calls.length, 2, 'requests: the first still pending, the second done');
  d1.reject(new Error('late failure'));
  const e = await rejection(first, 'first request');
  eq(e.message, 'late failure', 'the older request still rejects its own callers');
  await tick();
  await M.loadFo();
  eq(g.calls.length, 2, 'requests after the older one failed: the newer promise is kept');
});

await check('ensureFo (vm): review phase: one request, "loading" at once, one re-render with the data, no second request', async () => {
  const f = mkFetch(() => okResp(FO)), H = mkHome('review', f);
  H.L.ensureFo();
  eq(H.st.foLoading, true, 'st.foLoading right after the first ensureFo()');
  H.L.ensureFo();
  eq(f.calls.length, 1, 'requests after two ensureFo() calls in a row');
  await tick();
  eq(f.calls.length, 1, 'requests after the data arrived and the re-render called ensureFo() again');
  eq(H.st.foLoading, false, 'st.foLoading after arrival');
  eq(H.st.foState, 'done', 'st.foState after arrival');
  eq(H.st.fo && H.st.fo.teams && H.st.fo.teams.dak.summary.scheduleLuckWins, 1.5, 'st.fo.teams.dak.summary.scheduleLuckWins');
  eq(H.renders.length, 1, 're-renders');
  same(H.renders[0], { fo: H.st.fo, loading: false, state: 'done' }, 'state at the re-render');
});

await check('ensureFo (vm): a failed or unusable file leaves st.fo null, ends "loading", re-renders once and does not retry on that re-render', async () => {
  for (const [label, step] of [['network failure', netFail], ['HTTP 500', () => httpResp(500)], ['no teams object', () => okResp('{"teams":null}')], ['array body', () => okResp('[]')], ['bad JSON', () => okResp('oops')]]) {
    const f = mkFetch(step), H = mkHome('draft', f);
    H.L.ensureFo();
    await tick();
    eq(H.st.fo, null, label + ': st.fo');
    eq(H.st.foLoading, false, label + ': st.foLoading');
    eq(H.st.foState, 'done', label + ': st.foState');
    eq(H.renders.length, 1, label + ': re-renders');
    eq(f.calls.length, 1, label + ': requests (no retry loop)');
  }
});

await check('ensureFo (vm): no request when st.fo or st.foState is already set; no re-render when the phase, loading flag or season changed meanwhile', async () => {
  const f = mkFetch(() => okResp(FO)), H = mkHome('review', f);
  H.st.fo = { teams: {} };
  H.L.ensureFo();
  H.st.fo = null; H.st.foState = 'done';
  H.L.ensureFo();
  eq(f.calls.length, 0, 'requests when st.fo or st.foState was set');
  for (const [label, change] of [['phase changed to season', H => { H.ui.phase = 'season'; }], ['ui.loading is true', H => { H.ui.loading = true; }], ['no season', H => { H.st.season = null; }]]) {
    const g = mkFetch(() => okResp(FO)), K = mkHome('draft', g);
    K.L.ensureFo();
    change(K);
    await tick();
    eq(K.renders.length, 0, label + ': re-renders');
    eq(K.st.foLoading, false, label + ': st.foLoading');
    eq(!!K.st.fo, true, label + ': st.fo still filled');
  }
});

await check('ensureFo (vm): a load() that starts after the request makes the old answer void; the new ensureFo() fetches again', async () => {
  const f = mkFetch(() => okResp(FO)), H = mkHome('review', f);
  H.L.ensureFo();
  H.L.reset(); H.st.fo = null; H.st.foLoading = false; H.st.foState = undefined;   // what load() does first
  await tick();
  eq(H.st.fo, null, 'st.fo after the void answer');
  eq(H.st.foState, undefined, 'st.foState after the void answer');
  eq(H.renders.length, 0, 're-renders after the void answer');
  H.L.ensureFo();
  await tick();
  eq(f.calls.length, 2, 'requests');
  eq(!!H.st.fo, true, 'st.fo after the second ensureFo()');
  eq(H.renders.length, 1, 're-renders');
});

// ================================================================ 4 hybrid-managers.js
const MGR_SRC = slice(mgr, 'function loadFrontOffice(input) {', 'function build(input) {');
const makeMgr = vm.runInContext(
  '(function (S, opts, fetch, validFrontOffice, updateCards) {\n' + MGR_SRC + '\nreturn loadFrontOffice;\n})',
  vm.createContext({}), { filename: 'hybrid-managers.js (loadFrontOffice slice)' });
const validStub = (p, d) => !!(p && p.teams && d);
function mkMgr(opts, f) {
  const S = { foToken: 0, fo: null, built: true }, updates = [];
  const load = makeMgr(S, opts, f, validStub, () => updates.push(S.fo && S.fo.state));
  return { S, updates, load };
}

await check('hybrid-managers.js: loadFrontOffice uses opts.loadFrontOffice when it is a function, else its own fetch with cache: \'no-cache\' (source)', () => {
  eq(MGR_SRC.includes("typeof opts.loadFrontOffice === 'function' ? opts.loadFrontOffice()"), true, 'the loader branch');
  eq(MGR_SRC.includes(": fetch('data/front-office.json', { cache: 'no-cache' })"), true, 'the fallback fetch');
  eq(count(mgr, "fetch('data/front-office.json'"), 1, "count of fetch('data/front-office.json' in hybrid-managers.js");
  eq(count(mgr, 'opts.loadFrontOffice'), 2, 'count of opts.loadFrontOffice');
});

await check('hybrid-managers.js (vm): with opts.loadFrontOffice no request is made; its answer is checked by validFrontOffice and shown once', async () => {
  const f = mkFetch(() => okResp(FO));
  let calls = 0;
  const M = mkMgr({ loadFrontOffice: () => { calls++; return Promise.resolve({ teams: { dak: {} }, tag: 'shared' }); } }, f);
  M.load({ data: { id: 'd' } });
  eq(M.S.fo.state, 'loading', 'S.fo.state before the answer');
  await tick();
  eq(calls, 1, 'calls of opts.loadFrontOffice');
  eq(f.calls.length, 0, 'own requests');
  eq(M.S.fo.state, 'ok', 'S.fo.state after the answer');
  eq(M.S.fo.p.tag, 'shared', 'the loader result is S.fo.p');
  same(M.updates, ['ok'], 'updateCards calls (state at the call)');
});

await check('hybrid-managers.js (vm): without the loader, one own request (data/front-office.json, no-cache) via json(); a bad file, an HTTP error, a rejection or a sync throw show "unavailable"', async () => {
  const f = mkFetch(() => okResp(FO)), M = mkMgr({}, f);
  M.load({ data: { id: 'd' } });
  await tick();
  eq(f.calls.length, 1, 'own requests');
  eq(f.calls[0].url, 'data/front-office.json', 'request URL');
  same(Object.keys(f.calls[0].o), ['cache'], 'request option names');
  eq(f.calls[0].o.cache, 'no-cache', 'request cache option');
  eq(M.S.fo.state, 'ok', 'S.fo.state');
  const cases = [
    ['own fetch, invalid file', {}, mkFetch(() => okResp('{"x":1}'))],
    ['own fetch, HTTP 404', {}, mkFetch(() => httpResp(404))],
    ['loader rejects', { loadFrontOffice: () => Promise.reject(new Error('no')) }, mkFetch(() => okResp(FO))],
    ['loader throws', { loadFrontOffice: () => { throw new Error('sync'); } }, mkFetch(() => okResp(FO))]
  ];
  for (const [label, opts, g] of cases) {
    const K = mkMgr(opts, g);
    K.load({ data: { id: 'd' } });
    await tick();
    eq(K.S.fo.state, 'unavailable', label + ': S.fo.state');
  }
});

await check('hybrid-managers.js (vm): an answer for an older input is ignored (token)', async () => {
  const d1 = deferred();
  let n = 0;
  const M = mkMgr({ loadFrontOffice: () => (++n === 1 ? d1.promise : Promise.resolve({ teams: {}, tag: 'second' })) }, mkFetch(() => okResp(FO)));
  M.load({ data: { id: 'a' } });
  M.load({ data: { id: 'b' } });
  await tick();
  eq(M.S.fo.p.tag, 'second', 'S.fo.p after the second load');
  d1.resolve({ teams: {}, tag: 'first' });
  await tick();
  eq(M.S.fo.p.tag, 'second', 'S.fo.p after the older answer arrived');
});

// ================================================================ 5 front-office.js
await check('front-office.js: open() and overviewGrades() use globalThis.FFFL_LOAD_FRONT_OFFICE when it is set, else their own no-cache fetch (source); the vm run without the global is test-ui-phase7c.mjs', () => {
  const open = "const foLoader=globalThis.FFFL_LOAD_FRONT_OFFICE;let foRaw;if(typeof foLoader==='function')foRaw=await foLoader();else{const resp=await fetch('data/front-office.json',{cache:'no-cache'});if(!resp.ok)throw Error('Not published');foRaw=await resp.json()}const p=validate(foRaw,d);";
  const over = "(typeof globalThis.FFFL_LOAD_FRONT_OFFICE==='function'?globalThis.FFFL_LOAD_FRONT_OFFICE():fetch('data/front-office.json',{cache:'no-cache'}).then(r=>{if(!r.ok)throw Error('Not available');return r.json()})).then(p=>validate(p,d))";
  eq(count(fo, open), 1, 'count of the open() site text');
  eq(count(fo, over), 1, 'count of the overviewGrades() site text');
  eq(count(fo, 'FFFL_LOAD_FRONT_OFFICE'), 3, 'count of FFFL_LOAD_FRONT_OFFICE in front-office.js (one read in open(), two in overviewGrades())');
  eq(count(fo, "fetch('data/front-office.json'"), 2, "count of fetch('data/front-office.json' in front-office.js");
  eq(count(fo, 'overviewCache.set(d,' + over), 1, 'the overviewGrades() promise is still cached per data object');
});

await check('front-office.js: nothing assigns the loader global except hybrid-preview.js (classic.html keeps its own fetch)', () => {
  for (const f of FILES) if (f !== 'hybrid-preview.js') eq(/FFFL_LOAD_FRONT_OFFICE\s*=[^=]/.test(SRC[f]), false, f + ' assigns FFFL_LOAD_FRONT_OFFICE');
  for (const f of ['app.js', 'engine.js']) if (fs.existsSync(path.join(app, f))) eq(read(f).includes('FFFL_LOAD_FRONT_OFFICE'), false, f + ' mentions FFFL_LOAD_FRONT_OFFICE');
});

// ================================================================ 6 the Home cards
await check('Home: luckCard() and rosterDepth() show "Loading Front Office data…" when st.foLoading === true, and keep their unavailable text otherwise', () => {
  const luck = slice(pre, 'function luckCard() {', 'function depthList() {');
  const depth = slice(pre, 'function rosterDepth() {', 'function buildPhase(ph) {');
  const LINE = 'Loading Front Office data…';
  eq(count(luck, LINE), 1, 'count of the loading line in luckCard');
  eq(count(depth, LINE), 1, 'count of the loading line in rosterDepth');
  eq(luck.includes('if (st.foLoading === true) {'), true, 'luckCard tests st.foLoading === true');
  eq(depth.includes("st.foLoading === true ? '" + LINE + "'"), true, 'rosterDepth tests st.foLoading === true');
  eq(luck.indexOf('st.foLoading === true') < luck.indexOf('Schedule luck unavailable: data/front-office.json could not be read for this team.'), true, 'luckCard: the loading branch comes before the unavailable callout');
  eq(luck.includes('Schedule luck unavailable: data/front-office.json could not be read for this team.'), true, 'luckCard unavailable text');
  eq(depth.includes('Roster depth unavailable: data/front-office.json could not be read for this team.'), true, 'rosterDepth unavailable text');
  eq(depth.includes('Weeks with no backup at each position, from the published Front Office report.'), true, 'rosterDepth data text');
  eq(count(pre, LINE), 2, 'count of the loading line in hybrid-preview.js');
});

console.log('\n' + passed + ' passed, ' + failed + ' failed');
if (failed) process.exit(1);
