// FFFL-UI5 host test: UI handoff Phase 5 (What-If figures labelled "Simulated").
// Source checks on hybrid-scenario.js and hybrid-preview.css, and the What-If page rendered in a vm on a small fake DOM (the same approach as test-hybrid-switch.mjs): the renames, no old label
// left, the SIM pill and its accessible name, the "?" text, the status line for 0 and N picks and its Reset all wiring, "EST." kept, and every frozen file byte-identical.
// Run from app/:  node scripts/test-ui-phase5.mjs
// Node built-ins only. One PASS line per check; exit code 1 on any failure. What needs a browser (layout, the pill's look, a screen reader, focus rings) is left to the operator (S3).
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
const code = src => src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '').replace(/\s\/\/ .*$/gm, '');   // source without comments
const count = (s, sub) => s.split(sub).length - 1;

let failed = 0, passed = 0;
function check(name, fn) {
  try { fn(); passed++; console.log('PASS ' + name); }
  catch (e) { failed++; console.log('FAIL ' + name + ': ' + (e && e.message ? e.message.split('\n')[0] : e)); }
}

const scenSrc = read('hybrid-scenario.js'), scen = code(scenSrc), css = resolveTokens(read('hybrid-preview.css'));
const PILL = '<span class="wi-sim" role="img" aria-label="Simulated">SIM</span>';
// Labels of the page before Phase 5 (the rename table of the card). None may remain in the rendered page or in the code.
const OLD_LABELS = ['Projected place', 'Final record', 'Playoff odds', 'Live playoff picture', 'LIVE SCENARIO', 'Projected standings', '✓ WIN'];
const OLD_HEADERS = ['Seed', 'Record', 'Odds'];

// ---------------------------------------------------------------- the What-If page in a vm on a fake DOM (a browser-like subset)
function rig() {
  const els = {}, timers = [], focusLog = [];
  // dataset values are strings, as in a browser
  const dataset = () => new Proxy({}, { set(t, k, v) { t[k] = String(v); return true; } });
  const fakeEl = () => {
    const classes = new Set();
    return {
      innerHTML: '', textContent: '', className: '', children: [], dataset: dataset(), style: {}, classes, handlers: {},
      classList: { toggle(c, on) { if (on === undefined ? !classes.has(c) : on) classes.add(c); else classes.delete(c); return classes.has(c); }, add(c) { classes.add(c); }, remove(c) { classes.delete(c); }, contains: c => classes.has(c) },
      addEventListener(t, fn) { (this.handlers[t] = this.handlers[t] || []).push(fn); },
      appendChild(c) { this.children.push(c); }, replaceChildren(c) { this.shown = c; },
      querySelector() { return null; }, querySelectorAll() { return []; }, setAttribute() {}, contains() { return false; }, focus() {}
    };
  };
  // #scenario: assigning innerHTML also "parses" the status line element (its data-locked attribute and content), as a browser would for the real element
  const scenarioEl = () => {
    const e = fakeEl();
    let html = '';
    Object.defineProperty(e, 'innerHTML', {
      get: () => html,
      set(v) {
        html = String(v);
        const m = /<div id="wiSimStatus" class="wi-simstatus" data-locked="(\d+)">([\s\S]*?)<\/div>/.exec(html);
        if (m) { const s = els.wiSimStatus = els.wiSimStatus || fakeEl(); s.dataset.locked = m[1]; s.innerHTML = m[2]; }
      }
    });
    return e;
  };
  els.simReset = fakeEl(); els.simReset.focus = () => focusLog.push('simReset');
  els.wiReset = fakeEl(); els.wiReset.focus = () => focusLog.push('wiReset');
  const c = vm.createContext({
    document: { createElement: () => fakeEl(), getElementById: id => (els[id] = els[id] || fakeEl()), activeElement: null },
    setTimeout: fn => { timers.push(fn); return timers.length; }, clearTimeout() {}, location: { protocol: 'http:' }
  });
  for (const f of ['number-format.js', 'engine.js', 'espn-overlay.js', 'odds-history.js', 'hybrid-scenario.js']) vm.runInContext(read(f), c, { filename: f });
  const C = { scenario: scenarioEl(), team: fakeEl(), schedule: fakeEl(), rooting: fakeEl() };
  const runOnce = () => { timers.splice(0).forEach(fn => fn()); };   // the build timer only: the estimate timer it queues stays pending
  const click = btn => C.scenario.handlers.click[0]({ target: { closest: () => btn } });
  return { c, C, els, focusLog, runOnce, click, mount: opts => c.FFFL_HYBRID_SCENARIO.mount({ containers: C, getFocus: () => 'dak', setFocus() {}, navigate() {}, ...opts }) };
}

// One flow, read by several checks: open at 0 picks, lock two games, change the week tab (same count), Reset all from the status line, lock one game, Reset all from the header.
let R = null, rigError = '';
try {
  const r = rig(), E = r.c.FFFL, S = r.c.FFFL_HYBRID_SCENARIO;
  const input = S.buildInput(JSON.parse(read('scripts/fixtures/week-13/season-2026.json')), { json: JSON.parse(read('scripts/fixtures/week-13/espn-current.json')) });
  const view = r.mount({ getInput: () => input });
  const snap = () => ({
    scen: r.C.scenario.innerHTML, watch: r.els.machineWatch.innerHTML, result: r.els.scenarioResult.innerHTML, games: r.els.machineGames.innerHTML,
    live: r.els.wiStatus.textContent, sim: r.els.wiSimStatus.innerHTML, locked: r.els.wiSimStatus.dataset.locked, pickCount: r.els.pickCount.textContent
  });
  view.open('scenario'); r.runOnce();
  const gs = E.future(input.data), g1 = gs[0], g2 = gs[1];
  const s0 = snap();
  r.click({ dataset: { pick: g1.a, key: g1.key } });
  const s1 = snap();
  r.click({ dataset: { pick: g2.b, key: g2.key } });
  const s2 = snap();
  r.els.wiSimStatus.innerHTML = 'MARK';
  r.click({ dataset: { simweek: 'all' } });
  const sameCount = snap();
  const focusBefore = r.focusLog.length;
  r.click({ id: 'wiReset', dataset: {} });
  const s3 = snap(), focusAfterStatusReset = r.focusLog.slice();
  r.click({ dataset: { pick: g1.b, key: g1.key } });
  const s4 = snap();
  r.click({ id: 'simReset', dataset: {} });
  const s5 = snap(), focusAfterHeaderReset = r.focusLog.slice();
  R = { s0, s1, s2, sameCount, s3, s4, s5, focusBefore, focusAfterStatusReset, focusAfterHeaderReset, S, g1 };
} catch (e) { rigError = e && e.stack ? e.stack.split('\n').slice(0, 3).join(' | ') : String(e); }
const need = () => { assert.ok(R, 'the vm flow did not run: ' + rigError); return R; };
const allRendered = () => { const r = need(); return [r.s0, r.s1, r.s2, r.s3, r.s4, r.s5].map(s => [s.scen, s.watch, s.result, s.games, s.sim].join('\n')).join('\n'); };
const ths = html => Array.from(html.matchAll(/<th scope="col">([^<]*)<\/th>/g), m => m[1]);

