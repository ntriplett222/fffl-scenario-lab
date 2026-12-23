// FFFL-UI4b host test: UI handoff Phase 4, part b (the shared table component's Columns menu, hidden empty columns and column reordering).
// The helper source of hybrid-preview.js (enhanceTables and everything it calls, wireTables included, plus the Phase 3 sheet: var sh, openSheet, closeSheet, buildSheet) runs in a vm
// against a small fake DOM modelled on the browser: parent/sibling/move semantics, a selector engine for the selectors the helper uses, bubbling and capturing events, focus, a fake
// localStorage, and a queue standing in for requestAnimationFrame. Like a MutationObserver on the page containers, only mutations of nodes attached to the document body are counted
// and reported (a detached clone is invisible). Source checks cover what a vm cannot see (the one helper and class family, the CSS, the frozen files).
// Run from app/:  node scripts/test-ui-phase4b.mjs
// Node built-ins only. One PASS line per check; exit code 1 on any failure.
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

let failed = 0, passed = 0;
function check(name, fn) {
  try { fn(); passed++; console.log('PASS ' + name); }
  catch (e) { failed++; console.log('FAIL ' + name + ': ' + (e && e.message ? e.message.split('\n')[0] : e)); }
}

const js = read('hybrid-preview.js'), css = resolveTokens(read('hybrid-preview.css'));
const EM = '—', DOT = '·';
const between = (a, b) => { const i = js.indexOf(a); assert.ok(i >= 0, 'found ' + a); const j = js.indexOf(b, i); assert.ok(j > i, 'found ' + b); return js.slice(i, j); };
const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const rules = (src, sel) => [...src.matchAll(new RegExp('(?:^|[\\n}])\\s*' + esc(sel) + '\\{([^}]*)\\}', 'g'))].map(m => m[1]);
const decls = body => Object.fromEntries(body.split(';').map(s => s.trim()).filter(Boolean).map(s => { const i = s.indexOf(':'); return [s.slice(0, i), s.slice(i + 1)]; }));

// The code that runs in the vm: DOM helpers, storage helpers, the Phase 3 sheet (var sh ... buildSheet) and the whole table component.
const HELPERS = js.slice(js.indexOf('  function $(id)'), js.indexOf('  function a(label, href, cls)'));
const STORE = between('  function safeGet(key)', '  // Skip saving until');
const SHEET = between('  var sh = { root: null', '  // Rows. A link row');
const TX_ALL = between('  var TX_REGIONS', 'function init()');

