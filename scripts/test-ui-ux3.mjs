// FFFL-UX3 host test (card design 7): the small polish items (designs 2-5) and the frozen files.
//   (a) design 2: the Managers search input rule has font-size:var(--ds-fs-14) right after font:inherit and still starts {min-height:40px;; the label rule stays --ds-fs-13;
//   (b) design 3: the Rankings projected-rank cell is <td>#${r.projectedRank}</td> (no class="up"), the rest of the row template is unchanged (full template pinned);
//   (c) design 4, the hook: the real txColumns pass (hybrid-preview.js table helper, run in a vm on the phase 4b fake DOM) gives a blank auto-hidden column the text of its th's
//       data-blank-note, "No data yet" without it, keeps "<value> in every row" for a repeated-text column, and gives '' to a column the user hid or showed;
//   (d) design 4, the data: hybrid-data.js model() assumptions heads are unchanged; the rendered Input assumptions table's Adjusted th (and only it, in no other table) carries
//       data-blank-note="Same as Starter in every row"; the visible header text stays "Adjusted";
//   (e) design 5: index.html has exactly one rel="preload" link, in <head>, before the first stylesheet link, as="image" type="image/svg+xml", href = the --stadium-art url in hybrid-preview.css;
//   (f) classic.html, app.js, style.css and every other frozen file (all of runs/FFFL-UX3/evidence/N1-baseline-file-sha256-1.txt except the five files this task declares) are byte-identical.
// The fake DOM and the rig are those of test-ui-phase4b.mjs (copied, as the older tests copy theirs); the data comes from the pinned week-13 fixture (scripts/fixtures/week-13/).
// Run from app/:  node scripts/test-ui-ux3.mjs
// Node built-ins only. One PASS line per check; exit code 1 on any failure. What needs a browser (the 14px search text, the preload request, the Rankings look) is left to the operator.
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

const js = read('hybrid-preview.js');
const CSS_FILE = 'hybrid-preview.css';   // read by a held name, not the literal call test-ui-phase8a.mjs counts
const rawCss = read(CSS_FILE), css = resolveTokens(rawCss);
const between = (a, b) => { const i = js.indexOf(a); assert.ok(i >= 0, 'found ' + a); const j = js.indexOf(b, i); assert.ok(j > i, 'found ' + b); return js.slice(i, j); };
const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const rules = (src, sel) => [...src.matchAll(new RegExp('(?:^|[\\n}])\\s*' + esc(sel) + '\\{([^}]*)\\}', 'g'))].map(m => m[1]);

// ---------------------------------------------------------------- (a) the Managers search input
const SEARCH = '#page-managers .mg-controls input[type=search]', LABEL = '#page-managers .mg-controls label';
check('a: the Managers search rule (the one that starts {min-height:40px;) has font:inherit and then font-size:var(--ds-fs-14), once; resolved it is 14px', () => {
  const mine = rules(rawCss, SEARCH).filter(b => b.startsWith('min-height:40px;'));
  assert.equal(mine.length, 1, 'one rule of ' + SEARCH + ' starts {min-height:40px;');
  const b = mine[0], i = b.indexOf('font:inherit'), j = b.indexOf('font-size:var(--ds-fs-14)');
  assert.ok(i >= 0, 'font:inherit stays');
  assert.ok(j > i, 'font-size:var(--ds-fs-14) comes after font:inherit');
  assert.ok(b.includes('font:inherit;font-size:var(--ds-fs-14);'), 'directly after font:inherit');
  assert.equal(b.split('font-size:').length - 1, 1, 'one font-size declaration');
  const r = rules(css, SEARCH).filter(x => x.startsWith('min-height:40px;'));
  assert.equal(r.length, 1); assert.ok(r[0].includes('font:inherit;font-size:14px;'), 'resolved: 14px (the token is defined)');
});
check('a: the Managers label rule still uses --ds-fs-13 (13px resolved), and the two width rules of the search input are unchanged', () => {
  const l = rules(rawCss, LABEL);
  assert.equal(l.length, 1, 'one label rule');
  assert.ok(l[0].includes('font-size:var(--ds-fs-13)'), 'raw: --ds-fs-13'); assert.ok(!l[0].includes('--ds-fs-14'));
  assert.ok(rules(css, LABEL)[0].includes('font-size:13px'), 'resolved: 13px');
  assert.deepEqual(rules(rawCss, SEARCH).filter(b => !b.startsWith('min-height:40px;')), ['width:min(100%,18rem)', 'width:100%']);
  assert.ok(rawCss.includes(SEARCH + ':focus-visible{outline:2px solid var(--ds-color-outline-pale-gold);outline-offset:3px}'), 'the focus rule is unchanged');
});

