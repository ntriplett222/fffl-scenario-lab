// What the browser checks look at: every view at a desktop and a phone size, key numbers against data/, and a What-If pick.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import vm from 'node:vm';

const SIZES = [[1440, 900], [390, 844]];

// Sub-menus: [route, full label, phone label]. Front Office shows a page picker on phones instead.
const MENUS = {
  'playoffs-subnav': [['postseason', 'Post-season'], ['overview', 'Playoff picture', 'Picture'], ['trends', 'Playoff Trends', 'Trends'], ['seeding', 'Seeding'], ['impact', 'Live impact', 'Live']],
  'teams-subnav': [['team', 'Team outlook', 'Outlook'], ['schedule', 'Schedule & paths', 'Schedule'], ['rooting', 'Rooting guide', 'Rooting']],
  'league-subnav': [['standings', 'Standings'], ['rankings', 'Power rankings', 'Rankings'], ['results', 'Results'], ['watch', 'Watch'], ['managers', 'Managers']],
  subnav: [['frontoffice', 'Report card'], ['foleague', 'Leaderboard'], ['fodraft', 'Draft & keepers'], ['fomoves', 'Roster moves'], ['folineups', 'Lineups'],
    ['foluck', 'Schedule luck'], ['foopportunity', 'Skill & opportunity'], ['foawards', 'League awards']]
};
// Route -> the page's h1 (Home's comes from the phase) and the current item of the top menu and of the phone tab bar.
const route = (h1, nav, tab) => ({ h1, nav: 'nav-' + nav, tab: 'tb-' + tab });
const playoffs = h1 => route(h1, 'overview', 'overview'), teams = h1 => route(h1, 'team', 'more');
const league = h1 => route(h1, 'standings', 'standings'), office = h1 => route(h1, 'frontoffice', 'more');
const ROUTES = {
  home: route(null, 'home', 'home'),
  postseason: playoffs('Post-season'), overview: playoffs('Playoff picture'), trends: playoffs('Playoff Trends'), seeding: playoffs('Seeding'), impact: playoffs('Live impact'),
  scenario: route('What-If Playoff Machine', 'scenario', 'scenario'),
  team: teams('Team outlook'), schedule: teams('Schedule & paths'), rooting: teams('Rooting guide'),
  standings: league('Standings'), rankings: league('Power rankings'), results: league('Results'), watch: league('Watch a matchup'), managers: league('Managers'),
  updates: route('Data & Settings', 'updates', 'more'),
  frontoffice: office('Report card'), foleague: office('Leaderboard'), fodraft: office('Draft & keepers'), fomoves: office('Roster moves'), folineups: office('Lineups'),
  foluck: office('Schedule luck'), foopportunity: office('Skill & opportunity'), foawards: office('League awards')
};
const PHASES = {
  playoffs: ['Playoff Race', 'Race', 'Track the playoff race'], season: ['Regular Season', 'Season', 'Get set for game day'],
  draft: ['Offseason & Draft', 'Draft', 'Prepare for draft day'], review: ['Season Review', 'Review', 'Review your season']
};
const FRONT = MENUS.subnav.map(m => m[0]);

// The phase Home opens on, the same rule the app applies to the snapshot.
function suggestedPhase({ completedWeek: done, regularSeasonWeeks: weeks }) {
  return done >= weeks ? 'review' : done <= 0 ? 'draft' : weeks - done <= 3 ? 'playoffs' : 'season';
}

// The app catches a view that fails to build and writes a notice into the view, with nothing on the console. These are its wordings.
const NOTICES = ['Reload the page to try again', 'rather than guessing', 'could not be (built|computed|loaded|read)', 'have not been published', 'not yet supported',
  'Not available for imported previews', 'Previous-week archive unavailable', 'Front Office data is unavailable', 'Odds unavailable', 'Playoff odds are unavailable',
  'Schedule luck unavailable', 'Roster depth unavailable', "Post-season data isn.t available", 'Waiting for the first successful poll'].join('|');

// The data files the publish workflow writes only when it has them. While one is absent, the app says so: the named views must show these
// wordings (and no other notice), and the status line `status`. Everything else is judged as usual. Only the disk decides what is absent.
const FO_NOTICE = 'Management analytics have not been published yet';
const ODDS_HOME = ['Odds unavailable', 'Playoff odds are unavailable'];
const POST_NOTICE = "Post-season data isn't available yet.";
const LINEUPS_NOTICE = 'The projected lineups have not been published yet';
const OPTIONAL = [
  { file: 'lineups-2026.json', views: { watch: [LINEUPS_NOTICE] } },
  { file: 'postseason-2026.json', views: { postseason: [POST_NOTICE], 'postseason.html': [POST_NOTICE] } },
  { file: 'front-office.json', views: {
    ...Object.fromEntries(FRONT.map(view => [view, [FO_NOTICE]])), managers: ['Front Office data is unavailable'],
    'home:draft': ['Roster depth unavailable'], 'home:review': ['Schedule luck unavailable'] } },
  { file: 'odds-history.json', status: 'Odds unavailable', views: {
    trends: ['History has not been published yet', 'Waiting for the first successful poll'], seeding: ['History has not been published yet'],
    'home:playoffs': ODDS_HOME, 'home:season': ODDS_HOME } },
  { file: 'espn-current.json', status: 'ESPN forecast timestamp unavailable', inSeasonOnly: true, views: {} }
];
const present = (root, file) => fs.existsSync(path.join(root, 'data', file));
const absent = root => OPTIONAL.filter(o => !present(root, o.file));
const noticesFor = (root, view, phase) => absent(root).flatMap(o => o.views[view === 'home' ? 'home:' + phase : view] ?? []);

// Fails on any notice inside the element other than the expected ones, and when an expected one does not show.
async function checkNotices(page, selector, expected = []) {
  const notices = await page.evaluate((s, words) => {
    const box = document.querySelector(s);
    if (!box) return [];
    const found = [...box.querySelectorAll('*')].filter(e => new RegExp(words).test(e.textContent)
      || e.matches('.callout.unavailable, .odds-error, .ps-message:not([hidden])'));
    return found.filter(e => !found.some(other => other !== e && e.contains(other)))
      .map(e => ({ text: e.textContent.replace(/\s+/g, ' ').trim(), shown: e.getClientRects().length > 0 }));
  }, selector, NOTICES);
  const other = notices.find(n => !expected.some(words => n.text.includes(words)));
  assert(!other, 'the view shows a notice: ' + other?.text);
  const lost = expected.find(words => !notices.some(n => n.shown && n.text.includes(words)));
  assert(!lost, `the view does not show "${lost}" although its data file is absent`);
}

// The element a route renders into.
const container = view => view === 'home' ? '#workspace' : ['trends', 'seeding'].includes(view) ? '#trends-view' : '#' + view;

// Waits until the route's content is there.
async function settle(page, root, view, phase) {
  const target = view === 'home' ? 'workspace' : ['trends', 'seeding'].includes(view) ? 'trends-page' : FRONT.includes(view) ? 'fo-page' : 'ported-page';
  await page.poll(`#${target} did not open`, id => document.getElementById(id)?.getClientRects().length > 0, [target]);
  await page.poll('team focus never became ready', () => document.querySelector('#team-focus') && !document.querySelector('#team-focus').disabled);
  const waiting = id => !/Loading|Computing the/.test(document.getElementById(id).innerText);
  await page.poll('still shows Loading', waiting, [target]);
  await page.stable('#' + target);
  const notices = noticesFor(root, view, phase);
  await checkNotices(page, container(view), notices);
  if (view === 'home') await page.poll('a figure is still being computed', () => ![...document.querySelectorAll('#workspace .mini-stats strong')].some(e => e.textContent === '\u2026'), [], 30_000);
  if (view === 'trends' && !notices.length) await page.poll('no odds chart', () => !!document.querySelector('#trends-view [data-odds-chart]'));
  if (view === 'seeding' && !notices.length) await page.poll('no seeding table', () => !!document.querySelector('#trends-view [data-seed-observation] option'));
  if (FRONT.includes(view) && !notices.length) await page.poll('no Front Office report', v => !!document.querySelector(`#${v} .fo-hero`), [view]);
  if (view === 'scenario') await page.poll('What-If has no result', () => document.querySelectorAll('#scenarioResult tbody tr').length === 12
    && ![...document.querySelectorAll('#scenarioResult tbody td:last-child')].some(td => td.textContent.trim() === '\u2026'), [], 30_000);
  if (view === 'postseason' && !notices.length) await page.poll('no post-season data', () => document.querySelector('#postseason .ps-content')?.hidden === false);
  if (view === 'updates') await page.poll('no archive list', () => document.querySelectorAll('#archive option').length > 1);
  await page.stable('#' + target);
  return target;
}