// ---------------------------------------------------------------- fake DOM
class FakeEvent {
  constructor(type, init) { Object.assign(this, init || {}); this.type = type; this.bubbles = !!(init && init.bubbles); this.target = null; this.prevented = false; }
  preventDefault() { this.prevented = true; }
}
function matchCompound(n, s) {
  if (n.nodeType !== 1) return false;
  let neg = false;
  if (s.endsWith(':not(:disabled)')) { neg = true; s = s.slice(0, -':not(:disabled)'.length); }
  const m = /^([a-z][a-z0-9]*)?((?:[#.][\w-]+|\[[\w-]+(?:="[^"]*")?\])*)$/i.exec(s);
  if (!m) throw new Error('unsupported selector: ' + s);
  if (m[1] && n.tag !== m[1].toLowerCase()) return false;
  const re = /[#.][\w-]+|\[([\w-]+)(?:="([^"]*)")?\]/g;
  let t;
  while ((t = re.exec(m[2]))) {
    if (t[0][0] === '#') { if (n.id !== t[0].slice(1)) return false; }
    else if (t[0][0] === '.') { if (!n.cls.has(t[0].slice(1))) return false; }
    else { const v = n.getAttribute(t[1]); if (v === null || (t[2] !== undefined && v !== t[2])) return false; }
  }
  return !(neg && n.disabled);
}
function matchesSel(n, sel) {
  return sel.split(',').some(part => {
    const chain = part.trim().split(/\s+/);
    if (!matchCompound(n, chain[chain.length - 1])) return false;
    let p = n.parentNode, i = chain.length - 2;
    while (i >= 0) {
      while (p && !matchCompound(p, chain[i])) p = p.parentNode;
      if (!p) return false;
      p = p.parentNode; i--;
    }
    return true;
  });
}
function dispatch(target, ev) {
  ev.target = target;
  const path = [];
  for (let n = target; n; n = n.parentNode) path.push(n);
  for (let i = path.length - 1; i >= 0; i--) ((path[i].listeners || {})[ev.type] || []).slice().forEach(l => { if (l.capture) l.fn(ev); });
  for (let i = 0; i < path.length; i++) {
    if (i > 0 && !ev.bubbles) break;
    ((path[i].listeners || {})[ev.type] || []).slice().forEach(l => { if (!l.capture) l.fn(ev); });
  }
}
class Base {
  get nextSibling() { const p = this.parentNode; if (!p) return null; return p.kids[p.kids.indexOf(this) + 1] || null; }
  get previousSibling() { const p = this.parentNode; if (!p) return null; return p.kids[p.kids.indexOf(this) - 1] || null; }
  get previousElementSibling() { let n = this.previousSibling; while (n && n.nodeType !== 1) n = n.previousSibling; return n; }
  get nextElementSibling() { let n = this.nextSibling; while (n && n.nodeType !== 1) n = n.nextSibling; return n; }
}
class Txt extends Base {
  constructor(doc, t) { super(); this.nodeType = 3; this.doc = doc; this.parentNode = null; this.data = String(t); }
  get textContent() { return this.data; }
  set textContent(v) { this.data = String(v); }
  cloneNode() { return new Txt(this.doc, this.data); }
}
const CELLS = new Set(['td', 'th']);
class El extends Base {
  constructor(doc, tag) {
    super();
    this.doc = doc; this.tag = tag.toLowerCase(); this.tagName = tag.toUpperCase(); this.nodeType = 1; this.kids = []; this.parentNode = null; this.attrs = {}; this.cls = new Set();
    this.listeners = {}; this.hidden = false; this.rendered = true; this.colSpan = 1; this.type = ''; this.disabled = false; this.checked = false; this._value = ''; this.width = 0; this.left = 0;
    this.offsetWidth = 600; this.scrollWidth = 800; this.clientWidth = 390; this.scrollLeft = 0; this.scrollTop = 0; this.tabIndex = 0; this.props = {};
    this.style = { left: '', setProperty: (k, v) => { this.props[k] = v; }, removeProperty: k => { delete this.props[k]; } };
  }
  get id() { return this.attrs.id || ''; }
  set id(v) { this.attrs.id = String(v); }
  get className() { return [...this.cls].join(' '); }
  set className(v) { this.cls = new Set(String(v).split(/\s+/).filter(Boolean)); }
  get classList() {
    const n = this;
    return {
      add: (...c) => c.forEach(x => n.cls.add(x)), remove: (...c) => c.forEach(x => n.cls.delete(x)), contains: c => n.cls.has(c), names: () => [...n.cls].sort(),
      toggle(c, f) { const on = f === undefined ? !n.cls.has(c) : !!f; if (on) n.cls.add(c); else n.cls.delete(c); return on; }
    };
  }
  getAttribute(k) { if (k === 'class') return this.cls.size ? this.className : null; return Object.prototype.hasOwnProperty.call(this.attrs, k) ? this.attrs[k] : null; }
  setAttribute(k, v) { if (k === 'class') this.className = v; else this.attrs[k] = String(v); }
  removeAttribute(k) { if (k === 'class') this.cls = new Set(); else delete this.attrs[k]; }
  hasAttribute(k) { return this.getAttribute(k) !== null; }
  get childNodes() { return this.kids; }
  get children() { return this.kids.filter(k => k.nodeType === 1); }
  get firstChild() { return this.kids[0] || null; }
  get isConnected() { for (let p = this; p; p = p.parentNode) if (p === this.doc.body) return true; return false; }
  // Only a mutation inside the fake document (under its body) is counted and reported to the observers, like a MutationObserver on the page containers.
  _mut() { let p = this; while (p && p !== this.doc.body) p = p.parentNode; if (p) { this.doc.mutations++; this.doc.notify(); } }
  _detach(c) { const i = this.kids.indexOf(c); if (i >= 0) this.kids.splice(i, 1); c.parentNode = null; }
  appendChild(c) { if (c.parentNode) c.parentNode._detach(c); c.parentNode = this; this.kids.push(c); this._mut(); return c; }
  insertBefore(c, ref) {
    if (c.parentNode) c.parentNode._detach(c);
    c.parentNode = this;
    const i = ref ? this.kids.indexOf(ref) : -1;
    if (i < 0) this.kids.push(c); else this.kids.splice(i, 0, c);
    this._mut();
    return c;
  }
  removeChild(c) { this._detach(c); this._mut(); return c; }
  get textContent() { return this.kids.map(k => k.textContent).join(''); }
  set textContent(v) {
    this.kids.forEach(k => { k.parentNode = null; });
    this.kids = [];
    if (String(v) !== '') { const t = new Txt(this.doc, v); t.parentNode = this; this.kids.push(t); }
    this._mut();
  }
  cloneNode(deep) {
    const c = new El(this.doc, this.tag);
    c.attrs = { ...this.attrs }; c.cls = new Set(this.cls);
    if (deep) this.kids.forEach(k => { const d = k.cloneNode(true); d.parentNode = c; c.kids.push(d); });
    return c;
  }
  contains(x) { for (let p = x; p; p = p.parentNode) if (p === this) return true; return false; }
  get value() { return this._value; }
  set value(v) { if (this.tag === 'select') { v = String(v); this._value = this.kids.some(o => o.tag === 'option' && o.attrs.value === v) ? v : ''; } else this._value = String(v); }
  get selectedOptions() { return this.kids.filter(o => o.tag === 'option' && o.attrs.value === this._value); }
  descendants() { return this.kids.flatMap(k => k.nodeType === 1 ? [k, ...k.descendants()] : []); }
  querySelectorAll(sel) { return this.descendants().filter(n => matchesSel(n, sel)); }
  querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
  closest(sel) { for (let n = this; n && n.nodeType === 1; n = n.parentNode) if (matchesSel(n, sel)) return n; return null; }
  get tHead() { return this.kids.find(k => k.tag === 'thead') || null; }
  get tBodies() { return this.kids.filter(k => k.tag === 'tbody'); }
  get caption() { return this.kids.find(k => k.tag === 'caption') || null; }
  get rows() { return this.tag === 'table' ? this.kids.filter(k => ['thead', 'tbody', 'tfoot'].includes(k.tag)).flatMap(s => s.kids.filter(r => r.tag === 'tr')) : this.kids.filter(r => r.tag === 'tr'); }
  get cells() { return this.kids.filter(k => CELLS.has(k.tag)); }
  addEventListener(type, fn, capture) { (this.listeners[type] = this.listeners[type] || []).push({ fn, capture: capture === true }); }
  dispatchEvent(ev) { dispatch(this, ev); return true; }
  click() { dispatch(this, new FakeEvent('click', { bubbles: true })); }
  focus() { this.doc.activeElement = this; }
  getClientRects() { for (let n = this; n && n.nodeType === 1; n = n.parentNode) if (n.rendered === false) return []; return [{}]; }
  getBoundingClientRect() { return { left: this.left, width: this.width }; }
}
function makeDoc() {
  const doc = { nodeType: 9, parentNode: null, mutations: 0, observers: [], listeners: {}, activeElement: null };
  doc.notify = () => doc.observers.forEach(f => f());
  doc.createElement = t => new El(doc, t);
  doc.createTextNode = t => new Txt(doc, t);
  doc.body = new El(doc, 'body');
  doc.body.parentNode = doc;
  doc.documentElement = new El(doc, 'html');
  doc.kids = [doc.body];
  doc.addEventListener = (type, fn, capture) => { (doc.listeners[type] = doc.listeners[type] || []).push({ fn, capture: capture === true }); };
  doc.getElementById = id => doc.body.descendants().find(n => n.id === id) || null;
  doc.querySelectorAll = sel => doc.body.querySelectorAll(sel);
  doc.querySelector = sel => doc.body.querySelector(sel);
  return doc;
}
function makeStorage(seed = {}) {
  const m = new Map(Object.entries(seed));
  const s = {
    map: m, writes: [], removes: [], blocked: false,
    getItem(k) { if (s.blocked) throw new Error('storage blocked'); return m.has(k) ? m.get(k) : null; },
    setItem(k, v) { if (s.blocked) throw new Error('storage blocked'); m.set(k, String(v)); s.writes.push(k); },
    removeItem(k) { if (s.blocked) throw new Error('storage blocked'); m.delete(k); s.removes.push(k); },
    key(i) { if (s.blocked) throw new Error('storage blocked'); const ks = [...m.keys()]; return i < ks.length ? ks[i] : null; }
  };
  Object.defineProperty(s, 'length', { get() { if (s.blocked) throw new Error('storage blocked'); return m.size; } });
  return s;
}
const mkEl = (doc, tag, cls, text) => { const n = doc.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };

// ---------------------------------------------------------------- the rig: the real helper and the real sheet in a vm context
function mkRig(o = {}) {
  const doc = makeDoc(), store = makeStorage(o.seed || {}), queue = [], st = { standings: null }, ui = { team: null }, rig = { narrow: !!o.narrow };
  store.blocked = !!o.blocked;
  const win = {
    listeners: {}, addEventListener(t, f) { (this.listeners[t] = this.listeners[t] || []).push(f); },
    matchMedia: q => ({ matches: /max-width:899px/.test(q) ? rig.narrow : /min-width:900px/.test(q) ? !rig.narrow : false, addEventListener() {} })
  };
  const ctx = vm.createContext({
    document: doc, window: win, localStorage: store, Event: FakeEvent, st, ui,
    requestAnimationFrame: f => { queue.push(f); return queue.length; },
    MutationObserver: class { constructor(cb) { doc.observers.push(cb); } observe() {} }
  });
  const hosts = {};
  [['home-view', 'div'], ['trends-page', 'section'], ['ported-page', 'section'], ['fo-page', 'section']].forEach(([id, tag]) => { const h = mkEl(doc, tag); h.id = id; doc.body.appendChild(h); hosts[id] = h; });
  const pageUpdates = mkEl(doc, 'div', 'ported-view'); pageUpdates.id = 'page-updates';
  const updBody = mkEl(doc, 'div', 'ported-body view'); updBody.id = 'updates';
  pageUpdates.appendChild(updBody);
  hosts['ported-page'].appendChild(pageUpdates);
  vm.runInContext(HELPERS + '\n' + STORE + '\n' + SHEET + '\n' + TX_ALL, ctx, { filename: 'hybrid-preview.js (UI4b slices)' });
  ctx.buildSheet();
  ctx.wireTables();
  const flush = (limit = 40) => {
    let n = 0;
    while (queue.length) { if (++n > limit) throw new Error('the table pass did not settle in ' + limit + ' passes'); queue.splice(0).forEach(f => f()); }
    return n;
  };
  return Object.assign(rig, { ctx, doc, win, store, hosts, st, ui, pageUpdates, updBody, flush });
}
function fillCell(td, spec) {
  const doc = td.doc;
  if (spec !== null && typeof spec === 'object') {
    td.textContent = spec.text == null ? '' : spec.text;
    if (spec.chip) td.appendChild(mkEl(doc, 'span', 'pv-chip', spec.chip));
  } else td.textContent = spec;
}
function mkBody(doc, rows, o = {}) {
  const tb = mkEl(doc, 'tbody');
  rows.forEach(r => {
    const tr = mkEl(doc, 'tr');
    r.forEach((c, i) => {
      const td = mkEl(doc, o.rowHeader && i === 0 ? 'th' : 'td');
      if (o.rowHeader && i === 0) td.setAttribute('scope', 'row');
      fillCell(td, c);
      tr.appendChild(td);
    });
    tb.appendChild(tr);
  });
  return tb;
}
function mkTable(doc, heads, rows, o = {}) {
  const t = mkEl(doc, 'table', o.tableClass || '');
  const thead = mkEl(doc, 'thead'), hr = mkEl(doc, 'tr');
  heads.forEach(h => {
    const th = mkEl(doc, 'th'); th.setAttribute('scope', 'col');
    if (h && typeof h === 'object') { th.textContent = h.text; th.appendChild(mkEl(doc, 'span', 'mh-info', '?')); } else th.textContent = h;
    hr.appendChild(th);
  });
  thead.appendChild(hr); t.appendChild(thead); t.appendChild(mkBody(doc, rows, o));
  return t;
}
function mkRegion(doc, parent, table, o = {}) {
  const r = mkEl(doc, 'div', o.regionClass || 'table-region');
  if (o.label) { r.setAttribute('role', 'region'); r.setAttribute('aria-label', o.label); }
  r.scrollWidth = o.scrollWidth == null ? 800 : o.scrollWidth;
  r.clientWidth = o.clientWidth == null ? 390 : o.clientWidth;
  r.appendChild(table);
  parent.appendChild(r);
  return r;
}
function fixture(rig, s) {
  const host = rig.hosts[s.host || 'ported-page'];
  let view = host;
  if (s.view) {
    view = rig.doc.getElementById(s.view);
    if (!view) { view = mkEl(rig.doc, 'div', s.viewClass || 'ported-view'); view.id = s.view; host.appendChild(view); }
  }
  const table = mkTable(rig.doc, s.heads, s.rows, s);
  const region = mkRegion(rig.doc, s.parent || view, table, s);
  return { view, region, table };
}
const headCells = t => t.tHead.rows[0].cells;
const dataRows = t => t.tBodies.flatMap(b => b.rows).filter(r => r.cells.length === headCells(t).length);
const colText = (t, i = 0) => dataRows(t).map(r => r.cells[i].textContent);
const rowTexts = t => dataRows(t).map(r => r.cells.map(c => c.textContent));
const ariaOf = t => headCells(t).map(c => c.getAttribute('aria-sort'));
const hdr = th => { const b = th.querySelector('.tx-sort'); return b ? b.textContent : th.textContent; };
const order = t => headCells(t).map(hdr);
const btnOf = (t, i) => headCells(t)[i].querySelector('.tx-sort');
const thBy = (t, text) => headCells(t).find(c => hdr(c) === text);
const barOf = region => { const b = region.previousElementSibling; return b && b.classList.contains('tx-bar') ? b : null; };
const resetOf = region => barOf(region).querySelector('.tx-reset');
const colsBtn = region => barOf(region).querySelector('.tx-cols');
const popOf = region => barOf(region).querySelector('.tx-pop');
// UX1: the notes line above the table is gone; the hint of an auto-hidden column is the note of its txInfo model, shown in its Columns menu row (test-ui-ux1.mjs checks the menu row itself).
const hintTexts = rig => Array.from(rig.ctx.txInfo['standings:Roster'].cols.filter(c => c.note).map(c => c.h + ': ' + c.note)); // host-realm Array: the vm-realm result fails node:assert/strict deepEqual on the prototype
const press = (rig, b) => { b.click(); return rig.flush(); };
const tick = rig => { rig.doc.notify(); return rig.flush(); };
const fire = (rig, type, init, target) => { (target || rig.doc.activeElement || rig.doc.body).dispatchEvent(new FakeEvent(type, { bubbles: true, ...init })); rig.flush(); };
// Every column is hidden on its header and on every cell, or on none of them; returns the hidden header texts in column order.
const hiddenCols = t => headCells(t).map((th, k) => {
  const f = [th, ...dataRows(t).map(r => r.cells[k])].map(c => c.classList.contains('tx-col-hidden'));
  assert.ok(f.every(x => x === f[0]), 'column ' + k + ' (' + hdr(th) + ') is hidden on its header and every cell, or on none');
  return f[0] ? hdr(th) : null;
}).filter(Boolean);
// The menu: the popover body at 900 px and wider, the sheet's list below.
function openMenu(rig, region) { colsBtn(region).click(); rig.flush(); return rig.narrow ? rig.ctx.sh.list : popOf(region).querySelector('.tx-menu-body'); }
const menuRows = box => box.querySelectorAll('.tx-menu-row');
const menuRow = (box, h) => menuRows(box).find(r => r.querySelector('label').textContent === h);
const ctl = (box, h, c) => menuRow(box, h).querySelector('[data-tx-ctl="' + c + '"]');
function toggle(rig, box, h, on) { const cb = ctl(box, h, 'box'); cb.focus(); cb.checked = on; cb.dispatchEvent(new FakeEvent('change', { bubbles: true })); rig.flush(); }
function move(rig, box, h, dir) { const b = ctl(box, h, dir); b.focus(); b.click(); rig.flush(); }
const dt = () => ({ effectAllowed: '', dropEffect: '', data: {}, setData(k, v) { this.data[k] = v; } });
// A drag as a browser delivers it: dragstart on the source, dragover and drop on the target, then dragend on the source (also after a drop that was refused).
function dragOnto(rig, fromTh, toTh, clientX, end = true) {
  const d = dt();
  fromTh.dispatchEvent(new FakeEvent('dragstart', { bubbles: true, dataTransfer: d }));
  const over = new FakeEvent('dragover', { bubbles: true, dataTransfer: d });
  toTh.dispatchEvent(over);
  toTh.dispatchEvent(new FakeEvent('drop', { bubbles: true, clientX, dataTransfer: d }));
  if (end) fromTh.dispatchEvent(new FakeEvent('dragend', { bubbles: true }));
  rig.flush();
  return { d, over };
}

// ---------------------------------------------------------------- fixture C: a table with every kind of column
const C_HEADS = ['Team', 'Score', 'Status', 'ESPN', 'Region', 'Games', 'Partial', { text: 'Odds' }];
const C_DEF = ['Team', 'Score', 'Status', 'ESPN', 'Region', 'Games', 'Partial', 'Odds'];
const C_ROWS = [
  ['Alpha', '10', 'Active', EM, 'East', '7', 'Active', '5%'],
  ['Bravo', '20', 'Active', '', 'West', '7', EM, '6%'],
  ['Charlie', '30', 'Active', EM, 'East', '7', 'Active', '7%'],
  ['Delta', '40', 'Active', EM, 'West', '7', 'Active', '8%']
];
const KEY_C = 'fffl-table-v1:standings:Roster';
const permRows = perm => C_ROWS.map(r => perm.map(i => r[i]));
function cRig(o = {}) {
  const rig = mkRig(o);
  const fx = fixture(rig, { view: 'page-standings', heads: C_HEADS, rows: C_ROWS, label: 'Roster' });
  rig.flush();
  return { rig, ...fx };
}
// Sort by Score, hide Region, show Status (menu), then drag Odds before Score: the four kinds of saved state.
function stateActions(rig, region, t) {
  press(rig, btnOf(t, 1));
  const box = openMenu(rig, region);
  toggle(rig, box, 'Region', false);
  toggle(rig, box, 'Status', true);
  const score = headCells(t)[1];
  score.left = 100; score.width = 80;
  dragOnto(rig, thBy(t, 'Odds'), score, 110);
}
const C_STATE = { sort: { col: 'Score', dir: 'best' }, hidden: ['Region'], shown: ['Status'], order: ['Odds', 'Score', 'Status', 'ESPN', 'Region', 'Games', 'Partial'] };

// ================================================================ 1 auto-hide
check('auto-hide (vm): a column starts hidden when every body cell is empty or "—" (ESPN) or holds the same text (Status), on its header and every cell, and stays in the DOM; numeric, mixed and team columns stay; nothing is written, Reset table is hidden, the toolbar is shown', () => {
  const { rig, region, table: t } = cRig();
  assert.deepEqual(order(t), C_DEF);
  assert.deepEqual(hiddenCols(t), ['Status', 'ESPN']);
  assert.ok(dataRows(t).every(r => r.cells.length === 8), 'no cell is removed');
  assert.equal(rig.store.writes.length, 0, 'auto-hiding is not a saved choice');
  assert.equal(resetOf(region).hidden, true, 'auto-hidden columns are the default, not a difference');
  assert.equal(barOf(region).hidden, false, 'the toolbar holds the Columns button');
  assert.equal(colsBtn(region).hidden, false);
  assert.ok(colText(t, 5).every(s => s === '7'), 'Games: the same number in every row is a numeric column and stays');
  assert.deepEqual(colText(t, 6), ['Active', EM, 'Active', 'Active'], 'Partial: blank and text mixed stays');
});
check('auto-hide exemptions (vm): fewer than two rows, a locked leading column, the Team column, the first column of a table without Team, and a sorted column are never auto-hidden', () => {
  const rig = mkRig();
  const one = fixture(rig, { view: 'page-standings', label: 'One row', heads: ['Team', 'Status', 'ESPN'], rows: [['Alpha', 'Active', EM]] });
  const pin = fixture(rig, { view: 'page-results', label: 'Pinned', heads: ['Opp', 'Team', 'Status'], rows: [['Same', 'Alpha', 'Active'], ['Same', 'Alpha', 'Active']] });
  const lead = fixture(rig, { view: 'page-schedule', label: 'Lead', heads: ['Week', 'Notes', 'Result'], rows: [[EM, 'x', EM], [EM, 'y', EM]] });
  rig.flush();
  assert.deepEqual(hiddenCols(one.table), [], 'one row: nothing can be said to repeat');
  assert.deepEqual(hiddenCols(pin.table), ['Status'], 'the pinned Opp column and the Team column hold one value each and stay');
  assert.deepEqual(hiddenCols(lead.table), ['Result'], 'the first column of a table without Team is blank and stays; Result goes');
  const c = cRig();
  press(c.rig, btnOf(c.table, 2));   // sort by Status: the sorted column is not auto-hidden
  assert.deepEqual(hiddenCols(c.table), ['ESPN']);
  assert.deepEqual(hintTexts(c.rig), ['ESPN: No data yet'], 'Status has no hint while it is sorted');
  assert.equal(thBy(c.table, 'Status').getAttribute('aria-sort'), 'ascending');
  press(c.rig, btnOf(c.table, 2)); press(c.rig, btnOf(c.table, 2));   // reversed, then the default order again
  assert.deepEqual(hiddenCols(c.table), ['Status', 'ESPN'], 'back at the default order the column is auto-hidden again');
  assert.equal(c.rig.store.map.has(KEY_C), false);
});
check('auto-hide comes back by itself (vm): a column that gets data, or different text, is shown again and its note goes; when the data goes it is hidden again; nothing is written', () => {
  const { rig, region, table: t } = cRig();
  const rows = dataRows(t);
  rows[1].cells[3].textContent = 'x';   // ESPN gets a value in one row
  rig.flush();
  assert.deepEqual(hiddenCols(t), ['Status']);
  assert.deepEqual(hintTexts(rig), ['Status: Active in every row']);
  rows[1].cells[3].textContent = '';
  rig.flush();
  assert.deepEqual(hiddenCols(t), ['Status', 'ESPN']);
  rows[2].cells[2].textContent = 'Out';   // Status is no longer one value
  rig.flush();
  assert.deepEqual(hiddenCols(t), ['ESPN']);
  assert.deepEqual(hintTexts(rig), ['ESPN: No data yet']);
  rows[2].cells[2].textContent = 'Active';
  rig.flush();
  assert.deepEqual(hiddenCols(t), ['Status', 'ESPN']);
  assert.equal(rig.store.writes.length, 0);
});
check('hints (vm, UX1): nothing is built above the table for an auto-hidden column (no notes line, no Show button); its Columns menu row carries a muted hint, "<value> in every row" or "No data yet", tied to its checkbox; ticking the box shows the column, drops its hint and saves the choice', () => {
  const { rig, region, table: t } = cRig();
  assert.equal(barOf(region).querySelector('.tx-notes'), null); assert.equal(barOf(region).querySelector('.tx-show'), null);
  assert.equal(rig.doc.querySelector('.tx-show'), null);
  assert.deepEqual(hintTexts(rig), ['Status: Active in every row', 'ESPN: No data yet']);
  const box = openMenu(rig, region);
  for (const [h, text] of [['Status', 'Active in every row'], ['ESPN', 'No data yet']]) {
    const row = menuRow(box, h), cb = ctl(box, h, 'box'), note = row.querySelector('.tx-menu-note');
    assert.equal(note.textContent, text, h + ': the hint'); assert.equal(cb.getAttribute('aria-describedby'), note.id, h + ': described by its hint');
    assert.equal(cb.checked, false, h + ': unticked');
  }
  assert.equal(menuRow(box, 'Region').querySelector('.tx-menu-note'), null, 'a column that is shown has no hint');
  assert.equal(ctl(box, 'Region', 'box').getAttribute('aria-describedby'), null);
  toggle(rig, box, 'Status', true);
  assert.deepEqual(hiddenCols(t), ['ESPN']);
  assert.deepEqual(hintTexts(rig), ['ESPN: No data yet']);
  assert.equal(menuRow(box, 'Status').querySelector('.tx-menu-note'), null, 'the open menu refreshed: no hint for a column the user chose');
  assert.equal(menuRow(box, 'ESPN').querySelector('.tx-menu-note').textContent, 'No data yet');
  assert.equal(rig.store.map.get(KEY_C), '{"shown":["Status"]}');
  assert.equal(resetOf(region).hidden, false, 'a shown auto-hidden column is a difference from the default');
  toggle(rig, box, 'ESPN', true);
  assert.deepEqual(hiddenCols(t), []); assert.deepEqual(hintTexts(rig), []);
  assert.equal(rig.store.map.get(KEY_C), '{"shown":["Status","ESPN"]}');
  assert.equal(barOf(region).querySelector('.tx-notes'), null);
});
check('user choice wins (vm): a hidden column with data stays hidden, a shown empty column stays shown, whatever the data does; a choice equal to what the table does by itself is not stored', () => {
  const { rig, region, table: t } = cRig();
  const box = openMenu(rig, region), rows = dataRows(t);
  toggle(rig, box, 'Region', false);
  assert.deepEqual(hiddenCols(t), ['Status', 'ESPN', 'Region']);
  assert.equal(rig.store.map.get(KEY_C), '{"hidden":["Region"]}');
  assert.equal(hintTexts(rig).length, 2, 'a column the user hid has no hint: the user knows');
  rows[0].cells[4].textContent = 'North'; rig.flush();
  assert.ok(hiddenCols(t).includes('Region'), 'new data does not bring a user-hidden column back');
  toggle(rig, box, 'Status', true);
  assert.equal(rig.store.map.get(KEY_C), '{"hidden":["Region"],"shown":["Status"]}');
  rows[1].cells[2].textContent = 'Out'; rig.flush();
  rows[1].cells[2].textContent = 'Active'; rig.flush();
  assert.deepEqual(hiddenCols(t), ['ESPN', 'Region'], 'the user showed Status: it stays although it repeats one value again');
  toggle(rig, box, 'Status', false);
  assert.equal(rig.store.map.get(KEY_C), '{"hidden":["Region"]}', 'hiding it again is what the table does itself: not stored');
  toggle(rig, box, 'Region', true);
  assert.equal(rig.store.map.has(KEY_C), false, 'showing a column that has data is the default: the key goes');
  assert.ok(rig.store.removes.includes(KEY_C));
  toggle(rig, box, 'ESPN', true);
  assert.equal(rig.store.map.get(KEY_C), '{"shown":["ESPN"]}');
  assert.deepEqual(hiddenCols(t), ['Status'], 'ESPN is empty and shown by the user');
});

// ================================================================ 2 the menu
check('menu markup (vm): the Columns button, the popover dialog, a checkbox per column (header text without the "?"), Team disabled with its note, and "Move <header> up/down" buttons disabled at the ends and for locked columns', () => {
  const { rig, region } = cRig();
  const cols = colsBtn(region), pop = popOf(region), bar = barOf(region);
  assert.equal(cols.tag, 'button'); assert.equal(cols.type, 'button'); assert.equal(cols.textContent, 'Columns');
  assert.equal(cols.getAttribute('aria-haspopup'), 'dialog'); assert.equal(cols.getAttribute('aria-expanded'), 'false');
  assert.deepEqual(bar.children.map(c => c.className), ['tx-cols', 'tx-reset', 'tx-pop'], 'the toolbar: Columns, Reset table and the popover (UX1: no notes)');
  assert.equal(pop.hidden, true);
  const box = openMenu(rig, region);
  assert.equal(pop.hidden, false); assert.equal(cols.getAttribute('aria-expanded'), 'true');
  assert.equal(pop.getAttribute('role'), 'dialog'); assert.equal(pop.getAttribute('aria-modal'), 'false');
  const title = pop.querySelector('.tx-menu-title');
  assert.equal(title.textContent, 'Columns'); assert.match(title.id, /^tx-menu-title-\d+$/); assert.equal(pop.getAttribute('aria-labelledby'), title.id);
  const close = pop.querySelector('.tx-menu-close');
  assert.equal(close.textContent, '×'); assert.equal(close.getAttribute('aria-label'), 'Close columns menu'); assert.equal(close.type, 'button');
  const menu = box.querySelector('.tx-menu');
  assert.equal(menu.getAttribute('data-tx-for'), 'standings:Roster');
  assert.equal(menu.querySelector('.tx-menu-hint').textContent, 'Roster: tick a column to show it, use ▲ ▼ to move it. Saved on this device.');
  const rows = menuRows(box);
  assert.deepEqual(rows.map(r => r.querySelector('label').textContent), C_DEF, 'one row per column, in column order, the help "?" left out of Odds');
  assert.deepEqual(rows.map(r => { const c = r.querySelector('input'); return [c.type, c.checked, c.disabled, c.getAttribute('data-tx-ctl'), c.getAttribute('data-tx-col')]; }),
    C_DEF.map(h => ['checkbox', !['Status', 'ESPN'].includes(h), h === 'Team', 'box', h]), 'checked = shown; only Team is disabled');
  const teamBox = rows[0].querySelector('input'), note = rows[0].querySelector('.tx-menu-note');
  assert.equal(note.textContent, "The Team column can't be hidden: it names the team in every row."); assert.equal(teamBox.getAttribute('aria-describedby'), note.id);
  assert.equal(menu.querySelectorAll('.tx-menu-note').length, 3, 'the Team row has its note and the two auto-hidden rows (Status, ESPN) their UX1 hints');
  const moves = menu.querySelectorAll('.tx-menu-move');
  assert.deepEqual(moves.map(b => b.getAttribute('aria-label')), C_DEF.flatMap(h => ['Move ' + h + ' up', 'Move ' + h + ' down']));
  assert.deepEqual(moves.map(b => b.textContent), C_DEF.flatMap(() => ['▲', '▼']));
  assert.deepEqual(moves.map(b => b.type), moves.map(() => 'button'));
  const off = { Team: [true, true], Score: [true, false], Odds: [false, true] };
  assert.deepEqual(moves.map(b => b.disabled), C_DEF.flatMap(h => off[h] || [false, false]), 'disabled for the locked Team, up for the first movable column, down for the last');
  assert.equal(rig.doc.activeElement.getAttribute('data-tx-col'), 'Score', 'focus moves in, to the first control that is not disabled');
});
check('popover (vm): opens from the Columns button with focus moved in; Escape and its close button close it and return focus to Columns; a click outside closes it; a click inside does not; the button toggles it', () => {
  const { rig, region, table: t } = cRig();
  const cols = colsBtn(region), pop = popOf(region);
  assert.equal(cols.getAttribute('aria-haspopup'), 'dialog');
  openMenu(rig, region);
  assert.equal(pop.hidden, false); assert.equal(rig.ctx.sh.opener, null, 'wide screens use the popover, not the sheet');
  fire(rig, 'keydown', { key: 'Escape' });
  assert.equal(pop.hidden, true); assert.equal(cols.getAttribute('aria-expanded'), 'false'); assert.equal(rig.doc.activeElement, cols, 'Escape returns focus to Columns');
  openMenu(rig, region);
  fire(rig, 'keydown', { key: 'Tab' });
  assert.equal(pop.hidden, false, 'other keys leave it open');
  pop.querySelector('.tx-menu-close').click(); rig.flush();
  assert.equal(pop.hidden, true); assert.equal(rig.doc.activeElement, cols, 'the close button returns focus to Columns');
  openMenu(rig, region);
  menuRow(pop, 'Region').querySelector('label').click(); rig.flush();
  assert.equal(pop.hidden, false, 'a click inside does not close it');
  dataRows(t)[0].cells[1].click(); rig.flush();
  assert.equal(pop.hidden, true, 'a click outside closes it'); assert.equal(cols.getAttribute('aria-expanded'), 'false'); assert.notEqual(rig.doc.activeElement, cols, 'focus is not pulled back');
  openMenu(rig, region);
  assert.equal(pop.hidden, false);
  press(rig, cols);
  assert.equal(pop.hidden, true, 'the button toggles'); assert.equal(rig.doc.activeElement, cols); assert.equal(rig.ctx.txMenu, null);
  fire(rig, 'keydown', { key: 'Escape' });
  assert.equal(pop.hidden, true, 'Escape with no menu open does nothing');
});
check('sheet (vm): below 900 px the same menu opens in the Phase 3 bottom sheet (openSheet) with dialog semantics and focus inside; Escape and Done close it and return focus to Columns; the popover stays closed', () => {
  const { rig, region } = cRig({ narrow: true });
  const cols = colsBtn(region), sh = rig.ctx.sh;
  assert.ok(sh.root, 'the sheet was built');
  const box = openMenu(rig, region);
  assert.equal(box, sh.list); assert.equal(sh.root.hidden, false); assert.equal(sh.opener, cols); assert.equal(popOf(region).hidden, true);
  assert.equal(sh.title.textContent, 'Columns'); assert.equal(sh.title.id, 'sheet-title');
  assert.equal(sh.panel.getAttribute('role'), 'dialog'); assert.equal(sh.panel.getAttribute('aria-modal'), 'true'); assert.equal(sh.panel.getAttribute('aria-labelledby'), 'sheet-title');
  assert.equal(rig.doc.documentElement.classList.contains('sheet-open'), true); assert.equal(cols.getAttribute('aria-expanded'), 'true');
  assert.deepEqual(menuRows(box).map(r => r.querySelector('label').textContent), C_DEF);
  assert.equal(ctl(box, 'Team', 'box').disabled, true); assert.equal(ctl(box, 'Score', 'up').disabled, true); assert.equal(ctl(box, 'Region', 'up').disabled, false);
  assert.equal(rig.doc.activeElement.getAttribute('data-tx-col'), 'Score', 'focus is on the first enabled control, not on a disabled arrow');
  assert.ok(sh.panel.contains(rig.doc.activeElement));
  fire(rig, 'keydown', { key: 'Escape' });
  assert.equal(sh.root.hidden, true); assert.equal(rig.doc.activeElement, cols); assert.equal(cols.getAttribute('aria-expanded'), 'false'); assert.equal(rig.doc.documentElement.classList.contains('sheet-open'), false);
  tick(rig);
  assert.equal(rig.ctx.txMenu, null, 'the closed sheet is forgotten by the next pass');
  openMenu(rig, region);
  assert.equal(sh.root.hidden, false);
  sh.done.click(); rig.flush();
  assert.equal(sh.root.hidden, true); assert.equal(rig.doc.activeElement, cols);
  openMenu(rig, region);
  toggle(rig, sh.list, 'Region', false);
  assert.deepEqual(hiddenCols(rig.doc.querySelector('table[data-tx-id]')), ['Status', 'ESPN', 'Region'], 'the sheet hides columns like the popover');
});
check('menu refresh (vm): an open menu is rebuilt only when its model changes, and keyboard focus stays on the same control (checkbox or arrow) in the new rows; a settled pass keeps the same elements', () => {
  for (const narrow of [false, true]) {
    const { rig, region } = cRig({ narrow });
    const box = openMenu(rig, region), before = ctl(box, 'Score', 'box');
    tick(rig);
    assert.equal(ctl(box, 'Score', 'box'), before, 'unchanged model: same element (narrow ' + narrow + ')');
    toggle(rig, box, 'Region', false);
    const after = ctl(box, 'Region', 'box');
    assert.equal(after.checked, false); assert.notEqual(ctl(box, 'Score', 'box'), before, 'rebuilt after a change');
    assert.equal(rig.doc.activeElement, after, 'focus is on the new checkbox of the same column');
    move(rig, box, 'Region', 'up');
    assert.deepEqual(menuRows(box).map(r => r.querySelector('label').textContent), ['Team', 'Score', 'Status', 'Region', 'ESPN', 'Games', 'Partial', 'Odds'], 'the rows follow the new column order');
    assert.equal(rig.doc.activeElement.getAttribute('aria-label'), 'Move Region up', 'focus stays on the same arrow');
    move(rig, box, 'Score', 'down');
    assert.equal(rig.doc.activeElement.getAttribute('aria-label'), 'Move Score down');
  }
});

// ================================================================ 3 hiding and showing
check('hide and show (vm): the checkbox hides the header and every cell without removing any, shows them again, and the menu state follows; Team (and a first column without Team) cannot be hidden, even from a saved state', () => {
  const { rig, region, table: t } = cRig();
  const box = openMenu(rig, region);
  toggle(rig, box, 'Odds', false);
  assert.deepEqual(hiddenCols(t), ['Status', 'ESPN', 'Odds']);
  assert.equal(thBy(t, 'Odds').querySelector('.mh-info').textContent, '?', 'the header keeps its help button');
  assert.ok(dataRows(t).every(r => r.cells.length === 8 && r.cells[7].classList.contains('tx-col-hidden')), 'the cells are hidden, not removed');
  assert.equal(ctl(box, 'Odds', 'box').checked, false);
  assert.equal(rig.store.map.get(KEY_C), '{"hidden":["Odds"]}');
  toggle(rig, box, 'Odds', true);
  assert.deepEqual(hiddenCols(t), ['Status', 'ESPN']); assert.equal(ctl(box, 'Odds', 'box').checked, true); assert.equal(rig.store.map.has(KEY_C), false);
  const raw = ctl(box, 'Team', 'box'), w0 = rig.store.writes.length, r0 = rig.store.removes.length;
  assert.equal(raw.disabled, true, 'the Team checkbox is disabled');
  raw.checked = false; raw.dispatchEvent(new FakeEvent('change', { bubbles: true })); rig.flush();
  assert.equal(hiddenCols(t).includes('Team'), false, 'a forced change cannot hide Team'); assert.equal(rig.store.writes.length, w0); assert.equal(rig.store.removes.length, r0, 'and nothing is saved');
  const s = cRig({ seed: { [KEY_C]: '{"hidden":["Team","Odds"]}' } });
  assert.deepEqual(hiddenCols(s.table), ['Status', 'ESPN', 'Odds'], 'a saved hidden Team is ignored');
  const rig2 = mkRig({ seed: { 'fffl-table-v1:schedule:Lead': '{"hidden":["Week"]}' } });
  const lead = fixture(rig2, { view: 'page-schedule', label: 'Lead', heads: ['Week', 'Notes', 'Result'], rows: [['1', 'x', 'W'], ['2', 'y', 'L']] });
  rig2.flush();
  assert.deepEqual(hiddenCols(lead.table), [], 'the first column of a table without Team stays visible');
  const box2 = openMenu(rig2, lead.region), row = menuRow(box2, 'Week');
  assert.equal(row.querySelector('input').disabled, true);
  assert.equal(row.querySelector('.tx-menu-note').textContent, "The first column can't be hidden: it names the row.");
  assert.equal(row.querySelector('input').getAttribute('aria-describedby'), row.querySelector('.tx-menu-note').id);
  assert.equal(ctl(box2, 'Week', 'up').disabled, true); assert.equal(ctl(box2, 'Week', 'down').disabled, true, 'the first column is locked too');
});

// ================================================================ 4 reordering
check('reorder by the menu buttons (vm): ▲/▼ move a column in the header and every row together; the order is saved by header text, and removed when it is the default again; arrows that are disabled, or belong to a locked column, do nothing', () => {
  const { rig, region, table: t } = cRig();
  const box = openMenu(rig, region);
  move(rig, box, 'Region', 'up');
  assert.deepEqual(order(t), ['Team', 'Score', 'Status', 'Region', 'ESPN', 'Games', 'Partial', 'Odds']);
  assert.deepEqual(rowTexts(t), permRows([0, 1, 2, 4, 3, 5, 6, 7]), 'every row moved with its header');
  assert.equal(rig.store.map.get(KEY_C), '{"order":["Score","Status","Region","ESPN","Games","Partial","Odds"]}');
  assert.equal(resetOf(region).hidden, false);
  assert.deepEqual(hiddenCols(t), ['Status', 'ESPN'], 'hidden columns keep their state when they move');
  move(rig, box, 'Odds', 'up'); move(rig, box, 'Odds', 'up'); move(rig, box, 'Odds', 'up');
  assert.deepEqual(order(t), ['Team', 'Score', 'Status', 'Region', 'Odds', 'ESPN', 'Games', 'Partial']);
  assert.deepEqual(rowTexts(t), permRows([0, 1, 2, 4, 7, 3, 5, 6]));
  move(rig, box, 'Odds', 'down'); move(rig, box, 'Odds', 'down'); move(rig, box, 'Odds', 'down'); move(rig, box, 'Region', 'down');
  assert.deepEqual(order(t), C_DEF, 'back at the default order');
  assert.equal(rig.store.map.has(KEY_C), false, 'the default order is saved as nothing'); assert.equal(resetOf(region).hidden, true);
  const w0 = rig.store.writes.length, removes0 = rig.store.removes.length;
  for (const [h, d] of [['Score', 'up'], ['Odds', 'down'], ['Team', 'up'], ['Team', 'down']]) { ctl(box, h, d).click(); rig.flush(); }   // disabled controls: a stray click is a no-op
  assert.deepEqual(order(t), C_DEF); assert.equal(rig.store.writes.length, w0); assert.equal(rig.store.removes.length, removes0, 'nothing written or removed');
  move(rig, box, 'Score', 'down');
  assert.deepEqual(order(t), ['Team', 'Status', 'Score', 'ESPN', 'Region', 'Games', 'Partial', 'Odds']);
  assert.equal(rig.store.map.get(KEY_C), '{"order":["Status","Score","ESPN","Region","Games","Partial","Odds"]}');
});
check('reorder by dragging a header (vm): movable headers are draggable, Team is not; dropping on the left half puts the column before, on the right half after; drops on a locked column, on another table, after dragend or without a drag do nothing', () => {
  const { rig, region, table: t } = cRig();
  const ths = headCells(t);
  assert.deepEqual(ths.map(th => th.getAttribute('draggable')), [null, 'true', 'true', 'true', 'true', 'true', 'true', 'true'], 'Team is locked and not draggable');
  const score = ths[1], partial = ths[6], odds = thBy(t, 'Odds'), team = ths[0];
  score.left = 100; score.width = 80; partial.left = 200; partial.width = 100;
  const a = dragOnto(rig, odds, score, 110, false);   // no dragend: the drop itself must end the drag
  assert.deepEqual(order(t), ['Team', 'Odds', 'Score', 'Status', 'ESPN', 'Region', 'Games', 'Partial'], 'left half: before');
  assert.equal(a.over.prevented, true); assert.equal(a.d.dropEffect, 'move'); assert.equal(a.d.effectAllowed, 'move'); assert.equal(a.d.data['text/plain'], 'Odds');
  assert.equal(rig.store.map.get(KEY_C), '{"order":["Odds","Score","Status","ESPN","Region","Games","Partial"]}');
  assert.deepEqual(rowTexts(t), permRows([0, 7, 1, 2, 3, 4, 5, 6]));
  assert.equal(rig.ctx.txDrag, null, 'a drop ends the drag');
  dragOnto(rig, thBy(t, 'Odds'), partial, 280);
  assert.deepEqual(order(t), C_DEF, 'right half: after (here the default order again)');
  assert.equal(rig.store.map.has(KEY_C), false);
  const w0 = rig.store.writes.length;
  const onLocked = dragOnto(rig, odds, team, 0);
  assert.equal(onLocked.over.prevented, false, 'a locked header is not a drop target'); assert.deepEqual(order(t), C_DEF);
  const fromLocked = dragOnto(rig, team, score, 0);
  assert.equal(rig.ctx.txDrag, null); assert.deepEqual(order(t), C_DEF); assert.equal(fromLocked.d.data['text/plain'], undefined, 'Team cannot be dragged');
  const d = dt();
  odds.dispatchEvent(new FakeEvent('dragstart', { bubbles: true, dataTransfer: d }));
  assert.equal(rig.ctx.txDrag.col, 'Odds');
  odds.dispatchEvent(new FakeEvent('dragend', { bubbles: true }));
  assert.equal(rig.ctx.txDrag, null, 'dragend ends the drag');
  score.dispatchEvent(new FakeEvent('drop', { bubbles: true, clientX: 110, dataTransfer: d })); rig.flush();
  assert.deepEqual(order(t), C_DEF, 'a drop without a drag does nothing');
  const other = fixture(rig, { view: 'page-results', label: 'Other', heads: ['Team', 'A', 'B'], rows: [['x', '1', '2'], ['y', '3', '4']] });
  rig.flush();
  const oa = headCells(other.table)[1];
  odds.dispatchEvent(new FakeEvent('dragstart', { bubbles: true, dataTransfer: dt() }));
  const over = new FakeEvent('dragover', { bubbles: true, dataTransfer: dt() });
  oa.dispatchEvent(over); oa.dispatchEvent(new FakeEvent('drop', { bubbles: true, clientX: 0, dataTransfer: dt() })); rig.flush();
  assert.equal(over.prevented, false, 'another table is not a drop target'); assert.deepEqual(order(other.table), ['Team', 'A', 'B']);
  assert.equal(rig.store.writes.length, w0, 'none of these wrote anything');
});
check('saved order (vm): applied by header text after every render (table replaced, new cells); a column the order does not know keeps its slot (the Leaderboard\'s inserted Rank-by column stays after Team) and an unknown name in the order is ignored; the saved key is not rewritten', () => {
  const KEY = 'fffl-table-v1:standings:League';
  const rig = mkRig({ seed: { [KEY]: '{"order":["Nope","Waiver","Record","Lineup"]}' } });
  const rowsOf = extra => [['1', 'Alpha', '1300', '80', '9-4', '10'], ['2', 'Bravo', '1200', '90', '8-5', '40'], ['3', 'Charlie', '1500', '70', '7-6', '20']].map(r => extra ? r : [r[0], r[1], r[3], r[4], r[5]]);
  const heads1 = ['Rank', 'Team', 'Lineup', 'Record', 'Waiver'], heads2 = ['Rank', 'Team', 'Points', 'Lineup', 'Record', 'Waiver'];
  const fx = fixture(rig, { view: 'page-standings', label: 'League', heads: heads1, rows: rowsOf(false) });
  rig.flush();
  assert.deepEqual(order(fx.table), ['Rank', 'Team', 'Waiver', 'Record', 'Lineup']);
  assert.deepEqual(rowTexts(fx.table)[0], ['1', 'Alpha', '10', '9-4', '80']);
  const t2 = mkTable(rig.doc, heads2, rowsOf(true));
  fx.region.removeChild(fx.table); fx.region.appendChild(t2); rig.flush();
  assert.deepEqual(order(t2), ['Rank', 'Team', 'Points', 'Waiver', 'Record', 'Lineup'], 'the inserted column keeps its slot after Team, the known ones follow the saved order');
  assert.deepEqual(rowTexts(t2)[1], ['2', 'Bravo', '1200', '40', '8-5', '90']);
  const t3 = mkTable(rig.doc, heads1, rowsOf(false));
  fx.region.removeChild(t2); fx.region.appendChild(t3); rig.flush();
  assert.deepEqual(order(t3), ['Rank', 'Team', 'Waiver', 'Record', 'Lineup'], 'and back when the column goes');
  assert.equal(rig.store.writes.length, 0); assert.equal(rig.store.map.get(KEY), '{"order":["Nope","Waiver","Record","Lineup"]}', 'the saved value is read, not rewritten');
  assert.equal(resetOf(fx.region).hidden, false, 'an order that differs from the default shows Reset table');
  const c = cRig({ seed: { [KEY_C]: '{"order":["Odds","Odds","Nope","Region"]}' } });
  assert.deepEqual(order(c.table), ['Team', 'Score', 'Status', 'ESPN', 'Odds', 'Games', 'Partial', 'Region'], 'duplicates and unknown names are dropped; the two known columns swap their slots');
});
check('pins after a reorder (vm): txPin runs after the reorder in the same pass, so stale pin classes and offsets are cleared and the Team, rank and lead pins stay on their columns', () => {
  const rig = mkRig();
  const rows = [['1', 'Alpha', 'a1', 'b1', 'c1'], ['2', 'Bravo', 'a2', 'b2', 'c2'], ['3', 'Charlie', 'a3', 'b3', 'c3']];
  const p = fixture(rig, { view: 'page-standings', label: 'Pins', heads: ['Seed', 'Team', 'A', 'B', 'C'], rows });
  const leadFx = fixture(rig, { view: 'page-results', label: 'Lead', heads: ['Week', 'A', 'B', 'C'], rows: [['1', 'a1', 'b1', 'c1'], ['2', 'a2', 'b2', 'c2'], ['3', 'a3', 'b3', 'c3']] });
  headCells(p.table)[0].width = 44;
  rig.flush();
  const cellNames = t => t.rows.map(r => r.cells.map(c => c.classList.names()));
  const RANK = ['tx-pin', 'tx-pin-first', 'tx-pin-rank'], TEAM = ['tx-pin', 'tx-pin-last', 'tx-pin-team'], LEAD = ['tx-pin', 'tx-pin-first', 'tx-pin-last', 'tx-pin-lead', 'tx-pin-team'];
  assert.deepEqual(cellNames(p.table), Array(4).fill([RANK, TEAM, [], [], []]));
  assert.equal(p.table.props['--tx-off'], '44px');
  const stale = dataRows(p.table)[1].cells[3];
  stale.classList.add('tx-pin', 'tx-pin-team'); stale.style.left = '9px';
  const box = openMenu(rig, p.region);
  move(rig, box, 'C', 'up');
  assert.deepEqual(order(p.table), ['Seed', 'Team', 'A', 'C', 'B']);
  assert.deepEqual(cellNames(p.table), Array(4).fill([RANK, TEAM, [], [], []]), 'pins only on the locked columns; the stale pin on a moved cell is cleared');
  assert.equal(stale.style.left, ''); assert.equal(p.table.props['--tx-off'], '44px');
  assert.ok(dataRows(p.table).every(r => r.cells[1].style.left === '44px'), 'the Team cells keep the offset of the rank column');
  const box2 = openMenu(rig, leadFx.region);
  move(rig, box2, 'C', 'up');
  assert.deepEqual(order(leadFx.table), ['Week', 'A', 'C', 'B']);
  assert.deepEqual(cellNames(leadFx.table), Array(4).fill([LEAD, [], [], []]), 'the lead pin stays on the first column');
});
check('a replaced table (vm): the user\'s hidden, shown and order choices apply to the new cells by header text, and the toolbar, Columns button and popover are not duplicated', () => {
  const { rig, view, region, table: t } = cRig({ seed: { [KEY_C]: '{"hidden":["Region"],"shown":["Status"],"order":["Odds","Score"]}' } });
  const want = ['Team', 'Odds', 'Status', 'ESPN', 'Region', 'Games', 'Partial', 'Score'];
  assert.deepEqual(order(t), want); assert.deepEqual(hiddenCols(t), ['ESPN', 'Region']);
  const t2 = mkTable(rig.doc, C_HEADS, C_ROWS);
  region.removeChild(t); region.appendChild(t2); rig.flush();
  assert.deepEqual(order(t2), want); assert.deepEqual(hiddenCols(t2), ['ESPN', 'Region']);
  assert.equal(view.children.filter(c => c.classList.contains('tx-bar')).length, 1);
  assert.equal(barOf(region).querySelectorAll('.tx-cols').length, 1); assert.equal(barOf(region).querySelectorAll('.tx-pop').length, 1);
  assert.deepEqual(rowTexts(t2)[0], ['Alpha', '5%', 'Active', EM, 'East', '7', 'Active', '10']);
});

// ================================================================ 5 Reset, storage
check('Reset table (vm): shows whenever the sort, the visibility or the order differs from the default (not for auto-hidden columns), and restores all three at once and removes the key', () => {
  const shown = act => { const { rig, region, table: t } = cRig(); act(rig, region, t); return !resetOf(region).hidden; };
  assert.equal(shown(() => {}), false, 'default: hidden, although columns are auto-hidden');
  assert.equal(shown((rig, region, t) => press(rig, btnOf(t, 1))), true, 'sort');
  assert.equal(shown((rig, region) => toggle(rig, openMenu(rig, region), 'Region', false)), true, 'hiding a column');
  assert.equal(shown((rig, region) => toggle(rig, openMenu(rig, region), 'Status', true)), true, 'showing an auto-hidden column');
  assert.equal(shown((rig, region) => move(rig, openMenu(rig, region), 'Region', 'up')), true, 'order');
  assert.equal(shown((rig, region) => { const b = openMenu(rig, region); move(rig, b, 'Region', 'up'); move(rig, b, 'Region', 'down'); }), false, 'order back to the default');
  assert.equal(shown((rig, region) => { const b = openMenu(rig, region); toggle(rig, b, 'Region', false); toggle(rig, b, 'Region', true); }), false, 'visibility back to the default');
  const { rig, region, table: t } = cRig();
  stateActions(rig, region, t);
  assert.deepEqual(JSON.parse(rig.store.map.get(KEY_C)), C_STATE);
  assert.deepEqual(order(t), ['Team', 'Odds', 'Score', 'Status', 'ESPN', 'Region', 'Games', 'Partial']);
  assert.deepEqual(hiddenCols(t), ['ESPN', 'Region']); assert.deepEqual(colText(t), ['Delta', 'Charlie', 'Bravo', 'Alpha']); assert.equal(thBy(t, 'Score').getAttribute('aria-sort'), 'descending');
  assert.equal(resetOf(region).hidden, false);
  press(rig, resetOf(region));
  assert.deepEqual(order(t), C_DEF); assert.deepEqual(hiddenCols(t), ['Status', 'ESPN']); assert.deepEqual(colText(t), ['Alpha', 'Bravo', 'Charlie', 'Delta']);
  assert.deepEqual(ariaOf(t), headCells(t).map(() => null)); assert.deepEqual(rowTexts(t), permRows([0, 1, 2, 3, 4, 5, 6, 7]));
  assert.equal(resetOf(region).hidden, true); assert.equal(rig.store.map.has(KEY_C), false); assert.ok(rig.store.removes.includes(KEY_C));
  tick(rig);
  assert.deepEqual(order(t), C_DEF, 'the choices do not come back on the next pass');
});
check('Reset all tables (vm): clears every fffl-table-v1: key (sort, hidden, shown, order) and nothing else, and every open table goes back to its default columns, order and sort', () => {
  const KEY_R = 'fffl-table-v1:results:Results';
  const rig = mkRig({ seed: { [KEY_C]: '{"hidden":["Region"],"order":["Odds","Score"]}', [KEY_R]: '{"sort":{"col":"Score","dir":"best"}}', 'fffl-hybrid-preview-v1': '{"team":"a"}', 'fffl-portal-v1': '{"focus":"a"}', other: '1' } });
  const c = fixture(rig, { view: 'page-standings', heads: C_HEADS, rows: C_ROWS, label: 'Roster' });
  const r = fixture(rig, { view: 'page-results', label: 'Results', heads: ['Week', 'Opponent', 'Score'], rows: [['1', 'Alpha', '100.5'], ['2', 'Bravo', '90.2'], ['3', 'Charlie', '120.1']] });
  rig.flush();
  assert.deepEqual(order(c.table), ['Team', 'Odds', 'Status', 'ESPN', 'Region', 'Games', 'Partial', 'Score']); assert.deepEqual(hiddenCols(c.table), ['Status', 'ESPN', 'Region']);
  assert.deepEqual(colText(r.table, 1), ['Charlie', 'Alpha', 'Bravo']);
  press(rig, rig.doc.querySelector('.tx-reset-all'));
  assert.deepEqual([...rig.store.map.keys()].sort(), ['fffl-hybrid-preview-v1', 'fffl-portal-v1', 'other']);
  assert.deepEqual(rig.store.removes.slice().sort(), [KEY_R, KEY_C].sort());
  assert.deepEqual(order(c.table), C_DEF); assert.deepEqual(hiddenCols(c.table), ['Status', 'ESPN']); assert.equal(resetOf(c.region).hidden, true);
  assert.deepEqual(colText(r.table, 1), ['Alpha', 'Bravo', 'Charlie']); assert.equal(resetOf(r.region).hidden, true);
});
check('storage value (vm): {sort, hidden, shown, order} in the same fffl-table-v1:<id> key, each part only when not empty, header texts only, sort-only byte-identical to 4a; it round-trips to the same columns, order and sort in a new session; only table keys are written', () => {
  const { rig, region, table: t } = cRig();
  press(rig, btnOf(t, 1));
  assert.equal(rig.store.map.get(KEY_C), '{"sort":{"col":"Score","dir":"best"}}', 'a sort-only value is what UI4a wrote');
  press(rig, btnOf(t, 1)); press(rig, btnOf(t, 1));
  assert.equal(rig.store.map.has(KEY_C), false);
  stateActions(rig, region, t);
  const value = rig.store.map.get(KEY_C);
  assert.deepEqual(Object.keys(JSON.parse(value)), ['sort', 'hidden', 'shown', 'order']);
  assert.deepEqual(JSON.parse(value), C_STATE);
  assert.ok(rig.store.writes.length > 0 && rig.store.writes.every(k => k === KEY_C), 'only the table key is written');
  const again = cRig({ seed: { [KEY_C]: value } });
  assert.deepEqual(order(again.table), order(t)); assert.deepEqual(hiddenCols(again.table), hiddenCols(t)); assert.deepEqual(colText(again.table), colText(t)); assert.deepEqual(rowTexts(again.table), rowTexts(t));
  assert.equal(resetOf(again.region).hidden, false); assert.equal(again.rig.store.writes.length, 0, 'reading writes nothing');
  assert.equal(thBy(again.table, 'Score').getAttribute('aria-sort'), 'descending');
});
check('storage value (vm): a malformed part is ignored on its own, strings only, no duplicates, at most 80 per list; garbage and null are no state', () => {
  const bad = ['{"hidden":"Region","shown":[1,null,""],"order":{"a":1},"sort":{"col":5,"dir":"best"}}', 'not json', 'null', '[1,2]', '{"hidden":null,"shown":{},"order":7}'];
  for (const v of bad) {
    const { rig, region, table: t } = cRig({ seed: { [KEY_C]: v } });
    assert.deepEqual(order(t), C_DEF, v); assert.deepEqual(hiddenCols(t), ['Status', 'ESPN'], v); assert.deepEqual(ariaOf(t), headCells(t).map(() => null), v);
    assert.equal(resetOf(region).hidden, true, v); assert.equal(rig.store.writes.length, 0, v);
  }
  const part = cRig({ seed: { [KEY_C]: '{"hidden":["Region",5,"Region",""],"order":"x","sort":{"col":"Score","dir":"best"}}' } });
  assert.deepEqual(hiddenCols(part.table), ['Status', 'ESPN', 'Region'], 'the good parts still apply'); assert.equal(thBy(part.table, 'Score').getAttribute('aria-sort'), 'descending'); assert.deepEqual(order(part.table), C_DEF);
  const filler = Array.from({ length: 80 }, (_, i) => 'Gone' + i);
  const late = cRig({ seed: { [KEY_C]: JSON.stringify({ hidden: [...filler, 'Region'] }) } });
  assert.deepEqual(hiddenCols(late.table), ['Status', 'ESPN'], 'the 81st entry is beyond the cap');
  const early = cRig({ seed: { [KEY_C]: JSON.stringify({ hidden: ['Region', ...filler] }) } });
  assert.deepEqual(hiddenCols(early.table), ['Status', 'ESPN', 'Region'], 'the first 80 entries are kept');
  const long = cRig({ seed: { [KEY_C]: JSON.stringify({ hidden: ['x'.repeat(121), 'Region'] }) } });
  assert.deepEqual(hiddenCols(long.table), ['Status', 'ESPN', 'Region'], 'an over-long string is dropped, the rest kept');
  const stale = cRig({ seed: { [KEY_C]: '{"hidden":["Gone"],"order":["Gone2","Odds"]}' } });
  assert.deepEqual(hiddenCols(stale.table), ['Status', 'ESPN'], 'names of columns that no longer exist change nothing'); assert.deepEqual(order(stale.table), C_DEF);
});
check('storage blocked (vm): hiding, showing, Show, reordering, Reset and Reset all tables still work for this visit, with no error and nothing written', () => {
  const { rig, region, table: t } = cRig({ blocked: true, seed: { [KEY_C]: '{"hidden":["Region"]}' } });
  assert.deepEqual(hiddenCols(t), ['Status', 'ESPN'], 'nothing can be read');
  assert.doesNotThrow(() => {
    const box = openMenu(rig, region);
    toggle(rig, box, 'Region', false); toggle(rig, box, 'Status', true); move(rig, box, 'Odds', 'up');
  });
  assert.deepEqual(hiddenCols(t), ['ESPN', 'Region']); assert.deepEqual(order(t), ['Team', 'Score', 'Status', 'ESPN', 'Region', 'Games', 'Odds', 'Partial']);
  assert.doesNotThrow(() => press(rig, resetOf(region)));
  assert.deepEqual(hiddenCols(t), ['Status', 'ESPN']); assert.deepEqual(order(t), C_DEF);
  assert.doesNotThrow(() => { const box = openMenu(rig, region); toggle(rig, box, 'Region', false); press(rig, rig.doc.querySelector('.tx-reset-all')); });
  assert.deepEqual(hiddenCols(t), ['Status', 'ESPN']); assert.equal(rig.store.writes.length, 0);
});
check('no observer loop (vm): with the menu open (popover and sheet) and auto-hidden columns present a settled pass changes no child list; a column choice settles in at most three passes', () => {
  for (const narrow of [false, true]) {
    const { rig, region, table: t } = cRig({ narrow });
    assert.equal(hintTexts(rig).length, 2);
    let m0 = rig.doc.mutations, k = tick(rig);
    assert.equal(k, 1); assert.equal(rig.doc.mutations, m0, 'closed menu, hints in the model (narrow ' + narrow + ')');
    const box = openMenu(rig, region);
    m0 = rig.doc.mutations; k = tick(rig);
    assert.equal(k, 1); assert.equal(rig.doc.mutations, m0, 'open menu');
    const n = (toggle(rig, box, 'Region', false), tick(rig));
    assert.equal(n, 1);
    m0 = rig.doc.mutations; tick(rig); assert.equal(rig.doc.mutations, m0, 'after a choice');
    toggle(rig, box, 'Region', true);
    let passes = 0;
    ctl(box, 'Odds', 'up').click(); passes = rig.flush();
    assert.ok(passes <= 3, 'a move settles in ' + passes + ' passes');
    m0 = rig.doc.mutations; tick(rig); assert.equal(rig.doc.mutations, m0, 'after a move');
    assert.deepEqual(hiddenCols(t), ['Status', 'ESPN']);
  }
});
check('tables without a usable header (vm): repeated or empty header texts get no Columns button, no hiding and no reordering (they still sort); the toolbar is hidden while nothing in it shows', () => {
  const rig = mkRig();
  const dup = fixture(rig, { view: 'page-standings', label: 'Dup', heads: ['Team', 'X', 'X'], rows: [['A', '1', '2'], ['B', '3', '4']] });
  const emp = fixture(rig, { view: 'page-results', label: 'Empty', heads: ['Team', ''], rows: [['A', ''], ['B', '']] });
  rig.flush();
  for (const f of [dup, emp]) {
    const bar = barOf(f.region);
    assert.equal(bar.querySelector('.tx-cols').hidden, true); assert.equal(bar.hidden, true);
    assert.ok(headCells(f.table).every(th => th.getAttribute('draggable') === null), 'no draggable headers');
    assert.deepEqual(hiddenCols(f.table), []);
  }
  press(rig, btnOf(dup.table, 1));
  assert.deepEqual(colText(dup.table, 1), ['3', '1'], 'sorting still works');
  assert.equal(barOf(dup.region).hidden, false, 'Reset table shows for the sort'); assert.equal(barOf(dup.region).querySelector('.tx-cols').hidden, true);
  press(rig, resetOf(dup.region));
  assert.equal(barOf(dup.region).hidden, true);
});
check('pinned columns (vm, regression): every locked column, the rank before Team as well as Team, has a disabled checkbox with a note; a saved or forced "hidden" is ignored for it and the pins and the offset do not change; it does not count as a difference', () => {
  const KEY = 'fffl-table-v1:standings:Pinned';
  const rig = mkRig({ seed: { [KEY]: '{"hidden":["Seed","Team","A"]}' } });
  const rows = [['1', 'Alpha', 'a1', 'b1'], ['2', 'Bravo', 'a2', 'b2'], ['3', 'Charlie', 'a3', 'b3']];
  const p = fixture(rig, { view: 'page-standings', label: 'Pinned', heads: ['Seed', 'Team', 'A', 'B'], rows });
  headCells(p.table)[0].width = 44;
  rig.flush();
  assert.deepEqual(hiddenCols(p.table), ['A'], 'Seed and Team stay visible; the unpinned A is hidden by the saved choice');
  const cellNames = t => t.rows.map(r => r.cells.map(c => c.classList.names()));
  const RANK = ['tx-pin', 'tx-pin-first', 'tx-pin-rank'], TEAM = ['tx-pin', 'tx-pin-last', 'tx-pin-team'];
  assert.deepEqual(cellNames(p.table), Array(4).fill([RANK, TEAM, ['tx-col-hidden'], []]), 'pins on Seed and Team; only A carries the hidden class');
  assert.equal(p.table.props['--tx-off'], '44px'); assert.ok(dataRows(p.table).every(r => r.cells[1].style.left === '44px'), 'the Team offset is the rank width');
  const box = openMenu(rig, p.region);
  for (const h of ['Seed', 'Team']) {
    const row = menuRow(box, h), cb = row.querySelector('input'), note = row.querySelector('.tx-menu-note');
    assert.equal(cb.disabled, true, h + ': disabled'); assert.equal(cb.checked, true, h + ': shown');
    assert.equal(cb.getAttribute('aria-describedby'), note.id, h + ': described by its note');
    assert.equal(note.textContent, h === 'Team' ? "The Team column can't be hidden: it names the team in every row." : "Pinned column: it stays first and can't be hidden.");
    assert.equal(ctl(box, h, 'up').disabled, true); assert.equal(ctl(box, h, 'down').disabled, true);
  }
  assert.equal(ctl(box, 'A', 'box').disabled, false, 'an unpinned column can still be hidden');
  const w0 = rig.store.writes.length, r0 = rig.store.removes.length, raw = ctl(box, 'Seed', 'box');
  raw.checked = false; raw.dispatchEvent(new FakeEvent('change', { bubbles: true })); rig.flush();
  assert.deepEqual(hiddenCols(p.table), ['A'], 'a forced change cannot hide Seed'); assert.equal(rig.store.writes.length, w0); assert.equal(rig.store.removes.length, r0, 'nothing is saved');
  const lone = mkRig({ seed: { 'fffl-table-v1:standings:Only pinned': '{"hidden":["Seed"]}' } });
  const q = fixture(lone, { view: 'page-standings', label: 'Only pinned', heads: ['Seed', 'Team', 'A'], rows: [['1', 'Alpha', 'a1'], ['2', 'Bravo', 'a2']] });
  lone.flush();
  assert.deepEqual(hiddenCols(q.table), [], 'Seed stays visible'); assert.equal(resetOf(q.region).hidden, true, 'a hidden pinned column is not a difference: Reset table stays hidden');
});
check('one column (vm, regression): a table with fewer than two columns has no Columns menu, no auto-hide and no reordering; a repeated value is not hidden; the toolbar still serves Reset after a sort', () => {
  const rig = mkRig({ seed: { 'fffl-table-v1:standings:One column': '{"hidden":["A"],"order":["A"]}' } });
  const one = fixture(rig, { view: 'page-standings', label: 'One column', heads: ['A'], rows: [['same'], ['same']] });
  rig.flush();
  assert.deepEqual(hiddenCols(one.table), [], 'the only column stays visible, whatever is saved');
  assert.equal(barOf(one.region).querySelector('.tx-cols').hidden, true, 'no Columns button'); assert.equal(barOf(one.region).querySelector('.tx-notes'), null, 'no notes element (UX1)');
  assert.equal(headCells(one.table)[0].getAttribute('draggable'), null); assert.equal(barOf(one.region).hidden, true, 'nothing in the toolbar shows at the default');
  assert.equal(rig.ctx.txInfo['standings:One column'], null, 'no column model');
  press(rig, btnOf(one.table, 0));
  assert.equal(barOf(one.region).hidden, false, 'Reset table shows after a sort'); assert.equal(barOf(one.region).querySelector('.tx-cols').hidden, true);
  press(rig, resetOf(one.region));
  assert.equal(barOf(one.region).hidden, true); assert.equal(rig.store.map.has('fffl-table-v1:standings:One column'), false, 'Reset removes the key');
});

// ================================================================ 6 source: one helper, one class family, storage, frozen files, CSS
check('one shared helper and one class family: enhanceTables is defined once; the Columns code is part of it (no other file calls it or makes a tx- class); the only storage write is tableSave in the existing key family; no runtime file was added', () => {
  assert.equal((js.match(/function enhanceTables\(/g) || []).length, 1);
  for (const f of fs.readdirSync(app).filter(f => /\.(js|css|html)$/.test(f) && !/^hybrid-preview\.(js|css)$/.test(f))) {
    const src = read(f);
    assert.ok(!/enhanceTables\s*\(/.test(src), f + ': no call of the helper');
    assert.ok(!/\btx-[a-z]/.test(src), f + ': no tx- class');
  }
  const classes = ['tx-cols', 'tx-col-hidden', 'tx-pop', 'tx-menu', 'tx-menu-head', 'tx-menu-title', 'tx-menu-close', 'tx-menu-body', 'tx-menu-hint', 'tx-menu-row', 'tx-menu-label', 'tx-menu-note', 'tx-menu-move'];
  for (const c of classes) assert.ok(TX_ALL.includes("'" + c + "'") || TX_ALL.includes('.' + c + ','), 'script: ' + c);
  for (const c of classes.filter(c => c !== 'tx-menu' && c !== 'tx-menu-body')) assert.ok(css.includes('.' + c), 'css: ' + c);   // .tx-menu and .tx-menu-body are structure only: no rule styles them
  assert.ok(css.includes('th[draggable=true]{cursor:grab}'));
  assert.equal((js.match(/localStorage\.setItem/g) || []).length, 3, 'the two page writes plus tableSave');
  assert.equal((js.match(/'fffl-/g) || []).length, 3, 'no new key literal');
  assert.equal((TX_ALL.match(/tableSave\(/g) || []).length, 1, 'one write path, txPersist');
  assert.ok(!/localStorage|sessionStorage|indexedDB|document\.cookie/.test(TX_ALL));
  assert.deepEqual(fs.readdirSync(app).filter(f => /^hybrid-.*\.js$/.test(f)).sort(), ['hybrid-data.js', 'hybrid-frontoffice.js', 'hybrid-impact.js', 'hybrid-league.js', 'hybrid-managers.js', 'hybrid-playout.js', 'hybrid-preview.js', 'hybrid-scenario.js']);
  assert.ok(TX_ALL.length > 0 && js.slice(js.indexOf('Shared table helper'), js.indexOf('var TX_REGIONS')).includes('Columns (UI4b)'), 'documented in the helper comment');
});
check('classic.html and every frozen file are byte-identical to the baseline (sha256 from runs/FFFL-UI4b/evidence/Z1-baseline-frozen-sha256-1.txt)', () => {
  const H = {
    /* UI6 changes the Display popover in index.html on purpose: its pin (c581d27b...) is dropped here; test-ui-phase6.mjs covers the file */ /* FFFL-UI10b: classic.html is a redirect now; the original's bytes (same sha256) are the fixture */ 'scripts/fixtures/classic-original.html': '0f1e2739e181be732ff3d952a9cce5fcf8c03d15694abac4f517a1c569ef8bee',
    'app.js': '57c056d154a93b021c8f993fb9fa9f0c6dd47f79ee3f0a3b71b96f1587360933', 'style.css': '1cc83ebde94fb9628da7ffa906626f9ba0e72dea87bafcff2019c2a7032bec53',
    /* UI5 amendment 2 adds three aliases to metric-help.js: its pin (65163495...) is dropped here; test-ui-phase5.mjs covers the file */ 'front-office.css': '1e5a5d118656f15c9191f36e043d27d05eb1411a488460feb08bd9fb73c51c85',
    /* UI9a re-pins front-office, odds-tracker, league, data and managers (old pins 47eb7267, 6a042005, 78f64e06, 80419aba, 633b5d02); T1 re-pins front-office.js (old pin 7d30766f) */ 'front-office.js': 'fe1ec21559273b99f4473e0337696d3dab159d16ffda3c39f3b32706191e9c15', /* card 45 re-pins engine.js (old pin 8a300547) */ 'engine.js': '42c069f8a20fd9267dd21eda63e3156730ad24fdc8d8eb6edf10e628cc5ad2e7',   // card 44 re-pin (old pin ac40297e)
    'espn-overlay.js': 'd3ae3b1dc4345852d798d2f0a187f14cbbecf8eb43b930c6eb0982d3ae6c9c01', 'sim-worker.js': '07154ac148abef77823b560b5c7f9d7378aedf967ae54c38f7fc3470f7743225',
    'odds-history.js': '81dfaa23cd29135052c1fdee94e36582190cb88f2486b7a23d36cf40fa33f485', 'odds-tracker.js': '5b1e56d089e9269f0f50bc68e6af3d75a6f13784e35ad59703a98e4f9be9ba20',   // card 44 re-pin (old pin 0e749760)
    'hybrid-league.js': '33ae01384e973a6236719c25b419e45585077473199c8435e7bc584a9968aa39',   // UI8c re-pins front-office, odds-tracker, league, impact, data, managers and the publish workflow (old pins 4b063e8d, b730d92e, bdcd9477, 4f3dad1a, 70818461, b9705c71, 40f9359a). UI5 changes hybrid-scenario.js on purpose: its pin (861838b2...) is dropped here; test-ui-phase5.mjs covers the file. UI8b 3, 4 re-pin league, impact, data and managers (old pins eae0086f, 8ee9e7c9, bef4d9fa, 20f68077); card 44 re-pin (old pin 1088531c)
    /* FFFL-UI10b re-pins hybrid-data.js and hybrid-frontoffice.js (old pins 4003bd6d, 8a640c27) and README.md (old pin 9bdb974d) */
    'hybrid-impact.js': 'ede06b4d266e323e4636bb6466cf9c14f59e64c63bec10a4d3cf8d3b1ff36947', 'hybrid-data.js': '155297834576616e643cb839f7f35762d97bc9ec4609cd1a82b429d64c95943e',   // card 44 re-pin (old pin feb1693f)
    'hybrid-frontoffice.js': 'f98faffcec516757966780c710895c86a918d4187ee70b550038a7addc5a11b6', 'hybrid-managers.js': '0880ebcfe98337a09b876d7431aab234e7e0d7633f60f64948adb5ca78f4c1ae'   // card 44 re-pin (old pin 62f9af29)
  };
  const OPTIONAL = {
    /* UI9b re-pins the publish workflow (new assets mkdir and cp lines, manifest, the content-hash stamp step; old pin 97ccf616) */ 'README.md': 'ee057227ba56e5ec061a3c9aa9603ba9c8d507ab861c5fd24ef3a2663835f852', '.github/workflows/espn-publish.yml': '9615644b66a1729edc5ea16adff81082a4094f5d9f29d25da548f9c0ecbec433'
  };
  for (const [f, h] of Object.entries(H)) assert.equal(sha256(readBuf(f)), h, f);
  for (const [f, h] of Object.entries(OPTIONAL)) if (fs.existsSync(path.join(app, f))) assert.equal(sha256(readBuf(f)), h, f);
});
const iU = css.indexOf('shared table component'), i04b = css.indexOf('FFFL-04b'), u4 = css.slice(iU, i04b);
check('CSS (Columns): .tx-col-hidden hides with !important; the popover honours [hidden]; the popover is positioned under the toolbar; the menu rows, arrows and draggable headers are styled; below 900 px the controls keep a 40 px tap target; one query in the block', () => {
  assert.ok(iU > 0 && i04b > iU);
  assert.ok(rules(u4, '.tx-col-hidden').some(b => b === 'display:none!important'));
  assert.ok(rules(u4, '.tx-pop[hidden]').some(b => b === 'display:none'));
  assert.ok(/position:relative/.test(rules(u4, '.tx-bar')[0]), 'the toolbar is the popover\'s containing block');
  const pop = decls(rules(u4, '.tx-pop')[0]);
  assert.deepEqual([pop.position, pop.right, pop['z-index'], pop.overflow], ['absolute', '0', '6', 'auto']); assert.ok(pop.top.startsWith('calc(100%'), 'under the toolbar'); assert.ok(pop.width.includes('100vw'), 'never wider than the viewport');
  assert.ok(rules(u4, '.tx-menu-move:disabled').some(b => /opacity:\.4/.test(b)));
  assert.ok(rules(u4, '.tx-menu-note').some(b => /grid-column:1\/-1/.test(b)), 'the Team note takes its own line');
  assert.ok(u4.includes('th[draggable=true]{cursor:grab}'));
  const mq = u4.indexOf('@media(max-width:899px){'), wrap = u4.slice(mq, u4.indexOf('\n}', mq) + 2);
  assert.ok(mq > 0 && rules(wrap, '.tx-cols,.tx-reset').some(b => b === 'min-height:40px'));
  assert.ok(rules(wrap, '.tx-menu-move').some(b => b === 'min-width:40px;min-height:40px'));
  assert.equal(u4.split('@media').length - 1, 1, 'no new query');
});
check('CSS (Columns, tap target, regression): below 900 px the menu checkbox label is a 40 px tall row, in the existing max-width:899px block; the label rule outside the query keeps its flex layout and is the only other one', () => {
  const mq = u4.indexOf('@media(max-width:899px){'), wrap = u4.slice(mq, u4.indexOf('\n}', mq) + 2), outside = u4.slice(0, mq);
  assert.ok(mq > 0, 'the below-900 block of the UI4a block');
  assert.deepEqual(rules(wrap, '.tx-menu-label'), ['min-height:40px'], 'the 40px row is inside the query, and only that');
  const base = rules(outside, '.tx-menu-label'); assert.equal(base.length, 1, 'one base rule outside the query');
  const d = decls(base[0]); assert.equal(d.display, 'flex'); assert.equal(d['align-items'], 'center', 'the 20px checkbox stays centred in the taller row'); assert.equal(d['min-height'], undefined, 'no minimum height at 900px and up');
  assert.equal((css.match(/\.tx-menu-label\{/g) || []).length, 2, 'the base rule and the phone rule, nowhere else');
  assert.equal(u4.split('@media').length - 1, 1, 'no new query');
});
check('sheet focus trap (vm, regression): on a table whose only movable column has both arrows disabled, its enabled checkbox is in sheetFocusables, Tab from it wraps to Done, Shift+Tab from Done wraps back to it, only the first and last control are intercepted, and focus that lands outside is brought back', () => {
  const rig = mkRig({ narrow: true });
  const fx = fixture(rig, { view: 'page-standings', label: 'Solo', heads: ['Team', 'Solo'], rows: [['Alpha', '1'], ['Bravo', '2']] });
  rig.flush();
  const sh = rig.ctx.sh, box = openMenu(rig, fx.region), solo = ctl(box, 'Solo', 'box');
  assert.equal(solo.disabled, false); assert.equal(ctl(box, 'Solo', 'up').disabled, true); assert.equal(ctl(box, 'Solo', 'down').disabled, true, 'both arrows of the only movable column are disabled');
  assert.equal(ctl(box, 'Team', 'box').disabled, true); assert.equal(rig.doc.activeElement, solo, 'focus opens on the checkbox');
  assert.deepEqual(Array.from(rig.ctx.sheetFocusables(), n => n === sh.done ? 'done' : n.getAttribute('data-tx-col') + ':' + n.getAttribute('data-tx-ctl')), ['done', 'Solo:box'], 'Done, then the enabled checkbox, in document order');
  const tab = (target, init) => { const ev = new FakeEvent('keydown', { bubbles: true, key: 'Tab', ...init }); target.dispatchEvent(ev); return ev; };
  let ev = tab(solo);
  assert.equal(ev.prevented, true); assert.equal(rig.doc.activeElement, sh.done, 'Tab from the last control wraps to Done');
  ev = tab(sh.done);
  assert.equal(ev.prevented, false, 'Tab from Done (the first control) is left to the browser, which moves on to the checkbox'); assert.equal(rig.doc.activeElement, sh.done);
  ev = tab(sh.done, { shiftKey: true });
  assert.equal(ev.prevented, true); assert.equal(rig.doc.activeElement, solo, 'Shift+Tab from Done wraps to the checkbox');
  ev = tab(solo, { shiftKey: true });
  assert.equal(ev.prevented, false, 'Shift+Tab from the checkbox is left to the browser, which moves to Done'); assert.equal(rig.doc.activeElement, solo);
  solo.dispatchEvent(new FakeEvent('focusin', { bubbles: true })); assert.equal(rig.doc.activeElement, solo, 'focus inside the sheet stays');
  colsBtn(fx.region).dispatchEvent(new FakeEvent('focusin', { bubbles: true })); assert.equal(rig.doc.activeElement, sh.done, 'focus that lands outside the open sheet is brought back in');
  assert.ok(!/button:not\(:disabled\)'\)/.test(between('  function sheetFocusables', '  function openSheet')), 'the selector lists more than buttons');
  for (const s of ['input:not(:disabled)', 'select:not(:disabled)', 'textarea:not(:disabled)']) assert.ok(between('  function sheetFocusables', '  function openSheet').includes(s), s);
});

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) { console.log('FAILED'); process.exitCode = 1; } else console.log('ALL PASS');
