// FFFL-UX2 host test: the season-final status note (design 1), the snapshot wording (design 2), real misses stay red (design 3), the ESPN fetch stays (design 4).
// The real source of hybrid-preview.js (the helper functions, staleReasons and renderFreshness, and the phone status copy) runs in a vm on a small fake DOM
// (the fake DOM follows test-ui-phase3.mjs). Seasons are copies made in memory from the pinned week-13 fixture (scripts/fixtures/week-13/); no file is written.
// Checks: the status line and the Details fact "ESPN forecast checked" for live final (14 of 14 and a crafted 16 of 16), live not final without ESPN (red, unchanged),
// live with ESPN (unchanged "Updated ..."), archive, imported and bundled; the phone line equals the desktop line; the st-note CSS rule; staleReasons() unchanged;
// the ESPN fetch path still requested; classic.html and the frozen files unchanged; hybrid-scenario.js changed only in its header comment (lines 14-15).
// Run from app/:  node scripts/test-ui-ux2.mjs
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

const js = read('hybrid-preview.js');
// The stylesheet is read by a name held in a constant, not by the literal read call that test-ui-phase8a.mjs counts: this test needs the raw token use and the resolved colours.
const CSS_FILE = 'hybrid-preview.css';
const rawCss = read(CSS_FILE), css = resolveTokens(rawCss);
const seasonText = read('scripts/fixtures/week-13/season-2026.json'), espnText = read('scripts/fixtures/week-13/espn-current.json');

// ---------------------------------------------------------------- texts under test
const FINAL = 'Forecast polling ended for the season';
const MISS = '✕ ESPN forecast timestamp unavailable';
const NOT_PART = 'Not part of this snapshot';
const OFFLINE = 'Bundled offline copy (published files could not be fetched, for example when opened from a file)';
const FACT = 'ESPN forecast checked';
const polledFact = w => 'Polling ended after the final regular-season week (week ' + w + ')';
const COLLECTED = Date.parse(JSON.parse(espnText).collectedAt);
const NOW = COLLECTED + 60000;   // one minute after the pinned ESPN check: fresh, so no stale segment appears
// The time text of the page (fmtShort), written out once more here: "Dec 8, 2:02 PM" in the host's time zone, plain spaces.
const fmtHost = ms => new Date(ms).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }).replace(/[  ]/g, ' ');

// ---------------------------------------------------------------- fake DOM (just enough for renderFreshness and the phone status copy)
function makeClassList() {
  const s = new Set();
  return {
    add: (...c) => { c.forEach(x => s.add(x)); },
    remove: (...c) => { c.forEach(x => s.delete(x)); },
    contains: c => s.has(c),
    toggle(c, f) { const on = f === undefined ? !s.has(c) : !!f; if (on) s.add(c); else s.delete(c); return on; }
  };
}
function matches(n, s) {
  const m = s.match(/^([a-z0-9]*)((?:\.[\w-]+)*)$/);
  if (!m) throw new Error('unsupported selector: ' + s);
  if (m[1] && n.tag !== m[1]) return false;
  const cls = String(n.className || '').split(/\s+/);
  for (const c of m[2].split('.').filter(Boolean)) if (!cls.includes(c)) return false;
  return true;
}
function makeDom() {
  const doc = { handlers: {}, activeElement: null };
  const win = { handlers: {} };
  function mk(tag) {
    const n = {
      tag, id: '', className: '', href: '', type: '', hidden: false, _text: '', children: [], parentNode: null, attrs: {}, handlers: {},
      classList: makeClassList(),
      get textContent() { return this._text + this.children.map(c => c.textContent).join(''); },
      set textContent(v) { this._text = String(v); this.children = []; },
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
      addEventListener(t, f) { (this.handlers[t] = this.handlers[t] || []).push(f); },
      focus() { doc.activeElement = this; },
      descendants() { return this.children.flatMap(c => (c.descendants ? [c, ...c.descendants()] : [c])); },
      querySelectorAll(sel) { const parts = sel.split(',').map(s => s.trim()); return this.descendants().filter(d => d.tag && parts.some(p => matches(d, p))); },
      querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
    };
    return n;
  }
  doc.body = mk('body');
  doc.createElement = t => mk(t);
  doc.createTextNode = t => ({ textContent: String(t), parentNode: null, cloneNode() { return doc.createTextNode(this.textContent); } });
  doc.getElementById = id => doc.body.descendants().find(n => n.id === id) || null;
  return { doc, win, mk };
}