// What the page shows, read once it has settled.
function read(target) {
  const shown = e => !!e && e.getClientRects().length > 0 && getComputedStyle(e).visibility !== 'hidden';
  const all = s => [...document.querySelectorAll(s)].filter(shown);
  const box = document.getElementById(target);
  const picker = document.getElementById('fo-picker');
  return {
    title: document.title,
    h1: all('h1').map(h => h.textContent.trim()),
    text: box.innerText.replace(/\s+/g, ' ').trim().length,
    fallback: [...document.querySelectorAll('#freshness .st-fallback, #freshness .st-miss')].map(e => e.textContent.trim()),
    source: document.getElementById('status-details')?.textContent ?? '',
    topNav: shown(document.getElementById('shell-nav')),
    navCurrent: [...document.querySelectorAll('.shell-nav a[aria-current]')].map(a => a.id),
    tabBar: shown(document.getElementById('tabbar')),
    tabCurrent: [...document.querySelectorAll('#tabbar [aria-current]')].map(a => a.id),
    menus: all('.teams-subnav').map(n => ({
      id: n.id, labels: [...n.querySelectorAll('a')].map(a => a.innerText.trim()), current: [...n.querySelectorAll('a[aria-current]')].map(a => a.dataset.view),
      rows: new Set([...n.querySelectorAll('a')].map(a => Math.round(a.getBoundingClientRect().top))).size,
      // labels whose text reaches outside their button
      overflow: [...n.querySelectorAll('a')].filter(a => {
        const range = document.createRange(); range.selectNodeContents(a);
        const t = range.getBoundingClientRect(), b = a.getBoundingClientRect();
        return t.left < b.left - 0.5 || t.right > b.right + 0.5 || t.top < b.top - 0.5 || t.bottom > b.bottom + 0.5;
      }).map(a => a.innerText.trim())
    })),
    picker: shown(picker) ? picker.querySelector('.fo-picker-name').textContent + picker.querySelector('.fo-picker-meta').textContent : null,
    phases: all('#phase-tabs [role=tab]').map(t => t.innerText.trim()),
    selectedPhase: document.querySelector('#phase-tabs [aria-selected=true]')?.id ?? null
  };
}

// At phone size: no sideways scroll, and at the end of the page nothing lies under the tab bar.
async function phoneLayout(page, tabBar) {
  const layout = await page.evaluate(async hasTabBar => {
    const doc = document.scrollingElement, size = { scrollWidth: doc.scrollWidth, innerWidth };
    if (!hasTabBar) return { size };
    for (let i = 0, last = -1; i < 8 && last !== doc.scrollHeight; i++) { last = doc.scrollHeight; scrollTo(0, last); await new Promise(r => setTimeout(r, 120)); }
    const bar = document.getElementById('tabbar').getBoundingClientRect().top;
    let lowest = 0, element = '';
    for (const e of document.querySelectorAll('main *')) {
      if (!e.getClientRects().length || e.closest('details:not([open]) > :not(summary)')) continue;
      const style = getComputedStyle(e), b = e.getBoundingClientRect();
      if (style.position === 'fixed' || style.visibility === 'hidden' || !b.height || b.bottom <= lowest) continue;
      lowest = b.bottom; element = e.tagName.toLowerCase() + (e.classList[0] ? '.' + e.classList[0] : '');
    }
    return { size, bar, lowest, element, atEnd: Math.ceil(scrollY + innerHeight) >= doc.scrollHeight - 1 };
  }, tabBar);
  const { scrollWidth, innerWidth } = layout.size;
  assert(innerWidth === page.width && scrollWidth <= innerWidth, `sideways scroll: content ${scrollWidth} px, window ${innerWidth} px, screen ${page.width} px`);
  if (tabBar) assert(layout.atEnd && layout.lowest <= layout.bar + 0.5, `${layout.element} ends at ${Math.round(layout.lowest)} px, under the tab bar at ${Math.round(layout.bar)} px`);
}

// The judgements for one view of the app; `view` is the route that should be showing, `phase` the Home phase.
async function judge(page, root, view, phase) {
  const target = await settle(page, root, view, phase);
  const seen = await page.evaluate(read, target);
  const want = ROUTES[view], phone = page.width < 900, h1 = view === 'home' ? PHASES[phase][2] : want.h1;
  assert.deepEqual(seen.h1, [h1], `h1 is ${JSON.stringify(seen.h1)}, expected "${h1}"`);
  const title = view === 'home' ? 'FFFL Scenario Lab' : `${view === 'scenario' ? 'What-If' : h1} · FFFL Scenario Lab`;
  assert.equal(seen.title, title, `page title is "${seen.title}", expected "${title}"`);
  assert(seen.text > 60, `the view is nearly empty (${seen.text} characters)`);
  // The app falls back quietly when a published file cannot be used.
  const season = json(root, 'season-2026.json'), inSeason = season.completedWeek < season.regularSeasonWeeks;
  const status = absent(root).filter(o => o.status && (inSeason || !o.inSeasonOnly)).map(o => o.status);
  const other = seen.fallback.find(t => !status.some(words => t.includes(words)));
  assert(!other, 'the status line says: ' + other);
  const lost = status.find(words => !seen.fallback.some(t => t.includes(words)));
  assert(!lost, `the status line does not say "${lost}" although its data file is absent`);
  assert(!seen.source.includes('overlay unavailable or invalid'), 'the ESPN overlay was not applied');

  assert(phone ? seen.tabBar && !seen.topNav : seen.topNav && !seen.tabBar, `wrong main menu shown (top menu ${seen.topNav}, tab bar ${seen.tabBar})`);
  assert.deepEqual(seen.navCurrent, [want.nav], `current menu item is ${JSON.stringify(seen.navCurrent)}, expected ${want.nav}`);
  assert.deepEqual(seen.tabCurrent, [want.tab], `current tab is ${JSON.stringify(seen.tabCurrent)}, expected ${want.tab}`);

  const [id, items] = Object.entries(MENUS).find(([, list]) => list.some(m => m[0] === view)) ?? [null, null];
  if (id === 'subnav' && phone) {
    const picker = `${h1} · ${FRONT.indexOf(view) + 1} of ${FRONT.length}`;
    assert.equal(seen.picker, picker, `page picker shows "${seen.picker}", expected "${picker}"`);
    assert.equal(seen.menus.length, 0, 'a sub-menu shows beside the page picker');
  } else {
    assert.equal(seen.picker, null, 'the Front Office page picker shows here');
    assert.deepEqual(seen.menus.map(m => m.id), id ? [id] : [], `sub-menus shown: ${JSON.stringify(seen.menus.map(m => m.id))}, expected ${id}`);
    if (id) {
      const labels = items.map(m => (phone && m[2]) || m[1]), [menu] = seen.menus;
      assert.deepEqual(menu.labels, labels, `sub-menu reads ${JSON.stringify(menu.labels)}`);
      assert.deepEqual(menu.current, [view], `current sub-menu item is ${JSON.stringify(menu.current)}, expected ${view}`);
      if (phone) {
        assert.equal(menu.rows, 1, `sub-menu wraps to ${menu.rows} rows`);
        assert.deepEqual(menu.overflow, [], `sub-menu labels overflow their buttons: ${menu.overflow.join(', ')}`);
      }
    }
  }
  if (view === 'home') {
    const tabs = Object.values(PHASES).map(p => p[phone ? 1 : 0]);
    assert.deepEqual(seen.phases, tabs, `phase tabs read ${JSON.stringify(seen.phases)}`);
    assert.equal(seen.selectedPhase, 'tab-' + phase, `selected phase is ${seen.selectedPhase}, expected ${phase}`);
  }
  await hasContent(page, root, view, phase);
  if (phone) await phoneLayout(page, true);
}

// ---------------- what each view must show ----------------
const files = new Map();
function json(root, file) {
  const full = path.join(root, 'data', file);
  if (!files.has(full)) files.set(full, JSON.parse(fs.readFileSync(full, 'utf8')));
  return files.get(full);
}

