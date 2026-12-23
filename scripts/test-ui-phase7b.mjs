// FFFL-UI7b host test: UI handoff Phase 7, part b. Teams and League designs 1-8 first; Data & Settings designs 9-13 in the section at the end of this file (step 2b).
//   1 seed chart: the % label rides the top of its own bar, none under 1%, the place number under the bar;   2 Schedule & paths: If WIN teal, If LOSS red, a win-chance bar with a text equivalent;
//   3 Rooting guide: a bar per row sized by impact / largest impact;   4 Jerk Role: matchups first, the rule as one muted line under them, "percentage points" in the card and in the help;
//   5 Standings: a Division column after Team;   6 Power rankings: "Since W<n>" headers that keep their "?" help, and the labelled archive note;
//   7 Results: 3/2/1 cards per row, winner bold / loser muted / tie neither, margin, one-decimal scores, unplayed weeks without a result, Previous/Next week buttons;   8 Managers search: the select look.
// The real source of hybrid-league.js (models, and the UI part from the table helpers through the events) and of renderTeamViews in hybrid-scenario.js runs in a vm on stand-in helpers; hybrid-preview.css and
// metric-help.js are read as text (metric-help.js's own lookup() runs in a vm). Run from app/:  node scripts/test-ui-phase7b.mjs
// Node built-ins only. One PASS line per check; exit code 1 on any failure. What needs a browser (bar and label positions, the column counts at 1100/600 px, the real look of the search box) is left to the operator.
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
const plain = x => JSON.parse(JSON.stringify(x));   // objects made inside the vm context have another Object.prototype
const slice = (src, a, b) => { const i = src.indexOf(a); assert.ok(i >= 0, 'found ' + a); const j = src.indexOf(b, i + a.length); assert.ok(j > i, 'found ' + b); return src.slice(i, j); };

// ---------------------------------------------------------------- loading: the same vm context the League tests use (no DOM), plus the source texts
const ctx = vm.createContext({});
for (const f of ['number-format.js', 'engine.js', 'espn-overlay.js', 'odds-history.js', 'hybrid-scenario.js', 'hybrid-league.js', 'hybrid-data.js']) vm.runInContext(read(f), ctx, { filename: f });
const E = ctx.FFFL, H = ctx.FFFL_HYBRID_SCENARIO, L = ctx.FFFL_HYBRID_LEAGUE, D = ctx.FFFL_HYBRID_DATA;
const snapshot = JSON.parse(read('scripts/fixtures/week-13/season-2026.json')), espn = JSON.parse(read('scripts/fixtures/week-13/espn-current.json'));
const data = H.buildInput(snapshot, { json: espn }).data;
const scenSrc = read('hybrid-scenario.js'), leagueSrc = read('hybrid-league.js'), css = resolveTokens(read('hybrid-preview.css')), helpSrc = read('metric-help.js');
const rawOld = JSON.parse(read('scripts/fixtures/week-13/history/week-12.json'));

// ---------------------------------------------------------------- Teams: renderTeamViews on stand-in helpers
const TV_SRC = slice(scenSrc, '    // ---- team views (app.js:49) ----', '    // ---- What-If (app.js:50');
const mkTeam = vm.runInContext('(function(C,S,opts,keepFocus,teamModel,name,rec,n,ch,cx,count,simNote,note,scheduleNote,rootingNote,spoilerNote,esc,seedsLabel,metric,panel,link,oppOf){' + TV_SRC + '\nreturn renderTeamViews;})', ctx, { filename: 'hybrid-scenario.js (team views slice)' });
const metricH = (a, b) => `<div class="pv-metric"><b>${a}</b><span>${b}</span></div>`;
const panelH = (title, body, sub = '') => `<section class="panel hybrid-card pv-panel"><h2 class="ribbon">${title}</h2>${sub ? `<p>${sub}</p>` : ''}${body}</section>`;
const linkH = id => `<button type="button" class="pv-link" data-team="${id}">${id}</button>`;
function renderTeam(tm) {
  const C = { team: {}, schedule: {}, rooting: {} };
  mkTeam(C, { m: { base: { runs: 20000, seed: 20261215 } }, watch: 't1', statusNote: 'note' }, {}, fn => fn(), () => tm, id => 'Team ' + id, () => '8–5', H.n, H.ch, H.cx, H.count, H.simNote, H.note, H.scheduleNote, H.rootingNote, H.spoilerNote, H.esc, s => '#' + s, metricH, panelH, linkH, (g, who) => g.a === who ? g.b : g.a)();
  return C;
}
const DIST = [100, 40.34, 0.99, 1, 0.4, 0, 12.5, 7.49, 3, 2, 1.5, 0.5];
const G = (week, a, b) => ({ week, a, b });
const baseTm = (over = {}) => ({
  t: { pf: 1234.5, play: 55.2, distribution: DIST, best: 1, worst: 12, likelySeed: 1, modeRecord: '8–6', modeRecordPct: 22.1 }, r: { rank: 3 }, metricName: 'Playoffs', focus: 'play', next: { week: 14 },
  projectedSeed: 2, showSpoilers: true, schedule: [], guide: [], spoilers: [], ...over
});
const SCHED = [
  { g: G(14, 't1', 't2'), opp: 't2', prob: 62.3, win: { play: 80 }, loss: { play: 20.4 }, swing: 1.234, pivotal: true, winRuns: 12000, lossRuns: 12000 },
  { g: G(15, 't3', 't1'), opp: 't3', prob: 0, win: { play: 70 }, loss: { play: 30 }, swing: 0.5, pivotal: false, winRuns: 12000, lossRuns: 12000 },
  { g: G(16, 't1', 't4'), opp: 't4', prob: 100, win: { play: 60 }, loss: { play: 40 }, swing: 0.1, pivotal: false, winRuns: 12000, lossRuns: 12000 },
  { g: G(17, 't1', 't5'), opp: 't5', prob: null, win: { play: 10 }, loss: { play: 5 }, swing: 0, pivotal: false, winRuns: 12000, lossRuns: 12000 }
];
const cols = html => [...html.matchAll(/<div class="(pv-col[^"]*)" title="([^"]*)">(.*?)<\/div>/g)].map(m => ({ cls: m[1].trim(), title: m[2], inner: m[3] }));