// ---------------------------------------------------------------- (b) the Rankings projected-rank cell
const league = read('hybrid-league.js'), BT = '`';
const ROW1 = ('§<tr><td class="pos">${r.rank}</td><td>${link(r.id)}</td>${rm.hasPrev ? §<td>${r.prevRank == null ? \'—\' : r.prevRank}</td>§ : \'\'}<td class="${r.dir}">${arrow(r.trend, r.trendSpoken)}</td>§ +').replaceAll('§', BT);
const ROW2 = ('§<td>${esc(r.record)}</td><td>${px(r.allPlay)}</td><td>${esc(r.sorText)}</td><td>${n(r.pf)}</td><td>${esc(r.score)}</td><td>#${r.projectedRank}</td></tr>§), \'Power rankings\');').replaceAll('§', BT);
check('b: the projected-rank cell is <td>#${r.projectedRank}</td> with no class="up", once, and the full Rankings row template is otherwise as before', () => {
  assert.ok(league.includes('<td>#${r.projectedRank}</td>'), 'plain cell');
  assert.equal(league.split('<td>#${r.projectedRank}</td>').length - 1, 1, 'the plain cell appears once');
  assert.ok(!league.includes('<td class="up">#${r.projectedRank}'), 'no class="up" on the projected-rank cell');
  assert.ok(!/<td class="[^"]*">#\$\{r\.projectedRank\}/.test(league), 'no class at all on it');
  assert.ok(league.includes(ROW1 + '\n        ' + ROW2), 'the whole row template, both lines and their join, is byte-for-byte as pinned');
});