// ---------------------------------------------------------------- renames
check('renames, source: the follow-a-team tiles read Simulated place, Simulated final record and Simulated playoff odds', () => {
  assert.ok(scen.includes('<small>Simulated place ${deltaLabel(wt.delta, \'\')}</small>'));
  assert.ok(scen.includes('<small>Simulated final record</small>'));
  assert.ok(scen.includes('<small>Simulated playoff odds</small>'));
});
check('renames, source: right panel title Simulated playoff picture with the tag SIMULATED; locked card "✓ Picked to win"; "EST." kept', () => {
  assert.ok(scen.includes('<h2 class="ribbon">Simulated playoff picture</h2><span class="wi-live">SIMULATED</span>'));
  assert.ok(scen.includes("winner === id ? '✓ Picked to win' : isScores(o) ? 'LOCKED' : 'EST.'"));
});
check('renames, source: standings caption, region name and headers (Sim. seed, Team, Sim. record, Δ, Sim. odds); the bracket is titled Simulated bracket and keeps its two badges', () => {
  assert.ok(scen.includes('aria-label="Simulated standings for this scenario"'));
  assert.ok(scen.includes('<caption>Simulated standings (seeds 8–12 are out) ${SIM_PILL}</caption>'));
  assert.ok(scen.includes("['Sim. seed', 'Team', 'Sim. record', 'Δ', 'Sim. odds']"));
  assert.ok(scen.includes('<h3 class="wi-subtitle">Simulated bracket</h3>'));
  assert.ok(scen.includes('<small>FIRST-ROUND BYE</small>') && scen.includes('<small class="wi-note-tag">DIVISION</small>') && scen.includes('<small class="wi-note-tag">BYE</small>'));
});
check('no old label is left in the code of hybrid-scenario.js (comments excluded)', () => {
  for (const l of OLD_LABELS) assert.ok(!scen.includes(l), 'still in the code: ' + l);
  assert.ok(!scen.includes("['Seed', 'Team', 'Record', 'Δ', 'Odds']"), 'old header row');
  assert.ok(!scen.includes('● LIVE'), 'old tag dot');
});
check('rendered, no picks: the follow-a-team tiles, the panel title and tag, the bracket title and the standings caption, region name and headers', () => {
  const s = need().s0;
  assert.ok(/<small>Simulated place[^<]*<\/small>/.test(s.watch), 'Simulated place');
  assert.ok(s.watch.includes('<small>Simulated final record</small>') && s.watch.includes('<small>Simulated playoff odds</small>'));
  assert.ok(s.scen.includes('<h2 class="ribbon">Simulated playoff picture</h2><span class="wi-live">SIMULATED</span>'));
  assert.ok(s.result.includes('<h3 class="wi-subtitle">Simulated bracket</h3>'));
  assert.ok(s.result.includes('<small>FIRST-ROUND BYE</small>') && s.result.includes('<small class="wi-note-tag">DIVISION</small>'), 'badges kept');
  assert.ok(s.result.includes('role="region" tabindex="0" aria-label="Simulated standings for this scenario"'));
  assert.ok(/<caption>Simulated standings \(seeds 8–12 are out\) <span class="wi-sim"/.test(s.result), 'caption');
  assert.deepEqual(ths(s.result), ['Sim. seed', 'Team', 'Sim. record', 'Δ', 'Sim. odds']);
});
check('rendered: no old label anywhere in the page (skeleton, tiles, result, game cards) at 0, 1, 2 picks and after both resets', () => {
  const all = allRendered();
  assert.ok(all.length > 5000, 'the page was rendered');
  for (const l of OLD_LABELS) assert.ok(!all.includes(l), 'old label rendered: ' + l);
  for (const h of OLD_HEADERS) assert.ok(!all.includes('<th scope="col">' + h + '</th>'), 'old header rendered: ' + h);
  assert.ok(!all.includes('<small>Projected'), 'no Projected tile caption');
});
check('rendered: a locked game card says "✓ Picked to win" on the chosen team and "EST." stays on the other team and on every unpicked game', () => {
  const { s0, s1, g1 } = need();
  assert.ok(s0.games.includes('<small>EST.</small>') && !s0.games.includes('Picked to win'), 'no picks: only EST.');
  const card = s1.games.slice(s1.games.indexOf('data-machine-game="' + g1.key + '"'));
  const end = card.indexOf('</article>');
  assert.ok(card.slice(0, end).includes('<small>✓ Picked to win</small>'), 'the locked card');
  assert.ok(card.slice(0, end).includes('<small>EST.</small>'), 'the other team of the locked card keeps EST.');
  assert.equal(count(s1.games, '✓ Picked to win'), 1, 'one chosen team only');
  assert.ok(count(s1.games, '<small>EST.</small>') > 1, 'every unpicked game keeps EST.');
});

