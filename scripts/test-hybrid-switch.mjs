// FFFL-03e host test: snapshot switching in the hybrid preview (Refresh, the archive select, Preview weekly JSON).
// What it checks, without a DOM or a browser:
//   - Refresh builds the same input and label as app.js refresh() (line 15), run from app.js itself on the same files, for the overlay rule: overlay applied,
//     overlay file missing, overlay request failing, overlay that does not apply;
//   - the archive path builds what app.js:68 builds (a validated snapshot, the label "Historical published snapshot", no ESPN overlay), by source text and by value;
//   - Preview weekly JSON: mergePacket and the import decision of hybrid-data.js give the same result or the same error message as app.js:64 and :67 run in a vm,
//     on a valid packet, on crafted bad packets (every message) and on full snapshots (E.validate);
//   - a new input resets the league views and reuses the per-data baseline; the scenario module drops its built result on a different input;
//   - the What-If pick rule of start() (app.js:10): kept for the same snapshot and only for games still in the future, cleared otherwise;
//   - static checks: no storage in the changed modules, one fetch in hybrid-data.js, the header Refresh, the removed note, the counts in hybrid-preview.js.
// Run from app/:  node scripts/test-hybrid-switch.mjs
// Node built-ins only. One PASS line per check; exit code 1 on any failure. The preview's own script needs a browser: its switch path is covered by source checks here
// and by the Windows operator's HTTP run (FFFL-03e K3 to K5).
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { resolveTokens } from './css-tokens.mjs';

const app = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = f => fs.readFileSync(path.join(app, f), 'utf8');
const FIX = 'scripts/fixtures/week-13/';   // byte copies of the week-13 data/ files; the fetch-stub URLs below stay 'data/...'
const readJSON = f => JSON.parse(read(FIX + f));
const plain = x => JSON.parse(JSON.stringify(x));   // objects made inside a vm context have another prototype: compare as plain JSON
const code = src => src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '').replace(/\s\/\/ .*$/gm, '');   // source without comments

let failed = 0, passed = 0;
function check(name, fn) {
  try { fn(); passed++; console.log('PASS ' + name); }
  catch (e) { failed++; console.log('FAIL ' + name + ': ' + (e && e.message ? e.message.split('\n')[0] : e)); }
}
async function checkAsync(name, fn) {
  try { await fn(); passed++; console.log('PASS ' + name); }
  catch (e) { failed++; console.log('FAIL ' + name + ': ' + (e && e.message ? e.message.split('\n')[0] : e)); }
}

// ---------------------------------------------------------------- the modules, no DOM
const ctx = vm.createContext({});
for (const f of ['number-format.js', 'engine.js', 'espn-overlay.js', 'odds-history.js', 'hybrid-scenario.js', 'hybrid-data.js', 'hybrid-league.js']) vm.runInContext(read(f), ctx, { filename: f });
const S = ctx.FFFL_HYBRID_SCENARIO, D = ctx.FFFL_HYBRID_DATA, E = ctx.FFFL;
const appSrc = read('app.js'), appLines = appSrc.split('\n');
const lineOf = prefix => { const l = appLines.find(x => x.startsWith(prefix)); assert.ok(l, 'app.js line starting ' + prefix); return l; };

const seasonText = read(FIX + 'season-2026.json'), espnText = read(FIX + 'espn-current.json');
const week12Text = read(FIX + 'history/week-12.json');
const clone = x => JSON.parse(JSON.stringify(x));

// ---------------------------------------------------------------- Refresh: the same input and label as app.js refresh()
// The original's own refresh() (app.js:15) runs in a vm with its helper line (:2, :3), a start() that records its arguments and stubs for the cache and the archive list.
async function originalRefresh(fetchImpl) {
  const o = vm.createContext({ fetch: fetchImpl, localStorage: { setItem() {}, getItem() { return null; } } });
  for (const f of ['engine.js', 'espn-overlay.js']) vm.runInContext(read(f), o, { filename: f });
  const src = [lineOf('const E=globalThis.FFFL,O='), lineOf('let data,base,'), lineOf('async function refresh(){'),
    'let __s=null;function start(d,s,p){__s={d,s,p}}async function archiveList(){}', '(async()=>{await refresh();return __s})()'].join('\n');
  return vm.runInContext(src, o);
}
// What hybrid-preview.js espnResult() does with the overlay request (hybrid-preview.js; the same statements are checked in the static part below).
async function previewEspnResult(fetchImpl) {
  return fetchImpl('data/espn-current.json', { cache: 'no-cache' }).then(r => {
    if (!r.ok) return { missing: true };
    return r.json().then(j => ({ json: j }));
  }).catch(() => ({ failed: true }));
}
const respond = (ok, body) => Promise.resolve({ ok, status: ok ? 200 : 404, json: async () => body() });
const espnVariants = {
  'overlay loads and applies': () => respond(true, () => JSON.parse(espnText)),
  'overlay file missing (HTTP 404)': () => respond(false, () => null),
  'overlay request fails': () => Promise.reject(new Error('offline')),
  'overlay is not JSON': () => Promise.resolve({ ok: true, status: 200, json: () => Promise.reject(new SyntaxError('Unexpected token')) }),
  'overlay does not apply (empty object)': () => respond(true, () => ({}))
};
for (const [name, espnFetch] of Object.entries(espnVariants)) {
  await checkAsync('Refresh: ' + name + ': the input and label equal app.js refresh() on the same files', async () => {
    const fetchImpl = url => url.startsWith('data/season-2026.json') ? respond(true, () => JSON.parse(seasonText)) : espnFetch();
    const orig = await originalRefresh(fetchImpl);
    assert.ok(orig && orig.d, 'the original called start()');
    const mine = S.buildInput(JSON.parse(seasonText), await previewEspnResult(fetchImpl));
    assert.equal(mine.label, orig.s);
    assert.deepStrictEqual(plain(mine.data), plain(orig.d));
    assert.equal(orig.p, undefined, 'a refreshed snapshot is not a local preview');
    if (name.startsWith('overlay loads')) { assert.equal(mine.label, 'ESPN-integrated forecast'); assert.ok(mine.data.espnOverlay); }
    if (name.startsWith('overlay file missing')) assert.equal(mine.label, 'Published snapshot');
    if (name.startsWith('overlay request fails') || name.startsWith('overlay is not JSON')) assert.equal(mine.label, 'Published snapshot (ESPN overlay unavailable or invalid)');
  });
}
check('Refresh: the original writes the published cache and the preview never reads or writes it', () => {
  assert.ok(lineOf('async function refresh(){').includes("localStorage.setItem('fffl-published'"), 'the original writes it');
  assert.ok(!code(read('hybrid-preview.js')).includes('fffl-published'), 'hybrid-preview.js');
  for (const f of ['hybrid-data.js', 'hybrid-scenario.js', 'hybrid-league.js']) assert.ok(!code(read(f)).includes('fffl-published'), f);
});

