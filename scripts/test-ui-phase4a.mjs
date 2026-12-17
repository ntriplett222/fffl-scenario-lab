// FFFL-UI4a host test: UI handoff Phase 4, part a (the shared table component: sortable headers, Reset, saved sort, wide tables, focus rows, header wrap).
// The helper source of hybrid-preview.js (enhanceTables and everything it calls, wireTables included) runs in a vm against a small fake DOM that has real
// parent/sibling/move semantics, a selector engine for the selectors the helper uses, bubbling and capturing events, a fake localStorage and a queue standing in for
// requestAnimationFrame. A fake Front Office module re-renders its Leaderboard and Draft & keepers views the way front-office.js does (the whole view is replaced on a change
// of #foSort / #foDirection / #foDraftSort), so the dropdown sync, the loop guard and the try limit are exercised end to end. Source checks cover what a vm cannot see
// (CSS, the one-helper rule, the Managers sort removal, classic.html and front-office.js unchanged).
// Run from app/:  node scripts/test-ui-phase4a.mjs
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
const plain = v => JSON.parse(JSON.stringify(v));   // values made in a vm context compare as plain objects

let failed = 0, passed = 0;
function check(name, fn) {
  try { fn(); passed++; console.log('PASS ' + name); }
  catch (e) { failed++; console.log('FAIL ' + name + ': ' + (e && e.message ? e.message.split('\n')[0] : e)); }
}

const CLASSIC_SHA = '0f1e2739e181be732ff3d952a9cce5fcf8c03d15694abac4f517a1c569ef8bee';
const FO_SHA = 'fe1ec21559273b99f4473e0337696d3dab159d16ffda3c39f3b32706191e9c15';   // UI9a re-pin (loading: no ?t=, cache no-cache, shared loader hook); old pin 47eb7267; T1 re-pin (old pin 7d30766f)
const js = read('hybrid-preview.js'), css = resolveTokens(read('hybrid-preview.css')), fo = read('front-office.js'), tracker = read('odds-tracker.js'), mgr = read('hybrid-managers.js');
const MINUS = '−', EN = '–', EM = '—';

const between = (a, b) => { const i = js.indexOf(a); assert.ok(i >= 0, 'found ' + a); const j = js.indexOf(b, i); assert.ok(j > i, 'found ' + b); return js.slice(i, j); };
const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const rules = (src, sel) => [...src.matchAll(new RegExp('(?:^|[\\n}])\\s*' + esc(sel) + '\\{([^}]*)\\}', 'g'))].map(m => m[1]);
const decls = body => Object.fromEntries(body.split(';').map(s => s.trim()).filter(Boolean).map(s => { const i = s.indexOf(':'); return [s.slice(0, i), s.slice(i + 1)]; }));
const strip = s => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/.*$/gm, '$1');

function loadTracker() {
  const ctx = vm.createContext({ FFFL_ODDS: {} });
  vm.runInContext(tracker, ctx, { filename: 'odds-tracker.js' });
  return ctx.FFFL_ODDS_TRACKER;
}
const T = loadTracker();

// The code that runs in the vm: the DOM helpers, the storage helpers (safeGet, TABLE_PREFIX, tableSave, tableKeys, tableClearAll) and the whole table component.
const HELPERS = js.slice(js.indexOf('  function $(id)'), js.indexOf('  function a(label, href, cls)'));
const STORE = between('  function safeGet(key)', '  // Skip saving until');
const TX_ALL = between('  var TX_REGIONS', 'function init()');
const SYNC_SRC = between('  var TX_SYNC = [', '\n  ];');

