// FFFL-UI6 host test: UI handoff Phase 6 (the desktop Display control: Width Standard / Wide / Full, Size 90-200% or Auto, Reset).
// The real Display code of hybrid-preview.js (and its safeSet / savePrefs) runs in a vm on a small fake DOM that behaves like a browser (a disabled button cannot be clicked or focused, a
// click goes to the target and then to the document); source checks on index.html and hybrid-preview.css; the frozen files are byte-identical to the baseline.
// Run from app/:  node scripts/test-ui-phase6.mjs
// Node built-ins only. One PASS line per check; exit code 1 on any failure. What needs a browser (zoom of the chart, dialogs, drag-to-zoom, tooltips, layout) is left to the operator (T3-T5).
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { resolveTokens } from './css-tokens.mjs';

const app = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const readBuf = f => fs.readFileSync(path.join(app, f));
const read = f => readBuf(f).toString('utf8');
const sha256 = b => crypto.createHash('sha256').update(b).digest('hex');
const count = (s, sub) => s.split(sub).length - 1;

let failed = 0, passed = 0;
function check(name, fn) {
  try { fn(); passed++; console.log('PASS ' + name); }
  catch (e) { failed++; console.log('FAIL ' + name + ': ' + (e && e.message ? e.message.split('\n')[0] : e)); }
}