// ---------------------------------------------------------------- archive: what app.js:68 builds
check('archive: app.js fetches data/history/<path> as it is, validates, labels it "Historical published snapshot" and applies no overlay; the preview does the same', () => {
  const handler = lineOf("document.addEventListener('change',async e=>");
  assert.ok(handler.includes("let r=await fetch('data/history/'+el.value);if(!r.ok)throw Error('Archive unavailable');"), 'original fetch and error');
  assert.ok(handler.includes("start(await r.json(),'Historical published snapshot')"), 'original start call');
  assert.ok(handler.includes("if(el.value==='latest')return refresh();"), 'latest is Refresh');
  assert.ok(handler.includes('catch(e){alert(e.message)}'), 'original error display');
  const js = read('hybrid-preview.js'), i = js.indexOf('function archiveSwitch('), body = js.slice(i, js.indexOf('// app.js:67 importData', i));
  assert.ok(i > 0 && body.length > 100, 'archiveSwitch found');
  const c = code(body);
  assert.ok(c.includes("if (value === 'latest') return refresh();"));
  assert.ok(c.includes("fetch('data/history/' + value)") && !c.includes('?t=') && !c.includes('cache:'), 'plain fetch of the archive path');
  assert.ok(c.includes("throw new Error('Archive unavailable')"));
  assert.ok(c.includes('E.validate(json)') && c.includes("label: 'Historical published snapshot'") && c.includes('archive: value'));
  assert.ok(!c.includes('FFFL_ESPN') && !c.includes('buildInput') && !c.includes('espn'), 'no ESPN overlay on an archive');
  assert.ok(!c.includes('localStorage'), 'nothing stored');
});
check('archive: the week-12 archive validates and its snapshot is the one start() would show (validate returns the object itself)', () => {
  const raw = JSON.parse(week12Text), v = E.validate(raw);
  assert.equal(v, raw);
  assert.equal(raw.completedWeek, 12);
  assert.equal(raw.espnOverlay, undefined, 'an archive carries no overlay');
  const bad = JSON.parse(week12Text); bad.teams.pop();
  assert.throws(() => E.validate(bad), /Expected twelve valid teams/);
});