// ---------------------------------------------------------------- fake DOM
class FakeEvent { constructor(type, init) { this.type = type; this.bubbles = !!(init && init.bubbles); this.target = null; } }
function matchCompound(n, s) {
  if (n.nodeType !== 1) return false;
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
  return true;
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
    this.listeners = {}; this.hidden = false; this.rendered = true; this.colSpan = 1; this.type = ''; this.disabled = false; this._value = ''; this.width = 0;
    this.offsetWidth = 600; this.scrollWidth = 800; this.clientWidth = 390; this.scrollLeft = 0; this.props = {};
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
  // Only a mutation inside the fake document (under its body) is counted and reported to the observers, like a MutationObserver on the page containers: a detached node, such as the
  // clone txVal strips its chips from, is invisible to it.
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
  getBoundingClientRect() { return { width: this.width }; }
}
function makeDoc() {
  const doc = { nodeType: 9, parentNode: null, mutations: 0, observers: [], listeners: {}, activeElement: null };
  doc.notify = () => doc.observers.forEach(f => f());
  doc.createElement = t => new El(doc, t);
  doc.createTextNode = t => new Txt(doc, t);
  doc.body = new El(doc, 'body');
  doc.body.parentNode = doc;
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

// ---------------------------------------------------------------- the rig: the real helper in a vm context
function mkRig(o = {}) {
  const doc = makeDoc(), store = makeStorage(o.seed || {}), queue = [], st = { standings: null }, ui = { team: null };
  store.blocked = !!o.blocked;
  const win = { listeners: {}, addEventListener(t, f) { (this.listeners[t] = this.listeners[t] || []).push(f); } };
  const ctx = vm.createContext({
    document: doc, window: win, localStorage: store, Event: FakeEvent, st, ui, FFFL_ODDS_TRACKER: o.tracker === undefined ? T : o.tracker,
    requestAnimationFrame: f => { queue.push(f); return queue.length; },
    MutationObserver: class { constructor(cb) { doc.observers.push(cb); } observe() {} }
  });
  const hosts = {};
  [['home-view', 'div'], ['trends-page', 'section'], ['ported-page', 'section'], ['fo-page', 'section']].forEach(([id, tag]) => { const h = mkEl(doc, tag); h.id = id; doc.body.appendChild(h); hosts[id] = h; });
  const teamSel = mkEl(doc, 'select'); teamSel.id = 'team-focus'; teamSel.disabled = true;
  [['a', 'The Doug Judyz'], ['c', 'Charlie']].forEach(([v, t]) => { const op = mkEl(doc, 'option', '', t); op.setAttribute('value', v); teamSel.appendChild(op); });
  teamSel.value = 'c';
  doc.body.appendChild(teamSel);
  const pageUpdates = mkEl(doc, 'div', 'ported-view'); pageUpdates.id = 'page-updates';
  const updBody = mkEl(doc, 'div', 'ported-body view'); updBody.id = 'updates';
  pageUpdates.appendChild(updBody);
  hosts['ported-page'].appendChild(pageUpdates);
  vm.runInContext(HELPERS + '\n' + STORE + '\n' + TX_ALL, ctx, { filename: 'hybrid-preview.js (UI4a slices)' });
  ctx.wireTables();
  const flush = (limit = 40) => {
    let n = 0;
    while (queue.length) { if (++n > limit) throw new Error('the table pass did not settle in ' + limit + ' passes'); queue.splice(0).forEach(f => f()); }
    return n;
  };
  return { ctx, doc, win, store, hosts, teamSel, st, ui, pageUpdates, updBody, flush };
}
const mkEl = (doc, tag, cls, text) => { const n = doc.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
function fillCell(td, spec) {
  const doc = td.doc;
  if (spec !== null && typeof spec === 'object') {
    if (spec.input) { td.appendChild(mkEl(doc, 'input')); return; }
    if (spec.grade) { td.appendChild(mkEl(doc, 'span', 'fo-grade', spec.grade)); td.appendChild(mkEl(doc, 'small', '', spec.note)); return; }
    td.textContent = spec.text == null ? '' : spec.text;
    if (spec.chip) td.appendChild(mkEl(doc, 'span', 'pv-chip', spec.chip));
  } else td.textContent = spec;
}
function mkBody(doc, rows, o = {}) {
  const tb = mkEl(doc, 'tbody');
  rows.forEach(r => {
    const tr = mkEl(doc, 'tr', !Array.isArray(r) && r.cls ? r.cls : '');
    (Array.isArray(r) ? r : r.cells).forEach((c, i) => {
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
  if (o.caption) t.appendChild(mkEl(doc, 'caption', '', o.caption));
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
const ariaOf = t => headCells(t).map(c => c.getAttribute('aria-sort'));
const btnOf = (t, i) => headCells(t)[i].querySelector('.tx-sort');
const thBy = (t, text) => headCells(t).find(c => { const b = c.querySelector('.tx-sort'); return b && b.textContent === text; });
const barOf = region => { const b = region.previousElementSibling; return b && b.classList.contains('tx-bar') ? b : null; };
// UI4b: the toolbar is always shown (it holds Columns); the 4a "toolbar hidden at the default" intent is now "the Reset table button is hidden at the default".
const resetOf = region => barOf(region).querySelector('.tx-reset');
const press = (rig, b) => { b.click(); return rig.flush(); };
const tick = rig => { rig.doc.notify(); return rig.flush(); };
const json = (col, dir) => JSON.stringify({ sort: { col, dir } });

// ---------------------------------------------------------------- fixture A: a Standings-like table with every kind of cell
const A_HEADS = ['Team', 'Record', 'PF', 'Change', { text: 'Chance' }, 'Grade', 'Seed', 'Streak', 'Note', 'Empty'];
const A_NAMES = ['The Doug Judyz', 'alpha', 'Charlie', 'The Beta', 'Echo'];
const A_ROWS = [
  [A_NAMES[0], '7' + EN + '6', '1,201.5', '+3.1', '54.2%', 'B 85.95', '4', 'W2', 'x', ''],
  [A_NAMES[1], '9' + EN + '4', '1,350.2', MINUS + '2.5', EM, 'A 91.2', '1', 'L1', EM, ''],
  [A_NAMES[2], '7-6', '1,100', MINUS + '0.5', '54.2%', 'B 85.95', '3', 'W2', '', ''],
  [A_NAMES[3], '10' + EN + '3', '900.7', '+3.1', '10%', 'F 40', '2', 'L3', EM, ''],
  [A_NAMES[4], EM, EM, EM, EM, EM, EM, EM, 'y', '']
];
// [column, header, order of the A_ROWS indexes on the first click (best), on the second (reversed), aria-sort on the first, on the second]
const A_EXPECT = [
  [0, 'Team', [1, 3, 2, 0, 4], [4, 0, 2, 3, 1], 'ascending', 'descending'],
  [1, 'Record', [3, 1, 0, 2, 4], [0, 2, 1, 3, 4], 'descending', 'ascending'],
  [2, 'PF', [1, 0, 2, 3, 4], [3, 2, 0, 1, 4], 'descending', 'ascending'],
  [3, 'Change', [0, 3, 2, 1, 4], [1, 2, 0, 3, 4], 'descending', 'ascending'],
  [4, 'Chance', [0, 2, 3, 1, 4], [3, 0, 2, 1, 4], 'descending', 'ascending'],
  [5, 'Grade', [1, 0, 2, 3, 4], [3, 0, 2, 1, 4], 'descending', 'ascending'],
  [6, 'Seed', [1, 3, 2, 0, 4], [0, 2, 3, 1, 4], 'ascending', 'descending'],
  [7, 'Streak', [0, 2, 1, 3, 4], [3, 1, 0, 2, 4], 'descending', 'ascending'],
  [8, 'Note', [0, 4, 1, 2, 3], [4, 0, 1, 2, 3], 'ascending', 'descending']
];
const KEY_A = 'fffl-table-v1:standings:Standings';
function aRig(o = {}) {
  const rig = mkRig(o);
  const fx = fixture(rig, { view: 'page-standings', heads: A_HEADS, rows: A_ROWS, label: 'Standings' });
  rig.flush();
  return { rig, ...fx };
}

// ---------------------------------------------------------------- fake Front Office module (re-renders the whole view like front-office.js render())
const LB_FIELDS = [['lineupEfficiencyPct', 'Lineup efficiency'], ['draftRoundPeerMeanDelta', 'Draft value vs. round peers'], ['recoverablePoints', 'Recoverable points'], ['hindsightReversibleLosses', 'Reversible losses'],
  ['scheduleLuckWins', 'Schedule luck'], ['acquisitionUtilizationPct', 'Acquisition utilization'], ['points', 'Points scored']];
const LB_COLS = { lineupEfficiencyPct: 'Lineup efficiency', draftRoundPeerMeanDelta: 'Draft value vs. round peers', recoverablePoints: 'Recoverable', hindsightReversibleLosses: 'Reversible losses',
  scheduleLuckWins: 'Schedule luck', acquisitionUtilizationPct: 'Acquisition utilization', points: 'Points scored' };
const LB_HEAD = ['Rank', 'Team', 'Record', 'Lineup efficiency', 'Draft value vs. round peers', 'Waiver + FA points', 'Recoverable', 'Reversible losses', 'Schedule luck'];
const LB_TEAMS = [
  { n: 'Alpha', rec: '9' + EN + '4', lineupEfficiencyPct: 80, draftRoundPeerMeanDelta: 2, waiver: 10, recoverablePoints: 30, hindsightReversibleLosses: 1, scheduleLuckWins: 0.5, acquisitionUtilizationPct: 61.5, points: 1300 },
  { n: 'Bravo', rec: '8' + EN + '5', lineupEfficiencyPct: 90, draftRoundPeerMeanDelta: -1, waiver: 40, recoverablePoints: 10, hindsightReversibleLosses: 3, scheduleLuckWins: -1.5, acquisitionUtilizationPct: 70, points: 1200 },
  { n: 'Charlie', rec: '7' + EN + '6', lineupEfficiencyPct: 70, draftRoundPeerMeanDelta: 3.5, waiver: 20, recoverablePoints: 20, hindsightReversibleLosses: 2, scheduleLuckWins: 2.5, acquisitionUtilizationPct: 50, points: 1500 },
  { n: 'Delta', rec: '6' + EN + '7', lineupEfficiencyPct: 85, draftRoundPeerMeanDelta: 0, waiver: 30, recoverablePoints: 40, hindsightReversibleLosses: 0, scheduleLuckWins: 1, acquisitionUtilizationPct: 55.5, points: 1400 }
];
// Team names in the module's own order (highest first) for each Rank-by value.
const LB_DESC = {
  lineupEfficiencyPct: ['Bravo', 'Delta', 'Alpha', 'Charlie'], draftRoundPeerMeanDelta: ['Charlie', 'Alpha', 'Delta', 'Bravo'], recoverablePoints: ['Delta', 'Alpha', 'Charlie', 'Bravo'],
  hindsightReversibleLosses: ['Bravo', 'Charlie', 'Alpha', 'Delta'], scheduleLuckWins: ['Charlie', 'Delta', 'Alpha', 'Bravo'], acquisitionUtilizationPct: ['Bravo', 'Alpha', 'Delta', 'Charlie'],
  points: ['Charlie', 'Delta', 'Alpha', 'Bravo']
};
const KEY_LB = 'fffl-table-v1:foleague:League comparison', KEY_DR = 'fffl-table-v1:fodraft:Draft and keeper report';
const signed = v => (v > 0 ? '+' : v < 0 ? MINUS : '') + Math.abs(v).toFixed(1);
function mkSelect(doc, id, options, value) {
  const s = mkEl(doc, 'select'); s.id = id;
  options.forEach(([v, t]) => { const op = mkEl(doc, 'option', '', t); op.setAttribute('value', v); s.appendChild(op); });
  s.value = value;
  return s;
}
function mountFo(rig, view, rootId, label, state, build, handles, o = {}) {
  const doc = rig.doc, fo = { S: state, changes: 0 };
  const v = mkEl(doc, 'div', 'fo-view'); v.id = 'page-' + view; rig.hosts['fo-page'].appendChild(v);
  const root = mkEl(doc, 'div', 'view'); root.id = rootId; v.appendChild(root);
  fo.render = () => {
    const { controls, table } = build(doc, state);
    root.kids.slice().forEach(k => root.removeChild(k));
    const section = mkEl(doc, 'section', 'panel fo-panel');
    controls.forEach(c => section.appendChild(c));
    const region = mkEl(doc, 'div', 'fo-scroll'); region.setAttribute('role', 'region'); region.setAttribute('aria-label', label);
    region.appendChild(table); section.appendChild(region); root.appendChild(section);
    if (doc.activeElement && !doc.body.contains(doc.activeElement)) doc.activeElement = doc.body;   // a focused element that was replaced: focus falls back to the body
  };
  doc.addEventListener('change', e => {
    if (!handles.includes(e.target.id)) return;
    fo.changes++;
    if (!state.ignore) state[e.target.id] = e.target.value;
    fo.render();
  });
  fo.table = () => root.querySelector('table');
  fo.region = () => root.querySelector('.fo-scroll');
  fo.sel = id => root.querySelector('#' + id);
  fo.user = (id, value) => { const s = fo.sel(id); s.value = value; s.dispatchEvent(new FakeEvent('change', { bubbles: true })); rig.flush(); };
  fo.render();
  return fo;
}
function mountLeaderboard(rig, o = {}) {
  const S = { foSort: 'lineupEfficiencyPct', foDirection: 'desc', ignore: !!o.ignore };
  const K = { lineupEfficiencyPct: 'Lineup efficiency', draftRoundPeerMeanDelta: 'Draft value vs. round peers', recoverablePoints: 'Recoverable', hindsightReversibleLosses: 'Reversible losses', scheduleLuckWins: 'Schedule luck' };
  const build = (doc, s) => {
    const sort = s.foSort, asc = s.foDirection === 'asc';
    const list = LB_TEAMS.slice().sort((a, b) => (asc ? a[sort] - b[sort] : b[sort] - a[sort]) || (a.n < b.n ? -1 : 1));
    const keyCol = (a, q) => {   // the module's own keyCol: the Rank-by column moves to index 2; the two measures that have no column are inserted there
      const at = LB_HEAD.indexOf(K[sort]);
      if (sort === 'acquisitionUtilizationPct') a.splice(2, 0, q ? q.acquisitionUtilizationPct.toFixed(1) + '%' : 'Acquisition utilization');
      else if (sort === 'points') a.splice(2, 0, q ? String(q.points) : 'Points scored');
      else if (at > 2) a.splice(2, 0, a.splice(at, 1)[0]);
      return a;
    };
    const rows = list.map((q, i) => keyCol([String(i + 1), q.n, q.rec, q.lineupEfficiencyPct.toFixed(1) + '%', signed(q.draftRoundPeerMeanDelta), String(q.waiver), String(q.recoverablePoints),
      String(q.hindsightReversibleLosses), signed(q.scheduleLuckWins)], q));
    return {
      controls: [mkEl(doc, 'div', 'fo-controls')].map(c => { c.appendChild(mkSelect(doc, 'foSort', LB_FIELDS, s.foSort)); c.appendChild(mkSelect(doc, 'foDirection', [['desc', 'Highest first'], ['asc', 'Lowest first']], s.foDirection)); return c; }),
      table: mkTable(doc, keyCol(LB_HEAD.slice()), rows, { tableClass: 'fo-table' })
    };
  };
  return mountFo(rig, 'foleague', 'foleague', 'League comparison', S, build, ['foSort', 'foDirection'], o);
}
const DR_HEAD = ['Pick', 'Round', 'Player', 'Type', 'Starts', 'Weeks held', 'Starter pts', 'Draft value vs. round peers', 'Position'];
const DR = [
  { pick: 1, round: 1, name: 'Aa', type: 'Draft', starts: 5, weeks: 10, pts: 120.5, delta: 2, pos: 'RB' }, { pick: 2, round: 1, name: 'Bb', type: 'Keeper', starts: 3, weeks: 8, pts: 200, delta: -1.5, pos: 'WR' },
  { pick: 3, round: 2, name: 'Cc', type: 'Draft', starts: 4, weeks: 9, pts: 90, delta: null, pos: 'QB' }, { pick: 4, round: 2, name: 'Dd', type: 'Draft', starts: 6, weeks: 12, pts: 150, delta: 5, pos: 'TE' }
];
function mountDraft(rig, o = {}) {
  const S = { foDraftSort: 'pick', ignore: !!o.ignore };
  const build = (doc, s) => {
    const l = DR.slice().sort((a, b) => s.foDraftSort === 'points' ? b.pts - a.pts : s.foDraftSort === 'delta' ? (b.delta ?? -Infinity) - (a.delta ?? -Infinity) : a.pick - b.pick);
    return {
      controls: [mkSelect(doc, 'foDraftSort', [['pick', 'Pick order'], ['points', 'Starter points'], ['delta', 'Draft value vs. round peers']], s.foDraftSort)],
      table: mkTable(doc, DR_HEAD, l.map(z => [String(z.pick), String(z.round), z.name, z.type, String(z.starts), String(z.weeks), z.pts.toFixed(1), z.delta == null ? EM : signed(z.delta), z.pos]), { tableClass: 'fo-table' })
    };
  };
  return mountFo(rig, 'fodraft', 'fodraft', 'Draft and keeper report', S, build, ['foDraftSort'], o);
}
function lbRig(o = {}) { const rig = mkRig(o), lb = mountLeaderboard(rig, o); rig.flush(); return { rig, lb }; }
function drRig(o = {}) { const rig = mkRig(o), dr = mountDraft(rig, o); rig.flush(); return { rig, dr }; }

// ================================================================ 1 static: unchanged files, one helper, storage, mapping
check('classic.html is byte-identical to the Phase 3 baseline (sha256 0f1e2739...) and front-office.js is the FFFL-UI8c version (sha256 47eb7267..., the UI7c pin was 4b063e8d..., the Phase 3 baseline aad2af17...)', () => {
  assert.equal(sha256(readBuf('scripts/fixtures/classic-original.html')), CLASSIC_SHA);   // FFFL-UI10b: classic.html is a redirect now; the fixture holds the original's bytes
  assert.equal(sha256(readBuf('front-office.js')), FO_SHA);
});
check('one shared helper and one class family: enhanceTables is defined once, no other file calls or copies it or makes a tx- class or an aria-sort, and the helper holds no per-table code outside the TX_SYNC table', () => {
  assert.equal((js.match(/function enhanceTables\(/g) || []).length, 1, 'defined once');
  for (const f of fs.readdirSync(app).filter(f => /\.(js|css|html)$/.test(f) && !/^hybrid-preview\.(js|css)$/.test(f))) {
    const src = read(f);
    assert.ok(!/enhanceTables\s*\(/.test(src), f + ': no copy or call of the helper');
    assert.ok(!/\btx-[a-z]/.test(src), f + ': no tx- class');
    assert.ok(!src.includes('aria-sort'), f + ': no aria-sort of its own');
  }
  const family = ['tx-sort', 'tx-bar', 'tx-reset', 'tx-reset-all', 'tx-all-bar', 'tx-sorted', 'tx-long', 'tx-focus'];
  for (const c of [...family, 'tx-pin-lead']) assert.ok(js.includes(c), 'script: ' + c);
  for (const c of family) assert.ok(css.includes('.' + c), 'css: ' + c);
  const generic = strip(TX_ALL.replace(SYNC_SRC, ''));
  assert.ok(generic.length > 4000, 'the generic helper code was found');
  assert.ok(!/foleague|fodraft|foSort|foDraftSort|foDirection|League comparison|Draft and keeper/.test(generic), 'only TX_SYNC names a Front Office table or select');
  const doc = js.slice(js.indexOf('Shared table helper'), js.indexOf('var TX_REGIONS'));   // the documentation comment sits just before the TX_ALL slice
  assert.ok(doc.length > 2000 && doc.includes('4b') && doc.includes('Columns'), 'documented as the base the Columns menu and reordering (4b) extend');
});
check('storage: one key family fffl-table-v1:<table id>; tableSave, tableKeys, tableClearAll and safeGet wrap every storage call in try/catch; the component itself never touches storage; its only write path is tableSave', () => {
  assert.ok(js.includes("var TABLE_PREFIX = 'fffl-table-v1:';"));
  assert.equal([...js.matchAll(/'fffl-table-v1:[^']*'/g)].length, 1, 'the prefix is written once');
  for (const name of ['safeGet', 'tableSave', 'tableKeys', 'tableClearAll']) {
    const i = js.indexOf('function ' + name + '('), body = js.slice(i, js.indexOf('\n  function ', i + 10));
    assert.ok(i > 0, name);
    assert.ok(/try \{/.test(body) && /catch \(e\)/.test(body), name + ' has try/catch');
    assert.ok(body.indexOf('try {') < body.indexOf('localStorage.'), name + ': the first storage call is inside the try');
  }
  assert.ok(!/localStorage|sessionStorage|indexedDB|document\.cookie/.test(TX_ALL), 'the component reaches storage only through safeGet, tableSave and tableClearAll');
  assert.ok(TX_ALL.includes('safeGet(TABLE_PREFIX + id)') && TX_ALL.includes('tableSave(id, Object.keys(v).length ? v : null);') && TX_ALL.includes('tableClearAll();'));   // UI4b: the state object, written by txPersist
  assert.equal((TX_ALL.match(/tableSave\(/g) || []).length, 1, 'one write path (txPersist, which txSet, txClear and the column choices all go through)');
});
check('dropdown sync mapping: TX_SYNC names exactly the Leaderboard (#foSort + #foDirection) and Draft & keepers (#foDraftSort) pairs; every value and header text exists in front-office.js and the defaults are its own', () => {
  const sync = plain(mkRig().ctx.TX_SYNC);
  assert.deepEqual(sync.map(m => m.id), ['foleague:League comparison', 'fodraft:Draft and keeper report']);
  const [lg, dr] = sync;
  assert.deepEqual([lg.field, lg.dir, lg.dflt], ['foSort', 'foDirection', 'lineupEfficiencyPct']);
  assert.deepEqual([dr.field, dr.dir, dr.dflt], ['foDraftSort', null, 'pick']);
  assert.ok(fo.includes("sort='lineupEfficiencyPct',sortAsc=false") && fo.includes("draftSort='pick'"), 'the module defaults');
  const fields = plain(vm.runInNewContext('(' + fo.match(/if\(v==='foleague'\)\{const fields=(\[\[[\s\S]*?\]\]),K=/)[1] + ')'));
  assert.deepEqual(Object.keys(lg.cols), fields.map(f => f[0]), 'all 7 Rank-by values, in the module order');
  assert.deepEqual(lg.cols, LB_COLS);
  for (const h of Object.values(lg.cols)) assert.ok(fo.includes("'" + h + "'"), 'header text in front-office.js: ' + h);
  assert.ok(fo.includes("select('foDirection','Direction',[['desc','Highest first'],['asc','Lowest first']],sortAsc?'asc':'desc')"), 'desc = Highest first is the best-first state');
  assert.ok(fo.includes("select('foDraftSort','Sort by',[['pick','Pick order'],['points','Starter points'],['delta','Draft value vs. round peers']],draftSort)"));
  assert.deepEqual(dr.cols, { pick: 'Pick', points: 'Starter pts', delta: 'Draft value vs. round peers' });
  for (const h of Object.values(dr.cols)) assert.ok(fo.includes("'" + h + "'"), 'header text in front-office.js: ' + h);
  assert.ok(fo.includes("case 'foSort':sort=e.target.value;break;case 'foDirection':sortAsc=e.target.value==='asc';break;") && fo.includes("case 'foDraftSort':draftSort=e.target.value;break;"), 'the document change listener the helper drives');
});
check('Managers sort removal: hybrid-managers.js keeps no header sort of its own (no mg-sort, data-sort, aria-sort, S.sort, S.desc, sortHead); plain headers, rows in the seed order; the pure sortRows stays; .mg-sort is gone from the CSS', () => {
  for (const w of ['mg-sort', 'data-sort', 'aria-sort', 'S.sort', 'S.desc', 'sortHead', 'dataset.sort']) assert.ok(!mgr.includes(w), w);
  const state = mgr.match(/const S = \{[\s\S]*?\n    \};/)[0];
  assert.ok(!/\bsort:|\bdesc:/.test(state), 'no sort state');
  assert.ok(mgr.includes("const visibleRows = () => sortRows(search(S.rows, S.query), 'seed', false);"), 'default seed order');
  assert.ok(mgr.includes('th = k => `<th scope="col">${esc(h(k))}</th>`'), 'plain header cell');
  assert.ok(mgr.includes('<th scope="col">${esc(TEXT.compareHead)}</th>${th(\'seed\')}${th(\'name\')}<th scope="col">${esc(TEXT.managerHead)}</th>'), 'the head row');
  assert.ok(mgr.includes('sortRows'), 'the pure sort stays (tested in test-hybrid-managers.mjs)');
  assert.ok(!css.replace(/\/\*[\s\S]*?\*\//g, '').includes('mg-sort'), 'no CSS rule of the old button is left (a comment may still name it)');
  assert.ok(css.includes('#page-managers .mg-table tr.focused td{background:#173943}'), 'the rest of the Managers CSS stays');
});

// ================================================================ 2 parsing and ordering rules
check('cell reading (vm txParse): blanks, %, pts, pp, signs incl. U+2212, thousands separators, arrows, records by wins (a tie counts half a win) then fewer losses, grades by their number, streaks W/L/T, text', () => {
  const { ctx } = mkRig(), P = (s, h = '') => plain(ctx.txParse(s, h));
  for (const s of ['', EM, EN, '-', '…', 'N/A', 'n/a']) assert.equal(P(s), null, JSON.stringify(s) + ' is blank');
  assert.deepEqual(P('58.3%'), { v: 58.3 }); assert.deepEqual(P('0%'), { v: 0 }); assert.deepEqual(P('.5'), { v: 0.5 });
  assert.deepEqual(P('12 pts'), { v: 12 }); assert.deepEqual(P('3 pp'), { v: 3 });
  assert.deepEqual(P('+3.1'), { v: 3.1 }); assert.deepEqual(P(MINUS + '2.5'), { v: -2.5 }); assert.deepEqual(P('-4'), { v: -4 });
  assert.deepEqual(P('1,234.5'), { v: 1234.5 }); assert.deepEqual(P('12,345'), { v: 12345 });
  assert.deepEqual(P('↑ 2'), { v: 2 }); assert.deepEqual(P('↓ 2'), { v: -2 }); assert.deepEqual(P('▲3'), { v: 3 }); assert.deepEqual(P('▼3'), { v: -3 });
  assert.ok(P('<0.1%').v < 0.1 && P('>99.9%').v > 99.9, 'clamped labels sit just beside their number');
  assert.deepEqual(P('#3'), { v: 3 });
  assert.deepEqual(P('7' + EN + '6'), { v: 6994 }); assert.deepEqual(P('7-6'), { v: 6994 }); assert.deepEqual(P('10' + EN + '3'), { v: 9997 }); assert.deepEqual(P('7' + EN + '6' + EN + '1'), { v: 7494 });   // FFFL-T1 A1: a tie is half a win, (7 + 0.5) * 1000 - 6 (was 6994, the tie ignored)
  assert.ok(P('9' + EN + '4').v > P('8' + EN + '5').v && P('8' + EN + '5').v > P('8' + EN + '6').v, 'wins first, then fewer losses');
  assert.deepEqual(P('3' + EN + '5', 'Weeks held'), { s: '3' + EN + '5' }, 'a weeks range is text, not a record');
  assert.deepEqual(P('B 85.95'), { v: 85.95 }); assert.deepEqual(P('A' + MINUS + ' 91.2'), { v: 91.2 }); assert.deepEqual(P('B+ 85'), { v: 85 }); assert.deepEqual(P('F 40'), { v: 40 });
  assert.deepEqual(P('W3', 'Streak'), { v: 3 }); assert.deepEqual(P('L2', 'Streak'), { v: -2 }); assert.deepEqual(P('T1', 'Streak'), { v: 0 }); assert.deepEqual(P('W12', 'Streak'), { v: 12 });
  assert.deepEqual(P('L2'), { s: 'L2' }, 'without a Streak header L2 is text');
  assert.deepEqual(P('Alpha'), { s: 'Alpha' }); assert.deepEqual(P('The Doug Judyz'), { s: 'The Doug Judyz' });
});
check('first-click direction: rank, seed, place, pick, week, W<n>, projected rank and # headers are lowest first; every other header is highest first or A-Z', () => {
  const { ctx } = mkRig(), low = h => ctx.TX_RANK.test(h) || ctx.TX_LOW.test(h);
  for (const h of ['Rank', 'Seed', 'Seed / place', 'Seed today', 'Place', '#', 'Pick', 'Week', 'W5', 'Projected rank', 'W5 projected rank']) assert.equal(low(h), true, h);
  for (const h of ['Chance', 'Record', 'PF', 'Points scored', 'Weeks held', 'Starter pts', 'Team', 'Round', 'Streak', 'Lineup efficiency']) assert.equal(low(h), false, h);
});
check('sort cycle (vm): every column goes best -> reversed -> default order; names A-Z ignoring case and a leading "The", Seed lowest first, other numbers highest first; %, U+2212, records, grades, streaks, thousands read as numbers; "—" and blank cells last in both directions; ties keep the default order; aria-sort only on the active column', () => {
  const { rig, table: t } = aRig();
  assert.deepEqual(colText(t), A_NAMES, 'rendered order');
  assert.deepEqual(ariaOf(t), headCells(t).map(() => null), 'no aria-sort at the default order');
  for (const [i, h, best, rev, ab, ar] of A_EXPECT) {
    const b = btnOf(t, i);
    assert.ok(b, h + ' has a header button');
    assert.equal(b.textContent, h);
    press(rig, b);
    assert.deepEqual(colText(t), best.map(k => A_NAMES[k]), h + ': first click, best first');
    assert.deepEqual(ariaOf(t), headCells(t).map((_, k) => k === i ? ab : null), h + ': aria-sort on this header only (best)');
    press(rig, b);
    assert.deepEqual(colText(t), rev.map(k => A_NAMES[k]), h + ': second click, reversed');
    assert.deepEqual(ariaOf(t), headCells(t).map((_, k) => k === i ? ar : null), h + ': aria-sort (reversed)');
    press(rig, b);
    assert.deepEqual(colText(t), A_NAMES, h + ': third click, default order');
    assert.deepEqual(ariaOf(t), headCells(t).map(() => null), h + ': aria-sort gone at the default order');
  }
});
check('sort cycle: choosing another column leaves one sorted column (the old aria-sort goes); a "The" name sorts under its next word; team names use FFFL_ODDS_TRACKER.sortTeamsAZ, with the same rule when the module is absent', () => {
  const { rig, table: t } = aRig();
  press(rig, btnOf(t, 6));   // Seed
  press(rig, btnOf(t, 1));   // Record
  assert.deepEqual(ariaOf(t), headCells(t).map((_, k) => k === 1 ? 'descending' : null));
  assert.deepEqual(colText(t), [3, 1, 0, 2, 4].map(k => A_NAMES[k]));
  assert.equal(rig.store.map.get(KEY_A), json('Record', 'best'), 'one state per table');
  const best = [1, 3, 2, 0, 4].map(k => A_NAMES[k]), rev = [4, 0, 2, 3, 1].map(k => A_NAMES[k]);
  assert.equal(best[1], 'The Beta', '"The Beta" sorts as Beta, between alpha and Charlie');
  let calls = 0;
  const spy = { sortTeamsAZ: list => { calls++; return T.sortTeamsAZ(list); } };
  const s = aRig({ tracker: spy });
  press(s.rig, btnOf(s.table, 0));
  assert.ok(calls >= 1, 'sortTeamsAZ was called');
  assert.deepEqual(colText(s.table), best);
  const n = aRig({ tracker: null });
  press(n.rig, btnOf(n.table, 0)); assert.deepEqual(colText(n.table), best, 'fallback, best');
  press(n.rig, btnOf(n.table, 0)); assert.deepEqual(colText(n.table), rev, 'fallback, reversed');
});
check('header markup (vm): each header with content is a button.tx-sort (type=button) inside its th holding the label; a help "?" stays beside it; a column with no content gets none; one button per th after repeated passes', () => {
  const { rig, table: t } = aRig();
  const th0 = headCells(t)[0];
  assert.equal(th0.kids.length, 1); assert.equal(th0.kids[0].tag, 'button'); assert.equal(th0.kids[0].type, 'button'); assert.equal(th0.kids[0].className, 'tx-sort'); assert.equal(th0.textContent, 'Team');
  assert.equal(th0.getAttribute('scope'), 'col', 'the th keeps its attributes');
  const th4 = headCells(t)[4];
  assert.deepEqual(th4.kids.map(k => k.tag), ['button', 'span']); assert.equal(th4.kids[0].textContent, 'Chance'); assert.equal(th4.kids[1].classList.contains('mh-info'), true, 'the help button stays beside the sort button');
  const th9 = headCells(t)[9];
  assert.equal(th9.querySelector('.tx-sort'), null, 'an empty column has no button'); assert.equal(th9.kids.length, 1); assert.equal(th9.kids[0].nodeType, 3); assert.equal(th9.textContent, 'Empty');
  for (let i = 0; i < 3; i++) tick(rig);
  headCells(t).forEach((th, k) => assert.equal(th.querySelectorAll('.tx-sort').length, k === 9 ? 0 : 1, 'column ' + k));
  assert.ok(headCells(t).every(th => !th.hasAttribute('aria-sort')));
});
check('rows outside the header grid (vm): a row with another cell count is a decoration, hidden while a sort is on (the playoff cutoff line); a "cut" row stays a data row; .tx-sorted marks the sorted table; the default order shows it all again', () => {
  const rig = mkRig();
  const fx = fixture(rig, { view: 'page-overview', label: 'Projected playoff picture', heads: ['Seed / place', 'Team', 'Playoffs'],
    rows: [['1', 'Alpha', '90%'], ['2', 'Bravo', '80%'], { cells: ['3', 'Charlie', '70%'], cls: 'cut' }, { cells: ['Playoff cutoff'], cls: 'cutline' }, ['4', 'Delta', '60%']] });
  rig.flush();
  const t = fx.table, deco = t.tBodies[0].rows[3];
  assert.equal(deco.cells.length, 1); assert.equal(deco.hidden, false); assert.equal(t.classList.contains('tx-sorted'), false);
  press(rig, btnOf(t, 1));
  assert.equal(deco.hidden, true, 'hidden while sorted'); assert.equal(t.classList.contains('tx-sorted'), true);
  assert.deepEqual(colText(t, 1), ['Alpha', 'Bravo', 'Charlie', 'Delta']);
  press(rig, btnOf(t, 1));
  assert.deepEqual(colText(t, 1), ['Delta', 'Charlie', 'Bravo', 'Alpha'], 'reversed');
  assert.deepEqual(dataRows(t).map(r => r.classList.contains('cut')), [false, true, false, false], 'the cut row moves with its team');
  assert.equal(t.tBodies[0].rows.length, 5, 'nothing is removed'); assert.equal(deco.hidden, true);
  assert.deepEqual(deco.cells[0].classList.names(), [], 'a decoration row is not pinned');
  press(rig, btnOf(t, 1));
  assert.equal(deco.hidden, false, 'shown again'); assert.equal(t.classList.contains('tx-sorted'), false); assert.deepEqual(colText(t, 1), ['Alpha', 'Bravo', 'Charlie', 'Delta']);
});
check('Managers-like table (vm): the checkbox column has no button; an all-equal Manager column and a two-value Division column keep ties in the default order in both directions; Seed and Record follow the rules', () => {
  const rig = mkRig();
  const M = 'Needs league access';
  const fx = fixture(rig, { view: 'page-managers', label: 'Managers', heads: ['Compare', 'Seed', 'Team', 'Manager', 'Division', 'Record'],
    rows: [[{ input: true }, '1', 'Alpha', M, 'East', '9' + EN + '4'], [{ input: true }, '2', 'bravo', M, 'West', '8' + EN + '5'], [{ input: true }, '3', 'The Charlie', M, 'East', '7' + EN + '6'], [{ input: true }, '4', 'Delta', M, 'West', '6' + EN + '7']] });
  rig.flush();
  const t = fx.table, def = ['Alpha', 'bravo', 'The Charlie', 'Delta'], pick = idx => idx.map(k => def[k]);
  assert.equal(btnOf(t, 0), null, 'Compare has no button'); assert.equal(headCells(t)[0].textContent, 'Compare');
  const cyc = (i, best, rev) => { press(rig, btnOf(t, i)); assert.deepEqual(colText(t, 2), pick(best), 'col ' + i + ' best'); press(rig, btnOf(t, i)); assert.deepEqual(colText(t, 2), pick(rev), 'col ' + i + ' reversed'); press(rig, btnOf(t, i)); assert.deepEqual(colText(t, 2), def); };
  cyc(3, [0, 1, 2, 3], [0, 1, 2, 3]);   // all equal: ties keep the default order both ways
  cyc(4, [0, 2, 1, 3], [1, 3, 0, 2]);   // East East West West: ties in default order both ways
  cyc(1, [0, 1, 2, 3], [3, 2, 1, 0]);   // Seed lowest first
  cyc(5, [0, 1, 2, 3], [3, 2, 1, 0]);   // Record highest first
  cyc(2, [0, 1, 2, 3], [3, 2, 1, 0]);   // Team A-Z (already A-Z)
  assert.equal(rig.store.map.size, 0, 'back at the default: no key left');
});

// ================================================================ 3 re-apply after a render, no loop
check('re-apply after a render (vm): the active sort is applied again to new rows (body replaced, table replaced, whole view replaced), with its arrow, one toolbar and the saved state', () => {
  const { rig, view, region, table: t } = aRig();
  press(rig, btnOf(t, 6));   // Seed, best first
  const want = [1, 3, 2, 0, 4].map(k => A_NAMES[k]);
  const rows2 = [A_ROWS[2], A_ROWS[0], A_ROWS[4], A_ROWS[1], A_ROWS[3]];   // a render that comes back in another default order
  const t2 = mkTable(rig.doc, A_HEADS, rows2);
  region.removeChild(t); region.appendChild(t2); rig.flush();
  assert.deepEqual(colText(t2), want, 'table replaced');
  assert.deepEqual(ariaOf(t2), headCells(t2).map((_, k) => k === 6 ? 'ascending' : null));
  assert.equal(t2.getAttribute('data-tx-id'), 'standings:Standings');
  assert.equal(view.children.filter(c => c.classList.contains('tx-bar')).length, 1, 'one toolbar');
  assert.equal(resetOf(region).hidden, false);
  const tb = t2.tBodies[0], tb2 = mkBody(rig.doc, [A_ROWS[4], A_ROWS[3], A_ROWS[2], A_ROWS[1], A_ROWS[0]]);   // only the body replaced
  t2.removeChild(tb); t2.appendChild(tb2); rig.flush();
  assert.deepEqual(colText(t2), want, 'body replaced');
  view.kids.slice().forEach(k => view.removeChild(k));   // the whole view replaced, toolbar included
  const fx = fixture(rig, { view: 'page-standings', heads: A_HEADS, rows: A_ROWS.slice().reverse(), label: 'Standings' });
  rig.flush();
  assert.deepEqual(colText(fx.table), want, 'view replaced');
  assert.equal(view.children.filter(c => c.classList.contains('tx-bar')).length, 1);
  assert.equal(resetOf(fx.region).hidden, false, 'Reset table is shown again');
  assert.equal(rig.store.map.get(KEY_A), json('Seed', 'best'));
});
check('no observer loop (vm): a pass over a settled table changes no child list; a sort settles in at most three passes; reordering and the first pass are the only DOM changes', () => {
  const { rig, table: t } = aRig();
  for (const i of [6, 0]) {
    const n = press(rig, btnOf(t, i));
    assert.ok(n <= 3, 'a click settles in ' + n + ' passes');
    const m0 = rig.doc.mutations, k = tick(rig);
    assert.equal(k, 1, 'one pass for one mutation');
    assert.equal(rig.doc.mutations, m0, 'the settled pass touched no child list');
  }
});

// ================================================================ 4 Reset, saved state, storage
check('Reset table (vm): a toolbar before the region, hidden at the default order, shown after a sort, restores the default and removes the key', () => {
  const { rig, view, region, table: t } = aRig();
  const bar = barOf(region), reset = bar.querySelector('.tx-reset');
  assert.equal(view.children[0], bar, 'the toolbar sits directly before the region');
  assert.equal(reset.textContent, 'Reset table'); assert.equal(reset.type, 'button');
  assert.equal(bar.getAttribute('data-tx-for'), 'standings:Standings');
  assert.equal(bar.hidden, false, 'UI4b: the toolbar is always shown, it holds Columns'); assert.equal(reset.hidden, true);
  press(rig, btnOf(t, 6));
  assert.equal(barOf(region), bar, 'the same toolbar'); assert.equal(bar.hidden, false); assert.equal(reset.hidden, false);
  assert.equal(rig.store.map.get(KEY_A), '{"sort":{"col":"Seed","dir":"best"}}');
  press(rig, btnOf(t, 6));
  assert.equal(reset.hidden, false, 'Reset still shown in the reversed state');
  press(rig, reset);
  assert.deepEqual(colText(t), A_NAMES); assert.deepEqual(ariaOf(t), headCells(t).map(() => null));
  assert.equal(reset.hidden, true); assert.equal(rig.store.map.has(KEY_A), false); assert.ok(rig.store.removes.includes(KEY_A), 'the key is removed, not blanked');
  press(rig, btnOf(t, 6)); press(rig, btnOf(t, 6)); press(rig, btnOf(t, 6));
  assert.equal(reset.hidden, true, 'the third click also returns to the hidden Reset');
  assert.equal(rig.store.map.has(KEY_A), false);
});
check('saved sort (vm): a stored sort is applied on the first render ("reload"); one key per table (fffl-table-v1:<id>); sorting one table leaves the other; only table keys are written', () => {
  const rig = mkRig();
  const a = fixture(rig, { view: 'page-standings', heads: A_HEADS, rows: A_ROWS, label: 'Standings' });
  const r = fixture(rig, { view: 'page-results', heads: ['Week', 'Opponent', 'Score'], rows: [['1', 'Alpha', '100.5'], ['2', 'Bravo', '90.2'], ['3', 'Charlie', '120.1']], label: 'Results' });
  rig.flush();
  press(rig, btnOf(a.table, 6));
  assert.deepEqual([...rig.store.map.keys()], [KEY_A]);
  press(rig, btnOf(r.table, 2));
  assert.deepEqual([...rig.store.map.keys()].sort(), ['fffl-table-v1:results:Results', KEY_A]);
  assert.equal(rig.store.map.get('fffl-table-v1:results:Results'), json('Score', 'best'));
  assert.deepEqual(colText(r.table, 1), ['Charlie', 'Alpha', 'Bravo']); assert.deepEqual(colText(a.table), [1, 3, 2, 0, 4].map(k => A_NAMES[k]));
  assert.ok(rig.store.writes.every(k => k.startsWith('fffl-table-v1:')), 'no other key is written');
  const seed = Object.fromEntries(rig.store.map);
  const again = mkRig({ seed });
  const a2 = fixture(again, { view: 'page-standings', heads: A_HEADS, rows: A_ROWS, label: 'Standings' });
  const r2 = fixture(again, { view: 'page-results', heads: ['Week', 'Opponent', 'Score'], rows: [['1', 'Alpha', '100.5'], ['2', 'Bravo', '90.2'], ['3', 'Charlie', '120.1']], label: 'Results' });
  again.flush();
  assert.deepEqual(colText(a2.table), [1, 3, 2, 0, 4].map(k => A_NAMES[k]), 'restored'); assert.deepEqual(colText(r2.table, 1), ['Charlie', 'Alpha', 'Bravo']);
  assert.equal(thBy(a2.table, 'Seed').getAttribute('aria-sort'), 'ascending'); assert.equal(resetOf(a2.region).hidden, false);
  assert.equal(again.store.writes.length, 0, 'reading writes nothing');
  press(again, btnOf(r2.table, 0)); press(again, btnOf(r2.table, 0));   // Week: lowest first, then reversed
  assert.deepEqual(colText(r2.table, 1), ['Charlie', 'Bravo', 'Alpha']);
});
check('saved sort (vm): a state whose column no longer exists, is empty, or is malformed is ignored (default order, no arrow, Reset hidden, nothing written)', () => {
  const bad = [json('Gone', 'best'), json('Empty', 'best'), json('Seed', 'sideways'), '{"sort":{"col":5,"dir":"best"}}', '{"sort":null}', '{}', 'null', 'garbage', '[1,2]'];
  for (const v of bad) {
    const { rig, region, table: t } = aRig({ seed: { [KEY_A]: v } });
    assert.deepEqual(colText(t), A_NAMES, v); assert.deepEqual(ariaOf(t), headCells(t).map(() => null), v);
    assert.equal(resetOf(region).hidden, true, v); assert.equal(rig.store.writes.length, 0, v);
    press(rig, btnOf(t, 6));
    assert.deepEqual(colText(t), [1, 3, 2, 0, 4].map(k => A_NAMES[k]), 'a click still works after ' + v);
  }
});
check('with storage blocked (vm): the tables still sort (this visit only) with no error, Reset and Reset all tables work, and nothing is written', () => {
  const { rig, table: t } = aRig({ blocked: true });
  assert.doesNotThrow(() => press(rig, btnOf(t, 6)));
  assert.deepEqual(colText(t), [1, 3, 2, 0, 4].map(k => A_NAMES[k])); assert.equal(thBy(t, 'Seed').getAttribute('aria-sort'), 'ascending');
  assert.doesNotThrow(() => press(rig, btnOf(t, 6)));
  assert.deepEqual(colText(t), [0, 2, 3, 1, 4].map(k => A_NAMES[k]));
  assert.doesNotThrow(() => press(rig, barOf(t.parentNode).querySelector('.tx-reset')));
  assert.deepEqual(colText(t), A_NAMES);
  press(rig, btnOf(t, 1));
  assert.doesNotThrow(() => press(rig, rig.doc.querySelector('.tx-reset-all')));
  assert.deepEqual(colText(t), A_NAMES, 'Reset all tables resets the open tables from memory');
  assert.equal(rig.store.writes.length, 0);
});
check('Reset all tables (vm): one button in Data & Settings (before #updates, once), clears every fffl-table-v1: key and nothing else, resets the open tables and the Draft dropdown', () => {
  const key = (id) => 'fffl-table-v1:' + id;
  const rig = mkRig({ seed: { [KEY_A]: json('Seed', 'best'), [key('results:Results')]: json('X', 'best'), 'fffl-hybrid-preview-v1': '{"team":"a"}', 'fffl-portal-v1': '{"focus":"a"}', 'fffl-trends-2026': '[]', other: '1' } });
  const a = fixture(rig, { view: 'page-standings', heads: A_HEADS, rows: A_ROWS, label: 'Standings' });
  const dr = mountDraft(rig);
  rig.flush();
  dr.user('foDraftSort', 'points');
  assert.ok(rig.store.map.has(KEY_DR), 'the Draft state is saved');
  assert.deepEqual(colText(a.table), [1, 3, 2, 0, 4].map(k => A_NAMES[k]), 'saved Standings state applied');
  for (let i = 0; i < 3; i++) tick(rig);
  assert.equal(rig.pageUpdates.querySelectorAll('.tx-all-bar').length, 1, 'one Reset all bar after several passes');
  assert.equal(rig.pageUpdates.kids[0].classList.contains('tx-all-bar'), true); assert.equal(rig.pageUpdates.kids[1], rig.updBody, 'before #updates');
  const all = rig.pageUpdates.querySelector('.tx-reset-all');
  assert.equal(all.textContent, 'Reset all tables'); assert.equal(all.type, 'button');
  assert.ok(rig.pageUpdates.querySelector('.pv-small').textContent.includes('clears the saved table settings'));
  press(rig, all);
  assert.deepEqual([...rig.store.map.keys()].sort(), ['fffl-hybrid-preview-v1', 'fffl-portal-v1', 'fffl-trends-2026', 'other'], 'only the other keys are left');
  assert.deepEqual(rig.store.removes.slice().sort(), [KEY_DR, key('results:Results'), KEY_A], 'only fffl-table-v1: keys were removed');
  assert.deepEqual(colText(a.table), A_NAMES); assert.equal(resetOf(a.region).hidden, true);
  assert.equal(dr.S.foDraftSort, 'pick'); assert.deepEqual(colText(dr.table(), 2), ['Aa', 'Bb', 'Cc', 'Dd']); assert.equal(resetOf(dr.region()).hidden, true);
  assert.equal(rig.store.map.get('other'), '1');
});
check('table id (vm): <view>:<region aria-label | caption | details summary | table-n>, whitespace collapsed, 80 characters at most, " (2)" for a repeat; the same on every pass and whatever the rows', () => {
  const rig = mkRig();
  const H = ['Team', 'X'], R = [['A', '1'], ['B', '2']];
  const mk = (s) => fixture(rig, { heads: H, rows: R, ...s }).table;
  const trendsView = mkEl(rig.doc, 'div'); trendsView.id = 'trends-view'; rig.hosts['trends-page'].appendChild(trendsView);
  const det = mkEl(rig.doc, 'details'); det.appendChild(mkEl(rig.doc, 'summary', '', 'Input assumptions')); rig.updBody.appendChild(det);
  const got = [
    [mk({ view: 'page-standings', label: 'Standings' }), 'standings:Standings'],
    [mk({ view: 'page-standings', label: 'Standings' }), 'standings:Standings (2)'],
    [mk({ view: 'page-results', caption: 'Results by week' }), 'results:Results by week'],
    [mk({ view: 'page-updates', parent: det }), 'updates:Input assumptions'],
    [mk({ view: 'page-managers' }), 'managers:table-1'],
    [mk({ view: 'page-managers' }), 'managers:table-2'],
    [mk({ host: 'home-view', label: 'Quick playoff odds' }), 'home:Quick playoff odds'],
    [mk({ host: 'trends-page', regionClass: 'odds-heat-scroll', label: 'Seed odds' }), 'seeding:Seed odds'],
    [mk({ host: 'trends-page', parent: trendsView, regionClass: 'table', label: 'Poll history' }), 'trends:Poll history'],
    [mk({ view: 'page-rankings', label: 'L'.repeat(90) }), 'rankings:' + 'L'.repeat(80)],
    [mk({ view: 'page-schedule', label: '  Weekly   schedule ' }), 'schedule:Weekly schedule']
  ];
  rig.flush();
  assert.deepEqual(got.map(([t]) => t.getAttribute('data-tx-id')), got.map(([, id]) => id));
  tick(rig); tick(rig);
  assert.deepEqual(got.map(([t]) => t.getAttribute('data-tx-id')), got.map(([, id]) => id), 'stable on later passes');
  const t0 = got[0][0];
  t0.removeChild(t0.tBodies[0]); t0.appendChild(mkBody(rig.doc, [['Z', '9'], ['Y', '8'], ['X', '7']])); rig.flush();
  assert.equal(t0.getAttribute('data-tx-id'), 'standings:Standings', 'the id does not depend on the rows');
  press(rig, btnOf(got[1][0], 0));
  assert.deepEqual([...rig.store.map.keys()], ['fffl-table-v1:standings:Standings (2)'], 'the id is the storage key');
});

// ================================================================ 5 dropdown sync (Leaderboard and Draft & keepers)
check('Leaderboard (vm): at the default the dropdown order shows as an arrow on its header; Reset hidden; nothing written; the mapping names the table "foleague:League comparison"', () => {
  const { rig, lb } = lbRig();
  const t = lb.table();
  assert.equal(t.getAttribute('data-tx-id'), 'foleague:League comparison');
  assert.deepEqual(ariaOf(t), headCells(t).map(c => c.querySelector('.tx-sort') && c.querySelector('.tx-sort').textContent === 'Lineup efficiency' ? 'descending' : null));
  assert.equal(resetOf(lb.region()).hidden, true); assert.equal(rig.store.writes.length, 0); assert.equal(lb.changes, 0);
});
check('Leaderboard header -> dropdowns (vm): clicking a Rank-by header sets #foSort to its measure and #foDirection to Highest first; the second click sets Lowest first; the module re-renders in that order; one write per click (the helper\'s own change is not mirrored back)', () => {
  const measures = [['draftRoundPeerMeanDelta', 'Draft value vs. round peers'], ['recoverablePoints', 'Recoverable'], ['hindsightReversibleLosses', 'Reversible losses'], ['scheduleLuckWins', 'Schedule luck']];
  for (const [f, col] of measures) {
    const { rig, lb } = lbRig();
    press(rig, thBy(lb.table(), col).querySelector('.tx-sort'));
    let t = lb.table();
    assert.equal(lb.sel('foSort').value, f, col + ': #foSort'); assert.equal(lb.sel('foDirection').value, 'desc', col + ': #foDirection');
    assert.deepEqual(colText(t, 1), LB_DESC[f], col + ': module order, highest first');
    assert.deepEqual(ariaOf(t).filter(Boolean), ['descending']); assert.equal(thBy(t, col).getAttribute('aria-sort'), 'descending');
    assert.equal(rig.store.writes.length, 1, col + ': one write for one click'); assert.equal(rig.store.map.get(KEY_LB), json(col, 'best'));
    assert.equal(resetOf(lb.region()).hidden, false);
    press(rig, thBy(t, col).querySelector('.tx-sort'));
    t = lb.table();
    assert.equal(lb.sel('foSort').value, f); assert.equal(lb.sel('foDirection').value, 'asc', col + ': Lowest first');
    assert.deepEqual(colText(t, 1), LB_DESC[f].slice().reverse(), col + ': module order, lowest first');
    assert.equal(thBy(t, col).getAttribute('aria-sort'), 'ascending'); assert.equal(rig.store.map.get(KEY_LB), json(col, 'reverse')); assert.equal(rig.store.writes.length, 2);
  }
});
check('Leaderboard header -> dropdowns (vm): the shown default measure counts as the current state, so its first click is Lowest first and its second returns to the default; Reset restores the default measure', () => {
  const { rig, lb } = lbRig();
  press(rig, thBy(lb.table(), 'Lineup efficiency').querySelector('.tx-sort'));
  assert.equal(lb.sel('foSort').value, 'lineupEfficiencyPct'); assert.equal(lb.sel('foDirection').value, 'asc');
  assert.deepEqual(colText(lb.table(), 1), LB_DESC.lineupEfficiencyPct.slice().reverse());
  assert.equal(thBy(lb.table(), 'Lineup efficiency').getAttribute('aria-sort'), 'ascending'); assert.equal(rig.store.map.get(KEY_LB), json('Lineup efficiency', 'reverse'));
  press(rig, thBy(lb.table(), 'Lineup efficiency').querySelector('.tx-sort'));
  assert.equal(lb.sel('foDirection').value, 'desc'); assert.deepEqual(colText(lb.table(), 1), LB_DESC.lineupEfficiencyPct);
  assert.equal(rig.store.map.has(KEY_LB), false); assert.equal(resetOf(lb.region()).hidden, true);
  press(rig, thBy(lb.table(), 'Recoverable').querySelector('.tx-sort'));
  assert.equal(lb.sel('foSort').value, 'recoverablePoints');
  press(rig, barOf(lb.region()).querySelector('.tx-reset'));
  assert.equal(lb.sel('foSort').value, 'lineupEfficiencyPct'); assert.equal(lb.sel('foDirection').value, 'desc');
  assert.deepEqual(colText(lb.table(), 1), LB_DESC.lineupEfficiencyPct); assert.equal(resetOf(lb.region()).hidden, true); assert.equal(rig.store.map.has(KEY_LB), false);
  assert.equal(thBy(lb.table(), 'Lineup efficiency').getAttribute('aria-sort'), 'descending');
});
check('Leaderboard dropdowns -> header (vm): for all 7 Rank-by values and both directions the matching header shows its arrow, the state is saved, Reset appears; going back to the default hides it', () => {
  for (const [f, col] of Object.entries(LB_COLS)) {
    if (f === 'lineupEfficiencyPct') continue;
    const { rig, lb } = lbRig();
    lb.user('foSort', f);
    let t = lb.table();
    assert.deepEqual(colText(t, 1), LB_DESC[f], f); assert.deepEqual(ariaOf(t).filter(Boolean), ['descending'], f); assert.equal(thBy(t, col).getAttribute('aria-sort'), 'descending', f);
    assert.equal(rig.store.map.get(KEY_LB), json(col, 'best'), f); assert.equal(resetOf(lb.region()).hidden, false, f); assert.equal(rig.store.writes.length, 1, f + ': one write for one user change');
    lb.user('foDirection', 'asc');
    t = lb.table();
    assert.deepEqual(colText(t, 1), LB_DESC[f].slice().reverse(), f + ' asc'); assert.equal(thBy(t, col).getAttribute('aria-sort'), 'ascending', f + ' asc');
    assert.equal(rig.store.map.get(KEY_LB), json(col, 'reverse'), f + ' asc');
    lb.user('foDirection', 'desc');
    assert.equal(thBy(lb.table(), col).getAttribute('aria-sort'), 'descending', f + ' back');
    lb.user('foSort', 'lineupEfficiencyPct');
    t = lb.table();
    assert.equal(rig.store.map.has(KEY_LB), false, f + ': default again, key removed'); assert.equal(resetOf(lb.region()).hidden, true);
    assert.equal(thBy(t, 'Lineup efficiency').getAttribute('aria-sort'), 'descending'); assert.deepEqual(ariaOf(t).filter(Boolean), ['descending']);
  }
  const { rig, lb } = lbRig();
  lb.user('foDirection', 'asc');
  assert.equal(thBy(lb.table(), 'Lineup efficiency').getAttribute('aria-sort'), 'ascending'); assert.equal(rig.store.map.get(KEY_LB), json('Lineup efficiency', 'reverse'));
  lb.user('foDirection', 'desc');
  assert.equal(rig.store.map.has(KEY_LB), false); assert.equal(resetOf(lb.region()).hidden, true);
});
check('Leaderboard other columns (vm): Team and Rank sort the rows in place and leave both dropdowns and the module alone; the dropdown arrow moves to the sorted column', () => {
  const { rig, lb } = lbRig();
  press(rig, thBy(lb.table(), 'Team').querySelector('.tx-sort'));
  assert.deepEqual(colText(lb.table(), 1), ['Alpha', 'Bravo', 'Charlie', 'Delta']);
  assert.equal(lb.sel('foSort').value, 'lineupEfficiencyPct'); assert.equal(lb.sel('foDirection').value, 'desc'); assert.equal(lb.changes, 0, 'the module did not re-render');
  assert.deepEqual(ariaOf(lb.table()).filter(Boolean), ['ascending']); assert.equal(thBy(lb.table(), 'Team').getAttribute('aria-sort'), 'ascending');
  assert.equal(rig.store.map.get(KEY_LB), json('Team', 'best')); assert.equal(resetOf(lb.region()).hidden, false);
  press(rig, thBy(lb.table(), 'Rank').querySelector('.tx-sort'));
  assert.deepEqual(colText(lb.table(), 1), LB_DESC.lineupEfficiencyPct, 'Rank lowest first = the module order'); assert.equal(thBy(lb.table(), 'Rank').getAttribute('aria-sort'), 'ascending');
  press(rig, thBy(lb.table(), 'Rank').querySelector('.tx-sort'));
  assert.deepEqual(colText(lb.table(), 1), LB_DESC.lineupEfficiencyPct.slice().reverse()); assert.equal(lb.changes, 0);
  press(rig, barOf(lb.region()).querySelector('.tx-reset'));
  assert.deepEqual(colText(lb.table(), 1), LB_DESC.lineupEfficiencyPct); assert.equal(lb.changes, 0, 'resetting an in-place sort does not touch the dropdowns');
});
check('Leaderboard re-render (vm): a render that keeps the dropdowns (Team focus change, Refresh) re-applies an in-place sort; keyboard focus returns to the pressed header button after the module replaced it', () => {
  const { rig, lb } = lbRig();
  press(rig, thBy(lb.table(), 'Team').querySelector('.tx-sort'));
  lb.render(); rig.flush();
  assert.deepEqual(colText(lb.table(), 1), ['Alpha', 'Bravo', 'Charlie', 'Delta'], 'the Team sort is applied to the new rows');
  assert.equal(thBy(lb.table(), 'Team').getAttribute('aria-sort'), 'ascending');
  const b = thBy(lb.table(), 'Recoverable').querySelector('.tx-sort');
  b.focus();
  assert.equal(rig.doc.activeElement, b);
  press(rig, b);
  const nb = thBy(lb.table(), 'Recoverable').querySelector('.tx-sort');
  assert.notEqual(nb, b, 'the module replaced the button');
  assert.equal(rig.doc.activeElement, nb, 'focus is back on the same header');
});
check('Leaderboard dropdown loop guard (vm): the helper\'s own change event is not mirrored back (the capture listener skips it), and a module that never honours the change gets at most 3 pushes from the passes after the click, then the helper stops', () => {
  const { rig, lb } = lbRig({ ignore: true });
  press(rig, thBy(lb.table(), 'Recoverable').querySelector('.tx-sort'));
  assert.equal(lb.changes, 4, 'the click\'s push plus three pass pushes');
  assert.equal(rig.store.writes.length, 1, 'no mirrored write');
  const n = tick(rig);
  assert.ok(n <= 3 && lb.changes === 4, 'later passes push no more');
  tick(rig); tick(rig);
  assert.equal(lb.changes, 4);
  assert.equal(thBy(lb.table(), 'Recoverable').getAttribute('aria-sort'), 'descending', 'the header still shows the chosen sort');
  const ok = lbRig();
  press(ok.rig, thBy(ok.lb.table(), 'Recoverable').querySelector('.tx-sort'));
  assert.equal(ok.lb.changes, 1, 'an honouring module needs one change');
});
check('Leaderboard saved state (vm): a saved measure + direction restores both dropdowns after a "reload" within the push limit; a hidden table (display:none) is not pushed until it is visible', () => {
  const seed = { [KEY_LB]: json('Recoverable', 'reverse') };
  const rig = mkRig({ seed }), lb = mountLeaderboard(rig);
  rig.flush();
  assert.equal(lb.S.foSort, 'recoverablePoints'); assert.equal(lb.S.foDirection, 'asc'); assert.equal(lb.changes, 2, 'one change per differing select');
  assert.equal(thBy(lb.table(), 'Recoverable').getAttribute('aria-sort'), 'ascending'); assert.deepEqual(colText(lb.table(), 1), LB_DESC.recoverablePoints.slice().reverse());
  assert.equal(rig.store.writes.length, 0, 'restoring writes nothing');
  const h = mkRig({ seed: { [KEY_LB]: json('Recoverable', 'best') } }), hl = mountLeaderboard(h);
  hl.table().rendered = false;
  h.flush();
  assert.equal(hl.changes, 0); assert.equal(hl.S.foSort, 'lineupEfficiencyPct', 'nothing pushed while the table is hidden');
  hl.table().rendered = true; tick(h);
  assert.equal(hl.S.foSort, 'recoverablePoints'); assert.equal(hl.changes, 1);
});
check('Leaderboard dropdown pair (vm, regression): with #foSort and #foDirection both off the default, the third click, Reset table and Reset all tables each return both to the module default (the first change re-renders the view, so the second select is looked up again inside the page wrapper); the key goes and Reset hides', () => {
  const off = () => {
    const { rig, lb } = lbRig();
    const rec = () => thBy(lb.table(), 'Recoverable').querySelector('.tx-sort');
    press(rig, rec()); press(rig, rec());
    assert.equal(lb.sel('foSort').value, 'recoverablePoints'); assert.equal(lb.sel('foDirection').value, 'asc'); assert.equal(lb.changes, 2, 'one change per click');
    assert.equal(rig.store.map.get(KEY_LB), json('Recoverable', 'reverse')); assert.equal(resetOf(lb.region()).hidden, false);
    return { rig, lb, rec };
  };
  const home = (rig, lb, how) => {
    assert.equal(lb.sel('foSort').value, 'lineupEfficiencyPct', how + ': #foSort'); assert.equal(lb.sel('foDirection').value, 'desc', how + ': #foDirection');
    assert.equal(lb.S.foSort, 'lineupEfficiencyPct', how + ': module state'); assert.equal(lb.S.foDirection, 'desc', how + ': module state');
    assert.deepEqual(colText(lb.table(), 1), LB_DESC.lineupEfficiencyPct, how + ': the module default order');
    assert.equal(rig.store.map.has(KEY_LB), false, how + ': key removed'); assert.equal(resetOf(lb.region()).hidden, true, how + ': Reset hidden');
    assert.equal(thBy(lb.table(), 'Lineup efficiency').getAttribute('aria-sort'), 'descending', how + ': the default measure shows its arrow');
    assert.deepEqual(ariaOf(lb.table()).filter(Boolean), ['descending'], how);
  };
  let s = off();
  press(s.rig, s.rec());
  assert.equal(s.lb.changes, 4, 'the third click changes both selects'); home(s.rig, s.lb, 'third click');
  s = off();
  press(s.rig, barOf(s.lb.region()).querySelector('.tx-reset'));
  assert.equal(s.lb.changes, 4, 'Reset table changes both selects'); home(s.rig, s.lb, 'Reset table');
  s = off();
  press(s.rig, s.rig.pageUpdates.querySelector('.tx-reset-all'));
  assert.equal(s.lb.changes, 4, 'Reset all tables changes both selects'); home(s.rig, s.lb, 'Reset all tables');
  tick(s.rig); assert.equal(s.lb.changes, 4, 'nothing more after the passes');
});
check('Leaderboard saved state (vm, regression): a saved Points scored or Acquisition utilization sort (columns that exist only while their measure is chosen) is pushed to the selects after a "reload", and the inserted column shows its arrow, in both directions', () => {
  for (const [f, col] of [['points', 'Points scored'], ['acquisitionUtilizationPct', 'Acquisition utilization']]) {
    for (const dir of ['best', 'reverse']) {
      const first = lbRig();
      first.lb.user('foSort', f);
      if (dir === 'reverse') first.lb.user('foDirection', 'asc');
      const saved = first.rig.store.map.get(KEY_LB), tag = col + ' ' + dir;
      assert.equal(saved, json(col, dir), tag + ': saved by the dropdowns');
      const rig = mkRig({ seed: { [KEY_LB]: saved } }), lb = mountLeaderboard(rig);   // "reload": a new page with the saved key and the module at its defaults
      assert.equal(headCells(lb.table()).some(c => c.textContent === col), false, tag + ': the column is not rendered before the first pass');
      rig.flush();
      const t = lb.table();
      assert.equal(lb.S.foSort, f, tag + ': #foSort restored'); assert.equal(lb.S.foDirection, dir === 'best' ? 'desc' : 'asc', tag + ': #foDirection restored');
      assert.equal(lb.changes, dir === 'best' ? 1 : 2, tag + ': one change per differing select');
      assert.equal(headCells(t)[2].textContent, col, tag + ': the inserted column follows Team');
      assert.equal(thBy(t, col).getAttribute('aria-sort'), dir === 'best' ? 'descending' : 'ascending', tag);
      assert.deepEqual(ariaOf(t).filter(Boolean).length, 1, tag + ': one arrow');
      assert.deepEqual(colText(t, 1), dir === 'best' ? LB_DESC[f] : LB_DESC[f].slice().reverse(), tag + ': module order');
      assert.equal(resetOf(lb.region()).hidden, false, tag + ': Reset shown'); assert.equal(rig.store.writes.length, 0, tag + ': restoring writes nothing');
      assert.equal(rig.store.map.get(KEY_LB), saved, tag + ': the key is kept');
      tick(rig); assert.equal(lb.changes, dir === 'best' ? 1 : 2, tag + ': no more pushes');
    }
  }
});
check('Draft & keepers (vm): Pick shows as the dropdown order; Starter pts and Draft value set #foDraftSort (the module re-renders); the reversed state sorts the rows in place; the third click and Reset return to Pick; another column sorts in place', () => {
  const { rig, dr } = drRig();
  let t = dr.table();
  assert.equal(t.getAttribute('data-tx-id'), 'fodraft:Draft and keeper report');
  assert.equal(thBy(t, 'Pick').getAttribute('aria-sort'), 'ascending'); assert.deepEqual(ariaOf(t).filter(Boolean), ['ascending']); assert.equal(resetOf(dr.region()).hidden, true);
  press(rig, thBy(t, 'Starter pts').querySelector('.tx-sort'));
  t = dr.table();
  assert.equal(dr.sel('foDraftSort').value, 'points'); assert.equal(dr.changes, 1); assert.deepEqual(colText(t, 2), ['Bb', 'Dd', 'Aa', 'Cc']);
  assert.equal(thBy(t, 'Starter pts').getAttribute('aria-sort'), 'descending'); assert.equal(rig.store.map.get(KEY_DR), json('Starter pts', 'best')); assert.equal(rig.store.writes.length, 1);
  assert.equal(resetOf(dr.region()).hidden, false);
  press(rig, thBy(t, 'Starter pts').querySelector('.tx-sort'));
  t = dr.table();
  assert.equal(dr.sel('foDraftSort').value, 'points', 'the dropdown stays'); assert.equal(dr.changes, 1, 'no render for the reversed state');
  assert.deepEqual(colText(t, 2), ['Cc', 'Aa', 'Dd', 'Bb'], 'reversed in place'); assert.equal(thBy(t, 'Starter pts').getAttribute('aria-sort'), 'ascending');
  press(rig, thBy(t, 'Starter pts').querySelector('.tx-sort'));
  t = dr.table();
  assert.equal(dr.sel('foDraftSort').value, 'pick'); assert.deepEqual(colText(t, 2), ['Aa', 'Bb', 'Cc', 'Dd']); assert.equal(rig.store.map.has(KEY_DR), false);
  assert.equal(thBy(t, 'Pick').getAttribute('aria-sort'), 'ascending'); assert.equal(resetOf(dr.region()).hidden, true);
  press(rig, thBy(t, 'Round').querySelector('.tx-sort'));
  t = dr.table();
  assert.deepEqual(colText(t, 2), ['Cc', 'Dd', 'Aa', 'Bb'], 'Round, highest first, ties in pick order'); assert.equal(dr.sel('foDraftSort').value, 'pick'); assert.equal(dr.changes, 2, 'no render for another column');
  assert.deepEqual(ariaOf(t).filter(Boolean), ['descending']); assert.equal(thBy(t, 'Round').getAttribute('aria-sort'), 'descending');
  press(rig, barOf(dr.region()).querySelector('.tx-reset'));
  assert.deepEqual(colText(dr.table(), 2), ['Aa', 'Bb', 'Cc', 'Dd']); assert.equal(rig.store.map.has(KEY_DR), false);
  press(rig, thBy(dr.table(), 'Draft value vs. round peers').querySelector('.tx-sort'));
  assert.equal(dr.sel('foDraftSort').value, 'delta'); assert.deepEqual(colText(dr.table(), 2), ['Dd', 'Aa', 'Bb', 'Cc'], 'the blank value is last');
  assert.equal(thBy(dr.table(), 'Draft value vs. round peers').getAttribute('aria-sort'), 'descending');
});
check('Draft & keepers dropdown -> header (vm): choosing an option shows the matching arrow and Reset; choosing Pick order again clears the state; the Pick header\'s first click reverses in place', () => {
  const { rig, dr } = drRig();
  for (const [v, col, names] of [['points', 'Starter pts', ['Bb', 'Dd', 'Aa', 'Cc']], ['delta', 'Draft value vs. round peers', ['Dd', 'Aa', 'Bb', 'Cc']]]) {
    dr.user('foDraftSort', v);
    const t = dr.table();
    assert.deepEqual(colText(t, 2), names, v); assert.deepEqual(ariaOf(t).filter(Boolean), ['descending'], v); assert.equal(thBy(t, col).getAttribute('aria-sort'), 'descending', v);
    assert.equal(rig.store.map.get(KEY_DR), json(col, 'best'), v); assert.equal(resetOf(dr.region()).hidden, false, v);
  }
  dr.user('foDraftSort', 'pick');
  assert.equal(rig.store.map.has(KEY_DR), false); assert.equal(resetOf(dr.region()).hidden, true); assert.equal(thBy(dr.table(), 'Pick').getAttribute('aria-sort'), 'ascending');
  const changes = dr.changes;
  press(rig, thBy(dr.table(), 'Pick').querySelector('.tx-sort'));
  assert.deepEqual(colText(dr.table(), 2), ['Dd', 'Cc', 'Bb', 'Aa'], 'the shown order is the current state: the click reverses, in place'); assert.equal(dr.changes, changes);
  assert.equal(thBy(dr.table(), 'Pick').getAttribute('aria-sort'), 'descending'); assert.equal(dr.sel('foDraftSort').value, 'pick');
});

// ================================================================ 6 wide tables, pins, focus rows
check('first-column pin (vm): a region that scrolls sideways with no Team column and more than one column pins column 0 (header and rows) with .tx-pin-lead; it follows the rows when sorted; none with a Team column, one column or no sideways scroll; removed when the scrolling stops', () => {
  const LEAD = ['tx-pin', 'tx-pin-first', 'tx-pin-last', 'tx-pin-lead', 'tx-pin-team'];
  const rig = mkRig();
  const s = fixture(rig, { view: 'page-schedule', label: 'Schedule', heads: ['Week', 'Opponent', 'Result'], rows: [['1', 'Alpha', 'W'], ['2', 'Bravo', 'L'], ['3', 'Charlie', 'W']] });
  const tm = fixture(rig, { view: 'page-results', label: 'Results', heads: ['Team', 'Score'], rows: [['Alpha', '1'], ['Bravo', '2']] });
  const flat = fixture(rig, { view: 'page-rooting', label: 'Rooting', heads: ['Week', 'Opponent'], rows: [['1', 'Alpha']], scrollWidth: 390 });
  const edge = fixture(rig, { view: 'page-team', label: 'Team outlook', heads: ['Week', 'Opponent'], rows: [['1', 'Alpha']], scrollWidth: 391 });
  const one = fixture(rig, { view: 'page-overview', label: 'One column', heads: ['Week'], rows: [['1'], ['2']] });
  rig.flush();
  const cellNames = t => t.rows.map(r => r.cells.map(c => c.classList.names()));
  assert.deepEqual(cellNames(s.table), [[LEAD, [], []], [LEAD, [], []], [LEAD, [], []], [LEAD, [], []]], 'column 0 only, header and rows');
  assert.equal(s.table.props['--tx-off'], undefined, 'no offset without a rank column'); assert.equal(s.region.classList.contains('tx-can'), true);
  assert.deepEqual(cellNames(tm.table), [[['tx-pin', 'tx-pin-first', 'tx-pin-last', 'tx-pin-team'], []], [['tx-pin', 'tx-pin-first', 'tx-pin-last', 'tx-pin-team'], []], [['tx-pin', 'tx-pin-first', 'tx-pin-last', 'tx-pin-team'], []]], 'a Team column is pinned without .tx-pin-lead');
  for (const f of [flat, edge, one]) assert.deepEqual(cellNames(f.table).flat(2), [], 'no pin: ' + f.table.getAttribute('data-tx-id'));
  press(rig, btnOf(s.table, 2));
  assert.deepEqual(colText(s.table, 1), ['Bravo', 'Alpha', 'Charlie']);
  assert.deepEqual(cellNames(s.table), [[LEAD, [], []], [LEAD, [], []], [LEAD, [], []], [LEAD, [], []]], 'the lead pin stays on column 0 of every row after the sort');
  s.region.scrollWidth = 390; tick(rig);
  assert.deepEqual(cellNames(s.table).flat(2), [], 'nothing scrolls any more: no pin'); assert.equal(s.region.classList.contains('tx-can'), false);
  s.region.scrollWidth = 800; tick(rig);
  assert.deepEqual(cellNames(s.table)[1][0], LEAD);
});
check('focus rows (vm): the focus team\'s row gets .tx-focus by name (case, "(focus)" and chips ignored) where a table has a Team column and no row marked by its renderer; it follows a Team focus change; a marked table is left alone and loses an earlier mark', () => {
  const rig = mkRig();
  rig.st.standings = { byId: { a: { name: 'The Doug Judyz' }, c: { name: 'Charlie' } } }; rig.ui.team = 'a';
  const f = fixture(rig, { view: 'page-impact', label: 'Live impact', heads: ['Team', 'Seed', 'Chance'], rows: [['Alpha', '1', '90%'], [{ text: 'THE DOUG JUDYZ', chip: 'ESPN' }, '2', '80%'], ['Charlie (focus)', '3', '10%']] });
  const w = fixture(rig, { view: 'page-seeding', label: 'Weeks', heads: ['Week', 'Opponent'], rows: [['1', 'Alpha'], ['2', 'Charlie']] });
  const rh = fixture(rig, { view: 'page-rankings', label: 'Power rankings', heads: ['Matchup', 'Odds'], rows: [['The Doug Judyz', '5%'], ['charlie', '6%']], rowHeader: true });
  rig.flush();
  const marks = t => dataRows(t).map(r => r.classList.contains('tx-focus'));
  assert.deepEqual(marks(f.table), [false, true, false]); assert.deepEqual(marks(rh.table), [true, false], 'a row-header team table'); assert.deepEqual(marks(w.table), [false, false], 'no Team column');
  rig.ui.team = 'c';
  rig.teamSel.dispatchEvent(new FakeEvent('change', { bubbles: true })); rig.flush();
  assert.deepEqual(marks(f.table), [false, false, true], 'follows the Team focus (the "(focus)" suffix is ignored)'); assert.deepEqual(marks(rh.table), [false, true]);
  press(rig, btnOf(f.table, 1)); press(rig, btnOf(f.table, 1));   // Seed, lowest first and then reversed: Charlie's row moves to the top
  assert.deepEqual(colText(f.table).map(s => s.replace(/ESPN$/, '')), ['Charlie (focus)', 'THE DOUG JUDYZ', 'Alpha']);
  assert.deepEqual(marks(f.table), [true, false, false], 'the mark travels with the row when sorted');
  press(rig, btnOf(f.table, 1));
  assert.deepEqual(marks(f.table), [false, false, true], 'and back at the default order');
  const rows = dataRows(f.table);
  rows[0].classList.add('focused'); tick(rig);
  assert.deepEqual(marks(f.table), [false, false, false], 'the renderer marked a row: the helper marks none and drops its own mark');
  rows[0].classList.remove('focused'); rows[1].classList.add('watched'); tick(rig);
  assert.deepEqual(marks(f.table), [false, false, false], 'a watched row counts as marked too');
  rows[1].classList.remove('watched'); tick(rig);
  assert.deepEqual(marks(f.table).filter(Boolean).length, 1, 'the mark returns once no row is marked');
  rig.st.standings = null; rig.ui.team = null; rig.teamSel.disabled = false; tick(rig);
  assert.deepEqual(marks(rh.table), [false, true], 'without the standings the selected option of #team-focus names the focus team');
  rig.teamSel.disabled = true; tick(rig);
  assert.deepEqual([...marks(f.table), ...marks(rh.table)].filter(Boolean), [], 'a disabled Team select names no team: no mark');
});
check('long text (vm): a column whose median cell text is over 40 characters gets .tx-long on its header and cells (grade marks count as short; "—" and blanks are skipped; 40 is not long, 41 is); cleared when the text gets short', () => {
  const rig = mkRig(), LONG = 'g'.repeat(60), G = { grade: 'B 85.95', note: 'n'.repeat(80) };
  const e40 = 'e'.repeat(40), e41 = 'f'.repeat(41);
  const fx = fixture(rig, { view: 'page-foleague', viewClass: 'fo-view', host: 'fo-page', label: 'League manager report cards', heads: ['Team', 'Grade basis', 'Short', 'Edge40', 'Edge41', 'Blanks', 'Grades', 'Mostly short'],
    rows: [['Alpha', LONG, 'ab', e40, e41, EM, G, 'a'], ['Bravo', 'short', 'ab', e40, e41, EM, G, 'b'], ['Charlie', LONG, 'ab', e40, e41, EM, G, 'c'], ['Delta', 'short', 'ab', e40, e41, 'x'.repeat(50), G, LONG]] });
  rig.flush();
  const t = fx.table, flag = k => [headCells(t)[k], ...dataRows(t).map(r => r.cells[k])].map(c => c.classList.contains('tx-long'));
  const want = [false, true, false, false, true, true, false, false];
  want.forEach((w, k) => assert.deepEqual(flag(k), Array(5).fill(w), headCells(t)[k].textContent.replace('Edge', 'Edge ') + ' (column ' + k + ')'));
  assert.equal(rig.ctx.TX_LONG, 40);
  const rows = dataRows(t);
  rows[0].cells[1].textContent = 'tiny'; rows[2].cells[1].textContent = 'tiny'; rig.flush();
  assert.deepEqual(flag(1), Array(5).fill(false), 'cleared on the header and every cell when the text got short');
  const m0 = rig.doc.mutations; tick(rig);
  assert.equal(rig.doc.mutations, m0, 'a settled table is not touched');
});

// ================================================================ 7 CSS
const iU = css.indexOf('shared table component'), i04b = css.indexOf('FFFL-04b');
const u4 = css.slice(iU, i04b);
check('CSS placement: the UI4a block sits after the Phase 3 table helper and its Quick odds rule and before the scoped blocks; every tx- family selector is before FFFL-04b', () => {
  const iQ = css.indexOf('Home Quick odds'), iH = css.indexOf('shared table helper');
  assert.ok(iH > 0 && iQ > iH && iU > iQ && i04b > iU, 'order: Phase 3 table helper, Quick odds, UI4a, FFFL-04b');
  assert.equal(css.split('shared table component').length - 1, 1, 'one UI4a heading');
  for (const c of ['tx-sort', 'tx-bar', 'tx-reset', 'tx-reset-all', 'tx-all-bar', 'tx-sorted', 'tx-long', 'tx-focus']) assert.ok(css.lastIndexOf('.' + c) < i04b, c + ' before the scoped blocks');
  assert.ok(u4.length > 2000);
});
check('CSS sort button and arrows: .tx-sort keeps the look of the former Managers button (no chrome, inherited type, left aligned); th[aria-sort] draws the arrow; the toolbar and Reset buttons', () => {
  const b = decls(rules(u4, '.tx-sort')[0]);
  assert.deepEqual([b['min-height'], b.padding, b.background, b.border, b['border-radius'], b.color, b.font, b['letter-spacing'], b['text-transform'], b['text-align'], b.cursor], ['0', '4px 2px', 'none', '0', '3px', 'inherit', 'inherit', 'inherit', 'inherit', 'left', 'pointer']);
  assert.ok(u4.includes('.tx-sort:hover{color:var(--teal)}'));
  assert.ok(u4.includes('th[aria-sort=ascending] .tx-sort::after{content:" ▲"}') && u4.includes('th[aria-sort=descending] .tx-sort::after{content:" ▼"}'));
  assert.ok(rules(u4, '.tx-bar[hidden]').some(x => x === 'display:none'), 'the hidden attribute wins over display:flex');
  const bar = decls(rules(u4, '.tx-bar')[0]); assert.equal(bar.display, 'flex'); assert.equal(bar['flex-wrap'], 'wrap');
  assert.ok(/min-height:32px/.test(rules(u4, '.tx-reset,.tx-reset-all')[0]));
  assert.ok(rules(u4, '.lg-table.tx-sorted tr.cut td,.wi-result .simple-table.tx-sorted tr.cut td').some(x => x === 'border-top:0'), 'the cutoff line is for the default order only');
});
check('CSS below 900 px: header labels of component tables wrap between words and never inside a word (white-space normal, overflow-wrap normal, no break-all/break-word/anywhere); the rule is in the UI4a block and a max-width:899px query', () => {
  const mq = u4.indexOf('@media(max-width:899px){');
  assert.ok(mq > 0, 'a query for widths below 900px');
  const wrap = u4.slice(mq, u4.indexOf('\n}', mq) + 2);
  const th = decls(rules(wrap, '.tx-scroll th')[0]), btn = decls(rules(wrap, '.tx-scroll .tx-sort')[0]);
  assert.deepEqual([th['white-space'], th['overflow-wrap'], th['word-break'], th.hyphens], ['normal', 'normal', 'normal', 'manual']);
  assert.deepEqual([btn['white-space'], btn['word-break'], btn['max-width'], btn['overflow-wrap']], ['normal', 'normal', '100%', 'inherit']);
  assert.ok(!/anywhere|break-all|break-word/.test(wrap), 'no mid-word break');
  assert.equal(u4.split('@media').length - 1, 1, 'one query in the block');
});
check('CSS lead column (regression): below 900 px the first column pinned without a Team column is only capped at 40% (width auto, min-width 0, the Phase 3 cap expression), after and more specific than the Phase 3 Team rule, which stays as it is', () => {
  const mq = u4.indexOf('@media(max-width:899px){'), wrap = u4.slice(mq, u4.indexOf('\n}', mq) + 2), sel = '.tx-scroll .tx-pin-lead.tx-pin-team';
  assert.ok(mq > 0 && wrap.includes(sel + '{'), 'the rule is inside the below-900 query of the UI4a block');
  const r = rules(wrap, sel);
  assert.equal(r.length, 1, 'one rule');
  const d = decls(r[0]), CAP = 'calc(min(40vw,260px) - var(--tx-off,0px))';
  assert.equal(d.width, 'auto!important'); assert.equal(d['min-width'], '0!important'); assert.equal(d['max-width'], CAP + '!important'); assert.equal(d['box-sizing'], 'border-box');
  assert.equal(d['overflow-wrap'], 'normal'); assert.ok(!/anywhere|break-all|break-word/.test(r[0]), 'no mid-word break');
  const p3 = css.indexOf('.tx-scroll .tx-pin-team{box-sizing:border-box;width:' + CAP + '!important;');
  assert.ok(p3 > 0, 'Phase 3 Team rule is unchanged'); assert.ok(css.indexOf(sel + '{') > p3, 'after the Phase 3 Team rule');
  assert.ok(p3 < css.indexOf('/* Home Quick odds') && css.indexOf(sel + '{') > css.indexOf('/* Home Quick odds'), 'Phase 3 rule in the UI3 block, the new one in the UI4a block');
  const specificity = s => [(s.match(/\./g) || []).length, 0]; assert.ok(specificity(sel)[0] > specificity('.tx-scroll .tx-pin-team')[0], 'more specific, and both are !important');
  const P3_PHONE = '.tx-scroll .tx-pin-team{box-sizing:border-box;width:' + CAP + '!important;min-width:' + CAP + '!important;max-width:' + CAP + '!important;white-space:normal!important;overflow-wrap:anywhere;text-overflow:clip;overflow:visible;line-height:1.25;font-size:13px;padding-inline:5px}';
  assert.equal((css.match(/\.tx-scroll \.tx-pin-team\{/g) || []).length, 2, 'the exact Phase 3 selector appears twice, as on main: the left offset and the phone width cap');
  assert.equal((css.match(/(^|\n)\.tx-scroll \.tx-pin-team\{left:var\(--tx-off,0px\)\}/g) || []).length, 1, 'the Phase 3 base rule (the left offset)');
  assert.equal((css.split(P3_PHONE).length - 1), 1, 'the Phase 3 phone rule is byte-intact');
});
check('CSS help button (regression D1): below 900 px a header that holds the metric-help "?" gives its sort button max-width calc(100% - 28px) and min-width min-content, so the nowrap Managers and Live impact headers keep the "?" inside their cell; pinned headers are left alone; nothing outside the max-width:899px blocks changed', () => {
  const mq = u4.indexOf('@media(max-width:899px){'), wrap = u4.slice(mq, u4.indexOf('\n}', mq) + 2), sel = '.tx-scroll th:has(>.mh-info):not(.tx-pin) .tx-sort';
  assert.ok(mq > 0 && wrap.includes(sel + '{'), 'the rule is inside the below-900 query of the UI4a block');
  const r = rules(wrap, sel); assert.equal(r.length, 1, 'one rule');
  const d = decls(r[0]);
  assert.deepEqual(Object.keys(d).sort(), ['max-width', 'min-width'], 'only the button width is touched'); assert.equal(d['max-width'], 'calc(100% - 28px)'); assert.equal(d['min-width'], 'min-content');
  assert.ok(wrap.includes('.tx-scroll .tx-sort{white-space:normal;overflow-wrap:inherit;word-break:normal;max-width:100%}'), 'the header-wrap rule is as before; the new rule comes after it and wins on specificity');
  // the cause: ID rules make these two header rows nowrap (so the "?" cannot wrap), and the "?" takes 4px margin + 18px; 28px covers it with the space before it
  assert.deepEqual(rules(css, '#page-managers .mg-table :is(th,td)'), ['white-space:nowrap']); assert.deepEqual(rules(css, '#page-impact .im-table th'), ['white-space:nowrap']);
  const help = /button\.mh-info\{([^}]*)\}/.exec(read('front-office.css'))[1];
  assert.ok(/(^|;)width:18px/.test(help) && /(^|;)margin-left:4px/.test(help) && 28 >= 18 + 4 + 4, 'the reserve holds margin, width and a space');
  assert.ok(read('metric-help.js').includes("el.append(' ',button(e))"), 'metric-help.js appends the space and the "?" after the sort button, as a direct child of the th');
  // structure outside the below-900 blocks: stripped of comments and max-width:899px blocks, the page CSS has no .mh-info and no :has(>, and the UI4a block keeps its 38 rules (22 of UI4a plus the 16 of UI4b's Columns menu; UX1 removed the 3 notes and Show rules)
  const stripC = s => s.replace(/\/\*[\s\S]*?\*\//g, '');
  const stripMq = s => { let out = '', i = 0; const tag = '@media(max-width:899px){'; for (;;) { const j = s.indexOf(tag, i); if (j < 0) return out + s.slice(i); out += s.slice(i, j); let depth = 1, k = j + tag.length; while (depth && k < s.length) { const c = s[k++]; if (c === '{') depth++; else if (c === '}') depth--; } i = k; } };
  assert.equal(css.split('@media(max-width:899px){').length - 1, 4, 'four below-900 blocks, as before');
  const outside = stripMq(stripC(css));
  assert.ok(!outside.includes('mh-info') && !outside.includes(':has(>'), 'no help-button rule outside the below-900 blocks');
  const blk = stripMq(stripC(css.slice(css.lastIndexOf('/*', iU), i04b)));
  assert.equal((blk.match(/\{/g) || []).length, 38, 'the UI4a block has 38 rules outside the query (UI4b adds 16 to the 22 of UI4a; UX1 removed the 3 notes and Show rules)');
});
check('CSS wide tables and rows: .tx-long wraps within 24-36ch; the focus row has the look of tr.focused (cell colour, gold inset, pinned cell and edge line); Front Office grade rows share one height', () => {
  const lg = decls(rules(u4, '.tx-scroll th.tx-long,.tx-scroll td.tx-long')[0]);
  assert.deepEqual([lg['white-space'], lg.width, lg['min-width'], lg['max-width'], lg['overflow-wrap']], ['normal', '36ch', '24ch', '36ch', 'break-word']);
  assert.ok(rules(u4, '.tx-scroll tbody tr.tx-focus>td,.tx-scroll tbody tr.tx-focus>th').some(x => x === 'background:#173943'));
  assert.ok(/\.lg-table tr\.focused td\{background:#173943\}/.test(css), 'the colour of tr.focused');
  assert.ok(rules(u4, '.tx-scroll tbody tr.tx-focus>:first-child').some(x => x === 'box-shadow:inset 3px 0 0 var(--gold)'));
  assert.ok(rules(u4, '.tx-can tbody tr.tx-focus .tx-pin').some(x => x === 'background:#173943'), 'the pinned cell');
  assert.ok(rules(u4, '.tx-can tr.tx-focus .tx-pin-first').some(x => x === 'box-shadow:inset 3px 0 0 var(--gold)'));
  assert.ok(rules(u4, '.tx-can tr.tx-focus .tx-pin-first.tx-pin-last').some(x => x === 'box-shadow:inset 3px 0 0 var(--gold),1px 0 0 #37515a'));
  assert.ok(rules(u4, '.fo-table td').some(x => x === 'vertical-align:middle'));
  assert.ok(rules(u4, '.fo-table .fo-grade-pair').some(x => /flex-direction:row/.test(x) && /align-items:center/.test(x)), 'mark, rank note and disclosure in one row');
  assert.ok(rules(u4, '.fo-table .fo-baseline[open]').some(x => /flex:1 1 100%/.test(x)), 'an open disclosure takes its own line');
});

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) { console.log('FAILED'); process.exitCode = 1; } else console.log('ALL PASS');
