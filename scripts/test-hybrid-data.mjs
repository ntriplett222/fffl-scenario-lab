// FFFL-03d host test: the pure part of hybrid-data.js (Data & Settings content, exports, disabled controls) against expectations written here from the pinned
// data files (byte copies in scripts/fixtures/week-13/), the original's own updates() and template() run from app.js as a reference, a small fake-DOM run of mount(), plus static checks of the preview files
// (route, PAGE entry, nav item, container classes, Menu button, CSS placement, storage).
// Run from app/:  node scripts/test-hybrid-data.mjs
// Node built-ins only. engine.js, espn-overlay.js, odds-history.js, hybrid-scenario.js and hybrid-data.js are loaded into one vm context with no DOM.
// One PASS line per check; exit code 1 on any failure. Locale-dependent text (toLocaleString of collectedAt) is built with the same call here.
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { resolveTokens } from './css-tokens.mjs';

const app = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = f => fs.readFileSync(path.join(app, f), 'utf8');
const ctx = vm.createContext({});
for (const f of ['number-format.js', 'engine.js', 'espn-overlay.js', 'odds-history.js', 'hybrid-scenario.js', 'hybrid-data.js']) vm.runInContext(read(f), ctx, { filename: f });
const S = ctx.FFFL_HYBRID_SCENARIO, D = ctx.FFFL_HYBRID_DATA;
const readJSON = f => JSON.parse(read('scripts/fixtures/week-13/' + f));
const plain = x => JSON.parse(JSON.stringify(x));   // objects made inside the vm context have another prototype: compare as plain JSON
const clone = plain;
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