// ---------------------------------------------------------------- Preview weekly JSON: mergePacket and the import decision against app.js:64 and :67
// `input` is the shared input after Refresh (overlay applied); `data` is the plain validated snapshot, the base for the packets: the original's mergePacket keeps a
// liveModel that the overlay may add (it deletes only espnOverlay and projectionWeeks), so a packet is merged here onto the snapshot without an overlay.
const input = S.buildInput(JSON.parse(seasonText), { json: JSON.parse(espnText) }), data = E.validate(JSON.parse(seasonText));
function originalImport(d, x) {
  const o = vm.createContext({});
  for (const f of ['engine.js']) vm.runInContext(read(f), o, { filename: f });
  const src = [lineOf('const E=globalThis.FFFL,O='), lineOf('let data,base,'), lineOf('function mergePacket('),
    'function __import(d,x){return x.baseCompletedWeek!=null?mergePacket(d,x):E.validate(x)}'].join('\n');
  vm.runInContext(src, o);
  o.__d = clone(d); o.__x = x;
  try { return { ok: true, value: plain(vm.runInContext('__import(__d,__x)', o)) }; }
  catch (e) { return { ok: false, message: e.message }; }
}
function mineImport(d, x) {
  try { return { ok: true, value: plain(D.importSnapshot(clone(d), x)) }; }
  catch (e) { return { ok: false, message: e.message }; }
}
check('import: app.js:67 decides on baseCompletedWeek and hands the result to start() as a local preview with the label "Imported snapshot (not published)"', () => {
  assert.ok(lineOf('document.addEventListener(\'click\'').includes("case 'importData':pick(x=>{start(x.baseCompletedWeek!=null?mergePacket(data,x):E.validate(x),'Imported snapshot (not published)',true);archiveList()});break;"));
  assert.ok(lineOf('function pick(cb){').includes("alert('Import rejected: '+e.message)"));
  assert.ok(lineOf('function pick(cb){').includes("i.accept='.json,application/json'"));
  const dsrc = read('hybrid-data.js');
  assert.ok(dsrc.includes("i.accept = '.json,application/json'") && code(dsrc).includes('TEXT.importRejected + err.message') && D.TEXT.importRejected === 'Import rejected: ');
  const js = code(read('hybrid-preview.js')), i = js.indexOf('function importSwitch(');
  const body = js.slice(i, js.indexOf('function refresh()', i));
  assert.ok(i > 0 && body.includes('D.importSnapshot(st.season, json)') && body.includes("label: 'Imported snapshot (not published)', preview: true"), 'importSwitch');
});
// A next-week packet for the pinned snapshot (week 13 of 14): scores for the week-14 games and the standings check computed from them.
function validPacket() {
  const w = data.completedWeek + 1, y = clone(data), games = y.weeks[w - 1].games.map((g, i) => ({ ...g, scoreA: 100 + i * 3.5, scoreB: 90 + i * 2.25 }));
  y.weeks[w - 1].games = games.map(g => ({ ...g })); y.completedWeek = w;
  const st = E.standings(y), standingsCheck = Object.fromEntries(st.map(t => [t.id, { wins: t.wins, losses: t.losses, ties: t.ties, pf: t.pf, pa: t.pa, espnPlayoffPct: null }]));
  return { schemaVersion: 1, season: data.season, baseCompletedWeek: data.completedWeek, completedWeek: w, asOf: '2026-12-15', games, standingsCheck, projections: null, sourceNotes: ['Packet note'] };
}
check('import: a valid next-week packet is accepted and equals app.js mergePacket (completed week +1, scores merged, overlay removed, notes appended)', () => {
  const x = validPacket(), want = originalImport(data, x), got = mineImport(data, x);
  assert.equal(want.ok, true, want.message);
  assert.deepStrictEqual(got, want);
  assert.equal(got.value.completedWeek, data.completedWeek + 1);
  assert.equal(got.value.espnOverlay, undefined);
  assert.equal(got.value.projectionWeeks, undefined);
  assert.equal(got.value.asOf, '2026-12-15');
  assert.deepStrictEqual(got.value.sourceNotes, [...data.sourceNotes, 'Packet note']);
  assert.equal(got.value.weeks[13].games[0].scoreA, 100);
});
const badPackets = {
  'another season': x => { x.season = x.season + 1; },
  'wrong base week': x => { x.baseCompletedWeek = 12; },
  'two weeks ahead': x => { x.completedWeek = x.completedWeek + 1; },
  'games is not an array': x => { x.games = 'no'; },
  'wrong game count': x => { x.games.pop(); },
  'schedule mismatch': x => { x.games[0] = { ...x.games[0], a: 'zzz' }; },
  'a missing score': x => { x.games[1].scoreA = null; },
  'standings check mismatch': x => { const id = Object.keys(x.standingsCheck)[0]; x.standingsCheck[id].wins += 1; },
  'no standings check': x => { delete x.standingsCheck; },
  'a null game (TypeError text)': x => { x.games[2] = null; },
  'a projections block of the wrong week': x => { x.projections = { week: 3, teams: {} }; }
};
for (const [name, mutate] of Object.entries(badPackets)) {
  check('import: bad packet (' + name + ') is rejected with the original message', () => {
    const x = validPacket(); mutate(x);
    const want = originalImport(data, x), got = mineImport(data, x);
    assert.equal(want.ok, false, 'the original rejects it: ' + JSON.stringify(want).slice(0, 80));
    assert.deepStrictEqual(got, want);
  });
}
check('import: a packet merged onto the overlay-applied snapshot (the input after Refresh) gives the original\'s result or the original\'s message', () => {
  const x = validPacket(), want = originalImport(input.data, x), got = mineImport(input.data, x);
  assert.deepStrictEqual(got, want);   // accepted or rejected, the two agree (the overlay's liveModel, when present, is kept by both)
});
check('import: the first rejections carry the original wording', () => {
  const m = x => mineImport(data, x).message;
  const x1 = validPacket(); x1.season += 1;
  assert.equal(m(x1), 'Packet does not advance the selected snapshot by exactly one week');
  const x2 = validPacket(); x2.games.pop();
  assert.equal(m(x2), 'Incorrect game count');
  const x3 = validPacket(); x3.games[0] = { ...x3.games[0], a: 'zzz' };
  assert.equal(m(x3), 'Schedule mismatch');
  const last = clone(data); last.completedWeek = last.regularSeasonWeeks;
  const x4 = validPacket(); x4.baseCompletedWeek = last.completedWeek; x4.completedWeek = last.completedWeek + 1;
  assert.deepStrictEqual(mineImport(last, x4), originalImport(last, x4));
  assert.equal(mineImport(last, x4).message, 'Incorrect game count', 'a packet past the last week has no games to merge');
});
check('import: a full snapshot goes through E.validate (the same snapshot or the same rejection as app.js)', () => {
  const full = JSON.parse(seasonText);
  const ok = mineImport(data, full);
  assert.equal(ok.ok, true);
  assert.deepStrictEqual(ok, originalImport(data, full));
  assert.deepStrictEqual(ok.value, plain(full), 'validate returns the snapshot unchanged');
  const wk = JSON.parse(week12Text);
  assert.deepStrictEqual(mineImport(data, wk), originalImport(data, wk));
  const cases = { 'schema version 2': x => { x.schemaVersion = 2; }, 'eleven teams': x => { x.teams.pop(); }, 'missing score': x => { x.weeks[0].games[0].scoreA = null; }, 'future score': x => { x.weeks[13].games[0].scoreA = 5; } };
  for (const [name, mutate] of Object.entries(cases)) {
    const x = JSON.parse(seasonText); mutate(x);
    const want = originalImport(data, x), got = mineImport(data, x);
    assert.equal(want.ok, false, name);
    assert.deepStrictEqual(got, want, name);
  }
  for (const x of [{}, [], 'text', 5, null]) assert.deepStrictEqual(mineImport(data, x), originalImport(data, x), 'odd JSON ' + JSON.stringify(x));
});

