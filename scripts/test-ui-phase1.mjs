// FFFL-UI1 host test: UI handoff Phase 1 (quick fixes 1.1-1.10).
// Static and vm checks: sortTeamsAZ from odds-tracker.js (run in a vm), the phase note (suggestPhase run in a vm), and source checks for the Front Office
// region names, the Lineups default week, the What-If disclosure, the one h1 on #trends-page, the focus highlight hooks and the label table.
// Run from app/:  node scripts/test-ui-phase1.mjs
// Node built-ins only. One PASS line per check; exit code 1 on any failure.
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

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
const index = read('index.html'), preview = read('hybrid-preview.js'), scenario = read('hybrid-scenario.js'), league = read('hybrid-league.js');
const fo = read('front-office.js'), foCss = read('front-office.css'), pvCss = read('hybrid-preview.css'), tracker = read('odds-tracker.js');
const season = JSON.parse(read('data/season-2026.json'));

// odds-tracker.js is an IIFE over globalThis; with no document it only defines its functions and exports FFFL_ODDS_TRACKER.
function loadTracker() {
  const ctx = vm.createContext({ FFFL_ODDS: {} });
  vm.runInContext(tracker, ctx, { filename: 'odds-tracker.js' });
  return ctx.FFFL_ODDS_TRACKER;
}
const T = loadTracker();

// ---------------------------------------------------------------- 1.8 sortTeamsAZ
const EXPECTED_ORDER = ['Chuba Chuba Tuten', 'Dakstreet Boys', 'The Doug Judyz', 'Enchanted To Beat You', 'Game of Throws', 'Hot Chubb Time Machine',
  'THE MEG', 'OJ Glove Company', 'Rick Roller', 'Sir Nix-a-Lot', 'The WODfather', 'Wow'];