// ---------------------------------------------------------------- the real source, cut out by markers
const cut = (open, close) => { const i = js.indexOf(open); assert.ok(i >= 0, 'found ' + open); const j = js.indexOf(close, i); assert.ok(j > i, 'found ' + close); return js.slice(i, j); };
const HELPERS = cut('  function $(id)', '  function a(label, href, cls)') + '\n' + cut('  function fmtShort(ms) {', '  function safeGet(key)');   // $, el, add, fmtShort, fmtDay, fmtAge
const FRESH_SRC = cut('  function staleReasons() {', '  // Details disclosure');   // staleReasons, seg, setDetails, renderFreshness
const PHONE_SRC = 'var ps = null;\n' + cut('  function setPhoneDetails(open)', '  // The line sits under the title');   // setPhoneDetails, copyChildren, buildPhoneStatus, renderPhoneStatus

// A season copy made in memory from the fixture: only completedWeek and regularSeasonWeeks change.
function season(completedWeek, regularSeasonWeeks) {
  const s = JSON.parse(seasonText);
  if (completedWeek != null) s.completedWeek = completedWeek;
  if (regularSeasonWeeks != null) s.regularSeasonWeeks = regularSeasonWeeks;
  return s;
}
const espnCopy = completedWeek => { const e = JSON.parse(espnText); if (completedWeek != null) e.completedWeek = completedWeek; return e; };
const LIVE_INPUT = { label: 'Published snapshot' }, LIVE_ESPN_INPUT = { label: 'ESPN-integrated forecast' };

// Runs the real renderFreshness for one state on a fresh fake page; odds: true = a current odds poll (no odds segment, no stale segment), false = no odds.
function render({ source, s, espn = null, input = null, odds = true }) {
  const { doc, win, mk } = makeDom();
  const st = { season: null, input: null, source: 'unavailable', espn: null, odds: null, fo: null, standings: null };
  const ctx = vm.createContext({ document: doc, window: win, st });
  vm.runInContext('Date.now = function () { return ' + NOW + '; };', ctx);
  vm.runInContext(HELPERS + '\n' + FRESH_SRC + '\n' + PHONE_SRC, ctx, { filename: 'hybrid-preview.js (status line slices)' });
  const fixture = (id, tag) => { const n = mk(tag); n.id = id; doc.body.appendChild(n); return n; };
  const box = fixture('freshness', 'div'), panel = fixture('status-details', 'div'), btn = fixture('status-details-btn', 'button');
  ctx.buildPhoneStatus();
  st.season = s; st.source = source; st.espn = espn; st.input = input;
  st.odds = odds ? { at: NOW, week: s.completedWeek } : null;
  ctx.renderFreshness();
  const facts = {}, dl = panel.children[0];
  assert.ok(dl && dl.className === 'st-facts', 'the Details panel starts with the facts list');
  for (let i = 0; i + 1 < dl.children.length; i += 2) facts[dl.children[i].textContent] = dl.children[i + 1].textContent;
  const ps = ctx.ps;
  return {
    line: box.textContent,
    segs: box.children.filter(c => c.tag).map(c => ({ cls: c.className, text: c.textContent })),   // the elements of the line; plain text parts are text nodes
    facts, panelText: panel.textContent,
    phoneLine: ps.line.textContent, phonePanel: ps.panel.textContent,
    phoneSegClasses: ps.line.children.filter(c => c.tag).map(c => c.className),
    phoneMarks: ps.btn.querySelectorAll('.ps-mark').map(m => m.textContent)
  };
}