const html = read('index.html'), js = read('hybrid-preview.js'), css = resolveTokens(read('hybrid-preview.css'));
const KEY = 'fffl-hybrid-preview-v1';
const attrs = s => Object.fromEntries([...s.matchAll(/([\w-]+)="([^"]*)"/g)].map(m => [m[1], m[2]]));
const MINUS = '−';

// ---------------------------------------------------------------- the real Display code in a vm on a fake DOM
const between = (a, b) => { const i = js.indexOf(a); assert.ok(i >= 0, 'found ' + a); const j = js.indexOf(b, i); assert.ok(j > i, 'found ' + b); return js.slice(i, j); };
const lineOf = re => { const m = re.exec(js); assert.ok(m, 'found ' + re); return m[0]; };
let SRC = '', srcError = '';
try {
  SRC = [lineOf(/^ {2}var PREFS_KEY = .*$/m), lineOf(/^ {2}var ui = .*$/m), js.slice(js.indexOf('  function $(id)'), js.indexOf('  function a(label, href, cls)')),
    between('  function safeGet(key)', '  // Skip saving until'), between('  function savePrefs()', '  // Shared team focus'), between('  // Display control (UI6).', '  // Header "?" (UI2)'),
    lineOf(/^ {2}var txQueued = false;$/m), between('  function txSchedule() {', '  function wireTables()')].join('\n');   // the real txSchedule: applyDisplay (UI6) schedules one table pass through it
  assert.ok(SRC.includes('function wireDisplay()') && SRC.includes('function applyDisplay()') && SRC.includes('function safeSet(obj)') && SRC.includes('function txSchedule()'));
} catch (e) { srcError = e && e.message ? e.message : String(e); }

class FEl {
  constructor(doc, id, tag) {
    this.doc = doc; this.id = id; this.tag = tag; this.attrs = {}; this.kids = []; this.parent = null; this.listeners = {}; this.hidden = false; this._disabled = false; this.textContent = ''; this.classes = new Set();
    this.style = { props: {}, setProperty: (k, v) => { this.style.props[k] = String(v); } };
  }
  get disabled() { return this._disabled; }
  set disabled(v) { this._disabled = !!v; if (this._disabled && this.doc.activeElement === this) this.doc.activeElement = this.doc.body; }   // a disabled control loses focus
  get dataset() { const o = {}; for (const [k, v] of Object.entries(this.attrs)) if (k.startsWith('data-')) o[k.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase())] = v; return o; }
  get classList() { const n = this; return { toggle(c, f) { const on = f === undefined ? !n.classes.has(c) : !!f; if (on) n.classes.add(c); else n.classes.delete(c); return on; }, contains: c => n.classes.has(c) }; }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  getAttribute(k) { return Object.prototype.hasOwnProperty.call(this.attrs, k) ? this.attrs[k] : null; }
  addEventListener(t, f) { (this.listeners[t] = this.listeners[t] || []).push(f); }
  focus() { if (!this._disabled) this.doc.activeElement = this; }
  contains(x) { for (let p = x; p; p = p.parent) if (p === this) return true; return false; }
  descendants() { return this.kids.flatMap(k => [k, ...k.descendants()]); }
  querySelectorAll(sel) {
    const m = /^(?:#[\w-]+ )?\[([\w-]+)\]$/.exec(sel);
    if (!m) throw new Error('unsupported selector: ' + sel);
    return this.descendants().filter(n => Object.prototype.hasOwnProperty.call(n.attrs, m[1]));
  }
  click() {   // a disabled button does nothing; the click reaches the target's listeners, then the document's
    if (this._disabled) return;
    const ev = { type: 'click', target: this };
    (this.listeners.click || []).slice().forEach(f => f(ev));
    (this.doc.listeners.click || []).slice().forEach(f => f(ev));
  }
}
function mkRig({ width = 1440, seed = {}, blocked = false } = {}) {
  const doc = { listeners: {}, activeElement: null, byId: {} };
  const mk = (id, tag, parent, a) => { const n = new FEl(doc, id, tag); Object.assign(n.attrs, a || {}); if (id) doc.byId[id] = n; if (parent) { n.parent = parent; parent.kids.push(n); } return n; };
  doc.body = mk('', 'body');
  doc.activeElement = doc.body;
  doc.getElementById = id => doc.byId[id] || null;
  doc.querySelectorAll = sel => doc.byId['display-pop'].querySelectorAll(sel.replace('#display-pop ', ''));
  doc.addEventListener = (t, f) => { (doc.listeners[t] = doc.listeners[t] || []).push(f); };
  doc.press = key => (doc.listeners.keydown || []).slice().forEach(f => f({ key }));
  const btn = mk('display-btn', 'button', doc.body, { 'aria-expanded': 'false' }); btn.textContent = 'Display · Wide · 100%';
  const pop = mk('display-pop', 'div', doc.body); pop.hidden = true;
  const els = { btn, pop, other: mk('other', 'button', doc.body) };
  for (const w of ['standard', 'wide', 'full']) els[w] = mk('w-' + w, 'button', pop, { 'data-width': w, 'aria-pressed': w === 'wide' ? 'true' : 'false' });
  els.down = mk('size-down', 'button', pop, { 'data-size-step': '-1' });
  els.value = mk('size-value', 'span', pop);
  let tc = '100%'; els.value.writes = 0;   // counts assignments to the readout (a role=status region is announced when its text is set)
  Object.defineProperty(els.value, 'textContent', { get: () => tc, set: v => { tc = String(v); els.value.writes++; }, configurable: true });
  els.up = mk('size-up', 'button', pop, { 'data-size-step': '1' });
  els.auto = mk('size-auto', 'button', pop, { 'data-size': 'auto', 'aria-pressed': 'false' });
  els.reset = mk('display-reset', 'button', pop);
  const win = {
    innerWidth: width, listeners: {},
    matchMedia: q => ({ matches: q === '(min-width:900px)' ? win.innerWidth >= 900 : false }),
    addEventListener(t, f) { (this.listeners[t] = this.listeners[t] || []).push(f); },
    resize(w) { this.innerWidth = w; (this.listeners.resize || []).slice().forEach(f => f({})); }
  };
  const map = new Map(Object.entries(seed)), writes = [];
  const store = { map, writes, getItem: k => (map.has(k) ? map.get(k) : null), setItem: (k, v) => { if (blocked) throw new Error('storage blocked'); map.set(k, String(v)); writes.push(k); } };
  // the table pass: txSchedule (real source) queues one animation frame; the frame calls enhanceTables(document), which only records the call here
  const frames = [], passes = [];
  const frame = () => frames.splice(0).forEach(f => f());
  const ctx = vm.createContext({ document: doc, window: win, localStorage: store, requestAnimationFrame: f => frames.push(f), enhanceTables: root => passes.push(root) });
  vm.runInContext(SRC, ctx, { filename: 'hybrid-preview.js (UI6 slices)' });
  ctx.ui.team = 'a';
  ctx.wireDisplay();
  ctx.setWidth('wide', false);   // what init() does after reading the stored width
  const state = () => ({ label: btn.textContent, value: els.value.textContent, zoom: doc.body.style.props['--ui-zoom'], head: doc.body.style.props['--ui-zoom-head'], standard: doc.body.classes.has('standard'), full: doc.body.classes.has('full'),
    pressed: ['standard', 'wide', 'full'].map(w => els[w].attrs['aria-pressed']).join(), auto: els.auto.attrs['aria-pressed'], downOff: els.down.disabled, upOff: els.up.disabled });
  const stored = () => JSON.parse(map.get(KEY));
  return { ctx, doc, win, store, els, state, stored, frames, passes, frame };
}
const need = () => { assert.equal(srcError, '', 'the Display code was cut out of hybrid-preview.js: ' + srcError); };

// ---------------------------------------------------------------- 1 markup and accessible names
check('popover markup: button with aria-haspopup / aria-expanded / aria-controls and the default label; groups "Width" (Standard, Wide, Full) and "Size" (Decrease size, Increase size, Auto) and Reset, each with an accessible name', () => {
  const b = html.match(/<button[^>]*id="display-btn"[^>]*>([^<]*)<\/button>/), ba = attrs(b[0]);
  assert.equal(b[1], 'Display · Wide · 100%');
  assert.deepEqual([ba['aria-haspopup'], ba['aria-expanded'], ba['aria-controls']], ['true', 'false', 'display-pop']);
  const pop = html.slice(html.indexOf('<div id="display-pop"'), html.indexOf('<button type="button" id="refresh"'));
  const tag = attrs(pop.match(/<div id="display-pop"[^>]*>/)[0]);
  assert.equal(tag.role, 'group'); assert.equal(tag['aria-label'], 'Display'); assert.ok(/<div id="display-pop"[^>]*\shidden[\s>]/.test(pop), 'starts closed');
  assert.ok(pop.includes('<div class="display-group" role="group" aria-labelledby="display-title">') && /<p id="display-title"[^>]*>Width<\/p>/.test(pop));
  assert.ok(pop.includes('<div class="display-group" role="group" aria-labelledby="display-size-title">') && /<p id="display-size-title"[^>]*>Size<\/p>/.test(pop));
  const btns = [...pop.matchAll(/<button ([^>]*)>([^<]*)<\/button>/g)].map(m => ({ a: attrs(m[1]), t: m[2] }));
  assert.deepEqual(btns.map(x => x.t), ['Standard', 'Wide', 'Full', MINUS, '+', 'Auto', 'Reset']);
  assert.deepEqual(btns.slice(0, 3).map(x => [x.a['data-width'], x.a['aria-pressed']]), [['standard', 'false'], ['wide', 'true'], ['full', 'false']]);
  assert.deepEqual([btns[3].a.id, btns[3].a['data-size-step'], btns[3].a['aria-label']], ['size-down', '-1', 'Decrease size']);
  assert.deepEqual([btns[4].a.id, btns[4].a['data-size-step'], btns[4].a['aria-label']], ['size-up', '1', 'Increase size']);
  assert.deepEqual([btns[5].a.id, btns[5].a['data-size'], btns[5].a['aria-pressed']], ['size-auto', 'auto', 'false']);
  assert.equal(btns[6].a.id, 'display-reset');
  for (const x of btns) assert.equal(x.a.type, 'button');
  assert.ok(/<span id="size-value" class="display-size-value" role="status">100%<\/span>/.test(pop), 'the size readout');
  const body = html.replace(/<!--[\s\S]*?-->/g, '');
  for (const id of ['size-down', 'size-up', 'size-value', 'size-auto', 'display-reset', 'display-size-title']) assert.equal(count(body, 'id="' + id + '"'), 1, 'unique id ' + id);
  assert.equal(count(body, 'data-width='), 3, 'one width control of three buttons');
});

// ---------------------------------------------------------------- 2 width
check('Width: Standard, Wide and Full set the body classes, aria-pressed, the label and the stored width; Wide has neither class', () => {
  need();
  const r = mkRig();
  const ok = (cls, pressed, label) => { const s = r.state(); assert.deepEqual([s.standard, s.full, s.pressed, s.label], [cls[0], cls[1], pressed, label]); };
  ok([false, false], 'false,true,false', 'Display · Wide · 100%');
  r.els.standard.click(); ok([true, false], 'true,false,false', 'Display · Standard · 100%'); assert.equal(r.stored().width, 'standard');
  r.els.full.click(); ok([false, true], 'false,false,true', 'Display · Full · 100%'); assert.equal(r.stored().width, 'full');
  r.els.wide.click(); ok([false, false], 'false,true,false', 'Display · Wide · 100%'); assert.equal(r.stored().width, 'wide');
  r.ctx.setWidth('bogus', false); ok([false, false], 'false,true,false', 'Display · Wide · 100%');
});

// ---------------------------------------------------------------- 3 size steps and ends
check('Size: + and - move in 10% steps from 100 to 200 and to 90, are disabled at the ends, and a click on a disabled end changes nothing', () => {
  need();
  const r = mkRig();
  for (let n = 110; n <= 200; n += 10) { r.els.up.click(); assert.equal(r.state().value, n + '%'); assert.equal(r.ctx.ui.size, n); assert.equal(r.state().zoom, String(n / 100)); }
  assert.equal(r.state().upOff, true); assert.equal(r.state().downOff, false);
  r.els.up.click(); assert.equal(r.ctx.ui.size, 200, 'disabled: no change');
  for (let n = 190; n >= 90; n -= 10) { r.els.down.click(); assert.equal(r.ctx.ui.size, n); }
  assert.deepEqual([r.state().downOff, r.state().upOff, r.state().value, r.state().zoom], [true, false, '90%', '0.9']);
  r.els.down.click(); assert.equal(r.ctx.ui.size, 90, 'disabled: no change');
  r.els.up.click(); assert.deepEqual([r.ctx.ui.size, r.state().downOff], [100, false]);
});

// ---------------------------------------------------------------- 4 Auto formula
check('Auto = clamp(100, 200, round to the nearest 5 of width / 21.94): 3840 gives 175, 2194 and below give 100, in between and above follow the formula', () => {
  need();
  const f = mkRig().ctx.autoSize;
  assert.equal(f(3840), 175);
  for (const w of [2194, 2193, 2200, 1920, 1440, 1000, 900, 100]) assert.equal(f(w), 100, String(w));
  for (const [w, s] of [[2250, 105], [2300, 105], [2560, 115], [3000, 135], [3440, 155], [5000, 200], [7680, 200]]) assert.equal(f(w), s, String(w));
  for (const w of [0, -5, NaN, undefined, null]) assert.equal(f(w), 100, String(w));
  for (let w = 600; w <= 8000; w += 7) { const s = f(w); assert.ok(s >= 100 && s <= 200 && s % 5 === 0, w + ' -> ' + s); }
});

// ---------------------------------------------------------------- 5 Auto follows resize; - and + leave Auto
check('Auto: the button turns it on (label "Auto 175%" at 3840), it follows a resize (100% at 1440, 115% at 2560), a fixed size does not follow, and - or + leave Auto for the next step', () => {
  need();
  const r = mkRig({ width: 3840 });
  r.els.auto.click();
  assert.deepEqual([r.ctx.ui.size, r.state().auto, r.state().label, r.state().value, r.state().zoom, r.state().head], ['auto', 'true', 'Display · Wide · Auto 175%', '175%', '1.75', '1.75']);
  r.win.resize(1440); assert.deepEqual([r.ctx.ui.size, r.state().label, r.state().zoom], ['auto', 'Display · Wide · Auto 100%', '1']);
  r.win.resize(2560); assert.deepEqual([r.state().label, r.state().zoom], ['Display · Wide · Auto 115%', '1.15']);
  r.win.resize(3840); r.els.up.click();                                        // from Auto 175: the next step up is 180
  assert.deepEqual([r.ctx.ui.size, r.state().auto, r.state().label], [180, 'false', 'Display · Wide · 180%']);
  r.win.resize(1440); assert.equal(r.state().zoom, '1.8', 'a fixed size does not follow the window');
  r.win.resize(3840); r.els.auto.click(); r.els.down.click();                  // from Auto 175: the next step down is 170
  assert.deepEqual([r.ctx.ui.size, r.state().auto], [170, 'false']);
  r.win.resize(1500); r.els.auto.click(); r.els.down.click(); assert.equal(r.ctx.ui.size, 90, 'from Auto 100, - gives 90');
  r.els.auto.click(); r.els.up.click(); assert.equal(r.ctx.ui.size, 110, 'from Auto 100, + gives 110');
  r.win.resize(5000); r.els.auto.click(); assert.deepEqual([r.state().value, r.state().upOff, r.state().downOff], ['200%', true, false]);
  r.els.down.click(); assert.equal(r.ctx.ui.size, 190);
});

// ---------------------------------------------------------------- 6 Reset
check('Reset returns to Wide at 100% (Auto off) from any state and stores it', () => {
  need();
  const r = mkRig({ width: 3840 });
  r.els.full.click(); r.els.up.click(); r.els.up.click();
  assert.deepEqual([r.ctx.ui.width, r.ctx.ui.size], ['full', 120]);
  r.els.reset.click();
  assert.deepEqual([r.ctx.ui.width, r.ctx.ui.size, r.state().label, r.state().auto, r.state().full, r.state().zoom], ['wide', 100, 'Display · Wide · 100%', 'false', false, '1']);
  assert.deepEqual(r.stored(), { team: 'a', width: 'wide', size: 100, phase: null });
  r.els.standard.click(); r.els.auto.click(); r.els.reset.click();
  assert.deepEqual([r.ctx.ui.width, r.ctx.ui.size, r.state().standard, r.state().auto], ['wide', 100, false, 'false']);
});

// ---------------------------------------------------------------- 7 below 900 px
check('below 900 px the effective size is 100% (zoom 1, header zoom 1) and the stored choice is kept; at 900 px and wider it applies', () => {
  need();
  const r = mkRig({ width: 1440 });
  r.els.up.click(); r.els.up.click(); r.els.up.click(); r.els.up.click(); r.els.up.click();   // 150
  assert.equal(r.state().zoom, '1.5');
  r.win.resize(899); assert.deepEqual([r.state().zoom, r.state().head, r.ctx.ui.size, r.state().label], ['1', '1', 150, 'Display · Wide · 150%']);
  r.win.resize(390); assert.deepEqual([r.state().zoom, r.ctx.ui.size, r.stored().size], ['1', 150, 150]);
  r.win.resize(900); assert.equal(r.state().zoom, '1.5');
  r.win.resize(1440); assert.equal(r.state().zoom, '1.5');
  const a = mkRig({ width: 800 }); a.els.auto.click();
  assert.deepEqual([a.ctx.ui.size, a.state().zoom, a.state().label], ['auto', '1', 'Display · Wide · Auto 100%']);
  assert.ok(/window\.matchMedia\('\(min-width:900px\)'\)/.test(SRC) && /function effectiveSize\(\) \{ return isDesktop\(\) \? shownSize\(\) : 100; \}/.test(SRC));
});

// ---------------------------------------------------------------- 8 header zoom cap
check('the header zoom is the size but never more than width / 1280 (inline nav) or width / 700 (menu mode), so its one row keeps fitting; the page shell takes the full size', () => {
  need();
  const r = mkRig({ width: 1440 });
  for (let i = 0; i < 5; i++) r.els.up.click();   // 150
  assert.deepEqual([r.state().zoom, r.state().head], ['1.5', '1.125']);
  r.win.resize(1000); const h = Number(r.state().head); assert.ok(Math.abs(h - 1000 / 700) < 1e-9, String(h)); assert.equal(r.state().zoom, '1.5');
  r.win.resize(3840); assert.deepEqual([r.state().zoom, r.state().head], ['1.5', '1.5']);
  r.ctx.setSize(200, false); r.win.resize(1280); assert.deepEqual([r.state().zoom, r.state().head], ['2', '1']);
  for (let w = 900; w <= 6000; w += 50) { r.win.resize(w); const z = Number(r.state().zoom), hd = Number(r.state().head); assert.ok(hd <= z + 1e-9 && hd >= 1 - 1e-9, w + ': ' + hd + ' vs ' + z); }
});

// ---------------------------------------------------------------- 9 storage
check('storage: the same key keeps width and the new size ("auto" or a number) next to team and phase; nothing else is written', () => {
  need();
  const r = mkRig({ width: 3840, seed: { [KEY]: '{"team":"b","width":"wide","phase":"draft"}', 'fffl-portal-v1': '{"focus":"b"}' } });
  r.ctx.ui.team = 'b'; r.ctx.ui.userPhase = true; r.ctx.ui.phase = 'draft';
  r.els.full.click();
  assert.deepEqual(r.stored(), { team: 'b', width: 'full', size: 100, phase: 'draft' });
  r.els.up.click(); assert.deepEqual(r.stored(), { team: 'b', width: 'full', size: 110, phase: 'draft' });
  r.els.auto.click(); assert.deepEqual(r.stored(), { team: 'b', width: 'full', size: 'auto', phase: 'draft' });
  assert.deepEqual(Array.from(new Set(r.store.writes)), [KEY], 'only the preferences key is written');
  assert.equal(r.store.map.get('fffl-portal-v1'), '{"focus":"b"}', 'the original app key is untouched');
  assert.deepEqual(Array.from(r.store.map.keys()).sort(), [KEY, 'fffl-portal-v1']);
  const n = mkRig(); n.ctx.ui.team = null; n.els.full.click(); assert.equal(n.store.writes.length, 0, 'nothing is saved until the team is known (as before)');
});
check('storage blocked: every control still works for this visit with no exception, and nothing is written', () => {
  need();
  const r = mkRig({ width: 3840, blocked: true });
  r.els.full.click(); r.els.up.click(); r.els.auto.click(); r.els.down.click(); r.els.reset.click(); r.els.standard.click();
  assert.deepEqual([r.ctx.ui.width, r.ctx.ui.size, r.state().standard], ['standard', 100, true]);
  r.els.up.click(); assert.equal(r.state().label, 'Display · Standard · 110%');
  assert.equal(r.store.writes.length, 0);
});

// ---------------------------------------------------------------- 10 validation of stored values
check('stored values are validated: width is standard, wide or full; size is "auto" or 90-200 in steps of 10; anything else is ignored', () => {
  need();
  const { validWidth, validSize } = mkRig().ctx;
  for (const w of ['standard', 'wide', 'full']) assert.equal(validWidth(w), w);
  for (const w of ['Full', 'huge', '', 5, null, undefined, true, '__proto__', 'toString', 'constructor', ' wide']) assert.equal(validWidth(w), null, String(w));
  for (let s = 90; s <= 200; s += 10) assert.equal(validSize(s), s);
  assert.equal(validSize('auto'), 'auto');
  for (const s of [80, 85, 95, 100.5, 205, 210, 0, -100, '150', '100%', 'AUTO', 'auto ', NaN, Infinity, null, undefined, true, false]) assert.equal(validSize(s), null, String(s));
  assert.equal(validSize({}), null); assert.equal(validSize([150]), null);
  assert.ok(js.includes("ui.size = validSize(mine.size) || 100;") && js.includes("setWidth(validWidth(mine.width) || validWidth(orig.width) || 'wide', false);"), 'init applies the validated values');
  const bad = mkRig(); bad.ctx.setSize(95, false); assert.equal(bad.ctx.ui.size, 100); bad.ctx.setSize('x', false); assert.equal(bad.ctx.ui.size, 100);
});

// ---------------------------------------------------------------- 11 label
check('the button label shows both: "Display · Wide · 100%", "Display · Standard · 90%", "Display · Full · Auto 175%"', () => {
  need();
  const r = mkRig({ width: 3840 });
  assert.equal(r.state().label, 'Display · Wide · 100%');
  r.ctx.setSize(90, false); r.ctx.setWidth('standard', false); assert.equal(r.state().label, 'Display · Standard · 90%');
  r.ctx.setSize('auto', false); r.ctx.setWidth('full', false); assert.equal(r.state().label, 'Display · Full · Auto 175%');
  r.ctx.setSize(200, false); r.ctx.setWidth('wide', false); assert.equal(r.state().label, 'Display · Wide · 200%');
});

// ---------------------------------------------------------------- 12 popover behaviour kept
check('popover keeps its Phase 2 behaviour: the button toggles it, Escape and an outside click close it with focus back on the button (unless the click moved focus), a click inside keeps it open', () => {
  need();
  const r = mkRig(), { btn, pop } = r.els;
  btn.click(); assert.deepEqual([pop.hidden, btn.attrs['aria-expanded']], [false, 'true']);
  r.els.full.click(); r.els.up.click(); r.els.reset.click(); assert.equal(pop.hidden, false, 'clicks inside keep it open');
  r.doc.press('Escape'); assert.deepEqual([pop.hidden, btn.attrs['aria-expanded'], r.doc.activeElement === btn], [true, 'false', true]);
  r.doc.press('Escape'); assert.equal(pop.hidden, true, 'Escape on a closed popover does nothing');
  btn.click(); r.doc.activeElement = r.doc.body; r.els.other.click(); assert.deepEqual([pop.hidden, r.doc.activeElement === btn], [true, true]);
  btn.click(); r.els.other.focus(); r.els.other.click(); assert.deepEqual([pop.hidden, r.doc.activeElement === r.els.other], [true, true]);
  btn.click(); assert.equal(pop.hidden, false); btn.click(); assert.equal(pop.hidden, true, 'the button toggles');
});
check('focus: when - or + reaches an end and is disabled while it has focus, focus moves to the other step button instead of being lost', () => {
  need();
  const r = mkRig();
  r.els.down.focus(); r.els.down.click();
  assert.deepEqual([r.ctx.ui.size, r.els.down.disabled, r.doc.activeElement === r.els.up], [90, true, true]);
  r.ctx.setSize(190, false); r.els.up.focus(); r.els.up.click();
  assert.deepEqual([r.ctx.ui.size, r.els.up.disabled, r.doc.activeElement === r.els.down], [200, true, true]);
  r.els.auto.focus(); r.els.reset.click(); assert.equal(r.doc.activeElement === r.els.auto, true, 'focus elsewhere is left alone');
});

// ---------------------------------------------------------------- 13 source: storage and try/catch
check('source: the only storage call for this control is safeSet (try/catch, the existing key); still three localStorage.setItem and three quoted fffl- strings; no other storage API', () => {
  assert.ok(js.includes("function safeSet(obj) { try { localStorage.setItem(PREFS_KEY, JSON.stringify(obj)); } catch (e)"));
  assert.ok(js.includes('safeSet({ team: ui.team, width: ui.width, size: ui.size, phase: ui.userPhase ? ui.phase : null })'));
  assert.equal(count(js, 'localStorage.setItem'), 3, 'safeSet, writePortal, tableSave');
  assert.equal(count(js, "'fffl-"), 3, 'no new key literal');
  assert.deepEqual([...new Set([...js.matchAll(/'(fffl-[a-z0-9-]+)'/g)].map(x => x[1]))].sort(), ['fffl-hybrid-preview-v1', 'fffl-portal-v1']);
  need();
  const disp = between('  // Display control (UI6).', '  // Header "?" (UI2)');
  assert.ok(!/localStorage|sessionStorage|indexedDB|document\.cookie/.test(disp), 'the Display code stores only through savePrefs');
  assert.equal(count(disp, 'savePrefs()'), 2, 'setWidth and setSize');
  assert.equal(count(js, 'safeSet('), 2, 'the definition and the one call in savePrefs');
});

// ---------------------------------------------------------------- 14-16 CSS
check('CSS size and cap: zoom on the header and the shell only (not body), at 900 px and wider; the shell width is min(100% - 40px, --max) with max-width calc(100% - 40px); no page-level horizontal scroll', () => {
  const m = css.indexOf('@media(min-width:900px){\n  html{overflow-x:clip}');
  assert.ok(m > 0);
  const block = css.slice(m, css.indexOf('\n}\n', m));
  assert.ok(block.includes('.score-header{zoom:var(--ui-zoom-head,1)}') && block.includes('.hybrid-shell{zoom:var(--ui-zoom,1);max-width:calc(100% - 40px)}'));
  assert.ok(css.includes('.hybrid-shell{width:min(100% - 40px,var(--max));margin:auto;padding-bottom:20px}'), 'the existing width rule is what caps the shell at the window');
  assert.equal(/(^|[\n}])\s*(html|body)\s*\{[^}]*zoom/.test(css), false, 'zoom is not on html or body');
  assert.equal(count(css, 'zoom:var(--ui-zoom'), 3, 'header, shell, Stats guide');
  assert.ok(block.includes('.hybrid-shell #trends-view .trend-fullscreen-dialog{width:calc(94vw / var(--ui-zoom,1));max-width:calc(94vw / var(--ui-zoom,1));height:calc(92dvh / var(--ui-zoom,1));max-height:calc(92dvh / var(--ui-zoom,1))}'), 'Expand chart sized by window / size');
  assert.ok(block.includes('dialog.mh-dialog{zoom:var(--ui-zoom,1);max-height:calc(85dvh / var(--ui-zoom,1))}'), 'Stats guide scaled the same way');
  assert.ok(/body\.standard\{--max:1160px\}/.test(css) && /--max:1500px/.test(css) && css.includes('body.full{--max:100000px}'), 'Standard 1160, Wide 1500, Full has no limit');
});
check('CSS Expand chart: the zoom-aware dialog rule has higher specificity than the base rule (1,2,0 against 1,1,0) and comes after it, so it wins', () => {
  const base = '#trends-view .trend-fullscreen-dialog{', over = '.hybrid-shell #trends-view .trend-fullscreen-dialog{';
  const iBase = css.indexOf(base), iOver = css.indexOf(over);
  assert.ok(iBase > 0 && iOver > iBase, 'the override comes after the base rule');
  assert.equal(count(css, over), 1);
  assert.ok(css.slice(iBase, css.indexOf('}', iBase)).includes('width:94vw;height:92vh;height:92dvh;max-width:94vw;max-height:92vh;max-height:92dvh'), 'the base rule is the 94vw / 92dvh one');
  const spec = sel => [(sel.match(/#[\w-]+/g) || []).length, (sel.match(/\.[\w-]+|\[[^\]]+\]|:(?!:)[\w-]+/g) || []).length, (sel.match(/(^|[\s>+~])[a-z][\w-]*/g) || []).length];
  const [ia, ca, ta] = spec(base.slice(0, -1)), [ib, cb, tb] = spec(over.slice(0, -1));
  assert.deepEqual([ia, ca, ta], [1, 1, 0]); assert.deepEqual([ib, cb, tb], [1, 2, 0]);
  assert.ok(ib > ia || (ib === ia && cb > ca), 'higher specificity');
  assert.ok(iOver > css.indexOf('@media(min-width:900px){\n  html{overflow-x:clip}'), 'inside the 900px block');
});
check('the size readout is written only when its text changes (no re-announcement of the status region on a resize)', () => {
  need();
  const r = mkRig({ width: 1440 }), v = r.els.value;
  const w0 = v.writes;
  r.win.resize(1500); r.win.resize(1700); r.win.resize(2000);
  assert.equal(v.writes, w0, 'a fixed 100% does not rewrite the readout on resize');
  r.win.resize(3840); r.els.auto.click(); assert.equal(v.textContent, '175%');
  const w1 = v.writes; r.win.resize(3850); r.win.resize(3860);
  assert.equal(v.writes, w1, 'Auto stays 175% across these widths: no write'); assert.equal(v.textContent, '175%');
  r.win.resize(3900); assert.deepEqual([v.writes, v.textContent], [w1 + 1, '180%']);
  assert.ok(/if \(val && val\.textContent !== shown \+ '%'\) val\.textContent = shown \+ '%';/.test(SRC));
});
check('CSS Full: Home\'s card grids and the League awards grid add columns instead of stretching', () => {
  assert.ok(css.includes('body.full .phase-grid{grid-template-columns:repeat(auto-fill,minmax(min(100%,calc(600px / var(--ui-zoom,1))),1fr))}'));
  const u6 = css.slice(css.indexOf('UI6 Display control'), css.indexOf('Phase 3 phone navigation'));
  assert.equal(u6.includes(':has('), false, 'no :has in the UI6 block (test-ui-phase4a allows :has(> only inside the below-900 blocks)');
  assert.ok(css.includes('@media(min-width:1151px){\n  body.full .fo-awards{grid-template-columns:repeat(auto-fill,minmax(min(calc(245px / var(--ui-zoom,1)),100%),1fr))}\n}'));
  assert.ok(read('front-office.css').includes('.fo-awards{grid-template-columns:repeat(4,minmax(0,1fr));align-items:stretch}'), 'the frozen fixed 4 columns that Full overrides');
  assert.ok(js.includes("var d = el('div', cls + ' phase-grid');"), 'the Home grids carry phase-grid');
  assert.ok(!css.includes('body.standard .fo-awards') && !/body\.full\s+\.dashboard/.test(css));
});
check('CSS placement and popover: the UI6 block sits between the Phase 2 chrome and the Phase 3 block, has no FFFL- marker, balanced braces; the popover gains groups, a size row and Reset', () => {
  const i2 = css.indexOf('Phase 2 page chrome'), iU = css.indexOf('UI6 Display control'), i3 = css.indexOf('Phase 3 phone navigation');
  assert.ok(i2 > 0 && i2 < iU && iU < i3);
  const block = css.slice(iU, i3);
  assert.equal(block.includes('FFFL-'), false); assert.equal(count(block, '{'), count(block, '}'));
  for (const s of ['.display-pop{display:grid;gap:14px}', '.display-seg button+button{margin-left:-1px}', '.display-size{display:grid;', '.display-size-value{', '.display-size button[aria-pressed=true]{', '.display-reset{justify-self:start;padding:0 14px}']) assert.ok(block.includes(s), s);
  assert.ok(css.includes('.display-pop{position:absolute;right:0;top:calc(100% + 8px);width:300px'), 'the Phase 2 popover rule is kept');
  for (const m of ['FFFL-04b', 'FFFL-03d', 'FFFL-03c']) assert.equal(count(css, m), 1, m);
});

// ---------------------------------------------------------------- FFFL-UI6-r regressions for F1-F4 (runs/FFFL-UI6/operator-windows-browser.txt, "Findings")
const block900 = () => { const m = css.indexOf('@media(min-width:900px){\n  html{overflow-x:clip}'); assert.ok(m > 0, 'the 900px block'); return css.slice(m, css.indexOf('\n}\n', m)); };
const cssClamp = (lo, v, hi) => Math.max(lo, Math.min(v, hi));   // CSS clamp(MIN, VAL, MAX) = max(MIN, min(VAL, MAX))
// txPin (real source, same slice as test-ui-phase3.mjs) on a small fake table: header Seed, Team, Record; two body rows. The rank header's rect width is the on-screen width; zoom is its currentCSSZoom (absent when not given).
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
check('F1 pinned Team offset: the rank width is the rect width divided by the rank header\'s currentCSSZoom (UX1: rounded to 0.01 px, not up), in the inline left and --tx-off; no zoom property, 0, NaN, negative or a non-number means 1', () => {
  const ctx = vm.createContext({ document: {} });
  vm.runInContext(between('  var TX_REGIONS', '  function txSchedule()'), ctx, { filename: 'hybrid-preview.js (table helper)' });
  const px = (o, want, why) => { const r = pinRun(ctx.txPin, o); assert.deepEqual(r.lefts, [want, want, want], why + ': left of the head and both body Team cells'); assert.equal(r.off, want, why + ': --tx-off'); };
  px({ rankWidth: 88, zoom: 2 }, '44px', 'zoom 2, rect 88 (the 200% case: the old code gave 88px, a second zoom)');
  px({ rankWidth: 66, zoom: 1.5 }, '44px', 'zoom 1.5, rect 66');
  px({ rankWidth: 55, zoom: 1.25 }, '44px', 'zoom 1.25, rect 55');
  px({ rankWidth: 88.4, zoom: 2 }, '44.2px', '44.2 CSS px (UX1: exact, not rounded up)'); px({ rankWidth: 87.2, zoom: 2 }, '43.6px', '43.6 CSS px (UX1: exact)');
  px({ rankWidth: 44, zoom: 1 }, '44px', 'zoom 1');
  px({ rankWidth: 44 }, '44px', 'currentCSSZoom absent: unchanged'); px({ rankWidth: 44.2 }, '44.2px', 'absent: UX1: exact, not rounded up'); px({ rankWidth: 88 }, '88px', 'absent is 1, not the rect divided by anything');
  for (const bad of [0, NaN, -1, -2, Infinity, -Infinity, '2', null, undefined, true, {}]) px({ rankWidth: 88, zoom: bad }, '88px', 'zoom ' + String(bad) + ' is treated as 1');
  const none = pinRun(ctx.txPin, { rankWidth: 88, zoom: 2, offsetWidth: 0 });
  assert.deepEqual([none.has, none.lefts.every(v => v === undefined)], [false, true], 'a table with no width (a hidden view) gets no offset, as before');
  const t = between('  var TX_REGIONS', '  function txSchedule()');
  assert.ok(t.includes('z = heads[rank].currentCSSZoom;') && t.includes("z = typeof z === 'number' && isFinite(z) && z > 0 ? z : 1;") && t.includes('w = Math.round(heads[rank].getBoundingClientRect().width / z * 100) / 100;'), 'the source is what was run');
  assert.ok(t.includes("r.cells[team].style.left = w + 'px'") && t.includes("table.style.setProperty('--tx-off', w + 'px')"), 'one value feeds both');
});
check('F1 size change: applyDisplay schedules one table pass (txSchedule: one animation frame, then enhanceTables(document)), so the offsets and tx-can follow a new size or width', () => {
  need();
  const r = mkRig(), { win, els, ctx, doc } = r;
  assert.equal(count(between('  function applyDisplay() {', '  function setWidth('), 'txSchedule();'), 1, 'applyDisplay calls txSchedule once');
  assert.deepEqual([r.frames.length, r.passes.length], [1, 0], 'the first applyDisplay (init) queued a frame; nothing has run yet');
  r.frame(); assert.deepEqual([r.frames.length, r.passes.length, r.passes[0] === doc], [0, 1, true], 'the frame runs one pass on the document');
  const act = { 'size +': () => els.up.click(), 'size -': () => els.down.click(), Auto: () => els.auto.click(), Reset: () => els.reset.click(), Standard: () => els.standard.click(), Full: () => els.full.click(), Wide: () => els.wide.click(),
    'setSize': () => ctx.setSize(150, false), 'setWidth': () => ctx.setWidth('full', false), 'window resize': () => win.resize(1500) };
  for (const [name, f] of Object.entries(act)) { const p = r.passes.length; f(); assert.equal(r.frames.length, 1, name + ' queued one frame'); r.frame(); assert.equal(r.passes.length, p + 1, name + ' ran one pass'); }
  els.up.click(); els.up.click(); ctx.setWidth('standard', false); win.resize(1600); win.resize(1700);
  assert.equal(r.frames.length, 1, 'several changes before the frame share one queued pass (throttled)');
  const p = r.passes.length; r.frame(); assert.equal(r.passes.length, p + 1, 'and run as one pass');
  win.resize(800); assert.equal(r.frames.length, 1, 'below 900px too (applyDisplay runs on every resize)'); r.frame();
});
check('F2 Home readout: .hybrid-shell .readout inside the 900px block sizes the font by window / size and wraps a word longer than the card; at 100% it equals the base clamp(48px,6vw,70px) for every window from 900px', () => {
  const rule = '.hybrid-shell .readout{font-size:clamp(min(48px,calc(6vw / var(--ui-zoom,1))),calc(6vw / var(--ui-zoom,1)),70px);overflow-wrap:anywhere}';
  const base = '.readout{font-size:clamp(48px,6vw,70px);';
  assert.ok(block900().includes(rule), 'the rule is inside the 900px block'); assert.equal(count(css, '.hybrid-shell .readout{'), 1);
  assert.ok(css.includes(base) && css.indexOf(rule) > css.indexOf(base), 'the base rule is kept and the new one comes after it (specificity 0,2,0 against 0,1,0, so it wins)');
  assert.equal(count(css, '.readout{'), 2, 'no other .readout rule');
  // zoom 1: min(48px,6vw) is 48px whenever 6vw >= 48px, i.e. for every window >= 800px, so max(min(48,6vw), min(6vw,70)) = max(48, min(6vw,70)) = the base clamp; checked for each window width from 900 to 8000
  const base1 = w => cssClamp(48, 6 * w / 100, 70), next = (w, z) => cssClamp(Math.min(48, 6 * w / 100 / z), 6 * w / 100 / z, 70);
  for (let w = 900; w <= 8000; w++) assert.equal(next(w, 1), base1(w), 'window ' + w);
  // zoomed: the size is the window's 6vw on screen (vw resolves unzoomed, then the shell's zoom multiplies it), so it may go below 48 CSS px; never above 70
  assert.ok(Math.abs(next(1440, 2) - 43.2) < 1e-9 && next(1440, 2) < 48, '1440 window at 200%: 43.2 CSS px (86.4 px on screen)');
  // in general max(min(48,v), min(v,70)) = min(v,70) with v = 6vw / size: the font never exceeds 70 CSS px and never exceeds the window's 6vw on screen
  for (const z of [0.9, 1, 1.2, 1.5, 2]) for (const w of [900, 1440, 1920, 3840]) { const v = 6 * w / 100 / z; assert.equal(next(w, z), Math.min(v, 70), w + '/' + z); assert.ok(next(w, z) * z <= 6 * w / 100 + 1e-9, w + '/' + z + ' on screen'); }
});
check('F3 Columns popover: .hybrid-shell .tx-pop inside the 900px block gives width min(24rem, (100vw - 24px) / size) and max-height min(70vh / size, 30rem); position, offsets and overflow stay with the base rule, which stays the first .tx-pop rule', () => {
  const rule = '.hybrid-shell .tx-pop{width:min(24rem,calc((100vw - 24px) / var(--ui-zoom,1)));max-height:min(calc(70vh / var(--ui-zoom,1)),30rem)}';
  assert.ok(block900().includes(rule), 'the rule is inside the 900px block'); assert.equal(count(css, '.hybrid-shell .tx-pop{'), 1);
  const baseRule = '.tx-pop{position:absolute;z-index:6;top:calc(100% + 4px);right:0;width:min(24rem,calc(100vw - 24px));max-height:min(70vh,30rem);overflow:auto;';
  assert.ok(css.includes(baseRule), 'the base rule is kept (it comes later in the file, so the new rule wins by specificity, 0,2,0 against 0,1,0, not by order)');
  assert.equal(/position|overflow|top:|right:|left:/.test(rule), false, 'only width and max-height are set');
  const first = [...css.matchAll(/(?:^|[\n}])\s*\.tx-pop\{([^}]*)\}/g)].map(m => m[1]);   // the way test-ui-phase4b.mjs reads rules(u4, '.tx-pop')[0]: the new rule has a prefix, so it is not a match
  assert.equal(first.length, 1); assert.ok(first[0].startsWith('position:absolute;'), 'the first .tx-pop rule is still the base one');
  // at 100% the two rules compute alike (division by 1); at any size the popover is at most 70% of the window tall and 100vw - 24px wide on screen (the size multiplies what the rule gives)
  for (const h of [400, 600, 900, 1080, 2160]) for (const z of [0.9, 1, 1.25, 1.5, 2]) {
    const maxH = Math.min(0.7 * h / z, 30 * 16); assert.ok(maxH * z <= 0.7 * h + 1e-9, 'height ' + h + '/' + z);
    if (z === 1) assert.equal(maxH, Math.min(0.7 * h, 30 * 16), 'zoom 1 as the base rule');
  }
  for (const w of [900, 1440, 3840]) for (const z of [0.9, 1, 1.5, 2]) assert.ok(Math.min(24 * 16, (w - 24) / z) * z <= w - 24 + 1e-9, 'width ' + w + '/' + z);
});
check('F4 Full grids: the minimums are divided by the size, so Full has as many tracks at 150% and 200% as at 100% (the old rules lost tracks as the size grew)', () => {
  const b = block900();
  assert.ok(b.includes('body.full .phase-grid{grid-template-columns:repeat(auto-fill,minmax(min(100%,calc(600px / var(--ui-zoom,1))),1fr))}'), 'phase-grid, inside the 900px block');
  const i = css.indexOf('@media(min-width:1151px){\n  body.full .fo-awards{');
  assert.ok(i > css.indexOf('UI6 Display control') && i > css.indexOf(b) && css.slice(i, css.indexOf('\n}\n', i)).includes('body.full .fo-awards{grid-template-columns:repeat(auto-fill,minmax(min(calc(245px / var(--ui-zoom,1)),100%),1fr))}'), 'fo-awards, in the 1151px block');
  assert.equal(count(css, 'body.full .fo-awards{'), 1); assert.equal(count(css, 'body.full .phase-grid{'), 1);
  // tracks = floor(track area / minimum), gaps ignored; the shell is (window - 40px) / size CSS px wide (the --ui-zoom custom property is set on body at every width, 1 below 900px, so the 1151px rule resolves it too)
  const tracks = (w, z, min, dividedBySize) => Math.floor(((w - 40) / z) / (dividedBySize ? min / z : min) + 1e-9);
  for (const w of [1440, 1920, 2560, 3840]) for (const [min, name] of [[600, 'Home'], [245, 'League awards']]) for (const z of [0.9, 1, 1.5, 1.75, 2]) {
    assert.equal(tracks(w, z, min, true), tracks(w, 1, min, true), name + ' ' + w + ' at ' + z * 100 + '%: same tracks as at 100%');
    if (z >= 1) assert.ok(tracks(w, z, min, true) >= tracks(w, z, min, false), name + ' ' + w + ' at ' + z * 100 + '%: never fewer than the old rule (below 100% the old rule had more, the new one keeps the 100% count)');
  }
  assert.deepEqual([tracks(1440, 1.5, 600, false), tracks(1440, 2, 600, false), tracks(1440, 1.5, 245, false), tracks(1440, 2, 245, false)], [1, 1, 3, 2], 'the old rules reproduce the operator\'s Full counts at 1440 (Home 1, 1; League awards 3, 2)');
  assert.deepEqual([tracks(1440, 1.5, 600, true), tracks(1440, 2, 600, true), tracks(1440, 1.5, 245, true), tracks(1440, 2, 245, true)], [2, 2, 5, 5], 'the new rules: 2 and 5 at every size');
});

// ---------------------------------------------------------------- 17 frozen files
check('classic.html and every frozen file are byte-identical to the baseline (sha256 from runs/FFFL-UI6/evidence/T1-baseline-frozen-sha256-1.txt); no new hybrid script', () => {
  const H = {
    /* FFFL-UI10b: classic.html is a redirect now; the original's bytes (same sha256) are the fixture */ 'scripts/fixtures/classic-original.html': '0f1e2739e181be732ff3d952a9cce5fcf8c03d15694abac4f517a1c569ef8bee', 'app.js': '57c056d154a93b021c8f993fb9fa9f0c6dd47f79ee3f0a3b71b96f1587360933',
    'style.css': '1cc83ebde94fb9628da7ffa906626f9ba0e72dea87bafcff2019c2a7032bec53', /* T1 re-pins metric-help.js (old pin df0efa62) */ 'metric-help.js': '13af2e0af0ab50f2a25a340525beca765af6ccb276a5fc2de5a466dd97247ab1',
    'front-office.css': '1e5a5d118656f15c9191f36e043d27d05eb1411a488460feb08bd9fb73c51c85', /* UI9a re-pins front-office, odds-tracker, league, data and managers (old pins 47eb7267, 6a042005, 78f64e06, 80419aba, 633b5d02); T1 re-pins front-office.js (old pin 7d30766f) */ 'front-office.js': 'fe1ec21559273b99f4473e0337696d3dab159d16ffda3c39f3b32706191e9c15',
    'engine.js': 'dd4f3641772eebaf10b66c24b991b0456ea6f7eae72243dda738ff9b3cd75049', 'espn-overlay.js': 'd3ae3b1dc4345852d798d2f0a187f14cbbecf8eb43b930c6eb0982d3ae6c9c01',   // card 44 re-pin (old pin ac40297e); card 45 re-pin (old pin 8a300547)
    'sim-worker.js': '07154ac148abef77823b560b5c7f9d7378aedf967ae54c38f7fc3470f7743225', 'odds-history.js': '81dfaa23cd29135052c1fdee94e36582190cb88f2486b7a23d36cf40fa33f485',
    'odds-tracker.js': '5b1e56d089e9269f0f50bc68e6af3d75a6f13784e35ad59703a98e4f9be9ba20', 'hybrid-league.js': '33ae01384e973a6236719c25b419e45585077473199c8435e7bc584a9968aa39',   // UI8c re-pins front-office, odds-tracker, league, scenario, impact, data and managers (old pins 4b063e8d, b730d92e, bdcd9477, 12c9701d, 4f3dad1a, 70818461, b9705c71). UI8b 3, 4 re-pin league, scenario, impact, data and managers (old pins eae0086f, 0ec25c92, 8ee9e7c9, bef4d9fa, 20f68077); card 44 re-pins (old pins 1088531c, 0e749760)
    'hybrid-scenario.js': '08eda7f072952691fb0cf675aed82cdbcfe1fd51eeedeb84cd189d2a31b2aa7d', 'hybrid-impact.js': 'ede06b4d266e323e4636bb6466cf9c14f59e64c63bec10a4d3cf8d3b1ff36947',   // card 44 re-pins (old pins ef606718, feb1693f)
    /* FFFL-UI10b re-pins hybrid-data.js and hybrid-frontoffice.js (old pins 4003bd6d, 8a640c27) and README.md (old pin 9bdb974d) */
    'hybrid-data.js': '155297834576616e643cb839f7f35762d97bc9ec4609cd1a82b429d64c95943e', 'hybrid-frontoffice.js': 'f98faffcec516757966780c710895c86a918d4187ee70b550038a7addc5a11b6',
    'hybrid-managers.js': '0880ebcfe98337a09b876d7431aab234e7e0d7633f60f64948adb5ca78f4c1ae'   // card 44 re-pin (old pin 62f9af29)
  };
  for (const [f, h] of Object.entries(H)) assert.equal(sha256(readBuf(f)), h, f);
  assert.equal(Object.keys(H).length, 17);
  if (fs.existsSync(path.join(app, 'README.md'))) assert.equal(sha256(readBuf('README.md')), 'ee057227ba56e5ec061a3c9aa9603ba9c8d507ab861c5fd24ef3a2663835f852', 'README.md');
  assert.deepEqual(fs.readdirSync(app).filter(f => /^hybrid-.*\.js$/.test(f)).sort(), ['hybrid-data.js', 'hybrid-frontoffice.js', 'hybrid-impact.js', 'hybrid-league.js', 'hybrid-managers.js', 'hybrid-playout.js', 'hybrid-preview.js', 'hybrid-scenario.js']);
});

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) { console.log('FAILED'); process.exitCode = 1; } else console.log('ALL PASS');