// ---------------------------------------------------------------- loading
check('pure part loads with no DOM and exports FFFL_HYBRID_DATA', () => {
  assert.equal(typeof ctx.document, 'undefined');
  assert.equal(typeof D, 'object');
  assert.equal(typeof D.mount, 'undefined', 'the UI part must not exist without a document');
  for (const k of ['model', 'archiveOptionsHtml', 'preferencesHtml', 'updatesHtml', 'viewHtml', 'serialize', 'template', 'snapshotFile', 'templateFile']) assert.equal(typeof D[k], 'function', k);
  assert.equal(typeof D.TEXT, 'object');
  assert.equal(D.NOTE_ID, undefined, 'FFFL-03e: the disabled-controls note is gone'); for (const k of ['mergePacket', 'importSnapshot']) assert.equal(typeof D[k], 'function', k);
});
check('hybrid-data.js without hybrid-scenario.js exports nothing (the preview reports the module as missing)', () => {
  const c2 = vm.createContext({});
  for (const f of ['engine.js', 'hybrid-data.js']) vm.runInContext(read(f), c2, { filename: f });
  assert.equal(typeof c2.FFFL_HYBRID_DATA, 'undefined');
});
const dataSrc = read('hybrid-data.js'), dataCode = code(dataSrc);
check('hybrid-data.js writes no browser storage, names no identity field and mounts no other module; its one fetch is the read-only archive list', () => {
  for (const w of ['localStorage', 'sessionStorage', 'indexedDB', 'document.cookie']) assert.ok(!dataCode.includes(w), w);
  assert.ok(!/localstorage|sessionstorage|indexeddb|document.cookie/i.test(dataCode));
  for (const w of ['owner', 'email', 'swid', 'memberId', 'displayName']) assert.ok(!dataCode.toLowerCase().includes(w.toLowerCase()), w);
  assert.ok(!/front-office\.js|FFFL_FRONT_OFFICE|FFFL_ODDS_TRACKER/.test(dataCode));
  assert.equal((dataCode.match(/fetch\(/g) || []).length, 1, 'one fetch');
  assert.ok(dataCode.includes("fetch('data/history/index.json', { cache: 'no-cache' })"), 'archive list: no ?t= query, revalidated with no-cache');
  assert.ok(!dataCode.includes('?t=') && !dataCode.includes('no-store'), 'no cache-busting query and no no-store');
  assert.ok(!/method\s*:/.test(dataCode), 'no POST or other method');
});

// ---------------------------------------------------------------- wording is the original's (app.js source is the reference)
const appSrc = read('app.js');
const appLines = appSrc.split('\n');
const lineOf = prefix => { const l = appLines.find(x => x.startsWith(prefix)); assert.ok(l, 'app.js line starting ' + prefix); return l; };
check('TEXT: every static string appears verbatim in app.js (:31, :16, :60) and the export wiring matches :61 and :67', () => {
  const T = D.TEXT;
  for (const k of ['prefsTitle', 'archiveLabel', 'archiveAria', 'latest', 'archiveNote', 'updatesTitle', 'publishedA', 'publishedB', 'importData', 'exportData', 'exportTemplate',
    'localNote', 'espnTitle', 'espnCheck', 'espnBlurb', 'oddsAvailable', 'oddsUnavailable', 'assumptionsTitle', 'noProjections', 'modelNoteA', 'modelNoteB']) {
    assert.equal(typeof T[k], 'string', k);
    assert.ok(appSrc.includes(T[k]), 'not in app.js: ' + k);
  }
  assert.ok(appSrc.includes("table(['" + T.assumptionHeads.join("','") + "'],"), 'assumption headers');
  assert.ok(appSrc.includes("'Current score','Live projected finish'") && appSrc.includes("'W'+w+' starter'"), 'ESPN headers');
  assert.ok(appSrc.includes("panel('Preferences & archives',"));
  assert.ok(appSrc.includes('<option value="latest">Latest published</option>') && appSrc.includes('<option value="${esc(e.path)}">${esc(e.label)}</option>'), 'archive options');
  assert.ok(appSrc.includes("case 'exportData':download(data,`season-${data.season}-week-${data.completedWeek}.json`);break;"), 'export name');
  assert.ok(appSrc.includes("case 'exportTemplate':try{download(template(),`week-${data.completedWeek+1}-update.json`)}catch(e){alert(e.message)}break"), 'template name and alert');
  assert.ok(appSrc.includes("JSON.stringify(obj,null,2)+'\\n'") && appSrc.includes("type:'application/json'"), 'download text');
  assert.equal(T.switchNote, undefined, 'FFFL-03e: the switching note is gone'); assert.ok(appSrc.includes("alert('" + T.importRejected + "'+e.message)"), 'import rejected wording');
});

// ---------------------------------------------------------------- independent helpers (own code, not the module's)
const escHtml = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
const decode = s => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
const textOf = html => decode(html.replace(/<[^>]*>/g, ''));   // textContent: tags removed, entities decoded
// UI8b 3: a team-name cell is wrapped as one <span class="ds-team"> (or "ds-team ds-team-focus") holding the whole cell text; the wrapper is taken off so the cell text is compared as before. Any other markup in a cell is kept and compared exactly.
const unTeam = inner => inner.replace(/^<span class="ds-team(?: ds-team-focus)?">([^<]*)<\/span>$/, '$1');
const cellsOf = html => [...html.matchAll(/<(th|td)\b[^>]*>([\s\S]*?)<\/\1>/g)].map(m => decode(unTeam(m[2])));
const one = x => Number(x).toFixed(1);
const dash = v => v == null ? '—' : one(v);
const LOCAL = 'Local imports are validated and affect only this tab. To publish to everyone, commit the validated snapshot to the GitHub repository using the included import script. Refresh restores the published version.';
const MODEL = w => 'Next-week model: 50% historical average + 50% adjusted projection, with historical score deviations resampled independently. Future weeks with ESPN projections use the same 50/50 blend; otherwise historical scores. When live inputs are available, Week ' + w + ' uses ESPN projected finish and remaining-scoring-weight uncertainty; finalized CFP and standings remain unchanged. Exact ties count half a win; identical record and PF use stable ID as a provisional fallback (league secondary tiebreaker unknown). Model estimates are not ESPN odds.';

// What app.js:60 prints, from a plain view { teams, completedWeek, label, overlay, standingsCheck, sourceNotes, projections }: the text and the table cells.
function expectedData(v) {
  let t = 'Data & weekly updates' + 'Published data: ' + v.label + '. Completed week ' + v.completedWeek + '.' + 'Commissioner tools' + 'Preview weekly JSON' + 'Export current snapshot' + 'Export next-week packet template' + LOCAL;   // UI7b 11: the disclosure's summary comes first
  const cells = [];
  if (v.overlay) {
    const ov = v.overlay, ks = Object.keys(ov.projectionWeeks), odds = Object.values(v.standingsCheck).some(x => x.espnPlayoffPct != null);
    t += 'ESPN forecast inputs' + 'Last published check: ' + new Date(ov.collectedAt).toLocaleString() + '. Published forecasts use the finalized scores and current ESPN projections. ' +
      (odds ? 'Available ESPN playoff odds come from the finalized snapshot.' : 'ESPN playoff odds are unavailable for this snapshot.');
    cells.push('Team', ...ks.map(k => 'W' + k + ' starter'), 'Current score', 'Live projected finish');
    for (const tm of v.teams) cells.push(tm.name, ...ks.map(k => one(ov.projectionWeeks[k].teams[tm.id].starter)), dash(ov.liveDiagnostic[tm.id].score), dash(ov.liveDiagnostic[tm.id].projected));
  }
  // the ESPN table sits between its intro and "Input assumptions": split the cells there
  const espnCells = cells.slice();
  t += espnCells.join('') + 'Input assumptions' + ((v.sourceNotes || []).length ? NOTES(v.completedWeek) + v.sourceNotes.join('') : '');   // UI7b 12: the label comes with the list; no notes, no label
  const asm = [];
  if (v.projections) {
    asm.push('Team', 'Starter', 'Adjusted', 'Assumption');
    for (const tm of v.teams) { const x = v.projections.teams[tm.id]; asm.push(tm.name, one(x.starter), one(x.adjusted) === one(x.starter) ? '—' : one(x.adjusted), String(x.note ?? '')); }   // UI7b 10: Adjusted only where it differs
    t += asm.join('');
  } else t += 'No current lineup projections; forecast is historical only.';
  t += MODEL(v.completedWeek + 1);
  return { text: t, cells: [...espnCells, ...asm], espnLen: espnCells.length };
}
const NOTES = w => 'Source notes published with the Week ' + w + ' snapshot:';
// The original's updates() stays the reference for everything UI7b designs 10-12 do not change: take out the "Commissioner tools" and source-notes labels from the text and the
// Adjusted column (index 2 of each assumptions row, which follow the espnLen ESPN cells) from the cells, then compare.
// mapCells(html, fn): the same <th>/<td> cells in the same order as cellsOf; fn(inner, i) returns the new inner HTML of cell i.
const mapCells = (html, fn) => { let i = -1; return html.replace(/(<(th|td)\b[^>]*>)([\s\S]*?)(<\/\2>)/g, (m, open, tag, inner, close) => open + fn(inner, ++i) + close); };
const isAdj = (i, exp) => i >= exp.espnLen && (i - exp.espnLen) % 4 === 2;
const maskAdj = (html, exp) => mapCells(html, (inner, i) => isAdj(i, exp) ? '#' : inner);   // the Adjusted cells (text and cells alike) are the only thing UI7b 10 changes
function sameAsOriginal(mine, orig, exp, completedWeek) {
  const noAdj = cells => cells.filter((c, i) => !isAdj(i, exp));
  assert.equal(textOf(maskAdj(mine, exp)).replace('Commissioner tools', '').replace(NOTES(completedWeek), ''), textOf(maskAdj(orig, exp)));
  assert.deepStrictEqual(noAdj(cellsOf(mine)), noAdj(cellsOf(orig)));
}
// The original's own code: app.js lines 2, 3, 7 (helpers) and 60 (updates), and 63 (template), run in a vm with `data` and `source` set.
function originalUpdates(data, source) {
  const o = vm.createContext({ __d: data, __s: source });
  const src = [lineOf('const E=globalThis.FFFL,O='), lineOf('let data,base,'), lineOf('const team=id=>data.teams.find'), lineOf('function updates(){'), 'data=__d;source=__s;updates();'].join('\n');
  return vm.runInContext(src, o);
}
function originalTemplate(d) {
  const o = vm.createContext({ data: d });
  return vm.runInContext(lineOf('function template(){') + '\ntemplate();', o);
}
const viewOf = (d, label) => ({ teams: d.teams, completedWeek: d.completedWeek, label, overlay: d.espnOverlay, standingsCheck: d.standingsCheck, sourceNotes: d.sourceNotes, projections: d.projections });

// ---------------------------------------------------------------- input (app.js:15 refresh) and the pinned expectations
const snapshot = readJSON('season-2026.json'), espn = readJSON('espn-current.json'), entries = readJSON('history/index.json');
const input = S.buildInput(clone(snapshot), { json: clone(espn) });
const data = input.data;
check('input: snapshot validated, ESPN overlay applied with the original label', () => {
  assert.equal(input.label, 'ESPN-integrated forecast');
  assert.ok(data.espnOverlay, 'overlay missing');
});
const nextWeek = String(snapshot.completedWeek + 1);
const pinnedView = {
  teams: snapshot.teams, completedWeek: snapshot.completedWeek, label: 'ESPN-integrated forecast', overlay: espn, standingsCheck: snapshot.standingsCheck,
  sourceNotes: snapshot.sourceNotes, projections: espn.projectionWeeks[nextWeek] ?? snapshot.projections ?? null
};
check('published-data line and model values on the pinned input', () => {
  const m = D.model(data, input.label);
  assert.equal(m.published, 'Published data: ESPN-integrated forecast. Completed week 13.');
  assert.equal(m.modelNote, MODEL(14));
  assert.deepStrictEqual(plain(m.notes), snapshot.sourceNotes);
  assert.equal(m.espn.intro, 'Last published check: ' + new Date(espn.collectedAt).toLocaleString() + '. Published forecasts use the finalized scores and current ESPN projections. ESPN playoff odds are unavailable for this snapshot.');
});
check('ESPN forecast inputs table: headers, all 12 teams, every column, from data/espn-current.json', () => {
  const m = D.model(data, input.label), ks = Object.keys(espn.projectionWeeks);
  assert.deepStrictEqual(plain(m.espn.heads), ['Team', ...ks.map(k => 'W' + k + ' starter'), 'Current score', 'Live projected finish']);
  assert.ok(m.espn.heads.includes('W14 starter'));
  assert.equal(m.espn.rows.length, 12);
  const want = snapshot.teams.map(t => [t.name, ...ks.map(k => one(espn.projectionWeeks[k].teams[t.id].starter)), dash(espn.liveDiagnostic[t.id].score), dash(espn.liveDiagnostic[t.id].projected)]);
  assert.deepStrictEqual(plain(m.espn.rows), want);
});
check('input assumptions: the sourceNotes and the per-team starter / adjusted / assumption table from the overlay week', () => {
  const m = D.model(data, input.label), p = espn.projectionWeeks[nextWeek];
  assert.deepStrictEqual(plain(m.assumptions.heads), ['Team', 'Starter', 'Adjusted', 'Assumption']);
  assert.deepStrictEqual(plain(m.assumptions.rows), snapshot.teams.map(t => [t.name, one(p.teams[t.id].starter), one(p.teams[t.id].adjusted) === one(p.teams[t.id].starter) ? '—' : one(p.teams[t.id].adjusted), p.teams[t.id].note]));
});
check('rendered text and table cells of the Data & weekly updates panel equal the independent expectation and the original updates()', () => {
  const mine = D.updatesHtml(data, input.label), exp = expectedData(pinnedView);
  assert.equal(textOf(mine), exp.text);
  assert.deepStrictEqual(cellsOf(mine), exp.cells);
  sameAsOriginal(mine, originalUpdates(data, input.label), exp, data.completedWeek);   // UI7b: was the full text and cell equality with the original
});
check('sameAsOriginal still fails when anything but the Adjusted column, the "Commissioner tools" label and the source-notes label differs from the original', () => {
  const mine = D.updatesHtml(data, input.label), orig = originalUpdates(data, input.label), exp = expectedData(pinnedView);
  sameAsOriginal(mine, orig, exp, data.completedWeek);   // the real pair passes
  const starter = mapCells(mine, (inner, i) => i === exp.espnLen + 5 ? inner + '9' : inner);   // first team's Starter cell
  const note = mine.replace('Next-week model', 'Next-week modal');
  assert.notEqual(starter, mine); assert.notEqual(note, mine);
  assert.throws(() => sameAsOriginal(starter, orig, exp, data.completedWeek), 'a changed Starter value must fail');
  assert.throws(() => sameAsOriginal(note, orig, exp, data.completedWeek), 'a changed word of the model note must fail');
});
check('Preferences & archives panel: heading, label, options (Latest published plus data/history/index.json) and note', () => {
  const html = D.preferencesHtml(entries);
  assert.equal(textOf(html), 'Preferences & archives' + 'Finalized weekly archive ' + 'Latest published' + entries.map(e => e.label).join('') +
    'Weekly archives show finalized snapshots. Playoff Trends and Seeding use the separately recorded poll history.');
  const opts = [...html.matchAll(/<option value="([^"]*)">([^<]*)<\/option>/g)].map(m => [decode(m[1]), decode(m[2])]);
  assert.deepStrictEqual(opts, [['latest', 'Latest published'], ...entries.map(e => [e.path, e.label])]);
  assert.ok(html.includes('aria-label="Snapshot history"'));
  const odd = [{ path: 'a"b.json', label: '<After> & "x"' }, { path: 'week-1.json', label: 'W1' }];
  assert.equal(D.archiveOptionsHtml(odd), '<option value="latest">Latest published</option>' + odd.map(e => '<option value="' + escHtml(e.path) + '">' + escHtml(e.label) + '</option>').join(''));
  for (const bad of [null, undefined, {}, 'x', 5]) assert.equal(D.archiveOptionsHtml(bad), '<option value="latest">Latest published</option>');
});

// ---------------------------------------------------------------- crafted inputs
function crafted(fn) { const d = clone(data); fn(d); return d; }
const ids = snapshot.teams.map(t => t.id);
const cases = {
  'no overlay: no ESPN section, assumptions from the snapshot': crafted(d => { delete d.espnOverlay; }),
  'no projections and no sourceNotes: the empty wording': crafted(d => { delete d.espnOverlay; d.projections = null; delete d.sourceNotes; }),
  'missing scores show a dash; ESPN odds available': crafted(d => {
    d.espnOverlay.liveDiagnostic[ids[0]].score = null; d.espnOverlay.liveDiagnostic[ids[0]].projected = null; d.espnOverlay.liveDiagnostic[ids[1]].score = null;
    d.standingsCheck[ids[2]].espnPlayoffPct = 55;
  }),
  'two projection weeks give two starter columns and a later completed week moves the model note': crafted(d => {
    d.espnOverlay.projectionWeeks['15'] = clone(d.espnOverlay.projectionWeeks['14']); d.espnOverlay.projectionWeeks['15'].week = 15; d.completedWeek = 7;
  }),
  'markup in names, notes and the label is escaped': crafted(d => {
    d.teams[0].name = 'A <b>&"x\''; d.projections.teams[ids[0]].note = '<script>x</script> & y'; d.sourceNotes = ['n1 <i>', 'n2 & "q"'];
  })
};
for (const [name, d] of Object.entries(cases)) {
  check('crafted: ' + name, () => {
    const label = name.startsWith('markup') ? '<i>lab</i> & "x"' : 'Published snapshot';
    const mine = D.updatesHtml(d, label), exp = expectedData(viewOf(d, label));
    assert.equal(textOf(mine), exp.text);
    assert.deepStrictEqual(cellsOf(mine), exp.cells);
    sameAsOriginal(mine, originalUpdates(d, label), exp, d.completedWeek);   // UI7b: was the full text and cell equality with the original
    if (name.startsWith('no overlay')) assert.ok(!mine.includes('ESPN forecast inputs'));
    if (name.startsWith('no projections')) assert.ok(mine.includes('<p>No current lineup projections; forecast is historical only.</p>') && !mine.includes('Assumption'));
    if (name.startsWith('missing')) assert.ok(cellsOf(mine).includes('—') && mine.includes('Available ESPN playoff odds come from the finalized snapshot.'));
    if (name.startsWith('markup')) {
      for (const raw of ['<b>', '<script>', '<i>lab', '<i></p>']) assert.ok(!mine.includes(raw), 'unescaped ' + raw);
      assert.ok(mine.includes('&lt;script&gt;x&lt;/script&gt; &amp; y') && mine.includes('Published data: &lt;i&gt;lab&lt;/i&gt; &amp; &quot;x&quot;.'));
    }
  });
}

// ---------------------------------------------------------------- disabled controls and the working exports' markup
check('controls (FFFL-03e): archive select, Preview weekly JSON and both Export buttons are enabled and no note describes them; exactly three buttons; the select shows the archive the input came from', () => {
  const html = D.viewHtml(input, entries);
  assert.equal((html.match(/<select\b/g) || []).length, 1);
  assert.ok(/<select id="archive"[^>]*>/.test(html) && !/<select id="archive"[^>]*\sdisabled/.test(html), 'select enabled');
  const buttons = [...html.matchAll(/<button\b[^>]*>/g)].map(m => m[0]);
  assert.equal(buttons.length, 3);
  const by = id => buttons.find(b => b.includes(`id="${id}"`));
  assert.ok(!/\sdisabled/.test(by('importData')) && !/\sdisabled/.test(by('exportData')) && !/\sdisabled/.test(by('exportTemplate')), 'all three enabled');
  assert.ok(html.includes('<button type="button" id="exportData">Export current snapshot</button><button type="button" id="exportTemplate">Export next-week packet template</button>'));
  assert.ok(!html.includes('aria-describedby') && !html.includes('updates-note'), 'no note is referenced');
  assert.ok(!by('importData').includes('class="primary"'), 'UI7b 11: Preview weekly JSON is a normal button');   // was: includes class="primary"
  assert.ok(!/<option[^>]*selected/.test(html), 'Latest published is the default');
  const withArchive = D.viewHtml({ data, label: 'Historical published snapshot', archive: entries[0].path }, entries);
  assert.ok(withArchive.includes(`<option value="${entries[0].path}" selected>${entries[0].label}</option>`), 'the archive the input came from is selected');
  assert.equal((withArchive.match(/ selected>/g) || []).length, 1);
});

// ---------------------------------------------------------------- exports equal the original's
check('Export current snapshot: file name and JSON text equal the original (JSON.stringify(data,null,2) + newline)', () => {
  const f = D.snapshotFile(data);
  assert.equal(f.name, 'season-2026-week-13.json');
  assert.equal(f.text, JSON.stringify(data, null, 2) + '\n');
  assert.ok(f.text.endsWith('}\n'));
  assert.equal(D.serialize({ a: [1] }), '{\n  "a": [\n    1\n  ]\n}\n');
});
check('Export next-week packet template: equals the original template() on the pinned data, on week 12 (projections object) and at the last week (error)', () => {
  for (const [label, d] of [['pinned (week 13 of 14)', data], ['week 12', crafted(x => { x.completedWeek = 12; })]]) {
    const want = originalTemplate(d), got = D.template(d);
    assert.deepStrictEqual(plain(got), plain(want), label);
    const f = D.templateFile(d);
    assert.equal(f.text, JSON.stringify(want, null, 2) + '\n', label);
    assert.equal(f.name, 'week-' + (d.completedWeek + 1) + '-update.json', label);
    assert.deepStrictEqual(Object.keys(got), ['schemaVersion', 'season', 'baseCompletedWeek', 'completedWeek', 'asOf', 'games', 'standingsCheck', 'projections', 'sourceNotes'], 'key order');
  }
  assert.equal(D.template(data).projections, null, 'week 14 is the last: no projections');
  assert.equal(D.template(crafted(x => { x.completedWeek = 12; })).projections.week, 14);
  const last = crafted(x => { x.completedWeek = x.regularSeasonWeeks; });
  assert.throws(() => originalTemplate(last), /Regular season complete/);
  assert.throws(() => D.template(last), /Regular season complete/);
  assert.throws(() => D.templateFile(last), /Regular season complete/);
});

// ---------------------------------------------------------------- mount() on a fake DOM (click handlers, archive list, messages)
function fakeBrowser(listJson) {
  const log = { downloads: [], blobs: [], revoked: [], alerts: [], fetches: [], fetchOpts: [], timers: [] };
  const makeEl = tag => ({ tag, children: [], className: '', textContent: '', appendChild(c) { this.children.push(c); return c; }, click() { log.downloads.push({ href: this.href, download: this.download }); } });
  class FakeBlob { constructor(parts, o) { this.text = parts.join(''); this.type = o && o.type; } }
  const sel = { innerHTML: '' };
  let handler = null;
  const C = {
    innerHTML: '', shown: null,
    addEventListener(type, fn) { if (type === 'click') handler = fn; },
    contains() { return true; },
    querySelector(q) { return q === '#archive' && C.innerHTML.includes('id="archive"') ? sel : null; },
    replaceChildren(node) { C.shown = node; }
  };
  const c2 = vm.createContext({
    document: { createElement: makeEl }, Blob: FakeBlob,
    URL: { createObjectURL(b) { log.blobs.push(b); return 'blob:' + log.blobs.length; }, revokeObjectURL(u) { log.revoked.push(u); } },
    alert: m => log.alerts.push(m), setTimeout: fn => { log.timers.push(fn); },
    fetch: (url, o) => { log.fetches.push(url); log.fetchOpts.push(o); return Promise.resolve({ ok: true, json: () => Promise.resolve(listJson) }); }
  });
  for (const f of ['number-format.js', 'hybrid-scenario.js', 'hybrid-data.js']) vm.runInContext(read(f), c2, { filename: f });
  const click = b => handler({ target: { closest: () => b } });
  return { log, C, sel, click, mod: c2.FFFL_HYBRID_DATA };
}
const tick = () => new Promise(r => setTimeout(r, 0));
await checkAsync('mount (FFFL-03e): open renders once, reads the archive list once, fills the select; Export buttons download the original files; Preview weekly JSON opens a file chooser; the archive choice and the parsed file go to the callbacks; disabled controls do nothing', async () => {
  const b = fakeBrowser(entries), inp = { data, label: input.label }, archived = [], imported = [];
  assert.equal(typeof b.mod.mount, 'function');
  const view = b.mod.mount({ container: b.C, getInput: () => inp, onArchive: v => { archived.push(v); }, onImport: x => { imported.push(x); } });
  view.open();
  assert.equal(b.C.innerHTML, D.viewHtml(inp, null));
  await tick();
  assert.equal(b.log.fetches.length, 1);
  assert.equal(b.log.fetches[0], 'data/history/index.json', 'fetched without a ?t= query');
  assert.equal(b.log.fetchOpts[0].cache, 'no-cache', 'revalidated with cache no-cache');
  assert.equal(b.sel.innerHTML, D.archiveOptionsHtml(entries));
  view.open();
  await tick();
  assert.equal(b.log.fetches.length, 1, 'the list is read once');
  b.click({ id: 'exportData', disabled: false });
  assert.deepStrictEqual(b.log.downloads[0], { href: 'blob:1', download: 'season-2026-week-13.json' });
  assert.equal(b.log.blobs[0].text, JSON.stringify(data, null, 2) + '\n');
  assert.equal(b.log.blobs[0].type, 'application/json');
  b.click({ id: 'exportTemplate', disabled: false });
  assert.deepStrictEqual(b.log.downloads[1], { href: 'blob:2', download: 'week-14-update.json' });
  assert.equal(b.log.blobs[1].text, JSON.stringify(originalTemplate(data), null, 2) + '\n');
  assert.equal(b.log.timers.length, 2, 'URLs are revoked later');
  b.click({ id: 'importData', disabled: true }); b.click({ id: 'exportData', disabled: true }); b.click({ id: 'archive', disabled: false }); b.click(null);
  assert.equal(b.log.downloads.length, 2, 'nothing else downloads');
  b.click({ id: 'importData', disabled: false });
  assert.equal(b.log.downloads.length, 3, 'the enabled button opens the file chooser (the fake element logs its click)');
  assert.deepStrictEqual(b.log.downloads[2], { href: undefined, download: undefined });
  await view.chooseArchive('week-12.json'); await view.chooseArchive('latest');
  assert.deepStrictEqual(archived, ['week-12.json', 'latest']);
  view.importText(JSON.stringify({ schemaVersion: 1, probe: true }));
  assert.deepStrictEqual(plain(imported), [{ schemaVersion: 1, probe: true }]);
  assert.deepStrictEqual(b.log.alerts, []);
  view.importText('not json');
  assert.equal(b.log.alerts.length, 1);
  assert.ok(b.log.alerts[0].startsWith('Import rejected: '), b.log.alerts[0]);
  assert.equal(imported.length, 1, 'a file that does not parse reaches no callback');
  const bad = fakeBrowser(entries), thrown = bad.mod.mount({ container: bad.C, getInput: () => inp, onArchive: async () => { throw new Error('Archive unavailable'); }, onImport: () => { throw new Error('Incorrect game count'); } });
  thrown.open();
  await thrown.chooseArchive('week-1.json');
  thrown.importText('{}');
  assert.deepStrictEqual(bad.log.alerts, ['Archive unavailable', 'Import rejected: Incorrect game count']);
});
await checkAsync('mount: the template button alerts the original message at the last regular-season week and downloads nothing; no input shows the message', async () => {
  const b = fakeBrowser([]), last = { data: crafted(x => { x.completedWeek = x.regularSeasonWeeks; }), label: 'x' };
  b.mod.mount({ container: b.C, getInput: () => last }).open();
  b.click({ id: 'exportTemplate', disabled: false });
  assert.deepStrictEqual(b.log.alerts, ['Regular season complete']);
  assert.equal(b.log.downloads.length, 0);
  b.click({ id: 'exportData', disabled: false });
  assert.equal(b.log.downloads[0].download, 'season-2026-week-14.json');
  const n2 = fakeBrowser([]);
  n2.mod.mount({ container: n2.C, getInput: () => null }).open();
  assert.equal(n2.C.shown.children[0].textContent, D.TEXT.noInput);
  const failing = fakeBrowser([]);
  failing.mod.mount({ container: failing.C, getInput: () => ({ data: { espnOverlay: {} }, label: 'x' }) }).open();
  assert.ok(failing.C.shown.children[0].textContent.startsWith('The Data & Settings view could not be built: '));
});

// ---------------------------------------------------------------- static checks of the preview files
const html = read('index.html'), js = read('hybrid-preview.js'), css = resolveTokens(read('hybrid-preview.css'));
check('Data & Settings page (FFFL-03e, UI2 page header): h1, no "View in original app" link (FFFL-UI10b), no Back to Home, no Refresh and no switching note in the wrapper, the container, inside #ported-page; Refresh is in the header', () => {
  assert.ok(html.includes('<div id="page-updates" class="ported-view hidden">'));
  assert.ok(html.includes('<h1 class="pv-title">Data &amp; Settings</h1>'));
  assert.ok(!html.includes('href="classic.html#updates"'), 'FFFL-UI10b: no original-app link');
  assert.ok(html.includes('<div id="updates" class="ported-body view">'));
  const iPage = html.indexOf('<div id="page-updates"'), iBox = html.indexOf('<div id="updates"'), page = html.slice(iPage, iBox);
  assert.ok(!page.includes('Back to Home') && !page.includes('in the original app'), 'UI2: the Back to Home and Open-in-the-original-app pair is gone (FFFL-UI10b: and the page-header link too)');
  assert.ok(!page.includes('Refresh') && !page.includes('<button') && !page.includes('updates-note') && !page.includes('Switching snapshots'), 'no Refresh button and no note in the wrapper');
  assert.ok(!html.includes('updates-refresh') && !html.includes('Switching snapshots is available'), 'the disabled Refresh and the note are gone from the page');
  const header = html.slice(html.indexOf('<header'), html.indexOf('</header>'));
  assert.ok(header.includes('<button type="button" id="refresh" title="Refresh published data">Refresh</button>'), 'Refresh in the header tools');
  assert.ok(header.indexOf('data-width="wide"') < header.indexOf('id="refresh"') && header.indexOf('id="refresh"') < header.indexOf('id="nav-toggle"'), 'after the Display popover (Standard and Wide), before the Menu button');
  assert.equal((html.match(/id="refresh"/g) || []).length, 1);
  assert.ok(iPage > html.indexOf('<section id="ported-page"') && iPage < html.indexOf('<section id="fo-page"'), 'inside #ported-page');
});
check('nav: Data item replaces Archive & Data; the Playoffs item covers four views (UI2); the aria-label adds Data & Settings and no longer names the original app (UI2: no Original app item); the header comment lists it', () => {
  assert.ok(html.includes('<a href="index.html#updates" id="nav-updates" data-views="updates">Data</a>'));
  assert.ok(!html.includes('Archive &amp; Data') && !html.includes('>Archive'));
  assert.ok(html.includes('<a href="index.html#overview" id="nav-overview" data-views="overview trends seeding impact postseason">Playoffs</a>'));
  assert.ok(!html.includes('id="nav-trends"') && html.includes('<a class="button" id="sub-trends" data-view="trends" href="index.html#trends">Playoff Trends</a>'), 'UI2: Trends is a Playoffs chip, not a nav item');
  const label = decode(html.match(/<nav class="shell-nav" aria-label="([^"]*)"/)[1]);
  assert.ok(label.includes('Data & Settings') && !/original app/i.test(label));
  assert.ok(html.slice(0, html.indexOf('<html')).includes('Data & Settings'));
});
check('route, PAGE entry, link table and Home button in hybrid-preview.js; mountData in both mount paths', () => {
  assert.ok(/\bupdates: 'updates'/.test(js), 'ROUTES');
  assert.ok(js.includes("updates: { title: 'Data & Settings · FFFL Scenario Lab', skip: 'Skip to Data & Settings content', target: 'ported-page', label: 'Data & Settings content' }"), 'PAGE');
  assert.ok(js.includes("data: 'index.html#updates'") && !js.includes("data: 'classic.html#updates'"), 'L.data');
  assert.ok(js.includes("a('Data & Settings', L.data, 'button')") && !js.includes('Archive & Data in the original app'), 'Home button');
  assert.ok(js.includes("var UPDATES = ['updates']") && js.includes('UPDATES.indexOf(v) >= 0') && js.includes('PORTED.concat(LEAGUE, WATCH, MANAGERS, IMPACT, UPDATES)'), 'view lists');
  assert.equal((js.match(/mountData\(\)/g) || []).length, 3, 'definition and the two mount paths');
  assert.ok(js.indexOf('mountImpact();') < js.indexOf('mountData();'));
  assert.ok(js.includes('FFFL_HYBRID_DATA') && js.includes('dataView.open()'));
});
check('script order: scenario < league < managers < impact < data < metric-help < preview', () => {
  const at = f => html.indexOf('<script src="' + f + '">');
  const o = ['hybrid-scenario.js', 'hybrid-league.js', 'hybrid-managers.js', 'hybrid-impact.js', 'hybrid-data.js', 'metric-help.js', 'hybrid-preview.js'].map(at);
  assert.ok(o[0] > 0 && o.every((x, i) => i === 0 || x > o[i - 1]), 'script order ' + o);
});
check('metric help: exactly the eleven containers carry class "ported-body view"', () => {
  for (const id of ['scenario', 'team', 'schedule', 'rooting', 'overview', 'standings', 'rankings', 'results', 'managers', 'impact', 'updates']) assert.ok(html.includes(`<div id="${id}" class="ported-body view">`), id);
  const all = [...html.matchAll(/class="(ported-body[^"]*)"/g)].map(m => m[1]);
  assert.equal(all.length, 11);
  assert.ok(all.every(c => c === 'ported-body view'));
});
check('Menu button: markup (type, aria-expanded, aria-controls to the nav id), the nav opening tag, and the scripted open, close, Escape and link handling', () => {
  const btn = html.match(/<button type="button"[^>]*id="nav-toggle"[^>]*>Menu<\/button>/);
  assert.ok(btn, 'button');
  assert.ok(/aria-expanded="false"/.test(btn[0]));
  const ctl = btn[0].match(/aria-controls="([^"]*)"/)[1];
  const nav = html.match(/<nav class="shell-nav" aria-label="[^"]*"[^>]*>/)[0];
  assert.ok(nav.startsWith('<nav class="shell-nav" aria-label="') && nav.includes(`id="${ctl}"`), 'aria-controls points at the nav id');
  assert.ok(html.indexOf(btn[0]) < html.indexOf('<nav class="shell-nav"') && html.indexOf(btn[0]) > html.indexOf('<header'), 'button precedes the nav in the header');
  assert.ok(js.includes("document.body.classList.add('nav-js')") && js.includes("btn.setAttribute('aria-expanded', String(open))") && js.includes("nav.classList.toggle('open', open)"));
  assert.ok(js.includes("e.key !== 'Escape'") && js.includes('btn.focus()'), 'Escape returns focus');
  assert.ok(js.includes("e.target.closest('a')") && js.includes('setOpen(false)'), 'a link closes it');
  assert.ok(js.includes('wireNav();'));
  assert.ok(css.includes('@media(max-width:1279px)') && /\.nav-toggle\{display:none/.test(css), 'hidden from 1280px');
  assert.ok(/\.nav-js \.shell-nav:not\(\.open\)\{display:none\}/.test(css) && /\.nav-js \.nav-toggle\{display:inline-block\}/.test(css));
});
check('Menu focus (regression): following a nav link or a hash change closes the Menu and moves focus from the nav to the button when it is shown; at 1280px and wider nothing moves', () => {
  const body = js.slice(js.indexOf('function wireNav()'), js.indexOf('// Mount the existing tracker once'));
  assert.ok(body.startsWith('function wireNav()') && body.length > 200, 'wireNav body found');
  const helper = body.match(/function closeFollowed\(\) \{([\s\S]*?)\n    \}/), later = body.match(/function focusMenuIfPending\(\) \{([\s\S]*?)\n    \}/);
  assert.ok(helper && later, 'closeFollowed and focusMenuIfPending helpers');
  const h = helper[1], f = later[1];
  const iInside = h.indexOf('nav.contains(document.activeElement)'), iClose = h.indexOf('setOpen(false)'), iFlag = h.indexOf('pendingFocus = true');
  assert.ok(iInside >= 0 && iClose > iInside && iFlag > iClose, 'focus is read before the nav is hidden, then a pending flag is set');
  assert.ok(/if \(inside && btn\.offsetParent !== null\) \{ pendingFocus = true; setTimeout\(focusMenuIfPending, 0\); \}/.test(h), 'only when focus was inside the nav and the button is shown (below 1280px); setTimeout(0) fallback');
  assert.ok(!h.includes('btn.focus()'), 'the fragment navigation clears focus in the same tick: closeFollowed must not focus at once');
  assert.ok(f.includes('if (!pendingFocus) return;') && f.includes('pendingFocus = false;') && /if \(btn\.offsetParent !== null\) btn\.focus\(\)/.test(f), 'whichever of hashchange and the timer runs first focuses the button once, and only while it is shown');
  assert.ok(f.indexOf('pendingFocus = false;') < f.indexOf('btn.focus()'), 'the flag is cleared before focusing');
  const linkLine = body.split('\n').find(l => l.includes("nav.addEventListener('click'")), hashLine = body.split('\n').find(l => l.includes("addEventListener('hashchange'"));
  assert.ok(linkLine && linkLine.includes('closeFollowed()') && !linkLine.includes('setOpen(false)'), 'link click path');
  assert.ok(hashLine && hashLine.includes('closeFollowed(); focusMenuIfPending();') && !hashLine.includes('setOpen(false)'), 'hashchange path focuses the button after the navigation');
  const wideLine = body.split('\n').find(l => l.includes('onWide = function'));
  assert.ok(wideLine && wideLine.includes('setOpen(false)') && !wideLine.includes('focus') && !wideLine.includes('closeFollowed') && !wideLine.includes('pendingFocus'), 'widening to 1280px moves no focus');
  assert.equal((body.match(/btn\.focus\(\)/g) || []).length, 2, 'only the helper and Escape move focus');
  assert.ok(/e\.key !== 'Escape'[\s\S]*?setOpen\(false\);\s*btn\.focus\(\);/.test(body), 'Escape still returns focus to the button');
});
check('Data label (regression): the #updates label stays inline as in the original, so its text keeps the space before the select', () => {
  const block = css.slice(css.indexOf('FFFL-03d'), css.indexOf('FFFL-03c'));
  for (const m of block.matchAll(/#updates[^{}]*label[^{}]*\{([^}]*)\}/g)) assert.ok(!/display\s*:\s*(inline-)?flex|flex-wrap|align-items|gap\s*:/.test(m[1]), 'label rule must not use flex: ' + m[0]);
  assert.ok(!/#updates \.controls label\{[^}]*flex/.test(css), 'no flex label rule');
});
check('metric help classes (regression): inside the ported containers hybrid-preview.js adds metric to .pv-metric and chip to .pv-chip from a MutationObserver callback, without deferral', () => {
  const fn = code(js.slice(js.indexOf('function wireMetricClasses()'), js.indexOf('// Mount the existing tracker once')));
  assert.ok(fn.startsWith('function wireMetricClasses()'), 'function found');
  assert.ok(fn.includes("var host = $('ported-page')"), 'watches #ported-page (not Home)');
  assert.ok(fn.includes(".querySelectorAll('.ported-body .pv-metric:not(.metric)')") && fn.includes("n.classList.add('metric')"), 'metric');
  assert.ok(fn.includes(".querySelectorAll('.ported-body .pv-chip:not(.chip)')") && fn.includes("n.classList.add('chip')"), 'chip');
  assert.ok(fn.includes('new MutationObserver(mark).observe(host, { childList: true, subtree: true })'), 'observer callback is the marking function, childList and subtree only');
  assert.ok(!/attributes\s*:/.test(fn), 'attribute changes are not observed (no loop)');
  assert.ok(!/requestAnimationFrame|setTimeout|Promise|queueMicrotask/.test(fn), 'no deferral: the classes are in place before the metric-help frame');
  assert.equal((fn.match(/\bmark\(\);/g) || []).length, 1, 'marked once at mount');
  assert.ok(/\n\s*wireMetricClasses\(\);/.test(js), 'called from init');
});
check('Data layout (UI7b 9; was the original two-column grid and its one-column rule at 760px): one full-width column scoped to #updates, before the Live impact block', () => {
  const iNew = css.indexOf('FFFL-03d'), iImpact = css.indexOf('FFFL-03c');
  const iGrid = css.indexOf('#updates{display:grid;grid-template-columns:minmax(0,1fr);gap:14px;align-items:start}');
  const iPanel = css.indexOf('#updates>.panel.hybrid-card{min-width:0;margin:0}');
  assert.ok(iNew > 0 && iGrid > iNew && iPanel > iGrid && iImpact > iPanel, 'present, in this order, before FFFL-03c');
  assert.ok(!css.includes('#updates{display:grid;grid-template-columns:repeat(2'), 'no two-column grid');
});
check('storage: hybrid-preview.js keeps its two keys and writes only them plus the UI4a table key family (fffl-table-v1:)', () => {
  assert.equal((js.match(/localStorage\.setItem/g) || []).length, 3);
  assert.equal((js.match(/'fffl-/g) || []).length, 3);
  assert.deepStrictEqual([...new Set([...js.matchAll(/'(fffl-[a-z0-9-]+)'/g)].map(x => x[1]))].sort(), ['fffl-hybrid-preview-v1', 'fffl-portal-v1']);
});
check('CSS: the new block sits before the Live impact block, its comment names neither FFFL-03c nor FFFL-04b, every rule is scoped and none sets text-transform', () => {
  const iNew = css.indexOf('FFFL-03d'), iImpact = css.indexOf('FFFL-03c');
  assert.ok(iNew > 0 && iImpact > iNew, 'new block before the FFFL-03c block');
  const iEnd = css.indexOf('*/', iNew), comment = css.slice(iNew, iEnd);
  assert.ok(!comment.includes('FFFL-03c') && !comment.includes('FFFL-04b'));
  const block = css.slice(iEnd + 2, css.lastIndexOf('/*', iImpact)).replace(/@media[^{]*\{/g, '');
  assert.ok(!block.includes('text-transform'));
  const rules = [...block.matchAll(/([^{}]+)\{[^}]*\}/g)].map(x => x[1].trim()).filter(Boolean);
  assert.ok(rules.length >= 8);
  for (const r of rules) for (const sel of r.split(',')) assert.ok(/#page-updates|#updates|\.nav-toggle|\.nav-js/.test(sel), 'scoped: ' + sel.trim());
  assert.equal(css.indexOf('FFFL-03c'), css.lastIndexOf('FFFL-03c'), 'one FFFL-03c marker');
});

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) { console.log('FAILED'); process.exitCode = 1; } else console.log('ALL PASS');