// A table by the name of its region.
const rows = name => `[aria-label="${name}"] tbody tr`;
const bracketGames = post => post.bracket.reduce((n, week) => n + week.games.length, 0);

// The expectations for a view: [what, selector, count] (count null: at least one) or ['text', phrase].
function expected(root, view, phase, focus) {
  const season = json(root, 'season-2026.json');
  const teams = season.teams.length, done = season.completedWeek, left = season.regularSeasonWeeks - done;
  const overlay = present(root, 'espn-current.json') ? json(root, 'espn-current.json') : null;
  const office = present(root, 'front-office.json'), odds = present(root, 'odds-history.json'), post = present(root, 'postseason-2026.json');
  const projections = overlay?.projectionWeeks?.[done + 1] ?? season.projections;
  const next = season.weeks[done]?.games ?? [];
  const mine = season.weeks.slice(done).flatMap(w => w.games).filter(g => g.a === focus || g.b === focus).length;
  const report = () => json(root, 'front-office.json').teams[focus];
  const table = (name, count) => [name + ' rows', rows(name), count];
  if (FRONT.includes(view) && !office) return [['report line', '.fo-hero', 0]];

  if (view === 'home') {
    const favorites = season.teams.filter(t => t.id === 'dak' || t.id === 'got').length;   // the app's default favorites
    const common = [['question links', '.question-link', 7], post ? ['post-season lines', '#home-postseason p', null] : ['post-season panel', '#home-postseason', 0]];
    const race = [table('Playoff race', teams), table('Favorite teams', favorites), ['odds readout', '.readout', odds ? 1 : 0]];
    if (phase === 'playoffs') return [...common, ...race, ['figures', '.mini-stats strong', 3], ['Front Office card', '.fo-card a', 3]];
    if (phase === 'season') {
      const playing = next.some(g => g.a === focus || g.b === focus);
      return [...common, ...race, ['figures', '.mini-stats strong', playing ? 7 : 3],
        ...(playing ? [['next opponent', '.matchup-head', 1]] : [['text', 'No remaining regular-season game']])];
    }
    if (phase === 'draft') return [...common, ['figures', '.mini-stats strong', 3], ['roster depth lines', '.depth-list li', office ? 3 : 0], ['Front Office card', '.fo-card a', 3]];
    return [...common, ['figures', '.mini-stats strong', office ? 6 : 3], ['links to more views', '.link-list li', 2]];
  }
  switch (view) {
    case 'postseason': return post ? [['sections', '.ps-body', 4], ['bracket games', '.bweek .game', bracketGames(json(root, 'postseason-2026.json'))]]
      : [['post-season content', '.ps-content:not([hidden])', 0]];
    case 'overview': return [table('Projected playoff picture', teams), table('Expected-score standings', teams), ['first-round boxes', '.pv-bracket .pv-metric', 4],
      ...(left ? [['upcoming matchups', '.pv-weeks .pv-match', null]] : [['text', 'No upcoming matchups']])];
    case 'trends': return !odds ? [['odds chart', 'svg.odds-main-chart', 0]] : [['chart lines', 'svg.odds-main-chart path[fill="none"], svg.odds-main-chart polyline', null], ['team choices', '#trend-teams .odds-team', teams],
      ['selected poll rows', '.trend-inspector tbody tr', null], ['seeding matrix rows', 'table.odds-heat tbody tr', teams]];
    case 'seeding': return !odds ? [['seeding matrix rows', 'table.odds-heat tbody tr', 0]] : [['team choices', '#trend-teams .odds-team', teams], ['seeding matrix rows', 'table.odds-heat tbody tr', teams],
      ['team outlook cards', '.odds-outlook-card', null], ['observations', '[data-seed-observation] option', null]];
    case 'impact': return overlay?.liveModel ? [table('Live scoring impact table', teams)] : [['text', 'Live scoring details are unavailable']];
    case 'scenario': return [table('Simulated standings for this scenario', teams), ['bracket games', '.wi-bgame', 4], ['team choices', '#watchTeam option', teams],
      ['game cards', '.wi-card', left * 6], ...(left ? [] : [['text', 'Regular season complete.']])];
    case 'team': {
      const file = office ? json(root, 'front-office.json') : null;
      const grade = file?.completedWeek === done && file.teams[focus]?.reportCard;
      return [['figures', '.pv-metric b', 9], ['seed columns', '.pv-col', teams], ...(grade || !office ? [['grade card', '.fo-overview-grade', office ? 1 : 0]] : [])];
    }
    case 'schedule': return [['remaining games', '.pv-match', mine], ...(mine ? [] : [['text', 'Regular season complete.']])];
    case 'rooting': return left ? [['matchups', '.pv-row', next.length]] : [['text', 'No remaining games.']];
    case 'standings': return [table('Current standings', teams)];
    case 'rankings': return [table('Power rankings', teams), table('Ranking history', teams), ...(done > 1 ? [table('Weekly snapshot comparison', teams)] : []),
      ['ranking weights', '.pv-metric', 4]];
    case 'results': {
      const games = season.weeks[done - 1].games.length;
      return [['weeks', '#lgWeek option', season.weeks.length], ['games', '.pv-match', games], ['scores', '.pv-score', games * 2]];
    }
    case 'watch': return present(root, 'lineups-2026.json') ? [['win shares', '[data-share]', 2], ['projected totals', '[data-projected]', 2], ['theme choices', '#pw-skin option', 12], ['slot rows', '#pw-slots tbody tr', null]]
      : [['watch stage', '#pw-stage', 0]];
    case 'managers': return [table('All league teams', teams), ['roster rows', '.mg-roster tbody tr', office ? null : 0]];
    case 'updates': return [['archive choices', '#archive option', json(root, 'history/index.json').length + 1], ['export button', '#exportData', 1],
      ...(overlay ? [table('ESPN forecast inputs', teams)] : []), ...(projections ? [table('Input assumptions', teams)] : [['text', 'No current lineup projections']])];
    case 'frontoffice': return [table('Overall grade components', null), table('Roster management breakdown', null), ['figures', '.fo-kpi strong', null], ['point sources', '.fo-source', null]];
    case 'foleague': return [table('League comparison', teams), table('League manager report cards', teams)];
    case 'fodraft': return [table('Draft and keeper report', report().draft.length), ['figures', '.fo-kpi strong', 4]];
    case 'fomoves': return [table('Acquisition utilization', report().stints.filter(s => ['waiver', 'free_agent', 'trade', 'unknown'].includes(s.source)).length),
      ['departure rows', '[aria-label^="Departures"] tbody tr', report().departures.length], ['figures', '.fo-kpi strong', 4]];
    case 'folineups': return [table('Season lineup log', report().weeks.length), ['weeks', '#foWeek option', report().weeks.length], ['figures', '.fo-kpi strong', 8]];
    case 'foluck': return [table('Weekly schedule outcomes', report().weeks.length), ['figures', '.fo-kpi strong', 4]];
    case 'foopportunity': return [table('Outcome vs. schedule luck', teams), ['plotted teams', '.fo-luckplot circle', teams], table('Roster depth', report().assessment.depth.length)];
    case 'foawards': return [['awards', '.fo-award-value', null]];
    default: throw new Error('no content expectation for ' + view);
  }
}

// Text nodes of table cells that hold a value the app failed to fill in.
function brokenCells(selector) {
  const box = document.querySelector(selector), found = [];
  const walk = document.createTreeWalker(box, NodeFilter.SHOW_TEXT);
  while (walk.nextNode()) {
    const node = walk.currentNode;
    if (/undefined|NaN|\bnull\b/.test(node.textContent) && node.parentElement.closest('td, th')) found.push(node.textContent.trim());
  }
  return found;
}

// Counted things that are not on screen by design: a select's options, What-If cards of the weeks that are not chosen, and the half of
// the odds tracker that the other view shows.
const NOT_ON_SCREEN = 'option, .wi-week:not(.visible-week) .wi-card';
const OTHER_HALF = { trends: '.portal-seeding-content[hidden] table.odds-heat tbody tr', seeding: '.portal-trends-content[hidden] .odds-team' };

// Whether the Trends chart, which opens on the last 24 hours, has two points to join with a line: two polls in a row of one week and model,
// the later one inside those hours. With nothing to join, its lines have no length and only the dots show.
function chartJoins(root) {
  const { polls } = json(root, 'odds-history.json'), from = polls.at(-1)?.[0] - 24 * 3_600_000;
  return polls.some((p, i) => i > 0 && p[0] >= from && p[1] === polls[i - 1][1] && p[3] === polls[i - 1][3]);
}

