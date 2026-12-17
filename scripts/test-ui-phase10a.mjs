// FFFL-UI10a host test: shared favorites, the Favorite teams card, the seven question cards and the season summary pill on Home.
//   a mergeFavorites (hybrid-scenario.js): absent key, other fields kept, null / array / bad JSON;   b the read rule equals app.js (its own default, merge and favorites() run in a vm), unique ids only;
//   c the star and the Team sheet toggle (text, aria-pressed, name, disabled, toggle, one-field write, unknown ids dropped, bad text left alone, blocked storage, Home re-render, wiring);
//   d the Favorite teams card (rows, seed order, cells, focus row, button cells, no links, captions, empty state, phases);   e the seven questions (text, order, hrefs, every phase);
//   f the season summary pill (weeks 0, 1, 2+, byes 1 and 2, rules left out, no season);   g no new storage key or storage API;   h classic.html, app.js and style.css unchanged.
// The real source of hybrid-preview.js runs in a vm: the shared-favorites slice on a small fake DOM with storage doubles, and the panel builders (as test-ui-phase7a.mjs does). The stylesheet is not read here
// (decision T1: CSS rules are covered by the whole-file tests and the operator's browser checks).
// Run from app/:  node scripts/test-ui-phase10a.mjs
// Node built-ins only. One PASS line per check; exit code 1 on any failure. What needs a browser (layout, tap targets, the click path) is left to the operator.
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

const app = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = f => fs.readFileSync(path.join(app, f), 'utf8');

let failed = 0, passed = 0;
function check(name, fn) {
  try { fn(); passed++; console.log('PASS ' + name); }
  catch (e) { failed++; console.log('FAIL ' + name + ': ' + (e && e.message ? e.message.split('\n')[0] : e)); }
}