check('1 seed chart: each % label is inside its own bar (it rides the bar top), no label under 1%, the place number sits under the bar, no fixed label row', () => {
  const c = cols(renderTeam(baseTm()).team.innerHTML);
  assert.equal(c.length, 12);
  const labels = ['100%', '40%', null, '1%', null, null, '13%', '7%', '3%', '2%', '2%', null];   // R7: whole percents at 20,000 runs (exact 100 stays bare); labels still start at 1%
  c.forEach((x, i) => {
    const v = DIST[i], h = v.toFixed(2) + '%';
    const want = `<i style="height:${h}">${labels[i] ? `<span class="pv-pct">${labels[i]}</span>` : ''}</i><span class="pv-place">${i + 1}</span>`;
    assert.equal(x.inner, want, 'place ' + (i + 1));
    assert.ok(x.inner.startsWith('<i '), 'the bar is the first child: no label row above it');
    assert.equal(x.cls, i > 6 ? 'pv-col out' : 'pv-col');
    assert.equal(x.title, 'Place ' + (i + 1) + ': ' + H.cx(v, 20000));
  });
  assert.equal(c[2].inner.includes('pv-pct'), false, '0.99% has no label');
  assert.equal(c[3].inner.includes('<span class="pv-pct">1%</span>'), true, 'exactly 1% has one');
});
check('1 seed chart CSS: the label is absolutely placed on the bar top (bottom:100%), the bar is its positioning box, the column has no 18px label row', () => {
  assert.match(css, /\.pv-pct\{position:absolute;[^}]*bottom:100%/);
  assert.match(css, /\.pv-col i\{position:relative;/);
  const col = css.match(/\n\.pv-col\{([^}]*)\}/)[1];
  assert.match(col, /grid-template-rows:minmax\(0,1fr\) 18px(;|$)/, 'bar row and place row only');
  assert.ok(!/grid-template-rows:18px/.test(col));
});