// ---------------------------------------------------------------- the pick rule of start() (app.js:10) and the per-data baseline
const week12Input = { data: E.validate(JSON.parse(week12Text)), label: 'Historical published snapshot', archive: 'week-12.json' };
check('pick rule: app.js start() keeps picks only for the same snapshot (same season, week, label, not a preview) and only for games still in the future', () => {
  const l10 = lineOf('function start(d,s,isPreview=false)');
  assert.ok(l10.includes('sameSnapshot=data&&data.season===d.season&&data.completedWeek===d.completedWeek&&source===s&&preview===isPreview&&!isPreview'));
  assert.ok(l10.includes('if(!sameSnapshot){overrides={};simWeek=d.completedWeek+1;mobileStandings=false;}else{const keys=new Set(E.future(d).map(g=>g.key));overrides=Object.fromEntries(Object.entries(overrides).filter(([k])=>keys.has(k)))}') ||
    l10.includes('if(!sameSnapshot){overrides={};simWeek=d.completedWeek+1;mobileStandings=false;}else{const keys=new Set(E.future(d).map(g=>g.key));overrides=Object.fromEntries(Object.entries(overrides).filter(([k])=>keys.has(k)));}'));
  const fut = E.future(data), a = fut[0], b = fut[fut.length - 1];
  const picks = { [a.key]: { winner: a.a }, [b.key]: { a: 101, b: 99 }, '1:aaa:bbb': { winner: 'aaa' } };
  const again = { data: clone(data), label: input.label };   // the same snapshot loaded again (a new object)
  assert.equal(S.sameSnapshot(input, again), true);
  assert.deepStrictEqual(plain(S.carryOverrides(input, again, picks)), { [a.key]: { winner: a.a }, [b.key]: { a: 101, b: 99 } }, 'a key that is no longer a future game is dropped');
  // the picks of a game that was played in the new snapshot are dropped, the others stay
  const later = clone(data); const played = later.weeks[later.completedWeek].games[0];
  played.scoreA = 100; played.scoreB = 90; later.completedWeek += 1;
  const lateInput = { data: later, label: input.label };
  assert.equal(S.sameSnapshot(input, lateInput), false, 'another completed week is another snapshot');
  assert.deepStrictEqual(plain(S.carryOverrides(input, lateInput, picks)), {});
  assert.deepStrictEqual(plain(S.carryOverrides(input, { data, label: 'Published snapshot' }, picks)), {}, 'another label');
  assert.deepStrictEqual(plain(S.carryOverrides(input, week12Input, picks)), {}, 'an archive');
  assert.deepStrictEqual(plain(S.carryOverrides(week12Input, input, picks)), {}, 'back to the published snapshot');
  assert.deepStrictEqual(plain(S.carryOverrides(null, input, picks)), {}, 'first load');
  const imp = { data, label: 'Imported snapshot (not published)', preview: true };
  assert.equal(S.sameSnapshot(imp, { ...imp }), false, 'a local preview never counts as the same snapshot');
  assert.deepStrictEqual(plain(S.carryOverrides(imp, { ...imp }, picks)), {});
  assert.deepStrictEqual(plain(S.carryOverrides(input, imp, picks)), {});
  assert.deepStrictEqual(plain(S.carryOverrides(imp, input, picks)), {});
  assert.deepStrictEqual(plain(S.carryOverrides(input, again, {})), {});
});
check('baseline: it is cached per data object, so a switch to a new snapshot gets its own and the same data keeps its one', () => {
  assert.equal(S.hasBaseline(input), false, 'nothing computed yet');
  const m = S.sharedBaseline(input);
  assert.equal(S.hasBaseline(input), true);
  assert.equal(S.sharedBaseline(input), m, 'reused');
  assert.equal(S.hasBaseline({ data: input.data, label: 'another label' }), true, 'keyed by the data object');
  assert.equal(S.sharedBaseline({ data: input.data, label: 'x', preview: true }), m);
  assert.equal(S.hasBaseline(week12Input), false, 'an archive has no baseline until a view needs it');
  assert.equal(S.hasBaseline({ data: clone(input.data), label: input.label }), false, 'a new data object is a new snapshot');
  assert.equal(S.hasBaseline(null), false);
});