// Each expectation must hold, everything counted must be on screen, and nothing counted or shown as a figure may be blank.
async function hasContent(page, root, view, phase) {
  const focus = await page.evaluate(() => document.getElementById('team-focus').value);
  const wanted = expected(root, view, phase, focus);
  assert(wanted.length > 0, 'nothing to look for in ' + view);
  const look = (selector, list, exempt, needLength) => {
    const box = document.querySelector(selector), blank = e => !e.textContent.trim() && !e.matches('option, path, polyline, circle, input, button');
    const figures = [...box.querySelectorAll('.mini-stats strong, .pv-metric b, .fo-kpi strong, .wi-stat b, .readout, .pv-score')];
    // A chart line must also have a stroke, and a length where there is something to join.
    const drawn = e => !e.matches('svg path, svg polyline') || ((!needLength || e.getTotalLength() > 0) && getComputedStyle(e).stroke !== 'none'
      && parseFloat(getComputedStyle(e).strokeWidth) > 0 && parseFloat(getComputedStyle(e).strokeOpacity) > 0);
    const onScreen = e => e.getClientRects().length > 0 && e.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && drawn(e);
    // On a phone, What-If keeps its results behind "Full standings": they are looked at with that switch on.
    const shown = e => {
      if (e.matches(exempt)) return true;
      const flip = matchMedia('(max-width: 599px)').matches && !!e.closest('.wi-result') && !box.classList.contains('wi-mobile-results');
      if (flip) box.classList.add('wi-mobile-results');
      const seen = onScreen(e);
      if (flip) box.classList.remove('wi-mobile-results');
      return seen;
    };
    // What a visitor can open is held to the same rule: closed <details> are opened for the look and closed again.
    const closed = [...box.querySelectorAll('details:not([open])')];
    closed.forEach(d => { d.open = true; });
    const result = {
      counts: list.map(([what, s]) => what === 'text' ? box.textContent.includes(s) : box.querySelectorAll(s).length),
      hidden: list.map(([what, s]) => what === 'text' ? 0 : [...box.querySelectorAll(s)].filter(e => !shown(e)).length),
      blank: list.filter(([what, s]) => what !== 'text' && [...box.querySelectorAll(s)].some(blank)).map(w => w[0]),
      bad: figures.map(e => e.textContent.trim()).filter(t => !t || /undefined|NaN|^\u2026$/.test(t)),
      noWinChance: figures.some(e => e.nextElementSibling?.textContent === 'Win chance' && e.textContent === '\u2014')   // a failed forecast leaves only a dash
    };
    closed.forEach(d => { d.open = false; });
    return result;
  };
  const needLength = view !== 'trends' || !present(root, 'odds-history.json') || chartJoins(root);
  let seen, wrong;
  for (const end = Date.now() + 5_000; ; await new Promise(r => setTimeout(r, 200))) {   // some cards arrive a moment after the view
    seen = await page.evaluate(look, container(view), wanted, [NOT_ON_SCREEN, OTHER_HALF[view]].filter(Boolean).join(), needLength);
    wrong = wanted.findIndex(([what, , count], i) => what === 'text' ? !seen.counts[i]
      : (count === null ? !seen.counts[i] : seen.counts[i] !== count) || (count !== 0 && seen.hidden[i] > 0));
    if (wrong < 0 || Date.now() > end) break;
  }
  if (wrong >= 0) {
    const [what, detail, count] = wanted[wrong];
    if (what !== 'text' && count !== 0 && seen.hidden[wrong]) assert.fail(`${what}: ${seen.hidden[wrong]} of ${seen.counts[wrong]} hidden or not drawn`);
    assert.fail(what === 'text' ? `missing the text "${detail}"` : `${what}: ${seen.counts[wrong]} shown, expected ${count ?? 'at least one'}`);
  }
  const broken = await page.evaluate(brokenCells, container(view));
  assert.deepEqual(broken, [], `a table cell reads "${broken[0]}"`);
  assert.deepEqual(seen.blank, [], 'blank: ' + seen.blank.join(', '));
  assert.deepEqual(seen.bad, [], `a figure reads "${seen.bad[0]}"`);
  assert(!seen.noWinChance, 'the next game shows no win chance');
}

// ---------------- key numbers ----------------

// Seed, team, record and points from the finished games: wins then points for, the two division winners seeded first.
function standings(season) {
  const table = new Map(season.teams.map(t => [t.id, { id: t.id, name: t.name, division: t.division, w: 0, l: 0, t: 0, pf: 0, pa: 0 }]));
  for (const week of season.weeks.slice(0, season.completedWeek)) {
    for (const g of week.games) {
      for (const [id, mine, theirs] of [[g.a, g.scoreA, g.scoreB], [g.b, g.scoreB, g.scoreA]]) {
        const r = table.get(id);
        r.pf += mine; r.pa += theirs;
        r[mine > theirs ? 'w' : mine < theirs ? 'l' : 't']++;
      }
    }
  }
  const order = (a, b) => (b.w + b.t / 2) - (a.w + a.t / 2) || b.pf - a.pf || a.id.localeCompare(b.id);
  const sorted = [...table.values()].sort(order);
  const winners = [...new Set(sorted.map(r => r.division))].map(d => sorted.find(r => r.division === d)).sort(order);
  return [...winners, ...sorted.filter(r => !winners.includes(r))].map((r, i) => [String(i + 1), r.name, `${r.w}–${r.l}${r.t ? '–' + r.t : ''}`, r.pf.toFixed(2), r.pa.toFixed(2)]);
}

async function standingsNumbers(page, root) {
  const want = standings(json(root, 'season-2026.json'));
  await page.open('index.html#standings');
  await settle(page, root, 'standings');
  const rows = await page.evaluate(() => {
    const table = [...document.querySelectorAll('#standings table')].find(t => t.querySelector('tbody tr'));
    const heads = [...table.querySelectorAll('thead th')].map(th => th.textContent.trim());
    return [...table.querySelectorAll('tbody tr')].map(tr => ['Seed today', 'Team', 'Record', 'PF', 'PA']
      .map(h => tr.children[heads.findIndex(x => x.startsWith(h))]?.textContent.trim().replace(/,/g, '') ?? `no ${h} column`));
  });
  assert(want.length > 0 && rows.length === want.length, `Standings shows ${rows.length} rows, data/ has ${want.length} teams`);
  rows.forEach((row, i) => {
    const got = [...row.slice(0, 3), Number(row[3]).toFixed(2), Number(row[4]).toFixed(2)];
    assert.deepEqual(got, want[i], `Standings row ${i + 1} is ${got.join(' / ')}, data/ gives ${want[i].join(' / ')}`);
  });
}

async function frontOfficeNumbers(page, root) {
  const season = json(root, 'season-2026.json'), office = json(root, 'front-office.json');
  const day = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' }).format(new Date(office.generatedAt));
  const rest = ` · through Week ${office.completedWeek} · updated ${day}`;
  await page.open('index.html#foleague');
  await settle(page, root, 'foleague');
  const hero = () => page.evaluate(() => [...document.querySelectorAll('.fo-hero')].find(e => e.getClientRects().length)?.textContent.trim());
  assert.equal(await hero(), `All ${season.teams.length} teams${rest}`, `Leaderboard says "${await hero()}", expected "All ${season.teams.length} teams${rest}"`);
  await page.evaluate(() => { location.hash = '#frontoffice'; });
  await settle(page, root, 'frontoffice');
  const focus = await page.evaluate(() => document.getElementById('team-focus').value);
  const name = season.teams.find(t => t.id === focus)?.name;
  assert.equal(await hero(), name + rest, `Report card says "${await hero()}", expected "${name + rest}"`);
}