// ---------------------------------------------------------------- 1 and 2: live, no ESPN, the season is final
check('1 live, no ESPN, week 14 of 14: the line ends "' + FINAL + '" in a st-note segment without ✕ (odds poll current: no odds segment); the fact says polling ended after week 14', () => {
  const r = render({ source: 'live', s: season(14, 14), input: LIVE_INPUT });
  assert.equal(r.line, 'Live · Week 14 of 14 final · ' + FINAL);
  assert.deepEqual(r.segs.map(x => x.cls), ['st-live', 'st-note'], 'one live segment and one note segment, nothing red');
  assert.equal(r.segs[1].cls, 'st-note', 'the class is exactly st-note');
  assert.equal(r.segs[1].text, FINAL);
  assert.ok(!r.segs[1].text.includes('✕'), 'no ✕ in the note segment');
  assert.ok(!r.line.includes('✕') && !r.line.includes('ESPN forecast timestamp unavailable'), 'no ✕ and no unavailable text anywhere in the line');
  assert.equal(r.facts[FACT], polledFact(14));
  assert.ok(!r.facts[FACT].includes('✕'));
  // The odds segment is unchanged: with no odds poll it still follows the note, in red.
  const o = render({ source: 'live', s: season(14, 14), input: LIVE_INPUT, odds: false });
  assert.equal(o.line, 'Live · Week 14 of 14 final · ' + FINAL + ' · ✕ Odds unavailable');
  assert.deepEqual(o.segs.map(x => x.cls), ['st-live', 'st-note', 'st-miss']);
  assert.equal(o.facts[FACT], polledFact(14));
});
check('2 crafted season 16 of 16, live, no ESPN: the line says "Week 16 of 16 final" with the note, and the fact says week 16 (the week comes from the data)', () => {
  const r = render({ source: 'live', s: season(16, 16), input: LIVE_INPUT });
  assert.equal(r.line, 'Live · Week 16 of 16 final · ' + FINAL);
  assert.equal(r.segs[1].cls, 'st-note');
  assert.equal(r.facts[FACT], polledFact(16));
  assert.ok(!r.facts[FACT].includes('week 14'));
});

// ---------------------------------------------------------------- 3: a real miss stays red
check('3 live, no ESPN, week 13 of 14 (not final): the red st-miss "' + MISS + '" stays in the line and in the fact; no st-note', () => {
  const r = render({ source: 'live', s: season(), input: LIVE_INPUT });
  assert.equal(r.line, 'Live · Week 13 of 14 final · ' + MISS);
  assert.deepEqual(r.segs.map(x => x.cls), ['st-live', 'st-miss']);
  assert.equal(r.segs[1].text, MISS);
  assert.equal(r.facts[FACT], MISS);
  assert.ok(!r.line.includes(FINAL) && !r.facts[FACT].includes('Polling ended'));
});

// ---------------------------------------------------------------- 4: live with ESPN
check('4 live with the fixture ESPN file: "Updated <time>" is unchanged in the line (plain text) and the fact is the same time; a final season with ESPN present still says Updated', () => {
  assert.ok(Number.isFinite(COLLECTED), 'the pinned ESPN file has a readable collectedAt');
  const T = fmtHost(COLLECTED);
  assert.ok(/^[A-Z][a-z]{2} \d{1,2}, \d{1,2}:\d{2} [AP]M$/.test(T), 'the expected time text has the page format: ' + T);
  const r = render({ source: 'live', s: season(), espn: JSON.parse(espnText), input: LIVE_ESPN_INPUT });
  assert.equal(r.line, 'Live · Week 13 of 14 final · Updated ' + T);
  assert.deepEqual(r.segs.map(x => x.cls), ['st-live'], 'the Updated item is plain text, no class');
  assert.equal(r.facts[FACT], T);
  const f = render({ source: 'live', s: season(14, 14), espn: espnCopy(14), input: LIVE_ESPN_INPUT });
  assert.equal(f.line, 'Live · Week 14 of 14 final · Updated ' + T, 'an ESPN timestamp wins over the season-final note');
  assert.equal(f.facts[FACT], T);
  assert.ok(!f.line.includes(FINAL));
});

// ---------------------------------------------------------------- 5 and 6: archive and imported snapshots
check('5 archive: no ESPN segment in the line (no doubled or trailing " · "), the fact is "' + NOT_PART + '", also in a final season', () => {
  for (const s of [season(), season(14, 14)]) {
    const r = render({ source: 'archive', s, input: { label: 'Historical published snapshot' } });
    assert.equal(r.line, '◐ Historical published snapshot · Week ' + s.completedWeek + ' of ' + s.regularSeasonWeeks + ' final');
    assert.deepEqual(r.segs.map(x => x.cls), ['st-fallback']);
    assert.ok(!/ESPN|Updated|polling|✕/.test(r.line), 'no ESPN item');
    assert.ok(!r.line.includes(' ·  · ') && !/ · $/.test(r.line) && !/^ · /.test(r.line), 'no doubled or dangling separator');
    assert.equal(r.facts[FACT], NOT_PART);
  }
});
check('6 imported: no ESPN segment in the line (no doubled or trailing " · "), the fact is "' + NOT_PART + '"', () => {
  const r = render({ source: 'imported', s: season(), input: { label: 'Imported snapshot (not published)', preview: true } });
  assert.equal(r.line, '◐ LOCAL PREVIEW · Imported snapshot (not published) · Week 13 of 14 final');
  assert.deepEqual(r.segs.map(x => x.cls), ['st-fallback']);
  assert.ok(!/ESPN|Updated|polling|✕/.test(r.line), 'no ESPN item');
  assert.ok(!r.line.includes(' ·  · ') && !/ · $/.test(r.line), 'no doubled or dangling separator');
  assert.equal(r.facts[FACT], NOT_PART);
  assert.equal(r.facts.Source, 'LOCAL PREVIEW · Imported snapshot (not published)');
});