// ---------------------------------------------------------------- a new input resets the league views and the scenario module
function leagueRig() {
  const c = vm.createContext({ document: { createElement: () => ({ children: [], className: '', textContent: '', appendChild(x) { this.children.push(x); } }), getElementById: () => null }, fetch: () => Promise.reject(new Error('no network')) });
  for (const f of ['number-format.js', 'engine.js', 'espn-overlay.js', 'odds-history.js', 'hybrid-scenario.js', 'hybrid-league.js']) vm.runInContext(read(f), c, { filename: f });
  const el = () => ({ innerHTML: '', addEventListener() {}, replaceChildren(n) { this.shown = n; } });
  return { c, C: { overview: el(), standings: el(), rankings: el(), results: el() } };
}
check('league views: a different input object rebuilds the view on the new snapshot; the same object keeps what was built', () => {
  const r = leagueRig();
  let cur = input;
  const view = r.c.FFFL_HYBRID_LEAGUE.mount({ containers: r.C, getInput: () => cur, getFocus: () => 'dak', setFocus() {}, navigate() {} });
  view.open('standings');
  const htmlA = r.C.standings.innerHTML;
  assert.ok(htmlA.includes('Current standings'), 'built on the published snapshot');
  r.C.standings.innerHTML = 'MARK';
  view.open('standings');
  assert.equal(r.C.standings.innerHTML, 'MARK', 'the same input object is not rebuilt');
  cur = week12Input;
  view.open('standings');
  const htmlB = r.C.standings.innerHTML;
  assert.notEqual(htmlB, 'MARK');
  assert.notEqual(htmlB, htmlA, 'week 12 records differ from week 13');
  const fresh = leagueRig(), freshView = fresh.c.FFFL_HYBRID_LEAGUE.mount({ containers: fresh.C, getInput: () => week12Input, getFocus: () => 'dak', setFocus() {}, navigate() {} });
  freshView.open('standings');
  assert.equal(htmlB, fresh.C.standings.innerHTML, 'the same output as a view that only ever saw the new snapshot');
  assert.equal(view.isReady('standings'), true);
  cur = input;
  view.open('standings');
  assert.equal(r.C.standings.innerHTML, htmlA, 'back on the published snapshot');
  assert.equal(view.isReady('rankings'), false, 'a view that was never opened is still unbuilt');
});
check('scenario module: a different input object drops the built result, the pick rule is applied through inputChanged, a switch never touches storage', () => {
  const src = read('hybrid-scenario.js'), c = code(src);
  assert.ok(c.includes('function dropBuilt()') && c.includes('function inputChanged(prev, next)'));
  assert.ok(c.includes('if (S.m && S.src && S.src !== opts.getInput()) dropBuilt();'), 'open() drops a result built from another input object');
  assert.ok(c.includes('S.overrides = carryOverrides(prev, next, S.overrides);') && c.includes('S.keepWeek = sameSnapshot(prev, next) && (built || S.keepWeek);'));
  assert.ok(c.includes('return { open, focusChanged, inputChanged, isReady'));
  assert.ok(c.includes('S.src = input;') && c.includes('compute(opts.getInput() || input)'));
  assert.ok(c.includes('clearTimeout(S.timer); S.version++; terminateWorker();'), 'a running estimate is cancelled');
  for (const w of ['localStorage', 'sessionStorage', 'indexedDB', 'document.cookie', 'fffl-published']) assert.ok(!c.includes(w), w);
  assert.ok(typeof S.sameSnapshot === 'function' && typeof S.carryOverrides === 'function');
  const lc = code(read('hybrid-league.js'));
  assert.ok(lc.includes('if (now && S.src && S.src !== now) { S.done = {}; S.failed = false; S.noInput = false; S.src = null; }'));
  for (const w of ['localStorage', 'sessionStorage', 'indexedDB', 'document.cookie', 'fffl-published']) assert.ok(!lc.includes(w), w);
  assert.ok(!/ESPN_TRACKER|FFFL_FRONT_OFFICE/.test(lc));
});
// The scenario module's own mount, run on a minimal fake DOM: build once, lock a pick, move to the "All weeks" tab, then switch the input.
function scenarioRig() {
  const els = {}, timers = [];
  const fakeEl = () => {
    const classes = new Set();
    return {
      innerHTML: '', textContent: '', className: '', children: [], dataset: {}, style: {}, classes, handlers: {},
      classList: { toggle(c, on) { if (on === undefined ? !classes.has(c) : on) classes.add(c); else classes.delete(c); return classes.has(c); }, add(c) { classes.add(c); }, remove(c) { classes.delete(c); }, contains: c => classes.has(c) },
      addEventListener(t, fn) { (this.handlers[t] = this.handlers[t] || []).push(fn); },
      appendChild(c) { this.children.push(c); }, replaceChildren(c) { this.shown = c; },
      querySelector() { return null; }, querySelectorAll() { return []; }, setAttribute() {}, contains() { return false; }, focus() {}
    };
  };
  const c = vm.createContext({
    document: { createElement: () => fakeEl(), getElementById: id => (els[id] = els[id] || fakeEl()), activeElement: null },
    setTimeout: fn => { timers.push(fn); return timers.length; }, clearTimeout() {}, location: { protocol: 'http:' }
  });
  for (const f of ['number-format.js', 'engine.js', 'espn-overlay.js', 'odds-history.js', 'hybrid-scenario.js']) vm.runInContext(read(f), c, { filename: f });
  const C = { scenario: fakeEl(), team: fakeEl(), schedule: fakeEl(), rooting: fakeEl() };
  // Runs the pending timers: the 30 ms build timer. The 140 ms estimate timer that a pick starts is dropped by inputChanged (its version no longer matches), so it does nothing here.
  const run = () => { while (timers.length) timers.splice(0).forEach(fn => fn()); };
  // One batch only: the build timer, but not the estimate timer that the build itself queues (so the pending state can be looked at).
  const runOnce = () => { timers.splice(0).forEach(fn => fn()); };
  const click = btn => C.scenario.handlers.click[0]({ target: { closest: () => btn } });
  return { c, C, els, run, runOnce, click, mount: opts => c.FFFL_HYBRID_SCENARIO.mount({ containers: C, getFocus: () => 'dak', setFocus() {}, navigate() {}, ...opts }) };
}
check('scenario module (vm, fake DOM): a same-snapshot switch keeps the picks and the week tab, also on a second consecutive switch; another snapshot resets both', () => {
  const r = scenarioRig();
  let cur = input;
  const view = r.mount({ getInput: () => cur });
  view.open('scenario'); r.run();
  assert.equal(view.isReady(), true, 'built once');
  const g = E.future(input.data)[0];
  r.click({ dataset: { pick: g.a, key: g.key } });
  r.click({ dataset: { simweek: 'all' } });
  assert.ok(r.els.pickCount.textContent.startsWith('1 of '), r.els.pickCount.textContent);
  assert.equal(r.els.machineGames.classes.has('all-weeks'), true, 'the All weeks tab is on');
  // the same snapshot twice in a row (new input objects, same season, week and label), without a rebuild in between
  const a2 = { data: input.data, label: input.label }, a3 = { data: input.data, label: input.label };
  cur = a2; view.inputChanged(input, a2);
  assert.equal(view.isReady(), false, 'the built result is dropped');
  cur = a3; view.inputChanged(a2, a3);
  view.open('scenario'); r.runOnce();
  assert.equal(view.isReady(), true, 'rebuilt on the new input');
  assert.ok(r.els.pickCount.textContent.startsWith('1 of '), 'the pick is kept: ' + r.els.pickCount.textContent);
  assert.equal(r.els.machineGames.classes.has('all-weeks'), true, 'the week tab is kept after the second same-snapshot switch');
  // another snapshot (week 12 archive): picks cleared, the tab starts at the next week again
  cur = week12Input; view.inputChanged(a3, week12Input);
  view.open('scenario'); r.runOnce();
  assert.ok(r.els.pickCount.textContent.startsWith('0 of '), 'picks cleared: ' + r.els.pickCount.textContent);
  assert.equal(r.els.machineGames.classes.has('all-weeks'), false, 'the tab is reset');
  assert.ok(/data-simweek="13"[^>]*aria-pressed="true"/.test(r.C.scenario.innerHTML), 'week 13 is the next week of the week-12 snapshot');
  assert.ok(r.C.scenario.innerHTML.includes('Historical published snapshot'), 'the forecast note names the new snapshot');
});
check('scenario module (vm, fake DOM): picks carried over a same-snapshot switch show the conditional estimate pending (app.js:65 onRender), not the baseline odds; no picks show the baseline', () => {
  const r = scenarioRig(), PENDING = 'Updating conditional playoff odds…';
  let cur = input;
  const view = r.mount({ getInput: () => cur });
  view.open('scenario'); r.runOnce();
  assert.ok(r.els.wiStatus.textContent.startsWith('Baseline model · '), 'no picks: the baseline status: ' + r.els.wiStatus.textContent);
  assert.ok(!r.els.scenarioResult.innerHTML.includes('<td>…</td>'), 'no picks: odds are shown');
  const g = E.future(input.data)[0];
  r.click({ dataset: { pick: g.a, key: g.key } });
  assert.equal(r.els.wiStatus.textContent, PENDING, 'a pick starts the estimate');
  const again = { data: input.data, label: input.label };
  cur = again; view.inputChanged(input, again);
  view.open('scenario'); r.runOnce();   // the build timer only: the estimate timer it queues has not run
  assert.ok(r.els.pickCount.textContent.startsWith('1 of '), 'the pick is kept');
  assert.equal(r.els.wiStatus.textContent, PENDING, 'carried picks: the estimate is pending, not the baseline status');
  assert.ok(r.els.scenarioResult.innerHTML.includes('<td>…</td>'), 'carried picks: no baseline odds beside the locked pick');
  // another snapshot clears the picks: the baseline shows again
  const wk = { data: week12Input.data, label: week12Input.label, archive: 'week-12.json' };
  cur = wk; view.inputChanged(again, wk);
  view.open('scenario'); r.runOnce();
  assert.ok(r.els.pickCount.textContent.startsWith('0 of '));
  assert.ok(r.els.wiStatus.textContent.startsWith('Baseline model · '), 'cleared picks: ' + r.els.wiStatus.textContent);
  assert.ok(!r.els.scenarioResult.innerHTML.includes('<td>…</td>'));
});