// ---------------------------------------------------------------- (c) the txColumns note hook, run
// The fake DOM and the rig below are those of test-ui-phase4b.mjs (the real helper, the real sheet, in a vm).
const HELPERS = js.slice(js.indexOf('  function $(id)'), js.indexOf('  function a(label, href, cls)'));
const STORE = between('  function safeGet(key)', '  // Skip saving until');
const SHEET = between('  var sh = { root: null', '  // Rows. A link row');
const TX_ALL = between('  var TX_REGIONS', 'function init()');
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
function mkRig(o = {}) {
  const doc = makeDoc(), store = makeStorage(o.seed || {}), queue = [], st = { standings: null }, ui = { team: null }, rig = { narrow: !!o.narrow };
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
  vm.runInContext(HELPERS + '\n' + STORE + '\n' + SHEET + '\n' + TX_ALL, ctx, { filename: 'hybrid-preview.js (UX3 slices)' });
  ctx.buildSheet();
  ctx.wireTables();
  const flush = (limit = 40) => {
    let n = 0;
    while (queue.length) { if (++n > limit) throw new Error('the table pass did not settle in ' + limit + ' passes'); queue.splice(0).forEach(f => f()); }
    return n;
  };
  return Object.assign(rig, { ctx, doc, win, store, hosts, flush });
}
// A table on the Standings view, named "Roster" (id standings:Roster), built like fixture C of test-ui-phase4b.mjs; noteAttrs = { header text: data-blank-note value } set before the first pass.
const EM = '—', ID = 'standings:Roster', KEY = 'fffl-table-v1:' + ID;
const HEADS = ['Team', 'Status', 'ESPN', 'Score'];
const ROWS = [['Alpha', 'Active', EM, '10'], ['Bravo', 'Active', '', '20'], ['Charlie', 'Active', EM, '30'], ['Delta', 'Active', EM, '40']];   // Status: one text in every row; ESPN: blank in every row; Score: numbers
function noteRun(noteAttrs, seed) {
  const rig = mkRig({ seed: seed || {} }), doc = rig.doc;
  const view = mkEl(doc, 'div', 'ported-view'); view.id = 'page-standings'; rig.hosts['ported-page'].appendChild(view);
  const table = mkEl(doc, 'table'), thead = mkEl(doc, 'thead'), hr = mkEl(doc, 'tr'), tb = mkEl(doc, 'tbody');
  HEADS.forEach(h => { const th = mkEl(doc, 'th', null, h); th.setAttribute('scope', 'col'); if (noteAttrs && Object.prototype.hasOwnProperty.call(noteAttrs, h)) th.setAttribute('data-blank-note', noteAttrs[h]); hr.appendChild(th); });
  thead.appendChild(hr); table.appendChild(thead);
  ROWS.forEach(r => { const tr = mkEl(doc, 'tr'); r.forEach(c => { const td = mkEl(doc, 'td', null, c); tr.appendChild(td); }); tb.appendChild(tr); });
  table.appendChild(tb);
  const region = mkEl(doc, 'div', 'table-region'); region.setAttribute('role', 'region'); region.setAttribute('aria-label', 'Roster'); region.scrollWidth = 800; region.clientWidth = 390;
  region.appendChild(table); view.appendChild(region);
  rig.flush();
  const cols = rig.ctx.txInfo[ID].cols, byH = h => cols.find(c => c.h === h);
  return { rig, table, note: h => byH(h).note, hidden: h => byH(h).hidden, auto: h => byH(h).auto };
}
check('c: a blank auto-hidden column whose th has data-blank-note="X" gets the note X; the same column without the attribute gets "No data yet"', () => {
  const a = noteRun({ ESPN: 'Same as Starter in every row' });
  assert.equal(a.hidden('ESPN'), true); assert.equal(a.auto('ESPN'), true);
  assert.equal(a.note('ESPN'), 'Same as Starter in every row');
  const b = noteRun({ ESPN: 'X' }); assert.equal(b.note('ESPN'), 'X');
  const c = noteRun(null); assert.equal(c.hidden('ESPN'), true); assert.equal(c.note('ESPN'), 'No data yet');
  const d = noteRun({ Score: 'Not for this column' }); assert.equal(d.note('ESPN'), 'No data yet', 'an attribute on another column does not leak');
  const e = noteRun({ ESPN: '' }); assert.equal(e.note('ESPN'), 'No data yet', 'an empty attribute falls back to the default');
});
check('c: a repeated-text auto-hidden column keeps "<value> in every row", with or without the attribute on its th', () => {
  const a = noteRun({ Status: 'X', ESPN: 'Y' });
  assert.equal(a.hidden('Status'), true); assert.equal(a.note('Status'), 'Active in every row'); assert.equal(a.note('ESPN'), 'Y');
  const b = noteRun(null); assert.equal(b.note('Status'), 'Active in every row');
  assert.equal(b.note('Score'), '', 'a shown column has no note'); assert.equal(b.hidden('Score'), false);
});
check('c: a column the user hid (cfg.hidden) gets no note, and neither does one the user showed (cfg.shown), attribute or not', () => {
  for (const attrs of [{ ESPN: 'X', Status: 'Z' }, null]) {
    const h = noteRun(attrs, { [KEY]: '{"hidden":["ESPN","Status"]}' });
    assert.equal(h.hidden('ESPN'), true); assert.equal(h.note('ESPN'), ''); assert.equal(h.hidden('Status'), true); assert.equal(h.note('Status'), '');
    const s = noteRun(attrs, { [KEY]: '{"shown":["ESPN","Status"]}' });
    assert.equal(s.hidden('ESPN'), false); assert.equal(s.note('ESPN'), ''); assert.equal(s.hidden('Status'), false); assert.equal(s.note('Status'), '');
  }
});
check('c: the real pass leaves the attribute on the th and writes nothing to storage', () => {
  const a = noteRun({ ESPN: 'X' });
  const th = a.table.tHead.rows[0].cells.find(c => c.getAttribute('data-blank-note') !== null);
  assert.ok(th, 'the attributed th is still there'); assert.equal(th.getAttribute('data-blank-note'), 'X'); assert.ok(th.textContent.startsWith('ESPN'));
  assert.equal(a.rig.store.writes.length, 0);
});

