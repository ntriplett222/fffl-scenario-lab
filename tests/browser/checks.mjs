// What the browser checks look at: every view at a desktop and a phone size, and key numbers against data/.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';

const SIZES = [[1440, 900], [390, 844]];

// Sub-menus: [route, full label, phone label]. Front Office shows a page picker on phones instead.
const MENUS = {
  'playoffs-subnav': [['postseason', 'Post-season'], ['overview', 'Playoff picture', 'Picture'], ['trends', 'Playoff Trends', 'Trends'], ['seeding', 'Seeding'], ['impact', 'Live impact', 'Live']],
  'teams-subnav': [['team', 'Team outlook', 'Outlook'], ['schedule', 'Schedule & paths', 'Schedule'], ['rooting', 'Rooting guide', 'Rooting']],
  'league-subnav': [['standings', 'Standings'], ['rankings', 'Power rankings', 'Rankings'], ['results', 'Results'], ['managers', 'Managers']],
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
  standings: league('Standings'), rankings: league('Power rankings'), results: league('Results'), managers: league('Managers'),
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

// Waits until the route's content is there.
async function settle(page, view) {
  const target = view === 'home' ? 'workspace' : ['trends', 'seeding'].includes(view) ? 'trends-page' : FRONT.includes(view) ? 'fo-page' : 'ported-page';
  await page.poll(`#${target} did not open`, id => document.getElementById(id)?.getClientRects().length > 0, [target]);
  await page.poll('team focus never became ready', () => document.querySelector('#team-focus') && !document.querySelector('#team-focus').disabled);
  if (view === 'trends') await page.poll('no odds chart', () => !!document.querySelector('#trends-view [data-odds-chart]'));
  if (view === 'seeding') await page.poll('no seeding table', () => !!document.querySelector('#trends-view [data-seed-observation] option'));
  if (FRONT.includes(view)) await page.poll('no Front Office report', v => !!document.querySelector(`#${v} .fo-hero`), [view]);
  if (view === 'scenario') await page.poll('What-If has no result', () => document.querySelectorAll('#scenarioResult tbody tr').length === 12
    && ![...document.querySelectorAll('#scenarioResult tbody td:last-child')].some(td => td.textContent.trim() === '…'), [], 30_000);
  if (view === 'postseason') await page.poll('no post-season data', () => document.querySelector('#postseason .ps-content')?.hidden === false);
  if (view === 'updates') await page.poll('no archive list', () => document.querySelectorAll('#archive option').length > 1);
  await page.poll('still shows Loading', id => !/Loading/.test(document.getElementById(id).innerText), [target]);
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
    unavailable: all('.callout.unavailable').map(e => e.innerText.replace(/\s+/g, ' ').slice(0, 100)),
    topNav: shown(document.getElementById('shell-nav')),
    navCurrent: [...document.querySelectorAll('.shell-nav a[aria-current]')].map(a => a.id),
    tabBar: shown(document.getElementById('tabbar')),
    tabCurrent: [...document.querySelectorAll('#tabbar [aria-current]')].map(a => a.id),
    menus: all('.teams-subnav').map(n => ({
      id: n.id, labels: [...n.querySelectorAll('a')].map(a => a.innerText.trim()), current: [...n.querySelectorAll('a[aria-current]')].map(a => a.dataset.view),
      rows: new Set([...n.querySelectorAll('a')].map(a => Math.round(a.getBoundingClientRect().top))).size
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
async function judge(page, view, phase) {
  const target = await settle(page, view);
  const seen = await page.evaluate(read, target);
  const want = ROUTES[view], phone = page.width < 900, h1 = view === 'home' ? PHASES[phase][2] : want.h1;
  assert.deepEqual(seen.h1, [h1], `h1 is ${JSON.stringify(seen.h1)}, expected "${h1}"`);
  const title = view === 'home' ? 'FFFL Scenario Lab' : `${view === 'scenario' ? 'What-If' : h1} · FFFL Scenario Lab`;
  assert.equal(seen.title, title, `page title is "${seen.title}", expected "${title}"`);
  assert(seen.text > 60, `the view is nearly empty (${seen.text} characters)`);
  assert.deepEqual(seen.unavailable, [], 'shows an unavailable notice: ' + seen.unavailable[0]);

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
      if (phone) assert.equal(menu.rows, 1, `sub-menu wraps to ${menu.rows} rows`);
    }
  }
  if (view === 'home') {
    const tabs = Object.values(PHASES).map(p => p[phone ? 1 : 0]);
    assert.deepEqual(seen.phases, tabs, `phase tabs read ${JSON.stringify(seen.phases)}`);
    assert.equal(seen.selectedPhase, 'tab-' + phase, `selected phase is ${seen.selectedPhase}, expected ${phase}`);
  }
  if (phone) await phoneLayout(page, true);
}

// ---------------- key numbers ----------------
const json = (root, file) => JSON.parse(fs.readFileSync(path.join(root, 'data', file), 'utf8'));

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
  await settle(page, 'standings');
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
  await settle(page, 'foleague');
  const hero = () => page.evaluate(() => [...document.querySelectorAll('.fo-hero')].find(e => e.getClientRects().length)?.textContent.trim());
  assert.equal(await hero(), `All ${season.teams.length} teams${rest}`, `Leaderboard says "${await hero()}", expected "All ${season.teams.length} teams${rest}"`);
  await page.evaluate(() => { location.hash = '#frontoffice'; });
  await settle(page, 'frontoffice');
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
  await settle(page, 'postseason');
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

// ---------------- the list of checks ----------------
export function buildChecks(root) {
  const suggested = suggestedPhase(json(root, 'season-2026.json'));
  const teamCount = Object.keys(json(root, 'postseason-2026.json').teams).length;
  const checks = [];
  for (const [width, height] of SIZES) {
    const add = (name, run) => checks.push({ name: `${width} ${name}`, width, height, run });
    const view = (name, url, expected) => add(name, async page => { await page.open(url); await judge(page, expected, suggested); });
    for (const id of Object.keys(ROUTES)) view('#' + id, 'index.html#' + id, id);
    view('#odds', 'index.html#odds', 'trends');
    view('#no-such-view', 'index.html#no-such-view', 'home');
    for (const phase of Object.keys(PHASES)) add('home:' + phase, async page => {
      await page.open('index.html#home');
      await settle(page, 'home');
      await page.evaluate(p => document.getElementById('tab-' + p).click(), phase);
      await judge(page, 'home', phase);
    });
    add('classic.html#standings', async page => {
      await page.open('classic.html#standings');
      await page.poll('classic.html did not redirect to index.html#standings', () => location.pathname === '/index.html' && location.hash === '#standings' && document.readyState === 'complete');
      await judge(page, 'standings');
    });
    add('postseason.html', async page => {
      await page.open('postseason.html');
      await page.poll('no post-season data', () => document.getElementById('ps-content')?.hidden === false);
      await page.stable('main');
      const seen = await page.evaluate(() => ({ h1: [...document.querySelectorAll('h1')].map(h => h.textContent.trim()), teams: document.querySelectorAll('#ps-picker option').length, games: document.querySelectorAll('#ps-bracket .game').length }));
      assert.deepEqual(seen.h1, ['FFFL post-season'], `h1 is ${JSON.stringify(seen.h1)}`);
      assert(seen.teams === teamCount && seen.games > 0, `shows ${seen.teams} teams of ${teamCount} and ${seen.games} bracket games`);
      if (width < 900) await phoneLayout(page, false);
    });
  }
  const [width, height] = SIZES[0];
  for (const [name, run] of [['standings', standingsNumbers], ['frontoffice', frontOfficeNumbers], ['postseason', postseasonNumbers]]) {
    checks.push({ name: 'numbers ' + name, width, height, run: page => run(page, root) });
  }
  return checks;
}
