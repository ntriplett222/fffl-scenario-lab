// FFFL-PS3 host test: the post-season view inside the Scenario Lab app (index.html#postseason) and postseason.js / postseason.css / postseason.html as the app shares them.
//   1 static: the route, PAGE entry, nav and tab-bar data-views, the first Playoffs chip, the page and container in index.html, the script and stylesheet links;
//   2 hybrid-preview.js wiring: showView, mountPostseason (called once), the team change hook, one Home panel (run in a vm on a small fake DOM: present with data, absent without);
//   3 postseason.js mount() (vm, fake DOM, fake fetch): the four sections for the app's selected team, a new team draws again, the unavailable message,
//     the loading line, the 5-minute re-fetch rule with cache: 'no-cache', a failed re-fetch keeps the data, the Home summary;
//   4 postseason.css: every selector (also inside @media) starts with .ps-page or .ps-view; postseason.html keeps working (body class, link into the app);
//   5 postseason.js starts the standalone page only on a page whose body has class ps-page.
// Fixture: scripts/fixtures/postseason/postseason-2026.json (synthetic; PS1). Run from app/:  node scripts/test-hybrid-postseason.mjs
// Node built-ins only, no network. One PASS or FAIL line per check; exit code 1 on any failure.
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

const app = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = f => fs.readFileSync(path.join(app, f), 'utf8');
const html = read('index.html'), js = read('hybrid-preview.js'), PSJS = read('postseason.js'), PSCSS = read('postseason.css'), PSHTML = read('postseason.html');
const FIXTURE = JSON.parse(read('scripts/fixtures/postseason/postseason-2026.json'));
const clone = () => JSON.parse(JSON.stringify(FIXTURE));
const plain = x => JSON.parse(JSON.stringify(x));
const stripComments = s => s.replace(/<!--[\s\S]*?-->/g, '').replace(/\/\*[\s\S]*?\*\//g, '');
const attrs = tag => Object.fromEntries([...tag.matchAll(/\s([a-z-]+)="([^"]*)"/g)].map(m => [m[1], m[2]]));
const section = (src, open, close) => { const i = src.indexOf(open); assert.ok(i >= 0, 'found ' + open); const j = src.indexOf(close, i); assert.ok(j > i, 'closed ' + open); return src.slice(i, j); };
const tick = () => new Promise(r => setImmediate(r));

let failed = 0, passed = 0;
async function check(name, fn) {
  try { await fn(); passed++; console.log('PASS ' + name); }
  catch (e) { failed++; console.log('FAIL ' + name + ': ' + (e && e.message ? e.message.split('\n')[0] : e)); }
}

// ---------------------------------------------------------------- a small fake DOM and the harness that loads postseason.js into a vm context
class N {
  constructor(tag) { this.tagName = tag; this.children = []; this.className = ''; this.attrs = {}; this.hidden = false; this.innerHTML = ''; this._text = ''; this.id = ''; this.parent = null; this.value = ''; }
  get firstChild() { return this.children[0] || null; }
  get lastChild() { return this.children[this.children.length - 1] || null; }
  set textContent(v) { this._text = String(v); this.children = []; }
  get textContent() { return this._text + this.children.map(c => c.textContent).join(''); }
  appendChild(c) { c.parent = this; this.children.push(c); return c; }
  removeChild(c) { this.children = this.children.filter(x => x !== c); return c; }
  insertBefore(c, ref) { const i = ref ? this.children.indexOf(ref) : -1; if (i < 0) this.children.push(c); else this.children.splice(i, 0, c); c.parent = this; return c; }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; }
  addEventListener() {}
}
const walk = (n, f, out = []) => { if (f(n)) out.push(n); n.children.forEach(c => walk(c, f, out)); return out; };
const byClass = (n, cls) => walk(n, x => x.className.split(' ').includes(cls));
const byTag = (n, tag) => walk(n, x => x.tagName === tag);

// Fake network: mode 'ok' serves net.body, 'status' answers 500, 'reject' rejects; net.gate (a promise) holds every answer until it settles.
function makeNet() {
  const net = { mode: 'ok', body: JSON.stringify(FIXTURE), calls: [], gate: null };
  const okRes = () => ({ status: 200, text: () => Promise.resolve(net.body) });
  net.fetch = (url, o) => {
    net.calls.push({ url, o });
    if (net.mode === 'reject') return Promise.reject(new Error('network down'));
    if (net.mode === 'status') return Promise.resolve({ status: 500, text: () => Promise.resolve('') });
    return net.gate ? net.gate.then(okRes) : Promise.resolve(okRes());
  };
  return net;
}
function makeCtx(net, marker = false) {
  const log = { intervals: [], byIdCalls: 0 };
  const document = {
    createElement: tag => new N(tag),
    getElementById: () => { log.byIdCalls++; return new N('div'); },
    body: { classList: { contains: c => marker && c === 'ps-page' } },
    readyState: 'complete'
  };
  const ctx = vm.createContext({ document, fetch: net.fetch, setInterval: (fn, ms) => { log.intervals.push({ fn, ms }); return log.intervals.length; }, location: { hash: '' }, addEventListener() {}, __now: 1.8e12 });
  vm.runInContext('Date.now = function () { return globalThis.__now; };', ctx);   // the re-fetch rule reads Date.now(): the test moves the clock
  vm.runInContext(PSJS, ctx, { filename: 'postseason.js' });
  return { ctx, P: ctx.FFFL_POSTSEASON, log };
}
function mountView(net, getTeam) {
  const h = makeCtx(net), box = new N('div');
  box.id = 'postseason';
  box.appendChild(Object.assign(new N('p'), { _text: 'Loading post-season data…' }));   // the page's own placeholder line
  const m = h.P.mount(box, getTeam);
  return { ...h, box, m };
}
const sectionsOf = box => byTag(box, 'section').map(s => ({ h2: byTag(s, 'h2')[0].textContent, body: byClass(s, 'ps-body')[0].innerHTML }));
const WANT_H2 = ['This week', 'Lineup check', 'Roster', 'Bracket'];
const bodiesFor = (P, id) => [P.thisWeekHtml(FIXTURE, id), P.lineupCheckHtml(FIXTURE, id), P.rosterHtml(FIXTURE, id), P.bracketHtml(FIXTURE, id)];

// ---------------------------------------------------------------- 1 static: index.html and hybrid-preview.js
const ROUTE_SRC = js.match(/var ROUTES = (\{[\s\S]*?\});/), VFH = js.match(/function viewFromHash\(\) \{[\s\S]*?\n  \}/);
await check('route: #postseason opens the postseason view (ROUTES, evaluated in a vm), PAGE has its title, skip text and target, and L.postseason points inside the app', () => {
  assert.ok(ROUTE_SRC && VFH, 'ROUTES and viewFromHash found');
  const ctx = vm.createContext({ location: { hash: '#postseason' } });
  vm.runInContext('var ROUTES = ' + ROUTE_SRC[1] + ';\n' + VFH[0], ctx);
  assert.equal(vm.runInContext('viewFromHash()', ctx), 'postseason');
  ctx.location.hash = '#nonsense';
  assert.equal(vm.runInContext('viewFromHash()', ctx), 'home', 'an unknown id still shows Home');
  assert.ok(js.includes("postseason: { title: 'Post-season · FFFL Scenario Lab', skip: 'Skip to Post-season content', target: 'ported-page', label: 'Post-season content' }"), 'PAGE');
  assert.ok(js.includes("postseason: 'index.html#postseason'"), 'L.postseason');
  assert.ok(js.includes("var POSTSEASON = ['postseason']"), 'view list');
});
await check('nav and tab bar: Playoffs (nav-overview) and the Playoffs tab (tb-overview) cover postseason; still seven nav groups and five tabs', () => {
  const nav = section(html, '<nav class="shell-nav"', '</nav>'), bar = section(html, '<nav class="tabbar"', '</nav>');
  assert.equal((nav.match(/<a /g) || []).length, 7, 'seven nav groups');
  assert.equal((bar.match(/class="tab"/g) || []).length, 5, 'five tabs');
  assert.ok(html.includes('<a href="index.html#overview" id="nav-overview" data-views="overview trends seeding impact postseason">Playoffs</a>'), 'nav-overview');
  const tb = attrs(bar.match(/<a [^>]*id="tb-overview"[^>]*>/)[0]);
  assert.equal(tb['data-views'], 'overview trends seeding impact postseason', 'tb-overview');
  assert.ok(!/id="nav-postseason"/.test(html) && !/id="tb-postseason"/.test(html), 'Post-season is a chip of Playoffs, not a nav item or a tab');
});
await check('Playoffs sub-navigation: Post-season is the first chip, in-app link with data-view; the chip is visible on the postseason view', () => {
  const block = section(html, '<nav id="playoffs-subnav"', '</nav>');
  const links = [...block.matchAll(/<a [^>]*>[^<]*<\/a>/g)].map(m => m[0]);
  assert.equal(links.length, 5);
  assert.equal(links[0], '<a class="button" id="sub-postseason" data-view="postseason" href="index.html#postseason">Post-season</a>');
  assert.deepEqual(links.map(l => attrs(l)['data-view']), ['postseason', 'overview', 'trends', 'seeding', 'impact']);
  assert.ok(js.includes("$('playoffs-subnav').classList.toggle('hidden', !(v === 'overview' || v === 'trends' || v === 'seeding' || v === 'impact' || v === 'postseason'));"), 'visibility line');
});
await check('page: #page-postseason sits inside #ported-page with an h1 and the container #postseason (class ps-view, not ported-body); the app page is not marked ps-page', () => {
  assert.ok(html.includes('<div id="page-postseason" class="ported-view hidden">'));
  assert.ok(html.includes('<h1 class="pv-title">Post-season</h1>'));
  assert.ok(html.includes('<div id="postseason" class="ps-view">'));
  const at = html.indexOf('id="page-postseason"');
  assert.ok(at > html.indexOf('<section id="ported-page"') && at < html.indexOf('<section id="fo-page"'), 'inside #ported-page');
  assert.ok(!/class="[^"]*\bps-page\b/.test(html), 'no element of index.html carries the standalone marker class');
  assert.equal((html.match(/class="ported-body[^"]*"/g) || []).length, 11, 'the eleven ported-body containers are unchanged');
});
await check('links: postseason.css after hybrid-preview.css, postseason.js after hybrid-frontoffice.js and before hybrid-preview.js; no inline script or style added for it', () => {
  const css = f => html.indexOf('<link rel="stylesheet" href="' + f + '">'), scr = f => html.indexOf('<script src="' + f + '"></script>');
  assert.ok(css('hybrid-preview.css') > 0 && css('postseason.css') > css('hybrid-preview.css'), 'stylesheet order');
  assert.ok(scr('hybrid-frontoffice.js') > 0 && scr('postseason.js') > scr('hybrid-frontoffice.js') && scr('postseason.js') < scr('hybrid-preview.js'), 'script order');
  assert.equal((html.match(/<script src="postseason\.js"><\/script>/g) || []).length, 1, 'one script tag');
  assert.equal((html.match(/<link rel="stylesheet" href="postseason\.css">/g) || []).length, 1, 'one stylesheet link');
});
await check('showView and wiring in hybrid-preview.js: onPost shows the page and opens the view; the pinned PORTED.concat line is unchanged; mountPostseason is called once (in init); changeTeam tells the view', () => {
  const sv = js.slice(js.indexOf('function showView(v) {'), js.indexOf('function wireViews('));
  assert.ok(sv.includes("onPost = POSTSEASON.indexOf(v) >= 0") && sv.includes('onImpact || onData || onPost || onWatch'), 'onPost joins onShell');
  assert.ok(sv.includes("PORTED.concat(LEAGUE, WATCH, MANAGERS, IMPACT, UPDATES).forEach(function (id) { $('page-' + id).classList.toggle('hidden', id !== v); });"), 'the existing toggle line is unchanged');
  assert.ok(sv.includes("POSTSEASON.forEach(function (id) { $('page-' + id).classList.toggle('hidden', id !== v); });"), 'the page toggle for postseason');
  assert.ok(sv.includes('if (onPost && postseason) postseason.open();'), 'open on entry');
  assert.equal((js.match(/mountPostseason\(\)/g) || []).length, 2, 'the definition and one call');
  const init = js.slice(js.indexOf('function init() {'));
  assert.ok(init.indexOf('mountPostseason();') > 0 && init.indexOf('mountPostseason();') < init.indexOf('ui.loading = true;'), 'called in init, before the snapshot load starts');
  assert.ok(js.includes("postseason = P.mount(box, function () { return ui.team; });"), 'the selected team is the app\'s');
  const ct = js.slice(js.indexOf('function changeTeam(id) {'), js.indexOf('function setupTeams('));
  assert.ok(ct.includes('if (postseason) postseason.focusChanged(id);'), 'team change hook');
  assert.ok(!js.includes('fffl-postseason') && !/mountPostseason\b[\s\S]{0,40}localStorage/.test(js), 'no new storage key in hybrid-preview.js');
});

// ---------------------------------------------------------------- 2 the Home panel (the real function, run in a vm on stand-ins for the page's helpers)
function homeHarness() {
  const src = js.slice(js.indexOf('function homePostseason('), js.indexOf('function loadingState()'));
  assert.ok(src.startsWith('function homePostseason('), 'function found');
  const ctx = vm.createContext({
    postseason: null, L: { postseason: 'index.html#postseason' },
    el: (tag, cls, text) => { const n = new N(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; },
    add: (parent, ...kids) => { kids.forEach(k => parent.appendChild(k)); return parent; },
    p: text => { const n = new N('p'); n.textContent = text; return n; },
    card: (title, ...kids) => { const s = new N('section'); s.className = 'panel hybrid-card'; const h = new N('h2'); h.className = 'ribbon'; h.textContent = title; s.appendChild(h); kids.forEach(k => s.appendChild(k)); return s; },
    actions: (...kids) => { const d = new N('div'); d.className = 'action-row'; kids.forEach(k => d.appendChild(k)); return d; },
    a: (label, href, cls) => { const n = new N('a'); n.className = cls || 'text-link'; n.textContent = label; n.href = href; return n; }
  });
  vm.runInContext(src, ctx);
  const page = () => { const w = new N('div'); const hero = new N('section'); hero.className = 'hero'; const q = new N('section'); w.appendChild(hero); w.appendChild(q); return { w, hero, q }; };
  return { ctx, page };
}
await check('Home panel (vm): one Post-season panel directly under the hero when the module has data, with the facts and one link to #postseason', () => {
  const { ctx, page } = homeHarness(), { w, hero, q } = page();
  const { P } = makeCtx(makeNet());
  ctx.postseason = { summary: () => P.homeSummary(FIXTURE, 'wod') };
  ctx.homePostseason(w);
  assert.equal(w.children.length, 3);
  assert.equal(w.children[0], hero, 'the hero stays first');
  assert.equal(w.children[1].id, 'home-postseason', 'the panel is the second child');
  assert.equal(w.children[2], q);
  const panel = w.children[1], t = panel.textContent;
  assert.ok(t.includes(FIXTURE.teams.wod.name), 'names the selected team');
  assert.ok(t.includes('Week: Week ' + FIXTURE.currentWeek) && t.includes('Opponent: ') && t.includes('Live score: You '), t);
  assert.ok(!t.includes('ESPN projection') && !t.includes('Lineup check'), 'only the four facts, no lineup detail');
  const links = walk(panel, x => x.tagName === 'a');
  assert.equal(links.length, 1);
  assert.equal(links[0].href, 'index.html#postseason');
  assert.equal(links[0].className, 'button', 'the panel link is a plain button (Home keeps one "button primary", the hero)');   // FFFL-PS3 round 3
  assert.ok(js.includes("a('Open the post-season view', L.postseason, 'button')") && !js.includes("'Open the post-season view', L.postseason, 'button primary'"), 'source: plain button class');
  assert.equal(walk(w, x => x.id === 'home-postseason').length, 1, 'one panel');
});
await check('Home panel (vm): a team with no game shows the fixed sentence and no facts; no data (summary null) or no module adds nothing', () => {
  const { ctx, page } = homeHarness(), d = clone(); delete d.lineups.nix;
  const { P } = makeCtx(makeNet());
  let pg = page();
  ctx.postseason = { summary: () => P.homeSummary(d, 'nix') };
  ctx.homePostseason(pg.w);
  assert.equal(pg.w.children.length, 3);
  assert.ok(pg.w.children[1].textContent.includes(P.NO_GAME), 'no-game sentence');
  assert.ok(!pg.w.children[1].textContent.includes('Live score'), 'no facts');
  for (const post of [{ summary: () => null }, null, undefined, {}]) {
    pg = page(); ctx.postseason = post; ctx.homePostseason(pg.w);
    assert.equal(pg.w.children.length, 2, 'nothing added for ' + JSON.stringify(post));
  }
  ctx.postseason = { summary: () => P.homeSummary(FIXTURE, 'wod') };
  ctx.homePostseason(null);   // no built page: nothing to do, no throw
  assert.equal((js.match(/homePostseason\(/g) || []).length, 2, 'defined once and called once (from renderPhase, after buildPhase)');
  const rp = js.slice(js.indexOf('function renderPhase() {'), js.indexOf('function homePostseason('));
  assert.ok(rp.indexOf('add(ws, buildPhase(ui.phase));') > 0 && rp.indexOf('homePostseason(ws.lastChild);') > rp.indexOf('add(ws, buildPhase(ui.phase));'), 'after the phase is built');
});

// ---------------------------------------------------------------- 3 mount() in postseason.js
await check('homeSummary: the four Home facts for a team with a game; the fixed sentences for no game, over and pending; null for data that is not the schema', () => {
  const { P } = makeCtx(makeNet());
  const s = plain(P.homeSummary(FIXTURE, 'wod'));
  assert.equal(s.teamId, 'wod'); assert.equal(s.name, FIXTURE.teams.wod.name); assert.equal(s.message, '');
  const labels = s.rows.map(r => r[0]);
  for (const l of ['Week', 'Opponent', 'Live score']) assert.ok(labels.includes(l), l);
  assert.ok(labels.every(l => ['Week', 'Opponent', 'Bracket', 'Live score'].includes(l)), labels.join());
  const none = clone(); delete none.lineups.nix;
  assert.deepEqual(plain(P.homeSummary(none, 'nix')).rows, []); assert.equal(P.homeSummary(none, 'nix').message, P.NO_GAME);
  const over = clone(); over.currentWeek = null; over.final = true; over.lineups = {};
  assert.equal(P.homeSummary(over, 'wod').message, P.OVER);
  const pend = clone(); pend.currentWeek = null; pend.final = false; pend.lineups = {};
  assert.equal(P.homeSummary(pend, 'wod').message, P.PENDING);
  assert.equal(P.homeSummary(null, 'wod'), null); assert.equal(P.homeSummary({}, 'wod'), null); assert.equal(P.homeSummary({ schemaVersion: 2 }, 'wod'), null);
  assert.equal(P.homeSummary(FIXTURE, 'unknown-team').teamId, Object.keys(FIXTURE.teams)[0], 'an unknown team falls back to the first team');
});
await check('mount: open() draws the four sections for the app\'s selected team (this week, lineup check, roster, bracket), the fixed note and the credit; there is no team picker', async () => {
  let team = 'wod';
  const net = makeNet(), { box, m, P } = mountView(net, () => team);
  await m.open();
  assert.deepEqual(sectionsOf(box).map(s => s.h2), WANT_H2);
  assert.deepEqual(sectionsOf(box).map(s => s.body), bodiesFor(P, 'wod'));
  assert.equal(byTag(box, 'select').length, 0, 'the team is the app\'s: no picker');
  assert.equal(byClass(box, 'ps-fixed')[0].textContent, P.FIXED_TEXT);
  assert.equal(byClass(box, 'ps-credit')[0].textContent, FIXTURE.credit);
  assert.equal(byClass(box, 'ps-content')[0].hidden, false); assert.equal(byClass(box, 'ps-foot')[0].hidden, false); assert.equal(byClass(box, 'ps-message')[0].hidden, true);
  assert.ok(byClass(box, 'ps-updated')[0].innerHTML.includes('class="updated"'), 'Updated line');
  assert.equal(box.children.length, 3, 'the placeholder line was replaced by message, content and footer');
});
await check('mount: a new selected team draws again in place (focusChanged); an unknown or missing team falls back to the first team; focusChanged before open() draws nothing', async () => {
  let team = 'wod';
  const net = makeNet(), { box, m, P } = mountView(net, () => team);
  m.focusChanged('doug');
  assert.equal(box.children.length, 1, 'nothing built before the view opens');
  await m.open();
  const first = sectionsOf(box).map(s => s.body);
  team = 'doug'; m.focusChanged('doug');
  const second = sectionsOf(box).map(s => s.body);
  assert.deepEqual(second, bodiesFor(P, 'doug'));
  assert.notDeepEqual(second, first, 'another team gives other content');
  assert.equal(net.calls.length, 1, 'a team change fetches nothing');
  const firstId = Object.keys(FIXTURE.teams)[0];
  team = null; m.focusChanged(null);
  assert.deepEqual(sectionsOf(box).map(s => s.body), bodiesFor(P, firstId), 'no team yet');
  team = 'not-a-team'; m.focusChanged('not-a-team');
  assert.deepEqual(sectionsOf(box).map(s => s.body), bodiesFor(P, firstId), 'unknown team');
  const m2 = mountView(makeNet(), () => { throw new Error('boom'); });
  await m2.m.open();
  assert.deepEqual(sectionsOf(m2.box).map(s => s.body), bodiesFor(m2.P, firstId), 'a throwing getTeam is treated as no team');
});
await check('mount: the loading line shows until the data arrives; data that is missing, a non-200 answer, a rejected fetch or the wrong schema shows the unavailable message and no sections', async () => {
  const net = makeNet(); let release; net.gate = new Promise(r => { release = r; });
  const v = mountView(net, () => 'wod');
  const opened = v.m.open();
  await tick();
  assert.equal(byClass(v.box, 'ps-message')[0].textContent, 'Loading post-season data…');
  assert.equal(byClass(v.box, 'ps-message')[0].hidden, false); assert.equal(byClass(v.box, 'ps-content')[0].hidden, true);
  assert.equal(v.m.summary(), null, 'no summary while loading');
  release(); await opened;
  assert.equal(byClass(v.box, 'ps-content')[0].hidden, false);
  for (const setup of [n => { n.mode = 'status'; }, n => { n.mode = 'reject'; }, n => { n.body = '{"schemaVersion":2}'; }, n => { n.body = 'not json'; }, n => { n.body = ''; }]) {
    const bad = makeNet(); setup(bad);
    const w = mountView(bad, () => 'wod');
    await w.m.open();
    const msg = byClass(w.box, 'ps-message')[0];
    assert.equal(msg.textContent, w.P.UNAVAILABLE); assert.equal(msg.hidden, false);
    assert.equal(byClass(w.box, 'ps-content')[0].hidden, true); assert.equal(byClass(w.box, 'ps-foot')[0].hidden, true);
    assert.equal(w.m.summary(), null, 'no Home summary without data');
  }
});
await check('mount: the data is fetched from data/postseason-2026.json with cache no-cache; it is fetched again only when the last fetch is more than 5 minutes old; concurrent calls share one request', async () => {
  const net = makeNet(), { ctx, m, P } = mountView(net, () => 'wod'), R = P.REFETCH_MS, t0 = 1.8e12;
  assert.equal(R, 5 * 60 * 1000);
  ctx.__now = t0;
  await m.open();
  assert.equal(net.calls.length, 1);
  assert.equal(net.calls[0].url, 'data/postseason-2026.json');
  assert.deepEqual(plain(net.calls[0].o), { cache: 'no-cache' });
  ctx.__now = t0 + R; await m.load();
  assert.equal(net.calls.length, 1, 'exactly 5 minutes is not older than 5 minutes');
  await m.open();
  assert.equal(net.calls.length, 1, 'opening again inside 5 minutes fetches nothing');
  ctx.__now = t0 + R + 1;
  const a = m.load(), b = m.load();
  assert.equal(a, b, 'one pending request is shared');
  await a;
  assert.equal(net.calls.length, 2, 'more than 5 minutes: fetched again, once');
  ctx.__now = t0 + R + 1 + 1000; await m.open();
  assert.equal(net.calls.length, 2, 'the new fetch restarts the 5 minutes');
  ctx.__now = t0 + 2 * R + 5000; await m.open();
  assert.equal(net.calls.length, 3, 'opening after 5 more minutes fetches again');
});
await check('mount: a failed re-fetch keeps the data already shown (the sections and the Home summary stay)', async () => {
  const net = makeNet(), { ctx, box, m, P } = mountView(net, () => 'wod'), R = P.REFETCH_MS, t0 = 1.8e12;
  ctx.__now = t0; await m.open();
  const before = sectionsOf(box).map(s => s.body);
  for (const mode of ['status', 'reject']) {
    net.mode = mode; ctx.__now += R + 1;
    await m.open();
    assert.equal(net.calls[net.calls.length - 1].url, 'data/postseason-2026.json');
    assert.deepEqual(sectionsOf(box).map(s => s.body), before, mode + ': same sections');
    assert.equal(byClass(box, 'ps-content')[0].hidden, false, mode + ': content still shown');
    assert.notEqual(m.summary(), null, mode + ': summary kept');
  }
  assert.equal(net.calls.length, 3);
});
await check('mount: load() alone (the Home panel) fetches and gives summary() without building or drawing the view; summary() follows the selected team', async () => {
  let team = 'wod';
  const net = makeNet(), { box, m, P } = mountView(net, () => team);
  assert.equal(m.summary(), null, 'null before any data');
  await m.load();
  assert.equal(box.children.length, 1, 'the container is untouched until the view opens');
  assert.equal(m.summary().name, FIXTURE.teams.wod.name);
  team = 'doug';
  assert.equal(m.summary().name, FIXTURE.teams.doug.name);
  assert.deepEqual(plain(m.summary()), plain(P.homeSummary(FIXTURE, 'doug')));
  assert.ok(Object.isFrozen(m), 'the returned object is frozen');
  assert.deepEqual(Object.keys(m).sort(), ['focusChanged', 'load', 'open', 'summary']);
});
await check('mount: the Updated line has a 60 second clock after the view opens; the clock redraws only that line', async () => {
  const net = makeNet(), { box, m, log } = mountView(net, () => 'wod');
  assert.equal(log.intervals.length, 0);
  await m.open(); await m.open();
  assert.equal(log.intervals.length, 1, 'one clock');
  assert.equal(log.intervals[0].ms, 60000);
  const upd = byClass(box, 'ps-updated')[0], bodies = sectionsOf(box).map(s => s.body);
  upd.innerHTML = 'stale text';
  log.intervals[0].fn();
  assert.ok(upd.innerHTML.includes('class="updated"'), 'Updated line redrawn');
  assert.deepEqual(sectionsOf(box).map(s => s.body), bodies, 'sections untouched');
});

// ---------------------------------------------------------------- 4 postseason.css and postseason.html
await check('postseason.css: every selector, also inside @media, starts with .ps-page or .ps-view; the only at-rule is @media; no :root, body or html rule; no external resource', () => {
  const css = stripComments(PSCSS);
  const preludes = [...css.matchAll(/([^{}]+)\{/g)].map(m => m[1].trim()).filter(Boolean);
  assert.ok(preludes.length > 40, 'rules found: ' + preludes.length);
  let selectors = 0;
  for (const pre of preludes) {
    if (pre.startsWith('@')) { assert.ok(/^@media\b/.test(pre), 'only @media: ' + pre); continue; }
    for (const sel of pre.split(',')) { selectors++; assert.ok(/^\.(ps-page|ps-view)(?![\w-])/.test(sel.trim()), 'scoped: ' + sel.trim()); }
  }
  assert.ok(selectors > 40);
  assert.ok(!/:root|(^|[\s,}])(body|html)\s*[{,]/.test(css), 'no :root, body or html rule');
  assert.ok(!/@import|url\(|https?:/.test(css), 'no external resource');
});
await check('postseason.css: the view uses the app\'s tokens (with dark fallbacks) and the standalone page defines its own light and dark values on .ps-page only', () => {
  const css = stripComments(PSCSS);
  for (const t of ['--panel', '--line', '--text', '--muted', '--teal']) assert.ok(css.includes('var(' + t + ','), 'view uses ' + t + ' with a fallback');
  const dark = css.match(/@media \(prefers-color-scheme: dark\)\s*\{\s*\.ps-page\s*\{[^}]*--bg:\s*#07151f[^}]*\}\s*\}/);
  assert.ok(dark, 'dark values are inside @media on .ps-page');
  const page = css.match(/\.ps-page\s*\{[^}]*\}/)[0];
  for (const t of ['--bg', '--panel', '--text', '--muted', '--line', '--teal', '--red', '--gold']) assert.ok(page.includes(t + ':'), '.ps-page defines ' + t);
  assert.ok(!/\.ps-view\s*\{[^}]*--(bg|panel|text|muted|line|teal|red|gold)\s*:/.test(css), 'the view container never redefines the app\'s tokens');
});
await check('postseason.html: still standalone (body class ps-page, own script and stylesheet, no external resource) and has an "Open in Scenario Lab" link to index.html#postseason', () => {
  const h = stripComments(PSHTML);
  assert.ok(/<body class="ps-page">/.test(h), 'body marker');
  assert.ok(/<main class="[^"]*\bps-view\b[^"]*">/.test(h), 'main carries ps-view');
  assert.ok(h.includes('<link rel="stylesheet" href="postseason.css">') && h.includes('<script src="postseason.js"></script>'));
  assert.ok(/<a href="index\.html#postseason">Open in Scenario Lab<\/a>/.test(h), 'link into the app');
  assert.ok(!/(?:src|href)="(?:https?:)?\/\//.test(h), 'no external resource');
  for (const id of ['ps-message', 'ps-content', 'ps-footer', 'ps-picker', 'ps-updated', 'ps-note', 'ps-this-week', 'ps-lineup', 'ps-roster', 'ps-bracket', 'ps-credit']) assert.ok(h.includes('id="' + id + '"'), id);
});
await check('the app shares the files without a workflow change: index.html links the same postseason.js and postseason.css names the publish workflow already copies', () => {
  assert.ok(html.includes('href="postseason.css"') && html.includes('src="postseason.js"'));
  assert.ok(fs.existsSync(path.join(app, 'postseason.css')) && fs.existsSync(path.join(app, 'postseason.js')) && fs.existsSync(path.join(app, 'postseason.html')));
  assert.ok(!/\.innerHTML\s*=(?!\s*(?:v\.|updatedHtml\())/.test(PSJS), 'every innerHTML write takes built (escaped) view strings');
  // FFFL-PS3 round 3 regressions: the guard is not vacuous, and the pattern cannot backtrack whitespace into the lookahead
  assert.equal((PSJS.match(/\.innerHTML\s*=/g) || []).length, 7, 'postseason.js has exactly 7 innerHTML writes');
  const rawWrite = /\.innerHTML\s*=(?!\s*(?:v\.|updatedHtml\())/;
  assert.ok(rawWrite.test('x.innerHTML = data.name') && rawWrite.test('x.innerHTML=   raw'), 'a raw write is caught');
  assert.ok(!rawWrite.test('els.a.innerHTML = v.week') && !rawWrite.test('el.innerHTML = updatedHtml(d)'), 'escaped writes are not flagged');
});

// ---------------------------------------------------------------- 5 the standalone start
await check('postseason.js: loaded in the app (body without class ps-page) it exports mount and starts nothing: no fetch, no element lookup, no interval', async () => {
  const net = makeNet(), { ctx, P, log } = makeCtx(net, false);
  await tick();
  assert.equal(net.calls.length, 0); assert.equal(log.byIdCalls, 0); assert.equal(log.intervals.length, 0);
  assert.equal(typeof P.mount, 'function'); assert.ok(Object.isFrozen(P));
  assert.equal(P.REFETCH_MS, 300000);
  const noBody = vm.createContext({ document: { getElementById: () => null }, fetch: net.fetch });
  vm.runInContext(PSJS, noBody);
  await tick();
  assert.equal(net.calls.length, 0, 'a document without a body starts nothing');
  assert.equal(ctx.FFFL_POSTSEASON, P);
});
await check('postseason.js: on a page whose body has class ps-page (postseason.html) the standalone page still starts and fetches data/postseason-2026.json once', async () => {
  const net = makeNet(), { log } = makeCtx(net, true);
  await tick(); await tick();
  assert.equal(net.calls.length, 1);
  assert.equal(net.calls[0].url, 'data/postseason-2026.json');
  assert.ok(log.byIdCalls > 0, 'the page elements were looked up');
});

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) { console.log('FAILED'); process.exitCode = 1; } else console.log('ALL PASS');