// ---------------------------------------------------------------- 7: bundled
check('7 bundled offline copy, no ESPN, week 14 of 14: the red st-miss "' + MISS + '" stays (not st-note), in the line and in the fact', () => {
  const r = render({ source: 'bundled', s: season(14, 14) });
  assert.equal(r.line, '◐ ' + OFFLINE + ' · Week 14 of 14 final · ' + MISS);
  assert.deepEqual(r.segs.map(x => x.cls), ['st-fallback', 'st-miss']);
  assert.equal(r.segs[1].text, MISS);
  assert.ok(!r.segs.some(x => x.cls === 'st-note') && !r.line.includes(FINAL));
  assert.equal(r.facts[FACT], MISS);
});

// ---------------------------------------------------------------- 8: the phone line is the desktop line
check('8 the phone status line and its panel equal the desktop line and Details in the live-final, live-miss and archive cases; the note gives no ✕ marker, the miss gives one', () => {
  const cases = [
    ['live final', render({ source: 'live', s: season(14, 14), input: LIVE_INPUT }), ['st-live', 'st-note'], []],
    ['live miss', render({ source: 'live', s: season(), input: LIVE_INPUT }), ['st-live', 'st-miss'], ['✕']],
    ['archive', render({ source: 'archive', s: season(), input: { label: 'Historical published snapshot' } }), ['st-fallback'], []]
  ];
  for (const [name, r, classes, marks] of cases) {
    assert.ok(r.line.length > 20, name + ': a line was written');
    assert.equal(r.phoneLine, r.line, name + ': the phone line text');
    assert.equal(r.phonePanel, r.panelText, name + ': the phone Details text');
    assert.deepEqual(r.phoneSegClasses, classes, name + ': the phone copy keeps the segment classes');
    assert.deepEqual(r.phoneMarks, marks, name + ': the Details-button marker');
  }
});