const js = read('hybrid-preview.js'), scen = read('hybrid-scenario.js'), appjs = read('app.js');
// exact markers: each must be found (the slice starts at a and ends before b)
const slice = (src, a, b) => { const i = src.indexOf(a); assert.ok(i >= 0, 'found ' + a); const j = src.indexOf(b, i + a.length); assert.ok(j > i, 'found ' + b); return src.slice(i, j); };
const between = (a, b) => slice(js, a, b);
const stripComments = s => String(s).replace(/\/\*[\s\S]*?\*\//g, '').replace(/^[ \t]*\/\/.*$/gm, '');   // block comments and whole-line // comments only
const KEY = 'fffl-portal-v1';

// ---------------------------------------------------------------- the real hybrid-scenario.js (loaded as test-hybrid-scenario.mjs does)
const sctx = vm.createContext({});
for (const f of ['number-format.js', 'engine.js', 'espn-overlay.js', 'odds-history.js', 'hybrid-scenario.js']) vm.runInContext(read(f), sctx, { filename: f });
const S = sctx.FFFL_HYBRID_SCENARIO;

// ---------------------------------------------------------------- a small fake DOM for the star slice (events, insertBefore, removeChild, parentNode, disabled, type)
class E2 {
  constructor(tag) { this.tag = tag; this.className = ''; this.kids = []; this.parentNode = null; this.attrs = {}; this.handlers = {}; this.disabled = false; this.type = ''; this.text = ''; }
  get textContent() { return this.text; }
  set textContent(v) { this.text = String(v); }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  getAttribute(k) { return Object.prototype.hasOwnProperty.call(this.attrs, k) ? this.attrs[k] : null; }
  appendChild(c) { c.parentNode = this; this.kids.push(c); return c; }
  insertBefore(c, ref) { const i = this.kids.indexOf(ref); assert.ok(i >= 0, 'insertBefore: reference node is a child'); c.parentNode = this; this.kids.splice(i, 0, c); return c; }
  removeChild(c) { const i = this.kids.indexOf(c); assert.ok(i >= 0, 'removeChild: node is a child'); this.kids.splice(i, 1); c.parentNode = null; return c; }
  addEventListener(t, f) { (this.handlers[t] = this.handlers[t] || []).push(f); }
  fire(t, ev) { (this.handlers[t] || []).forEach(f => f(ev || {})); }
}

// ---------------------------------------------------------------- the star slice: favoritesFrom, currentFavs, toggleFavorite, renderFavorite, wireFavorite, favSheetToggle (and the one write)
const STAR_SRC = between('  // Shared team focus (choice B)', '  // ---- data loading');
const DIDS = ['dak', 'got', ...Array.from({ length: 10 }, (_, i) => 't' + (i + 1))];   // 12 teams; dak and got are the original app's default favorites
function mkStar({ raw = null, blocked = false, team = 'dak', view = 'home', sheet = true } = {}) {
  const ls = { raw, writes: [], getItem() { if (blocked) throw new Error('storage blocked'); return ls.raw; }, setItem(k, v) { if (blocked) throw new Error('storage blocked'); ls.writes.push([k, v]); ls.raw = v; } };
  const teams = DIDS.map(id => ({ id, name: 'Name ' + id }));
  const st = { season: { teams }, standings: { byId: Object.fromEntries(teams.map(t => [t.id, t])) } }, ui = { team, view };
  const fav = new E2('button'), ws = new E2('main'), head = new E2('div'), done = new E2('button'), calls = { render: 0, change: [] }, loc = { hash: '' };
  head.appendChild(done);
  const ctx = vm.createContext({
    ORIGINAL_PREFS_KEY: KEY, st, ui, L: { team: 'index.html#team' }, sh: sheet ? { done } : {}, localStorage: ls, location: loc, FFFL_HYBRID_SCENARIO: S,
    safeGet: k => { try { return JSON.parse(ls.getItem(k)); } catch (e) { return null; } },   // the page's safeGet: parsed text, null when absent, unparseable or blocked
    $: id => (id === 'fav-btn' ? fav : id === 'workspace' ? ws : null),
    el: (tag, cls, text) => { const n = new E2(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; },
    renderPhase: () => { calls.render++; },
    changeTeam: id => { calls.change.push(id); ui.team = id; }
  });
  fav.disabled = true;
  vm.runInContext(STAR_SRC, ctx, { filename: 'hybrid-preview.js (favorites slice)' });
  return { ctx, ui, st, ls, fav, ws, head, done, calls, loc };
}
const paint = b => [b.textContent, b.getAttribute('aria-pressed'), b.getAttribute('aria-label'), b.disabled];

// ================================================================ a: mergeFavorites
check('a: mergeFavorites is exported; an absent key gives {"favorites":list} alone; null, an array and other JSON values start from {}', () => {
  assert.equal(typeof S.mergeFavorites, 'function');
  assert.equal(S.mergeFavorites(null, ['dak', 'got']), '{"favorites":["dak","got"]}');
  assert.equal(S.mergeFavorites(null, []), '{"favorites":[]}');
  for (const raw of ['null', '[1,2]', '"text"', '7', 'true']) assert.equal(S.mergeFavorites(raw, ['t1']), '{"favorites":["t1"]}', raw);
});
check('a: an object keeps every other field (equal after a JSON round trip, same order) and only favorites is replaced; a missing field is added', () => {
  const raw = '{"width":"wide","focus":"got","favorites":["dak"],"extra":{"a":[1,2]}}', out = S.mergeFavorites(raw, ['t1', 't2']);
  assert.equal(out, '{"width":"wide","focus":"got","favorites":["t1","t2"],"extra":{"a":[1,2]}}');
  const o = JSON.parse(out), r0 = JSON.parse(raw);
  assert.deepEqual({ ...o, favorites: 0 }, { ...r0, favorites: 0 });
  assert.deepEqual(o.favorites, ['t1', 't2']);
  assert.equal(S.mergeFavorites('{"focus":"got"}', ['t1']), '{"focus":"got","favorites":["t1"]}');
  assert.equal(S.mergeFavorites('{"focus":"got","favorites":"dak"}', []), '{"focus":"got","favorites":[]}');
});
check('a: text that is not valid JSON gives null (the caller writes nothing and leaves it alone)', () => {
  for (const raw of ['{not json', '{"favorites":', '', 'undefined']) assert.equal(S.mergeFavorites(raw, ['dak']), null, JSON.stringify(raw));
});

// ================================================================ b: the read rule equals app.js
const APP_DEFAULT = slice(appjs, 'let portalPrefs=', ',portalSection').slice('let portalPrefs='.length);
const APP_MERGE = slice(appjs, "if(saved&&typeof saved==='object')", '}catch{}');
const APP_FAV = slice(appjs, 'function favorites(){', '\nfunction applyWidth').trimEnd();
function appFavorites(raw) {   // app.js:4 (default, parse, merge) and :20 (favorites()) as written there; team(id) is a team of the 12 fixture ids
  const code = `let portalPrefs=${APP_DEFAULT};try{const saved=JSON.parse(__raw);${APP_MERGE}}catch{}\nconst team=id=>__ids.includes(id);\n${APP_FAV}\n__out=favorites();`;
  const c = vm.createContext({ __raw: raw, __ids: DIDS, __out: null });
  vm.runInContext(code, c, { filename: 'app.js (favorites rule)' });
  return [...c.__out];
}
check('b: the original app\'s own default, merge statement and favorites() are found in app.js (the default is dak and got)', () => {
  assert.equal(APP_DEFAULT, "{focus:'dak',favorites:['dak','got'],width:'wide'}");
  assert.equal(APP_MERGE, "if(saved&&typeof saved==='object')portalPrefs={...portalPrefs,...saved}");
  assert.equal(APP_FAV, 'function favorites(){return (Array.isArray(portalPrefs.favorites)?portalPrefs.favorites:[]).filter(id=>team(id));}');
});
check('b: for every stored text the hybrid read (favoritesFrom) equals app.js\'s favorites() with repeated ids dropped', () => {
  // app.js keeps the repeats of a hand-edited list, while its own toggle (a Set) and the hybrid keep each id once: that dedupe is the only difference.
  const { ctx } = mkStar(), cases = [null, '{}', '{"favorites":[]}', '{"favorites":["got","dak","xyz"]}', '{"favorites":"dak"}', '{"favorites":null}', 'null', '[1]', '{bad',
    '{"__proto__":{"favorites":["t2"]}}', '{"favorites":["t2","t2","t1"]}', '0', 'true', '"dak"', '{"focus":"t4"}', '{"favorites":["t10","dak",5,null]}'];
  for (const text of cases) {
    let parsed = null; if (text != null) { try { parsed = JSON.parse(text); } catch (e) { parsed = null; } }
    const appList = appFavorites(text);
    assert.deepEqual([...ctx.favoritesFrom(parsed, DIDS)], [...new Set(appList)], JSON.stringify(text));
  }
  assert.deepEqual(appFavorites(null), ['dak', 'got'], 'an absent key is the original\'s default');
  assert.deepEqual(appFavorites('{"favorites":[]}'), [], 'an empty list is respected');
  assert.deepEqual(appFavorites('{"favorites":["t2","t2","t1"]}'), ['t2', 't2', 't1'], 'app.js keeps repeats');
  assert.deepEqual([...ctx.favoritesFrom({ favorites: ['t2', 't2', 't1'] }, DIDS)], ['t2', 't1']);
});
check('b: the page reads the list once from the stored text (a first read with teams fixes it), not before teams are known', () => {
  const s = mkStar({ raw: '{"favorites":["t3","xyz","got"]}' });
  assert.deepEqual([...s.ctx.currentFavs()], ['t3', 'got']);
  s.ls.raw = '{"favorites":["t9"]}';
  assert.deepEqual([...s.ctx.currentFavs()], ['t3', 'got'], 'read once for the visit');
  const none = mkStar(); none.st.season = null;
  assert.deepEqual([...none.ctx.currentFavs()], [], 'no teams yet: nothing is fixed');
  none.st.season = { teams: DIDS.map(id => ({ id })) };
  assert.deepEqual([...none.ctx.currentFavs()], ['dak', 'got']);
});

// ================================================================ c: the star and the Team sheet toggle
check('c: the desktop star reads "☆ Favorite" / "★ Favorite" with aria-pressed false / true and the name "Favorite: <team>"; it is enabled with a team', () => {
  const s = mkStar({ team: 't3' });
  s.ctx.renderFavorite();
  assert.deepEqual(paint(s.fav), ['☆ Favorite', 'false', 'Favorite: Name t3', false], 'not a favorite');
  s.ui.team = 'dak'; s.ctx.renderFavorite();
  assert.deepEqual(paint(s.fav), ['★ Favorite', 'true', 'Favorite: Name dak', false], 'dak is in the default list');
});
check('c: with no team the star is disabled, unpressed and named "Favorite"', () => {
  const s = mkStar({ team: null });
  s.ctx.renderFavorite();
  assert.deepEqual(paint(s.fav), ['☆ Favorite', 'false', 'Favorite', true]);
  s.ctx.toggleFavorite();
  assert.deepEqual([s.ls.writes.length, s.calls.render], [0, 0], 'a toggle with no team does nothing');
});
check('c: the Team sheet toggle (favSheetToggle(true)) sits in the sheet head before Done, is painted like #fav-btn and follows it; favSheetToggle(false) takes it out', () => {
  const s = mkStar({ team: 't3' });
  s.ctx.renderFavorite();
  s.ctx.favSheetToggle(true);
  assert.equal(s.head.kids.length, 2); assert.equal(s.head.kids[1], s.done, 'Done stays last');
  const b = s.head.kids[0];
  assert.equal(b.tag, 'button'); assert.equal(b.type, 'button'); assert.ok(b.className.split(' ').includes('fav-toggle'));
  assert.deepEqual(paint(b), paint(s.fav)); assert.deepEqual(paint(b), ['☆ Favorite', 'false', 'Favorite: Name t3', false]);
  s.ctx.favSheetToggle(true); assert.equal(s.head.kids.length, 2, 'showing it twice adds one toggle');
  s.ctx.toggleFavorite();
  assert.deepEqual(paint(s.fav), ['★ Favorite', 'true', 'Favorite: Name t3', false]); assert.deepEqual(paint(b), paint(s.fav), 'both follow the state');
  s.ctx.favSheetToggle(false);
  assert.deepEqual(s.head.kids, [s.done]); assert.equal(b.parentNode, null);
  s.ctx.favSheetToggle(false);   // hiding twice is harmless
  s.ctx.favSheetToggle(true); assert.equal(s.head.kids.length, 2, 'it can be shown again'); assert.deepEqual(paint(s.head.kids[0]), paint(s.fav));
  s.ui.team = null; s.ctx.renderFavorite();
  assert.deepEqual(paint(s.head.kids[0]), ['☆ Favorite', 'false', 'Favorite', true], 'the sheet toggle is disabled with no team too');
});
check('c: favSheetToggle does nothing (no throw) when the sheet has no Done button', () => {
  const s = mkStar({ team: 't3', sheet: false });
  assert.doesNotThrow(() => { s.ctx.favSheetToggle(true); s.ctx.favSheetToggle(false); });
  assert.deepEqual(s.head.kids, [s.done]);
});
check('c: a toggle adds the focus team, a second one removes it; each writes the new list to fffl-portal-v1 and repaints; Home re-renders each time', () => {
  const s = mkStar({ team: 't3' });
  s.ctx.toggleFavorite();
  assert.deepEqual([...s.ctx.favs], ['dak', 'got', 't3']);
  assert.deepEqual(s.ls.writes, [[KEY, '{"favorites":["dak","got","t3"]}']]);
  assert.deepEqual(paint(s.fav), ['★ Favorite', 'true', 'Favorite: Name t3', false]);
  s.ctx.toggleFavorite();
  assert.deepEqual([...s.ctx.favs], ['dak', 'got']);
  assert.deepEqual(s.ls.writes[1], [KEY, '{"favorites":["dak","got"]}']); assert.equal(s.ls.writes.length, 2);
  assert.deepEqual(paint(s.fav), ['☆ Favorite', 'false', 'Favorite: Name t3', false]);
  assert.equal(s.calls.render, 2);
  s.ui.team = 'dak'; s.ctx.toggleFavorite();
  assert.deepEqual([...s.ctx.favs], ['got'], 'a default favorite can be removed');
  assert.equal(s.ls.writes[2][1], '{"favorites":["got"]}');
});
check('c: the write changes only favorites (other fields equal after a JSON round trip); an unknown stored id is lost on the next write', () => {
  const raw = '{"width":"standard","focus":"t3","favorites":["dak","zzz"],"x":{"a":[1]}}', s = mkStar({ raw, team: 'got' });
  s.ctx.toggleFavorite();
  assert.equal(s.ls.writes.length, 1); assert.equal(s.ls.writes[0][0], KEY);
  const o = JSON.parse(s.ls.writes[0][1]), r0 = JSON.parse(raw);
  assert.deepEqual({ ...o, favorites: 0 }, { ...r0, favorites: 0 });
  assert.deepEqual(o.favorites, ['dak', 'got'], 'zzz is gone, got is added');
  assert.deepEqual(Object.keys(o), Object.keys(r0), 'same fields in the same order');
});
check('c: unparseable stored text: the toggle works for the visit (in memory) and nothing is written; the text stays as it was', () => {
  const s = mkStar({ raw: '{bad', team: 't3' });
  s.ctx.toggleFavorite();
  assert.deepEqual([...s.ctx.favs], ['dak', 'got', 't3']);
  assert.equal(s.ls.writes.length, 0); assert.equal(s.ls.raw, '{bad');
  assert.deepEqual(paint(s.fav), ['★ Favorite', 'true', 'Favorite: Name t3', false]);
  s.ctx.toggleFavorite();
  assert.deepEqual([...s.ctx.favs], ['dak', 'got']); assert.equal(s.ls.writes.length, 0);
});
check('c: blocked storage: the toggle works for the visit and does not throw', () => {
  const s = mkStar({ blocked: true, team: 'dak' });
  assert.doesNotThrow(() => s.ctx.toggleFavorite());
  assert.deepEqual([...s.ctx.favs], ['got']); assert.deepEqual(paint(s.fav), ['☆ Favorite', 'false', 'Favorite: Name dak', false]);
  assert.doesNotThrow(() => s.ctx.toggleFavorite());
  assert.deepEqual([...s.ctx.favs], ['got', 'dak']); assert.equal(paint(s.fav)[1], 'true');
  assert.equal(s.ls.writes.length, 0);
});
check('c: Home is re-rendered only when the view is home', () => {
  const home = mkStar({ team: 't3', view: 'home' }), other = mkStar({ team: 't3', view: 'team' });
  home.ctx.toggleFavorite(); other.ctx.toggleFavorite();
  assert.deepEqual([home.calls.render, other.calls.render], [1, 0]);
  assert.deepEqual([...other.ctx.favs], ['dak', 'got', 't3'], 'the other view still toggles and writes');
  assert.equal(other.ls.writes.length, 1);
});
check('c: wireFavorite: the star and one delegated listener on the workspace are wired once; a team button (data-fav-team) sets the focus and opens Team outlook', () => {
  const s = mkStar({ team: 't3' });
  s.ctx.wireFavorite(); s.ctx.wireFavorite();
  assert.equal(s.fav.handlers.click.length, 1); assert.equal(s.ws.handlers.click.length, 1);
  s.fav.fire('click');
  assert.deepEqual([...s.ctx.favs], ['dak', 'got', 't3']); assert.equal(s.ls.writes.length, 1);
  const btn = id => ({ closest: sel => (sel === '[data-fav-team]' ? { getAttribute: k => (k === 'data-fav-team' ? id : null) } : null) });
  s.ws.fire('click', { target: { closest: () => null } });
  s.ws.fire('click', {});
  assert.deepEqual(s.calls.change, [], 'a click outside a team button does nothing');
  s.ws.fire('click', { target: btn('t5') });
  assert.deepEqual(s.calls.change, ['t5']); assert.equal(s.ui.team, 't5'); assert.equal(s.loc.hash, '#team');
});

// ================================================================ the Home slice (as test-ui-phase7a.mjs): state, el/add/a/pct, odds and standings, the panel builders through buildPhase
class N {
  constructor(tag) { this.tag = tag; this.className = ''; this.kids = []; this.parent = null; this.attrs = {}; this.style = {}; this._t = ''; }
  get firstChild() { return this.kids[0] || null; }
  get textContent() { return this.kids.length ? this.kids.map(k => k.textContent).join('') : this._t; }
  set textContent(v) { this._t = String(v); this.kids = []; }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  getAttribute(k) { return Object.prototype.hasOwnProperty.call(this.attrs, k) ? this.attrs[k] : null; }
  appendChild(c) { c.parent = this; this.kids.push(c); return c; }
  desc() { return this.kids.flatMap(k => [k, ...k.desc()]); }
  has(cls) { return this.className.split(' ').includes(cls); }
}
class T extends N { constructor(text) { super('#text'); this._t = String(text); } }
const doc = { createElement: tag => new N(tag), createTextNode: t => new T(t) };

const ID = i => 't' + i, IDS = Array.from({ length: 12 }, (_, i) => ID(i + 1));
function mkSeason() {
  const teams = IDS.map((id, i) => ({ id, name: 'Team ' + (i + 1), division: i < 4 ? 'East' : i < 8 ? 'West' : 'North' }));
  const pair = (a, b, w) => ({ a: ID(a), b: ID(b), scoreA: 110 + a, scoreB: 90 - (w === 2 ? b : 0) });
  const w1 = [[1, 2], [3, 4], [5, 6], [7, 8], [9, 10], [11, 12]].map(([a, b]) => pair(a, b, 1));
  const w2 = [[1, 3], [2, 4], [5, 7], [6, 8], [9, 11], [10, 12]].map(([a, b]) => pair(a, b, 2));
  const w3 = [[1, 5], [3, 4], [2, 6], [7, 8], [9, 10], [11, 12]].map(([a, b]) => ({ a: ID(a), b: ID(b) }));
  return { teams, weeks: [{ week: 1, games: w1 }, { week: 2, games: w2 }, { week: 3, games: w3 }], completedWeek: 2, regularSeasonWeeks: 4, rules: { playoffTeams: 7, divisionChampionSeeds: 2 },
    projections: { week: 3, teams: { t3: { starter: 112.4 }, t4: { starter: 98.1 } } } };
}
function mkOdds(skipId) {   // team i has 20000 - 1700 i of 20000 (100%, 91.5%, ... 6.5%); skipId has no row
  const ids = IDS.filter(id => id !== skipId), idx = id => IDS.indexOf(id);
  return { ids, runs: 20000, at: 1, week: 2, kind: 'x', model: 'm', counts: ids.map(id => 20000 - 1700 * idx(id)), seeds: ids.map(id => id === 't1' ? [6000] : id === 't3' ? [4] : id === 't12' ? null : [0]) };
}
const DEPTH = (qb, k, ds) => [{ position: 'QB', weeksWithoutBackup: qb, weeksCovered: 13 }, { position: 'RB', weeksWithoutBackup: 0, weeksCovered: 13 }, { position: 'D/ST', weeksWithoutBackup: ds, weeksCovered: 13 }, { position: 'K', weeksWithoutBackup: k, weeksCovered: 13 }];
function mkFo() { return { completedWeek: 2, teams: { t3: { summary: { wins: 1, allPlayExpectedWins: 1.4, scheduleLuckWins: -0.4 }, assessment: { depth: DEPTH(0, 11, 9) } } } }; }

const HOME_SRC = [between('  var PHASES = ', '  function $(id)'), between('  function $(id)', '  function fmtShort'), between('  // Latest poll row', '  // ---- freshness'), between('  // ---- panel builders', '  function renderPhase()')].join('\n');
function mkEnv({ season = mkSeason(), odds = mkOdds(), fo = mkFo(), team = 't3' } = {}) {
  const ctx = vm.createContext({ document: doc, Node: N, setTimeout: () => 1, window: { addEventListener() {}, removeEventListener() {} } });
  vm.runInContext(read('number-format.js'), ctx, { filename: 'number-format.js' });
  vm.runInContext(HOME_SRC, ctx, { filename: 'hybrid-preview.js (Home slice)' });
  ctx.st.season = season; ctx.st.standings = ctx.computeStandings(season); ctx.st.input = { data: season }; ctx.st.odds = odds; ctx.st.fo = fo; ctx.st.source = 'live';
  ctx.ui.team = team; ctx.ui.phase = 'season'; ctx.ui.view = 'home';
  return { ctx, build: ph => { ctx.ui.phase = ph; return ctx.buildPhase(ph); } };
}
const PHASES = ['playoffs', 'season', 'draft', 'review'];
const all = n => n.desc();
const titles = n => all(n).filter(x => x.tag === 'h2' && x.className === 'ribbon').map(x => x.textContent);
const cardOf = (n, title) => { const h = all(n).find(x => x.tag === 'h2' && x.textContent === title); assert.ok(h, 'card ' + title); return h.parent; };
const raceRows = env => { const t = all(env.ctx.playoffRace()).find(x => x.tag === 'table'); return all(t).filter(x => x.tag === 'tr' && x.parent.tag === 'tbody'); };
const bodyRows = card => all(card).filter(x => x.tag === 'tr' && x.parent.tag === 'tbody');
const cell = (row, i) => row.kids[i].textContent;
const raceRowOf = (rows, name) => rows.find(r => cell(r, 1).replace(' (focus)', '') === name);

// ================================================================ d: the Favorite teams card
const FAV_EMPTY = 'No favorites yet. Use ☆ Favorite beside Team focus to add teams.';
const UNSET = Symbol('ui.favs not set');   // the Home slice leaves ui.favs alone until renderPhase sets it (test-ui-phase7a.mjs never sets it)
function favSetup(opts, favs = ['t12', 't1', 't3']) { const env = mkEnv(opts); if (favs !== UNSET) env.ctx.ui.favs = favs; return env; }
check('d: the rows are the favorites in current seed order (not the stored order), one per team', () => {
  const env = favSetup(), card = cardOf(env.build('playoffs'), 'Favorite teams'), rows = bodyRows(card);
  const want = [...env.ctx.st.standings.ordered].filter(t => ['t12', 't1', 't3'].includes(t.id)).map(t => t.id);
  assert.deepEqual(want, ['t1', 't3', 't12'], 'the fixture\'s seed order');
  assert.deepEqual(rows.map(r => r.kids[0].kids[0].getAttribute('data-fav-team')), want);
  assert.equal(rows.length, 3);
  assert.deepEqual(all(card).filter(x => x.tag === 'th').map(x => x.textContent), ['Team', 'Record', 'Seed', 'Playoff %']);
});
check('d: each row reads [team (+ " (focus)" on the focus row), record, seed, playoff %] and matches the same team in the Playoff race table; the focus row has class focused', () => {
  const env = favSetup(), rows = bodyRows(cardOf(env.build('playoffs'), 'Favorite teams')), race = raceRows(env);
  const names = { t1: 'Team 1', t3: 'Team 3', t12: 'Team 12' };
  for (const r of rows) {
    const id = r.kids[0].kids[0].getAttribute('data-fav-team'), rr = raceRowOf(race, names[id]), focus = id === 't3';
    assert.deepEqual(r.kids.map(k => k.textContent), [names[id] + (focus ? ' (focus)' : ''), cell(rr, 2), cell(rr, 0), cell(rr, 4)], id);
    assert.equal(r.has('focused'), focus, id + ' focused class');
    assert.equal(rr.has('focused'), focus, id + ' is marked the same way in the Playoff race table');
  }
  assert.equal(rows.filter(r => r.has('focused')).length, 1);
  assert.equal(cell(rows.find(r => cell(r, 0).startsWith('Team 1 ') || cell(r, 0) === 'Team 1'), 3), '100%');
  assert.equal(cell(rows.find(r => cell(r, 0).startsWith('Team 12')), 3), '6.5%');
});
check('d: the team cell is a button (class fav-team, type button, data-fav-team = id), never a link; the card has no link at all', () => {
  const env = favSetup(), card = cardOf(env.build('playoffs'), 'Favorite teams');
  for (const r of bodyRows(card)) {
    const td = r.kids[0], b = td.kids[0];
    assert.equal(td.tag, 'td'); assert.equal(b.tag, 'button'); assert.equal(b.type, 'button');
    assert.ok(b.className.split(' ').includes('fav-team'), b.className); assert.ok(/^t\d+$/.test(b.getAttribute('data-fav-team')));
    assert.equal(b.textContent, 'Team ' + b.getAttribute('data-fav-team').slice(1));
  }
  assert.equal(all(card).filter(x => x.tag === 'a').length, 0, 'no a element');
  assert.equal(all(card).filter(x => x.tag === 'button').length, 3, 'one button per row and nothing else');
});
check('d: with odds the playoff % is the latest poll\'s, "—" for a team with no odds row; the caption names the poll week; without odds every playoff % is "—" and the caption says so', () => {
  const CAP = 'Favorite teams in current seed order (record, then points for)';
  const cap = card => all(card).find(x => x.tag === 'caption').textContent;
  const withOdds = favSetup(), c1 = cardOf(withOdds.build('playoffs'), 'Favorite teams');
  assert.equal(cap(c1), CAP + '; Playoff % from the latest published poll (week 2).');
  const skip = favSetup({ odds: mkOdds('t3') }), c2 = cardOf(skip.build('playoffs'), 'Favorite teams'), r2 = bodyRows(c2);
  assert.deepEqual(r2.map(r => cell(r, 3)), ['100%', '—', '6.5%'], 't3 has no odds row');
  assert.equal(cap(c2), CAP + '; Playoff % from the latest published poll (week 2).');
  const none = favSetup({ odds: null }), c3 = cardOf(none.build('playoffs'), 'Favorite teams');
  assert.deepEqual(bodyRows(c3).map(r => cell(r, 3)), ['—', '—', '—']);
  assert.equal(cap(c3), CAP + '; Playoff % is unavailable.');
  assert.equal(bodyRows(c3).length, 3, 'the rows stay without odds');
});
check('d: no favorites (empty list, only unknown ids, or ui.favs not set): the card text is exactly the title and "No favorites yet. Use ☆ Favorite beside Team focus to add teams."; no table', () => {
  for (const favs of [[], ['zzz'], UNSET]) {
    const env = favSetup({}, favs), card = cardOf(env.build('playoffs'), 'Favorite teams');
    assert.equal(card.textContent, 'Favorite teams' + FAV_EMPTY, String(favs));
    assert.equal(all(card).filter(x => x.tag === 'table').length, 0);
    assert.equal(all(card).filter(x => x.tag === 'button' || x.tag === 'a').length, 0);
  }
});
check('d: the card follows the Team spotlight in Playoff Race and Regular Season only; Offseason & Draft and Season Review have none', () => {
  const env = favSetup();
  assert.deepEqual(titles(env.build('playoffs')), ['Team spotlight · Team 3', 'Favorite teams', 'Front Office', 'Playoff race']);
  assert.deepEqual(titles(env.build('season')), ['Next game and lineup', 'Team spotlight · Team 3', 'Favorite teams', 'Playoff race', 'Front Office']);
  for (const ph of ['draft', 'review']) {
    const w = env.build(ph);
    assert.ok(!titles(w).includes('Favorite teams'), ph); assert.ok(!all(w).some(x => x.tag === 'h2' && x.textContent === 'Favorite teams'), ph + ': no heading of any class');
    assert.ok(!w.textContent.includes('No favorites yet'), ph);
  }
  for (const ph of ['playoffs', 'season']) { const t = titles(env.build(ph)), i = t.findIndex(x => x.startsWith('Team spotlight')); assert.equal(t[i + 1], 'Favorite teams', ph); }
});

// ================================================================ e: the seven questions
const QUESTIONS = [
  ['How well did I manage my roster?', 'Front Office report card and League awards', '#frontoffice', 'office'],
  ['Will I make the playoffs?', 'Projected playoff field and bracket', '#overview', 'overview'],
  ['How have the odds changed?', 'Explore historical probabilities', '#trends', 'trends'],
  ['Where could I finish?', 'Seed probabilities for every team', '#seeding', 'seeding'],
  ['Who should I root for?', 'Matchup impact and spoiler opportunities', '#rooting', 'rooting'],
  ['What if I win or lose?', 'Pick winners and see the live impact', '#scenario', 'whatif'],
  ['How good is my team?', 'CFP rankings and performance', '#rankings', 'rankings']];
check('e: in all four phases the section right under the hero is "What do you want to investigate?" (a plain h2, no ribbon class) with exactly seven question links', () => {
  const env = mkEnv();
  for (const ph of PHASES) {
    const w = env.build(ph), sec = w.kids[1];
    assert.ok(w.kids[0].has('lead-card'), ph + ': hero first');
    assert.ok(sec.tag === 'section' && sec.has('home-questions'), ph + ': the second child is the question section');
    assert.equal(w.kids.filter(k => k.has('home-questions')).length, 1, ph + ': one section');
    const h2 = all(sec).filter(x => x.tag === 'h2');
    assert.equal(h2.length, 1, ph); assert.equal(h2[0].textContent, 'What do you want to investigate?', ph); assert.equal(h2[0].className, '', ph + ': no ribbon class');
    assert.ok(!titles(w).includes('What do you want to investigate?'), ph + ': not one of the cards');
    assert.equal(all(sec).filter(x => x.tag === 'a' && x.has('question-link')).length, 7, ph);
    assert.equal(all(sec).filter(x => x.tag === 'a').length, 7, ph + ': no other link');
  }
});
check('e: the seven questions, descriptions and order equal app.js\'s (each pair is found in app.js) and each link goes to its hybrid route', () => {
  const env = mkEnv(), L = env.ctx.L;
  // app.js's own description says 'League Awards'; the hybrid shows 'League awards' (one label per destination, test-ui-phase1 1.10, decision H2a): look that one pair up as app.js writes it.
  const appDesc = d => d.replace('League awards', 'League Awards');
  for (const [q, d] of QUESTIONS) assert.ok(appjs.includes("'" + q + "','" + appDesc(d) + "'"), 'app.js has: ' + q);
  for (const ph of PHASES) {
    const links = all(env.build(ph).kids[1]).filter(x => x.tag === 'a');
    assert.deepEqual(links.map(l => [l.kids[0].tag, l.kids[0].textContent, l.kids[1].tag, l.kids[1].textContent]), QUESTIONS.map(q => ['b', q[0], 'small', q[1]]), ph + ': text and order');
    links.forEach((l, i) => {
      assert.equal(l.className, 'question-link', ph);
      assert.equal(l.href, L[QUESTIONS[i][3]], ph + ': ' + QUESTIONS[i][0] + ' goes to L.' + QUESTIONS[i][3]);
      assert.ok(l.href.endsWith(QUESTIONS[i][2]), ph + ': ' + l.href + ' ends with ' + QUESTIONS[i][2]);
    });
  }
});
check('e: regression (test-ui-phase1 1.10, one label per destination): no "League Awards" in hybrid-preview.js or in the rendered question section of any phase; the first question\'s small text is "Front Office report card and League awards"', () => {
  assert.ok(!js.includes('League Awards'), 'hybrid-preview.js has no "League Awards" (case-sensitive)');
  const env = mkEnv();
  for (const ph of PHASES) {
    const sec = env.build(ph).kids[1];
    assert.ok(!sec.textContent.includes('League Awards'), ph + ': the section text has no "League Awards"');
    assert.ok(!all(sec).some(x => x.textContent.includes('League Awards')), ph + ': no node text has "League Awards"');
    const first = all(sec).filter(x => x.tag === 'a')[0];
    assert.equal(first.kids[1].tag, 'small', ph);
    assert.equal(first.kids[1].textContent, 'Front Office report card and League awards', ph + ': the first question\'s small text');
  }
});

// ================================================================ f: the season summary pill
check('f: the hero\'s fourth child is p.season-pill in all four phases (after the body line, before the buttons)', () => {
  const env = mkEnv();   // weeks 4, completed 2, playoffTeams 7, no byeSeeds: "2 weeks remaining · 7 playoff spots"
  for (const ph of PHASES) {
    const h = env.build(ph).kids[0], pill = h.kids[3];
    assert.equal(pill.tag + '.' + pill.className, 'p.season-pill', ph);
    assert.equal(pill.textContent, '2 weeks remaining · 7 playoff spots', ph);
    assert.equal(h.kids[2].tag, 'p'); assert.equal(h.kids[4].className, 'action-row');
    assert.equal(all(pill).filter(x => x.tag === 'a' || x.tag === 'button').length, 0, ph + ': a pill, not a button');
  }
});
function pill(over) {   // seasonPill() on a season object with the given fields over weeks 14, completed 13, playoffTeams 7, byeSeeds 1
  const env = mkEnv();
  env.ctx.st.season = { regularSeasonWeeks: 14, completedWeek: 13, rules: { playoffTeams: 7, byeSeeds: 1 }, ...over };
  const n = env.ctx.seasonPill();
  return n === null ? null : n.textContent;
}
check('f: weeks: 1 left is "1 week remaining", 2 or more "weeks remaining", none left (completed = total, or past it) "Regular season complete"; 7 playoff spots and 1 bye follow', () => {
  assert.equal(pill({ completedWeek: 13 }), '1 week remaining · 7 playoff spots · 1 bye');
  assert.equal(pill({ completedWeek: 12 }), '2 weeks remaining · 7 playoff spots · 1 bye');
  assert.equal(pill({ completedWeek: 0 }), '14 weeks remaining · 7 playoff spots · 1 bye');
  assert.equal(pill({ completedWeek: 14 }), 'Regular season complete · 7 playoff spots · 1 bye');
  assert.equal(pill({ completedWeek: 15 }), 'Regular season complete · 7 playoff spots · 1 bye');
});
check('f: byes and spots: 2 byes, 1 playoff spot, 0 byes; a rule that is absent, fractional, negative or not a number is left out', () => {
  assert.equal(pill({ rules: { playoffTeams: 7, byeSeeds: 2 } }), '1 week remaining · 7 playoff spots · 2 byes');
  assert.equal(pill({ rules: { playoffTeams: 1, byeSeeds: 1 } }), '1 week remaining · 1 playoff spot · 1 bye');
  assert.equal(pill({ rules: { playoffTeams: 7, byeSeeds: 0 } }), '1 week remaining · 7 playoff spots · 0 byes');
  for (const bye of [undefined, 1.5, -1, '1', null, NaN]) assert.equal(pill({ rules: { playoffTeams: 7, byeSeeds: bye } }), '1 week remaining · 7 playoff spots', 'byeSeeds ' + String(bye));
  assert.equal(pill({ rules: { playoffTeams: 7 } }), '1 week remaining · 7 playoff spots');
  for (const spots of [undefined, 2.5, -1, '7']) assert.equal(pill({ rules: { playoffTeams: spots, byeSeeds: 1 } }), '1 week remaining · 1 bye', 'playoffTeams ' + String(spots));
  assert.equal(pill({ rules: undefined }), '1 week remaining', 'no rules at all');
  assert.equal(pill({ completedWeek: 14, rules: { playoffTeams: 7, byeSeeds: 2 } }), 'Regular season complete · 7 playoff spots · 2 byes');
});
check('f: no season (or no week counts) gives null, nothing is added to the hero', () => {
  const env = mkEnv();
  env.ctx.st.season = null; assert.equal(env.ctx.seasonPill(), null);
  assert.equal(pill({ regularSeasonWeeks: undefined }), null); assert.equal(pill({ completedWeek: undefined }), null); assert.equal(pill({ completedWeek: 'x' }), null);
});

// ================================================================ g: no new storage key
check('g: hybrid-preview.js has exactly 3 localStorage.setItem and exactly the three quoted fffl- texts it had (portal, preview prefs, table prefix); no other storage API', () => {
  assert.equal((js.match(/localStorage\.setItem/g) || []).length, 3);
  assert.deepEqual([...new Set(js.match(/'fffl-[^']*'/g))].sort(), ["'fffl-hybrid-preview-v1'", "'fffl-portal-v1'", "'fffl-table-v1:'"]);
  for (const w of ['sessionStorage', 'indexedDB', 'document.cookie']) assert.equal(js.includes(w), false, 'hybrid-preview.js: ' + w);
});
check('g: hybrid-scenario.js has no storage call (its two existing "localStorage" words are comments), no sessionStorage, indexedDB or cookie', () => {
  assert.equal((scen.match(/localStorage/g) || []).length, 2, 'unchanged: the header comment and the mergeFocus comment');
  assert.equal(stripComments(scen).includes('localStorage'), false, 'no localStorage in the code');
  assert.equal(/localStorage\s*(\.\s*(getItem|setItem|removeItem|clear|key|length)|\[)/.test(scen), false);
  for (const w of ['sessionStorage', 'indexedDB', 'document.cookie']) assert.equal(scen.includes(w), false, 'hybrid-scenario.js: ' + w);
});

// ================================================================ h: frozen files
check('h: classic.html, app.js and style.css are byte-identical to the baseline (sha256)', () => {
  const sha = f => crypto.createHash('sha256').update(fs.readFileSync(path.join(app, f))).digest('hex');
  assert.equal(sha('scripts/fixtures/classic-original.html'), '0f1e2739e181be732ff3d952a9cce5fcf8c03d15694abac4f517a1c569ef8bee');
  assert.equal(sha('app.js'), '57c056d154a93b021c8f993fb9fa9f0c6dd47f79ee3f0a3b71b96f1587360933');
  assert.equal(sha('style.css'), '1cc83ebde94fb9628da7ffa906626f9ba0e72dea87bafcff2019c2a7032bec53');
});

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) { console.log('FAILED'); process.exitCode = 1; } else console.log('ALL PASS');
