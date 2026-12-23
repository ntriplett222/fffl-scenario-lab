// FFFL-UI3 host test: UI handoff Phase 3 (mobile navigation below 900 px and phone tables).
// Static and vm checks: the bottom tab bar and its current-tab mapping for the 24 routes (syncPhoneChrome runs in a vm), the shared sheet (open, close, Tab trap, Escape, focus return,
// one at a time) run in a vm against a small fake DOM, the More, Team and Pages sheets, the page switchers' short labels, the Front Office picker, the shared table helper
// (enhanceTables runs in a vm against fake tables) with its CSS, the Playoff picture and Leaderboard column orders, and classic.html unchanged.
// Run from app/:  node scripts/test-ui-phase3.mjs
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
const noHtmlComments = src => src.replace(/<!--[\s\S]*?-->/g, '');
const plain = v => JSON.parse(JSON.stringify(v));   // values made in a vm context compare as plain objects

let failed = 0, passed = 0;
const names = [];
function check(name, fn) {
  names.push(name);
  try { fn(); passed++; console.log('PASS ' + name); }
  catch (e) { failed++; console.log('FAIL ' + name + ': ' + (e && e.message ? e.message.split('\n')[0] : e)); }
}

const CLASSIC_SHA = '0f1e2739e181be732ff3d952a9cce5fcf8c03d15694abac4f517a1c569ef8bee';
const html = read('index.html'), body = noHtmlComments(html), js = read('hybrid-preview.js'), css = resolveTokens(read('hybrid-preview.css'));
const fo = read('front-office.js'), leagueSrc = read('hybrid-league.js'), tracker = read('odds-tracker.js');
const season = JSON.parse(read('scripts/fixtures/week-13/season-2026.json'));
// The Phase 3 navigation rules of hybrid-preview.css: from their comment to the comment of the table helper.
const PHONE_CSS = css.slice(css.indexOf('Phase 3 phone navigation'), css.indexOf('shared table helper'));