// ---------------------------------------------------------------- the SIM pill
check('SIM pill: one markup (SIM_PILL), one class, visible text SIM, accessible name "Simulated" through role="img" and aria-label', () => {
  const { S } = need();
  assert.equal(S.SIM_PILL, PILL);
  assert.equal(count(scen, 'class="wi-sim"'), 1, 'the class is written once, in the constant');
  assert.ok(/role="img" aria-label="Simulated">SIM<\/span>$/.test(S.SIM_PILL));
  assert.ok(scen.includes("const SIM_PILL = '" + PILL + "';"));
});
check('SIM pill, rendered: once on the follow-a-team strip, once on the bracket, once on the standings table; every pill is exactly the markup; none sits inside a table cell', () => {
  const { s0 } = need();
  assert.equal(count(s0.watch, 'class="wi-sim"'), 1, 'follow a team');
  assert.ok(s0.watch.includes('<span class="eyebrow">FOLLOW A TEAM ' + PILL + '</span>'), 'beside the strip title');
  assert.equal(count(s0.result, 'class="wi-sim"'), 2, 'bracket and standings');
  assert.ok(s0.result.includes('<h3 class="wi-subtitle">Simulated bracket</h3>' + PILL + '</div><div class="wi-bracket">'), 'the bracket');
  assert.ok(s0.result.includes('(seeds 8–12 are out) ' + PILL + '</caption>'), 'the standings table caption');
  for (const html of [s0.watch, s0.result]) assert.equal(count(html, '<span class="wi-sim"'), count(html, PILL), 'every pill equals the constant');
  const body = s0.result.slice(s0.result.indexOf('<thead>'), s0.result.indexOf('</tbody>'));
  assert.ok(!body.includes('wi-sim'), 'no pill in a header or data cell (cell values and sort stay clean)');
  assert.equal(count(s0.games, 'wi-sim'), 0, 'no pill on the game cards (they only say EST.)');
});
check('SIM pill, CSS: one .wi-sim rule with the handoff tokens (line #34505b, card #122934, teal #75dfce) in the What-If block, before the UI4a table block; no new @media block (still 4 at max-width:899px)', () => {
  assert.equal(count(css, '\n.wi-sim{'), 1, 'one pill rule (the .wi-secthead rule only resets its margin)');
  const at = css.indexOf('\n.wi-sim{'), rule = css.slice(at, css.indexOf('}', at));
  for (const t of ['#34505b', '#122934', '#75dfce', 'border-radius:999px']) assert.ok(rule.includes(t), t);
  assert.ok(at > css.indexOf('/* What-If */') && at < css.indexOf('FFFL-03b · Playoff picture'), 'in the What-If (.wi-) block');
  assert.ok(css.indexOf('.wi-simstatus{') < css.indexOf('UI4a · shared table component'), 'outside the UI4a block');
  for (const sel of ['.wi-simstatus{', '.wi-secthead{', '.wi-subtitle{', '.wi-simreset{']) assert.equal(count(css, sel), 1, sel);
  assert.equal(count(css, '@media(max-width:899px)'), 4, 'test-ui-phase4a counts these blocks');
});

// ---------------------------------------------------------------- the "?" text
check('"?" : the existing details.wi-about keeps both footnotes and its accessible name, and adds why simulated seeds differ from Playoff picture (expected scores plus picks versus the published 20,000-season odds)', () => {
  const r = need().s0.result;
  const from = r.indexOf('<details class="wi-about"'), to = r.indexOf('</details>', from), block = r.slice(from, to);
  assert.ok(from > 0 && to > from && block.includes('<summary aria-label="About these figures" data-fid="wiAbout">?</summary>'));
  assert.ok(block.includes('Seed change compares with the unmodified forecast.') && block.includes('The bracket and standings are one projection: expected scores plus your picks.'), 'both old footnotes');
  const third = block.slice(block.lastIndexOf('<p class="pv-small">'));
  assert.ok(third.includes('Why can these seeds differ from Playoff picture?'));
  assert.ok(third.includes('Simulated seeds use expected scores plus your picks.'));
  assert.ok(third.includes('Playoff picture shows the published odds from 20,000 modeled seasons, with none of your picks applied.'));
  assert.equal(count(r, '<details class="wi-about"'), 1, 'one disclosure');
  assert.ok(r.includes('</table></div><details class="wi-about"'), 'still right after the standings table');
});