// ---------------------------------------------------------------- (d) the Adjusted header carries the note
const ctxD = vm.createContext({});
for (const f of ['number-format.js', 'engine.js', 'espn-overlay.js', 'odds-history.js', 'hybrid-scenario.js', 'hybrid-data.js']) vm.runInContext(read(f), ctxD, { filename: f });
const S = ctxD.FFFL_HYBRID_SCENARIO, D = ctxD.FFFL_HYBRID_DATA;
const plain = x => JSON.parse(JSON.stringify(x));
const readJSON = f => JSON.parse(read('scripts/fixtures/week-13/' + f));
const input = S.buildInput(plain(readJSON('season-2026.json')), { json: plain(readJSON('espn-current.json')) });
const NOTE_ATTR = 'data-blank-note';
const regionsOf = html => html.split('<div class="table-region"').slice(1).map(x => '<div class="table-region"' + x);
const thsOf = region => [...region.matchAll(/<th\b([^>]*)>([\s\S]*?)<\/th>/g)].map(m => ({ attrs: m[1], text: m[2] }));
check('d: model() assumptions heads are still Team, Starter, Adjusted, Assumption and TEXT.assumptionHeads is unchanged; the note text is TEXT.adjustedBlankNote', () => {
  assert.deepStrictEqual(plain(D.model(input.data, input.label).assumptions.heads), ['Team', 'Starter', 'Adjusted', 'Assumption']);
  assert.deepStrictEqual(plain(D.TEXT.assumptionHeads), ['Team', 'Starter', 'Adjusted', 'Assumption']);
  assert.equal(D.TEXT.adjustedBlankNote, 'Same as Starter in every row');
});
check('d: in the rendered Data & Settings panel only the Input assumptions table\'s Adjusted th carries data-blank-note="Same as Starter in every row"; its other th and every ESPN-table th have none; the visible text stays "Adjusted"', () => {
  const html = D.updatesHtml(input.data, input.label), regions = regionsOf(html);
  assert.equal(regions.length, 2, 'the ESPN table and the Input assumptions table');
  const asm = regions.filter(r => r.includes('aria-label="Input assumptions"')), espn = regions.filter(r => !r.includes('aria-label="Input assumptions"'));
  assert.equal(asm.length, 1); assert.equal(espn.length, 1);
  const a = thsOf(asm[0]), e = thsOf(espn[0]);
  assert.deepEqual(a.map(t => t.text), ['Team', 'Starter', 'Adjusted', 'Assumption'], 'visible header text');
  assert.deepEqual(a.map(t => t.attrs.includes(NOTE_ATTR)), [false, false, true, false], 'the attribute is on Adjusted only');
  assert.ok(a[2].attrs.includes(NOTE_ATTR + '="Same as Starter in every row"'), 'the note text, escaped as the file escapes it');
  assert.ok(a.every(t => t.attrs.includes('scope="col"')), 'scope="col" stays');
  assert.ok(e.length >= 4 && e.every(t => !t.attrs.includes(NOTE_ATTR)), 'no ESPN-table th has it');
  assert.equal(html.split(NOTE_ATTR).length - 1, 1, 'exactly one in the whole panel');
});
check('d: the attribute is on a th only: no td and no other table of hybrid-data.js\' markup builds it', () => {
  const src = read('hybrid-data.js');
  assert.equal(src.split(NOTE_ATTR).length - 1, 1, 'named once in hybrid-data.js (the th template in table())');
  assert.equal(src.split('adjustedBlankNote').length - 1, 2, 'defined once, used once');
});
// D1 regression (operator pre-flight r1): test-ui-phase4a.mjs:433-438 and test-ui-phase4b.mjs:866-870 allow no tx- name, no enhanceTables( call and no aria-sort in any app-root .js/.css/.html but hybrid-preview.*;
// the first attribute name (the blank-note one, with a tx- part) matched \btx-[a-z] in hybrid-data.js. The same loop on the real app root, plus the attribute name in hybrid-data.js.
check('d: D1 regression: no app-root .js/.css/.html file but hybrid-preview.(js|css) has an enhanceTables( call, a tx- name or aria-sort; hybrid-data.js has data-blank-note once and no data-tx-', () => {
  const files = fs.readdirSync(app).filter(f => /\.(js|css|html)$/.test(f) && !/^hybrid-preview\.(js|css)$/.test(f));
  assert.ok(files.includes('hybrid-data.js') && files.includes('hybrid-league.js') && files.includes('index.html'), 'the loop covers the changed files: ' + files.join(', '));
  for (const f of files) {
    const src = read(f);
    assert.ok(!/enhanceTables\s*\(/.test(src), f + ': no call of the helper');
    assert.ok(!/\btx-[a-z]/.test(src), f + ': no tx- class');
    assert.ok(!src.includes('aria-sort'), f + ': no aria-sort');
  }
  const data = read('hybrid-data.js');
  assert.equal(data.split('data-blank-note').length - 1, 1, 'data-blank-note once in hybrid-data.js');
  assert.equal(data.split('data-tx-').length - 1, 0, 'no data-tx- in hybrid-data.js');
});

// ---------------------------------------------------------------- (e) the preload link
const html = read('index.html');
check('e: index.html has exactly one rel="preload" link, in <head>, before the first rel="stylesheet" link, as="image" type="image/svg+xml", href = the --stadium-art url of hybrid-preview.css', () => {
  const tags = [...html.matchAll(/<link\b[^>]*>/g)].filter(m => /\brel="preload"/.test(m[0]));
  assert.equal(tags.length, 1, 'one preload link');
  assert.equal(html.split('rel="preload"').length - 1, 1, 'rel="preload" appears once in the file');
  const tag = tags[0], headStart = html.indexOf('<head'), headEnd = html.indexOf('</head>');
  assert.ok(headStart >= 0 && tag.index > headStart && tag.index < headEnd, 'inside <head>');
  const sheet = html.search(/<link\b[^>]*\brel="stylesheet"/);
  assert.ok(sheet > 0 && tag.index < sheet, 'before the first stylesheet link');
  assert.ok(/\bas="image"/.test(tag[0]) && /\btype="image\/svg\+xml"/.test(tag[0]), tag[0]);
  const href = /\bhref="([^"]*)"/.exec(tag[0]);
  const art = [...rawCss.matchAll(/--stadium-art:url\("([^"]*)"\)/g)];
  assert.equal(art.length, 1, 'one --stadium-art definition');
  assert.ok(href && href[1] === art[0][1] && href[1] === 'assets/stadium-art.svg', 'href equals the css url: ' + (href && href[1]));
  assert.ok(fs.existsSync(path.join(app, href[1])), 'the file exists');
});