const FRONT = ['frontoffice', 'foleague', 'fodraft', 'fomoves', 'folineups', 'foluck', 'foopportunity', 'foawards'];
const ALL_VIEWS = ['home', 'overview', 'trends', 'seeding', 'impact', 'postseason', 'scenario', 'team', 'schedule', 'rooting', 'standings', 'rankings', 'results', 'watch', 'managers', 'updates', ...FRONT];
const section = (src, open, close) => { const i = src.indexOf(open); assert.ok(i >= 0, 'found ' + open); const j = src.indexOf(close, i); assert.ok(j > i, 'closed ' + open); return src.slice(i, j); };
const attrs = tag => Object.fromEntries([...tag.matchAll(/\s([a-z-]+)="([^"]*)"/g)].map(m => [m[1], m[2]]));
const dec = s => s.replace(/&amp;/g, '&');
const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// Bodies of the rules whose selector is exactly sel (a rule starts after a newline or a closing brace).
const rules = (src, sel) => [...src.matchAll(new RegExp('(?:^|[\\n}])\\s*' + esc(sel) + '\\{([^}]*)\\}', 'g'))].map(m => m[1]);
// A function of hybrid-preview.js (two-space indent, closing brace on its own line) or the text between two markers.
const fnSrc = (name) => { const i = js.indexOf('function ' + name + '('); assert.ok(i >= 0, 'found function ' + name); const j = js.indexOf('\n  }\n', i); assert.ok(j > i, 'closed ' + name); return js.slice(i, j + 4); };
const between = (a, b) => { const i = js.indexOf(a); assert.ok(i >= 0, 'found ' + a); const j = js.indexOf(b, i); assert.ok(j > i, 'found ' + b); return js.slice(i, j); };

function routeTable() {
  const m = js.match(/var ROUTES = (\{[\s\S]*?\});/);
  assert.ok(m, 'ROUTES found');
  const ctx = vm.createContext({});
  vm.runInContext('var ROUTES = ' + m[1] + ';', ctx);
  return plain(vm.runInContext('Object.keys(ROUTES).map(function (k) { return ROUTES[k]; })', ctx));
}
function loadTracker() {
  const ctx = vm.createContext({ FFFL_ODDS: {} });
  vm.runInContext(tracker, ctx, { filename: 'odds-tracker.js' });
  return ctx.FFFL_ODDS_TRACKER;
}
const T = loadTracker();
const EXPECTED_ORDER = ['Chuba Chuba Tuten', 'Dakstreet Boys', 'The Doug Judyz', 'Enchanted To Beat You', 'Game of Throws', 'Hot Chubb Time Machine',
  'THE MEG', 'OJ Glove Company', 'Rick Roller', 'Sir Nix-a-Lot', 'The WODfather', 'Wow'];

// The nav of Phase 2 (for the cross-check of the tab bar).
const nav = section(html, '<nav class="shell-nav"', '</nav>');
const navLinks = [...nav.matchAll(/<a href="([^"]+)" id="([^"]+)" data-views="([^"]+)"( aria-current="page")?>([^<]+)<\/a>/g)].map(m => ({ href: m[1], id: m[2], views: m[3], label: m[5] }));

// ---------------------------------------------------------------- fake DOM (just enough for the sheet, switcher and table code)
function makeClassList() {
  const s = new Set();
  return {
    add: (...c) => { c.forEach(x => s.add(x)); },
    remove: (...c) => { c.forEach(x => s.delete(x)); },
    contains: c => s.has(c),
    toggle(c, f) { const on = f === undefined ? !s.has(c) : !!f; if (on) s.add(c); else s.delete(c); return on; },
    names: () => [...s].sort()
  };
}
function matches(n, s) {
  const m = s.match(/^([a-z0-9]*)((?:\.[\w-]+)*)(\[[\w-]+\])?(:not\(:disabled\))?$/);
  if (!m) throw new Error('unsupported selector: ' + s);
  if (m[1] && n.tag !== m[1]) return false;
  const cls = String(n.className || '').split(/\s+/);
  for (const c of m[2].split('.').filter(Boolean)) if (!cls.includes(c)) return false;
  if (m[3]) { const a = m[3].slice(1, -1); if (a === 'href' ? !n.href : !(a in n.attrs)) return false; }
  if (m[4] && n.disabled) return false;
  return true;
}
function makeDom() {
  const doc = { handlers: {}, activeElement: null };
  const win = { handlers: {} };
  function mk(tag) {
    const n = {
      tag, id: '', className: '', href: '', type: '', hidden: false, disabled: false, tabIndex: 0, scrollTop: 0, value: '', _text: '', children: [], parentNode: null, attrs: {}, handlers: {}, events: [],
      classList: makeClassList(),
      get textContent() { return this._text + this.children.map(c => c.textContent).join(''); },
      set textContent(v) { this._text = String(v); this.children = []; },
      get lastChild() { return this.children[this.children.length - 1] || null; },
      get firstChild() { return this.children[0] || null; },
      get childNodes() { return this.children; },
      appendChild(c) { c.parentNode = this; this.children.push(c); return c; },
      removeChild(c) { const i = this.children.indexOf(c); if (i >= 0) { this.children.splice(i, 1); c.parentNode = null; } return c; },
      cloneNode(deep) {
        const c = mk(this.tag); c.className = this.className; c._text = this._text; Object.assign(c.attrs, this.attrs);
        String(this.className).split(/\s+/).filter(Boolean).forEach(x => c.classList.add(x));
        if (deep) this.children.forEach(k => c.appendChild(k.cloneNode(true)));
        return c;
      },
      insertBefore(c, ref) { c.parentNode = this; const i = this.children.indexOf(ref); this.children.splice(i < 0 ? this.children.length : i, 0, c); return c; },
      setAttribute(k, v) { this.attrs[k] = String(v); },
      getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; },
      removeAttribute(k) { delete this.attrs[k]; },
      addEventListener(t, f) { (this.handlers[t] = this.handlers[t] || []).push(f); },
      dispatchEvent(e) { this.events.push(e); return true; },
      click() { (this.handlers.click || []).slice().forEach(f => f({ type: 'click', target: this })); },
      focus() { doc.activeElement = this; },
      contains(x) { for (let p = x; p; p = p.parentNode) if (p === this) return true; return false; },
      descendants() { return this.children.flatMap(c => (c.descendants ? [c, ...c.descendants()] : [c])); },
      querySelectorAll(sel) { const parts = sel.split(',').map(s => s.trim()); return this.descendants().filter(d => d.tag && parts.some(p => matches(d, p))); },
      querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
    };
    return n;
  }
  doc.documentElement = mk('html');
  doc.body = mk('body');
  doc.createElement = t => mk(t);
  doc.createTextNode = t => ({ textContent: String(t), parentNode: null, cloneNode() { return doc.createTextNode(this.textContent); } });
  doc.getElementById = id => doc.body.descendants().find(n => n.id === id) || null;
  doc.addEventListener = (t, f) => { (doc.handlers[t] = doc.handlers[t] || []).push(f); };
  doc.querySelector = sel => {
    const m = sel.match(/^#([\w-]+) (\.[\w-]+)$/);
    if (!m) throw new Error('unsupported selector: ' + sel);
    const p = doc.getElementById(m[1]);
    return p ? p.querySelector(m[2]) : null;
  };
  win.addEventListener = (t, f) => { (win.handlers[t] = win.handlers[t] || []).push(f); };
  return { doc, win, mk };
}
class FakeEvent { constructor(type, init) { this.type = type; this.bubbles = !!(init && init.bubbles); } }

// The Phase 3 code of hybrid-preview.js that runs in the vm, cut out by markers, with the small helpers it needs.
const PRELUDE = [
  js.slice(js.indexOf('  function $(id)'), js.indexOf('  function a(label, href, cls)')),
  js.match(/  function teamsAZ\(list\) \{[^\n]*/)[0],
  js.slice(js.indexOf('function fmtShort(ms) {'), js.indexOf('function fmtAge(ms) {')),
  js.match(/var L = \{[\s\S]*?\n  \};/)[0],
  js.match(/var FRONT = \[[^\]]*\];/)[0],
  js.match(/var SHORT_LABELS = \{[\s\S]*?\n  \};/)[0]
].join('\n');
const SHEET_SRC = between('  var sh = { root: null', '  // Switchers: both labels');
const SWITCH_SRC = between('  // Switchers: both labels', '  // Phone status line:');

function rigPhone(opts = {}) {
  const { doc, win, mk } = makeDom();
  if (opts.matchMedia) win.matchMedia = opts.matchMedia;
  const st = { season: null, espn: null, standings: null }, ui = { view: 'home', team: null, loading: false };
  const ctx = vm.createContext({ document: doc, window: win, st, ui, Event: FakeEvent, FFFL_ODDS_TRACKER: T });
  vm.runInContext(PRELUDE + '\n' + SHEET_SRC + '\n' + SWITCH_SRC, ctx, { filename: 'hybrid-preview.js (Phase 3 slices)' });
  return { ctx, doc, win, mk, st, ui };
}
function fixture(r, id, tag = 'div', parent = r.doc.body, cls = '') { const n = r.mk(tag); n.id = id; n.className = cls; parent.appendChild(n); return n; }
const fire = (target, type, e) => (target.handlers[type] || []).forEach(f => f(e));
const key = (k, shiftKey = false) => { const e = { key: k, shiftKey, prevented: false, preventDefault() { this.prevented = true; } }; return e; };
const rowInfo = row => { const t = row.children[0]; return { tag: row.tag, label: t.children[0].textContent, note: t.children[1] ? t.children[1].textContent : '', href: row.href || '', current: row.getAttribute('aria-current') }; };

const FO_PAGES = [
  ['frontoffice', 'Report card', 'Manager grade and the evidence behind it.'],
  ['foleague', 'Leaderboard', 'Management outcomes ranked across the league.'],
  ['fodraft', 'Draft & keepers', 'Draft and keeper returns against round peers.'],
  ['fomoves', 'Roster moves', 'Waiver, free-agent and trade moves, and the players released.'],
  ['folineups', 'Lineups', 'Weekly lineups against the best legal lineup.'],
  ['foluck', 'Schedule luck', 'Wins against all-play expectation.'],
  ['foopportunity', 'Skill & opportunity', 'Outcome index, roster depth and close games.'],
  ['foawards', 'League awards', 'Season award leaders.']
];
function addPages(r) {
  for (const [id] of FO_PAGES) {
    const wrap = section(body, '<div id="page-' + id + '"', '<div id="' + id + '"');
    const pg = fixture(r, 'page-' + id);
    const t = r.mk('h1'); t.className = 'pv-title'; t.textContent = dec(wrap.match(/<h1 class="pv-title">([^<]*)<\/h1>/)[1]); pg.appendChild(t);
    const d = r.mk('p'); d.className = 'page-desc'; d.textContent = dec(wrap.match(/<p class="page-desc">([^<]*)<\/p>/)[1]); pg.appendChild(d);
  }
}

// ---------------------------------------------------------------- 1 tab bar
const TAB_TAGS = (() => {
  const bar = section(html, '<nav class="tabbar"', '</nav>');
  return [...bar.matchAll(/<(a|button)\s([^>]*)>([\s\S]*?)<\/\1>/g)].map(m => ({ tag: m[1], a: attrs(' ' + m[2]), inner: m[3], label: (m[3].match(/<span>([^<]*)<\/span>/) || [])[1] }));
})();
const TAB_VIEW = v => ['home'].includes(v) ? 'tb-home' : ['overview', 'trends', 'seeding', 'impact', 'postseason'].includes(v) ? 'tb-overview' : v === 'scenario' ? 'tb-scenario'
  : ['standings', 'rankings', 'results', 'watch', 'managers'].includes(v) ? 'tb-standings' : 'tb-more';
check('tab bar: nav#tabbar has its own aria-label (not the desktop nav\'s) and exactly five tabs in order Home, Playoffs, What-If, League, More with the card hrefs', () => {
  const tag = attrs(html.match(/<nav class="tabbar"[^>]*>/)[0]);
  assert.equal(tag.id, 'tabbar');
  assert.equal(tag['aria-label'], 'Main sections');
  assert.notEqual(tag['aria-label'], attrs(html.match(/<nav class="shell-nav"[^>]*>/)[0])['aria-label'], 'two landmarks, two names');
  assert.equal((html.match(/id="tabbar"/g) || []).length, 1);
  assert.equal(TAB_TAGS.length, 5);
  assert.deepEqual(TAB_TAGS.map(t => t.label), ['Home', 'Playoffs', 'What-If', 'League', 'More']);
  assert.deepEqual(TAB_TAGS.map(t => t.tag), ['a', 'a', 'a', 'a', 'button']);
  assert.deepEqual(TAB_TAGS.map(t => t.a.id), ['tb-home', 'tb-overview', 'tb-scenario', 'tb-standings', 'tb-more']);
  assert.deepEqual(TAB_TAGS.slice(0, 4).map(t => t.a.href), ['index.html#home', 'index.html#overview', 'index.html#scenario', 'index.html#standings']);
  for (const t of TAB_TAGS) { assert.equal(t.a.class, 'tab'); assert.ok(t.inner.includes('<svg') && t.inner.includes('aria-hidden="true"'), 'decorative icon ' + t.label); }
  assert.equal(TAB_TAGS.filter(t => t.a['aria-current']).length, 1, 'one static aria-current');
  assert.equal(TAB_TAGS[0].a['aria-current'], 'page', 'Home before any route runs');
});
check('tab bar: More is a button with aria-haspopup="dialog" and aria-expanded, no href; it opens the More sheet', () => {
  const more = TAB_TAGS[4].a;
  assert.equal(more.type, 'button');
  assert.equal(more['aria-haspopup'], 'dialog');
  assert.equal(more['aria-expanded'], 'false');
  assert.ok(!('href' in more));
  assert.ok(js.includes("if (more) more.addEventListener('click', function () { openSheet(more, 'More', fillMore); });"));
  assert.ok(js.includes("var tb = $('team-btn'), more = $('tb-more');"));
});
check('tab bar: the data-views of the five tabs map each of the 24 route views to exactly one tab, equal the values of ROUTES, and More holds Teams, the 8 Front Office ids and Data', () => {
  const all = TAB_TAGS.flatMap(t => t.a['data-views'].split(' '));
  assert.equal(all.length, 24);
  assert.equal(new Set(all).size, 24, 'no view on two tabs');
  assert.deepEqual([...all].sort(), [...ALL_VIEWS].sort());
  assert.deepEqual([...new Set(routeTable())].sort(), [...ALL_VIEWS].sort(), 'the tabs name exactly the views ROUTES can open');
  assert.deepEqual(TAB_TAGS[4].a['data-views'].split(' ').sort(), ['team', 'schedule', 'rooting', ...FRONT, 'updates'].sort());
  // the same split as the desktop nav: Home, Playoffs, What-If, League are nav groups 0, 1, 2, 4; More is Teams + Front Office + Data (groups 3, 5, 6)
  assert.equal(navLinks.length, 7);
  for (const [t, g] of [[0, 0], [1, 1], [2, 2], [3, 4]]) assert.equal(TAB_TAGS[t].a['data-views'], navLinks[g].views);
  assert.deepEqual(TAB_TAGS[4].a['data-views'].split(' ').sort(), [3, 5, 6].flatMap(g => navLinks[g].views.split(' ')).sort());
});
check('tab bar: syncPhoneChrome (run in a vm) makes exactly one tab current for each of the 24 views, and showView calls it', () => {
  const tabs = TAB_TAGS.map(t => ({ id: t.a.id, dataset: { views: t.a['data-views'] }, attrs: {}, setAttribute(k, v) { this.attrs[k] = v; }, removeAttribute(k) { delete this.attrs[k]; } }));
  const calls = [];
  const ctx = vm.createContext({ document: { querySelectorAll: sel => { assert.equal(sel, '.tabbar [data-views]'); return tabs; } }, syncFoPicker: v => calls.push(['fo', v]), placePhoneStatus: v => calls.push(['status', v]) });
  vm.runInContext(fnSrc('syncPhoneChrome'), ctx);
  for (const v of ALL_VIEWS) {
    ctx.syncPhoneChrome(v);
    const cur = tabs.filter(t => t.attrs['aria-current'] === 'page');
    assert.equal(cur.length, 1, v + ': one current tab');
    assert.equal(cur[0].id, TAB_VIEW(v), v);
    assert.equal(tabs.filter(t => 'aria-current' in t.attrs).length, 1, v + ': the others have no aria-current');
  }
  assert.deepEqual(calls.slice(-2), [['fo', 'foawards'], ['status', 'foawards']], 'also updates the Front Office picker and the status line');
  const showView = between('function showView(v) {', 'function wireViews(');
  assert.ok(showView.includes('syncPhoneChrome(v);') && showView.includes('txSchedule();'));
  assert.ok(showView.indexOf("document.querySelectorAll('.shell-nav a[data-views]')") < showView.indexOf('syncPhoneChrome(v);'), 'after the Phase 2 aria-current loops');
});

// ---------------------------------------------------------------- 2 More sheet
check('More sheet: fillMore builds Teams, Front Office, Data and Refresh data in that order (no Original app row since FFFL-UI10b) with the card notes; Refresh data runs #refresh and closes the sheet', () => {
  const r = rigPhone();
  r.ctx.buildSheet();
  const opener = fixture(r, 'tb-more', 'button'); opener.setAttribute('aria-expanded', 'false');
  const refresh = fixture(r, 'refresh', 'button'); let clicks = 0; refresh.addEventListener('click', () => { clicks++; });
  r.st.season = {}; r.st.espn = { collectedAt: new Date(2026, 11, 9, 16, 2, 38).toISOString() };
  r.ctx.openSheet(opener, 'More', r.ctx.fillMore);
  const rows = r.ctx.sh.list.children;
  assert.deepEqual(rows.map(rowInfo).map(x => [x.tag, x.label, x.note, x.href]), [
    ['a', 'Teams', 'Team outlook · Schedule & paths · Rooting guide', 'index.html#team'],
    ['a', 'Front Office', 'Report card · Leaderboard · Draft & keepers · 5 more', 'index.html#frontoffice'],
    ['a', 'Data', 'Data & Settings', 'index.html#updates'],
    ['button', 'Refresh data', 'Last updated Dec 9, 4:02 PM', '']
  ]);
  assert.equal(rows.length, 4, 'four rows: the Original app row is gone');
  assert.equal(rows[3].type, 'button');
  assert.equal(r.ctx.sh.title.textContent, 'More');
  rows[3].click();
  assert.equal(clicks, 1, 'the existing Refresh button was clicked once');
  assert.equal(r.ctx.sh.root.hidden, true, 'the sheet closed');
  assert.equal(r.doc.activeElement === refresh || r.doc.activeElement === opener, true);
});
check('More sheet: the current group is marked (aria-current) on Teams, Front Office and Data pages only; the notes degrade without a snapshot or a timestamp', () => {
  const cases = [['home', null], ['team', 0], ['schedule', 0], ['rooting', 0], ['frontoffice', 1], ['folineups', 1], ['foawards', 1], ['updates', 2], ['overview', null]];
  for (const [view, idx] of cases) {
    const r = rigPhone(); r.ctx.buildSheet();
    const opener = fixture(r, 'tb-more', 'button');
    r.st.season = {}; r.st.espn = { collectedAt: 'not a date' }; r.ui.view = view;
    r.ctx.openSheet(opener, 'More', r.ctx.fillMore);
    const cur = r.ctx.sh.list.children.map(rowInfo).map(x => x.current);
    assert.deepEqual(cur, [0, 1, 2, 3].map(i => i === idx ? 'page' : null), view);
    assert.equal(rowInfo(r.ctx.sh.list.children[3]).note, 'Last updated time unavailable', 'a bad timestamp');
  }
  const r = rigPhone(); r.ctx.buildSheet();
  r.ctx.openSheet(fixture(r, 'tb-more', 'button'), 'More', r.ctx.fillMore);
  assert.equal(rowInfo(r.ctx.sh.list.children[3]).note, 'No data loaded yet');
  assert.ok(!js.includes("sheetLink('Original app'") && !js.includes('L.home'), 'FFFL-UI10b: no Original app link and no L.home');
});

// ---------------------------------------------------------------- 3 switchers
const STATIC_FULL = { 'sub-overview': 'Playoff picture', 'sub-trends': 'Playoff Trends', 'sub-seeding': 'Seeding', 'sub-impact': 'Live impact', 'sub-team': 'Team outlook', 'sub-schedule': 'Schedule & paths', 'sub-rooting': 'Rooting guide',
  'sub-standings': 'Standings', 'sub-rankings': 'Power rankings', 'sub-results': 'Results', 'sub-watch': 'Watch', 'sub-managers': 'Managers', 'tab-playoffs': 'Playoff Race', 'tab-season': 'Regular Season', 'tab-draft': 'Offseason & Draft', 'tab-review': 'Season Review' };
const SHORT = {
  Playoffs: { 'sub-overview': 'Picture', 'sub-trends': 'Trends', 'sub-seeding': 'Seeding', 'sub-impact': 'Live' },
  League: { 'sub-standings': 'Standings', 'sub-rankings': 'Rankings', 'sub-results': 'Results', 'sub-watch': 'Watch', 'sub-managers': 'Managers' },
  Teams: { 'sub-team': 'Outlook', 'sub-schedule': 'Schedule', 'sub-rooting': 'Rooting' },
  Home: { 'tab-playoffs': 'Race', 'tab-season': 'Season', 'tab-draft': 'Draft', 'tab-review': 'Review' }
};
check('switchers: SHORT_LABELS holds exactly the card labels per group (Playoffs, League, Teams, Home) and none for Front Office', () => {
  const lit = plain(vm.runInNewContext('(' + js.match(/var SHORT_LABELS = (\{[\s\S]*?\n  \});/)[1] + ')'));
  assert.deepEqual(lit, Object.assign({}, ...Object.values(SHORT)));
  assert.equal(Object.keys(lit).length, 16);
  assert.ok(!Object.keys(lit).some(k => /^sub-fo|^sub-frontoffice/.test(k)), 'Front Office has the picker, not short chips');
  assert.deepEqual(Object.keys(SHORT.Playoffs).map(k => lit[k]), ['Picture', 'Trends', 'Seeding', 'Live']);
  assert.deepEqual(Object.keys(SHORT.League).map(k => lit[k]), ['Standings', 'Rankings', 'Results', 'Watch', 'Managers']);
  assert.deepEqual(Object.keys(SHORT.Teams).map(k => lit[k]), ['Outlook', 'Schedule', 'Rooting']);
  assert.deepEqual(Object.keys(SHORT.Home).map(k => lit[k]), ['Race', 'Season', 'Draft', 'Review']);
});
check('switchers: buildSwitchers (run in a vm on nodes made from the static markup) keeps the full label as the accessible name and adds the short label; every short label is inside its full label; running twice changes nothing', () => {
  const r = rigPhone();
  const nodes = {};
  for (const id of Object.keys(STATIC_FULL)) {
    const isTab = id.startsWith('tab-');
    const m = body.match(new RegExp('<' + (isTab ? 'button' : 'a') + ' [^>]*id="' + id + '"[^>]*>([^<]*)</' + (isTab ? 'button' : 'a') + '>'));
    assert.ok(m, 'static element ' + id);
    assert.equal(dec(m[1]), STATIC_FULL[id], 'static text of ' + id);
    nodes[id] = fixture(r, id, isTab ? 'button' : 'a'); nodes[id].textContent = dec(m[1]);
  }
  r.ctx.buildSwitchers(); r.ctx.buildSwitchers();
  for (const [group, map] of Object.entries(SHORT)) for (const [id, short] of Object.entries(map)) {
    const n = nodes[id], full = STATIC_FULL[id];
    assert.equal(n.children.length, 2, group + ' ' + id + ': two spans, built once');
    assert.deepEqual(n.children.map(c => [c.className, c.textContent]), [['lbl-full', full], ['lbl-short', short]], id);
    assert.equal(n.getAttribute('aria-label'), full, id + ': the accessible name is the full label');
    assert.ok(full.toLowerCase().includes(short.toLowerCase()), id + ': the visible short label "' + short + '" is part of the name "' + full + '" (WCAG 2.5.3)');
  }
});
check('switchers: the static chip markup is unchanged (one link per destination, no lbl- spans in index.html); Home #phase-tabs keeps role=tablist, role=tab buttons, roving tabindex and the arrow-key handler', () => {
  assert.ok(!/lbl-(full|short)/.test(html), 'the spans are added at run time only');
  const hrefs = [];
  for (const [id, order, hrefOf] of [['playoffs-subnav', ['postseason', 'overview', 'trends', 'seeding', 'impact'], v => 'index.html#' + v], ['teams-subnav', ['team', 'schedule', 'rooting'], v => 'index.html#' + v],
    ['league-subnav', ['standings', 'rankings', 'results', 'watch', 'managers'], v => 'index.html#' + v], ['subnav', FRONT, v => '#' + v]]) {
    const block = section(html, '<nav id="' + id + '"', '</nav>');
    const links = [...block.matchAll(/<a [^>]*>/g)].map(m => attrs(m[0]));
    assert.deepEqual(links.map(l => l['data-view']), order, id);
    assert.deepEqual(links.map(l => l.href), order.map(hrefOf), id);
    hrefs.push(...links.map(l => l.href));
  }
  assert.equal(hrefs.length, 21);
  assert.equal(new Set(hrefs).size, 21, 'one link per destination');
  const tl = section(html, '<div id="phase-tabs"', '</div>');
  assert.equal(attrs(tl.split('>')[0] + '>').role, 'tablist');
  const tabs = [...tl.matchAll(/<button [^>]*>/g)].map(m => attrs(m[0]));
  assert.deepEqual(tabs.map(t => t['data-phase']), ['playoffs', 'season', 'draft', 'review']);
  for (const t of tabs) { assert.equal(t.role, 'tab'); assert.ok(t['aria-selected'] === 'false' || t['aria-selected'] === 'true'); assert.ok(t.tabindex === '-1' || t.tabindex === '0'); }
  const w = fnSrc('wireTabs');
  for (const k of ['ArrowRight', 'ArrowLeft', "'Home'", "'End'"]) assert.ok(w.includes(k), k);
  assert.ok(w.includes("querySelectorAll('#phase-tabs [role=tab]')"));
  assert.ok(js.includes("b.setAttribute('aria-selected', String(on));") && js.includes('b.tabIndex = on ? 0 : -1;'));
});
check('switchers: CSS shows the short label below 900 px only, as a 36 px segmented control in a 3 px padded track (Front Office chips hidden by body.phone-js)', () => {
  const phone = PHONE_CSS;
  assert.ok(rules(phone, '.lbl-short').some(b => b === 'display:none'), 'base: short label hidden');
  assert.ok(rules(phone, '.lbl-short').some(b => b === 'display:inline') && rules(phone, '.lbl-full').some(b => b === 'display:none'), 'phones: short shown, full hidden');
  assert.ok(phone.indexOf('.lbl-full{display:none}') > phone.indexOf('@media(max-width:899px){'), 'the swap is inside the phone media query');
  assert.ok(rules(phone, '.teams-subnav:not(#subnav)').some(b => /padding:3px/.test(b)));
  assert.ok(rules(phone, '.teams-subnav:not(#subnav) .button').some(b => /height:36px/.test(b)));
  assert.ok(rules(phone, '#phase-tabs').some(b => /padding:3px/.test(b)) && rules(phone, '#phase-tabs button[role=tab]').some(b => /height:36px/.test(b)));
  assert.ok(rules(phone, '.teams-subnav:not(#subnav) .button[aria-current=page]').some(b => /color:var\(--gold\)/.test(b)));
  assert.ok(rules(phone, 'body.phone-js #subnav').some(b => b === 'display:none'));
  assert.ok(js.includes("document.body.classList.add('phone-js');"));
});

// ---------------------------------------------------------------- 4 Front Office picker and Pages sheet
check('Front Office picker: buildFoPicker adds button#fo-picker (aria-haspopup="dialog", aria-expanded) before #subnav; syncFoPicker labels it "<page> · N of 8 ▾" for each of the 8 pages and leaves it alone elsewhere', () => {
  const r = rigPhone(); r.ctx.buildSheet(); addPages(r);
  const foPage = fixture(r, 'fo-page'), subnav = fixture(r, 'subnav', 'nav', foPage);
  r.ctx.buildFoPicker();
  const b = r.doc.getElementById('fo-picker');
  assert.ok(b, 'fo-picker exists');
  assert.equal(b.tag, 'button'); assert.equal(b.type, 'button');
  assert.equal(b.getAttribute('aria-haspopup'), 'dialog'); assert.equal(b.getAttribute('aria-expanded'), 'false');
  assert.deepEqual(foPage.children.map(c => c.className), ['fo-picker-wrap', ''], 'the picker wrapper sits before #subnav');
  assert.equal(foPage.children[1], subnav);
  assert.equal(subnav.id, 'subnav');
  const caret = b.lastChild;
  assert.equal(caret.textContent, '▾'); assert.equal(caret.getAttribute('aria-hidden'), 'true');
  FO_PAGES.forEach(([id, title], i) => {
    r.ctx.syncFoPicker(id);
    const name = b.querySelector('.fo-picker-name').textContent, meta = b.querySelector('.fo-picker-meta').textContent;
    assert.equal(name + meta, title + ' · ' + (i + 1) + ' of 8', id);
    assert.equal(b.getAttribute('aria-label'), title + ' · ' + (i + 1) + ' of 8. Choose a Front Office page', id);
    assert.ok(b.getAttribute('aria-label').startsWith(name + meta), 'the visible text is the start of the accessible name');
  });
  const before = b.getAttribute('aria-label');
  r.ctx.syncFoPicker('home');
  assert.equal(b.getAttribute('aria-label'), before, 'a view outside Front Office changes nothing');
  assert.ok(css.includes('body.phone-js #subnav{display:none}') && css.includes('.fo-picker{display:flex'));
  assert.ok(rules(PHONE_CSS, '.fo-picker').some(x => /height:42px/.test(x)), '42 px button');
});
check('Pages sheet: the picker opens "Front Office pages" with 8 rows in #subnav order, each with the card description and the #<id> link, the current page marked; choosing closes and returns focus', () => {
  const r = rigPhone(); r.ctx.buildSheet(); addPages(r);
  const foPage = fixture(r, 'fo-page'); fixture(r, 'subnav', 'nav', foPage);
  r.ctx.buildFoPicker();
  const b = r.doc.getElementById('fo-picker');
  const subnavOrder = [...section(html, '<nav id="subnav"', '</nav>').matchAll(/data-view="([a-z]+)"/g)].map(m => m[1]);
  assert.deepEqual(subnavOrder, FRONT);
  r.ui.view = 'folineups'; r.ctx.syncFoPicker('folineups');
  b.click();
  assert.equal(r.ctx.sh.title.textContent, 'Front Office pages');
  assert.equal(r.ctx.sh.root.hidden, false);
  assert.equal(b.getAttribute('aria-expanded'), 'true');
  const rows = r.ctx.sh.list.children;
  assert.deepEqual(rows.map(rowInfo).map(x => [x.tag, x.label, x.note, x.href, x.current]), FO_PAGES.map(([id, title, desc]) => ['a', title, desc, '#' + id, id === 'folineups' ? 'page' : null]));
  assert.equal(r.doc.activeElement, rows[4], 'focus starts on the current page');
  rows[1].click();
  assert.equal(r.ctx.sh.root.hidden, true);
  assert.equal(r.doc.activeElement, b);
  assert.equal(b.getAttribute('aria-expanded'), 'false');
  // a page header that is missing falls back to the id with no note
  const r2 = rigPhone(); r2.ctx.buildSheet();
  r2.ctx.openSheet(fixture(r2, 'o', 'button'), 'Front Office pages', r2.ctx.fillPages);
  assert.deepEqual(r2.ctx.sh.list.children.map(rowInfo).map(x => [x.label, x.note]), FRONT.map(id => [id, '']));
  assert.ok(fo.includes("document.querySelector('#subnav [data-view=folineups]')"), 'the week buttons still click a chip of #subnav');
});

// ---------------------------------------------------------------- 5 team button and Team sheet
check('team button: static #team-btn (aria-haspopup="dialog", aria-expanded, "Team focus" name, #team-btn-name) sits in the header before the tools; renderTeamButton names it "Team focus: <team>" (vm)', () => {
  const header = section(html, '<header class="score-header">', '</header>');
  const tag = attrs(header.match(/<button[^>]*id="team-btn"[^>]*>/)[0]);
  assert.equal(tag['aria-haspopup'], 'dialog'); assert.equal(tag['aria-expanded'], 'false'); assert.equal(tag['aria-label'], 'Team focus'); assert.equal(tag.type, 'button');
  assert.ok(header.includes('<span class="team-name" id="team-btn-name">Loading teams…</span>'));
  assert.ok(header.indexOf('id="team-btn"') < header.indexOf('class="header-tools"'));
  assert.ok(header.includes('id="help-btn"') && header.includes('aria-label="Stats guide"'), 'the "?" is still the Stats guide button');
  const r = rigPhone();
  const btn = fixture(r, 'team-btn', 'button'), nm = fixture(r, 'team-btn-name', 'span', btn);
  r.ui.loading = true; r.ctx.renderTeamButton();
  assert.equal(nm.textContent, 'Loading teams…'); assert.equal(btn.getAttribute('aria-label'), 'Team focus: Loading teams…'); assert.equal(btn.disabled, true);
  r.ui.loading = false; r.ctx.renderTeamButton();
  assert.equal(nm.textContent, 'Unavailable');
  r.st.standings = { byId: { dak: { name: 'Dakstreet Boys' } } }; r.ui.team = 'dak'; r.ctx.renderTeamButton();
  assert.equal(nm.textContent, 'Dakstreet Boys'); assert.equal(btn.getAttribute('aria-label'), 'Team focus: Dakstreet Boys'); assert.equal(btn.disabled, false);
  assert.ok(js.includes("if (tb) tb.addEventListener('click', function () { openSheet(tb, 'Team focus', fillTeams); });"));
});
check('Team sheet: fillTeams lists the 12 teams A-Z through FFFL_ODDS_TRACKER.sortTeamsAZ, marks the focus team, and choosing another sets #team-focus and dispatches a bubbling change; the current team dispatches nothing', () => {
  assert.deepEqual(plain(T.sortTeamsAZ(season.teams)).map(t => t.name), EXPECTED_ORDER, 'the shared A-Z order is unchanged');
  assert.ok(fnSrc('fillTeams').includes('teamsAZ(st.season.teams)'), 'fillTeams uses the one shared sort');
  const dak = season.teams.find(t => t.name === 'Dakstreet Boys').id, other = season.teams.find(t => t.name === 'Wow').id;
  const r = rigPhone(); r.ctx.buildSheet();
  const opener = fixture(r, 'team-btn', 'button'); opener.setAttribute('aria-expanded', 'false');
  const sel = fixture(r, 'team-focus', 'select'); sel.value = dak;
  r.st.season = season; r.ui.team = dak;
  r.ctx.openSheet(opener, 'Team focus', r.ctx.fillTeams);
  const rows = r.ctx.sh.list.children;
  assert.deepEqual(rows.map(x => rowInfo(x).label), EXPECTED_ORDER);
  assert.ok(rows.every(x => x.tag === 'button' && x.type === 'button'));
  assert.deepEqual(rows.map(x => rowInfo(x).current), EXPECTED_ORDER.map(n => n === 'Dakstreet Boys' ? 'true' : null));
  assert.equal(rows[1].children[1].textContent, '✓');
  assert.equal(r.doc.activeElement, rows[1], 'focus starts on the current team');
  rows[1].click();
  assert.equal(sel.events.length, 0, 'choosing the current team changes nothing');
  assert.equal(r.ctx.sh.root.hidden, true);
  r.ctx.openSheet(opener, 'Team focus', r.ctx.fillTeams);
  r.ctx.sh.list.children[11].click();
  assert.equal(sel.value, other);
  assert.deepEqual(sel.events.map(e => [e.type, e.bubbles]), [['change', true]]);
  assert.equal(r.ctx.sh.root.hidden, true); assert.equal(r.doc.activeElement, opener);
  assert.ok(/\$\('team-focus'\)[^\n]*addEventListener\('change'|sel\.addEventListener\('change'/.test(js), 'the select change event still reaches the existing handler');
});

// ---------------------------------------------------------------- 6 sheets
check('sheets: buildSheet makes one hidden div.sheet-root > .sheet-scrim + div.sheet[role=dialog][aria-modal=true][aria-labelledby=sheet-title] with a handle, an h2#sheet-title and a Done button', () => {
  const r = rigPhone(); r.ctx.buildSheet();
  const root = r.ctx.sh.root, panel = r.ctx.sh.panel;
  assert.equal(root.parentNode, r.doc.body); assert.equal(root.className, 'sheet-root'); assert.equal(root.hidden, true);
  assert.deepEqual(root.children.map(c => c.className), ['sheet-scrim', 'sheet']);
  assert.equal(panel.getAttribute('role'), 'dialog'); assert.equal(panel.getAttribute('aria-modal'), 'true'); assert.equal(panel.getAttribute('aria-labelledby'), 'sheet-title');
  assert.equal(panel.tabIndex, -1);
  const t = r.ctx.sh.title;
  assert.equal(t.tag, 'h2'); assert.equal(t.id, 'sheet-title'); assert.equal(r.doc.getElementById('sheet-title'), t);
  assert.deepEqual(panel.children.map(c => c.className), ['sheet-handle', 'sheet-head', 'sheet-list']);
  assert.equal(panel.children[0].getAttribute('aria-hidden'), 'true', 'the drag handle is visual only');
  assert.equal(r.ctx.sh.done.tag, 'button'); assert.equal(r.ctx.sh.done.type, 'button'); assert.equal(r.ctx.sh.done.textContent, 'Done');
  assert.ok(css.includes('.hidden,[hidden]{display:none!important}'), 'hidden wins over .sheet-root{display:flex}');
  assert.equal(r.doc.body.children.length, 1);
});
check('sheets: open locks page scroll (html.sheet-open), sets aria-expanded on the opener and moves focus in; Done, the scrim and Escape each close it, unlock the page and return focus to the opener', () => {
  for (const how of ['done', 'scrim', 'escape']) {
    const r = rigPhone(); r.ctx.buildSheet();
    const opener = fixture(r, 'o', 'button'); opener.setAttribute('aria-expanded', 'false'); opener.focus();
    r.ctx.openSheet(opener, 'Title', list => { const b = r.mk('button'); b.textContent = 'x'; list.appendChild(b); });
    assert.equal(r.ctx.sh.root.hidden, false, how);
    assert.equal(r.doc.documentElement.classList.contains('sheet-open'), true, how + ': scroll locked');
    assert.equal(opener.getAttribute('aria-expanded'), 'true');
    assert.equal(r.ctx.sh.panel.contains(r.doc.activeElement), true, how + ': focus moved into the sheet');
    assert.equal(r.ctx.sh.title.textContent, 'Title');
    let e = null;
    if (how === 'done') r.ctx.sh.done.click();
    else if (how === 'scrim') r.ctx.sh.root.children[0].click();
    else { e = key('Escape'); fire(r.doc, 'keydown', e); }
    assert.equal(r.ctx.sh.root.hidden, true, how);
    assert.equal(r.doc.documentElement.classList.contains('sheet-open'), false, how + ': scroll unlocked');
    assert.equal(opener.getAttribute('aria-expanded'), 'false');
    assert.equal(r.doc.activeElement, opener, how + ': focus returned to the opener');
    assert.equal(r.ctx.sh.opener, null);
    if (e) assert.equal(e.prevented, true);
  }
  const r = rigPhone(); r.ctx.buildSheet();
  const e = key('Escape'); fire(r.doc, 'keydown', e);
  assert.equal(e.prevented, false, 'Escape elsewhere on the page is left alone while no sheet is open');
});
check('sheets: Tab and Shift+Tab stay inside the open sheet (wrap at both ends, pull in focus that is outside); focus that lands outside is brought back', () => {
  const r = rigPhone(); r.ctx.buildSheet();
  const opener = fixture(r, 'tb-more', 'button');
  r.st.season = {}; r.ctx.openSheet(opener, 'More', r.ctx.fillMore);
  const done = r.ctx.sh.done, rows = r.ctx.sh.list.children, last = rows[rows.length - 1];
  let e = key('Tab'); r.doc.activeElement = last; fire(r.doc, 'keydown', e);
  assert.equal(e.prevented, true); assert.equal(r.doc.activeElement, done, 'Tab on the last control goes to the first (Done)');
  e = key('Tab', true); r.doc.activeElement = done; fire(r.doc, 'keydown', e);
  assert.equal(e.prevented, true); assert.equal(r.doc.activeElement, last, 'Shift+Tab on the first goes to the last');
  e = key('Tab'); r.doc.activeElement = rows[1]; fire(r.doc, 'keydown', e);
  assert.equal(e.prevented, false, 'Tab in the middle is the browser default');
  e = key('Tab'); r.doc.activeElement = opener; fire(r.doc, 'keydown', e);
  assert.equal(e.prevented, true); assert.equal(r.doc.activeElement, done, 'Tab from outside is pulled in');
  r.doc.activeElement = opener; fire(r.doc, 'focusin', { target: opener });
  assert.equal(r.doc.activeElement, done, 'focusin outside is brought back');
  r.doc.activeElement = rows[0]; fire(r.doc, 'focusin', { target: rows[0] });
  assert.equal(r.doc.activeElement, rows[0], 'focusin inside is left alone');
  r.ctx.sh.done.click();
  r.doc.activeElement = null; fire(r.doc, 'focusin', { target: opener });
  assert.equal(r.doc.activeElement, null, 'nothing is trapped after it closes');
});
check('sheets: one sheet at a time (opening another closes the first without a focus jump), hashchange and widening to 900 px close it without moving focus, and the page has one sheet element', () => {
  const wide = { matches: false, query: null, handler: null };
  const r = rigPhone({ matchMedia: q => { wide.query = q; return Object.assign(wide, { addEventListener: (t, f) => { wide.handler = f; } }); } });
  r.ctx.buildSheet();
  assert.equal(wide.query, '(min-width:900px)');
  const a = fixture(r, 'a', 'button'), b = fixture(r, 'b', 'button'); a.setAttribute('aria-expanded', 'false'); b.setAttribute('aria-expanded', 'false');
  r.st.season = season; r.ui.team = season.teams[0].id; fixture(r, 'team-focus', 'select');
  r.ctx.openSheet(a, 'More', r.ctx.fillMore);
  r.ctx.openSheet(b, 'Team focus', r.ctx.fillTeams);
  assert.equal(a.getAttribute('aria-expanded'), 'false'); assert.equal(b.getAttribute('aria-expanded'), 'true');
  assert.equal(r.ctx.sh.opener, b); assert.equal(r.ctx.sh.title.textContent, 'Team focus'); assert.equal(r.ctx.sh.list.children.length, 12);
  assert.equal(r.doc.body.descendants().filter(n => n.className === 'sheet-root').length, 1);
  assert.notEqual(r.doc.activeElement, a);
  fire(r.win, 'hashchange', {});
  assert.equal(r.ctx.sh.root.hidden, true); assert.equal(r.doc.documentElement.classList.contains('sheet-open'), false);
  assert.notEqual(r.doc.activeElement, b, 'a route change does not pull focus back to the opener');
  r.ctx.openSheet(a, 'More', r.ctx.fillMore);
  wide.handler(); assert.equal(r.ctx.sh.root.hidden, false, 'still below 900 px');
  wide.matches = true; wide.handler();
  assert.equal(r.ctx.sh.root.hidden, true, 'closed at 900 px and wider');
  assert.equal(a.getAttribute('aria-expanded'), 'false');
});
check('sheets: the source wires Escape, Tab, Done, scrim, focus return and the html.sheet-open lock (assertions on the code the vm cannot see in a browser)', () => {
  const s = SHEET_SRC;
  for (const x of ["panel.setAttribute('role', 'dialog')", "panel.setAttribute('aria-modal', 'true')", "panel.setAttribute('aria-labelledby', 'sheet-title')", "if (e.key === 'Escape') { e.preventDefault(); closeSheet(true); return; }", "if (e.key !== 'Tab') return;",
    "scrim.addEventListener('click', function () { closeSheet(true); });", "done.addEventListener('click', function () { closeSheet(true); });", "document.documentElement.classList.add('sheet-open');", "document.documentElement.classList.remove('sheet-open');",
    'if (sh.opener) closeSheet(false);', 'if (restoreFocus) opener.focus();', "window.addEventListener('hashchange', function () { closeSheet(false); });", "window.matchMedia('(min-width:900px)')"]) assert.ok(s.includes(x), x);
  assert.ok(css.includes('html.sheet-open,html.sheet-open body{overflow:hidden}'));
  const phone = PHONE_CSS;
  assert.ok(rules(phone, '.sheet').some(b => /border-radius:16px 16px 0 0/.test(b)), '16 px top corners');
  assert.ok(rules(phone, '.sheet-row').some(b => /min-height:46px/.test(b)), '46 px rows');
  assert.ok(rules(phone, '.sheet .sheet-done').some(b => /min-height:44px/.test(b)), 'Done tap target');
  const z = sel => Number(rules(phone, sel)[0].match(/z-index:(\d+)/)[1]);
  assert.ok(z('.sheet-root') > Number((phone.match(/\.tabbar\{[^}]*z-index:(\d+)/) || [])[1]), 'the sheet covers the tab bar');
  assert.ok(!/swipe|touchstart|touchmove|pointermove/.test(SHEET_SRC), 'no swipe gesture');
});
check('phone status: one line copy of the status line (role=status) with its own Details button and panel; renderFreshness refreshes it; it sits under the page title', () => {
  const b = between('  function setPhoneDetails(open)', '  function wirePhone()');
  for (const x of ["line.setAttribute('role', 'status'); line.setAttribute('aria-live', 'polite');", "btn.id = 'phone-details-btn'", "btn.setAttribute('aria-controls', 'phone-details')", "panel.id = 'phone-details'; panel.hidden = true;",
    "ps.btn.hidden = !!(db && db.hidden);", "copyChildren(src, ps.line);", "copyChildren(det, ps.panel);", "if (e.key !== 'Escape' || panel.hidden) return;", ".page-head-text", "#home-view .phase-bar"]) assert.ok(b.includes(x), x);
  const rf = between('function renderFreshness()', '// Details disclosure');
  assert.equal((rf.match(/renderPhoneStatus\(\);/g) || []).length, 2, 'both ends of renderFreshness');
  assert.ok(!/fmtShort\(/.test(b), 'the time text is the copied one: no second format');
  assert.ok(css.includes('.phone-status{display:block;margin:6px 0 0;font-size:12.5px'));
});
// Correction round D3: the phone status line is one line (ellipsis), so a warning in it is also marked on the Details button.
const STATUS_SRC = 'var ps = null;\n' + between('  function setPhoneDetails(open)', '  // The line sits under the title');
function rigStatus() {
  const r = rigPhone();
  vm.runInContext(STATUS_SRC, r.ctx, { filename: 'hybrid-preview.js (phone status)' });
  const fr = fixture(r, 'freshness'), det = fixture(r, 'status-details'), db = fixture(r, 'status-details-btn', 'button');
  r.ctx.buildPhoneStatus();
  const ps = r.ctx.ps;
  // what renderFreshness writes: the parts separated by ' · ', with seg() spans for the warnings
  const setLine = parts => {
    fr.textContent = ''; det.textContent = '';
    parts.forEach((p, i) => { if (i) r.ctx.add(fr, ' · '); r.ctx.add(fr, typeof p === 'string' ? p : r.ctx.el('span', p[0], p[1])); });
    r.ctx.add(det, r.ctx.el('p', null, 'Details text'));
    r.ctx.renderPhoneStatus();
  };
  const marks = () => ps.btn.querySelectorAll('.ps-mark');
  return Object.assign(r, { fr, db, ps, setLine, marks });
}
const LIVE = ['Live', 'Week 13 of 14 final', 'Updated Dec 9, 4:02 PM'], STALE = ['st-stale', '⚠ Stale projections'], MISS_ESPN = ['st-miss', '✕ ESPN forecast timestamp unavailable'], MISS_ODDS = ['st-miss', '✕ Odds unavailable'];
check('D3 phone status CSS: .ps-line stays on one line (nowrap, overflow hidden, ellipsis, min-width 0, flex 1 1 auto); Details padding 0 2px and row gap 6px so the usual live line fits whole at 390 px; the ellipsis is not in the table CSS', () => {
  const line = rules(PHONE_CSS.slice(PHONE_CSS.indexOf('@media(max-width:899px){')), '.ps-line');
  assert.equal(line.length, 1, 'one .ps-line rule');
  for (const x of ['white-space:nowrap', 'overflow:hidden', 'text-overflow:ellipsis', 'min-width:0', 'flex:1 1 auto']) assert.ok(line[0].split(';').includes(x), x);
  assert.ok(rules(PHONE_CSS, '.ps-details').some(b => b.split(';').includes('padding:0 2px') && b.split(';').includes('flex:none')), 'Details padding 0 2px');
  assert.ok(rules(PHONE_CSS, '.ps-row').some(b => b.split(';').includes('gap:6px') && b.split(';').includes('display:flex')), 'row gap 6px');
  assert.ok(rules(PHONE_CSS, '.ps-mark').length === 1, 'the marker is styled');
  assert.ok(PHONE_CSS.indexOf('.ps-line{') > PHONE_CSS.indexOf('@media(max-width:899px){'), 'phones only: the desktop status bar is not changed');
  assert.ok(!css.slice(css.indexOf('shared table helper'), css.indexOf('/* Home Quick odds')).includes('.ps-'), 'the status line rules are outside the table CSS, whose no-ellipsis check stays as it is');
});
check('D3 phone status (vm): a .st-stale segment puts one aria-hidden marker with ⚠ at the start of the Details button; .st-miss gives ✕; both give one marker with ✕⚠ in line order; no warning gives no marker', () => {
  const r = rigStatus();
  r.setLine([...LIVE, STALE]);
  assert.equal(r.marks().length, 1, 'exactly one marker');
  const m = r.marks()[0];
  assert.equal(m.textContent, '⚠');
  assert.equal(m.getAttribute('aria-hidden'), 'true');
  assert.equal(m.tag, 'span');
  assert.deepEqual(m.children.map(c => c.className), ['st-stale'], 'the same colour class as the segment');
  assert.equal(r.ps.btn.children[0], m, 'at the start of the button');
  assert.equal(r.ps.btn.children.slice(1).map(c => c.textContent).join(''), 'Details ▸', 'the label text and the arrow follow the marker');
  r.setLine([...LIVE, MISS_ODDS]);
  assert.equal(r.marks().length, 1); assert.equal(r.marks()[0].textContent, '✕');
  assert.deepEqual(r.marks()[0].children.map(c => c.className), ['st-miss']);
  r.setLine([['st-miss', '✕ ESPN forecast timestamp unavailable'], MISS_ODDS]);
  assert.equal(r.marks().length, 1); assert.equal(r.marks()[0].textContent, '✕', 'two missing items: the symbol once');
  r.setLine([...LIVE.slice(0, 2), MISS_ESPN, MISS_ODDS, STALE]);
  assert.equal(r.marks().length, 1, 'both kinds: still one marker');
  assert.equal(r.marks()[0].textContent, '✕⚠', 'each symbol once, in line order');
  assert.deepEqual(r.marks()[0].children.map(c => c.className), ['st-miss', 'st-stale']);
  assert.equal(r.marks()[0].getAttribute('aria-hidden'), 'true');
  r.setLine([...LIVE, ['st-fallback', '◐ Bundled offline copy']]);
  assert.equal(r.marks().length, 0, 'the offline-copy wording is not a warning marker');
  r.setLine([...LIVE.slice(0, 2), ['st-note', 'Forecast polling ended for the season']]);
  assert.equal(r.marks().length, 0, 'the season-final note (st-note) is not a warning marker');
  r.setLine(LIVE);
  assert.equal(r.marks().length, 0, 'no warning, no marker');
  assert.equal(r.ps.btn.children.length, 2, 'only the label text and the arrow');
});
check('D3 phone status (vm): a second render replaces the marker and never stacks it; a clean render removes it; the line keeps the full text; Details keeps its label, aria and toggle', () => {
  const r = rigStatus();
  r.setLine([...LIVE, STALE]); r.setLine([...LIVE, STALE]); r.ctx.renderPhoneStatus(); r.ctx.renderPhoneStatus();
  assert.equal(r.marks().length, 1, 'rendered four times, one marker');
  assert.equal(r.ps.btn.children.filter(c => c.className === 'ps-mark').length, 1);
  r.setLine([...LIVE, MISS_ODDS]);
  assert.equal(r.marks().length, 1); assert.equal(r.marks()[0].textContent, '✕', 'replaced, not added to');
  r.setLine(LIVE);
  assert.equal(r.marks().length, 0);
  r.setLine([...LIVE, MISS_ESPN, STALE]);
  assert.equal(r.ps.line.textContent, r.fr.textContent, 'the line holds the whole wording (the ellipsis is visual only)');
  assert.equal(r.ps.line.textContent, 'Live · Week 13 of 14 final · Updated Dec 9, 4:02 PM · ✕ ESPN forecast timestamp unavailable · ⚠ Stale projections');
  assert.equal(r.ps.line.getAttribute('role'), 'status');
  assert.ok(r.ps.panel.textContent.includes('Details text'), 'the panel holds the Details copy');
  const b = r.ps.btn;
  assert.equal(b.textContent.replace(/^[⚠✕]+/, ''), 'Details ▸');
  assert.equal(b.getAttribute('aria-controls'), 'phone-details'); assert.equal(b.getAttribute('aria-expanded'), 'false'); assert.equal(b.id, 'phone-details-btn');
  b.click();
  assert.equal(b.getAttribute('aria-expanded'), 'true'); assert.equal(r.ps.panel.hidden, false);
  assert.equal(b.querySelector('.st-arrow').textContent, '▾');
  assert.equal(r.marks().length, 1, 'opening Details keeps the marker');
  r.setLine([...LIVE, STALE]);
  assert.equal(r.marks().length, 1, 'a re-render while open keeps one marker');
  assert.equal(b.getAttribute('aria-expanded'), 'true', 'and does not close Details');
  r.db.hidden = true; r.ctx.renderPhoneStatus();
  assert.equal(b.hidden, true); assert.equal(b.getAttribute('aria-expanded'), 'false', 'no data: Details is hidden and closed as before');
});
check('D3 phone status wrap fallback: with Details hidden (no snapshot) the status box has ps-wrap and the line shows its whole wording; with Details visible ps-wrap is gone, also after a re-render from no data to data; the CSS rule wraps only then', () => {
  const NODATA = ['st-miss', '✕ Data unavailable: the published snapshot could not be loaded and no bundled offline copy was found.'];
  const r = rigStatus();
  assert.equal(r.ps.box.classList.contains('ps-wrap'), false, 'Details visible: the line stays one line');
  r.setLine([...LIVE, STALE]);
  assert.equal(r.ps.box.classList.contains('ps-wrap'), false, 'a snapshot with a warning is still one line with the marker');
  r.db.hidden = true; r.setLine([NODATA]);
  assert.equal(r.ps.btn.hidden, true);
  assert.equal(r.ps.box.classList.contains('ps-wrap'), true, 'no snapshot: Details is hidden, the line wraps');
  assert.equal(r.ps.line.textContent, NODATA[1], 'the whole wording is in the line');
  r.ctx.renderPhoneStatus();
  assert.equal(r.ps.box.classList.contains('ps-wrap'), true, 'a re-render with no data keeps it');
  r.db.hidden = false; r.setLine(LIVE);
  assert.equal(r.ps.btn.hidden, false);
  assert.equal(r.ps.box.classList.contains('ps-wrap'), false, 'data again: ps-wrap is gone');
  r.db.hidden = true; r.ctx.renderPhoneStatus(); r.db.hidden = false; r.ctx.renderPhoneStatus();
  assert.equal(r.ps.box.classList.contains('ps-wrap'), false, 'toggled off and on again follows the button');
  assert.ok(fnSrc('renderPhoneStatus').includes("ps.box.classList.toggle('ps-wrap', ps.btn.hidden);"), 'one state class on the box, set from the button state');
  const wrap = rules(PHONE_CSS, '.phone-status.ps-wrap .ps-line');
  assert.equal(wrap.length, 1, 'one wrap rule');
  assert.deepEqual(wrap[0].split(';'), ['white-space:normal', 'overflow:visible', 'text-overflow:clip']);
  assert.ok(PHONE_CSS.indexOf('.phone-status.ps-wrap .ps-line{') > PHONE_CSS.indexOf('.ps-line{'), 'after the one-line rule, with higher specificity');
  assert.ok(PHONE_CSS.indexOf('.phone-status.ps-wrap .ps-line{') > PHONE_CSS.indexOf('@media(max-width:899px){'), 'phones only');
});

// ---------------------------------------------------------------- 7 shared table helper
const TX_SRC = between('  var TX_REGIONS', '  function txSchedule()');
const TX_ALL = between('  var TX_REGIONS', 'function init()');
const TX_CLASSES = ['tx-scroll', 'tx-can', 'can-scroll-right', 'tx-pin', 'tx-pin-team', 'tx-pin-rank', 'tx-pin-first', 'tx-pin-last'];
const txCss = css.slice(css.indexOf('shared table helper'), css.indexOf('/* Home Quick odds'));
check('table helper: exactly one enhanceTables definition (in hybrid-preview.js), the class family in the script and the CSS, and the region selector list holds .table-region, .fo-scroll and .odds-heat-scroll', () => {
  assert.equal((js.match(/function enhanceTables\(/g) || []).length, 1);
  for (const f of ['hybrid-league.js', 'hybrid-scenario.js', 'hybrid-managers.js', 'hybrid-impact.js', 'hybrid-data.js', 'hybrid-frontoffice.js', 'front-office.js', 'odds-tracker.js']) assert.ok(!/enhanceTables\s*\(/.test(read(f)), 'no per-table copy or call in ' + f);   // UI4a: hybrid-managers.js names the helper in its header comment (no call)
  for (const c of TX_CLASSES) { assert.ok(js.includes("'" + c + "'") || js.includes('.' + c), 'script ' + c); assert.ok(css.includes('.' + c), 'css ' + c); }
  const sel = js.match(/var TX_REGIONS = '([^']*)'/)[1].split(',').map(s => s.trim());
  for (const s of ['.table-region', '.fo-scroll', '.odds-heat-scroll']) assert.ok(sel.includes(s), s);
  assert.ok(leagueSrc.includes('table-region') && fo.includes('fo-scroll') && tracker.includes('odds-heat-scroll'), 'the regions the selectors name exist');
  assert.ok(js.includes('base for Phase 4') || /Phase 4/.test(js.slice(js.indexOf('Shared table helper'), js.indexOf('var TX_REGIONS'))), 'documented as the base for Phase 4');
});
check('table helper: adds classes (plus one inline left and one custom property) and, since UI4a and UI4b, creates only the sort buttons, the Reset and Columns controls, the Columns menu (UX1: no notes) (through el(), never innerHTML or a markup string); it runs after every render (MutationObserver on the page containers), from showView, on resize and on scroll, once per animation frame', () => {
  assert.ok(!/innerHTML|outerHTML|insertAdjacent|createElement|document\.write/.test(TX_ALL), 'no markup string, no direct createElement');
  // UI4b: the Columns menu adds the popover, its rows and the toolbar's Columns button (UX1: the notes element, its lines and the Show button are gone); two more el() calls have no class literal (the checkbox input and the plain label span: 18 + 2 = 20).
  assert.deepEqual([...TX_ALL.matchAll(/\bel\('([a-z]+)', '([\w-]+)'/g)].map(m => m[1] + '.' + m[2]), ['button.tx-sort', 'div.tx-pop', 'div.tx-menu-head', 'span.tx-menu-title', 'button.tx-menu-close', 'div.tx-menu-body', 'div.tx-menu', 'p.tx-menu-hint', 'div.tx-menu-row', 'label.tx-menu-label', 'button.tx-menu-move', 'span.tx-menu-note',
    'div.tx-bar', 'button.tx-cols', 'button.tx-reset', 'div.tx-all-bar', 'button.tx-reset-all', 'span.pv-small'], 'UI4a + UI4b: the header button, the Columns popover and menu rows, the toolbar with Columns and Reset table (UX1: no notes), and the Reset all tables bar with its note');
  assert.equal((TX_ALL.match(/\bel\(/g) || []).length, 20, 'no other element is made');
  assert.equal((TX_ALL.match(/appendChild/g) || []).length, 1, 'appendChild only moves the header label into its button');
  assert.ok(TX_ALL.includes('kids.forEach(function (c) { b.appendChild(c); });'));
  assert.ok(TX_ALL.includes("style.setProperty('--tx-off'") && TX_ALL.includes("style.left = w + 'px'") && TX_ALL.includes("style.removeProperty('--tx-off')"));
  assert.ok(TX_ALL.includes("['home-view', 'ported-page', 'fo-page', 'trends-page'].forEach") && TX_ALL.includes('new MutationObserver(txSchedule).observe(host, { childList: true, subtree: true })'));
  assert.ok(TX_ALL.includes("window.addEventListener('resize', txSchedule);") && TX_ALL.includes("document.addEventListener('scroll', function (e) {") && TX_ALL.includes('}, true);'));
  assert.ok(TX_ALL.includes('if (txQueued) return;') && TX_ALL.includes('requestAnimationFrame(run)'));
  assert.ok(js.includes('wirePhone();') && js.includes('wireTables();'));
});
function cell(text, tag = 'TD', width = 0) { return { tagName: tag, textContent: text, classList: makeClassList(), style: {}, parentNode: null, getAttribute: () => null, getBoundingClientRect: () => ({ width }) }; }
function fakeTable(heads, bodyRows, { widths = [], offsetWidth = 600, rowHeader = false } = {}) {
  const tHead = { rows: [] }, tBody = { rows: [] }, props = {};
  const hr = { cells: heads.map((h, i) => cell(h, 'TH', widths[i] || 80)), parentNode: tHead };
  tHead.rows.push(hr);
  const br = bodyRows.map(r => ({ cells: r.map((t, i) => { const c = cell(t, rowHeader && i === 0 ? 'TH' : 'TD'); if (rowHeader && i === 0) c.getAttribute = k => k === 'scope' ? 'row' : null; return c; }), parentNode: tBody }));
  tBody.rows.push(...br);
  return { tHead, tBodies: [tBody], rows: [hr, ...br], offsetWidth, props,
    style: { setProperty: (k, v) => { props[k] = v; }, removeProperty: k => { delete props[k]; } },
    querySelectorAll(s) { assert.equal(s, '.tx-pin'); return [hr, ...br].flatMap(r => r.cells).filter(c => c.classList.contains('tx-pin')); } };
}
function fakeRegion(tables, { scrollWidth = 800, clientWidth = 390, scrollLeft = 0 } = {}) {
  return { classList: makeClassList(), scrollWidth, clientWidth, scrollLeft, querySelectorAll(s) { assert.equal(s, 'table'); return tables; } };
}
function txRig() {
  const regionSel = js.match(/var TX_REGIONS = '([^']*)'/)[1];
  const ctx = vm.createContext({ document: {} });
  vm.runInContext(TX_SRC, ctx, { filename: 'hybrid-preview.js (table helper)' });
  const run = regions => ctx.enhanceTables({ querySelectorAll(s) { assert.equal(s, regionSel); return regions; } });
  return { ctx, run };
}
const names0 = t => t.rows.map(r => r.cells.map(c => c.classList.names()));
check('table helper (vm): pins Seed / place + Team of a Playoff-picture-like table (rank first, team last), offsets the Team cells by the measured rank width, and marks no other cell', () => {
  const { run } = txRig();
  const t = fakeTable(['Seed / place', 'Team', 'Playoffs', 'Current', 'Chance of this seed', 'ESPN'], [['1', 'Alpha', '90%', '9-4', '40%', '88%'], ['2', 'Beta', '80%', '8-5', '30%', '70%']], { widths: [44.2] });
  const reg = fakeRegion([t]);
  run([reg]);
  const rank = ['tx-pin', 'tx-pin-first', 'tx-pin-rank'], team = ['tx-pin', 'tx-pin-last', 'tx-pin-team'];
  for (const row of names0(t)) assert.deepEqual(row, [rank, team, [], [], [], []]);
  for (const r of t.rows) { assert.equal(r.cells[1].style.left, '44.2px'); assert.equal(r.cells[0].style.left, undefined); }   // UX1: exact (0.01 px), no longer rounded up to 45px
  assert.equal(t.props['--tx-off'], '44.2px');
  assert.deepEqual(reg.classList.names(), ['can-scroll-right', 'tx-can', 'tx-scroll']);
  run([reg]);   // idempotent
  for (const row of names0(t)) assert.deepEqual(row, [rank, team, [], [], [], []]);
  assert.equal(t.props['--tx-off'], '44.2px');
});
check('table helper (vm): a table with Team first pins only Team; a short numeric column before Team counts as the rank column; no Team column pins nothing; a team row-header column is pinned; a hidden table (width 0) gets classes but no offset', () => {
  const { run } = txRig();
  const first = fakeTable(['Team', 'Record', 'PF'], [['Alpha', '9-4', '1'], ['Beta', '8-5', '2']]);
  run([fakeRegion([first])]);
  assert.deepEqual(names0(first)[1], [['tx-pin', 'tx-pin-first', 'tx-pin-last', 'tx-pin-team'], [], []]);
  assert.equal(first.props['--tx-off'], undefined); assert.equal(first.rows[1].cells[0].style.left, undefined);
  const numbered = fakeTable(['Pos', 'Team', 'W'], [['1', 'Alpha', '5'], ['2', 'Beta', '4']], { widths: [30] });
  run([fakeRegion([numbered])]);
  assert.deepEqual(names0(numbered)[1].slice(0, 2), [['tx-pin', 'tx-pin-first', 'tx-pin-rank'], ['tx-pin', 'tx-pin-last', 'tx-pin-team']]);
  const named = fakeTable(['Opp', 'Team'], [['Alpha', 'x'], ['Beta', 'y']]);
  run([fakeRegion([named])]);
  assert.deepEqual(names0(named)[1], [[], ['tx-pin', 'tx-pin-first', 'tx-pin-last', 'tx-pin-team']], 'Opp is neither a rank header nor numbers, so Team is pinned alone');
  const none = fakeTable(['Week', 'Opponent'], [['1', 'Alpha'], ['2', 'Beta']]);
  const reg = fakeRegion([none]);
  run([reg]);
  // UI4a: a region that scrolls sideways and has no Team column pins its first column (the Team-column classes plus .tx-pin-lead), header and rows; nothing else.
  const lead = ['tx-pin', 'tx-pin-first', 'tx-pin-last', 'tx-pin-lead', 'tx-pin-team'];
  assert.deepEqual(names0(none), [[lead, []], [lead, []], [lead, []]], 'no Team column in a sideways-scrolling region: only column 0 is pinned');
  assert.equal(none.props['--tx-off'], undefined, 'no offset without a rank column');
  assert.equal(reg.classList.contains('tx-scroll'), true, 'the region is still a table region');
  const flat = fakeTable(['Week', 'Opponent'], [['1', 'Alpha'], ['2', 'Beta']]);
  run([fakeRegion([flat], { scrollWidth: 390, clientWidth: 390 })]);
  assert.deepEqual(names0(flat).flat(2), [], 'no Team column and nothing to scroll: nothing pinned');
  const edge = fakeTable(['Week', 'Opponent'], [['1', 'Alpha']]);
  run([fakeRegion([edge], { scrollWidth: 391, clientWidth: 390 })]);
  assert.deepEqual(names0(edge).flat(2), [], 'one pixel of overflow is not scrolling (the same +1 tolerance as tx-can)');
  const single = fakeTable(['Week'], [['1'], ['2']]);
  run([fakeRegion([single])]);
  assert.deepEqual(names0(single).flat(2), [], 'a one-column table pins nothing');
  const rh = fakeTable(['Matchup', 'Odds'], [['Alpha', '5%'], ['Beta', '6%']], { rowHeader: true });
  run([fakeRegion([rh])]);
  assert.deepEqual(names0(rh)[1][0], ['tx-pin', 'tx-pin-first', 'tx-pin-last', 'tx-pin-team']);
  const hidden = fakeTable(['Seed', 'Team', 'X'], [['1', 'Alpha', '5']], { widths: [40], offsetWidth: 0 });
  run([fakeRegion([hidden])]);
  assert.deepEqual(names0(hidden)[1].slice(0, 2), [['tx-pin', 'tx-pin-first', 'tx-pin-rank'], ['tx-pin', 'tx-pin-last', 'tx-pin-team']]);
  assert.equal(hidden.props['--tx-off'], undefined); assert.equal(hidden.rows[1].cells[1].style.left, undefined);
});
check('table helper (vm): old pins are cleared when a table is re-rendered with other columns; tx-can and can-scroll-right follow scrollWidth, clientWidth and scrollLeft (fade gone at the end and when nothing scrolls)', () => {
  const { ctx, run } = txRig();
  const t = fakeTable(['Seed', 'Team', 'X'], [['1', 'Alpha', '5']], { widths: [40] });
  const reg = fakeRegion([t]);
  run([reg]);
  assert.equal(t.rows[1].cells[1].classList.contains('tx-pin-team'), true);
  t.rows[0].cells[1].textContent = 'Squad';   // re-rendered: no Team header any more
  run([reg]);
  const lead = ['tx-pin', 'tx-pin-first', 'tx-pin-last', 'tx-pin-lead', 'tx-pin-team'];
  assert.deepEqual(names0(t), [[lead, [], []], [lead, [], []]], 'stale Team pins removed; UI4a: the region still scrolls, so only column 0 is pinned as the lead column');
  assert.equal(t.rows[1].cells[1].style.left, '', 'the old Team offset is cleared');
  assert.equal(t.props['--tx-off'], undefined);
  assert.deepEqual(reg.classList.names(), ['can-scroll-right', 'tx-can', 'tx-scroll']);
  reg.scrollLeft = 300; ctx.txState(reg);
  assert.deepEqual(reg.classList.names(), ['can-scroll-right', 'tx-can', 'tx-scroll'], 'more to the right');
  reg.scrollLeft = 410; ctx.txState(reg);
  assert.deepEqual(reg.classList.names(), ['tx-can', 'tx-scroll'], 'at the end the fade is gone, the pinned background stays while it can scroll');
  reg.scrollWidth = 390; reg.scrollLeft = 0; ctx.txState(reg);
  assert.deepEqual(reg.classList.names(), ['tx-scroll'], 'nothing to scroll');
  run([reg]);
  assert.deepEqual(names0(t).flat(2), [], 'UI4a: once nothing scrolls, the lead pin is removed as well');
  assert.equal(t.rows[1].cells[0].style.left, '');
});
check('table helper (vm): guards roots that are not DOM (no querySelectorAll, null, undefined with a bare document) and regions without classList or querySelectorAll without throwing', () => {
  const { ctx, run } = txRig();
  assert.doesNotThrow(() => ctx.enhanceTables({}));
  assert.doesNotThrow(() => ctx.enhanceTables(null));
  assert.doesNotThrow(() => ctx.enhanceTables(undefined));
  assert.doesNotThrow(() => ctx.enhanceTables({ querySelectorAll: 5 }));
  const t = fakeTable(['Team', 'X'], [['Alpha', '1']]), reg = fakeRegion([t]);
  assert.doesNotThrow(() => run([{}, { classList: makeClassList() }, reg]));
  assert.equal(reg.classList.contains('tx-scroll'), true, 'the valid region after the bad ones is still processed');
  assert.ok(TX_SRC.includes("typeof host.querySelectorAll !== 'function'"));
});
check('table CSS: sticky pinned cells with a solid background (rows, header, Front Office and Trends regions), the focus-team highlight and gold inset in the pinned cell, the 40vw cap, wrapping and no ellipsis on pinned Team cells, and the right-edge fade', () => {
  assert.ok(rules(txCss, '.tx-scroll .tx-pin').some(b => /position:sticky/.test(b) && /left:0/.test(b)), 'sticky');
  assert.ok(rules(txCss, '.tx-scroll .tx-pin-team').some(b => /left:var\(--tx-off,0px\)/.test(b)), 'Team sits after the rank column');
  for (const sel of ['.tx-can tbody .tx-pin', '.tx-can thead .tx-pin', '.fo-scroll.tx-can thead .tx-pin', '.odds-heat-scroll.tx-can .tx-pin']) {
    const bodies = rules(txCss, sel);
    assert.ok(bodies.length >= 1, sel);
    assert.ok(bodies.every(b => /^background:(var\(--tx-bg(-head)?,#[0-9a-f]{6}\)|#[0-9a-f]{6})$/.test(b)), 'a solid colour: ' + sel);
  }
  assert.ok(rules(txCss, '.tx-can tbody tr.focused .tx-pin,.tx-can tbody tr.watched .tx-pin').some(b => b === 'background:#173943'), 'same focus-team colour as .lg-table and .fo-table');
  assert.ok(/\.lg-table tr\.focused td\{background:#173943\}/.test(css));
  assert.ok(rules(txCss, '.tx-can tr.focused .tx-pin-first,.tx-can tr.watched .tx-pin-first').some(b => b === 'box-shadow:inset 3px 0 0 var(--gold)'), 'Phase 1 gold inset');
  assert.ok(rules(txCss, '.tx-can tr.focused .tx-pin-first.tx-pin-last,.tx-can tr.watched .tx-pin-first.tx-pin-last').some(b => /inset 3px 0 0 var\(--gold\),1px 0 0/.test(b)), 'the gold inset keeps the edge line');
  const mq = txCss.indexOf('@media(max-width:899px){');
  assert.ok(mq > 0, 'phone media query');
  const pinTeam = rules(txCss.slice(mq), '.tx-scroll .tx-pin-team')[0];
  assert.ok(pinTeam, 'phone rule for pinned Team cells');
  assert.ok(pinTeam.includes('max-width:calc(min(40vw,260px) - var(--tx-off,0px))!important'), 'about 40% of the screen, minus the rank column');
  assert.ok(pinTeam.includes('white-space:normal!important') && pinTeam.includes('overflow-wrap:anywhere') && pinTeam.includes('text-overflow:clip'), 'names wrap');
  assert.ok(!/text-overflow:\s*ellipsis/.test(txCss) && !/line-clamp/.test(txCss), 'no truncation anywhere in the table CSS');
  assert.ok(rules(txCss.slice(mq), '.tx-scroll .tx-pin-rank').some(b => /max-width:56px!important/.test(b)), 'narrow rank column');
  assert.ok(rules(txCss, '.tx-scroll.can-scroll-right').some(b => /mask-image:linear-gradient\(to right,#000 calc\(100% - 28px\),transparent\)/.test(b)), 'right-edge fade');
  assert.ok(css.includes('@media(max-width:420px){[aria-label="Playoff race"] .bar{display:none}}'), 'Home Playoff race (UI7a, was Quick odds): the bar goes at phone widths so the columns fit better');
  assert.ok(js.includes("'Playoff race', 'race-table'"));
});
// Correction round D1 and D2: the pinned columns have a fixed border-box width below 900 px, so automatic table layout cannot squeeze the Team column to one letter (D1)
// and cannot spread extra table width over it (D2, for example .odds-heat{width:100%;min-width:680px}).
const CAP = 'calc(min(40vw,260px) - var(--tx-off,0px))';
const decls = body => Object.fromEntries(body.split(';').map(s => s.trim()).filter(Boolean).map(s => { const i = s.indexOf(':'); return [s.slice(0, i), s.slice(i + 1)]; }));
const phoneTx = (() => { const mq = txCss.indexOf('@media(max-width:899px){'); assert.ok(mq > 0); return txCss.slice(mq); })();
check('D1 phone tables CSS: the pinned Team cell has width, min-width and max-width all equal to the cap expression (border-box, !important), no min-width:0, wraps at spaces with no ellipsis; the rank cell has a fixed width of at most 56px and breaks between words only', () => {
  const teamRules = rules(phoneTx, '.tx-scroll .tx-pin-team');
  assert.equal(teamRules.length, 1, 'one phone Team rule');
  const t = decls(teamRules[0]);
  for (const p of ['width', 'min-width', 'max-width']) assert.equal(t[p], CAP + '!important', p + ' is the cap, !important');
  assert.equal(t['box-sizing'], 'border-box');
  assert.ok(!/min-width:\s*0(?![\d.])/.test(teamRules[0]), 'no min-width:0 (it let automatic layout squeeze the column)');
  assert.equal(t['white-space'], 'normal!important', 'wraps at spaces');
  assert.equal(t['overflow-wrap'], 'anywhere', 'a single word longer than the cell breaks inside the cell, so the cap holds');
  assert.equal(t['text-overflow'], 'clip');
  assert.ok(!/ellipsis|line-clamp/.test(teamRules[0]), 'no truncation');
  assert.equal(t['font-size'], '13px', 'the font is not shrunk');
  const rankRules = rules(phoneTx, '.tx-scroll .tx-pin-rank');
  assert.equal(rankRules.length, 1, 'one phone rank rule');
  const k = decls(rankRules[0]);
  const px = v => { const m = /^(\d+(?:\.\d+)?)px!important$/.exec(v || ''); assert.ok(m, 'a fixed px width with !important: ' + v); return Number(m[1]); };
  const w = px(k.width);
  assert.equal(px(k['min-width']), w, 'min-width equals width'); assert.equal(px(k['max-width']), w, 'max-width equals width');
  assert.ok(w <= 56, 'at most 56px (' + w + ')');
  assert.equal(k['box-sizing'], 'border-box');
  const pad = Number(/^(\d+(?:\.\d+)?)px$/.exec(k['padding-inline'])[1]);
  assert.ok(w - 2 * pad >= 46, 'the content box (' + (w - 2 * pad) + 'px) holds the longest rank header word, TODAY of "Seed today", at 12px uppercase with .07em spacing (about 46px in a wide bold font)');
  assert.equal(k['white-space'], 'normal!important', 'two-word headers (Seed / place, Seed today) may wrap between words');
  assert.ok(!/overflow-wrap:\s*anywhere/.test(rankRules[0]) && !/word-break:\s*(break-all|break-word)/.test(rankRules[0]), 'RANK, SEED and PLACE never break inside the word');
  assert.equal(k['overflow-wrap'], 'normal');
  assert.ok(!/overflow-wrap:\s*anywhere/.test(txCss.slice(0, txCss.indexOf('@media(max-width:899px){'))), 'no anywhere in the base table CSS either');
  // the arithmetic at 390 px: rank + Team add up to 40vw, and the global box-sizing is border-box
  const cap = Math.min(390 * 40 / 100, 260);
  assert.equal(cap, 156);
  assert.equal(w + (cap - w), cap, 'rank + Team = 40% of 390');
  assert.ok(cap - w >= 100, 'Team keeps about 100px (' + (cap - w) + ') with a rank column');
  assert.ok(css.startsWith('*{box-sizing:border-box}') || /(^|\n)\*\{box-sizing:border-box\}/.test(css), 'global box-sizing: border-box, so the widths above are border-box totals');
  assert.ok(TX_ALL.includes('Math.round(heads[rank].getBoundingClientRect().width / z * 100) / 100') && TX_ALL.includes("style.setProperty('--tx-off', w + 'px')"), '--tx-off is the measured width of the rank header (now the fixed width) in the table\'s own CSS px (UI6: divided by the header\'s zoom z; UX1: rounded to 0.01 px, not up)');
});
check('D2 Seeding and other regions that widen their table: the Team width is the cap itself in every table (width, min-width and max-width, all !important), so extra table width cannot make it wider than 40% of 390 px = 156px', () => {
  const t = decls(rules(phoneTx, '.tx-scroll .tx-pin-team')[0]);
  assert.equal(t.width, t['max-width']); assert.equal(t.width, t['min-width']);
  assert.ok(t.width.endsWith('!important'), 'wins over the ID-scoped and nth-child cell rules (for example .wi-result .simple-table td:nth-child(2){min-width:110px})');
  assert.equal(t['box-sizing'], 'border-box', 'padding is inside the cap');
  assert.ok(Math.min(390 * 40 / 100, 260) <= 156, 'a Team column with no rank column (Seeding, Trends) is at most 156px at 390');
  // the rule that spreads the width: the Seeding heat table is width:100% with a 680px / 660px minimum; the Team cell has a width of its own, so the other columns take the excess
  assert.ok(css.includes('.odds-heat{width:100%;min-width:680px;') && css.includes('.odds-heat{min-width:660px}'), 'the precondition: the Seeding table is wider than the screen');
  assert.ok(rules(phoneTx, '.tx-scroll .tx-pin-team').length === 1 && !/(^|\n)\s*\.odds-heat/.test(phoneTx), 'one rule for every table: nothing special-cased for Seeding');
});

// ---------------------------------------------------------------- 8 column orders
check('Playoff picture: fieldHeads is Seed / place, Team, Playoffs, Current, Chance of this seed, ESPN and the row template puts the pv-odds cell third in the same order', () => {
  const heads = plain(vm.runInNewContext('(' + leagueSrc.match(/fieldHeads: Object\.freeze\((\[[^\]]*\])\)/)[1] + ')'));
  assert.deepEqual(heads, ['Seed / place', 'Team', 'Playoffs', 'Current', 'Chance of this seed', 'ESPN']);
  const seg = between2(leagueSrc, 'om.field.map(r =>', "'Projected playoff picture')");
  assert.equal((seg.match(/<td/g) || []).length, 6, 'six cells');
  const at = ['<td class="pos">${r.seed}</td>', '${link(r.id)}', '<td class="pv-odds">${cx(r.play, om.runs)}</td>', '<td>${esc(r.record)}</td>', '<td>${cx(r.chance, om.runs)}</td>', '<td>${esc(r.espn)}</td>'].map(s => { const i = seg.indexOf(s); assert.ok(i >= 0, s); return i; });
  assert.deepEqual([...at].sort((x, y) => x - y), at, 'seed, team, playoffs, current, chance, ESPN');
  assert.ok(leagueSrc.includes("table('Projected playoff picture: playoff odds, current record, chance of this seed and ESPN odds for each team.' + cut, TEXT.fieldHeads"));
  assert.equal(seg.indexOf('class="pv-odds"') > seg.indexOf('${link(r.id)}') && seg.indexOf('class="pv-odds"') < seg.indexOf('${esc(r.record)}'), true);
});
function between2(src, a, b) { const i = src.indexOf(a); assert.ok(i >= 0, 'found ' + a); const j = src.indexOf(b, i); assert.ok(j > i, 'found ' + b); return src.slice(i, j); }
const LB_HEADS = ['Rank', 'Team', 'Record', 'Lineup efficiency', 'Draft value vs. round peers', 'Waiver + FA points', 'Recoverable', 'Reversible losses', 'Schedule luck'];
const LB_ROW = ['1', 'Alpha', '5-2', 'Lp', 'Dp', 'Wp', 'Rp', 'Xp', 'Sp'];
check('Leaderboard: keyCol (run in a vm) moves the Rank-by column to index 2 for the five existing columns and inserts "Acquisition utilization" / "Points scored" there, in the header and in every row, for all seven sort values', () => {
  const fields = plain(vm.runInNewContext('(' + fo.match(/if\(v==='foleague'\)\{const fields=(\[\[[\s\S]*?\]\]),K=/)[1] + ')'));
  assert.deepEqual(fields.map(f => f[0]), ['lineupEfficiencyPct', 'draftRoundPeerMeanDelta', 'recoverablePoints', 'hindsightReversibleLosses', 'scheduleLuckWins', 'acquisitionUtilizationPct', 'points']);
  const m = fo.match(/,K=(\{[^}]*\}),keyCol=(\(a,q\)=>\{[\s\S]*?return a\});let l=ranks/);
  assert.ok(m, 'K and keyCol found');
  const ctx = vm.createContext({ sort: '', pct: v => 'pct(' + v + ')', num: v => 'num(' + v + ')' });
  vm.runInContext('var K = ' + m[1] + '; var keyCol = ' + m[2] + ';', ctx);
  const call = (s, arr, q) => { ctx.sort = s; return plain(vm.runInContext('keyCol(' + JSON.stringify(arr) + ', ' + (q ? JSON.stringify(q) : 'undefined') + ')', ctx)); };
  const measure = { lineupEfficiencyPct: 'Lineup efficiency', draftRoundPeerMeanDelta: 'Draft value vs. round peers', recoverablePoints: 'Recoverable', hindsightReversibleLosses: 'Reversible losses', scheduleLuckWins: 'Schedule luck' };
  const q = { acquisitionUtilizationPct: 61.5, points: 1234.5 };
  for (const [s] of fields) {
    let wantHead, wantRow;
    if (s === 'acquisitionUtilizationPct') { wantHead = [...LB_HEADS]; wantHead.splice(2, 0, 'Acquisition utilization'); wantRow = [...LB_ROW]; wantRow.splice(2, 0, 'pct(61.5)'); }
    else if (s === 'points') { wantHead = [...LB_HEADS]; wantHead.splice(2, 0, 'Points scored'); wantRow = [...LB_ROW]; wantRow.splice(2, 0, 'num(1234.5)'); }
    else { const i = LB_HEADS.indexOf(measure[s]); assert.ok(i > 2, s); const mv = a => { const c = [...a], [x] = c.splice(i, 1); c.splice(2, 0, x); return c; }; wantHead = mv(LB_HEADS); wantRow = mv(LB_ROW); }
    const head = call(s, LB_HEADS), row = call(s, LB_ROW, q);
    assert.deepEqual(head, wantHead, s + ' header');
    assert.deepEqual(row, wantRow, s + ' row');
    assert.equal(head.length, row.length, s + ': header and rows have the same number of columns');
    assert.deepEqual(head.slice(0, 2), ['Rank', 'Team']);
    assert.equal(head[2], measure[s] || (s === 'points' ? 'Points scored' : 'Acquisition utilization'), s + ' is directly after Team');
  }
  assert.deepEqual(call('nonsense', LB_HEADS), LB_HEADS, 'an unknown sort changes nothing');
  assert.ok(fo.includes("${table(keyCol(['Rank','Team','Record','Lineup efficiency'") && fo.includes('signed(q.scheduleLuckWins,2)],q)}))}'), 'header and rows both go through keyCol');
});
const GRADE_LEAGUE = [
  "function gradeLeague(p,names){",
  "  const rows=Object.entries(p.teams).filter(([,x])=>x.reportCard)",
  "    .map(([id,x])=>({id,x,profile:reportProfile(x),injury:injuryProfile(x)}))",
  "    .sort((a,b)=>(b.profile.overall.score??-1)-(a.profile.overall.score??-1));",
  "  const keys=Object.keys(rows[0]?.x.reportCard.categories||{});",
  "  const graded=rows.some(({x})=>x.lineupGrading);",
  "  return section('League manager report cards',table(",
  "    ['Team','Overall outcome grade','Roster management grade','Season results','Recent form','Management evidence weight','Draft/keeper games missed while held','Locked-exit gap removed',",
  "      ...keys.map(k=>k==='lineups'&&graded?'Injury-adjusted lineups':gradeNames[k]||k)],",
  "    rows.map(({id,x,profile,injury})=>[teamButton(id,names),gradeMark(profile.overall,2),gradeMark(profile.management,2),",
  "      gradeMark(profile.season?.grade,2),gradeMark(profile.recent?.grade,2),wt(x.reportCard.coveredWeight),",   // UI8c: R1 weight text through wt()
  "      injury.availabilityCoverage?String(injury.held):'—',Number.isFinite(injury.removed)?num(injury.removed)+' pts':'—',",
  "      ...keys.map(k=>gradeComparison(x.reportCard.categories[k],k==='lineups'&&x.lineupGrading?.originalLineup))])),",
  "    'The overall grade combines roster management, season results and recent form. Management evidence weight shows the share of the management categories that could be scored.');",
  "}"
].join('\n');
check('Leaderboard: gradeLeague (the table below the leaderboard) is unchanged from HEAD (whitespace-normalised literal copy)', () => {
  const norm = s => s.replace(/\s+/g, ' ').trim();
  const i = fo.indexOf('function gradeLeague(p,names){'), j = fo.indexOf('const ordinal=n=>');   // UI7c design 3 put ordinal() and weekRank() between gradeLeague and gradeCard; gradeLeague ends where they begin
  assert.ok(i >= 0 && j > i);
  assert.equal(norm(fo.slice(i, j)), norm(GRADE_LEAGUE));
  assert.ok(fo.includes("(Object.values(p.teams).some(z=>z.reportCard)?gradeLeague(p,names):'')"), 'still called after the Leaderboard table');
});

// ---------------------------------------------------------------- 9 header CSS, classic.html, storage, placement
check('phone chrome CSS: 52 px header row, 32 px logo, team pill (max 170 px, ellipsis), 44x44 "?", Display / Refresh / Menu / Phase 2 nav / status bar hidden, 68 px tab bar with 12 px inset, 22 px icon, 11.5 px label, gold current tab, content padding, safe-area inset, viewport-fit', () => {
  const phone = PHONE_CSS;
  const mq = phone.indexOf('@media(max-width:899px){');
  assert.ok(mq > 0);
  assert.ok(rules(phone, '.team-btn,.tabbar,.fo-picker-wrap,.phone-status').some(b => b === 'display:none') && phone.indexOf('.team-btn,.tabbar,.fo-picker-wrap,.phone-status{display:none}') < mq, 'phone elements hidden by the base rules first');
  const has = (sel, re) => { const bodies = rules(phone.slice(mq), sel); assert.ok(bodies.length >= 1, 'rule ' + sel); assert.ok(bodies.some(b => re.test(b)), sel + ' ' + re); };
  has('.score-header', /height:52px/); has('.score-header', /min-height:52px/);
  has('.score-header .stadium-logo', /height:32px/);
  has('.score-header .shell-nav,.score-header .nav-toggle,.score-header .display-wrap,.score-header #refresh', /display:none!important/);
  has('.score-header .team-btn', /max-width:170px/); has('.score-header .team-btn', /display:inline-flex/);
  has('.team-name', /text-overflow:ellipsis/);
  has('.score-header .header-tools .help-btn', /width:44px;height:44px/);
  has('.context', /display:none/);
  has('.tabbar', /position:fixed/); has('.tabbar', /bottom:0/);
  has('.tabbar', /height:calc\(68px \+ env\(safe-area-inset-bottom,0px\)\)/); has('.tabbar', /calc\(12px \+ env\(safe-area-inset-bottom,0px\)\)/);
  has('.tabbar .tab', /font-size:11\.5px/); has('.tabbar .tab', /border-top:3px solid transparent/);
  has('.tabbar .tab svg', /width:22px;height:22px/); has('.tabbar .tab svg', /stroke:currentColor/);
  has('.tabbar .tab[aria-current=page]', /color:var\(--gold\)/); has('.tabbar .tab[aria-current=page]', /border-top-color:var\(--gold\)/);
  const pad = Number(rules(phone.slice(mq), '.hybrid-shell')[0].match(/padding-bottom:calc\((\d+)px \+ env\(safe-area-inset-bottom,0px\)\)/)[1]);
  assert.ok(pad >= 68 + 12, 'content clears the bar (' + pad + ' px)');
  assert.ok(html.includes('<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">'), 'env(safe-area-inset-bottom) needs viewport-fit=cover');
});
check('the original classic.html bytes (the fixture, FFFL-UI10b) are byte-identical (sha256 0f1e2739...), and no new storage key or write from Phase 3 (UI4a adds only the fffl-table-v1: table key: three localStorage.setItem, three quoted fffl- strings), no session storage, cookie or IndexedDB in the Phase 3 code', () => {
  assert.equal(sha256(readBuf('scripts/fixtures/classic-original.html')), CLASSIC_SHA);
  assert.equal((js.match(/localStorage\.setItem/g) || []).length, 3, 'the two existing writes plus the UI4a table write (tableSave)');
  assert.equal((js.match(/'fffl-/g) || []).length, 3, 'two quoted fffl- keys plus the UI4a fffl-table-v1: prefix');
  assert.deepEqual([...new Set([...js.matchAll(/'(fffl-[a-z0-9-]+)'/g)].map(x => x[1]))].sort(), ['fffl-hybrid-preview-v1', 'fffl-portal-v1']);
  const p3 = js.slice(js.indexOf('Phase 3: phone navigation'), js.indexOf('function init()'));
  assert.ok(p3.length > 5000);
  assert.ok(!/localStorage|sessionStorage|indexedDB|document\.cookie|fetch\(/.test(p3), 'Phase 3 stores and fetches nothing');
});
check('CSS placement: the Phase 3 rules sit after the Phase 2 chrome and before the FFFL-04b block; the FFFL-03d block keeps only #updates / menu rules (replica of test-hybrid-data.mjs); the FFFL-03c block keeps only #page-impact rules (replica of test-hybrid-impact.mjs)', () => {
  const iP2 = css.indexOf('Phase 2 page chrome'), iP3 = css.indexOf('Phase 3 phone navigation'), iTx = css.indexOf('shared table helper'), i04b = css.indexOf('FFFL-04b'), iNew = css.indexOf('FFFL-03d'), iImpact = css.indexOf('FFFL-03c');
  assert.ok(iP2 > 0 && iP2 < iP3 && iP3 < iTx && iTx < i04b && i04b < iNew && iNew < iImpact, 'order: Phase 2 chrome, Phase 3 navigation, table helper, 04b, 03d, 03c');
  for (const m of ['FFFL-04b', 'FFFL-03d', 'FFFL-03c']) assert.equal(css.split(m).length - 1, 1, 'one ' + m);
  assert.ok(css.indexOf('Home Quick odds') > iTx && css.indexOf('Home Quick odds') < i04b, 'the Quick odds rule is in the Phase 3 area');
  assert.ok(css.lastIndexOf('.tx-pin') < i04b && css.lastIndexOf('.tabbar') < i04b && css.lastIndexOf('.sheet') < i04b, 'no Phase 3 selector after the scoped blocks');
  // FFFL-03d block
  const iEnd = css.indexOf('*/', iNew), comment = css.slice(iNew, iEnd);
  assert.ok(!comment.includes('FFFL-03c') && !comment.includes('FFFL-04b'));
  const block = css.slice(iEnd + 2, css.lastIndexOf('/*', iImpact)).replace(/@media[^{]*\{/g, '');
  assert.ok(!block.includes('text-transform'));
  const rs = [...block.matchAll(/([^{}]+)\{[^}]*\}/g)].map(x => x[1].trim()).filter(Boolean);
  assert.ok(rs.length >= 8);
  for (const r of rs) for (const sel of r.split(',')) assert.ok(/#page-updates|#updates|\.nav-toggle|\.nav-js/.test(sel), 'scoped: ' + sel.trim());
  // FFFL-03c block
  const after = css.slice(css.indexOf('*/', iImpact) + 2, css.lastIndexOf('/*', css.indexOf('FFFL-UI7b')));   // UI7b: the block ends where the UI7b block (its own comment) starts
  assert.ok(after.length > 60);
  const impactRules = [...after.matchAll(/(?:^|\})\s*([^{}@]+)\{/g)].map(x => x[1].trim()).filter(Boolean);
  assert.ok(impactRules.length > 0);
  for (const r of impactRules) for (const sel of r.split(',')) assert.ok(/#page-impact|\.im-table/.test(sel), 'scoped: ' + sel.trim());
});

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) { console.log('FAILED'); process.exitCode = 1; } else console.log('ALL PASS');
