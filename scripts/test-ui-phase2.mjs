// FFFL-UI2 host test: UI handoff Phase 2 (desktop navigation and page chrome).
// Static and vm checks: the one-row header with seven groups and the aria-current mapping, the status line and its Details panel (fmtShort and fmtDay run in a vm),
// the sub-page chips of each group (Home phases keep tab semantics), the Display button with Width, the header "?" that opens the Stats guide, the page header with
// "View in original app" on every subpage, the Front Office compact mode (classic output unchanged), the Trends label and the placement of the new CSS.
// Run from app/:  node scripts/test-ui-phase2.mjs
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

let failed = 0, passed = 0;
const names = [];
function check(name, fn) {
  names.push(name);
  try { fn(); passed++; console.log('PASS ' + name); }
  catch (e) { failed++; console.log('FAIL ' + name + ': ' + (e && e.message ? e.message.split('\n')[0] : e)); }
}

const CLASSIC_SHA = '0f1e2739e181be732ff3d952a9cce5fcf8c03d15694abac4f517a1c569ef8bee';
const METRIC_HELP_SHA = 'aa27d0b1f24add4c713ca80b920627525546ff2d03272034a8d430a52b286eba';   // Phase 5 added three Sim. aliases; test-ui-phase5 checks they are the only change; T1 re-pin (old pin df0efa62)
const FO_CSS_SHA = '1e5a5d118656f15c9191f36e043d27d05eb1411a488460feb08bd9fb73c51c85';
const html = read('index.html'), body = noHtmlComments(html), js = read('hybrid-preview.js'), css = resolveTokens(read('hybrid-preview.css'));
const fo = read('front-office.js'), hfo = read('hybrid-frontoffice.js'), tracker = read('odds-tracker.js');