// ---------------------------------------------------------------- the status line
check('status line, 0 picks: "Simulated baseline (no picks yet)" with no button, data-locked 0, in the first render and after a reset back to 0', () => {
  const { S, s0, s3, s5 } = need();
  assert.equal(S.simStatusLine(0), 'Simulated baseline (no picks yet)');
  assert.ok(s0.scen.includes('<div id="wiSimStatus" class="wi-simstatus" data-locked="0">Simulated baseline (no picks yet)</div>'));
  for (const s of [s0, s3, s5]) { assert.equal(s.sim, 'Simulated baseline (no picks yet)'); assert.equal(s.locked, '0'); assert.ok(!s.sim.includes('button')); }
});
check('status line, N picks: "Simulated scenario · N picks locked · Reset all" (a button), "1 pick locked" for one; follows the count after every pick', () => {
  const { S, s1, s2, s4 } = need();
  assert.equal(S.simStatusLine(2), 'Simulated scenario · 2 picks locked · <button type="button" id="wiReset" class="wi-simreset">Reset all</button>');
  assert.equal(S.simStatusLine(1), 'Simulated scenario · 1 pick locked · <button type="button" id="wiReset" class="wi-simreset">Reset all</button>');
  assert.equal(S.simStatusLine(12), 'Simulated scenario · 12 picks locked · <button type="button" id="wiReset" class="wi-simreset">Reset all</button>');
  assert.equal(s1.sim, S.simStatusLine(1)); assert.equal(s1.locked, '1'); assert.ok(s1.pickCount.startsWith('1 of '));
  assert.equal(s2.sim, S.simStatusLine(2)); assert.equal(s2.locked, '2'); assert.ok(s2.pickCount.startsWith('2 of '));
  assert.equal(s4.sim, S.simStatusLine(1));
  assert.equal(count(s2.sim, '<button'), 1);
});
check('status line, wiring: the button\'s Reset all runs the same case as #simReset (one clearing statement), clears every pick, empties the line back to the baseline, and moves keyboard focus to the header Reset all', () => {
  const r = need();
  assert.equal(count(scen, "case 'simReset': case 'wiReset': {"), 1);
  assert.equal(count(scen, 'S.overrides = {}'), 1, 'the clearing logic is not duplicated');
  assert.equal(r.s3.sim, 'Simulated baseline (no picks yet)'); assert.ok(r.s3.pickCount.startsWith('0 of '), r.s3.pickCount);
  assert.equal(r.focusBefore, 0);
  assert.deepEqual(r.focusAfterStatusReset, ['simReset'], 'the pressed button is gone at 0 picks, so focus goes to the header Reset all');
  assert.ok(r.s3.result !== r.s2.result, 'the bracket and standings were rebuilt');
});
check('status line, the header Reset all still works the same way and leaves focus alone (it keeps focus itself)', () => {
  const r = need();
  assert.equal(r.s5.sim, 'Simulated baseline (no picks yet)'); assert.ok(r.s5.pickCount.startsWith('0 of '));
  assert.deepEqual(r.focusAfterHeaderReset, ['simReset'], 'no extra focus call from the header button');
});
check('status line is not a second live region: #wiStatus stays the one polite region, the line has no role or aria-live, and it is rewritten only when the count changes', () => {
  const r = need();
  assert.equal(count(r.s0.scen, 'aria-live'), 1); assert.equal(count(r.s0.scen, 'role="status"'), 1);
  const tag = r.s0.scen.slice(r.s0.scen.indexOf('<div id="wiSimStatus"'), r.s0.scen.indexOf('>', r.s0.scen.indexOf('<div id="wiSimStatus"')));
  assert.ok(!/role=|aria-/.test(tag), tag);
  assert.ok(r.s0.live.startsWith('Baseline model · ') && r.s1.live === 'Updating conditional playoff odds…', 'the live region keeps its own texts');
  for (const s of [r.s0, r.s1, r.s2]) assert.ok(!s.live.includes('Simulated'), 'the live region never repeats the status line');
  assert.equal(r.sameCount.sim, 'MARK', 'an unchanged count does not rewrite the line (so a focused button is never replaced)');
});
check('status line, placement: above the result panel, after the follow-a-team strip, outside the panel that phones hide', () => {
  const s = need().s0.scen;
  const i = s.indexOf('id="wiSimStatus"');
  assert.ok(s.indexOf('id="machineWatch"') < i && i < s.indexOf('class="wi-layout"') && i < s.indexOf('id="machineResult"'));
  assert.ok(css.includes('.wi-simstatus{margin:0 0 12px'), 'styled');
});