check('1.8 sortTeamsAZ is exported on FFFL_ODDS_TRACKER and gives the 12 names of data/season-2026.json in the expected order', () => {
  assert.equal(typeof T.sortTeamsAZ, 'function');
  assert.equal(season.teams.length, 12);
  assert.deepStrictEqual(plain(T.sortTeamsAZ(season.teams)).map(t => t.name), EXPECTED_ORDER);
});
check('1.8 sortTeamsAZ ignores case and a leading "The ", breaks ties by id and does not mutate its input', () => {
  const input = [{ id: 'z', name: 'the beta' }, { id: 'b', name: 'Alpha' }, { id: 'a', name: 'ALPHA' }, { id: 'c', name: 'The  Charlie' }, { id: 'd', name: 'Theodore' }];
  const copy = plain(input), out = T.sortTeamsAZ(input);
  assert.deepStrictEqual(plain(input), copy, 'input unchanged');
  assert.notEqual(out, input, 'a new array');
  assert.deepStrictEqual(plain(out).map(t => t.id), ['a', 'b', 'z', 'c', 'd'], 'alpha(a,b by id), beta, charlie, theodore');
  assert.deepStrictEqual(plain(T.sortTeamsAZ(out)).map(t => t.id), ['a', 'b', 'z', 'c', 'd'], 'sorting again changes nothing');
  assert.deepStrictEqual(plain(T.sortTeamsAZ([])), []);
});
check('1.8 the tracker pickers use sortTeamsAZ and keep each colour by the data index; the matrix and cards keep their order', () => {
  assert.equal((tracker.match(/sortTeamsAZ\(base\.teams\)\.map\(t=>\{const id=t\.id,i=ids\.indexOf\(id\);return `<label class="odds-team" style="--team-color:\$\{colors\[i\]\}">/g) || []).length, 2, 'Compare teams and outlook selector');
  assert.equal((tracker.match(/const sortTeamsAZ=/g) || []).length, 1, 'defined once');
  assert.ok(tracker.includes('ids.map((id,i)=>({id,i,seed:field?.[i]})).sort((a,b)=>a.seed-b.seed||a.i-b.i)'), 'seeding matrix order unchanged');
  assert.ok(tracker.includes('${outlookIds.map(card).join(\'\')}') && tracker.includes('outlookIds=ids.filter(id=>outlookChosen.has(id))'), 'outlook cards keep data order');
});
check('1.8 #team-focus and #watchTeam call FFFL_ODDS_TRACKER.sortTeamsAZ when present, else keep data order', () => {
  assert.ok(/function teamsAZ\(list\) \{ var T = globalThis\.FFFL_ODDS_TRACKER; return T && typeof T\.sortTeamsAZ === 'function' \? T\.sortTeamsAZ\(list\) : list; \}/.test(preview));
  assert.equal((preview.match(/teamsAZ\(st\.season\.teams\)\.forEach/g) || []).length, 2, 'syncTeams and setupTeams');
  assert.ok(/typeof T\.sortTeamsAZ === 'function' \? T\.sortTeamsAZ\(S\.data\.teams\) : S\.data\.teams/.test(scenario));
  assert.ok(scenario.includes('${watchTeams.map(t =>'));
});

// ---------------------------------------------------------------- 1.1 phase note
function suggestPhase() {
  const from = preview.indexOf('function suggestPhase(s) {'), to = preview.indexOf('function renderPhaseNote()');
  assert.ok(from > 0 && to > from, 'suggestPhase found');
  const ctx = vm.createContext({});
  vm.runInContext(preview.slice(from, to) + '\nthis.f = suggestPhase;', ctx);
  return (cw, rw) => plain(ctx.f({ completedWeek: cw, regularSeasonWeeks: rw }));
}
check('1.1 the phase reason agrees in number: "1 regular-season week remains", "2 regular-season weeks remain", no "(three or fewer)"', () => {
  const f = suggestPhase();
  assert.deepStrictEqual(f(13, 14), ['playoffs', 'Week 13 of 14 is final and 1 regular-season week remains, so seeding is still being decided.']);
  assert.deepStrictEqual(f(12, 14), ['playoffs', 'Week 12 of 14 is final and 2 regular-season weeks remain, so seeding is still being decided.']);
  assert.deepStrictEqual(f(11, 14), ['playoffs', 'Week 11 of 14 is final and 3 regular-season weeks remain, so seeding is still being decided.']);
  assert.equal(f(10, 14)[0], 'season');
  assert.equal(f(14, 14)[0], 'review');
  assert.equal(f(0, 14)[0], 'draft');
  assert.ok(!preview.includes('three or fewer'), 'source');
});
check('1.1 the default note reads "Suggested for this week: <phase>. <reason>"; the picked-phase branch is unchanged', () => {
  assert.ok(preview.includes("add(note, 'Suggested for this week: ' + PHASES[sug[0]] + '. ' + sug[1]);"));
  assert.ok(!preview.includes('Default phase:') && !preview.includes("'. Why: '"));
  assert.ok(preview.includes("'Showing the phase you picked. Suggested from the data: ' + PHASES[sug[0]] + '. '"));
});

// ---------------------------------------------------------------- 1.2 one h1 on #trends-page
check('1.2 #trends-page has exactly one h1, outside #trends-view, and hybrid-preview.js sets its text per route', () => {
  const from = index.indexOf('<section id="trends-page"'), to = index.indexOf('</section>', from), page = index.slice(from, to);
  assert.ok(from > 0 && to > from);
  assert.equal((page.match(/<h1[ >]/g) || []).length, 1, 'one h1');
  assert.ok(page.indexOf('<h1 class="pv-title"') >= 0 && page.indexOf('<h1') < page.indexOf('id="trends-view"'), 'before and outside #trends-view');
  assert.ok(preview.includes("$('trends-title').textContent = v === 'seeding' ? 'Seeding' : 'Playoff Trends';"));
  assert.ok(/<h1 class="pv-title" id="trends-title">Playoff Trends<\/h1>/.test(page));
});

// ---------------------------------------------------------------- 1.3 / 1.4 / 1.9 front-office.js
check('1.3 front-office.js no longer names every table "Scrollable analytics table"; regions get their section title or a caller label', () => {
  assert.ok(!fo.includes('Scrollable analytics table'));
  assert.ok(fo.includes('role="region" aria-label="${esc(label)}"'), 'table() takes a label');
  assert.ok(fo.includes("body.replace(/(class=\"fo-scroll\"[^>]*aria-label=\")\"/g,(m,a)=>a+esc(title)+(n++?' ('+n+')':'')+'\"')"), 'section() names the unnamed regions');
  for (const l of ['Overall grade components', 'Roster management breakdown', 'Verified exits by week', 'Missed games by player', 'Position coverage while held']) assert.ok(fo.includes("'" + l + "'"), l);
  assert.ok(fo.includes("seen[k]=(seen[k]||0)+1;if(seen[k]>1)e.setAttribute('aria-label',k+' ('+seen[k]+')')"), 'render() makes the names unique in a view');
});
check('1.3 the section/table naming code gives distinct non-empty names (section() and table() run in a vm)', () => {
  // Pull the two one-line definitions out of the IIFE and run them with the same esc().
  const esc = fo.match(/^const esc=.*$/m)[0], section = fo.match(/^const section=.*$/m)[0], table = fo.match(/^const table=.*$/m)[0];
  const ctx = vm.createContext({});
  vm.runInContext(`${esc}\n${section}\n${table}\nthis.section=section;this.table=table;`, ctx);
  const labels = html => [...html.matchAll(/class="fo-scroll"[^>]*aria-label="([^"]*)"/g)].map(m => m[1]);
  const two = ctx.section('Injury impact', ctx.table(['A'], [['1']]) + ctx.table(['B'], [['2']]));
  assert.deepStrictEqual(labels(two), ['Injury impact', 'Injury impact (2)']);
  const named = ctx.section('Manager report card', ctx.table(['A'], [['1']], undefined, 'Overall grade components') + ctx.table(['B'], [['2']]));
  assert.deepStrictEqual(labels(named), ['Overall grade components', 'Manager report card']);
  assert.ok(!labels(two).concat(labels(named)).includes('') && !two.includes('Scrollable analytics table'));
  assert.ok(ctx.table(['A'], []).includes('No qualifying records.') && !ctx.table(['A'], []).includes('fo-scroll'), 'an empty table is still a note');
});
check('1.4 Lineups with no week chosen opens the latest finalized week (completedWeek), else the last; a chosen week still wins', () => {
  assert.ok(fo.includes('let chosen=x.weeks.find(z=>z.week===week)||x.weeks.find(z=>z.week===p.completedWeek)||x.weeks.at(-1);'));
  assert.ok(!fo.includes('x.weeks.find(z=>z.hindsightReversibleLoss)||x.weeks.at(-1)'), 'the first-reversible-loss default is gone');
});
check('1.9 front-office.js marks leaderboard / skill rows and award cards for the current team after every render; CSS reuses the existing look', () => {
  assert.ok(fo.includes("root.querySelectorAll('tr,.fo-award').forEach(e=>e.classList.toggle('focused',[...e.querySelectorAll('[data-fo-team]')].some(b=>b.dataset.foTeam===id)));"));
  assert.ok(/\.fo-table tr\.focused td \{background:#173943\}/.test(foCss) && /\.fo-table tr\.focused td:first-child \{box-shadow:inset 3px 0 0 #f4c65e\}/.test(foCss));
  assert.ok(/\.fo-award\.focused \{background:#173943;box-shadow:inset 3px 0 0 #f4c65e\}/.test(foCss));
});
check('1.5 award titles wrap (CSS only)', () => {
  assert.ok(/\.fo-award h3 \{white-space:normal;overflow-wrap:anywhere;min-width:0\}/.test(foCss));
});

// ---------------------------------------------------------------- 1.9 league views
check('1.9 hybrid-league.js marks rows and cards after every render, the async weekly comparison and a focus change', () => {
  assert.ok(league.includes("querySelectorAll('tr, .pv-match, .pv-metric')") && league.includes("classList.toggle('focused'"));
  assert.ok(league.includes('function focusChanged(id) { S.focus = id; mark(id); }'));
  assert.equal((league.match(/\bmark\(\)/g) || []).length, 6, 'overview x2, open (cached and built), prior comparison, showWeek');
  assert.ok(league.includes("{ el.innerHTML = priorHtml(res.model); mark(); }"), 'the async #lgPrior table');
  assert.ok(/\.lg-table tr\.focused td\{background:#173943\}/.test(pvCss) && /\.pv-match\.focused,\.pv-metric\.focused\{background:#173943;box-shadow:inset 3px 0 0 var\(--gold\)\}/.test(pvCss));
});

// ---------------------------------------------------------------- 1.6 What-If footnotes
check('1.6 both What-If footnotes are still verbatim, in one closed <details> with the accessible name "About these figures"', () => {
  const a = 'Seed change compares with the unmodified forecast. Seeds 8–12 are out. Projected points decide record ties; winner-only picks are not guaranteed tiebreakers. Enter exact scores to test those.';
  const b = 'The bracket and standings are one projection: expected scores plus your picks. The odds column is a simulation estimate, the share of modeled seasons in which a team qualifies given your picks.';
  const from = scenario.indexOf('<details class="wi-about"'), to = scenario.indexOf('</details>', from), block = scenario.slice(from, to);
  assert.ok(from > 0 && to > from && block.includes('<summary aria-label="About these figures"'), 'details/summary');
  assert.ok(block.includes(a) && block.includes(b) && block.indexOf(a) < block.indexOf(b), 'both footnotes inside');
  assert.ok(scenario.includes("aboutOpen = $('scenarioResult').querySelector('.wi-about[open]') ? ' open' : ''"), 'closed by default, open state kept across re-renders');
  assert.equal((scenario.match(/<details class="wi-about"/g) || []).length, 1);
  assert.ok(scenario.indexOf('</table></div><details class="wi-about"') > 0, 'after the standings table, not before');
});

// ---------------------------------------------------------------- 1.7
check('1.7 #updates table header cells may wrap; the region keeps its own scroll', () => {
  assert.ok(/#updates \.simple-table th\{white-space:normal\}/.test(pvCss));
  assert.ok(!/#updates \.simple-table th\{white-space:nowrap\}/.test(pvCss));
  assert.ok(/\.table-region\{overflow:auto;/.test(pvCss));
});

// ---------------------------------------------------------------- 1.10 labels
check('1.10 index.html: "League awards" in the sub-nav and the original-app link; no "League Awards"; the unchanged-comments are corrected', () => {
  assert.ok(index.includes('id="sub-foawards" data-view="foawards" href="#foawards">League awards</a>'));
  assert.ok(index.includes('<a class="orig-link" href="classic.html#foawards">View in original app ↗</a>'), 'UI2: the page-header original-app link of League awards');
  assert.ok(!index.includes('League Awards'));
  assert.ok(!/unchanged front-office\.js|Front Office module \(FFFL-04a\), unchanged|Existing Trends module, unchanged logic/.test(index));
  assert.ok(index.includes('small shared Phase 1 edits') && index.includes('with small shared Phase 1 edits') && index.includes('odds-tracker.js has small shared Phase 1 edits'));
  assert.ok(index.includes('Metric help (FFFL-04a, choice B1), unchanged'), 'metric-help.js really is unchanged');
});
check('1.10 hybrid-preview.js: one label per destination in the Home links and PAGE.foawards', () => {
  for (const s of ["a('Report card', L.office, 'button primary')", "a('Leaderboard', L.leaderboard, 'button')", "a('League awards', L.awards, 'button')",
    "a('Lineups', L.lineups, 'button')", "a('Schedule luck', L.luck, 'button')", "a('What-If', L.whatif, 'button primary')",
    "['Playoff picture', L.overview], ['What-If', L.whatif]", "['Schedule & paths', L.schedule], ['Team outlook', L.team]",
    "['Draft & keepers', L.draft], ['Skill & opportunity', L.opportunity]", "['Report card', L.office], ['Schedule luck', L.luck]",
    "[['Report card', L.office], ['Lineups', L.lineups]]", "[['Skill & opportunity', L.opportunity]]"]) assert.ok(preview.includes(s), s);
  assert.ok(preview.includes("foawards: { title: 'League awards · FFFL Scenario Lab', skip: 'Skip to League awards content', target: 'fo-page', label: 'League awards content' }"));
  for (const s of ['League Awards', 'Open the playoff picture', 'Try a what-if', 'Check schedule & paths', 'See team outlook', 'Review draft & keepers', 'Open Draft & Keepers',
    'Check roster depth', 'Open Skill & opportunity', 'Open your report card', 'Open Report Card', 'See schedule luck', 'Schedule luck detail', 'Open What-If',
    "a('Lineup review'", "['Lineup review'", 'Open all 12']) assert.ok(!preview.includes(s), 'old label: ' + s);
});
check('1.10 front-office.js: h1 "League awards" and the Investigate links "Lineups", "Leaderboard", "League awards"', () => {
  assert.ok(fo.includes("v==='foawards'?'League awards':v==='foleague'?'Management leaderboards'"));
  assert.ok(fo.includes("['folineups','Lineups'],['foluck','Schedule luck'],['foleague','Leaderboard'],['foopportunity','Skill & opportunity'],['foawards','League awards']"));
  for (const s of ['League Awards', "['folineups','Weekly lineup review']", "['foleague','League comparison']"]) assert.ok(!fo.includes(s), 'old label: ' + s);
  assert.ok(fo.includes("section('League comparison'"), 'the section heading is not a link label and stays');
});

check('1.10 amendment: Managers, Playoff Trends, Seeding, Standings, Leaderboard and the Front Office buttons use one label per destination', () => {
  for (const s of ["a('Playoff Trends', L.trends, 'button'), a('Managers', L.managers, 'button')", "a('Playoff Trends', L.trends, 'button'), a('Seeding', L.seeding, 'button'), a('Managers', L.managers, 'button')",
    "a('Standings', L.standings, 'button'), a('Power rankings', L.rankings, 'button')", "['Roster moves', L.moves], ['Managers', L.managers]]", "[['Managers', L.managers]]"]) assert.ok(preview.includes(s), s);
  for (const s of ['Compare all 12 managers', 'Open all managers', "a('Open Playoff Trends'", "a('See every poll in Playoff Trends'", "a('Seed outlook'", "a('Full standings'"]) assert.ok(!preview.includes(s), 'old label: ' + s);
  assert.ok(league.includes("gradesLink: 'Leaderboard',") && league.includes('${esc(TEXT.gradesLink)}') && !league.includes('Manager grades: Front Office'), 'Standings page link');
  assert.ok(league.includes('gradesHref'), 'gradesHref kept');
  for (const s of ['data-view="fodraft">Draft & keepers ›</button>', 'data-view="foopportunity">Skill & opportunity ›</button>', 'data-view="frontoffice">Report card ›</button>']) assert.ok(fo.includes(s), s);
  for (const s of ['Review draft picks and position coverage', 'Explore skill & opportunity', 'Full manager report card']) assert.ok(!fo.includes(s), 'old label: ' + s);
});

// ---------------------------------------------------------------- correction round: regression tests
check('regression (test-hybrid-data.mjs:449): the FFFL-03d CSS block keeps only #updates / menu rules; the UI1 .focused and .wi-about rules sit outside it, before the FFFL-03c block', () => {
  const css = pvCss;   // the same extraction as test-hybrid-data.mjs
  const iNew = css.indexOf('FFFL-03d'), iImpact = css.indexOf('FFFL-03c');
  assert.ok(iNew > 0 && iImpact > iNew);
  const iEnd = css.indexOf('*/', iNew), comment = css.slice(iNew, iEnd);
  assert.ok(!comment.includes('FFFL-03c') && !comment.includes('FFFL-04b'));
  const block = css.slice(iEnd + 2, css.lastIndexOf('/*', iImpact)).replace(/@media[^{]*\{/g, '');
  assert.ok(!block.includes('text-transform'));
  const rules = [...block.matchAll(/([^{}]+)\{[^}]*\}/g)].map(x => x[1].trim()).filter(Boolean);
  assert.ok(rules.length >= 8);
  for (const r of rules) for (const sel of r.split(',')) assert.ok(/#page-updates|#updates|\.nav-toggle|\.nav-js/.test(sel), 'scoped: ' + sel.trim());
  assert.ok(!block.includes('.wi-about') && !block.includes('.focused') && !block.includes('UI1 1.9') && !block.includes('UI1 1.6'), 'UI1 rules are outside the block');
  for (const s of ['.wi-about{', '.lg-table tr.focused td{', '.pv-match.focused,.pv-metric.focused{']) { const i = css.indexOf(s); assert.ok(i > 0 && i < iNew, s + ' sits before the FFFL-03d block'); }
  assert.equal(css.split('FFFL-03c').length - 1, 1, 'one FFFL-03c marker');
  assert.ok(css.indexOf('#updates .simple-table th{white-space:normal}') > iNew && css.indexOf('#updates .simple-table th{white-space:normal}') < css.lastIndexOf('/*', iImpact), '1.7 stays in the #updates block');
});
check('regression (test-hybrid-switch.mjs:261): hybrid-league.js mounted with containers that have no querySelectorAll renders, reopens from cache and takes a focus change without throwing', () => {
  assert.ok(league.includes("if (!C[v] || typeof C[v].querySelectorAll !== 'function') return;"), 'the guard is in mark()');
  const ctx = vm.createContext({ document: { createElement: () => ({ children: [], className: '', textContent: '', appendChild(x) { this.children.push(x); } }), getElementById: () => null }, fetch: () => Promise.reject(new Error('no network')) });
  for (const f of ['engine.js', 'espn-overlay.js', 'odds-history.js', 'hybrid-scenario.js', 'hybrid-league.js']) vm.runInContext(read(f), ctx, { filename: f });
  const el = () => ({ innerHTML: '', addEventListener() {}, replaceChildren(n) { this.shown = n; } });
  const C = { overview: el(), standings: el(), rankings: el(), results: el() };
  const input = { data: JSON.parse(JSON.stringify(season)), label: 'test' };
  const view = ctx.FFFL_HYBRID_LEAGUE.mount({ containers: C, getInput: () => input, getFocus: () => 'dak', setFocus() {}, navigate() {} });
  view.open('standings');
  assert.ok(C.standings.innerHTML.includes('Current standings'), 'built');
  view.open('standings');   // cached view: mark() runs again
  view.focusChanged('wod');
  view.open('results');
  assert.equal(view.isReady('standings'), true);
});

// ---------------------------------------------------------------- frozen file
check('classic.html is still the original, byte for byte', () => {
  assert.equal(sha256(readBuf('classic.html')), CLASSIC_SHA);
});

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) { console.log('FAILED'); process.exitCode = 1; } else console.log('ALL PASS');