// The 22 route views of the hybrid, in the order of the nav groups.
const GROUPS = [
  ['Home', 'index.html#home', 'nav-home', 'home'],
  ['Playoffs', 'index.html#overview', 'nav-overview', 'overview trends seeding impact'],
  ['What-If', 'index.html#scenario', 'nav-scenario', 'scenario'],
  ['Teams', 'index.html#team', 'nav-team', 'team schedule rooting'],
  ['League', 'index.html#standings', 'nav-standings', 'standings rankings results managers'],
  ['Front Office', 'index.html#frontoffice', 'nav-frontoffice', 'frontoffice foleague fodraft fomoves folineups foluck foopportunity foawards'],
  ['Data', 'index.html#updates', 'nav-updates', 'updates']
];
const FRONT = ['frontoffice', 'foleague', 'fodraft', 'fomoves', 'folineups', 'foluck', 'foopportunity', 'foawards'];
const ALL_VIEWS = ['home', 'overview', 'trends', 'seeding', 'impact', 'scenario', 'team', 'schedule', 'rooting', 'standings', 'rankings', 'results', 'managers', 'updates', ...FRONT];
const section = (src, open, close) => { const i = src.indexOf(open); assert.ok(i >= 0, 'found ' + open); const j = src.indexOf(close, i); assert.ok(j > i, 'closed ' + open); return src.slice(i, j); };
const attrs = tag => Object.fromEntries([...tag.matchAll(/\s([a-z-]+)="([^"]*)"/g)].map(m => [m[1], m[2]]));

function routeTable() {
  const m = js.match(/var ROUTES = (\{[\s\S]*?\});/), f = js.match(/function viewFromHash\(\) \{[\s\S]*?\n  \}/);
  assert.ok(m && f, 'ROUTES and viewFromHash found');
  const ctx = vm.createContext({ location: { hash: '' } });
  vm.runInContext('var ROUTES = ' + m[1] + ';\n' + f[0], ctx);
  return { view: id => { ctx.location.hash = id === null ? '' : '#' + id; return vm.runInContext('viewFromHash()', ctx); }, values: vm.runInContext('Object.keys(ROUTES).map(function (k) { return ROUTES[k]; })', ctx) };
}

// ---------------------------------------------------------------- 1 header: one row, seven groups, aria-current
const nav = section(html, '<nav class="shell-nav"', '</nav>');
const navLinks = [...nav.matchAll(/<a href="([^"]+)" id="([^"]+)" data-views="([^"]+)"( aria-current="page")?>([^<]+)<\/a>/g)].map(m => ({ href: m[1], id: m[2], views: m[3], current: !!m[4], label: m[5] }));
check('header: exactly seven nav groups in order Home, Playoffs, What-If, Teams, League, Front Office, Data, with the card hrefs, ids and data-views', () => {
  assert.equal((nav.match(/<a /g) || []).length, 7, 'seven links');
  assert.equal(navLinks.length, 7, 'every link has href, id and data-views');
  assert.deepEqual(navLinks.map(l => [l.label, l.href, l.id, l.views]), GROUPS);
  assert.equal(navLinks.filter(l => l.current).length, 1, 'one static aria-current (Home)');
  assert.ok(navLinks[0].current);
});
check('header: the data-views of the seven groups cover all 22 route views exactly once, and they are the values of ROUTES', () => {
  const all = navLinks.flatMap(l => l.views.split(' '));
  assert.equal(all.length, 22);
  assert.equal(new Set(all).size, 22, 'no view in two groups');
  assert.deepEqual([...all].sort(), [...ALL_VIEWS].sort());
  const { values } = routeTable();
  assert.deepEqual([...new Set(values)].sort(), [...ALL_VIEWS].sort(), 'the groups name exactly the views ROUTES can open');
});
check('routes: #odds resolves to trends, every group view opens itself, an unknown id shows Home', () => {
  const { view } = routeTable();
  assert.equal(view('odds'), 'trends');
  for (const v of ALL_VIEWS) assert.equal(view(v), v, '#' + v);
  assert.equal(view('nothing'), 'home');
  assert.equal(view(null), 'home');
});
check('header: showView sets aria-current from data-views on the nav links and from data-view on the chips; no other loop sets it on the nav', () => {
  assert.ok(js.includes("document.querySelectorAll('.shell-nav a[data-views]').forEach(function (n) {"));
  assert.ok(js.includes("if (n.dataset.views.split(' ').indexOf(v) >= 0) n.setAttribute('aria-current', 'page'); else n.removeAttribute('aria-current');"));
  assert.ok(js.includes("document.querySelectorAll('.teams-subnav a[data-view]').forEach(function (n) {"));
});
check('header: the logo links to index.html#home with an accessible name; the header has one row (head-row) and no Original app item; the footer still links classic.html', () => {
  const header = section(html, '<header class="score-header">', '</header>');
  assert.ok(header.includes('<div class="head-row">'));
  const brand = section(header, '<div class="brand">', '</div>');
  const a = attrs(brand.match(/<a class="brand-link"[^>]*>/)[0]);
  assert.equal(a.href, 'index.html#home');
  assert.equal(a['aria-label'], 'FFFL Scenario Lab, Home');
  assert.ok(brand.includes('<img class="stadium-logo"'), 'the logo image is inside the link');
  assert.ok(!header.includes('classic.html') && !/original app/i.test(noHtmlComments(header)), 'no Original app item in the header');
  assert.ok(!nav.includes('classic.html') && !/original app/i.test(nav.match(/aria-label="[^"]*"/)[0]));
  assert.ok(/<footer class="hybrid-footer">[^<]*<a href="classic\.html">Open the original app<\/a><\/footer>/.test(body), 'the footer link stays');
  assert.ok(html.indexOf('id="nav-toggle"') > html.indexOf('</div>', html.indexOf('<div class="header-tools">')) && html.indexOf('id="nav-toggle"') < html.indexOf('<nav class="shell-nav"'), 'Menu button between the tools and the nav');
});

// ---------------------------------------------------------------- 2 status line and Details
check('status line: #freshness is a polite live region; the Details button and panel sit outside it with aria-expanded and aria-controls', () => {
  const f = html.match(/<div id="freshness"[^>]*>[^<]*<\/div>/);
  assert.ok(f, 'freshness element has only text');
  const fa = attrs(f[0]);
  assert.equal(fa.role, 'status');
  assert.equal(fa['aria-live'], 'polite');
  const b = html.match(/<button[^>]*id="status-details-btn"[^>]*>/)[0], ba = attrs(b);
  assert.equal(ba['aria-expanded'], 'false');
  assert.equal(ba['aria-controls'], 'status-details');
  assert.ok(/\shidden[\s>]/.test(b), 'hidden until a snapshot is loaded');
  const p = html.match(/<div id="status-details"[^>]*>/)[0];
  assert.ok(/\shidden[\s>]/.test(p) && /class="status-details"/.test(p));
  assert.ok(html.indexOf('id="status-details-btn"') > html.indexOf('id="freshness"') + f[0].length - 10, 'the button follows the live region');
});
check('status line: the Details script toggles aria-expanded and the panel, Escape closes it with focus on the button; non-live states and markers keep their wording', () => {
  assert.ok(js.includes("btn.setAttribute('aria-expanded', String(open));") && js.includes('panel.hidden = !open;'));
  assert.ok(js.includes("btn.addEventListener('click', function () { setDetails(panel.hidden); });"));
  assert.ok(js.includes("if (e.key !== 'Escape' || panel.hidden) return;") && js.includes('setDetails(false); btn.focus();'));
  const i = js.indexOf('function renderFreshness()'), fn = js.slice(i, js.indexOf('// Details disclosure', i));
  for (const s of ["'Updated ' + fmtShort(Date.parse(st.espn.collectedAt))", "'◐ ' + label", "'◐ ' + offline", "'✕ ESPN forecast timestamp unavailable'", "'⚠ Stale projections'", "'Odds unavailable'", "'Bundled offline copy (published files could not be fetched, for example when opened from a file)'",
    "(st.input.preview ? 'LOCAL PREVIEW · ' : '') + st.input.label", "'✕ Data unavailable: the published snapshot could not be loaded and no bundled offline copy was found.'",
    "'Forecast polling ended for the season'", "'Not part of this snapshot'"]) assert.ok(fn.includes(s), s);
  for (const k of ['Source', 'Snapshot', 'ESPN forecast checked', 'Odds poll']) assert.ok(fn.includes("fact('" + k + "'"), 'Details holds ' + k);
  assert.ok(!js.includes('fmtTime') && !/toLocaleString\(\)/.test(fn), 'one time format, no seconds, in the status line and Details');
  assert.ok(js.includes("p('Chance to make the playoffs (latest poll, week ' + st.odds.week + ')')") && !js.includes("(poll of '"), "Home's repeated poll timestamp is gone");
});
check('status line: fmtShort gives "Dec 9, 4:02 PM" (no seconds) and fmtDay gives "Dec 8", run in a vm', () => {
  const src = js.slice(js.indexOf('function fmtShort(ms) {'), js.indexOf('function fmtAge(ms) {'));
  assert.ok(src.includes('function fmtShort') && src.includes('function fmtDay'));
  const ctx = vm.createContext({});
  vm.runInContext(src + '\nthis.fmtShort = fmtShort; this.fmtDay = fmtDay;', ctx);
  const t = new Date(2026, 11, 9, 16, 2, 38).getTime();
  const s = ctx.fmtShort(t);
  assert.equal(s, 'Dec 9, 4:02 PM');
  assert.ok(!/\d:\d\d:\d\d/.test(s) && !/[  ]/.test(s), 'no seconds and only plain spaces');
  assert.equal(ctx.fmtShort(NaN), 'unknown time');
  assert.equal(ctx.fmtDay('2026-12-08'), 'Dec 8');
  assert.equal(ctx.fmtDay('not a date'), 'not a date');
  assert.ok(/^[A-Z][a-z]{2} \d{1,2}$/.test(ctx.fmtDay('2026-12-09T15:00:00Z')), 'a timestamp is shown as a short date');
  assert.ok(js.includes('formatTime: fmtShort') && js.includes('formatDay: fmtDay') && js.includes('compact: true'), 'handed to the Front Office mount');
});

// ---------------------------------------------------------------- 3 chips
function chips(id, order, hrefOf) {
  const block = section(html, '<nav id="' + id + '"', '</nav>');
  assert.equal((html.match(new RegExp('id="' + id + '"', 'g')) || []).length, 1, 'one element with the id ' + id);
  assert.ok(/class="[^"]*\bteams-subnav\b/.test(block.split('>')[0]), 'keeps teams-subnav for the aria-current loop');
  const links = [...block.matchAll(/<a [^>]*>/g)].map(m => attrs(m[0]));
  assert.deepEqual(links.map(l => l['data-view']), order);
  assert.deepEqual(links.map(l => l.href), order.map(hrefOf));
  assert.deepEqual(links.map(l => l.id), order.map(v => 'sub-' + v));
  for (const l of links) assert.equal(l.class, 'button');
}
check('chips: Playoffs (#playoffs-subnav) has overview, trends, seeding, impact; Teams has team, schedule, rooting', () => {
  chips('playoffs-subnav', ['overview', 'trends', 'seeding', 'impact'], v => 'index.html#' + v);
  chips('teams-subnav', ['team', 'schedule', 'rooting'], v => 'index.html#' + v);
});
check('chips: League (#league-subnav) has standings, rankings, results, managers; Front Office keeps the id "subnav" with its eight #<id> chips', () => {
  chips('league-subnav', ['standings', 'rankings', 'results', 'managers'], v => 'index.html#' + v);
  chips('subnav', FRONT, v => '#' + v);
  assert.ok(js.includes("$('league-subnav').classList.toggle('hidden', !(v === 'standings' || v === 'rankings' || v === 'results' || v === 'managers'));"));
  assert.ok(js.includes("$('teams-subnav').classList.toggle('hidden', !(v === 'team' || v === 'schedule' || v === 'rooting'));"));
  assert.ok(js.includes("$('playoffs-subnav').classList.toggle('hidden', !(v === 'overview' || v === 'trends' || v === 'seeding' || v === 'impact'));"));
  assert.ok(fo.includes("document.querySelector('#subnav [data-view=folineups]')"), 'the Front Office week buttons still click a chip of #subnav');
  assert.ok(/\.teams-subnav \.button\[aria-current=page\]\{[^}]*color:var\(--gold\)/.test(css), 'the current chip is gold');
  assert.ok(/\.teams-subnav \.button\{[^}]*height:36px[^}]*border-radius:18px[^}]*font-size:14px[^}]*font-weight:650/.test(css), '36 px pill, 14 px, weight 650');
});
check('chips: Home phases stay a tablist with four tabs (aria-selected, aria-controls, roving tabindex) and arrow-key handling', () => {
  const tl = section(html, '<div id="phase-tabs"', '</div>');
  assert.equal(attrs(tl.split('>')[0] + '>').role, 'tablist');
  const tabs = [...tl.matchAll(/<button [^>]*>/g)].map(m => attrs(m[0]));
  assert.deepEqual(tabs.map(t => t['data-phase']), ['playoffs', 'season', 'draft', 'review']);
  for (const t of tabs) {
    assert.equal(t.role, 'tab');
    assert.ok(t['aria-selected'] === 'false' || t['aria-selected'] === 'true');
    assert.equal(t['aria-controls'], 'workspace');
    assert.ok(t.tabindex === '-1' || t.tabindex === '0');
  }
  const i = js.indexOf('function wireTabs()'), w = js.slice(i, js.indexOf('\n  }\n', i));
  for (const k of ['ArrowRight', 'ArrowLeft', "'Home'", "'End'"]) assert.ok(w.includes(k), k);
  assert.ok(w.includes("querySelectorAll('#phase-tabs [role=tab]')"));
  assert.ok(js.includes("b.setAttribute('aria-selected', String(on));") && js.includes('b.tabIndex = on ? 0 : -1;'));
  assert.ok(/#phase-tabs button\{[^}]*height:36px[^}]*border-radius:18px/.test(css), 'same chip look');
});

// ---------------------------------------------------------------- 4 Display
check('Display: the button has aria-haspopup, aria-expanded and aria-controls; the popover holds Standard and Wide with aria-pressed', () => {
  const b = attrs(html.match(/<button[^>]*id="display-btn"[^>]*>/)[0]);
  assert.equal(b['aria-haspopup'], 'true');
  assert.equal(b['aria-expanded'], 'false');
  assert.equal(b['aria-controls'], 'display-pop');
  assert.ok(html.includes('aria-controls="display-pop">Display · Wide · 100%</button>'), 'default label (UI6: width and size)');
  const popTag = html.match(/<div id="display-pop"[^>]*>/)[0];
  assert.ok(/role="group"/.test(popTag) && /\shidden[\s>]/.test(popTag));
  const pop = section(html, '<div id="display-pop"', '<button type="button" id="refresh"');
  const seg = [...pop.matchAll(/<button [^>]*>([^<]*)<\/button>/g)].map(m => ({ a: attrs(m[0]), t: m[1] }));
  const wseg = seg.filter(s => s.a['data-width']);   // UI6: the popover also holds the Size buttons and Reset
  assert.deepEqual(wseg.map(s => [s.a['data-width'], s.t]), [['standard', 'Standard'], ['wide', 'Wide'], ['full', 'Full']]);
  for (const s of wseg) assert.ok(s.a['aria-pressed'] === 'true' || s.a['aria-pressed'] === 'false');
  assert.equal(body.match(/data-width=/g).length, 3, 'no other width control (the old toggle is gone)');
  assert.ok(!body.includes('width-toggle') && !css.includes('.width-toggle'));
});
check('Display: the label is built from the width, the buttons set the same width setting, Escape and outside click close it with focus back; no new storage key', () => {
  assert.ok(js.includes("db.textContent = 'Display · ' + WIDTHS[ui.width] + ' · ' + (ui.size === 'auto' ? 'Auto ' + shown + '%' : shown + '%');"));
  assert.ok(js.includes("document.querySelectorAll('#display-pop [data-width]').forEach(function (b) { b.setAttribute('aria-pressed', String(b.dataset.width === ui.width)); });"));
  assert.ok(js.includes("b.addEventListener('click', function () { setWidth(b.dataset.width, true); })"));
  assert.ok(js.includes("if (e.key === 'Escape' && !pop.hidden) setOpen(false, true);") && js.includes('if (!open && focusBack) btn.focus();'));
  assert.ok(js.includes('if (pop.hidden || pop.contains(e.target) || btn.contains(e.target)) return;'), 'outside click');
  assert.ok(js.includes('safeSet({ team: ui.team, width: ui.width, size: ui.size, phase: ui.userPhase ? ui.phase : null })'), 'the stored fields (UI6 adds size)');
  assert.equal((js.match(/localStorage\.setItem/g) || []).length, 3, 'the two existing writes plus the UI4a table write (tableSave)');
  assert.equal((js.match(/'fffl-/g) || []).length, 3, 'two quoted fffl- keys plus the UI4a fffl-table-v1: prefix');
  assert.deepEqual([...new Set([...js.matchAll(/'(fffl-[a-z0-9-]+)'/g)].map(x => x[1]))].sort(), ['fffl-hybrid-preview-v1', 'fffl-portal-v1']);
  assert.ok(/body\.standard\{--max:1160px\}/.test(css) && /--max:1500px/.test(css), 'Standard 1160, Wide 1500');
  assert.ok(!/max-width:(1280|1100|1850)px/.test(css.replace(/@media\([^)]*\)/g, '')), 'the old per-family widths are gone');
});

// ---------------------------------------------------------------- 5 "?"
check('"?": #help-btn has aria-label "Stats guide" and activates the hidden .mh-launch; the corner launcher is hidden here only; metric-help.js is pinned to the Phase 5 version and front-office.css is unchanged', () => {
  const h = attrs(html.match(/<button[^>]*id="help-btn"[^>]*>/)[0]);
  assert.equal(h['aria-label'], 'Stats guide');
  assert.ok(html.includes('aria-label="Stats guide" title="Stats guide">?</button>'));
  const i = js.indexOf('function wireHelp()'), w = js.slice(i, js.indexOf('\n  }\n', i));
  assert.ok(w.includes("$('help-btn')") && w.includes("document.querySelector('.mh-launch')") && w.includes('launch.click();') && w.includes('b.focus();'));
  assert.ok(js.includes('wireHelp();'));
  assert.ok(css.includes('.mh-launch{display:none!important}'), 'hidden by hybrid-preview.css');
  assert.ok(read('metric-help.js').includes('mh-launch'), 'the unchanged module still adds the launcher');
  assert.equal(sha256(readBuf('metric-help.js')), METRIC_HELP_SHA, 'metric-help.js is the Phase 5 version');
  assert.equal(sha256(readBuf('front-office.css')), FO_CSS_SHA, 'front-office.css unchanged');
});

// ---------------------------------------------------------------- 6 page header and "View in original app"
const PAGES = [
  ['overview', 'Playoff picture', 'Projected seeds, first round and upcoming matchups.'],
  ['scenario', 'What-If Playoff Machine', 'Pick winners and see the projected bracket, standings and simulated odds.'],
  ['team', 'Team outlook', 'Seed range, odds and grade for the focus team.'],
  ['schedule', 'Schedule &amp; paths', 'Remaining games and what each result does to the odds.'],
  ['rooting', 'Rooting guide', 'Which other results help the focus team most.'],
  ['standings', 'Standings', 'Record, points for and against, and seed today.'],
  ['rankings', 'Power rankings', 'CFP-style rankings and how they moved.'],
  ['results', 'Results', 'Scores by week, and the matchups still to play.'],
  ['managers', 'Managers', 'All 12 teams side by side.'],
  ['impact', 'Live impact', 'How live scoring moves playoff odds during games.'],
  ['updates', 'Data &amp; Settings', 'Weekly archives, exports and forecast inputs.'],
  ['frontoffice', 'Report card', 'Manager grade and the evidence behind it.'],
  ['foleague', 'Leaderboard', 'Management outcomes ranked across the league.'],
  ['fodraft', 'Draft &amp; keepers', 'Draft and keeper returns against round peers.'],
  ['fomoves', 'Roster moves', 'Waiver, free-agent and trade moves, and the players released.'],
  ['folineups', 'Lineups', 'Weekly lineups against the best legal lineup.'],
  ['foluck', 'Schedule luck', 'Wins against all-play expectation.'],
  ['foopportunity', 'Skill &amp; opportunity', 'Outcome index, roster depth and close games.'],
  ['foawards', 'League awards', 'Season award leaders.']
];
check('page header: each of the 19 ported and Front Office pages has exactly one h1 with the card text, one p.page-desc with the card description and one "View in original app" link (Managers two)', () => {
  assert.equal(PAGES.length, 19);
  for (const [id, h1, desc] of PAGES) {
    const open = '<div id="page-' + id + '"';
    const wrap = section(body, open, '<div id="' + id + '"');
    assert.equal((wrap.match(/<h1[ >]/g) || []).length, 1, 'one h1 ' + id);
    assert.ok(wrap.includes('<h1 class="pv-title">' + h1 + '</h1>'), 'h1 ' + id);
    assert.equal((wrap.match(/<p class="page-desc"/g) || []).length, 1, 'one description ' + id);
    assert.ok(wrap.includes('<p class="page-desc">' + desc + '</p>'), 'description ' + id);
    assert.ok(wrap.includes('<div class="page-head-links">'), 'links area ' + id);
    const links = [...wrap.matchAll(/<a class="orig-link" href="([^"]+)">([^<]*)<\/a>/g)].map(m => [m[1], m[2]]);
    if (id === 'managers') assert.deepEqual(links, [['classic.html#standings', 'View Standings in original app ↗'], ['classic.html#foleague', 'View Leaderboard in original app ↗']]);
    else assert.deepEqual(links, [['classic.html#' + id, 'View in original app ↗']], 'link ' + id);
    assert.equal((wrap.match(/<a /g) || []).length, links.length, 'no other link in the header of ' + id);
  }
});
check('page header: Trends and Seeding share one header (h1, description, link) whose text and fragment showView sets by mode', () => {
  const page = section(body, '<section id="trends-page"', '<div id="trends-view"');
  assert.equal((page.match(/<h1[ >]/g) || []).length, 1);
  assert.ok(page.includes('<h1 class="pv-title" id="trends-title">Playoff Trends</h1>'));
  assert.ok(page.includes('<p class="page-desc" id="trends-desc">Playoff odds over time from every published poll.</p>'));
  assert.ok(page.includes('<a class="orig-link" id="trends-link" href="classic.html#odds">View in original app ↗</a>'));
  assert.equal((page.match(/<a /g) || []).length, 1);
  assert.ok(js.includes("$('trends-title').textContent = v === 'seeding' ? 'Seeding' : 'Playoff Trends';"));
  assert.ok(js.includes("$('trends-desc').textContent = v === 'seeding' ? 'Seed-by-seed odds for all 12 teams.' : 'Playoff odds over time from every published poll.';"));
  assert.ok(js.includes("$('trends-link').hash = v === 'seeding' ? '#seeding' : '#odds';"));
  assert.ok(!js.includes('trends-link-odds') && !js.includes('trends-link-seeding'), 'the two mode links are gone');
});
check('page header: 20 static h1 (19 pages and Trends), 21 original-app links, every one to classic.html#<id>; no "Back to Home" and no "in the original app" left in the markup', () => {
  assert.equal((body.match(/<h1[ >]/g) || []).length, 20);
  const links = [...body.matchAll(/<a class="orig-link"[^>]*href="([^"]+)"/g)].map(m => m[1]);
  assert.equal(links.length, 21);
  for (const l of links) assert.ok(/^classic\.html#(odds|[a-z]+)$/.test(l), l);
  const fragments = links.map(l => l.replace(/^classic\.html#/, ''));
  assert.equal(new Set(fragments).size, 19, 'the 21 links reduce to 19 distinct fragments (standings and foleague appear twice because Managers links to them)');
  assert.deepEqual([...new Set(fragments)].sort(), [...PAGES.map(p => p[0]).filter(id => id !== 'managers'), 'odds'].sort(), 'every page id once, Managers pointing at standings and foleague');
  assert.ok(!/Back to Home/.test(body) && !body.includes('in the original app'), 'the old link pairs are gone');
  assert.ok(!body.includes('view-links') && !body.includes('trends-links'), 'the old link rows are gone');
  assert.ok(!/a\('Back to Home'/.test(js), 'no Back to Home link built by the script');
  assert.equal((body.match(/classic\.html/g) || []).length, 21 + 2 + 1, '21 page links, the noscript link (href and text) and the footer link');
  assert.equal((body.match(/Open the original app/g) || []).length, 1, 'the footer link');
});

// ---------------------------------------------------------------- 7 Front Office compact mode
check('Front Office: front-office.js keeps the original banner template verbatim for the non-compact branch and writes class "fo-hero" only in compact mode', () => {
  const BANNER = `<div class="fo-banner"><div><div class="fo-eyebrow">FRONT OFFICE · THROUGH WEEK \${p.completedWeek}</div><h1>\${esc(v==='foawards'?'League awards':v==='foleague'?'Management leaderboards':names[id])}</h1><p>\${esc(v==='foawards'?'The season’s leaders, updated with the data.':v==='foleague'?'Compare measurable management outcomes across all 12 teams.':'Roster management outcomes, evidence and opportunities.')}</p></div><div class="fo-stamp">\${esc(new Date(p.generatedAt).toLocaleString())}</div></div>`;
  assert.ok(fo.includes('header=C?`<p class="fo-hero">'), 'compact branch');
  assert.ok(fo.includes(':`' + BANNER + '`;'), 'the original banner is the else branch, byte for byte');
  assert.equal(fo.split('fo-banner').length - 1, 1, 'the banner class is written once');
  assert.ok(fo.includes("const C=globalThis.FFFL_FRONT_OFFICE.compact,header="), 'compact comes from the global only');
  const hero = fo.slice(fo.indexOf('header=C?`') + 'header=C?`'.length, fo.indexOf('`:`' + BANNER.slice(0, 30)));
  assert.ok(hero.startsWith('<p class="fo-hero">') && hero.endsWith('</p>') && !hero.includes('<h1'), 'one paragraph, no h1');
  assert.ok(hero.includes("'All '+d.teams.length+' teams'") && hero.includes("' · through Week '+p.completedWeek") && hero.includes("' · updated '+C.formatDay(p.generatedAt)"), 'hero text');
});
check('Front Office: hybrid-frontoffice.js sets compact only when opts.compact; classic.html is byte-identical and nothing in the original sets it', () => {
  assert.ok(hfo.includes('if (root.FFFL_FRONT_OFFICE && opts.compact) root.FFFL_FRONT_OFFICE.compact = { formatDay: opts.formatDay };'));
  assert.equal((hfo.match(/\.compact\b/g) || []).length, 1 + (hfo.match(/opts\.compact/g) || []).length, 'compact is assigned once');
  assert.equal(sha256(readBuf('classic.html')), CLASSIC_SHA, 'classic.html unchanged');
  for (const f of ['classic.html', 'app.js', 'metric-help.js']) assert.ok(!/FFFL_FRONT_OFFICE\.compact/.test(read(f)), f + ' never sets compact');
  assert.ok(js.includes('compact: true,'), 'only index.html asks for it');
  assert.ok(css.includes('.fo-hero{'), 'hero style');
});

// ---------------------------------------------------------------- 8 Trends label
check('Trends: the reload button says "Reload poll history" and "Refresh history" is gone', () => {
  assert.ok(tracker.includes('<button type="button" data-odds-refresh>Reload poll history</button>'));
  assert.ok(!tracker.includes('Refresh history') && !js.includes('Refresh history') && !html.includes('Refresh history'));
});

// ---------------------------------------------------------------- 9 CSS placement
check('CSS placement: the Phase 2 chrome sits before the FFFL-04b block; the FFFL-03d block keeps only #updates / menu rules (replica of test-hybrid-data.mjs); the FFFL-03c block keeps only #page-impact rules (replica of test-hybrid-impact.mjs)', () => {
  const iP2 = css.indexOf('Phase 2 page chrome'), i04b = css.indexOf('FFFL-04b'), iNew = css.indexOf('FFFL-03d'), iImpact = css.indexOf('FFFL-03c');
  assert.ok(iP2 > 0 && iP2 < i04b && i04b < iNew && iNew < iImpact, 'order: Phase 2 chrome, 04b, 03d, 03c');
  for (const sel of ['.page-head{', '.page-desc{', '.orig-link{', '.fo-hero{', '.teams-subnav .button{', '.mh-launch{', '.display-pop{', '.status-details{', '.help-btn{', '.shell-nav a[aria-current=page]{']) {
    const i = css.indexOf(sel.replace('.help-btn{', '.header-tools .help-btn{'));
    assert.ok(i > 0 && i < i04b, sel + ' sits before the FFFL-04b block');
  }
  // FFFL-03d block
  const iEnd = css.indexOf('*/', iNew), comment = css.slice(iNew, iEnd);
  assert.ok(!comment.includes('FFFL-03c') && !comment.includes('FFFL-04b'));
  const block = css.slice(iEnd + 2, css.lastIndexOf('/*', iImpact)).replace(/@media[^{]*\{/g, '');
  assert.ok(!block.includes('text-transform'));
  const rules = [...block.matchAll(/([^{}]+)\{[^}]*\}/g)].map(x => x[1].trim()).filter(Boolean);
  assert.ok(rules.length >= 8);
  for (const r of rules) for (const sel of r.split(',')) assert.ok(/#page-updates|#updates|\.nav-toggle|\.nav-js/.test(sel), 'scoped: ' + sel.trim());
  assert.equal(css.indexOf('FFFL-03c'), css.lastIndexOf('FFFL-03c'), 'one FFFL-03c marker');
  // FFFL-03c block
  const after = css.slice(css.indexOf('*/', iImpact) + 2, css.lastIndexOf('/*', css.indexOf('FFFL-UI7b')));   // up to where the UI7b block starts
  assert.ok(after.length > 60);
  const impactRules = [...after.matchAll(/(?:^|\})\s*([^{}@]+)\{/g)].map(x => x[1].trim()).filter(Boolean);
  assert.ok(impactRules.length > 0);
  for (const r of impactRules) for (const sel of r.split(',')) assert.ok(/#page-impact|\.im-table/.test(sel), 'scoped: ' + sel.trim());
});

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) { console.log('FAILED'); process.exitCode = 1; } else console.log('ALL PASS');