// ---------------------------------------------------------------- the standings table and the shared table helper
check('standings table with the shared 4a/4b helper: the region name is the new table id (scenario:Simulated standings for this scenario); the old saved key no longer applies; the helper is untouched', () => {
  const js = read('hybrid-preview.js');
  assert.ok(js.includes("name = txName(region.getAttribute && region.getAttribute('aria-label'))"), 'the table id comes from the region aria-label');
  assert.ok(js.includes("id = view + ':' + name;"));
  assert.ok(!js.includes('Simulated standings') && !js.includes('Projected standings for this scenario'), 'no per-table knowledge of this table in the helper');
  const name = 'Simulated standings for this scenario';
  assert.ok(need().s0.result.includes('aria-label="' + name + '"') && name.length <= 80);
  assert.ok(!scen.includes('Projected standings for this scenario'));
  assert.ok(read('index.html').includes('id="page-scenario"'), 'the view id is "scenario"');
  assert.equal(count(scen, 'class="table-region" role="region"'), 1);
});
check('standings table: the Sim. seed cells are short numbers, so the helper still pins the column before Team as the rank column; Team, Δ and the cut/watched row classes are unchanged', () => {
  const r = need().s0.result;
  assert.ok(/\bTX_SHORT = \/\^#\?\\d\{1,3\}\$\//.test(read('hybrid-preview.js')), 'the helper detects a rank column by short numbers');
  const cells = Array.from(r.matchAll(/<td class="pos">([^<]*)<\/td>/g), m => m[1]);
  assert.ok(cells.length >= 12 && cells.every(x => /^#?\d{1,3}$/.test(x)), cells.join());
  assert.ok(/<tr class="cut ?[^"]*"><td class="pos">8<\/td>/.test(r), 'the cut line');
  assert.ok(/<td class="(up|down)?">/.test(r) && r.includes('<span class="wi-teamname ds-team'), 'Team and Δ cells');   // UI8b 3: the name carries ds-team (and ds-team-focus on the watched row)
  assert.equal(count(r, 'class="simple-table"'), 1);
});

// ---------------------------------------------------------------- storage, scope and frozen files
check('no new storage or key in hybrid-scenario.js, and one class for every new element family', () => {
  for (const w of ['localStorage', 'sessionStorage', 'indexedDB', 'document.cookie', 'fffl-published', 'fffl-table-v1']) assert.ok(!scen.includes(w), w);
  for (const c of ['wi-simstatus', 'wi-simreset', 'wi-secthead', 'wi-subtitle', 'wi-sim']) assert.ok(css.includes('.' + c + '{'), 'css ' + c);
});
check('app.js, classic.html and every other frozen file are byte-identical to the baseline (sha256 from runs/FFFL-UI5/evidence/S1-baseline-frozen-sha256-1.txt)', () => {
  const H = {
    /* UI6 changes the Display popover in index.html on purpose: its pin (c581d27b...) is dropped here; test-ui-phase6.mjs covers the file */ /* FFFL-UI10b: classic.html is a redirect now; the original's bytes (same sha256) are the fixture */ 'scripts/fixtures/classic-original.html': '0f1e2739e181be732ff3d952a9cce5fcf8c03d15694abac4f517a1c569ef8bee',
    'app.js': '57c056d154a93b021c8f993fb9fa9f0c6dd47f79ee3f0a3b71b96f1587360933', 'style.css': '1cc83ebde94fb9628da7ffa906626f9ba0e72dea87bafcff2019c2a7032bec53',
    /* metric-help.js is not listed: amendment 2 adds three aliases, checked on its own below */ 'front-office.css': '1e5a5d118656f15c9191f36e043d27d05eb1411a488460feb08bd9fb73c51c85',
    /* UI9a re-pins front-office, odds-tracker, league, data and managers (old pins 47eb7267, 6a042005, 78f64e06, 80419aba, 633b5d02); T1 re-pins front-office.js (old pin 7d30766f) */ 'front-office.js': 'fe1ec21559273b99f4473e0337696d3dab159d16ffda3c39f3b32706191e9c15', /* card 45 re-pins engine.js (old pin 8a300547) */ 'engine.js': '42c069f8a20fd9267dd21eda63e3156730ad24fdc8d8eb6edf10e628cc5ad2e7',   // card 44 re-pin (old pin ac40297e)
    'espn-overlay.js': 'd3ae3b1dc4345852d798d2f0a187f14cbbecf8eb43b930c6eb0982d3ae6c9c01', 'sim-worker.js': '07154ac148abef77823b560b5c7f9d7378aedf967ae54c38f7fc3470f7743225',
    'odds-history.js': '81dfaa23cd29135052c1fdee94e36582190cb88f2486b7a23d36cf40fa33f485', 'odds-tracker.js': '5b1e56d089e9269f0f50bc68e6af3d75a6f13784e35ad59703a98e4f9be9ba20',   // card 44 re-pin (old pin 0e749760)
    'hybrid-league.js': '33ae01384e973a6236719c25b419e45585077473199c8435e7bc584a9968aa39',   // UI8c re-pins front-office, odds-tracker, league, impact, data and managers (old pins 4b063e8d, b730d92e, bdcd9477, 4f3dad1a, 70818461, b9705c71). hybrid-preview.js is not listed: the amendment changes its TX_RANK line, checked on its own below. UI8b 3, 4 re-pin league, impact, data and managers (old pins eae0086f, 8ee9e7c9, bef4d9fa, 20f68077); card 44 re-pin (old pin 1088531c)
    /* FFFL-UI10b re-pins hybrid-data.js and hybrid-frontoffice.js (old pins 4003bd6d, 8a640c27) and README.md (old pin 9bdb974d) */
    'hybrid-impact.js': 'ede06b4d266e323e4636bb6466cf9c14f59e64c63bec10a4d3cf8d3b1ff36947', 'hybrid-data.js': '155297834576616e643cb839f7f35762d97bc9ec4609cd1a82b429d64c95943e',   // card 44 re-pin (old pin feb1693f)
    'hybrid-frontoffice.js': 'f98faffcec516757966780c710895c86a918d4187ee70b550038a7addc5a11b6', 'hybrid-managers.js': '0880ebcfe98337a09b876d7431aab234e7e0d7633f60f64948adb5ca78f4c1ae'   // card 44 re-pin (old pin 62f9af29)
  };
  const OPTIONAL = { 'README.md': 'ee057227ba56e5ec061a3c9aa9603ba9c8d507ab861c5fd24ef3a2663835f852' };
  for (const [f, h] of Object.entries(H)) assert.equal(sha256(readBuf(f)), h, f);
  for (const [f, h] of Object.entries(OPTIONAL)) if (fs.existsSync(path.join(app, f))) assert.equal(sha256(readBuf(f)), h, f);
  assert.equal(Object.keys(H).length, 15);   // UI6: index.html is no longer pinned
  assert.notEqual(sha256(readBuf('hybrid-scenario.js')), '861838b232d790a66680142148b12eda7fc414be39ecf9d7e9db2879ad155e97', 'hybrid-scenario.js is the file Phase 5 changes');
});
check('no new runtime file: the hybrid scripts are the seven and hybrid-playout.js (card 45)', () => {
  assert.deepEqual(fs.readdirSync(app).filter(f => /^hybrid-.*\.js$/.test(f)).sort(), ['hybrid-data.js', 'hybrid-frontoffice.js', 'hybrid-impact.js', 'hybrid-league.js', 'hybrid-managers.js', 'hybrid-playout.js', 'hybrid-preview.js', 'hybrid-scenario.js']);
});

// ---------------------------------------------------------------- status wording (amendment 2)
check('status line wording as text: 0 picks "Simulated baseline (no picks yet)" (no count); 1 "Simulated scenario · 1 pick locked · Reset all"; N >= 2 "Simulated scenario · N picks locked · Reset all"', () => {
  const S = need().S, text = n => S.simStatusLine(n).replace(/<[^>]+>/g, '');
  assert.equal(text(0), 'Simulated baseline (no picks yet)');
  assert.equal(text(1), 'Simulated scenario · 1 pick locked · Reset all');
  for (const n of [2, 3, 7, 12]) assert.equal(text(n), 'Simulated scenario · ' + n + ' picks locked · Reset all');
  const { s1, s2 } = need();
  assert.equal(s1.sim.replace(/<[^>]+>/g, ''), 'Simulated scenario · 1 pick locked · Reset all', 'rendered, one pick');
  assert.equal(s2.sim.replace(/<[^>]+>/g, ''), 'Simulated scenario · 2 picks locked · Reset all', 'rendered, two picks');
});

// ---------------------------------------------------------------- hybrid-preview.js: the one TX_RANK change (amendment 1), on the real helper in a vm
const RANK_NEW = '/^(rank|seed|sim\\. seed|seed \\/ place|seed today|place|#)$/i', RANK_OLD = '/^(rank|seed|seed \\/ place|seed today|place|#)$/i';
const OLD_RANK = /^(rank|seed|seed \/ place|seed today|place|#)$/i;   // the regular expression before Phase 5
check('hybrid-preview.js has the new TX_RANK line: the new expression once, the old one gone, and 11 characters longer than the old expression (UI6 changed the Display code, so the whole-file baseline hash is no longer compared)', () => {
  const js = read('hybrid-preview.js');
  assert.equal(count(js, 'var TX_RANK = ' + RANK_NEW + ', TX_SHORT = /^#?\\d{1,3}$/;'), 1, 'the new line, once');
  assert.equal(count(js, RANK_OLD), 0, 'the old expression is gone');
  const reverted = js.split(RANK_NEW).join(RANK_OLD);
  assert.equal(js.length - reverted.length, 'sim\\. seed|'.length);
  assert.equal('sim\\. seed|'.length, 11);
  // UI6 changes the Display code in hybrid-preview.js on purpose: the whole-file baseline hash (6fa306c9...) no longer holds; test-ui-phase6.mjs covers the Display code.
});

// The fake DOM and the rig below follow test-ui-phase4a.mjs (the same real helper code in a vm); only what these checks use is kept.
let TXR = null, txError = '';
try {
  const jsP = read('hybrid-preview.js');
  const between = (a, b) => { const i = jsP.indexOf(a); assert.ok(i >= 0, 'found ' + a); const j = jsP.indexOf(b, i); assert.ok(j > i, 'found ' + b); return jsP.slice(i, j); };
  const HELPERS = jsP.slice(jsP.indexOf('  function $(id)'), jsP.indexOf('  function a(label, href, cls)'));
  const STORE = between('  function safeGet(key)', '  // Skip saving until');
  const TX_ALL = between('  var TX_REGIONS', 'function init()');
  assert.ok(HELPERS.length > 100 && STORE.length > 50 && TX_ALL.length > 4000);
  const tctx = vm.createContext({ FFFL_ODDS: {} });
  vm.runInContext(read('odds-tracker.js'), tctx, { filename: 'odds-tracker.js' });
  const T = tctx.FFFL_ODDS_TRACKER;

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
    const path2 = [];
    for (let n = target; n; n = n.parentNode) path2.push(n);
    for (let i = path2.length - 1; i >= 0; i--) ((path2[i].listeners || {})[ev.type] || []).slice().forEach(l => { if (l.capture) l.fn(ev); });
    for (let i = 0; i < path2.length; i++) {
      if (i > 0 && !ev.bubbles) break;
      ((path2[i].listeners || {})[ev.type] || []).slice().forEach(l => { if (!l.capture) l.fn(ev); });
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
  const makeDoc = () => {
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
  };
  const makeStorage = () => {
    const m = new Map();
    return { map: m, getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => { m.set(k, String(v)); }, removeItem: k => { m.delete(k); }, key: i => ([...m.keys()][i] ?? null), get length() { return m.size; } };
  };
  const mkEl = (doc, tag, cls, text) => { const n = doc.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
  const mkRig = () => {
    const doc = makeDoc(), store = makeStorage(), queue = [];
    const win = { listeners: {}, addEventListener(t, f) { (this.listeners[t] = this.listeners[t] || []).push(f); } };
    const ctx = vm.createContext({
      document: doc, window: win, localStorage: store, Event: FakeEvent, st: { standings: null }, ui: { team: null }, FFFL_ODDS_TRACKER: T,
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
    vm.runInContext(HELPERS + '\n' + STORE + '\n' + TX_ALL, ctx, { filename: 'hybrid-preview.js (slices)' });
    ctx.wireTables();
    const flush = (limit = 40) => {
      let n = 0;
      while (queue.length) { if (++n > limit) throw new Error('the table pass did not settle in ' + limit + ' passes'); queue.splice(0).forEach(f => f()); }
      return n;
    };
    return { ctx, doc, store, hosts, flush };
  };
  const fixture = (rig, s) => {
    const host = rig.hosts['ported-page'];
    let view = rig.doc.getElementById(s.view);
    if (!view) { view = mkEl(rig.doc, 'div', 'ported-view'); view.id = s.view; host.appendChild(view); }
    const t = mkEl(rig.doc, 'table'), thead = mkEl(rig.doc, 'thead'), hr = mkEl(rig.doc, 'tr'), tb = mkEl(rig.doc, 'tbody');
    s.heads.forEach(h => { const th = mkEl(rig.doc, 'th', '', h); th.setAttribute('scope', 'col'); hr.appendChild(th); });
    thead.appendChild(hr); t.appendChild(thead);
    s.rows.forEach(r => { const tr = mkEl(rig.doc, 'tr'); r.forEach(c => tr.appendChild(mkEl(rig.doc, 'td', '', c))); tb.appendChild(tr); });
    t.appendChild(tb);
    const region = mkEl(rig.doc, 'div', 'table-region');
    region.setAttribute('role', 'region'); region.setAttribute('aria-label', s.label);
    region.scrollWidth = 800; region.clientWidth = 390;
    region.appendChild(t); view.appendChild(region);
    return { view, region, table: t };
  };
  TXR = { mkRig, fixture, FakeEvent };
} catch (e) { txError = e && e.stack ? e.stack.split('\n').slice(0, 3).join(' | ') : String(e); }
const needTx = () => { assert.ok(TXR, 'the helper rig did not load: ' + txError); return TXR; };
const headCells = t => t.tHead.rows[0].cells;
const dataRows = t => t.tBodies.flatMap(b => b.rows).filter(r => r.cells.length === headCells(t).length);
const colText = (t, i) => dataRows(t).map(r => r.cells[i].textContent);
const ariaOf = t => headCells(t).map(c => c.getAttribute('aria-sort'));
const btnOf = (t, i) => headCells(t)[i].querySelector('.tx-sort');
const press = (rig, b) => { b.click(); return rig.flush(); };

const SEEDS = ['5', '1', '9', '3', '12', '2', '7', '4', '11', '6', '8', '10'];   // the default order of the rows: not sorted
const oddsOf = s => ((+s * 5) % 13) + '%';                                       // 5 10 2 7 12 4 9 1 6 11 3 8 (a different order from the seeds)
check('"Sim. seed" sorts lowest first on the first click (1 to 12), reversed on the second, back to the default order on the third; "Sim. odds" stays highest first', () => {
  const { mkRig, fixture } = needTx(), rig = mkRig();
  const rows = SEEDS.map(s => [s, 'Team ' + s, s + '–' + (13 - s), oddsOf(s)]);
  const fx = fixture(rig, { view: 'page-scenario', label: 'Simulated standings for this scenario', heads: ['Sim. seed', 'Team', 'Sim. record', 'Sim. odds'], rows });
  rig.flush();
  const t = fx.table, ASC = Array.from({ length: 12 }, (_, i) => String(i + 1));
  assert.deepEqual(Array.from(colText(t, 0)), SEEDS, 'rendered order');
  const b = btnOf(t, 0);
  assert.ok(b && b.textContent === 'Sim. seed', 'the header has a sort button');
  press(rig, b);
  assert.deepEqual(Array.from(colText(t, 0)), ASC, 'first click: 1 to 12');
  assert.deepEqual(Array.from(ariaOf(t)), ['ascending', null, null, null]);
  press(rig, b);
  assert.deepEqual(Array.from(colText(t, 0)), ASC.slice().reverse(), 'second click: 12 to 1');
  assert.deepEqual(Array.from(ariaOf(t)), ['descending', null, null, null]);
  press(rig, b);
  assert.deepEqual(Array.from(colText(t, 0)), SEEDS, 'third click: the default order');
  press(rig, btnOf(t, 3));
  const best = Array.from(colText(t, 3)).map(x => parseInt(x, 10));
  assert.deepEqual(best, best.slice().sort((x, y) => y - x), 'Sim. odds: highest first');
  assert.deepEqual(Array.from(ariaOf(t)), [null, null, null, 'descending']);
  assert.ok(rig.store.map.has('fffl-table-v1:scenario:Simulated standings for this scenario'), 'the saved state uses the new table id');
  assert.ok(!rig.store.map.has('fffl-table-v1:scenario:Projected standings for this scenario'));
});
// What the pin does with a header: line 1303 pins the column directly before Team when its header matches TX_RANK, or when every body cell in it is a short number (TX_SHORT).
// So with numbers in the column the fallback pins it whatever its header says; the header test is the only reason when the cells are text, and those cells are used here.
const pinNames = (rig, label, heads, cells0) => {
  const { fixture } = needTx();
  const rows = [0, 1, 2].map(i => heads.map((h, k) => (k === heads.findIndex(x => /^team$/i.test(x)) ? 'Team ' + i : (k === 0 ? cells0[i] : 'c' + k + '-' + i))));
  const fx = fixture(rig, { view: 'page-standings', label, heads, rows });
  headCells(fx.table)[0].width = 44;
  rig.flush();
  return fx.table.rows.map(r => r.cells.map(c => c.classList.names()));
};
const RANKP = ['tx-pin', 'tx-pin-first', 'tx-pin-rank'], TEAMP = ['tx-pin', 'tx-pin-last', 'tx-pin-team'];
check('"Sim. seed" directly before Team is the pinned rank column (header match, text cells so the short-number fallback is not what pins it) and its Team cells carry the rank offset; it is locked like Seed', () => {
  const { mkRig } = needTx(), rig = mkRig();
  const names = pinNames(rig, 'Sim seed table', ['Sim. seed', 'Team', 'A'], ['tbd-a', 'tbd-b', 'tbd-c']);
  assert.deepEqual(JSON.parse(JSON.stringify(names)), Array(4).fill([RANKP, TEAMP, []]), 'rank pin on Sim. seed, Team pin after it');
  const seed = pinNames(rig, 'Seed table', ['Seed', 'Team', 'A'], ['tbd-a', 'tbd-b', 'tbd-c']);
  assert.deepEqual(JSON.parse(JSON.stringify(seed)), JSON.parse(JSON.stringify(names)), 'exactly the same pins as a Seed header');
  const t = rig.doc.querySelectorAll('table')[0];
  assert.equal(t.props['--tx-off'], '44px'); assert.ok(dataRows(t).every(r => r.cells[1].style.left === '44px'), 'the Team cells are offset by the rank width');
  assert.ok(read('hybrid-preview.js').includes('locked = k < mg.lock'), 'locked columns are every column up to and including Team (txReorder: lock = team + 1), so the lock never depended on TX_RANK');
});
check('"Sim. seed" is not pinned when another column sits between it and Team (nothing is pinned as rank: the column before Team is text); the Team column alone is pinned', () => {
  const { mkRig } = needTx(), rig = mkRig();
  const names = pinNames(rig, 'Sim seed apart', ['Sim. seed', 'Note', 'Team', 'A'], ['1', '2', '3']);
  const TEAM_ALONE = ['tx-pin', 'tx-pin-first', 'tx-pin-last', 'tx-pin-team'];
  assert.deepEqual(JSON.parse(JSON.stringify(names)), Array(4).fill([[], [], TEAM_ALONE, []]), 'no rank pin, even though the Sim. seed cells are short numbers');
});
check('rank pin by header: Seed and Sim. seed (any case) pin; Sim seed (no dot), Sim. record, Sim. odds, Seeds and Record do not (text cells)', () => {
  const { mkRig } = needTx(), rig = mkRig();
  const pinned = h => JSON.parse(JSON.stringify(pinNames(rig, 'pin ' + h, [h, 'Team', 'A'], ['tbd-a', 'tbd-b', 'tbd-c'])))[1][0].includes('tx-pin-rank');
  for (const h of ['Seed', 'Sim. seed', 'SIM. SEED', 'Rank', 'Place', '#']) assert.equal(pinned(h), true, h);
  for (const h of ['Sim seed', 'Sim. record', 'Sim. odds', 'Seeds', 'Record']) assert.equal(pinned(h), false, h);
});
check('TX_RANK: the only header whose result changes is "Sim. seed"; every other header the earlier tests use, and a sample of near misses, gives the same answer as the old expression', () => {
  const { mkRig } = needTx(), R = mkRig().ctx.TX_RANK;
  const known = ['Rank', 'Seed', 'Seed / place', 'Seed today', 'Place', '#', 'Team', 'Score', 'Status', 'ESPN', 'Region', 'Games', 'Partial', 'Odds', 'Record', 'PF', 'Change', 'Chance', 'Grade', 'Streak', 'Note', 'Empty',
    'Lineup efficiency', 'Draft value vs. round peers', 'Waiver + FA points', 'Recoverable', 'Reversible losses', 'Schedule luck', 'Points scored', 'Weeks held', 'Starter pts', 'Round', 'Pick', 'Week', 'W5', 'Projected rank',
    'W5 projected rank', 'Matchup', 'Compare', 'Manager', 'Division', 'Points', 'Lineup', 'Waiver', 'A', 'B', 'C', 'Δ',
    'Sim. record', 'Sim. odds', 'Seeds', 'Sim seed', 'Sim. seeds', 'Sim. seed 2', 'xSim. seed', 'Simxseed', 'Sim.seed', ' Sim. seed', 'Sim. seed ', 'sim. record', 'Seed  / place', 'Rank '];
  for (const h of known) assert.equal(R.test(h), OLD_RANK.test(h), JSON.stringify(h));
  for (const h of ['Rank', 'Seed', 'Seed / place', 'Seed today', 'Place', '#']) assert.equal(R.test(h), true, h);
  for (const h of ['Sim. seed', 'sim. seed', 'SIM. SEED']) { assert.equal(R.test(h), true, h); assert.equal(OLD_RANK.test(h), false, 'the old expression did not match ' + h); }
  for (const h of ['Sim seed', 'Sim. record', 'Sim. odds', 'Seeds']) assert.equal(R.test(h), false, h);
  assert.ok(!R.test('SimX seed'), 'the dot is escaped: it is not "any character"');
});

// ---------------------------------------------------------------- metric-help.js: the three aliases (amendment 2)
check('metric-help.js: "Sim. seed", "Sim. record" and "Sim. odds" resolve to the Seed, Record and Playoff probability entries (case and a trailing colon ignored), each claimed by one entry, the old aliases resolve as before, and the file differs from the baseline (sha256 65163495... in S1) only in those three alias strings, the two UI7b edits, the UI7c alias "Flips to a win?", the card 44 help sentences and the T1 definition sentence', () => {
  const src = read('metric-help.js');
  // the source: three alias strings, each one alias longer at its end; putting the old strings back gives the baseline bytes
  const PAIRS = [["'Actual record|Current record|Sim. record'", "'Actual record|Current record'"], ["'Modeled playoff odds|Playoff qualification|Playoffs|Odds|Sim. odds'", "'Modeled playoff odds|Playoff qualification|Playoffs|Odds'"],
    ["'Seed / place|Seed today|Sim. seed'", "'Seed / place|Seed today'"]];
  let reverted = src;
  for (const [n, o] of PAIRS) { assert.equal(count(src, n), 1, 'new alias string once: ' + n); assert.equal(count(src, o), 0, 'old alias string gone: ' + o); reverted = reverted.split(n).join(o); }
  assert.equal(src.length - reverted.length, '|Sim. record'.length + '|Sim. odds'.length + '|Sim. seed'.length);
  // the two UI7b edits (design 4: "percentage points" in the Spoiler watch help; design 6: lookup() maps "Since W<n>" to the Trend entry), each present once; putting them back too gives the S1 baseline bytes
  // (and the one UI7c edit, design 7: the alias "Flips to a win?" on the Hindsight-reversible losses entry, the old aliases kept;
  //  and the one FFFL-T1 edit, design 2: the definition sentence "A tie is separate." of that entry says a tie that flips to a win is shown separately and gains half a win)
  const UI7B = [["postseason probability by at least 10 percentage points.", "postseason probability by at least 10 points."], ["/^since w\\d+$/.test(n)?map.get('trend'):", ""], ["'Reversible losses|Reversible?|Flips to a win?'", "'Reversible losses|Reversible?'"], ["A tie that would have flipped to a win is shown separately (“Yes (from a tie)”) and gains half a win.", "A tie is separate."],
    // card 44: three sentences on the Playoff probability caveat
    [" “± h” after a chance is the simulation error (two standard errors), in points. “<1%” and “>99%” are too close to the edge for the runs to fix a decimal. A change marked “within noise” is smaller than the simulation error.'", "'"]];
  for (const [n, o] of UI7B) { assert.equal(count(reverted, n), 1, 'UI7b string once: ' + n); reverted = reverted.split(n).join(o); }
  assert.equal(count(reverted, 'since w'), 0, 'the Since W<n> lookup is gone');
  assert.equal(sha256(Buffer.from(reverted, 'utf8')), '6516349502be56969a787dca54e20f74ba23af88849d0a2e37ba43b4d2eec6d6');
  // the module's entry list and lookup, loaded in a vm without the DOM part (everything from "const entries" up to "let dialog")
  const body = src.slice(src.indexOf('const entries=[]'), src.indexOf('let dialog'));
  assert.ok(body.length > 1000 && body.includes('function lookup(s)') && !/\bdocument\./.test(body), 'the pure part was cut out');
  const L = vm.runInContext('(()=>{' + body + '\nreturn {lookup,entries};})()', vm.createContext({}));
  const label = s => { const e = L.lookup(s); return e ? e.label : null; };   // a label is a string, a host primitive
  assert.equal(label('Sim. seed'), 'Seed'); assert.equal(label('Sim. record'), 'Record'); assert.equal(label('Sim. odds'), 'Playoff probability');
  assert.equal(label('SIM. SEED'), 'Seed'); assert.equal(label('  sim. record '), 'Record'); assert.equal(label('Sim. odds:'), 'Playoff probability');
  for (const a of ['sim. seed', 'sim. record', 'sim. odds']) assert.equal(Array.from(L.entries).filter(e => e.aliases.some(x => x.toLowerCase().trim() === a)).length, 1, 'one entry claims ' + a);
  for (const a of ['Seed', 'Seed / place', 'Seed today']) assert.equal(label(a), 'Seed', a);
  for (const a of ['Record', 'Actual record', 'Current record', 'W5 record']) assert.equal(label(a), 'Record', a);
  for (const a of ['Playoff probability', 'Modeled playoff odds', 'Playoff qualification', 'Playoffs', 'Odds']) assert.equal(label(a), 'Playoff probability', a);
  assert.equal(label('Δ'), 'Odds Δ', 'the Δ header keeps its entry');
  for (const a of ['Sim seed', 'Sim. seeds', 'Sim.seed', 'Sim. rank']) assert.equal(L.lookup(a), null, 'no alias for ' + a);
});

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) { console.log('FAILED'); process.exitCode = 1; } else console.log('ALL PASS');