// ---------------------------------------------------------------- static checks of the preview files
const html = read('index.html'), js = read('hybrid-preview.js'), css = resolveTokens(read('hybrid-preview.css')), jsCode = code(js), dataCode = code(read('hybrid-data.js'));
// Front Office on an imported snapshot (app.js:32, :34 pass the preview flag; hybrid-frontoffice.js is frozen and always passes false): the helpers of hybrid-preview.js run in a vm.
check('Front Office after an import: the module is opened with the preview flag and no grade card is added; a published or archived input uses the normal path', () => {
  const i = js.indexOf('function previewInput()'), j = js.indexOf('function wireRefresh()');
  assert.ok(i > 0 && j > i, 'helpers found');
  const calls = [];
  const rig = input => {
    calls.length = 0;
    const c = vm.createContext({
      st: { input, season: input.data }, ui: { team: 'dak', view: 'foleague' }, FRONT: ['frontoffice', 'foleague'],
      $: () => ({ classList: { contains: () => false } }),
      front: { open: v => calls.push(['mount.open', v]), focusChanged: id => calls.push(['mount.focusChanged', id]) },
      FFFL_FRONT_OFFICE: { open: (...a) => calls.push(['module.open', ...a.map((x, k) => k === 1 ? 'data' : x)]) }
    });
    vm.runInContext(js.slice(i, j), c);
    return c;
  };
  let c = rig({ data: input.data, label: 'ESPN-integrated forecast' });
  c.openFront('foleague'); c.frontFocusChanged('got');
  assert.deepStrictEqual(calls, [['mount.open', 'foleague'], ['mount.focusChanged', 'got']], 'published: the mount');
  c = rig({ data: week12Input.data, label: 'Historical published snapshot', archive: 'week-12.json' });
  c.openFront('foleague');
  assert.deepStrictEqual(calls, [['mount.open', 'foleague']], 'archive: the mount');
  c = rig({ data: input.data, label: 'Imported snapshot (not published)', preview: true });
  c.openFront('foleague');
  assert.deepStrictEqual(calls, [['module.open', 'foleague', 'data', 'dak', true]], 'import: the module with the preview flag, the shown data and the focus team');
  calls.length = 0; c.frontFocusChanged('got');
  assert.deepStrictEqual(calls, [['module.open', 'foleague', 'data', 'dak', true]], 'import: a focus change redraws with the flag, not through the mount');
  calls.length = 0; c.ui.view = 'home'; c.frontFocusChanged('got');
  assert.deepStrictEqual(calls, [], 'import: nothing is redrawn while another view shows');
  // the callers use the helpers, the grade-card hook is skipped for a preview, and nothing else reaches the mount directly
  assert.equal((jsCode.match(/\bfront\.open\(/g) || []).length, 1, 'front.open( only inside openFront');
  assert.equal((jsCode.match(/\bfront\.focusChanged\(/g) || []).length, 1, 'front.focusChanged( only inside frontFocusChanged');
  assert.ok(jsCode.includes('if (onFront && front) openFront(v);') && jsCode.includes('if (FRONT.indexOf(ui.view) >= 0) openFront(ui.view);') && jsCode.includes('if (front) frontFocusChanged(id);'));
  assert.ok(jsCode.includes('afterTeamRender: function () { if (front && !previewInput()) front.teamRendered(); }'));
});
check('header: one Refresh button with the original title sits in the header tools after the Display popover (Standard and Wide); the wrapper and the page have no second Refresh or note', () => {
  const header = html.slice(html.indexOf('<header'), html.indexOf('</header>'));
  assert.ok(header.includes('<button type="button" id="refresh" title="Refresh published data">Refresh</button>'));
  assert.ok(header.includes('<div class="header-tools">') && header.indexOf('data-width="wide"') < header.indexOf('id="refresh"'));
  assert.equal((html.match(/id="refresh"/g) || []).length, 1);
  assert.ok(!html.includes('updates-refresh') && !html.includes('updates-note') && !html.includes('Switching snapshots'), 'wrapper Refresh and note removed');
  assert.ok(!dataCode.includes('Switching snapshots') && !dataCode.includes('updates-note') && !dataCode.includes('NOTE_ID') && !dataCode.includes('switchNote'));
  assert.ok(read('scripts/fixtures/classic-original.html').includes('<button id="refresh" title="Refresh published data">Refresh</button>'), 'the original button this one follows');
});
check('hybrid-preview.js: Refresh re-runs the load path and a switch re-opens views (no new mount, no storage write, no new key)', () => {
  assert.ok(jsCode.includes("var b = $('refresh');") && jsCode.includes('wireRefresh();'));
  assert.ok(/function refresh\(\) \{\s*var prev = st\.input;\s*return load\(\)\.then\(function \(\) \{ if \(st\.input !== prev\) afterSwitch\(prev\); \}\);\s*\}/.test(jsCode), 'refresh uses load()');
  assert.ok(jsCode.includes("if (!r.ok) return { missing: true };") && jsCode.includes('.catch(function () { return { failed: true }; })'), 'the overlay request as previewEspnResult above');
  const i = jsCode.indexOf('function afterSwitch('), body = jsCode.slice(i, jsCode.indexOf('function wireRefresh()', i));
  assert.ok(body.includes('ported.inputChanged(prev, st.input)'), 'the pick rule reaches the scenario module');
  assert.ok(body.includes("T.init($('trends-view'), st.season, { expand: 'dialog' })") && body.includes('closeTrendsDialog()'), 'the tracker is initialised again with the shown snapshot, as app.js:31 does on every render');
  assert.ok(body.includes('showView(ui.view);') && body.includes('renderFreshness();') && body.includes('renderPhase();'));
  assert.ok(body.includes('[mountTrends, mountFront, mountPorted, mountLeague, mountManagers, mountImpact, mountData].forEach'), 'idempotent mounters, listed by name');
  assert.ok(!body.includes('.setMode('), 'no new setMode call');
  assert.ok(jsCode.includes('onArchive: archiveSwitch') && jsCode.includes('onImport: importSwitch'));
  assert.equal((jsCode.match(/\.setMode\(/g) || []).length, 2, 'setMode');
  assert.equal((jsCode.match(/mountImpact\(\)/g) || []).length, 3, 'mountImpact()');
  assert.equal((jsCode.match(/mountManagers\(\)/g) || []).length, 3, 'mountManagers()');
  assert.equal((jsCode.match(/mountData\(\)/g) || []).length, 3, 'mountData()');
  assert.equal((js.match(/mountData\(\)/g) || []).length, 3, 'mountData() with comments');
  assert.equal((js.match(/localStorage\.setItem/g) || []).length, 3, 'two writes plus the UI4a table write (tableSave)');
  assert.equal((js.match(/'fffl-/g) || []).length, 3, 'two keys plus the UI4a fffl-table-v1: prefix');
  assert.deepStrictEqual([...new Set([...js.matchAll(/'(fffl-[a-z0-9-]+)'/g)].map(x => x[1]))].sort(), ['fffl-hybrid-preview-v1', 'fffl-portal-v1']);
});
check('hybrid-preview.js: the status label of the original (with LOCAL PREVIEW for imports) shows in the freshness area; import and archive replace the shared input without the ESPN poll file', () => {
  const i = jsCode.indexOf('function renderFreshness()'), body = jsCode.slice(i, jsCode.indexOf('// ---- phase', i));
  assert.ok(body.includes("(st.input.preview ? 'LOCAL PREVIEW · ' : '') + st.input.label"));
  assert.ok(body.includes("st.source === 'archive' || st.source === 'imported'"));
  assert.ok(body.includes("'Live published data'") && body.includes('Bundled offline copy'), 'the existing badges stay');
  assert.ok(jsCode.includes("'imported'") && jsCode.includes("'archive'") && jsCode.includes('st.espn = null;'));
  assert.ok((read('hybrid-scenario.js').match(/\(input\.preview \? 'LOCAL PREVIEW · ' : ''\)/g) || []).length === 1, 'the What-If forecast note follows app.js:14');
});
check('hybrid-data.js: one fetch (the archive list), no storage, callbacks for the archive choice and the import, the controls are enabled', () => {
  assert.equal((dataCode.match(/fetch\(/g) || []).length, 1, 'one fetch');
  assert.ok(dataCode.includes("fetch('data/history/index.json', { cache: 'no-cache' })") && !dataCode.includes('?t=') && !dataCode.includes('no-store'), 'archive list: no ?t= query, no-cache');
  for (const w of ['localStorage', 'sessionStorage', 'indexedDB', 'document.cookie', 'fffl-published']) assert.ok(!dataCode.includes(w), w);
  assert.ok(dataCode.includes('opts.onArchive(value)') && dataCode.includes('opts.onImport(JSON.parse(text))'));
  assert.ok(!/\bdisabled\b/.test(dataCode.replace(/b\.disabled|el\.disabled/g, '')), 'no disabled control in the markup');
  assert.ok(!/method\s*:/.test(dataCode));
});
check('CSS: the header-tools rule sits in the top section, before the three later blocks, and its comment has no marker text and no braces', () => {
  const at = css.indexOf('.header-tools{'), i = css.indexOf('/* Header tools');
  assert.ok(at > 0 && i > 0 && i < at);
  for (const m of ['FFFL-04b', 'FFFL-03d', 'FFFL-03c']) assert.ok(at < css.indexOf(m), m);
  const comment = css.slice(i, css.indexOf('*/', i) + 2);
  assert.equal(/[{}]/.test(comment) || /FFFL/.test(comment), false, comment);
  for (const m of ['FFFL-04b', 'FFFL-03d', 'FFFL-03c']) assert.equal(css.split(m).length - 1, 1, 'one ' + m);
});

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) { console.log('FAILED'); process.exitCode = 1; } else console.log('ALL PASS');