// ---------------------------------------------------------------- 9: the st-note rule
const rules = (src, sel) => [...src.matchAll(new RegExp('(?:^|[\\n}])\\s*' + sel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\{([^}]*)\\}', 'g'))].map(m => m[1]);
const colorsOf = (src, sel) => rules(src, sel).flatMap(b => b.split(';').filter(d => d.startsWith('color:')).map(d => d.slice(6)));
check('9 CSS: .st-note is one rule that sets color from var(--ds-color-muted) with no literal colour, and its resolved colour differs from .st-miss', () => {
  const raw = rules(rawCss, '.st-note');
  assert.equal(raw.length, 1, 'one .st-note rule');
  assert.equal(raw[0], 'color:var(--ds-color-muted)');
  assert.ok(!/#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(|\b(?:red|orange|gold|white|black)\b/.test(raw[0]), 'no literal colour');
  const muted = (rawCss.match(/--ds-color-muted:\s*([^;]*);/) || [])[1];
  assert.ok(muted && /^#[0-9a-fA-F]{3,8}$/.test(muted), 'the muted token is defined: ' + muted);
  assert.deepEqual(colorsOf(css, '.st-note'), [muted], 'resolved: the muted token value');
  const miss = colorsOf(css, '.st-miss');
  assert.ok(miss.length >= 1, '.st-miss sets a colour');
  assert.ok(!miss.includes(muted), 'the st-note colour differs from st-miss: ' + miss.join(', ') + ' vs ' + muted);
  assert.equal(rules(rawCss, '.st-miss')[0], 'color:var(--ds-color-text-pale-orange)', 'st-miss unchanged');
});

// ---------------------------------------------------------------- 10: staleReasons unchanged, the ESPN fetch stays
// sha256 of the text of staleReasons() in hybrid-preview.js as it was before UX2 (advisor-core HEAD 78b741ad), cut from 'function staleReasons() {' to the first '\n  }\n' after it; computed in Python by runs/FFFL-UX2/pin_stale.py.
const STALE_SHA = 'ffa5ad657f65ae5a2a68cab9352a9e3e9166e7ddc6dd4802cf65037a17ad2049';   // FFFL-UI10b re-pin (old pin 18459cf5): the overdue message no longer says "the original app calls anything over N minutes overdue" but "anything over N minutes is overdue"; nothing else in staleReasons changed
check('10 staleReasons() is byte-identical to the one before UX2 (sha256 pin) and hybrid-preview.js still requests fetch(\'data/espn-current.json\'', () => {
  const i = js.indexOf('function staleReasons() {'), j = js.indexOf('\n  }\n', i);
  assert.ok(i >= 0 && j > i, 'staleReasons found');
  const text = js.slice(i, j + 4);
  assert.equal(sha256(Buffer.from(text, 'utf8')), STALE_SHA, 'staleReasons text changed (' + text.length + ' chars)');
  assert.ok(text.includes("if (st.espn) {") && text.includes('st.odds.week < s.completedWeek'), 'the ESPN age is still checked only when st.espn is set');
  assert.ok(js.includes("fetch('data/espn-current.json'"), 'the ESPN request is still made');
  assert.ok(js.includes('return fetch(\'data/espn-current.json\', { cache: \'no-cache\' })'), 'with the same options');
});

// ---------------------------------------------------------------- 11: the frozen files
const FROZEN = {
  'scripts/fixtures/classic-original.html': '0f1e2739e181be732ff3d952a9cce5fcf8c03d15694abac4f517a1c569ef8bee',   // FFFL-UI10b: classic.html is a redirect now; the original's bytes are the fixture
  'app.js': '57c056d154a93b021c8f993fb9fa9f0c6dd47f79ee3f0a3b71b96f1587360933',
  'odds-tracker.js': '5b1e56d089e9269f0f50bc68e6af3d75a6f13784e35ad59703a98e4f9be9ba20',   // card 44 re-pin (old pin 0e749760)
  'odds-history.js': '81dfaa23cd29135052c1fdee94e36582190cb88f2486b7a23d36cf40fa33f485',
  'index.html': '004416e9c288c089a4f02f6bdcc96ee95f2d4bf8196758cab36fcbb74ebd4cb3'   // FFFL-PS3 re-pin (old pin 23d73f65, the UI10b re-pin): the Post-season route, chip, page, stylesheet and script links
};
check('11 classic.html, app.js, odds-tracker.js, odds-history.js and index.html are byte-identical to the pre-UX2 files (sha256 pins from runs/FFFL-UX2/evidence/N1-baseline-file-sha256-1.txt)', () => {
  assert.equal(Object.keys(FROZEN).length, 5);
  for (const [f, want] of Object.entries(FROZEN)) assert.equal(sha256(readBuf(f)), want, f + ' changed');
});

// ---------------------------------------------------------------- 12: hybrid-scenario.js changed only in its header comment
// sha256 of hybrid-scenario.js as it was before UX2 (advisor-core HEAD) with lines 14-15 (the Storage comment, design 6) dropped: split on '\n', drop indexes 13 and 14, join with '\n'; 565 elements from the split (the file ends in a newline); computed in Python by runs/FFFL-UX2/pin_stale.py.
const SCENARIO_CUT_SHA = '52533e5f01d571c4d1d6d1948d65e650733f967b46e5bb5d19cb48220aeafb45', SCENARIO_LINES = 597;   // card 44 re-pin (old pin f893881d, 565 lines): the simulated chances are rounded by their runs; FFFL-UI10b A1 re-pin (old pin 82323301): the two closing sentences "Open the view in the original app instead." (:547, :552) became "Reload the page to try again."; the cut and the line count are unchanged
check('12 hybrid-scenario.js differs from the pre-UX2 file only in lines 14-15 (the design 6 comment): same line count, and the file without those two lines matches the sha256 pin', () => {
  const lines = read('hybrid-scenario.js').split('\n');
  assert.equal(lines.length, SCENARIO_LINES, 'line count changed');
  assert.ok(lines[13].startsWith('   Storage:') && lines[14].endsWith('*/'), 'lines 14-15 are the Storage comment');
  const rest = lines.slice(0, 13).concat(lines.slice(15)).join('\n');
  assert.equal(sha256(Buffer.from(rest, 'utf8')), SCENARIO_CUT_SHA, 'hybrid-scenario.js changed outside lines 14-15');
});

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