check('2 Schedule & paths: If WIN tile has pv-ifwin, If LOSS has pv-ifloss (texts unchanged); CSS makes them teal and red', () => {
  const h = renderTeam(baseTm({ schedule: SCHED })).schedule.innerHTML;
  assert.ok(h.includes('<div class="pv-metric pv-ifwin"><b>80%</b><span>If WIN · Playoffs</span></div>'));
  assert.ok(h.includes('<div class="pv-metric pv-ifloss"><b>20%</b><span>If LOSS · Playoffs</span></div>'));
  assert.equal((h.match(/pv-ifwin/g) || []).length, 4); assert.equal((h.match(/pv-ifloss/g) || []).length, 4);
  assert.ok(h.includes('Mean finish swing: 1.23 places.') && h.includes('<span class="pv-chip">Pivotal</span>'));
  assert.match(css, /\.pv-metric\.pv-ifwin b\{color:var\(--teal\)\}/); assert.match(css, /\.pv-metric\.pv-ifloss b\{color:var\(--red\)\}/);
});
check('2 win-chance bar: width = the focus team\'s share (clamped, 0 for no value), text equivalent "Win chance: N%", the "N% win" text kept', () => {
  const h = renderTeam(baseTm({ schedule: SCHED })).schedule.innerHTML;
  const bars = [...h.matchAll(/<span class="pv-winbar" role="img" aria-label="([^"]*)"><i style="width:([\d.]+%)"><\/i><\/span><span class="pv-odds">([^<]*)<\/span>/g)].map(m => m.slice(1));
  assert.deepEqual(bars, [['Win chance: 62%', '62.30%', '62% win'], ['Win chance: 0%', '0.00%', '0% win'], ['Win chance: 100%', '100.00%', '100% win']]);   // the 4th row (prob null) has no bar: see the next check
  assert.equal((h.match(/class="pv-odds"/g) || []).length, 4);
  assert.match(css, /\.pv-winbar,\.pv-impbar\{[^}]*background:#071b22/); assert.match(css, /\.pv-winbar i,\.pv-impbar i\{[^}]*background:var\(--teal\)/);
  assert.equal(renderTeam(baseTm()).schedule.innerHTML.includes('Regular season complete.'), true);
  const clamp = renderTeam(baseTm({ schedule: [{ ...SCHED[0], prob: 104 }, { ...SCHED[0], prob: -3 }] })).schedule.innerHTML;
  assert.ok(clamp.includes('width:100.00%') && clamp.includes('width:0.00%'));
});
check('2 win-chance bar (correction D2): a prob that is null, NaN or undefined has no bar (no empty track reading as 0%), the "— win" text stays; a finite prob, even 0, still gets its bar', () => {
  for (const bad of [null, NaN, undefined]) {
    const h = renderTeam(baseTm({ schedule: [{ ...SCHED[0], prob: bad }] })).schedule.innerHTML;
    assert.ok(!h.includes('pv-winbar'), 'no bar for ' + bad);
    assert.ok(!h.includes('Win chance'), 'no "Win chance: —" label for ' + bad);
    assert.ok(h.includes('<span class="pv-oddswrap"><span class="pv-odds">' + H.cx(bad, 20000) + ' win</span></span>'), 'the text is kept for ' + bad);   // "— win" for null and undefined (p() is not changed here)
    if (bad == null) assert.ok(h.includes('<span class="pv-oddswrap"><span class="pv-odds">— win</span></span>'), 'the text is "— win" for ' + bad);
  }
  for (const good of [62.3, 0, 100]) {
    const h = renderTeam(baseTm({ schedule: [{ ...SCHED[0], prob: good }] })).schedule.innerHTML;
    assert.equal((h.match(/class="pv-winbar"/g) || []).length, 1, 'one bar for ' + good);
  }
  const mixed = renderTeam(baseTm({ schedule: SCHED })).schedule.innerHTML;
  assert.equal((mixed.match(/class="pv-winbar"/g) || []).length, 3, 'three of the four rows have a bar');
});

const GUIDE = impacts => impacts.map((x, i) => ({ g: G(14, 't1', 't2'), who: i % 2 ? 't2' : 't1', impact: x, x, y: 0, nx: 20000, ny: 20000 }));
check('3 Rooting guide: each row has a bar of impact / largest impact (largest = full width) next to its pp value, with a text equivalent', () => {
  const h = renderTeam(baseTm({ guide: GUIDE([20, 10, 5, 0]) })).rooting.innerHTML;
  const rows = [...h.matchAll(/<span class="pv-impbar" role="img" aria-label="([^"]*)"><i style="width:([\d.]+%)"><\/i><\/span><span class="pv-odds">([^<]*)<\/span>/g)].map(m => m.slice(1));
  assert.deepEqual(rows, [['Impact 20 pp of the largest 20 pp', '100.00%', '20 pp'], ['Impact 10 pp of the largest 20 pp', '50.00%', '10 pp'],
    ['Impact 5 pp of the largest 20 pp', '25.00%', '5 pp'], ['Impact 0 pp of the largest 20 pp', '0.00%', '0 pp']]);
  assert.ok(h.includes('<span>' + linkH('t1') + ' over ' + linkH('t2') + '</span>'), 'the team names stay');
  assert.ok(h.includes('<p>Each result considered independently, ranked by modeled impact on playoffs.</p>'));
});
check('3 Rooting guide edge cases: all impacts 0 gives 0% bars (no NaN), a single row is full width, no games keeps its sentence', () => {
  const z = renderTeam(baseTm({ guide: GUIDE([0, 0]) })).rooting.innerHTML;
  assert.equal((z.match(/width:0\.00%/g) || []).length, 2); assert.ok(!/NaN|Infinity/.test(z));
  const one = renderTeam(baseTm({ guide: GUIDE([3.3]) })).rooting.innerHTML;
  assert.ok(one.includes('width:100.00%') && one.includes('<span class="pv-odds">3 pp</span>'));
  const none = renderTeam(baseTm({ guide: [], next: null })).rooting.innerHTML;
  assert.ok(none.includes('No remaining games.') && none.includes('Rooting guide · Final') && !none.includes('pv-impbar'));
});

const RULE = 'Own playoff benefit under 10 percentage points; opponent postseason impact at least 10 percentage points.';
const SPOIL = [{ g: G(14, 't1', 't2'), o: 't2', of: 'top4', ob: 60, oa: 30, own: 4.2, ownA: 44.2, ownB: 40, winRuns: 20000, lossRuns: 20000 }, { g: G(15, 't3', 't1'), o: 't3', of: 'bye', ob: 50, oa: 20, own: 9.9, ownA: 49.9, ownB: 40, winRuns: 20000, lossRuns: 20000 }];
check('4 Jerk Role: the matchups come first and the rule follows them as one muted line (class pv-small pv-rule), once, with "percentage points"', () => {
  const h = renderTeam(baseTm({ spoilers: SPOIL })).rooting.innerHTML;
  const jr = h.slice(h.indexOf('Jerk Role / spoiler watch'));
  assert.ok(jr.indexOf('W14 vs') > 0 && jr.indexOf('W15 vs') > jr.indexOf('W14 vs'));
  assert.ok(jr.includes('Opponent top-four odds: 60% → 30% if you win. Your playoff benefit: 4 pp.'));
  assert.ok(jr.includes('Opponent bye odds: 50% → 20% if you win. Your playoff benefit: just under 10 pp.'));
  const rule = `<p class="pv-small pv-rule">${RULE}</p>`;
  assert.equal(jr.split(rule).length, 2, 'the rule appears once');
  assert.ok(jr.indexOf(rule) > jr.indexOf('W15 vs'), 'the rule is after the last matchup');
  assert.ok(!h.includes('at least 10 points'), 'the old wording is gone');
  assert.ok(!/<h2 class="ribbon">Jerk Role \/ spoiler watch<\/h2><p>/.test(h), 'the rule is no longer the line under the title');
  assert.match(css, /\.pv-rule\{margin:10px 0 0\}/);
});
check('4 Jerk Role without a matching game: the no-match sentence is unchanged and the rule still follows it; without the card (showSpoilers false) neither appears', () => {
  const h = renderTeam(baseTm({ spoilers: [] })).rooting.innerHTML;
  const s = '<p>No pure spoiler matchup meets the threshold; winning may primarily help your own playoff path.</p>';
  assert.ok(h.includes(s + `<p class="pv-small pv-rule">${RULE}</p>`));
  const off = renderTeam(baseTm({ spoilers: SPOIL, showSpoilers: false })).rooting.innerHTML;
  assert.ok(!off.includes('Jerk Role') && !off.includes('pv-rule') && !off.includes('percentage points'));
});
check('4 help text: metric-help.js says "at least 10 percentage points" for the Spoiler watch / Jerk Role entry', () => {
  assert.ok(helpSrc.includes('reduces the opponent’s relevant postseason probability by at least 10 percentage points.'));
  assert.ok(!helpSrc.includes('at least 10 points'));
  assert.ok(helpSrc.includes('adds under 10 percentage points to your playoff chance'));
});

// ---------------------------------------------------------------- League: the UI part of hybrid-league.js on stand-in helpers
const LEAGUE_SRC = slice(leagueSrc, '    // A trend arrow keeps', '    function message(view') + '\n' + slice(leagueSrc, '    // ---- Standings ----', '    // ---- open: render a view');
const mkLeague = vm.runInContext('(function(S,C,$,VIEWS,opts,document,esc,n,p,px,link,panel,metric,mark,TEXT,PRIOR,standingsModel,rankingsModel,resultsModel,loadPrior,fetch){' + LEAGUE_SRC +
  '\nreturn {renderStandings,renderRankings,priorHtml,renderResults,showWeek,stepWeek,onClick,onChange};})', ctx, { filename: 'hybrid-league.js (UI slice)' });
function league(d) {
  const els = { lgWeek: { id: 'lgWeek', value: '', focused: false, focus() { this.focused = true; } }, lgPrevWeek: { id: 'lgPrevWeek', disabled: false, dataset: {} }, lgNextWeek: { id: 'lgNextWeek', disabled: false, dataset: {} },
    lgWeekResults: { innerHTML: '' }, lgPrior: { innerHTML: '' } };
  const C = {}, listeners = [], calls = { setFocus: [], navigate: [], mark: 0 };
  for (const v of ['overview', 'standings', 'rankings', 'results']) C[v] = { innerHTML: '', addEventListener: (t, f) => listeners.push([v, t, f]) };
  const opts = { setFocus: id => calls.setFocus.push(id), navigate: v => calls.navigate.push(v), getInput: () => ({ data: d }) };
  const fns = mkLeague({ data: d }, C, id => els[id] || null, ['overview', 'standings', 'rankings', 'results'], opts, { getElementById: () => null }, H.esc, H.n, H.p, H.px, linkH, (t, b, s = '') => `<section><h2>${H.esc(t)}</h2>${s ? `<p>${H.esc(s)}</p>` : ''}${b}</section>`,
    metricH, () => { calls.mark++; }, L.TEXT, L.PRIOR, L.standingsModel, L.rankingsModel, L.resultsModel, () => new Promise(() => {}), () => new Promise(() => {}));
  return { fns, els, C, listeners, calls };
}
const heads = html => [...html.matchAll(/<th scope="col">(.*?)<\/th>/g)].map(m => m[1]);
const rowsOf = html => [...html.matchAll(/<tr class="[^"]*">(.*?)<\/tr>/g)].map(m => [...m[1].matchAll(/<td[^>]*>(.*?)<\/td>/g)].map(c => c[1]));

check('5 Standings: the headers are Seed today, Team, Division, Record, PF, PA and each row\'s Division (after Team) is its team\'s division in the data', () => {
  assert.deepEqual(plain(L.TEXT.standingsHeads), ['Seed today', 'Team', 'Division', 'Record', 'PF', 'PA']);
  const L1 = league(data); L1.fns.renderStandings();
  const html = L1.C.standings.innerHTML;
  assert.deepEqual(heads(html), ['Seed today', 'Team', 'Division', 'Record', 'PF', 'PA']);
  const rows = rowsOf(html), sm = plain(L.standingsModel(data));
  assert.equal(rows.length, 12);
  rows.forEach((r, i) => {
    const raw = snapshot.teams.find(t => t.id === sm[i].id);
    assert.equal(r.length, 6); assert.ok(r[1].includes('data-team="' + sm[i].id + '"'));
    assert.equal(r[2], H.esc(raw.division), 'division of ' + sm[i].id); assert.equal(sm[i].division, raw.division);
  });
  assert.ok(new Set(rows.map(r => r[2])).size >= 2, 'more than one division in the data');
});
check('5 Standings edge: a division name is escaped in the cell', () => {
  const d = plain(data); d.teams[1].division = 'A & <B>';
  const L1 = league(d); L1.fns.renderStandings();
  assert.ok(L1.C.standings.innerHTML.includes('<td>A &amp; &lt;B&gt;</td>'));
});

// metric-help.js: its own entries and lookup() (the part before the dialog code) in a vm
const helpCtx = vm.createContext({});
const LOOKUP = vm.runInContext('(function(){' + slice(helpSrc, 'const entries=[]', 'let dialog,') + '\nreturn lookup;})()', helpCtx, { filename: 'metric-help.js (lookup)' });
check('6 Power rankings: "Since W<cw-1>" replaces Trend and "Since W<first of the four weeks>" replaces Movement, for several completed weeks (week 1 keeps the old names)', () => {
  for (const cw of [2, 3, 4, 5, 13]) {
    const rm = L.rankingsModel({ ...data, completedWeek: cw }), first = Math.max(1, cw - 3);
    const want = ['Rank', 'Team', 'W' + (cw - 1), 'Since W' + (cw - 1), 'Record', 'All-play', 'SOR surplus', 'PF', 'Score', 'W14 projected rank'];
    assert.deepEqual(plain(rm.columns), want, 'cw ' + cw);
    assert.equal(plain(rm.history.columns).at(-1), 'Since W' + first, 'history cw ' + cw);
    assert.equal(plain(rm.history.columns).length, 2 + Math.min(4, cw));
    assert.ok(!rm.columns.includes('Trend') && !rm.history.columns.includes('Movement'));
  }
  const r13 = L.rankingsModel(data);
  assert.equal(r13.columns[3], 'Since W12'); assert.deepEqual(plain(r13.history.columns), ['Team', 'W10', 'W11', 'W12', 'W13', 'Since W10']);
  const r1 = L.rankingsModel({ ...data, completedWeek: 1 });
  assert.ok(r1.columns.includes('Trend') && r1.history.columns.at(-1) === 'Movement', 'nothing to compare in week 1: the old names');
});
check('6 Power rankings render: the th text is exactly the new header (main table and history table)', () => {
  const L1 = league(data); L1.fns.renderRankings();
  const parts = L1.C.rankings.innerHTML.split('<thead>');
  assert.ok(heads(parts[1]).slice(0, 4).join('|') === 'Rank|Team|W12|Since W12', heads(parts[1]).join('|'));
  assert.ok(heads(parts[2]).join('|') === 'Team|W10|W11|W12|W13|Since W10', heads(parts[2]).join('|'));
  assert.ok(!L1.C.rankings.innerHTML.includes('>Trend<') && !L1.C.rankings.innerHTML.includes('>Movement<'));
});
check('6 help: "Since W<n>" resolves to the Trend entry (case and spacing ignored), Trend and Movement still resolve to it, W<n> still to Ranking history, other text is not claimed', () => {
  const trend = LOOKUP('Trend');
  assert.ok(trend && trend.label === 'Trend'); assert.equal(LOOKUP('Movement'), trend);
  for (const t of ['Since W12', 'Since W10', 'Since W1', 'since w3', ' SINCE  W13 ', 'Since W2:']) assert.equal(LOOKUP(t), trend, t);
  for (const t of ['Since W', 'Since W12 ago', 'Since', 'Since Week 12', 'Since W1x']) assert.equal(LOOKUP(t), null, t);
  assert.equal(LOOKUP('W12').label, 'Ranking history'); assert.equal(LOOKUP('W14 projected rank').label, 'CFP rank');
  for (const cw of [2, 4, 13]) for (const h of L.rankingsModel({ ...data, completedWeek: cw }).columns.concat(L.rankingsModel({ ...data, completedWeek: cw }).history.columns).filter(x => x.startsWith('Since'))) assert.equal(LOOKUP(h), trend, h);
  assert.ok(helpSrc.includes("add('League','Trend','Movement',"), 'the existing Trend/Movement entry that classic.html uses is unchanged');
});
check('6 weekly comparison note: labelled "Week <archive week> archive note: " plus the archive\'s own text (unedited); the fallback text is labelled too', () => {
  const old = E.validate(rawOld), ranking = E.cfps(data), pm = L.priorComparisonModel(data, old, ranking);
  assert.equal(pm.note, rawOld.sourceNotes[0]); assert.equal(pm.noteLabel, 'Week 12 archive note: ');
  const L1 = league(data), html = L1.fns.priorHtml(pm);
  assert.ok(html.endsWith(`<p>${H.esc('Week 12 archive note: ' + rawOld.sourceNotes[0])}</p>`), 'label then the data text, escaped');
  const o2 = plain(old); delete o2.sourceNotes;
  assert.ok(L1.fns.priorHtml(L.priorComparisonModel(data, o2, ranking)).endsWith('<p>Week 12 archive note: Archived source snapshot.</p>'));
  const o3 = plain(old); o3.completedWeek = 11;
  assert.equal(L.priorComparisonModel(data, o3, ranking).noteLabel, 'Week 11 archive note: ');
});

// Results: the real week 13 with edited scores, so every case is present
const d13 = plain(data), wk13 = d13.weeks.find(w => w.week === 13);
Object.assign(wk13.games[0], { scoreA: 66, scoreB: 53.5 }); Object.assign(wk13.games[1], { scoreA: 80.04, scoreB: 100 });
Object.assign(wk13.games[2], { scoreA: 91.5, scoreB: 91.5 }); Object.assign(wk13.games[3], { scoreA: 70, scoreB: null });
const cards = html => html.split('<div class="pv-match">').slice(1);
const lineHtml = (cls, id, score) => `<div class="pv-line${cls}"><strong>${linkH(id)}</strong><span class="pv-score">${score}</span></div>`;
check('7 Results model: result a/b/tie only for a played week with two scores; margin "by 12.5" / "Tie"; one-decimal texts; an unplayed week has no result and no margin', () => {
  const o = plain(L.resultsModel(d13)).options.find(x => x.week === 13), g = o.games;
  assert.deepEqual([g[0].result, g[0].margin, g[0].textA, g[0].textB], ['a', 'by 12.5', '66.0', '53.5']);
  assert.deepEqual([g[1].result, g[1].margin, g[1].textA, g[1].textB], ['b', 'by 20.0', '80.0', '100.0']);
  assert.deepEqual([g[2].result, g[2].margin, g[2].textA, g[2].textB], ['tie', 'Tie', '91.5', '91.5']);
  assert.deepEqual([g[3].result, g[3].margin, g[3].textA, g[3].textB, g[3].scoreB], [null, '', '70.0', '—', '—'], 'a missing score: no result');
  assert.equal(g[0].scoreA, 66, 'the raw score fields are unchanged');
  const future = plain(L.resultsModel(data)).options.filter(x => x.notPlayed);
  assert.ok(future.length >= 1 && future.every(x => x.games.every(y => y.result === null && y.margin === '' && y.textA === '—' && y.textB === '—')));
  const dz = plain(data); dz.weeks[0].games[0].scoreA = 0; dz.weeks[0].games[0].scoreB = 0.04;
  const z = plain(L.resultsModel(dz)).options[0].games[0];
  assert.deepEqual([z.result, z.margin, z.textA, z.textB], ['b', 'by 0.0', '0.0', '0.0'], 'a 0 score is a score');
  const dp = plain(data); const fut = dp.weeks.find(w => w.week > dp.completedWeek); fut.games[0].scoreA = 99; fut.games[0].scoreB = 50;
  assert.equal(plain(L.resultsModel(dp)).options.find(x => x.week === fut.week).games[0].result, null, 'a score on an unplayed week is not a result');
});
check('7 Results render: winner name and score bold (pv-win), loser muted (pv-lose), a tie neither, the margin line, scores with one decimal', () => {
  const L1 = league(d13); L1.fns.renderResults();
  const c = cards(L1.els.lgWeekResults.innerHTML), g = wk13.games;
  assert.equal(c.length, g.length);
  assert.ok(c[0].startsWith(lineHtml(' pv-win', g[0].a, '66.0') + lineHtml(' pv-lose', g[0].b, '53.5') + '<p class="pv-margin">by 12.5</p></div>'), c[0]);
  assert.ok(c[1].startsWith(lineHtml(' pv-lose', g[1].a, '80.0') + lineHtml(' pv-win', g[1].b, '100.0') + '<p class="pv-margin">by 20.0</p></div>'), c[1]);
  assert.ok(c[2].startsWith(lineHtml(' ds-tie', g[2].a, '91.5') + lineHtml(' ds-tie', g[2].b, '91.5') + '<p class="pv-margin">Tie</p></div>'), c[2]);
  assert.ok(c[3].startsWith(lineHtml('', g[3].a, '70.0') + lineHtml('', g[3].b, '—') + '</div>') && !c[3].includes('pv-margin'), c[3]);
  assert.ok(!L1.els.lgWeekResults.innerHTML.includes('Not played yet') && L1.calls.mark === 1);
  assert.match(css, /\.pv-line\.pv-win \.pv-link,#ported-page \.pv-games \.pv-line\.pv-win \.pv-score\{font-weight:800\}/);
  assert.match(css, /\.pv-line\.pv-lose \.pv-link,#ported-page \.pv-games \.pv-line\.pv-lose \.pv-score\{color:var\(--muted\)\}/);
  assert.match(css, /\.pv-line \.pv-link,#ported-page \.pv-games \.pv-line \.pv-score\{font-weight:400\}/, 'a tie / unplayed line is neither bold nor muted');
});
check('7 Results: an unplayed week shows "Not played yet" and the teams, with no winner, loser or margin', () => {
  const L1 = league(d13); L1.fns.renderResults(); L1.fns.showWeek(14);
  const h = L1.els.lgWeekResults.innerHTML;
  assert.ok(h.startsWith('<p class="pv-notplayed">Not played yet</p>'));
  assert.ok(!/pv-win|pv-lose|pv-margin|Tie/.test(h));
  assert.equal(cards(h).length, d13.weeks.find(w => w.week === 14).games.length);
  assert.ok(cards(h).every(x => x.split('<span class="pv-score">—</span>').length === 3), 'both scores are —');
});
check('7 Results CSS: .pv-games has 1 column, 2 from 600px and 3 from 1100px', () => {
  assert.match(css, /\n\.pv-games\{display:grid;grid-template-columns:minmax\(0,1fr\);/);
  assert.match(css, /@media\(min-width:600px\)\{\.pv-games\{grid-template-columns:repeat\(2,minmax\(0,1fr\)\)\}\}/);
  assert.match(css, /@media\(min-width:1100px\)\{\.pv-games\{grid-template-columns:repeat\(3,minmax\(0,1fr\)\)\}\}/);
  assert.ok(css.indexOf('@media(min-width:600px){.pv-games') < css.indexOf('@media(min-width:1100px){.pv-games'), '1100 after 600 so it wins');
});
check('7 week buttons: real buttons beside the select (before and after it), named "Previous week" / "Next week", the arrows hidden from assistive tech', () => {
  const L1 = league(d13); L1.fns.renderResults();
  const h = L1.C.results.innerHTML;
  const pv = h.match(/<button type="button" id="lgPrevWeek" class="pv-weekstep">(.*?)<\/button>/), nx = h.match(/<button type="button" id="lgNextWeek" class="pv-weekstep">(.*?)<\/button>/);
  assert.ok(pv && nx);
  const name = s => s.replace(/<span aria-hidden="true">.*?<\/span>/g, '').trim(), shown = s => s.replace(/<[^>]*>/g, '').trim();
  assert.equal(name(pv[1]), 'Previous week'); assert.equal(name(nx[1]), 'Next week');
  assert.equal(shown(pv[1]), '‹ Previous week'); assert.equal(shown(nx[1]), 'Next week ›');
  assert.ok(h.indexOf('id="lgPrevWeek"') < h.indexOf('<select id="lgWeek"') && h.indexOf('<select id="lgWeek"') < h.indexOf('id="lgNextWeek"'));
  assert.ok(h.includes('<option selected value="13">Week 13 · final</option>'));
});
check('7 week buttons: Next / Previous step the week and keep the select in sync; disabled at the first and last week; the result is what the select gives', () => {
  const L1 = league(d13), weeks = plain(L.resultsModel(d13)).options.map(o => o.week), first = weeks[0], last = weeks.at(-1);
  L1.fns.renderResults();
  const { lgWeek, lgPrevWeek, lgNextWeek, lgWeekResults } = L1.els, click = b => L1.fns.onClick({ target: { closest: () => b } });
  assert.equal(lgWeek.value, '13'); assert.equal(lgPrevWeek.disabled, false); assert.equal(lgNextWeek.disabled, last === 13);
  click(lgNextWeek); assert.equal(lgWeek.value, '14'); assert.ok(lgWeekResults.innerHTML.includes('Not played yet'), 'week 14 shown');
  while (+lgWeek.value < last) click(lgNextWeek);
  assert.equal(lgWeek.value, String(last)); assert.equal(lgNextWeek.disabled, true, 'disabled at the last week'); assert.equal(lgPrevWeek.disabled, false);
  assert.equal(lgWeek.focused, true, 'focus moves to the select when the pressed button becomes disabled');
  click(lgNextWeek); assert.equal(lgWeek.value, String(last), 'a stray click at the end does nothing');
  while (+lgWeek.value > first) click(lgPrevWeek);
  assert.equal(lgWeek.value, String(first)); assert.equal(lgPrevWeek.disabled, true, 'disabled at the first week'); assert.equal(lgNextWeek.disabled, false);
  click(lgNextWeek); click(lgNextWeek); click(lgNextWeek); click(lgNextWeek);
  const stepped = lgWeekResults.innerHTML, wk = lgWeek.value;
  const L2 = league(d13); L2.fns.renderResults(); L2.els.lgWeek.value = wk; L2.fns.onChange({ target: { id: 'lgWeek', value: wk } });
  assert.equal(stepped, L2.els.lgWeekResults.innerHTML, 'same week HTML as the select gives');
  assert.equal(L2.els.lgPrevWeek.disabled, L1.els.lgPrevWeek.disabled); assert.equal(L2.els.lgNextWeek.disabled, L1.els.lgNextWeek.disabled);
  L2.fns.onChange({ target: { id: 'lgWeek', value: String(last) } }); assert.equal(L2.els.lgNextWeek.disabled, true, 'the select also updates the buttons');
  L2.fns.onChange({ target: { id: 'lgWeek', value: String(first) } }); assert.equal(L2.els.lgPrevWeek.disabled, true);
});
check('7 events: the team buttons still open the Team page; the two listeners are on the four League views', () => {
  const L1 = league(d13);
  L1.fns.onClick({ target: { closest: () => ({ id: '', dataset: { team: 't1' } }) } });
  assert.deepEqual(L1.calls.setFocus, ['t1']); assert.deepEqual(L1.calls.navigate, ['team']);
  L1.fns.onClick({ target: { closest: () => null } }); L1.fns.onClick({ target: { closest: () => ({ id: 'x', dataset: {} }) } });
  assert.equal(L1.calls.setFocus.length, 1, 'other clicks do nothing');
  assert.equal(L1.listeners.length, 8); assert.ok(L1.listeners.every(([, t, f]) => (t === 'click' && f === L1.fns.onClick) || (t === 'change' && f === L1.fns.onChange)));
});

// ---------------------------------------------------------------- Managers search (design 8)
const props = body => Object.fromEntries(body.split(';').filter(Boolean).map(x => { const i = x.indexOf(':'); return [x.slice(0, i).trim(), x.slice(i + 1).trim()]; }));
check('8 Managers search: the same height, border, radius, background, text colour and focus ring as the page\'s selects (CSS only)', () => {
  const sel = props(css.match(/\nbutton,select\{([^}]*)\}/)[1]);
  const rules = [...css.matchAll(/#page-managers \.mg-controls input\[type=search\]\{([^}]*)\}/g)].map(m => props(m[1]));
  const inp = Object.assign({}, ...rules);
  for (const k of ['border', 'background', 'border-radius', 'padding', 'color', 'font']) assert.equal(inp[k], sel[k], k);
  const min = css.match(/#ported-page :is\(button,select,input\)\{min-height:(\d+)px\}/)[1];
  assert.equal(inp['min-height'], min + 'px', 'the select\'s min-height');
  const ring = css.match(/\n:focus-visible\{([^}]*)\}/)[1], mine = css.match(/#page-managers \.mg-controls input\[type=search\]:focus-visible\{([^}]*)\}/)[1];
  assert.equal(mine, ring, 'the page focus ring');
  assert.ok(css.includes('#page-managers .mg-controls input[type=search]{width:min(100%,18rem)}') && css.includes('#page-managers .mg-controls input[type=search]{width:100%}'), 'the width rules are kept');
  // the real markup (hybrid-managers.js:267) and the selector the CSS rule uses: the input is inside .mg-controls, inside #page-managers (the page container id), and is type=search
  const mgSrc = read('hybrid-managers.js');
  assert.ok(mgSrc.includes('<div class="pv-controls mg-controls"><label>') && mgSrc.includes('<input type="search" id="mgQuery"'), 'the control is the #mgQuery search input inside .mg-controls');
  assert.ok(mgSrc.indexOf('<input type="search" id="mgQuery"') > mgSrc.indexOf('<div class="pv-controls mg-controls">'), 'the input follows the .mg-controls opening tag');
  assert.ok(read('index.html').includes('id="page-managers"'), 'the page container id the CSS scopes to');
  assert.ok(css.includes('#page-managers .mg-controls input[type=search]{min-height:40px;'), 'the new rule targets exactly that input');
});

// ---------------------------------------------------------------- Advisor decision A: the Power rankings note uses the header's name
check('A rankingsSub: "Since W<cw-1> = change from Week <cw-1> to Week <cw>" (the header\'s name), the rest unchanged; week 1 keeps "Trend"', () => {
  const tail = ' All weeks are recalculated using the same formula.', head = 'Current ranks use finalized games; projected final rank uses expected scoring distributions, not playoff seeds. ';
  assert.equal(L.rankingsSub(13), head + 'Since W12 = change from Week 12 to Week 13.' + tail);
  assert.equal(L.rankingsSub(2), head + 'Since W1 = change from Week 1 to Week 2.' + tail);
  assert.ok(!L.rankingsSub(13).includes('Trend'), 'no Trend wording');
  assert.ok(L.rankingsSub(1).includes('Trend = change from'), 'week 1: no earlier week, the old name stays');
});

// ---------------------------------------------------------------- Data & Settings (designs 9-12)
const dataCode = read('hybrid-data.js');
const code = src => src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '').replace(/\s\/\/ .*$/gm, '');   // source without comments
const fx = fn => { const d = plain(data); fn(d); return d; };
const tids = data.teams.map(t => t.id);
const one = x => Number(x).toFixed(1);
const asmRows = html => {
  const i = html.indexOf('aria-label="Input assumptions"'); assert.ok(i > 0, 'the assumptions table');
  const t = html.slice(i, html.indexOf('</table>', i));
  return [...t.matchAll(/<tr>(.*?)<\/tr>/g)].map(m => [...m[1].matchAll(/<td[^>]*>(.*?)<\/td>/g)].map(c => c[1])).filter(r => r.length);
};
check('9 layout CSS: #updates is one full-width column (no two-column grid, no 760px switch); the Preferences panel is one wrapping row; the ESPN header cells may wrap', () => {
  assert.ok(css.includes('#updates{display:grid;grid-template-columns:minmax(0,1fr);gap:14px;align-items:start}'));
  assert.ok(!/#updates\{[^}]*repeat\(\s*2/.test(css), 'no two-column #updates grid');
  assert.ok(!css.includes('@media(max-width:760px){#updates'), 'no phone switch for a grid that is already one column');
  const row = css.match(/#updates \.pv-prefs-row\{([^}]*)\}/);
  assert.ok(row && /display:flex/.test(row[1]) && /flex-wrap:wrap/.test(row[1]), 'the prefs row is a wrapping flex row');
  assert.ok(/#updates \.pv-prefs-row p\{[^}]*flex:1 1 \d+px/.test(css), 'the note shares the row and wraps below on narrow screens');
  assert.ok(css.includes('#updates .simple-table th{white-space:normal}'), 'the "Live projected finish" header may wrap');
});
check('9 layout markup: the Preferences & archives panel comes first and holds the label, select and note in one .pv-prefs-row; the updates panel follows as its own full panel', () => {
  const html = D.viewHtml({ data, label: 'Published snapshot' }, []);
  const iPref = html.indexOf('Preferences &amp; archives'), iRow = html.indexOf('<div class="pv-prefs-row">'), iUpd = html.indexOf('Data &amp; weekly updates');
  assert.ok(iPref >= 0 && iRow > iPref && iUpd > iRow, 'order: preferences title, the row, the updates panel');
  const row = html.slice(iRow, iUpd);
  assert.ok(row.includes('<label>') && row.includes('<select id="archive"') && row.includes('Weekly archives show finalized snapshots.'), 'label, select and note are in the row');
  assert.equal((html.match(/<section class="panel hybrid-card pv-panel">/g) || []).length, 2, 'two panels');
});
check('10 Adjusted shows its value only where it differs from Starter at the shown precision, otherwise "—" (equal; equal at one decimal; differs at one decimal; differs a lot; the other rows equal)', () => {
  const d = fx(d => {
    const T = d.projections.teams;
    tids.slice(0, 4).forEach(id => { T[id].starter = 100; });
    T[tids[0]].adjusted = 100; T[tids[1]].adjusted = 100.04; T[tids[2]].adjusted = 100.06; T[tids[3]].adjusted = 90;
    for (const id of tids.slice(4)) T[id].adjusted = T[id].starter;
  });
  const rows = asmRows(D.updatesHtml(d, 'x'));
  assert.equal(rows.length, 12);
  assert.deepStrictEqual(rows.slice(0, 4).map(r => [r[1], r[2]]), [['100.0', '—'], ['100.0', '—'], ['100.0', '100.1'], ['100.0', '90.0']]);
  assert.ok(rows.slice(4).every(r => r[2] === '—' && r[1] !== '—'), 'equal rows show a dash and keep their Starter value');
  assert.deepStrictEqual(plain(D.model(d, 'x').assumptions.rows).slice(0, 4).map(r => r[2]), ['—', '—', '100.1', '90.0'], 'the model carries the same cells');
  assert.deepStrictEqual(plain(D.model(d, 'x').assumptions.heads), ['Team', 'Starter', 'Adjusted', 'Assumption'], 'headers unchanged');
});
check('10 Adjusted on the pinned data: each cell follows the rule from the data (the card expects all dashes today)', () => {
  const rows = asmRows(D.updatesHtml(data, 'x')), T = data.projections.teams;
  assert.equal(rows.length, data.teams.length);
  data.teams.forEach((t, i) => assert.equal(rows[i][2], one(T[t.id].adjusted) === one(T[t.id].starter) ? '—' : one(T[t.id].adjusted), t.name));
  assert.ok(rows.every(r => r[2] === '—'), 'every Adjusted cell is a dash on the pinned data, so the existing auto-hide rule hides the column');
});
check('11 Commissioner tools: a closed <details> in the updates panel holds the three buttons (ids kept, none primary) and the local-import note; nothing of them is outside it', () => {
  const html = D.updatesHtml(data, 'x');
  assert.equal((html.match(/<details\b/g) || []).length, 1);
  const open = html.match(/<details[^>]*>/)[0];
  assert.equal(open, '<details class="pv-tools">', 'no open attribute: closed by default');
  const m = html.match(/<details class="pv-tools">([\s\S]*?)<\/details>/); assert.ok(m, 'the disclosure');
  const inner = m[1], outer = html.replace(m[0], '');
  assert.ok(inner.startsWith('<summary>Commissioner tools</summary>'));
  assert.deepStrictEqual([...inner.matchAll(/<button\b[^>]*>(.*?)<\/button>/g)].map(b => b[0]), [
    '<button type="button" id="importData">Preview weekly JSON</button>', '<button type="button" id="exportData">Export current snapshot</button>',
    '<button type="button" id="exportTemplate">Export next-week packet template</button>']);
  assert.ok(!html.includes('class="primary"') && !/<button[^>]*primary/.test(html), 'no primary button');
  assert.ok(inner.includes('<p>' + D.TEXT.localNote + '</p>'), 'the local-import note is inside');
  assert.ok(!outer.includes('<button') && !outer.includes('Local imports are validated'), 'no button or import note outside the disclosure');
  assert.ok(html.indexOf('<details') > html.indexOf('Published data:') && html.indexOf('<details') < html.indexOf('<h3>ESPN forecast inputs</h3>'), 'between the published line and the ESPN section');
  assert.ok(D.viewHtml({ data, label: 'x' }, []).includes(m[0]), 'the same markup in the whole view');
});
check('11 the mount\'s click handler still finds the buttons by id inside the container (closest button, contained in the container, the three ids), so the disclosure changes nothing', () => {
  assert.ok(dataCode.includes("const b = e.target && e.target.closest ? e.target.closest('button') : null;") && dataCode.includes('!C.contains(b)'));
  for (const id of ['importData', 'exportData', 'exportTemplate']) assert.ok(dataCode.includes("b.id === '" + id + "'"), id);
  assert.ok(!/primary/.test(code(dataCode)), 'no primary class is written by hybrid-data.js');
});
check('11 correction D1: a rebuild with focus on a Commissioner tools button reopens the disclosure and focuses the new button; with focus elsewhere (or nowhere) the disclosure stays closed', () => {
  const doc = { activeElement: null, createElement: () => ({ appendChild() {} }) };
  const dctx = vm.createContext({ document: doc });
  for (const f of ['number-format.js', 'hybrid-scenario.js', 'hybrid-data.js']) vm.runInContext(read(f), dctx, { filename: f });
  const all = new Set(); let els = {}, box = null, html = '';
  const make = (id, inBox) => { const el = { id, focused: 0, focus() { doc.activeElement = this; this.focused++; }, closest: sel => sel === 'details' ? inBox : null }; all.add(el); return el; };
  const C = {
    get innerHTML() { return html; },
    set innerHTML(v) {   // a rebuilt container: the disclosure is closed again, every control is a new element
      html = v; box = { open: false };
      els = { importData: make('importData', box), exportData: make('exportData', box), exportTemplate: make('exportTemplate', box), archive: make('archive', null) };
    },
    addEventListener() {}, contains: e => all.has(e), querySelector: q => els[q.slice(1)] || null, replaceChildren() {}
  };
  let cur = { data, label: 'a' };
  const view = dctx.FFFL_HYBRID_DATA.mount({ container: C, getInput: () => cur, readEntries: () => new Promise(() => {}) });
  view.open();
  assert.equal(box.open, false, 'built closed, nothing had focus');
  assert.ok(Object.values(els).every(e => e.focused === 0), 'nothing is focused by the first build');
  for (const id of ['importData', 'exportData', 'exportTemplate']) {
    const old = els[id]; doc.activeElement = old; cur = { data, label: 'for ' + id };
    view.open();
    assert.notEqual(els[id], old, 'the container was rebuilt');
    assert.equal(box.open, true, 'the disclosure holding ' + id + ' is open again');
    assert.equal(els[id].focused, 1, id + ' is focused again');
    assert.equal(doc.activeElement, els[id], 'focus is on the new ' + id);
  }
  const oldArchive = els.archive; doc.activeElement = oldArchive; cur = { data, label: 'archive' };
  view.open();
  assert.equal(box.open, false, 'focus on the archive select leaves the disclosure closed');
  assert.equal(doc.activeElement, els.archive); assert.notEqual(els.archive, oldArchive);
  doc.activeElement = null; cur = { data, label: 'none' };
  view.open();
  assert.equal(box.open, false, 'no focus: closed'); assert.ok(Object.values(els).every(e => e.focused === 0));
  doc.activeElement = { id: 'importData' }; cur = { data, label: 'outside' };   // a control outside the container
  view.open();
  assert.equal(box.open, false, 'focus outside the container: closed'); assert.ok(Object.values(els).every(e => e.focused === 0));
});
check('12 Source notes: labelled "Source notes published with the Week <completedWeek> snapshot:" and listed (<ul>, one <li> per note, text unchanged and escaped); no notes, no label', () => {
  const html = D.updatesHtml(data, 'x'), notes = data.sourceNotes;
  assert.ok(notes.length > 0);
  const want = `<h3>Input assumptions</h3><p class="pv-notes-label">Source notes published with the Week ${data.completedWeek} snapshot:</p><ul class="pv-notes">` +
    notes.map(x => `<li>${H.esc(x)}</li>`).join('') + '</ul><div class="table-region"';
  assert.ok(html.includes(want), 'label, list and then the table');
  assert.ok(!html.includes('<br>'), 'the notes are no longer joined with <br>');
  const d = fx(d => { d.completedWeek = 7; d.sourceNotes = ['n1 <i>', 'n2 & "q"']; });
  const h2 = D.updatesHtml(d, 'x');
  assert.ok(h2.includes('Source notes published with the Week 7 snapshot:') && h2.includes('<li>n1 &lt;i&gt;</li><li>n2 &amp; &quot;q&quot;</li>'), 'week from the data; text escaped');
  assert.ok(!h2.includes('<i>'), 'no raw markup');
  for (const none of [fx(d => { d.sourceNotes = []; }), fx(d => { delete d.sourceNotes; })]) {
    const h3 = D.updatesHtml(none, 'x');
    assert.ok(!h3.includes('Source notes published') && !h3.includes('<ul') && h3.includes('<h3>Input assumptions</h3>'));
  }
  assert.equal(D.model(data, 'x').notesLabel, 'Source notes published with the Week ' + data.completedWeek + ' snapshot:');
});

// ---------------------------------------------------------------- Seeding focus+selected (design 13, carried from 7a)
check('13 Seeding focus+selected: the CSS selector uses tr.tx-focus (the class txFocus sets), no longer tr.focused, with the same declaration; hybrid-preview.js sets that class', () => {
  const decl = '{background:color-mix(in srgb,var(--gold) 14%,color-mix(in srgb,var(--teal) 24%,var(--panel)))!important}';
  assert.ok(css.includes('.odds-heat tr.tx-focus.odds-outlook-selected-row th' + decl));
  assert.ok(!css.includes('.odds-heat tr.focused.odds-outlook-selected-row'));
  assert.ok(read('hybrid-preview.js').includes("classList.toggle('tx-focus'"), 'hybrid-preview.js toggles tx-focus');
});

// ====================================================================================================
// STEP 2b done (designs 9-13 above); nothing is added below this line.
// ====================================================================================================
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