async function postseasonNumbers(page, root) {
  const data = json(root, 'postseason-2026.json');
  const playing = !data.final && data.currentWeek != null;
  // A team with a game this week, when there is one, so there are numbers to compare.
  const ids = Object.keys(data.teams), withLineup = playing ? ids.filter(id => data.lineups[id]) : [];
  const id = withLineup.find(i => data.lineups[i].opponent) ?? withLineup[0] ?? ids[0];
  const name = t => data.teams[t]?.name || t;
  const num = x => typeof x !== 'number' || !Number.isFinite(x) ? '—' : x.toFixed(1).replace(/^-(0\.0)$/, '$1');
  await page.open('index.html#postseason', `localStorage.setItem('fffl-portal-v1', ${JSON.stringify(JSON.stringify({ focus: id }))})`);
  await settle(page, root, 'postseason');
  const seen = await page.evaluate(() => {
    const box = document.getElementById('postseason'), text = e => e.textContent.replace(/\s+/g, ' ').trim();
    const [week, lineup] = box.querySelectorAll('.ps-body');
    return {
      facts: Object.fromEntries([...week.querySelectorAll('dt')].map(dt => [text(dt), text(dt.nextElementSibling)])),
      totals: lineup.querySelector('.totals') ? text(lineup.querySelector('.totals')) : null,
      roster: [...box.querySelectorAll('table.roster tbody tr')].map(tr => [text(tr.cells[1]), text(tr.cells[5]), text(tr.cells[6])]),
      games: [...box.querySelectorAll('.bweek .game')].map(g => [...g.querySelectorAll('.side')].map(s => [...s.querySelectorAll('.team, .pts')].map(text).join(' ')).sort())
    };
  });

  const games = data.bracket.flatMap(w => w.games.map(g => {
    const side = (team, points) => team == null ? null : name(team) + (typeof points === 'number' ? ' ' + num(points) : '');
    const label = (g.home == null) !== (g.away == null) && (data.final || w.week <= data.currentWeek) ? 'Bye' : 'TBD';
    return [side(g.home, g.homePoints) ?? label, side(g.away, g.awayPoints) ?? label].sort();
  }));
  assert(games.length > 0 || data.lineups[id], 'data/postseason-2026.json has nothing to compare');
  const key = list => list.map(g => g.join(' v ')).sort();
  assert.deepEqual(key(seen.games), key(games), `bracket differs from data/: ${key(seen.games).filter(g => !key(games).includes(g))[0] ?? `${seen.games.length} games, data/ has ${games.length}`}`);

  const lu = playing ? data.lineups[id] : undefined;
  if (!lu) {
    assert.equal(seen.roster.length, 0, 'a roster shows although data/ has no game this week');
    return;
  }
  const opp = lu.opponent == null ? null : name(lu.opponent);
  const pair = (mine, theirs) => `You ${num(mine)}` + (opp ? ` · ${opp} ${num(theirs)}` : '');
  const facts = { Week: `Week ${lu.week}`, Opponent: opp ?? 'Bye', 'Live score': pair(lu.points, lu.opponentPoints), 'ESPN projection': pair(lu.projected, lu.opponentProjected) };
  for (const [label, value] of Object.entries(facts)) assert.equal(seen.facts[label], value, `This week ${label} is "${seen.facts[label]}", data/ gives "${value}"`);
  const totals = `ESPN projection: current starters ${num(lu.check.currentProjected)}, best lineup ${num(lu.check.bestProjected)}`;
  assert.equal(seen.totals, totals, `lineup check says "${seen.totals}", data/ gives "${totals}"`);
  const roster = lu.roster.map(r => [r.name, num(r.projection), num(r.points)]);
  assert(roster.length > 0 && seen.roster.length === roster.length, `roster shows ${seen.roster.length} players, data/ has ${roster.length}`);
  roster.forEach((r, i) => assert.deepEqual(seen.roster[i], r, `roster row ${i + 1} is ${seen.roster[i].join(' / ')}, data/ gives ${r.join(' / ')}`));
}

// False without the file, or with one that has neither a bracket game nor a lineup this week. A broken file stays listed, and fails.
function hasPostseasonNumbers(root) {
  if (!present(root, 'postseason-2026.json')) return false;
  try {
    const post = json(root, 'postseason-2026.json');
    return bracketGames(post) > 0 || (!post.final && post.currentWeek != null && Object.keys(post.lineups).length > 0);
  } catch { return true; }
}

// ---------------- Watch a matchup ----------------

// The engine and the number rules of the checked folder, run here: what the page must show for the matchup it has picked.
function watchEngine(root, sel) {
  const context = vm.createContext({});
  for (const f of ['number-format.js', 'engine.js']) vm.runInContext(fs.readFileSync(path.join(root, f), 'utf8'), context, { filename: f });
  const { FFFL, FFFL_FORMAT } = context;
  const sim = FFFL.simulateMatchup(JSON.parse(fs.readFileSync(path.join(root, 'data', 'lineups-2026.json'), 'utf8')), sel.week, sel.a, sel.b);
  const { run } = FFFL.typicalRun(sim);
  return {
    shares: Array.from(sim.winShare, x => FFFL_FORMAT.chance(x, sim.runs)),
    projected: Array.from(sim.projected, x => FFFL_FORMAT.score(x, 1)),
    final: [0, 1].map(s => FFFL_FORMAT.score(sim.totals[s][run], 1))
  };
}

// Stands in for the browser's reduced-motion setting, and counts the AudioContexts the page makes.
const COUNT_AUDIO = `window.audioMade = 0; window.AudioContext = class extends AudioContext { constructor(...a) { super(...a); window.audioMade++; } };`;
const REDUCED = `const media = matchMedia.bind(window); window.matchMedia = q => /prefers-reduced-motion/.test(q) ? { matches: true, addEventListener() {} } : media(q);`;

async function openWatch(page, root, preload) {
  await page.open('index.html#watch', COUNT_AUDIO + (preload ?? ''));
  await settle(page, root, 'watch');
}
const readWatch = () => {
  const text = s => [...document.querySelectorAll(s)].map(e => e.textContent);
  const shown = s => document.querySelector(s).getClientRects().length > 0;
  return {
    sel: { week: Number(document.getElementById('pw-week').value), a: document.getElementById('pw-ta').value, b: document.getElementById('pw-tb').value },
    shares: text('#watch [data-share]'), projected: text('#watch [data-projected]'), final: text('#watch [data-final]'),
    board: text('#pw-psa, #pw-psb'), decoration: shown('.pw-decor') ? document.querySelector('.pw-decor').textContent : '',
    scoreboard: shown('#pw-plain'), field: shown('#pw-cv'), audio: window.audioMade,
    switches: ['pw-music', 'pw-sound'].map(id => document.getElementById(id).getAttribute('aria-checked')),
    noProjection: document.querySelector('.pw-lineups').textContent.includes('no projection'),
    width: [document.scrollingElement.scrollWidth, innerWidth]
  };
};

async function watchNumbers(page, root) {
  await openWatch(page, root);
  const before = await page.evaluate(readWatch), want = watchEngine(root, before.sel);
  assert.deepEqual(before.shares, want.shares, 'win shares');
  assert.deepEqual(before.projected, want.projected, 'projected totals');
  assert.match(before.decoration, /football is decoration, and one run is not a forecast/);
  assert.deepEqual(before.switches, ['false', 'false'], 'music and sound start off');
  const phone = page.width < 900;
  assert.deepEqual([before.scoreboard, before.field], [phone, !phone], 'the default view (scoreboard on phones, field otherwise)');
  await page.evaluate(() => { document.getElementById('pw-play').click(); document.getElementById('pw-skip').click(); });
  await page.poll('no final after Skip to final', () => !document.getElementById('pw-final').hidden);
  const after = await page.evaluate(readWatch);
  assert.deepEqual(after.final, want.final, 'final score');
  assert.deepEqual(after.board, want.final, 'scoreboard at the final');
  assert.equal(after.audio, 0, 'an AudioContext was made although sound and music are off');
  assert(after.width[0] <= after.width[1], `sideways scroll: ${after.width[0]} px in ${after.width[1]} px`);
}

// With reduced motion the run still plays, in plain steps, to the same final.
async function watchStill(page, root) {
  await openWatch(page, root, REDUCED);
  const want = watchEngine(root, (await page.evaluate(readWatch)).sel);
  assert.equal(await page.evaluate(() => document.getElementById('pw-motion').getAttribute('aria-checked')), 'true', 'Reduce motion does not follow the system setting');
  await page.evaluate(() => {
    const speed = document.getElementById('pw-speed');
    speed.value = '4'; speed.dispatchEvent(new Event('change'));
    document.getElementById('pw-play').click();
  });
  await page.poll('the run did not reach the final', () => !document.getElementById('pw-final').hidden, [], 35_000);
  assert.deepEqual((await page.evaluate(readWatch)).final, want.final, 'final score');
}

