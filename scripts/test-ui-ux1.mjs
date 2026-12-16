// FFFL-UX1 host test: the user's four follow-up fixes. This file grows step by step; so far (plan steps 2a and 2b):
//   (c) Trends keeps the page scroll and the Expand dialog's own scroll across a re-render (keepPlace, run on fake window and dialog objects; render's call order);
//   (d) the Trends line runs to the window edges at the interpolated value when a comparable poll lies outside, under a plot-rectangle clipPath, with no marker or step for it (the real odds-tracker.js in a vm);
// and, from step 2a:
//   (a) the pinned Team offset is exact (rank header rect width / its currentCSSZoom, rounded to 0.01 px, never up), in the inline left and --tx-off;
//   (b) nothing is built or styled above a table for an auto-hidden column (no notes line, no Show button); the hint is a muted note in its Columns menu row, tied to the checkbox by aria-describedby.
// The real source of hybrid-preview.js (the table helper slice, same slice as test-ui-phase6.mjs) runs in a vm on a small fake DOM; hybrid-preview.css is checked as text.
// Run from app/:  node scripts/test-ui-ux1.mjs
// Node built-ins only. One PASS line per check; exit code 1 on any failure. What needs a browser (layout, 0.5 px alignment at the real zoom sizes) is left to the operator (X5-X6).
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
const TX = between('  var TX_REGIONS', '  function txSchedule()');   // txPin, txColumns, txMenuSig/Fill, txBar ... : declarations and var statements only