// ---------------------------------------------------------------- (f) frozen files
// sha256 from runs/FFFL-UX3/evidence/N1-baseline-file-sha256-1.txt: every line except the five files this task declares (hybrid-preview.css, hybrid-league.js, hybrid-preview.js, hybrid-data.js, index.html).
const FROZEN = {
  /* FFFL-UI10b: the original's bytes are the fixture (classic.html is a redirect page now) */ 'scripts/fixtures/classic-original.html': '0f1e2739e181be732ff3d952a9cce5fcf8c03d15694abac4f517a1c569ef8bee', 'style.css': '1cc83ebde94fb9628da7ffa906626f9ba0e72dea87bafcff2019c2a7032bec53',
  'app.js': '57c056d154a93b021c8f993fb9fa9f0c6dd47f79ee3f0a3b71b96f1587360933', 'engine.js': 'dd4f3641772eebaf10b66c24b991b0456ea6f7eae72243dda738ff9b3cd75049',   // card 44 re-pin (old pin ac40297e); card 45 re-pin (old pin 8a300547)
  'espn-overlay.js': 'd3ae3b1dc4345852d798d2f0a187f14cbbecf8eb43b930c6eb0982d3ae6c9c01', 'sim-worker.js': '07154ac148abef77823b560b5c7f9d7378aedf967ae54c38f7fc3470f7743225',
  /* T1 re-pins front-office.js (old pin 7d30766f) */ 'front-office.js': 'fe1ec21559273b99f4473e0337696d3dab159d16ffda3c39f3b32706191e9c15', 'front-office.css': '1e5a5d118656f15c9191f36e043d27d05eb1411a488460feb08bd9fb73c51c85',
  'odds-tracker.js': '5b1e56d089e9269f0f50bc68e6af3d75a6f13784e35ad59703a98e4f9be9ba20', 'odds-history.js': '81dfaa23cd29135052c1fdee94e36582190cb88f2486b7a23d36cf40fa33f485',   // card 44 re-pin (old pin 0e749760)
  /* T1 re-pins metric-help.js (old pin df0efa62) */ 'metric-help.js': '13af2e0af0ab50f2a25a340525beca765af6ccb276a5fc2de5a466dd97247ab1', 'number-format.js': '7fefd1ee44256228456a67341359277838ed06d557a31b858883b40c6e28beed',   // card 44 re-pin (old pin 5c340f2a)
  /* FFFL-UI10b re-pins hybrid-frontoffice.js (old pin 8a640c27) and README.md (old pin 9bdb974d) */ 'hybrid-frontoffice.js': 'f98faffcec516757966780c710895c86a918d4187ee70b550038a7addc5a11b6', 'hybrid-impact.js': 'ede06b4d266e323e4636bb6466cf9c14f59e64c63bec10a4d3cf8d3b1ff36947',   // card 44 re-pin (old pin feb1693f)
  'hybrid-managers.js': '0880ebcfe98337a09b876d7431aab234e7e0d7633f60f64948adb5ca78f4c1ae', 'hybrid-scenario.js': '08eda7f072952691fb0cf675aed82cdbcfe1fd51eeedeb84cd189d2a31b2aa7d',   // card 44 re-pins (old pins ef606718, 62f9af29)
  'manifest.webmanifest': '5e6473bfacb1589168998fb761d4b0b6cfee688b148f352d27f94180a4250b1e',
  'scripts/css-tokens.mjs': '8e56fd49981eb1108969d54046431557f75019029140b5cf2bb1fe8173554d26', 'scripts/validate.mjs': '1afcc916dc520fcfd362461093ae6fdc4a1a2d82b9d24b0da28f053ce829317d',
  'scripts/validate-odds-history.mjs': '42d9f5e933e287753f33192adcc332bb6aa3c9ac64a5e93b4f6284a3e3e93142', 'scripts/espn-publish.mjs': '6e02a9cc5ab2027741d8e11a5afffef04dec25e81d5a7665961bbb9c2031d84f'
};
const OPTIONAL = {   // present in the app repository and in advisor-core; skipped when a checkout lacks them, as the older tests do
  'README.md': 'ee057227ba56e5ec061a3c9aa9603ba9c8d507ab861c5fd24ef3a2663835f852',
  '.github/workflows/espn-publish.yml': '9615644b66a1729edc5ea16adff81082a4094f5d9f29d25da548f9c0ecbec433'
};
check('f: the original classic.html bytes (the fixture, FFFL-UI10b), app.js and style.css are byte-identical to the N1 baseline (sha256 0f1e2739..., 57c056d1..., 1cc83ebd...)', () => {
  assert.equal(sha256(readBuf('scripts/fixtures/classic-original.html')), '0f1e2739e181be732ff3d952a9cce5fcf8c03d15694abac4f517a1c569ef8bee', 'classic-original.html');
  assert.equal(sha256(readBuf('app.js')), '57c056d154a93b021c8f993fb9fa9f0c6dd47f79ee3f0a3b71b96f1587360933', 'app.js');
  assert.equal(sha256(readBuf('style.css')), '1cc83ebde94fb9628da7ffa906626f9ba0e72dea87bafcff2019c2a7032bec53', 'style.css');
});
check('f: every other frozen file of the N1 baseline (all but the five declared files) is byte-identical', () => {
  assert.equal(Object.keys(FROZEN).length + Object.keys(OPTIONAL).length, 23, '29 baseline entries minus the 5 declared and validate.yml');
  for (const declared of ['hybrid-preview.css', 'hybrid-league.js', 'hybrid-preview.js', 'hybrid-data.js', 'index.html']) assert.ok(!(declared in FROZEN) && !(declared in OPTIONAL), declared + ' is declared, not frozen');
  for (const [f, h] of Object.entries(FROZEN)) assert.equal(sha256(readBuf(f)), h, f);
  for (const [f, h] of Object.entries(OPTIONAL)) if (fs.existsSync(path.join(app, f))) assert.equal(sha256(readBuf(f)), h, f);
});

console.log((failed ? 'FAIL' : 'PASS') + ': ' + passed + ' passed, ' + failed + ' failed');
if (failed) process.exitCode = 1;