// A returning visitor with a stored week and matchup gets the current week and the focus team's game; a pick holds while the page stays open.
async function watchReturning(page, root) {
  const lineups = JSON.parse(fs.readFileSync(path.join(root, 'data', 'lineups-2026.json'), 'utf8'));
  const weeks = Object.keys(lineups.weeks).map(Number).sort((a, b) => a - b);
  const current = weeks.find(w => lineups.weeks[w].phase === 'current') ?? weeks.at(-1), old = weeks[0];
  const teams = Object.keys(lineups.weeks[current].teams), focus = teams.filter(id => lineups.weeks[current].teams[id].opponent).at(-1);
  const stored = { week: old, a: teams[0], b: teams[1], speed: 2, skin: 'dracula' };
  await openWatch(page, root, `localStorage.setItem('fffl-watch', ${JSON.stringify(JSON.stringify(stored))});
    localStorage.setItem('fffl-portal-v1', ${JSON.stringify(JSON.stringify({ focus }))});`);
  const { sel } = await page.evaluate(readWatch);
  assert.equal(sel.week, current, 'the week on a new visit');
  assert.equal(sel.a, focus, 'the first team on a new visit');
  assert.equal(sel.b, lineups.weeks[current].teams[focus].opponent, 'the focus team\'s opponent');
  assert.deepEqual(await page.evaluate(() => [document.getElementById('pw-skin').value, document.getElementById('pw-speed').value]), ['dracula', '2']);
  await page.evaluate(w => { const s = document.getElementById('pw-week'); s.value = String(w); s.dispatchEvent(new Event('change')); }, old);
  const picked = (await page.evaluate(readWatch)).sel;
  assert.equal(picked.week, old, 'the picked week');
  await page.evaluate(() => { location.hash = '#standings'; });
  await settle(page, root, 'standings');
  await page.evaluate(() => { location.hash = '#watch'; });
  await settle(page, root, 'watch');
  assert.deepEqual((await page.evaluate(readWatch)).sel, picked, 'the pick after leaving and returning');
  const kept = await page.evaluate(() => JSON.parse(localStorage.getItem('fffl-watch')));
  assert.deepEqual(['week', 'a', 'b'].filter(k => k in kept), [], 'stored week or matchup');
}

// A copy in which every team's first starter of every week has no projection.
function noProjectionCopy(dir) {
  const file = path.join(dir, 'data', 'lineups-2026.json'), data = JSON.parse(fs.readFileSync(file, 'utf8'));
  for (const week of Object.values(data.weeks)) for (const team of Object.values(week.teams)) {
    const starter = team.lineup.find(p => p.name != null);
    if (starter) starter.projection = null;
  }
  fs.writeFileSync(file, JSON.stringify(data));
}
async function watchNoProjection(page, dir) {
  await openWatch(page, dir);
  const before = await page.evaluate(readWatch), want = watchEngine(dir, before.sel);
  assert(before.noProjection, 'no player is labelled "no projection"');
  assert.deepEqual(before.projected, want.projected, 'projected totals');
  await page.evaluate(() => { document.getElementById('pw-play').click(); document.getElementById('pw-skip').click(); });
  await page.poll('no final', () => !document.getElementById('pw-final').hidden);
  assert.deepEqual((await page.evaluate(readWatch)).final, want.final, 'final score');
}

// ---------------- What-If with a pick ----------------

// A snapshot with games left to pick: the current one, else the latest published archive that has some. Null when there is none.
function openSnapshot(root) {
  const open = s => s.weeks.slice(s.completedWeek).flatMap(w => w.games).length;
  const current = json(root, 'season-2026.json');
  if (open(current)) return { archive: null, games: open(current) };
  const [latest] = json(root, 'history/index.json').map(e => ({ archive: e.path, data: json(root, 'history/' + e.path) }))
    .filter(e => open(e.data)).sort((a, b) => b.data.completedWeek - a.data.completedWeek);
  return latest ? { archive: latest.archive, games: open(latest.data) } : null;
}

// Keeps what the app asks of its web worker and whether a result came back, so the app's main-thread fallback cannot pass for the worker.
const WATCH_WORKER = `window.Worker = class extends Worker {
  constructor(...args) { super(...args); this.addEventListener('message', e => { if (e.data?.result) window.workerAnswered = true; }); }
  postMessage(request, ...rest) { window.workerRequest = request; return super.postMessage(request, ...rest); }
};`;

// The playoff odds the engine itself gives for the request the worker got, as the page writes them. The simulation is seeded, so the
// worker's answer has to be exactly this, in every state of the season.
function engineOdds() {
  const { data, overrides, runs } = window.workerRequest;
  return Object.fromEntries(FFFL.forecast(FFFL.validate(data), overrides, runs).teams.map(t => [t.name, FFFL_FORMAT.chance(t.play, runs)]));
}

function readWhatIf() {
  const box = document.getElementById('scenario'), percent = text => parseFloat(text.replace(/^[<>]/, ''));
  return {
    status: document.getElementById('wiStatus').textContent,
    odds: Object.fromEntries([...box.querySelectorAll('#scenarioResult tbody tr')].map(tr => [tr.querySelector('.wi-teamname').textContent, tr.cells[4].textContent])),
    picks: [...box.querySelectorAll('.wi-pick')].filter(b => b.getClientRects().length).map(b => ({ team: b.dataset.pick, key: b.dataset.key,
      name: b.querySelector('.wi-pickname').firstChild.textContent, chance: percent(/([<>]?[\d.]+)%(?: ± \d+)? win/.exec(b.textContent)?.[1] ?? '') }))
  };
}

async function whatIfPick(page, root, source) {
  assert(source, 'no open game in data/ or in any archive, so sim-worker.js cannot be checked');
  await page.open('index.html#' + (source.archive ? 'updates' : 'scenario'), WATCH_WORKER);
  if (source.archive) {   // as a visitor would: the archive select on Data & Settings, then What-If without reloading
    await settle(page, root, 'updates');
    await page.evaluate(file => {
      const select = document.getElementById('archive');
      select.value = file;
      select.dispatchEvent(new Event('change', { bubbles: true }));
      location.hash = '#scenario';
    }, source.archive);
  }
  await page.poll(`What-If does not offer ${source.games} open games`, n => document.querySelectorAll('#scenario .wi-card').length === n, [source.games]);
  await settle(page, root, 'scenario');
  const before = await page.evaluate(readWhatIf);
  // The pick likely to move the odds most: an unlikely win for a team whose place is the least decided. Any pick will do when none can.
  const number = text => parseFloat(text.replace(/^[<>]/, ''));
  const weight = p => Math.min(number(before.odds[p.name]), 100 - number(before.odds[p.name])) * (100 - p.chance);
  const [pick] = before.picks.sort((a, b) => weight(b) - weight(a));
  assert(pick, 'What-If offers no game to pick');
  await page.evaluate((team, key) => document.querySelector(`#scenario .wi-pick[data-pick="${team}"][data-key="${key}"]`).click(), pick.team, pick.key);
  await page.poll('no conditional odds after a pick', () => /^(Conditional odds|Odds unavailable)/.test(document.getElementById('wiStatus').textContent), [], 30_000);
  const after = await page.evaluate(readWhatIf);
  const { answered, request } = await page.evaluate(() => ({ answered: !!window.workerAnswered,
    request: window.workerRequest && { overrides: window.workerRequest.overrides, runs: window.workerRequest.runs } }));
  assert(answered, `the simulation worker sent no result; the status line says "${after.status}"`);
  assert.deepEqual(request.overrides, { [pick.key]: { winner: pick.team } }, `the worker was asked about ${JSON.stringify(request.overrides)}, not the pick`);
  const status = `Conditional odds · ${request.runs.toLocaleString('en-US')} simulations`;
  assert.equal(after.status, status, `the status line says "${after.status}", expected "${status}"`);
  assert(await page.evaluate((team, key) => document.querySelector(`#scenario .wi-card.locked .wi-pick.chosen[data-pick="${team}"][data-key="${key}"]`) !== null, pick.team, pick.key), 'the picked game is not locked');
  const broken = await page.evaluate(brokenCells, '#scenarioResult');
  assert.deepEqual(broken, [], `a table cell reads "${broken[0]}" after a pick`);
  // Against the baseline: where the engine says this pick moves the team by two points or more, the odds shown must have moved too.
  const want = await page.evaluate(engineOdds), [was, now, expected] = [before.odds, after.odds, want].map(odds => odds[pick.name]);
  if (Math.abs(number(expected) - number(was)) >= 2) assert(Math.abs(number(now) - number(was)) >= 2, `${pick.name} to win: playoff odds went from ${was} to ${now}, the engine gives ${expected}`);
  assert.deepEqual(after.odds, want, `${pick.name} to win: the odds shown differ from the engine's for this pick (${pick.name} ${now}, expected ${expected})`);
}