// ---------------------------------------------------------------- a small fake DOM for el() / add() (the two helpers hybrid-preview.js defines outside the table helper)
class N {
  constructor(tag) { this.tag = tag; this.className = ''; this.kids = []; this.parent = null; this.attrs = {}; this.hidden = false; this.id = ''; this._t = ''; this.checked = false; this.disabled = false; this.type = ''; }
  get textContent() { return this.kids.length ? this.kids.map(k => k.textContent).join('') : this._t; }
  set textContent(v) { this._t = String(v); this.kids = []; }
  get children() { return this.kids; }
  get parentNode() { return this.parent; }
  get classList() { const n = this; return { contains: c => n.className.split(' ').includes(c) }; }
  get previousElementSibling() { if (!this.parent) return null; const i = this.parent.kids.indexOf(this); return i > 0 ? this.parent.kids[i - 1] : null; }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  getAttribute(k) { return Object.prototype.hasOwnProperty.call(this.attrs, k) ? this.attrs[k] : null; }
  insertBefore(n, ref) { n.parent = this; this.kids.splice(this.kids.indexOf(ref), 0, n); return n; }
  descendants() { return this.kids.flatMap(k => [k, ...k.descendants()]); }
  querySelectorAll(sel) { assert.ok(/^\.[\w-]+$/.test(sel), 'the fake supports one class selector: ' + sel); return this.descendants().filter(n => n.className.split(' ').includes(sel.slice(1))); }
  querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
}
const el = (tag, cls, text) => { const n = new N(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
const add = (parent, ...cs) => { for (const c of cs) { if (c == null || c === false) continue; c.parent = parent; parent.kids.push(c); } return parent; };
function mkCtx() {
  const ctx = vm.createContext({ document: {}, el, add });
  vm.runInContext(TX, ctx, { filename: 'hybrid-preview.js (table helper)' });
  return ctx;
}

// ---------------------------------------------------------------- (a) the exact Team offset
// txPin on a small fake table: header Seed, Team, Record; two body rows. The rank header's rect width is the on-screen width; zoom is its currentCSSZoom (absent when not given).
function pinRun(txPin, { rankWidth, offsetWidth = 600, ...z }) {
  const cell = (text, tag, width) => { const cls = new Set(); return { tagName: tag, textContent: text, style: {}, parentNode: null, getAttribute: () => null, getBoundingClientRect: () => ({ width }),
    classList: { add: (...c) => c.forEach(x => cls.add(x)), remove: (...c) => c.forEach(x => cls.delete(x)), contains: c => cls.has(c) } }; };
  const heads = [cell('Seed', 'TH', rankWidth), cell('Team', 'TH', 200), cell('Record', 'TH', 90)];
  if ('zoom' in z) heads[0].currentCSSZoom = z.zoom;
  const hr = { cells: heads }, brs = [['1', 'Alpha', '5-1'], ['2', 'Beta', '4-2']].map(r => ({ cells: r.map(t => cell(t, 'TD', 50)) })), props = {};
  const table = { tHead: { rows: [hr] }, tBodies: [{ rows: brs }], rows: [hr, ...brs], offsetWidth, querySelectorAll: () => [], style: { setProperty: (k, v) => { props[k] = v; }, removeProperty: k => { delete props[k]; } } };
  hr.parentNode = table.tHead; brs.forEach(r => { r.parentNode = table.tBodies[0]; });
  txPin(table, {});
  return { lefts: [hr, ...brs].map(r => r.cells[1].style.left), off: props['--tx-off'], has: '--tx-off' in props };
}
check('a: the Team offset is the rank rect width / currentCSSZoom rounded to 0.01 px, not up: the same string in the head cell, both body cells and --tx-off', () => {
  const ctx = mkCtx();
  const px = (o, want, why) => { const r = pinRun(ctx.txPin, o); assert.deepEqual(r.lefts, [want, want, want], why + ': left of the head and both body Team cells'); assert.equal(r.off, want, why + ': --tx-off'); };
  px({ rankWidth: 88.4, zoom: 2 }, '44.2px', '88.4 / 2 = 44.2 (the old code gave 45px)');
  px({ rankWidth: 87.2, zoom: 2 }, '43.6px', '87.2 / 2 = 43.6 (the old code gave 44px)');
  px({ rankWidth: 44.2 }, '44.2px', 'no zoom property: 44.2, not 45');
  px({ rankWidth: 44.2, zoom: 1 }, '44.2px', 'zoom 1');
  px({ rankWidth: 100, zoom: 1.5 }, '66.67px', '100 / 1.5 = 66.666...: to 0.01');
  px({ rankWidth: 55.1, zoom: 1.25 }, '44.08px', '55.1 / 1.25 = 44.08');
  px({ rankWidth: 12.344 }, '12.34px', 'rounds down below the half step');
  px({ rankWidth: 12.346 }, '12.35px', 'rounds up above the half step');
  px({ rankWidth: 100.004 }, '100px', 'a whole number carries no decimals');
  px({ rankWidth: 88, zoom: 2 }, '44px', 'integer widths keep their value (the fakes of the older tests)'); px({ rankWidth: 44 }, '44px', 'integer, no zoom');
});
check('a: the offset equals the rank width in CSS px to within 0.005 px for zoomed widths (never up to a whole pixel): Team starts where the rank column ends', () => {
  const ctx = mkCtx();
  for (const z of [1, 1.1, 1.25, 1.5, 1.75, 2, 3]) for (const w of [44, 44.2, 57.37, 61.9, 88.9, 133.333, 200.01]) {
    const r = pinRun(ctx.txPin, { rankWidth: w, zoom: z }), v = parseFloat(r.off), exact = w / z;
    assert.ok(Math.abs(v - exact) <= 0.005 + 1e-9, 'w ' + w + ' zoom ' + z + ': ' + r.off + ' vs ' + exact);
    assert.deepEqual(r.lefts, [r.off, r.off, r.off]);
  }
});
check('a: an absent, zero, NaN, negative, infinite or non-number currentCSSZoom is 1; a table with no width gets no offset', () => {
  const ctx = mkCtx();
  for (const bad of [0, NaN, -1, -2, Infinity, -Infinity, '2', null, undefined, true, {}]) { const r = pinRun(ctx.txPin, { rankWidth: 88.4, zoom: bad }); assert.deepEqual(r.lefts, ['88.4px', '88.4px', '88.4px'], 'zoom ' + String(bad)); assert.equal(r.off, '88.4px'); }
  const none = pinRun(ctx.txPin, { rankWidth: 88.4, zoom: 2, offsetWidth: 0 });
  assert.deepEqual([none.has, none.lefts.every(v => v === undefined)], [false, true]);
});
check('a: txPin does not round up and the one value feeds both the inline left and --tx-off', () => {
  const pin = between('  function txPin(table, region)', '  // ---- UI4a: sorting');
  assert.ok(!/Math\.ceil/.test(pin), 'no Math.ceil in txPin');
  assert.ok(pin.includes('w = Math.round(heads[rank].getBoundingClientRect().width / z * 100) / 100;'));
  assert.ok(pin.includes("r.cells[team].style.left = w + 'px'") && pin.includes("table.style.setProperty('--tx-off', w + 'px')"));
});

// ---------------------------------------------------------------- (b) no notes above a table: the hint lives in the Columns menu row
const col = (h, o = {}) => ({ h, locked: false, anchor: false, hidden: false, auto: false, up: true, down: true, note: '', ...o });
const MODEL = () => ({ def: [], cols: [col('Team', { locked: true, anchor: true, up: false, down: false }), col('Score'), col('Status', { hidden: true, auto: true, note: 'Active in every row' }), col('ESPN', { hidden: true, auto: true, note: 'No data yet' }), col('Region', { down: false })] });
check('b: the source and the CSS have no .tx-notes, .tx-note or .tx-show (no markup, no click branch, no rule); the Columns menu and its popover are what is left', () => {
  for (const [name, src] of [['hybrid-preview.js', js], ['hybrid-preview.css', css]]) assert.ok(!/tx-notes|tx-note\b|tx-show/.test(src), name + ': no notes line or Show button');
  assert.ok(!/classList\.contains\('tx-show'\)/.test(js));
  assert.ok(/(^|\n)\.tx-pop\[hidden\]\{display:none\}/.test(css), 'the popover still honours [hidden] on its own rule');
  assert.ok(css.includes('.tx-menu-note{grid-column:1/-1;font-size:12px;color:var(--muted)}'), 'the hint reuses the muted menu note');
  assert.ok(css.includes('.tx-cols,.tx-reset{min-height:40px}'), 'the phone tap target of the two toolbar buttons');
  assert.ok(js.includes(".tx-sort, .tx-reset, .tx-reset-all, .tx-cols, .tx-menu-move, .tx-menu-close'"), 'the click handler selector lists no Show button');
});
check('b: txBar builds Columns, Reset table and the popover only: no notes element, whatever the model holds; the toolbar hides when Columns and Reset table are both hidden', () => {
  const ctx = mkCtx(), parent = el('div'), region = el('div', 'table-region');
  add(parent, region);
  ctx.txBar(region, 'standings:T', false, MODEL());
  const bar = region.previousElementSibling;
  assert.equal(bar.className, 'tx-bar');
  assert.deepEqual(bar.kids.map(c => c.className), ['tx-cols', 'tx-reset', 'tx-pop'], 'the model has two auto-hidden columns and still no notes child');
  assert.equal(bar.hidden, false, 'Columns shows');
  assert.equal(bar.querySelector('.tx-cols').hidden, false); assert.equal(bar.querySelector('.tx-reset').hidden, true); assert.equal(bar.querySelector('.tx-pop').hidden, true);
  ctx.txBar(region, 'standings:T', true, MODEL());
  assert.equal(bar.querySelector('.tx-reset').hidden, false); assert.equal(bar.hidden, false);
  assert.equal(parent.kids.filter(k => k.className === 'tx-bar').length, 1, 'built once, not duplicated');
  ctx.txBar(region, 'standings:T', false, null);   // no Columns menu (a table without a usable header), at its default
  assert.equal(bar.querySelector('.tx-cols').hidden, true); assert.equal(bar.hidden, true, 'nothing shows: the toolbar hides');
  ctx.txBar(region, 'standings:T', true, null);
  assert.equal(bar.hidden, false, 'Reset table alone keeps it');
  assert.deepEqual(bar.kids.map(c => c.className), ['tx-cols', 'tx-reset', 'tx-pop']);
});
check('b: the Columns menu row of an auto-hidden column carries a muted hint tied to its unticked checkbox by aria-describedby; a shown column has none; the locked note is unchanged', () => {
  const ctx = mkCtx(), box = el('div');
  ctx.txInfo['standings:T'] = MODEL();
  ctx.txMenuFill(box, 'standings:T');
  const root = box.kids[0], rows = root.kids.filter(k => k.className === 'tx-menu-row');
  assert.deepEqual(rows.map(r => r.kids[0].textContent), ['Team', 'Score', 'Status', 'ESPN', 'Region']);
  const parts = r => ({ cb: r.kids[0].kids[0], note: r.kids.filter(k => k.className === 'tx-menu-note')[0] || null });
  const status = parts(rows[2]), espn = parts(rows[3]), team = parts(rows[0]);
  assert.equal(status.note.textContent, 'Active in every row'); assert.equal(espn.note.textContent, 'No data yet');
  assert.equal(status.cb.getAttribute('aria-describedby'), status.note.id); assert.equal(espn.cb.getAttribute('aria-describedby'), espn.note.id);
  assert.ok(status.note.id && espn.note.id && status.note.id !== espn.note.id, 'each hint has its own id');
  assert.equal(status.cb.checked, false); assert.equal(espn.cb.checked, false); assert.equal(status.cb.disabled, false, 'the box can be ticked');
  assert.equal(status.cb.getAttribute('data-tx-ctl'), 'box'); assert.equal(status.cb.getAttribute('data-tx-col'), 'Status', 'ticking goes through the existing change handler (txVisSet)');
  for (const h of [1, 4]) { const p = parts(rows[h]); assert.equal(p.note, null, rows[h].kids[0].textContent + ': no hint'); assert.equal(p.cb.getAttribute('aria-describedby'), null); }
  assert.equal(team.note.textContent, "The Team column can't be hidden: it names the team in every row."); assert.equal(team.cb.getAttribute('aria-describedby'), team.note.id); assert.equal(team.cb.disabled, true);
  assert.equal(root.kids.filter(k => k.className === 'tx-menu-note').length, 0, 'hints are inside their rows, not loose');
});
check('b: the menu signature follows the hint, so an open menu refreshes when the hint changes; an unchanged model keeps its signature', () => {
  const ctx = mkCtx(), id = 'standings:T';
  ctx.txInfo[id] = MODEL();
  const s0 = ctx.txMenuSig(id);
  assert.equal(ctx.txMenuSig(id), s0);
  ctx.txInfo[id].cols[3].note = 'Active in every row';   // same hidden flag, a different hint
  assert.notEqual(ctx.txMenuSig(id), s0, 'a new hint changes the signature');
  ctx.txInfo[id] = MODEL(); ctx.txInfo[id].cols[3].note = '';   // the user chose the column: the note goes
  assert.notEqual(ctx.txMenuSig(id), s0);
});
check('b: the hint text comes from the model note: "No data yet" (blank column) or "<value> in every row" (one repeated text), with no header prefix and no "hidden" suffix, only for an auto-hidden column the user has not chosen', () => {
  const src = between('  function txColumns(', '  // The user\'s show or hide choice');
  assert.ok(src.includes("note: auto && hid && !userH ? (auto.value === null ? (th.getAttribute('data-blank-note') || 'No data yet') : auto.value + ' in every row') : '' });"));
  assert.ok(!/ · hidden|\(all rows\)|no data yet/.test(src), 'the old line text is gone');
});

// ---------------------------------------------------------------- (c) and (d): the real odds-tracker.js runs in a vm
// The file is an IIFE over globalThis whose state is private. A one-line probe is inserted in front of its export line (the test's text only; the file is not touched); it exposes the real
// functions and a setter for the few module variables a run needs. Results from the vm are copied to the host realm (JSON) before they are compared.
const trk = read('odds-tracker.js'), HR = 3600000, J = x => JSON.parse(JSON.stringify(x));
const PROBE = "root.__probe={set:s=>{if('el'in s)el=s.el;if('history'in s)history=s.history;if('fullscreenDialog'in s)fullscreenDialog=s.fullscreenDialog;if('render'in s)render=s.render},holdHeight:typeof holdHeight==='function'?holdHeight:null,settleHold:typeof settleHold==='function'?settleHold:null,dropSettling:typeof dropSettling==='function'?dropSettling:null,redrawFullscreen,settling:()=>typeof settling==='undefined'?undefined:settling,chart,pathFor,outsidePolls:typeof outsidePolls==='function'?outsidePolls:null,edgeVertices:typeof edgeVertices==='function'?edgeVertices:null,keepPlace:typeof keepPlace==='function'?keepPlace:null,sel:()=>selection};";
function trkProbe({ win, dom = true } = {}) {
  assert.ok(trk.includes('root.FFFL_ODDS_TRACKER={'), 'the export line is there');
  const sb = { FFFL_ODDS: { value: (r, i) => r[4][i], RUNS: 20000 } };   // a poll is [time, week, status, model, values]; the fake value() reads values[i]
  if (dom) { sb.document = { addEventListener() {}, activeElement: null, fullscreenElement: null }; sb.window = win || { addEventListener() {} }; } else if (win) sb.window = win;
  const ctx = vm.createContext(sb);
  vm.runInContext(trk.replace('root.FFFL_ODDS_TRACKER={', () => PROBE + 'root.FFFL_ODDS_TRACKER={'), ctx, { filename: 'odds-tracker.js (with a test probe)' });
  const probe = ctx.__probe; probe.ctx = ctx; return probe;   // ctx lets a test set document.fullscreenElement
}
const near = (a, b, why) => assert.ok(Math.abs(a - b) < 1e-9, why + ': ' + a + ' vs ' + b);
function mkWin(x, y) { const w = { scrollX: x, scrollY: y, calls: [], addEventListener() {}, scrollTo(o) { w.calls.push(o); w.scrollX = o.left; w.scrollY = o.top; } }; return w; }
function mkDlg(top, left, open = true) { const d = { open, writes: 0, _t: top, _l: left, get scrollTop() { return d._t; }, set scrollTop(v) { d.writes++; d._t = v; }, get scrollLeft() { return d._l; }, set scrollLeft(v) { d.writes++; d._l = v; } }; return d; }

check('c: keepPlace puts the document scroll back after a simulated shrink, and does nothing when it did not move', () => {
  const win = mkWin(5, 300), P = trkProbe({ win });
  let back = P.keepPlace();
  win.scrollY = 120; win.scrollX = 0;   // the plot was measured empty: the page got shorter and the browser clamped the scroll
  back();
  assert.deepEqual(J(win.calls), [{ left: 5, top: 300, behavior: 'instant' }]); assert.deepEqual([win.scrollX, win.scrollY], [5, 300]);
  win.calls.length = 0; back = P.keepPlace(); back();
  assert.equal(win.calls.length, 0, 'unchanged: no scrollTo');
  back = P.keepPlace(); win.scrollX = 9; back();
  assert.deepEqual(J(win.calls), [{ left: 5, top: 300, behavior: 'instant' }], 'only scrollX moved: both put back'); assert.deepEqual([win.scrollX, win.scrollY], [5, 300]);
  win.calls.length = 0; back = P.keepPlace(); win.scrollY = 0; back();
  assert.deepEqual([win.calls.length, win.scrollY], [1, 300], 'only scrollY moved');
});
check('c: keepPlace restores the open Expand dialog\'s own scrollTop and scrollLeft; a closed dialog, or one closed before the restore, is left alone; no write when nothing moved', () => {
  const dlg = mkDlg(200, 3), P = trkProbe({ win: mkWin(0, 0) });
  P.set({ fullscreenDialog: dlg });
  let k = P.keepPlace(); dlg._t = 50; dlg._l = 0; k();
  assert.deepEqual([dlg._t, dlg._l, dlg.writes], [200, 3, 2]);
  k = P.keepPlace(); k(); assert.equal(dlg.writes, 2, 'unchanged: no writes');
  k = P.keepPlace(); dlg._t = 10; k(); assert.deepEqual([dlg._t, dlg._l], [200, 3], 'only scrollTop moved');
  const shut = mkDlg(200, 3, false); P.set({ fullscreenDialog: shut }); k = P.keepPlace(); shut._t = 0; k();
  assert.deepEqual([shut._t, shut.writes], [0, 0], 'a dialog that is not open when the render starts is not kept');
  P.set({ fullscreenDialog: dlg }); k = P.keepPlace(); dlg._t = 10; dlg.open = false; const w0 = dlg.writes; k();
  assert.equal(dlg.writes, w0, 'a dialog closed before the restore is not written');
  const both = mkWin(0, 400), Q = trkProbe({ win: both }), d2 = mkDlg(70, 0); Q.set({ fullscreenDialog: d2 });
  k = Q.keepPlace(); both.scrollY = 0; d2._t = 0; k();
  assert.deepEqual([both.scrollY, d2._t], [400, 70], 'the page and the dialog are restored together');
});
check('c: keepPlace restores the scroll of el itself in native fullscreen (document.fullscreenElement === el), only while el is still the fullscreen surface, and writes nothing when it did not move', () => {
  const host = mkDlg(200, 3), P = trkProbe({ win: mkWin(0, 0) });
  P.set({ el: host, fullscreenDialog: null }); P.ctx.document.fullscreenElement = host;
  let k = P.keepPlace(); host._t = 50; host._l = 0; k();   // the re-render shrank the content and the browser clamped el's scroll
  assert.deepEqual([host._t, host._l, host.writes], [200, 3, 2], 'native fullscreen: el scroll is put back');
  k = P.keepPlace(); k(); assert.equal(host.writes, 2, 'unchanged: no writes');
  k = P.keepPlace(); host._l = 1; k(); assert.deepEqual([host._t, host._l], [200, 3], 'only scrollLeft moved');
  const w0 = host.writes; k = P.keepPlace(); host._t = 0; P.ctx.document.fullscreenElement = null; k();
  assert.deepEqual([host._t, host.writes], [0, w0], 'native fullscreen left before the restore: el is not written');
  P.ctx.document.fullscreenElement = null; k = P.keepPlace(); host._t = 10; k();
  assert.equal(host.writes, w0, 'el that is not the fullscreen surface at the start is not kept');
  assert.ok(/fs&&now\(\)===fs/.test(trk) && trk.includes('?fullscreenSurface():'), 'the source keeps the scroll of fullscreenSurface() and restores only while it is the same element');
});
check('c: keepPlace survives no window, a window without scrollTo, and a window with no scroll numbers (the fakes of the other tests)', () => {
  const P = trkProbe({ dom: false }), d = mkDlg(40, 1);
  P.set({ fullscreenDialog: d }); let k = P.keepPlace(); d._t = 0; k();
  assert.equal(d._t, 40, 'no window: the dialog still restores');
  P.set({ fullscreenDialog: null }); assert.doesNotThrow(() => P.keepPlace()(), 'no window and no dialog');
  const w2 = { scrollX: 1, scrollY: 2, addEventListener() {} }, P2 = trkProbe({ win: w2 });
  k = P2.keepPlace(); w2.scrollY = 0; assert.doesNotThrow(() => k(), 'no scrollTo'); assert.equal(w2.scrollY, 0);
  const w3 = { addEventListener() {}, scrollTo() { throw new Error('must not be called'); } }, P3 = trkProbe({ win: w3 });
  k = P3.keepPlace(); assert.doesNotThrow(() => k(), 'no scroll numbers: nothing to restore');
  assert.ok(/typeof window!=='undefined'\?window:null/.test(trk) && /typeof w\.scrollTo==='function'/.test(trk), 'the source guards window and scrollTo');
});
check('c: render records the place before surface.innerHTML replaces the panel and restores it after the plot, the inspector and the focus are back; redrawFullscreen still scrolls to the top after its render', () => {
  const render = trk.slice(trk.indexOf('function render(){'), trk.indexOf('let forceRender=false;function refreshUI'));
  assert.ok(render.length > 500, 'found render');
  const at = s => { const i = render.indexOf(s); assert.ok(i >= 0, 'found ' + s); assert.equal(render.indexOf(s, i + 1), -1, 'once: ' + s); return i; };
  const early = render.indexOf('pendingRender=true;return'), keep = at('const place=keepPlace();'), repl = at('surface.innerHTML='), plot = at('plot.innerHTML='), detail = at("el.querySelector('[data-odds-detail]').innerHTML="), focus = at('el.querySelector(restore)?.focus({preventScroll:true})'), back = at('\n place();');
  assert.ok(early >= 0 && early < keep && keep < repl && repl < plot && plot < detail && detail < focus && focus < back, 'order: early returns, keepPlace, innerHTML, plot, inspector, focus, place()');
  const redraw = trk.slice(trk.indexOf('function redrawFullscreen(){'), trk.indexOf('function openExpandedChart(){'));
  const r = redraw.indexOf('render()'), s = redraw.indexOf('fullscreenSurface()?.scrollTo(0,0);'), f = redraw.indexOf("el.querySelector('[data-trend-fullscreen]')?.focus({preventScroll:true});");
  assert.ok(r > 0 && r < s && s < f, 'redrawFullscreen: render, then scrollTo(0,0), then focus');
  assert.ok(!redraw.includes('keepPlace'), 'redrawFullscreen does not call keepPlace itself');
});
// ---- FFFL-UX1-r (c): the height hold. A render that replaces the panel keeps the surface at its height until two frames later, then re-applies the saved place once (Y5).
// render() itself needs too much DOM for a vm run, so the sequence it runs (keepPlace, dropSettling, holdHeight, innerHTML, place, settleHold) is replayed on fakes with the real functions, and the source order is checked below.
const frameRig = P => { const q = []; P.ctx.requestAnimationFrame = f => { q.push(f); return q.length; }; return { q, step: () => { for (const f of q.splice(0)) f(); } }; };
function mkSurf(h, min = '') { const s = { offsetHeight: h, style: { minHeight: min }, log: [] }; Object.defineProperty(s, 'innerHTML', { set(v) { s.log.push('html@' + s.style.minHeight); } }); return s; }
function mkClampWin(y, maxY) { const w = { scrollX: 0, scrollY: y, maxY, calls: [], addEventListener() {}, scrollTo(o) { w.calls.push(o); w.scrollX = o.left; w.scrollY = Math.min(o.top, w.maxY); } }; return w; }
function renderSeq(P, surf, log, tag) {   // what render() does around the replacement, with a logging place()
  const keep = P.keepPlace(), place = skip => { log.push(tag + ':place@' + surf.style.minHeight); keep(skip); };
  P.dropSettling(); const hold = P.holdHeight(surf); surf.innerHTML = 'x'; place(); P.settleHold(hold, place);
}
check('c: holdHeight sets min-height to the current offsetHeight before the panel is replaced, and its release restores the previous inline value, once', () => {
  const P = trkProbe({ win: mkWin(0, 0) }), s = mkSurf(2083, '300px');
  const release = P.holdHeight(s);
  assert.equal(s.style.minHeight, '2083px', 'held at offsetHeight'); s.innerHTML = 'x'; assert.deepEqual(Array.from(s.log), ['html@2083px'], 'the hold is on when innerHTML is written');
  release(); assert.equal(s.style.minHeight, '300px', 'the previous inline value is back');
  s.style.minHeight = '9px'; release(); assert.equal(s.style.minHeight, '9px', 'a second release does nothing');
  const e = mkSurf(1500); P.holdHeight(e)(); assert.equal(e.style.minHeight, '', 'an empty previous value is restored as empty');
});
check('c: holdHeight holds nothing and does not throw for no node, no style, a zero, negative or non-numeric height', () => {
  const P = trkProbe({ win: mkWin(0, 0) });
  for (const n of [null, undefined, { offsetHeight: 50 }, { offsetHeight: 0, style: { minHeight: 'a' } }, { offsetHeight: -4, style: { minHeight: 'a' } }, { offsetHeight: NaN, style: { minHeight: 'a' } }, { offsetHeight: '90', style: { minHeight: 'a' } }, { style: { minHeight: 'a' } }]) {
    let r; assert.doesNotThrow(() => { r = P.holdHeight(n); }); assert.doesNotThrow(() => r());
    if (n?.style) assert.equal(n.style.minHeight, 'a', 'untouched');
  }
});
check('c: the release comes after exactly two animation frames and place() runs again right after it: a clamp left by the shorter page is undone (Y5)', () => {
  const win = mkClampWin(1283, 1283), P = trkProbe({ win }), fr = frameRig(P), s = mkSurf(2083), log = [];
  const keep = P.keepPlace(), place = skip => { log.push('place@' + s.style.minHeight); keep(skip); };
  const hold = P.holdHeight(s); s.innerHTML = 'x';
  win.maxY = 1237; win.scrollY = 1237;   // the table helper's rebuild is pending: the page is 46 px shorter and the browser clamped the scroll
  place(); assert.equal(win.scrollY, 1237, 'the synchronous place() is itself clamped by the shorter page');
  P.settleHold(hold, place);
  assert.equal(fr.q.length, 1, 'one frame requested'); assert.equal(s.style.minHeight, '2083px');
  fr.step(); assert.equal(fr.q.length, 1, 'the second frame is requested only after the first'); assert.equal(s.style.minHeight, '2083px', 'still held after one frame'); assert.deepEqual(log, ['place@2083px'], 'no place() yet');
  win.maxY = 1283;   // the toolbars were rebuilt: the height is back
  fr.step();
  assert.equal(fr.q.length, 0); assert.equal(s.style.minHeight, '', 'released after two frames');
  assert.deepEqual(log, ['place@2083px', 'place@'], 'place() ran again after the release'); assert.equal(win.scrollY, 1283, 'the saved position is back');
  assert.equal(P.settling(), null, 'nothing left pending');
});
check('c: without requestAnimationFrame (the vm tests) the hold is released at once and place() runs after it; nothing is deferred', () => {
  const win = mkWin(0, 40), P = trkProbe({ win }), s = mkSurf(700, '5px'), log = [];
  assert.equal(P.ctx.requestAnimationFrame, undefined);
  const keep = P.keepPlace(), place = skip => { log.push('place@' + s.style.minHeight); keep(skip); };
  const hold = P.holdHeight(s); assert.equal(s.style.minHeight, '700px'); win.scrollY = 0;
  P.settleHold(hold, place);
  assert.equal(s.style.minHeight, '5px', 'released synchronously'); assert.deepEqual(log, ['place@5px'], 'place() right after the release'); assert.equal(win.scrollY, 40);
  assert.equal(P.settling(), null, 'no pending state');
});
check('c: a render that starts before the deferred release cancels it: no stale hold survives, the old release restores only its own value, the old place() never runs', () => {
  const P = trkProbe({ win: mkWin(0, 0) }), fr = frameRig(P), s = mkSurf(2000, '100px'), log = [];
  renderSeq(P, s, log, 'r1'); assert.equal(s.style.minHeight, '2000px'); fr.step();   // frame 1 of render 1
  s.offsetHeight = 2100;
  renderSeq(P, s, log, 'r2');
  assert.equal(s.style.minHeight, '2100px', 'render 2 holds its own height; the first hold was released first, so the second remembers 100px, not 2000px');
  fr.step(); assert.equal(s.style.minHeight, '2100px', 'render 1 frame 2 does nothing (cancelled)');
  fr.step(); assert.equal(s.style.minHeight, '100px', 'the original inline value is back, not the first hold');
  assert.equal(fr.q.length, 0); assert.deepEqual(log, ['r1:place@2000px', 'r2:place@2100px', 'r2:place@100px'], 'render 1 never runs its deferred place()');
  const t = mkSurf(900); renderSeq(P, t, log, 'x'); P.dropSettling(); assert.equal(t.style.minHeight, '', 'dropSettling releases a pending hold'); P.dropSettling();   // and is safe with nothing pending
  fr.step(); fr.step(); assert.equal(t.style.minHeight, '', 'its frames do nothing');
});
check('c: redrawFullscreen\'s scroll to the top is not undone by the deferred place(); an ordinary render\'s deferred place() still restores the dialog\'s scroll (open and close of Expand chart)', () => {
  const win = mkWin(0, 0), P = trkProbe({ win }), fr = frameRig(P), dlg = mkDlg(200, 3), surf = mkSurf(900), log = [];
  dlg.scrollTo = (x, y) => { dlg._t = y; dlg._l = x; };
  P.set({ el: { querySelector: () => null }, fullscreenDialog: dlg, render: () => renderSeq(P, surf, log, 'r') });
  P.redrawFullscreen();   // open: render, then scrollTo(0,0) on the dialog, then the deferred place() is told to leave the surface alone
  assert.deepEqual([dlg._t, dlg._l], [0, 0], 'the surface was reset to the top'); assert.equal(P.settling().skip, true);
  fr.step(); fr.step();
  assert.deepEqual([dlg._t, dlg._l], [0, 0], 'the deferred place() did not put the pre-render scroll (200, 3) back'); assert.equal(surf.style.minHeight, '', 'and the hold is released');
  dlg._t = 120; dlg._l = 0; renderSeq(P, surf, log, 'q'); dlg._t = 0; fr.step(); fr.step();   // an ordinary render (for example a metric change in the dialog): the browser moved the scroll
  assert.equal(dlg._t, 120, 'an ordinary render keeps restoring the dialog scroll after the release');
  dlg.open = false; P.set({ fullscreenDialog: null }); P.redrawFullscreen();   // close: the dialog is gone, redrawFullscreen has no surface to scroll
  assert.equal(P.settling().skip, true); assert.doesNotThrow(() => { fr.step(); fr.step(); }); assert.equal(surf.style.minHeight, '');
});
check('c: render holds the height right after keepPlace and before the panel is replaced, and releases it by settleHold after the synchronous place(); redrawFullscreen marks the pending restore after its scroll to the top', () => {
  const render = trk.slice(trk.indexOf('function render(){'), trk.indexOf('let forceRender=false;function refreshUI'));
  const at = s => { const i = render.indexOf(s); assert.ok(i >= 0, 'found ' + s); assert.equal(render.indexOf(s, i + 1), -1, 'once: ' + s); return i; };
  const keep = at('const place=keepPlace();'), drop = at('dropSettling();'), hold = at('const hold=holdHeight(surface);'), repl = at('surface.innerHTML='), back = at('\n place();'), settle = at('settleHold(hold,place);');
  assert.ok(keep < drop && drop < hold && hold < repl && repl < back && back < settle, 'order: keepPlace, dropSettling, holdHeight, innerHTML, place(), settleHold');
  const redraw = trk.slice(trk.indexOf('function redrawFullscreen(){'), trk.indexOf('function openExpandedChart(){'));
  const s = redraw.indexOf('fullscreenSurface()?.scrollTo(0,0);'), m = redraw.indexOf('if(settling)settling.skip=true;'), f = redraw.indexOf("?.focus({preventScroll:true});");
  assert.ok(s > 0 && s < m && m < f, 'redrawFullscreen: scrollTo(0,0), then the skip mark, then focus');
  const help = trk.slice(trk.indexOf('function settleHold('), trk.indexOf('function pathFor('));
  assert.ok(help.includes("typeof requestAnimationFrame!=='function'") && (help.match(/requestAnimationFrame\(/g) || []).length === 2, 'two nested requestAnimationFrame calls and a guard for its absence');
});

// ---------------------------------------------------------------- (d) the window edges
// Fixtures: a poll is [time, week, status, model, [team a, team b]]; hourly polls h0..h6, team a rises 20..32, team b is flat 50.
const mk = (h, a, b = 50, week = 1, model = 'm') => [h * HR, week, 'x', model, [a, b]];
const BASE = [20, 22, 24, 26, 28, 30, 32].map((a, h) => mk(h, a));
const verts = d => (d.match(/[ML][^ML]+/g) || []).map(s => s.trim());
const seriesOf = svg => [...svg.matchAll(/<path d="([^"]*)" fill="none" stroke="(#[0-9a-f]{6})" stroke-width="2\.5"/g)].map(m => m[1]);
function chartRun(polls, b, selected = ['a', 'b']) {
  const P = trkProbe();
  P.set({ el: { querySelector: s => s === '[data-trend-plot]' ? { clientWidth: 802, getBoundingClientRect: () => ({ top: 0 }) } : null }, history: { polls } });
  const rows = polls.filter(r => r[0] >= b[0] && r[0] <= b[1]), svg = P.chart(rows, b, selected, ['a', 'b'], { a: 'Alpha', b: 'Beta' }), sel = P.sel();
  return { svg, rows, sel, X: sel.X, Y: sel.Y, paths: seriesOf(svg) };
}
const W = [1.5 * HR, 4.5 * HR];   // the window: polls h2, h3, h4 are inside; h1 is the last before it and h5 the first after it
check('d: outsidePolls finds the last poll before the window and the first after it (binary search); a poll on a bound is inside', () => {
  const P = trkProbe(), t = r => (r ? r[0] / HR : null), o = (a, b) => { const r = P.outsidePolls(BASE, [a * HR, b * HR]); return [t(r.before), t(r.after)]; };
  assert.deepEqual(o(1.5, 4.5), [1, 5]);
  assert.deepEqual(o(2, 4), [1, 5], 'polls exactly on the bounds are in the window');
  assert.deepEqual(o(0, 6), [null, null], 'the window covers everything');
  assert.deepEqual(o(-1, 0.5), [null, 1]);
  assert.deepEqual(o(5.5, 9), [5, null]);
  assert.deepEqual(o(2.2, 2.8), [2, 3], 'a window between two polls');
});
check('d: edgeVertices interpolates in time at both window edges, per team', () => {
  const P = trkProbe(), E = (rows, before, after, b, i = 0) => J(P.edgeVertices(rows, before, after, b, i)), rows = BASE.slice(2, 5);
  let e = E(rows, BASE[1], BASE[5], W);
  assert.deepEqual([e.start[0] / HR, e.end[0] / HR], [1.5, 4.5]); near(e.start[1], 23, '22 -> 24 at half way'); near(e.end[1], 29, '28 -> 30 at half way');
  e = E(rows, BASE[1], BASE[5], W, 1); near(e.start[1], 50, 'team b'); near(e.end[1], 50, 'team b');
  const p0 = mk(0, 20), p3 = mk(3, 26), p4 = mk(4, 28), p8 = mk(8, 36);   // unequal spacing: 1/3 of the way from h0 to h3; 1/4 of the way from h4 to h8
  e = E([p3, p4], p0, p8, [1 * HR, 5 * HR]); near(e.start[1], 22, '20 + 6 * 1/3'); near(e.end[1], 30, '28 + 8 * 1/4'); assert.deepEqual([e.start[0] / HR, e.end[0] / HR], [1, 5]);
  e = E([BASE[3]], BASE[2], BASE[4], [2.5 * HR, 3.5 * HR]); near(e.start[1], 25, 'one in-window poll: both edges'); near(e.end[1], 27, 'one in-window poll: both edges');
});
check('d: an edge needs a comparable poll (same week and model as the first or last in-window poll); a change leaves that side without an edge', () => {
  const P = trkProbe(), E = (before, after) => J(P.edgeVertices(BASE.slice(2, 5), before, after, W, 0));
  let e = E(mk(1, 22, 50, 0), BASE[5]); assert.equal(e.start, null, 'other week before'); assert.notEqual(e.end, null);
  e = E(mk(1, 22, 50, 1, 'other'), BASE[5]); assert.equal(e.start, null, 'other model before'); assert.notEqual(e.end, null);
  e = E(BASE[1], mk(5, 30, 50, 2)); assert.notEqual(e.start, null); assert.equal(e.end, null, 'other week after');
  e = E(BASE[1], mk(5, 30, 50, 1, 'other')); assert.notEqual(e.start, null); assert.equal(e.end, null, 'other model after');
  e = E(mk(1, 22, 50, 0), mk(5, 30, 50, 2)); assert.deepEqual(e, { start: null, end: null }, 'both sides');
  assert.deepEqual(J(P.edgeVertices(BASE.slice(2, 5), null, null, W, 0)), { start: null, end: null }, 'no poll outside at all');
});
check('d: a non-finite value on either side of an edge gives no edge on that side', () => {
  const P = trkProbe(), E = (rows, before, after) => J(P.edgeVertices(rows, before, after, W, 0)), rows = BASE.slice(2, 5);
  for (const bad of [NaN, null, undefined, Infinity, -Infinity]) {
    let e = E(rows, mk(1, bad), BASE[5]); assert.equal(e.start, null, 'before ' + bad); assert.notEqual(e.end, null);
    e = E([mk(2, bad), rows[1], rows[2]], BASE[1], BASE[5]); assert.equal(e.start, null, 'first in-window ' + bad); assert.notEqual(e.end, null);
    e = E(rows, BASE[1], mk(5, bad)); assert.notEqual(e.start, null); assert.equal(e.end, null, 'after ' + bad);
    e = E([rows[0], rows[1], mk(4, bad)], BASE[1], BASE[5]); assert.notEqual(e.start, null); assert.equal(e.end, null, 'last in-window ' + bad);
  }
});
check('d: no edges for a zero-width window, no in-window rows, or a poll exactly on the bound', () => {
  const P = trkProbe(), E = (rows, b) => J(P.edgeVertices(rows, BASE[1], BASE[5], b, 0)), none = { start: null, end: null };
  assert.deepEqual(E([BASE[3]], [3 * HR, 3 * HR]), none, 'b[0] === b[1]');
  assert.deepEqual(E([], W), none, 'no rows');
  let e = E(BASE.slice(2, 5), [2 * HR, 4.5 * HR]); assert.equal(e.start, null, 'first poll on b[0]'); assert.notEqual(e.end, null);
  e = E(BASE.slice(2, 5), [1.5 * HR, 4 * HR]); assert.notEqual(e.start, null); assert.equal(e.end, null, 'last poll on b[1]');
});
check('d: pathFor draws one vertex per finite in-window value, the first poll included, a gap at a non-finite value or a week change, plus the edge vertices only when the end poll is drawn', () => {
  const P = trkProbe(), X = t => t / HR, Y = v => v;
  const pf = [mk(0, 10), mk(1, NaN), mk(2, 12), mk(3, 13, 50, 2), mk(4, 14, 50, 2), mk(5, null, 50, 2), mk(6, 16, 50, 2)];
  const plain = P.pathFor(pf, 0, X, Y);
  assert.equal(plain, 'M0.00,10.00 M2.00,12.00 M3.00,13.00 L4.00,14.00 M6.00,16.00 ', 'first poll drawn; M after the gap and after the week change; L inside a run');
  assert.equal(verts(plain).length, 5, 'finite values: 10, 12, 13, 14, 16');
  const edge = { start: [-0.5 * HR, 9], end: [6.5 * HR, 17] };
  const full = P.pathFor(pf, 0, X, Y, edge);
  assert.equal(full, 'M-0.50,9.00 L0.00,10.00 M2.00,12.00 M3.00,13.00 L4.00,14.00 M6.00,16.00 L6.50,17.00 ', 'start edge joins the first poll, end edge follows the last');
  assert.equal(verts(full).length, 7, '5 finite values + 2 edge vertices');
  assert.equal(P.pathFor(pf.slice(0, 6), 0, X, Y, edge), 'M-0.50,9.00 L0.00,10.00 M2.00,12.00 M3.00,13.00 L4.00,14.00 ', 'the last row has no value: no end vertex');
  assert.equal(P.pathFor(pf, 0, X, Y, { start: null, end: null }), plain, 'no edges: as before');
});
check('d: chart draws each team from the window edge to the first poll and from the last poll to the other edge (interpolated), one vertex per in-window poll plus the edges, nothing else changes', () => {
  const r = chartRun(BASE, W), Y = r.Y, X = r.X;
  assert.equal(r.paths.length, 2);
  const exp = (v0, vs, v1) => [`M${X(W[0]).toFixed(2)},${Y(v0).toFixed(2)}`, ...vs.map(([h, v]) => `L${X(h * HR).toFixed(2)},${Y(v).toFixed(2)}`), `L${X(W[1]).toFixed(2)},${Y(v1).toFixed(2)}`];
  assert.deepEqual(verts(r.paths[0]), exp(23, [[2, 24], [3, 26], [4, 28]], 29), 'team a: edge 23, three polls, edge 29');
  assert.deepEqual(verts(r.paths[1]), exp(50, [[2, 50], [3, 50], [4, 50]], 50), 'team b');
  assert.ok(verts(r.paths[0])[0].startsWith('M62.00,') && verts(r.paths[0]).at(-1).startsWith('L774.00,'), 'the plot edges x = 62 and 774');
  assert.equal(r.rows.length, 3); assert.equal(r.sel.rows.length, 3, 'selection.rows: in-window polls only'); assert.equal(r.sel.rows[0][0], 2 * HR);
  assert.ok(r.svg.includes('aria-valuemax="3"') && r.svg.includes('aria-valuenow="3"'), 'the slider has 3 steps: no step for an out-of-window poll');
});
check('d: no dot, marker, triangle or tooltip is drawn at an edge or for an out-of-window poll', () => {
  const r = chartRun(BASE, W), dots = [...r.svg.matchAll(/<circle cx="([^"]*)" cy="[^"]*" r="2" fill/g)].map(m => parseFloat(m[1]));
  assert.equal(dots.length, 6, 'a dot per in-window poll and team (3 x 2)');
  const xs = [2, 3, 4].map(h => r.X(h * HR));
  for (const x of dots) assert.ok(xs.some(v => Math.abs(v - x) < 1e-6), 'a dot sits on an in-window poll: ' + x);
  assert.ok(dots.every(x => x > 62 + 1e-6 && x < 774 - 1e-6), 'none on the plot edges');
  assert.equal((r.svg.match(/data-odds-marker=/g) || []).length, 2, 'one marker per team');
  assert.ok(!/cx="(62|774)(\.0+)?"/.test(r.svg), 'no element at the edge x');
  assert.ok(!/Z" fill=/.test(r.svg), 'no triangle');
  assert.equal((r.svg.match(/<title>/g) || []).length, 2, 'the two marker tooltips only');
});
check('d: the plot rectangle is a clipPath and the series lines (not the dots or markers) sit under it', () => {
  const r = chartRun(BASE, W), m = r.svg.match(/<clipPath id="([^"]+)"><rect x="62" y="22" width="712" height="330"\/><\/clipPath>/);
  assert.ok(m, 'the clipPath is the plot rectangle: x 62..774, y 22..352');
  assert.equal((r.svg.match(/<clipPath /g) || []).length, 1);
  const open = `<g clip-path="url(#${m[1]})">`, i = r.svg.indexOf(open); assert.ok(i > 0, 'a group applies it');
  const j = r.svg.indexOf('</g>', i), inside = r.svg.slice(i, j);
  assert.equal((inside.match(/stroke-width="2\.5"/g) || []).length, 2, 'both team lines are inside');
  assert.ok(!inside.includes('<circle') && !inside.includes('<title>'), 'dots and markers are outside the clip');
  assert.ok(r.svg.indexOf('data-odds-plot') < i && j < r.svg.indexOf('<line data-odds-cursor') && j < r.svg.indexOf('data-odds-marker='), 'inside the plot group, before the cursor and the markers');
});
check('d: a week or model change at an edge leaves the gap; a change inside the window leaves its gap and the edges still attach', () => {
  let r = chartRun(BASE.map((p, h) => h === 1 ? mk(1, 22, 50, 0) : p), W);
  for (const d of r.paths) { assert.equal(verts(d).length, 4, 'before is another week: no start edge'); assert.ok(verts(d)[0].startsWith('M' + r.X(2 * HR).toFixed(2) + ','), 'starts at the first poll'); assert.ok(verts(d).at(-1).startsWith('L774.00,')); }
  r = chartRun(BASE.map((p, h) => h === 5 ? mk(5, 30, 50, 1, 'z') : p), W);
  for (const d of r.paths) { assert.equal(verts(d).length, 4, 'after is another model: no end edge'); assert.ok(verts(d)[0].startsWith('M62.00,')); assert.ok(r.paths.every(x => !x.includes('774.00'))); }
  r = chartRun(BASE.map((p, h) => h >= 3 ? mk(h, p[4][0], 50, 2) : p), W);
  for (const d of r.paths) assert.equal(verts(d).map(s => s[0]).join(''), 'MLMLL', 'edge, h2, week change gap, h4, edge');
});
check('d: a team with no value at the edge poll gets no edge, one with a missing value inside keeps its gap; the other team is unaffected', () => {
  let r = chartRun(BASE.map((p, h) => h === 1 ? mk(1, 22, null) : p), W);
  assert.equal(verts(r.paths[0]).length, 5, 'team a: both edges'); assert.equal(verts(r.paths[1]).length, 4, 'team b: no start edge, 3 polls + end edge');
  assert.ok(verts(r.paths[1])[0].startsWith('M' + r.X(2 * HR).toFixed(2) + ','));
  r = chartRun(BASE.map((p, h) => h === 3 ? mk(3, NaN) : p), W, ['a']);
  assert.equal(verts(r.paths[0]).map(s => s[0]).join(''), 'MLML', 'edge, h2, (h3 has no value), h4 restarts, end edge');
  assert.equal(verts(r.paths[0]).length, 4, '2 finite in-window values + 2 edges');
});
check('d: the Y-axis domain takes the in-window values plus the edge values, and nothing from an edge that is not drawn', () => {
  let r = chartRun(BASE, W, ['a']);
  assert.equal(r.Y(30), 22); assert.equal(r.Y(22), 352, 'edges 23 and 29 widen the 24..28 window to 22..30');
  r = chartRun(BASE.map((p, h) => h === 1 ? mk(1, 22, 50, 0) : h === 5 ? mk(5, 30, 50, 2) : p), W, ['a']);
  assert.equal(r.Y(29), 22); assert.equal(r.Y(23), 352, 'no comparable poll outside: the domain is the in-window 23..29 as before');
});

// ---------------------------------------------------------------- FFFL-UX1-r: Chrome scroll anchoring (X7) and the phase 4b realm fix
// The real init runs in a vm with fakes: setInterval/clearInterval are stubs (no timer), localStorage is absent (init's own try/catch), and render() returns at once because the
// fake container says it holds the focused range input (render's pendingRender early return), so only init's own statements run.
function initRun(container, d = { season: 2026, teams: [{ id: 'dak' }] }) {
  const ctx = vm.createContext({ FFFL_ODDS: {}, document: { activeElement: { matches: () => true }, addEventListener() {} }, window: { addEventListener() {} }, setInterval: () => 1, clearInterval() {} });
  vm.runInContext(trk, ctx, { filename: 'odds-tracker.js' });
  ctx.FFFL_ODDS_TRACKER.init(container, d); return ctx;
}
check('r: init sets overflow-anchor none on the Trends container (a re-render inside the panel is not followed by a browser anchoring adjustment); a container without style does not throw; a second init keeps it', () => {
  const box = { style: {}, contains: () => true, classList: { contains: () => false } };
  initRun(box);
  assert.equal(box.style.overflowAnchor, 'none', 'the real init set el.style.overflowAnchor');
  const ctx = initRun(box); box.style.overflowAnchor = ''; ctx.FFFL_ODDS_TRACKER.init(box, { season: 2026, teams: [{ id: 'dak' }] });
  assert.equal(box.style.overflowAnchor, 'none', 'set again by a later init (the hybrid page re-inits)');
  assert.doesNotThrow(() => initRun({ contains: () => true, classList: { contains: () => false } }), 'a container without style');
  assert.doesNotThrow(() => initRun({ style: null, contains: () => true, classList: { contains: () => false } }), 'a container with a null style');
  const i = trk.indexOf('function init(container,d,options){'); assert.ok(i >= 0, 'found init');
  const line = trk.slice(i, trk.indexOf('\n', i)), want = "el=container;if(el&&el.style)el.style.overflowAnchor='none';if(base!==d)";
  assert.ok(line.includes(want), 'the statement is in init, right after el=container');
  assert.equal(trk.split("overflowAnchor='none'").length - 1, 1, 'once in the file');
});
check('r: a vm-realm array fails strict deepEqual against a host literal; the Array.from wrap (hintTexts in test-ui-phase4b.mjs) passes; the file carries the wrap and the 3-note expectation', () => {
  const vmCols = vm.runInContext("[{h:'Team',note:''},{h:'Status',note:'Active in every row'},{h:'ESPN',note:'No data yet'}]", vm.createContext({}));
  const raw = vmCols.filter(c => c.note).map(c => c.h + ': ' + c.note), want = ['Status: Active in every row', 'ESPN: No data yet'];
  assert.throws(() => assert.deepEqual(raw, want), 'the unwrapped vm-realm result differs in prototype (the old hintTexts)');
  assert.deepEqual(Array.from(raw), want, 'the host-realm copy compares like with like');
  const p4b = read('scripts/test-ui-phase4b.mjs');
  assert.ok(p4b.includes("const hintTexts = rig => Array.from(rig.ctx.txInfo['standings:Roster'].cols.filter(c => c.note).map(c => c.h + ': ' + c.note));"), 'hintTexts wraps its result in Array.from');
  assert.ok(p4b.includes(".querySelectorAll('.tx-menu-note').length, 3, 'the Team row has its note and the two auto-hidden rows (Status, ESPN) their UX1 hints'"), 'the menu has 3 notes');
  assert.ok(!p4b.includes("'only the Team row has a note'"), 'the old expectation is gone');
});

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) { console.log('FAILED'); process.exitCode = 1; } else console.log('ALL PASS');