// ---------------- rounded odds (card 44) ----------------

// The check runs on a copy of the app whose season file is an archived week with games left, so the odds are open. The copy is made by run.mjs.
const ODDS_WEEK = 12;
function oddsCopy(dir) {
  const data = f => path.join(dir, 'data', f);
  fs.copyFileSync(data(`history/week-${ODDS_WEEK}.json`), data('season-2026.json'));
  fs.rmSync(data('espn-current.json'), { force: true });   // an overlay of another week does not belong to this snapshot
  if (fs.existsSync(data('odds-history.json'))) {
    const h = JSON.parse(fs.readFileSync(data('odds-history.json'), 'utf8'));
    h.polls = h.polls.filter(p => p[1] <= ODDS_WEEK);
    // end on a poll that moved a team the Trends table shows by less than the noise, so the "within noise" label is on the page
    const shown = ['dak', 'got', 'hot', 'rick'].map(id => h.teamIds.indexOf(id)).filter(i => i >= 0);
    const moved = (a, b) => a[1] === b[1] && a[3] === b[3] && shown.some(i => noisyChange(100 * b[4][i] / h.runs, 100 * a[4][i] / h.runs, h.runs));
    while (h.polls.length > 2 && !moved(h.polls.at(-2), h.polls.at(-1))) h.polls.pop();
    fs.writeFileSync(data('odds-history.json'), JSON.stringify(h));
  }
}

// The rule, written out here rather than taken from number-format.js. p in percent, n the runs it was counted over.
const twoErrors = (p, n) => 200 * Math.sqrt(p / 100 * (1 - p / 100) / n);
function oneDecimal(p) { const t = p.toFixed(1); return Number(t) === 0 ? '<0.1%' : t === '100.0' ? '>99.9%' : t + '%'; }
function rounded(p, n) {
  if (p === 0 || p === 100) return p + '%';
  const two = twoErrors(p, n);
  if (p < 1 || p > 99) return two <= 0.2 + 1e-9 ? oneDecimal(p) : p < 1 ? '<1%' : '>99%';
  return Math.round(p) + '%' + (two <= 1 + 1e-9 ? '' : ' ± ' + Math.ceil(two - 1e-9));
}
const noisyChange = (x, y, n) => Math.abs(x - y) > 1e-9 && Math.abs(x - y) < Math.hypot(twoErrors(x, n), twoErrors(y, n));
function difference(x, nx, y, ny) {
  const two = Math.hypot(twoErrors(x, nx), twoErrors(y, ny)), text = Math.abs(x - y).toFixed(0);
  return text + (two <= 1 + 1e-9 ? '' : ' ± ' + Math.ceil(two - 1e-9)) + ' pp';
}

// The numbers the pages are built from, computed here with the app's own pure functions.
function oddsModel(dir) {
  const context = vm.createContext({});
  for (const f of ['number-format.js', 'engine.js', 'odds-history.js', 'hybrid-scenario.js']) vm.runInContext(fs.readFileSync(path.join(dir, f), 'utf8'), context, { filename: f });
  const S = context.FFFL_HYBRID_SCENARIO, season = JSON.parse(fs.readFileSync(path.join(dir, 'data', 'season-2026.json'), 'utf8'));
  return { S, m: S.prepare(context.FFFL.validate(season)), history: JSON.parse(fs.readFileSync(path.join(dir, 'data', 'odds-history.json'), 'utf8')) };
}

async function roundedOdds(page, dir) {
  const { S, m, history } = oddsModel(dir), { base, data } = m, R = base.runs, name = id => data.teams.find(t => t.id === id).name;
  assert(base.teams.filter(t => t.play > 0 && t.play < 100).length >= 2, `Week ${ODDS_WEEK} has no open odds to look at`);
  const wrong = [];
  let figures = 0;
  const same = (what, got, want) => { figures++; if (got !== want) wrong.push(`${what}: "${got}", expected "${want}"`); };
  const list = (what, got, want) => { assert.equal(got.length, want.length, `${what}: ${got.length} figures on the page, ${want.length} expected`); want.forEach((w, i) => same(`${what} ${i + 1}`, got[i], w)); };
  const texts = selector => page.evaluate(s => [...document.querySelectorAll(s)].map(e => e.textContent.replace(/\s+/g, ' ').trim()), selector);
  // Rows of a table as [team name, the text of every cell].
  const table = selector => page.evaluate(s => [...document.querySelectorAll(s)].map(tr => [tr.querySelector('.ds-team, th[scope=row]')?.textContent.trim(), ...[...tr.cells].map(c => c.textContent.replace(/\s+/g, ' ').trim())]), selector);
  const go = async (view, ready, lines) => {
    await page.evaluate(v => { location.hash = '#' + v; }, view);
    await page.poll(`#${view} shows no figures`, s => document.querySelector(s)?.getClientRects().length > 0, [ready], 30_000);
    if (lines) {
      const seen = await page.evaluate(v => [...document.querySelectorAll(`${v} .sim-line`)].map(e => e.textContent), lines[0]);
      assert(seen.length > 0 && seen.every(t => t === lines[1]), `#${view}: the line under the table reads ${JSON.stringify(seen[0] ?? null)}, expected "${lines[1]}"`);
    }
    if (page.width < 900) await phoneLayout(page, true);
  };
  const up = v => (Math.ceil(v * 10 - 1e-6) / 10).toFixed(1), num = x => x.toLocaleString('en-US');   // a limit is rounded up, never understated
  const span = ns => Math.min(...ns) === Math.max(...ns) ? num(ns[0]) + ' runs' : num(Math.min(...ns)) + ' to ' + num(Math.max(...ns)) + ' runs';
  const line = (runs, seed, stored) => `Simulation: ${num(runs)} runs · seed ${seed}${stored ? ' (the publish script’s default for that week; polls do not store it)' : ''} · error up to ±${up(100 / Math.sqrt(runs))} points (two standard errors).`;
  const live = line(R, 20261202 + ODDS_WEEK);
  const poll = history.polls.at(-1), polled = line(history.runs, 20261202 + poll[1], true), count = (id, i) => 100 * poll[4][history.teamIds.indexOf(id)] / history.runs;

  await page.open('index.html#overview');
  await page.poll('team focus never became ready', () => document.querySelector('#team-focus') && !document.querySelector('#team-focus').disabled);
  const focus = await page.evaluate(() => document.getElementById('team-focus').value);
  await go('overview', '#overview .pv-weeks .pv-match', ['#overview', live]);
  for (const [team, ...cells] of await table('#overview [aria-label="Projected playoff picture"] tbody tr')) {
    const t = base.teams.find(x => x.name === team), seed = m.projectedField.find(x => x.id === t.id).seed;
    same(team + ' playoffs', cells[2], rounded(t.play, R));
    same(team + ' chance of this seed', cells[4], rounded(t.distribution[seed - 1], R));
  }
  list('matchup win chance', await texts('#overview .pv-weeks .pv-odds'), base.games.flatMap(g => [rounded(g.pA, R), rounded(g.pB, R)]));

  const tm = S.teamModel(m, focus);
  await go('team', '#team .pv-col', ['#team', live]);
  list('seed map', await page.evaluate(() => [...document.querySelectorAll('#team .pv-col')].map(c => c.title.replace(/^Place \d+: /, ''))), tm.t.distribution.map(v => rounded(v, R)));
  const start = `Simulation: ${num(R)} runs · seed ${20261202 + ODDS_WEEK}. `;
  const tiles = tm.schedule.flatMap(x => [[x.win[tm.focus], x.winRuns], [x.loss[tm.focus], x.lossRuns]]);
  await go('schedule', '#schedule .pv-ifwin', ['#schedule', `${start}The win chances rest on all of them: error up to ±${up(100 / Math.sqrt(R))} points. Each If WIN and If LOSS figure rests only on the runs with that result, ${span(tiles.map(t => t[1]))}: error up to ±${up(Math.max(...tiles.map(([x, n]) => twoErrors(x, n))))} points (two standard errors).`]);
  list('If WIN', await texts('#schedule .pv-ifwin b'), tm.schedule.map(x => rounded(x.win[tm.focus], x.winRuns)));
  list('If LOSS', await texts('#schedule .pv-ifloss b'), tm.schedule.map(x => rounded(x.loss[tm.focus], x.lossRuns)));
  list('schedule runs', await texts('#schedule .sim-n'), tm.schedule.map(x => `If WIN rests on ${x.winRuns.toLocaleString('en-US')} runs, If LOSS on ${x.lossRuns.toLocaleString('en-US')}.`));
  const rootingLine = `${start}Each impact is the difference between two smaller sets of those runs, ${span(tm.guide.flatMap(x => [x.nx, x.ny]))} each: error of an impact up to ±${up(Math.max(...tm.guide.map(x => Math.hypot(twoErrors(x.x, x.nx), twoErrors(x.y, x.ny)))))} points (two standard errors).`;
  await go('rooting', '#rooting .pv-impbar');
  const rootingLines = await texts('#rooting .sim-line');   // the spoiler panel, when shown, has its own line
  assert.equal(rootingLines[0], rootingLine, '#rooting: the line under the rooting guide');
  list('rooting impact', (await texts('#rooting .pv-row .pv-odds')), tm.guide.map(x => difference(x.x, x.nx, x.y, x.ny)));

  await go('managers', '#managers .mg-table tbody tr', ['#managers', live]);
  for (const [team, ...cells] of await table('#managers .mg-table tbody tr')) same(team + ' Managers odds', cells.at(-1), rounded(base.teams.find(x => x.name === team).play, R));

  await go('home', '[aria-label="Playoff race"] tbody tr', ['#workspace', polled]);
  for (const [team, ...cells] of await table('[aria-label="Playoff race"] tbody tr')) {
    const id = data.teams.find(t => team.startsWith(t.name)).id;
    same(team + ' latest poll', cells[4], rounded(count(id), history.runs));
  }

  await go('trends', '#trends-view .trend-inspector tbody tr');
  const trendLines = await texts('#trends-view .portal-trends-content .sim-line');
  for (const want of ['Selected poll and range end. ' + polled, polled]) assert(trendLines.includes(want), `#trends: no line "${want}" among ${JSON.stringify(trendLines)}`);
  const before = history.polls.at(-2);
  let labelled = 0;
  for (const [, ...cells] of await table('#trends-view .trend-inspector tbody tr')) {
    const id = data.teams.find(t => t.name === cells[0]).id, i = history.teamIds.indexOf(id), value = p => 100 * p[4][i] / history.runs;
    same(cells[0] + ' selected poll', cells[1], rounded(value(poll), history.runs));
    const comparable = before[1] === poll[1] && before[3] === poll[3];
    const noise = comparable && noisyChange(value(poll), value(before), history.runs);
    if (noise) labelled++;
    same(cells[0] + ' change labelled within noise', String(cells[2].endsWith('within noise')), String(noise));
  }
  assert(labelled > 0, 'no change on the Trends table is within the noise, so the label is not looked at');
  // greyed: the noise cells take the muted colour, with no up or down colour
  const greys = await page.evaluate(() => [...document.querySelectorAll('#trends-view td.noise')].filter(td => td.querySelector('.noise-tag')).map(td => [td.matches('.up, .down'), getComputedStyle(td).color === getComputedStyle(td.querySelector('.noise-tag')).color]));
  assert(greys.length > 0 && greys.every(([coloured, grey]) => !coloured && grey), 'a change within the noise is not greyed');
  await go('seeding', '#trends-view table.odds-heat tbody tr', ['#trends-view .portal-seeding-content', polled]);
  for (const [team, , ...cells] of await table('#trends-view table.odds-heat tbody tr')) {
    const row = poll[5][history.teamIds.indexOf(data.teams.find(t => t.name === team).id)], counts = [...row.slice(0, 7), row.slice(7).reduce((a, b) => a + b, 0)];
    list(team + ' seed matrix', cells, counts.map(n => n ? rounded(100 * n / history.runs, history.runs) : '—'));
  }

  assert(figures >= 30, `only ${figures} figures were compared`);
  assert.deepEqual(wrong.slice(0, 3), [], `${wrong.length} of ${figures} figures differ from the rounding rule`);
}

// ---------------- the list of checks ----------------
export function buildChecks(root) {
  const suggested = suggestedPhase(json(root, 'season-2026.json'));
  const checks = [];
  for (const [width, height] of SIZES) {
    const add = (name, run) => checks.push({ name: `${width} ${name}`, width, height, run });
    const view = (name, url, route) => add(name, async page => { await page.open(url); await judge(page, root, route, suggested); });
    for (const id of Object.keys(ROUTES)) view('#' + id, 'index.html#' + id, id);
    checks.push({ name: `${width} rounded odds, Week ${ODDS_WEEK} copy`, width, height, prepare: oddsCopy, run: roundedOdds });
    view('#odds', 'index.html#odds', 'trends');
    view('#no-such-view', 'index.html#no-such-view', 'home');
    for (const phase of Object.keys(PHASES)) add('home:' + phase, async page => {
      await page.open('index.html#home');
      await settle(page, root, 'home', suggested);
      await page.evaluate(p => document.getElementById('tab-' + p).click(), phase);
      await judge(page, root, 'home', phase);
    });
    add('classic.html#standings', async page => {
      await page.open('classic.html#standings');
      await page.poll('classic.html did not redirect to index.html#standings', () => location.pathname === '/index.html' && location.hash === '#standings' && document.readyState === 'complete');
      await judge(page, root, 'standings');
    });
    add('postseason.html', async page => {
      await page.open('postseason.html');
      await page.poll('still shows Loading', () => !/Loading/.test(document.querySelector('main').innerText));
      await page.stable('main');
      const notices = noticesFor(root, 'postseason.html');
      await checkNotices(page, 'main', notices);
      if (!notices.length) await page.poll('no post-season data', () => document.getElementById('ps-content')?.hidden === false);
      const seen = await page.evaluate(() => ({ h1: [...document.querySelectorAll('h1')].map(h => h.textContent.trim()), teams: document.querySelectorAll('#ps-picker option').length, games: document.querySelectorAll('#ps-bracket .game').length }));
      assert.deepEqual(seen.h1, ['FFFL post-season'], `h1 is ${JSON.stringify(seen.h1)}`);
      const broken = await page.evaluate(brokenCells, 'main');
      assert.deepEqual(broken, [], `a table cell reads "${broken[0]}"`);
      const post = present(root, 'postseason-2026.json') ? json(root, 'postseason-2026.json') : null;
      const teams = post ? Object.keys(post.teams).length : 0, games = post ? bracketGames(post) : 0;
      assert(seen.teams === teams && seen.games === games, `shows ${seen.teams} teams of ${teams} and ${seen.games} bracket games of ${games}`);
      if (width < 900) await phoneLayout(page, false);
    });
  }
  const [width, height] = SIZES[0];
  // A number check is listed only when there is something to compare it with.
  const numbers = [['standings', standingsNumbers]];
  if (present(root, 'front-office.json')) numbers.push(['frontoffice', frontOfficeNumbers]);
  if (hasPostseasonNumbers(root)) numbers.push(['postseason', postseasonNumbers]);
  for (const [name, run] of numbers) {
    checks.push({ name: 'numbers ' + name, width, height, run: page => run(page, root) });
  }
  const source = openSnapshot(root);
  const from = !source ? 'no open game' : source.archive ? source.archive + ' archive' : 'current week';
  checks.push({ name: 'what-if pick, ' + from, width, height, run: page => whatIfPick(page, root, source) });
  if (present(root, 'lineups-2026.json')) {
    for (const [w, h] of SIZES) checks.push({ name: `${w} watch a matchup`, width: w, height: h, run: page => watchNumbers(page, root) });
    checks.push({ name: 'watch on a return visit', width, height, run: page => watchReturning(page, root) });
    checks.push({ name: 'watch with reduced motion', width, height, run: page => watchStill(page, root) });
    checks.push({ name: 'watch with a player who has no projection', width, height, prepare: noProjectionCopy, run: (page, dir) => watchNoProjection(page, dir) });
    checks.push({ name: 'watch without the lineup file', width, height, prepare: dir => fs.rmSync(path.join(dir, 'data', 'lineups-2026.json')),
      run: async (page, dir) => { await page.open('index.html#watch'); await judge(page, dir, 'watch'); } });
  }
  return checks;
}
