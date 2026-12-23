/* FFFL-01 · Scenario Lab hybrid shell. Frozen upstream revision 3f609032ff1b680e477329db9b794abb14df4b79.
   Reads only published files under data/ (or the bundled data/embedded.js). Invents no numbers.
   All data text is rendered with textContent. Route ids are the original app's (app.js:18 routes, app.js:33 hash read). Since FFFL-UI10b classic.html is only a redirect to index.html and nothing here links to it.
   FFFL-02: Playoff Trends mounts the existing odds-tracker.js (FFFL_ODDS_TRACKER.init(container, season, {expand:'dialog'})); no chart logic is ported here.
   FFFL-03a: What-If and the team views (Team outlook, Schedule & paths, Rooting guide) are rendered by hybrid-scenario.js on top of the
   unchanged engine.js, espn-overlay.js and sim-worker.js. This file owns routing, loading, the shared input and the shared team focus.
   FFFL-03b: the Playoff picture, Standings, Power rankings and Results are rendered by hybrid-league.js; the Playoff picture reuses the one 20,000-run
   baseline that What-If and the team views use (FFFL_HYBRID_SCENARIO.sharedBaseline), the other three never start it.
   FFFL-04a: the eight Front Office views (#frontoffice, #foleague, #fodraft, #fomoves, #folineups, #foluck, #foopportunity, #foawards) mount the
   unchanged front-office.js through hybrid-frontoffice.js; metric-help.js is loaded unchanged. Neither module stores anything.
   FFFL-04b: Managers (#managers) is rendered by hybrid-managers.js: a 12-team table (search, sort, Compare) and side-by-side cards from public data only. It reuses the
   shared 20,000-run baseline and reads data/front-office.json itself; it has no storage. #managers is preview-only (the original has no such view).
   FFFL-03c: Seeding (#seeding) is the mounted tracker switched to its seeding mode (FFFL_ODDS_TRACKER.setMode then activate, as app.js:32 does); Live impact (#impact)
   is rendered by hybrid-impact.js from the shared baseline plus one extra comparison forecast, computed only when Live impact opens. The Playoffs sub-navigation
   shows on all four Playoffs views. The shell nav shows shorter labels (Playoffs, Trends, Rankings); headings and the nav aria-label keep the full names.
   FFFL-03d: Data & Settings (#updates) is rendered by hybrid-data.js from the shared input: the original's two panels and working Export buttons. FFFL-03e adds snapshot
   switching in place: the header Refresh, the archive select and Preview weekly JSON replace the shared input (switchTo) and every view re-opens on it; nothing is stored. The ported containers carry class "ported-body view", so the unchanged metric-help.js adds its "?" buttons. Below 1280px
   a Menu button opens and closes the nav (Escape closes it and returns focus to the button). Playoffs is the current nav item on the Playoff picture, Seeding and Live impact.
   FFFL-UI2 (Phase 2): the nav has seven groups (Home, Playoffs, What-If, Teams, League, Front Office, Data; the data-views of each item name its pages), the status line has a Details panel
   and one time format (fmtShort), League has Managers as a fourth chip, the Display button sets the width (Width only, same stored setting) and the header "?" opens the Stats guide.
   FFFL-UI7a (Phase 7, Home): each phase's hero is one compact band above the card grids; no destination is linked twice in a phase; Quick odds and Standings now are one "Playoff race" table; the Regular Season matchup
   tiles add Gap and Win chance (read from the shared baseline, started only when that phase is shown); Roster depth reads data/front-office.json; "not available yet" cards are one-line "Coming later" notes.
   Routes (cross-route contract): #home, #trends (alias #odds), #seeding, #impact, #scenario, #team, #schedule, #rooting, #overview, #standings, #rankings, #results,
   #updates, the eight Front Office ids above and the preview-only #managers; any other id shows Home. The ids are the original app's, so classic.html#X (a redirect since FFFL-UI10b) and index.html#X open the same view. No view links to the original app.
   One shared input for every view (FFFL-03a choice A), built like app.js refresh(): data/season-2026.json validated by FFFL.validate, then
   FFFL_ESPN.apply with data/espn-current.json when it loads and applies; otherwise the snapshot alone; bundled data/embedded.js is the offline
   fallback. The original's fffl-published cache is neither read nor written. Home's starter projections therefore come from the overlay.
   Storage (this page writes exactly these): its own key fffl-hybrid-preview-v1 (Home preferences), one key per data table in the family fffl-table-v1:<table id> (UI4a: {sort:{col,dir}}, written by the table component below), the Trends key fffl-trends-<season>
   (written only by odds-tracker.js; this file never touches it), and the `focus` and `favorites` fields of the original app's fffl-portal-v1 (FFFL-03a choice B,
   FFFL-UI10a): when the user changes team (focus) or toggles the Favorite star (favorites), the current fffl-portal-v1 object is read, only that one field is set, and it is
   written back (width and every other field are kept; an absent key becomes {"focus":...} or {"favorites":[...]}; unparseable text is left alone). Both writes share one
   function (writePortal). No new key. Picks and scenarios are never persisted.
   Data & Settings adds no storage: its two Export buttons only download files, and the original's published-data cache is still neither read nor written. */
(function () {
  'use strict';
  var ORIGINAL_PREFS_KEY = 'fffl-portal-v1';       // original app's key (app.js:4): read for width, team and favorites; only its `focus` and `favorites` fields are ever written (writePortal)
  var PREFS_KEY = 'fffl-hybrid-preview-v1';        // this preview's own key (Home preferences)
  var PHASES = { playoffs: 'Playoff Race', season: 'Regular Season', draft: 'Offseason & Draft', review: 'Season Review' };
  // Link targets (route ids as in the original app's routes table, app.js:18). Every link points inside this page with the same route id (Playoff picture, Playoff Trends,
  // What-If, the team views, Standings, Power rankings, Results, Seeding, Live impact, Data & Settings and the eight Front Office views); none leaves it (FFFL-UI10b removed the link to the original app).
  var L = {
    overview: 'index.html#overview', trends: 'index.html#trends', seeding: 'index.html#seeding',
    impact: 'index.html#impact', whatif: 'index.html#scenario', office: 'index.html#frontoffice', leaderboard: 'index.html#foleague',
    draft: 'index.html#fodraft', moves: 'index.html#fomoves', lineups: 'index.html#folineups', luck: 'index.html#foluck',
    opportunity: 'index.html#foopportunity', awards: 'index.html#foawards', team: 'index.html#team', schedule: 'index.html#schedule',
    rooting: 'index.html#rooting', standings: 'index.html#standings', rankings: 'index.html#rankings', results: 'index.html#results',
    managers: 'index.html#managers',   // preview-only (FFFL-04b): the original has no Managers view
    data: 'index.html#updates',   // FFFL-03d: Data & Settings is a preview view
    postseason: 'index.html#postseason'   // FFFL-PS3: the post-season view (postseason.js)
  };
  var st = { season: null, input: null, source: 'unavailable', espn: null, odds: null, fo: null, standings: null };
  var ui = { phase: 'playoffs', team: null, width: 'wide', size: 100, userPhase: false, suggested: ['playoffs', ''], view: 'home' };
  var trendsMounted = false, ported = null, league = null, front = null, managers = null, impact = null, dataView = null, postseason = null, playout = null;

  function $(id) { return document.getElementById(id); }
  function el(tag, cls, text) { var n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; }
  function add(parent) {
    for (var i = 1; i < arguments.length; i++) {
      var c = arguments[i];
      if (c == null || c === false) continue;
      parent.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
    }
    return parent;
  }
  function a(label, href, cls) { var n = el('a', cls || 'text-link', label); n.href = href; return n; }
  // Every chance on this page is simulated: it is written with the runs it was counted over (never pct()).
  function chance(x, runs) { return FFFL_FORMAT.chance(x, runs); }
  // The one line under an odds table built from the latest poll: its runs, its seed and the error.
  function pollLine(o) { return o ? el('p', 'sim-line', FFFL_FORMAT.simLine(o.runs, FFFL_FORMAT.pollSeed(o.week, o.kind), true, o.kind === 'final')) : null; }
  // The one time format of the page (UI2): "Dec 9, 4:02 PM" in the browser's time zone, no seconds. Newer engines put a narrow no-break space before AM or PM; it becomes a plain space.
  function fmtShort(ms) {
    if (!Number.isFinite(ms)) return 'unknown time';
    try { return new Date(ms).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }).replace(/[  ]/g, ' '); } catch (e) { return 'unknown time'; }
  }
  // The date-only companion: "Dec 8". A plain YYYY-MM-DD date (the snapshot's asOf) is read as a local calendar date, so it never shifts a day; any other value (the Front Office
  // generatedAt timestamp) is read as the instant it names and shown in the browser's time zone. An unreadable value is shown as it is. It is handed to the Front Office mount as
  // the option formatDay for the hero line.
  function fmtDay(v) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(v)), d = m ? new Date(+m[1], +m[2] - 1, +m[3]) : new Date(Date.parse(v));
    if (!Number.isFinite(d.getTime())) return String(v);
    try { return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }); } catch (e) { return String(v); }
  }
  function fmtAge(ms) {
    var m = Math.round(ms / 60000);
    return m < 90 ? m + ' min' : m < 2880 ? Math.round(m / 60) + ' h' : Math.round(m / 1440) + ' days';
  }
  function safeGet(key) { try { return JSON.parse(localStorage.getItem(key)); } catch (e) { return null; } }
  function safeSet(obj) { try { localStorage.setItem(PREFS_KEY, JSON.stringify(obj)); } catch (e) { /* storage blocked: choice lasts this visit only */ } }
  // Table component storage (UI4a, UI4b): one key per table, fffl-table-v1:<table id>, value {sort:{col:<header text>, dir:'best'|'reverse'}, hidden:[<header text>], shown:[<header text>],
  // order:[<header text>]}; every part is optional and an empty part is left out. Reading is safeGet(TABLE_PREFIX + id). A null state removes the key (the key exists only while the table
  // differs from its default). Every call is in try/catch: with storage blocked a table still sorts, hides and moves columns, for this visit only.
  var TABLE_PREFIX = 'fffl-table-v1:';
  function tableSave(id, state) {
    try {
      if (state) localStorage.setItem(TABLE_PREFIX + id, JSON.stringify(state));
      else localStorage.removeItem(TABLE_PREFIX + id);
    } catch (e) { /* storage blocked: the settings last this visit only */ }
  }
  function tableKeys() {
    var out = [], i, k;
    try { for (i = 0; i < localStorage.length; i++) { k = localStorage.key(i); if (k && k.indexOf(TABLE_PREFIX) === 0) out.push(k); } } catch (e) { return []; }
    return out;
  }
  function tableClearAll() { tableKeys().forEach(function (k) { try { localStorage.removeItem(k); } catch (e) { /* storage blocked */ } }); }
  // Skip saving until the team is known, so a stored team is never overwritten with null.
  function savePrefs() { if (ui.team == null) return; safeSet({ team: ui.team, width: ui.width, size: ui.size, phase: ui.userPhase ? ui.phase : null }); }
  // Shared team focus (choice B) and shared favorites (UI10a): read-merge-write of one field of the original app's key, through the one write below. The merge itself is
  // FFFL_HYBRID_SCENARIO.mergeFocus or .mergeFavorites (unit-tested in scripts/test-hybrid-scenario.mjs and scripts/test-ui-phase10a.mjs); it returns null for unparseable text, which is left alone.
  function writePortal(merge, value) {
    var S = globalThis.FFFL_HYBRID_SCENARIO;
    if (!S || !S[merge]) return;
    try {
      var next = S[merge](localStorage.getItem(ORIGINAL_PREFS_KEY), value);
      if (next != null) localStorage.setItem(ORIGINAL_PREFS_KEY, next);
    } catch (e) { /* storage blocked: the choice lasts this visit only */ }
  }
  function writePortalFocus(id) { writePortal('mergeFocus', id); }
  function writePortalFavorites(list) { writePortal('mergeFavorites', list); }
  // Favorite teams (UI10a), the original app's rule (app.js:4 and :20), pure so a test can compare it with that code: saved is the parsed text of the original app's key (null when
  // absent or unparseable), ids the team ids. A parsed object that has its own `favorites` field gives that field when it is an array, else none; anything else gives the original's
  // default, dak and got. Only ids that are teams are kept, each once, in stored order.
  function favoritesFrom(saved, ids) {
    var out = [], list = saved && typeof saved === 'object' && Object.prototype.hasOwnProperty.call(saved, 'favorites') ? saved.favorites : ['dak', 'got'];
    (Array.isArray(list) ? list : []).forEach(function (id) { if (ids.indexOf(id) >= 0 && out.indexOf(id) < 0) out.push(id); });
    return out;
  }
  // The list lives in memory for the visit (read once from the stored text at the start); the first read that has teams to check against fixes it. A toggle changes this list, then writes it.
  var favSaved = safeGet(ORIGINAL_PREFS_KEY), favs = null, favWired = false, favSheetBtn = null;
  function currentFavs() {
    if (favs === null) {
      if (!st.season) return [];
      favs = favoritesFrom(favSaved, st.season.teams.map(function (t) { return t.id; }));
    }
    return favs;
  }
  // Same Set rule as the original (app.js:67): add the focus team or remove it, keeping only team ids.
  function toggleFavorite() {
    if (!st.season || ui.team == null) return;
    var ids = st.season.teams.map(function (t) { return t.id; }), cur = currentFavs(), on = cur.indexOf(ui.team) >= 0;
    favs = cur.filter(function (id) { return id !== ui.team && ids.indexOf(id) >= 0; });
    if (!on) favs.push(ui.team);
    writePortalFavorites(favs);
    renderFavorite();
    if (ui.view === 'home') renderPhase();   // Home's Favorite teams card follows
  }
  function paintFavorite(b, t, on) {
    b.textContent = on ? '★ Favorite' : '☆ Favorite';
    b.setAttribute('aria-pressed', String(on));
    b.setAttribute('aria-label', t ? 'Favorite: ' + t.name : 'Favorite');
    b.disabled = !t;
  }
  // The star beside Team focus (desktop) and the toggle in the Team sheet (phones) show the same state: pressed when the focus team is a favorite.
  function renderFavorite() {
    var t = st.standings && ui.team != null ? st.standings.byId[ui.team] : null, on = !!t && currentFavs().indexOf(ui.team) >= 0, b = $('fav-btn');
    if (b) paintFavorite(b, t, on);
    if (favSheetBtn) paintFavorite(favSheetBtn, t, on);
  }
  // Also the one delegated click listener of Home's Favorite teams card: a team button (data-fav-team) sets the focus and opens Team outlook, as the original does (app.js:67).
  function wireFavorite() {
    var b = $('fav-btn'), ws = $('workspace');
    if (favWired || !b) return;
    favWired = true;
    b.addEventListener('click', toggleFavorite);
    if (ws) ws.addEventListener('click', function (e) {
      var t = e.target && e.target.closest ? e.target.closest('[data-fav-team]') : null, id = t ? t.getAttribute('data-fav-team') : null;
      if (!id) return;
      changeTeam(id);
      if (ui.team === id) location.hash = L.team.slice(L.team.indexOf('#'));
    });
  }
  // The Team sheet's toggle sits in the sheet head, before Done; show = false takes it out again (the More and Pages sheets have none, and it stays out of the sheet list).
  function favSheetToggle(show) {
    if (!sh.done || !sh.done.parentNode) return;
    if (!show) { if (favSheetBtn && favSheetBtn.parentNode) favSheetBtn.parentNode.removeChild(favSheetBtn); return; }
    if (!favSheetBtn) {
      favSheetBtn = el('button', 'fav-toggle fav-in-head');
      favSheetBtn.type = 'button';
      favSheetBtn.addEventListener('click', toggleFavorite);
    }
    if (!favSheetBtn.parentNode) sh.done.parentNode.insertBefore(favSheetBtn, sh.done);
    renderFavorite();
  }

  // ---- data loading -------------------------------------------------------
  function getJSON(path) {
    return fetch(path, { cache: 'no-cache' }).then(function (r) {   // UI9a: revalidate (a 304 reuses the cached copy) instead of a full download each time
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    });
  }
  // UI9a: Front Office data (data/front-office.json, 529 KB) is fetched only when something shows it: the Home Schedule luck / Roster depth cards (ensureFo) and the
  // Front Office, Managers and Team outlook views (globalThis.FFFL_LOAD_FRONT_OFFICE, set in init()). One promise of the response TEXT is kept for the visit; every
  // call resolves to its own JSON.parse of that text, so no caller can change another's data. A failed fetch (or unparseable text) clears it, so the next call retries.
  // load() clears it too (first load and Refresh); archive and import switches leave it, as they leave st.fo.
  var foText = null, foGen = 0;
  function loadFo() {
    var p = foText;
    if (!p) {
      p = foText = fetch('data/front-office.json', { cache: 'no-cache' }).then(function (r) {
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return r.text();
      });
      p.catch(function () { if (foText === p) foText = null; });
    }
    return p.then(function (t) {
      try { return JSON.parse(t); } catch (e) { if (foText === p) foText = null; throw e; }
    });
  }
  // Home cards that read st.fo (Season Review "Schedule luck", Offseason "Roster depth"): start the load once when one of those phases is built. st.foState is
  // unset until the first try and 'done' after it (success or failure), so a failure does not retry on the re-render it causes. On arrival the phase is built once more.
  function ensureFo() {
    if (st.fo || st.foLoading || st.foState) return;
    var gen = foGen;
    st.foLoading = true;
    loadFo().then(function (r) { return r && r.teams && typeof r.teams === 'object' ? r : null; }, function () { return null; }).then(function (fo) {
      if (gen !== foGen) return;   // a Refresh (load()) started after this request: its own ensureFo owns the state
      st.fo = fo; st.foLoading = false; st.foState = 'done';
      if (!ui.loading && st.season && (ui.phase === 'review' || ui.phase === 'draft')) renderPhase();
    });
  }
  function validSeason(s) {
    return s && Array.isArray(s.teams) && s.teams.length > 0 && Array.isArray(s.weeks) &&
      Number.isInteger(s.completedWeek) && Number.isInteger(s.regularSeasonWeeks);
  }
  function soft(path) { return getJSON(path).catch(function () { return null; }); }
  // The overlay, fetched once like app.js:15: { json } loaded, { missing } for an HTTP error, { failed } for a network or parse error.
  function espnResult() {
    return fetch('data/espn-current.json', { cache: 'no-cache' }).then(function (r) {
      if (!r.ok) return { missing: true };
      return r.json().then(function (j) { return { json: j }; });
    }).catch(function () { return { failed: true }; });
  }
  // snapshot + overlay -> {data, label}: FFFL.validate, then FFFL_ESPN.apply when it applies (FFFL_HYBRID_SCENARIO.buildInput). Without the engine the
  // snapshot is used as it is (Home still works; the What-If and team views then explain what is missing).
  function makeInput(snapshot, espn) {
    var S = globalThis.FFFL_HYBRID_SCENARIO;
    if (S && S.buildInput && globalThis.FFFL) return S.buildInput(snapshot, espn);
    return { data: snapshot, label: 'Published snapshot' };
  }
  function bundledInput() {
    var S = globalThis.FFFL_HYBRID_SCENARIO;
    if (S && S.bundledInput && globalThis.FFFL) return S.bundledInput(globalThis.FFFL_EMBEDDED);
    return { data: globalThis.FFFL_EMBEDDED, label: 'Bundled offline snapshot' };
  }
  // A snapshot is accepted only if it validates and its standings can be computed; otherwise it is rejected and the next source is tried.
  function accept(input, source) {
    try {
      var s = input && input.data;
      if (!validSeason(s)) return false;
      var standings = computeStandings(s);
      st.season = s; st.input = input; st.standings = standings; st.source = source;
      return true;
    } catch (e) { return false; }
  }
  function load() {
    foText = null; foGen++; st.fo = null; st.foLoading = false; st.foState = undefined;   // UI9a: Front Office data is read again only when a page or Home card needs it
    var espnP = espnResult();
    return Promise.all([getJSON('data/season-2026.json'), espnP]).then(function (r) {
      if (!accept(makeInput(r[0], r[1]), 'live')) throw new Error('invalid snapshot');
    }).catch(function () {
      try { accept(bundledInput(), 'bundled'); } catch (e) { /* no usable bundled copy */ }
    }).then(function () {
      if (!st.season) return;
      return Promise.all([espnP.then(function (r) { return r.json !== undefined ? r.json : null; }), soft('data/odds-history.json')]).then(function (r) {
        st.espn = r[0] && typeof r[0].collectedAt === 'string' && Number.isFinite(Date.parse(r[0].collectedAt)) ? r[0] : null;
        st.odds = parseOdds(r[1]);
      });
    });
  }
  // ---- snapshot switching (FFFL-03e) -------------------------------------------
  // The three controls of the original: Refresh (app.js:15), the archive select (app.js:68) and Preview weekly JSON (app.js:62-67). Each builds a new shared input
  // and calls switchTo(), which plays the part of start() (app.js:10): the modules re-open on the new input (views re-open, nothing is mounted again), and the What-If
  // picks follow the original's rule (kept only when the same snapshot is loaded again). Nothing is stored: an archived or imported snapshot lasts until the page is reloaded.
  var refreshing = false;
  function archiveSwitch(value) {
    // app.js:68: "Latest published" is Refresh; another entry is fetched as it is (no cache option, no ESPN overlay) and shown as a historical snapshot.
    if (value === 'latest') return refresh();
    return fetch('data/history/' + value).then(function (r) {
      if (!r.ok) throw new Error('Archive unavailable');
      return r.json();
    }).then(function (json) {
      var E = globalThis.FFFL;
      if (!E || !E.validate) throw new Error('engine.js is not loaded');
      E.validate(json);   // start() validates first; a rejected archive changes nothing
      switchTo({ data: json, label: 'Historical published snapshot', archive: value }, 'archive');
    });
  }
  // app.js:67 importData: a next-week packet is merged onto the snapshot shown now, anything else must be a full snapshot; shown as a local preview.
  function importSwitch(json) {
    var D = globalThis.FFFL_HYBRID_DATA;
    if (!D || !D.importSnapshot || !st.season) throw new Error('No snapshot is loaded');
    switchTo({ data: D.importSnapshot(st.season, json), label: 'Imported snapshot (not published)', preview: true }, 'imported');
  }
  // app.js:15 refresh(): the same fetch, overlay and fallback as the first load (load()); the fffl-published cache is neither read nor written.
  function refresh() {
    var prev = st.input;
    return load().then(function () { if (st.input !== prev) afterSwitch(prev); });
  }
  function switchTo(input, source) {
    var prev = st.input, standings = computeStandings(input.data);   // computed first: a snapshot whose standings cannot be computed changes nothing
    st.season = input.data; st.input = input; st.standings = standings; st.source = source;
    st.espn = null;   // the ESPN poll file describes the latest published forecast, not an archive or a local file
    afterSwitch(prev);
  }
  // UI1 1.8: pickers list teams A-Z through the one shared function in odds-tracker.js; data order only when that module is not loaded (Node tests).
  function teamsAZ(list) { var T = globalThis.FFFL_ODDS_TRACKER; return T && typeof T.sortTeamsAZ === 'function' ? T.sortTeamsAZ(list) : list; }
  // Team focus after a switch: keep the team when the new snapshot has it (app.js:14), else the first team; fill the select when the first load had no snapshot.
  function syncTeams() {
    var ids = st.season.teams.map(function (t) { return t.id; }), S0 = globalThis.FFFL_HYBRID_SCENARIO, sel = $('team-focus');
    if (ui.team == null) {
      var mine = safeGet(PREFS_KEY) || {}, orig = safeGet(ORIGINAL_PREFS_KEY) || {};
      ui.team = S0 && S0.defaultFocus ? S0.defaultFocus(ids, orig.focus, mine.team) : ids[0];
      setupTeams();
      return;
    }
    if (ids.indexOf(ui.team) < 0) ui.team = ids[0];
    sel.textContent = '';
    teamsAZ(st.season.teams).forEach(function (t) { var o = el('option', null, t.name); o.value = t.id; add(sel, o); });
    sel.value = ui.team;
    renderTeamButton();
  }
  function afterSwitch(prev) {
    var T = globalThis.FFFL_ODDS_TRACKER;
    if (ported && ported.inputChanged) ported.inputChanged(prev, st.input);   // the What-If picks rule; the built result is dropped
    syncTeams();
    ui.suggested = suggestPhase(st.season);
    if (!ui.userPhase) ui.phase = ui.suggested[0];
    // app.js:31 calls the tracker's init with the shown snapshot on every render (it reads the teams and the ESPN poll target from it); the tracker keeps its own choices.
    if (trendsMounted && T) { closeTrendsDialog(); try { T.init($('trends-view'), st.season, { expand: 'dialog' }); } catch (e) { /* the tracker keeps showing what it had */ } }
    // Every module mounts at most once; one that could not start at the first load starts now.
    [mountTrends, mountFront, mountPorted, mountLeague, mountManagers, mountImpact, mountData].forEach(function (f) { f(); });
    renderFreshness();
    renderPhase();
    showView(ui.view);   // re-opens the current view on the new input
  }
  // Front Office on an imported snapshot. The original passes its preview flag to the module (app.js:32, :34: FFFL_FRONT_OFFICE.open(v, data, selected, preview)), and the
  // module then shows "Not available for imported previews" instead of the published reports. hybrid-frontoffice.js always passes false, so for an imported input the
  // module is opened here with true; every other input takes the normal path through the mount.
  function previewInput() { return !!(st.input && st.input.preview); }
  function openFront(v) {
    var M = globalThis.FFFL_FRONT_OFFICE;
    if (!front) return;
    if (!previewInput() || !M || typeof M.open !== 'function') { front.open(v); return; }
    try { M.open(v, st.season, ui.team, true); } catch (e) { /* the module reports its own errors; nothing else to show */ }
  }
  // A focus change redraws the Front Office view on screen (hybrid-frontoffice.js focusChanged); for an imported input it is redrawn here with the preview flag.
  function frontFocusChanged(id) {
    if (!previewInput()) { front.focusChanged(id); return; }
    var page = $('fo-page');
    if (FRONT.indexOf(ui.view) >= 0 && page && !page.classList.contains('hidden')) openFront(ui.view);
  }
  function wireRefresh() {
    var b = $('refresh');
    if (!b) return;
    b.addEventListener('click', function () {
      if (refreshing) return;
      refreshing = true; b.setAttribute('aria-busy', 'true');
      var done = function () { refreshing = false; b.removeAttribute('aria-busy'); };
      refresh().then(done, done);
    });
  }

  // Latest poll row: [timeMs, week, kind, model, playoffCounts[, seedMatrix]] (odds-history.js:10,66).
  function parseOdds(h) {
    if (!h || !Array.isArray(h.polls) || !h.polls.length || !Array.isArray(h.teamIds) || !(h.runs > 0)) return null;
    var row = h.polls[h.polls.length - 1];
    if (!Array.isArray(row) || row.length < 5 || !Array.isArray(row[4]) || row[4].length !== h.teamIds.length) return null;
    return { ids: h.teamIds, runs: h.runs, at: row[0], week: row[1], kind: row[2], model: row[3], counts: row[4], seeds: row[5] || null };
  }
  function oddsFor(id) {
    var o = st.odds, i = o ? o.ids.indexOf(id) : -1;
    if (i < 0) return null;
    var bye = o.seeds && o.seeds[i] ? 100 * o.seeds[i][0] / o.runs : null;
    return { play: 100 * o.counts[i] / o.runs, bye: bye };
  }
  // Record, points and seed from finalized scores (record, then points for; rules.divisionChampionSeeds go to division winners).
  function computeStandings(s) {
    var rec = {};
    s.teams.forEach(function (t) { rec[t.id] = { id: t.id, name: t.name, division: t.division, w: 0, l: 0, t: 0, pf: 0, pa: 0 }; });
    s.weeks.forEach(function (wk) {
      if (wk.week > s.completedWeek) return;
      wk.games.forEach(function (g) {
        if (typeof g.scoreA !== 'number' || typeof g.scoreB !== 'number') return;
        var x = rec[g.a], y = rec[g.b];
        if (!x || !y) return;
        x.pf += g.scoreA; x.pa += g.scoreB; y.pf += g.scoreB; y.pa += g.scoreA;
        if (g.scoreA > g.scoreB) { x.w++; y.l++; } else if (g.scoreB > g.scoreA) { y.w++; x.l++; } else { x.t++; y.t++; }
      });
    });
    var list = Object.keys(rec).map(function (k) { return rec[k]; });
    function cmp(p, q) { return (q.w + q.t / 2) - (p.w + p.t / 2) || q.pf - p.pf || (p.id < q.id ? -1 : 1); }
    list.sort(cmp);
    var winners = [], seen = {};
    list.forEach(function (t) { if (!seen[t.division]) { seen[t.division] = 1; winners.push(t); } });
    // `??` (not `||`): an explicit divisionChampionSeeds value is honored, only a missing one falls back to 2.
    var nWin = Math.min((s.rules && s.rules.divisionChampionSeeds) ?? 2, winners.length);
    var ordered = winners.slice(0, nWin).concat(list.filter(function (t) { return winners.slice(0, nWin).indexOf(t) < 0; }));
    var field = s.rules && s.rules.playoffTeams || 7;
    ordered.forEach(function (t, i) { t.seed = i + 1; t.inField = i + 1 <= field; });
    return { byId: rec, ordered: ordered };
  }
  function recText(t) { return FFFL_FORMAT.record(t.w, t.l, t.t); }

  // ---- freshness ---------------------------------------------------------
  // Stale rule reused from the original app: ESPN forecast older than (pollMinutes||5)+15 minutes is "refresh overdue"
  // (app.js:14 status line, espn-overlay.js:24 staleMs). Added here: forecast week behind the canonical snapshot.
  function staleReasons() {
    var r = [], s = st.season;
    if (st.espn) {
      var limit = ((st.espn.pollMinutes || 5) + 15) * 60000, age = Date.now() - Date.parse(st.espn.collectedAt);
      if (age > limit) r.push('ESPN forecast was checked ' + fmtAge(age) + ' ago; anything over ' + limit / 60000 + ' minutes is overdue.');
      if (st.espn.completedWeek !== s.completedWeek) r.push('ESPN forecast is for week ' + st.espn.completedWeek + ' but the snapshot is week ' + s.completedWeek + '.');
    }
    if (st.odds && st.odds.week < s.completedWeek) r.push('Latest odds poll is for week ' + st.odds.week + ' but the snapshot is week ' + s.completedWeek + '.');
    return r;
  }
  // The status line (UI2) is one line in the polite live region: "● Live · Week 13 of 14 final · Updated Dec 9, 4:02 PM". "Updated" is the ESPN forecast check time.
  // After the final regular-season week a live line says "Forecast polling ended for the season" (muted st-note, no ✕); archive and imported snapshots leave the ESPN item out.
  // Non-live states keep their wording in the line; a missing or stale item keeps a visible marker in the line (✕ missing, ⚠ stale) and its full text in the Details panel,
  // which holds the whole provenance: source, snapshot date, ESPN check time, odds poll time and week. The Details button and panel are outside the live region.
  function seg(cls, text) { return el('span', cls, text); }
  function setDetails(open) {
    var btn = $('status-details-btn'), panel = $('status-details'), arrow = btn && btn.querySelector('.st-arrow');
    if (!btn || !panel) return;
    panel.hidden = !open;
    btn.setAttribute('aria-expanded', String(open));
    if (arrow) arrow.textContent = open ? '▾' : '▸';
  }
  function renderFreshness() {
    var box = $('freshness'), btn = $('status-details-btn'), panel = $('status-details'), s = st.season;
    box.textContent = ''; panel.textContent = '';
    if (!s) {
      add(box, seg('st-miss', '✕ Data unavailable: the published snapshot could not be loaded and no bundled offline copy was found.'));
      btn.hidden = true; setDetails(false);
      renderPhoneStatus();
      return;
    }
    btn.hidden = false;
    // The label is the original's status-line source (app.js:14): "ESPN-integrated forecast", "Historical published snapshot", "LOCAL PREVIEW · Imported snapshot (not published)", ...
    var label = st.input && st.input.label ? (st.input.preview ? 'LOCAL PREVIEW · ' : '') + st.input.label : '';
    var offline = 'Bundled offline copy (published files could not be fetched, for example when opened from a file)';
    var snap = 'Week ' + s.completedWeek + ' of ' + s.regularSeasonWeeks + ' final';
    var oddsGone = 'Odds unavailable' + (st.source === 'bundled' ? ' (not in the offline copy)' : '');
    var stale = staleReasons(), parts = [];
    var snapshot = st.source === 'archive' || st.source === 'imported';
    var polled = st.source === 'live' && !st.espn && s.completedWeek >= s.regularSeasonWeeks;
    if (st.source === 'live') parts.push(add(el('span', 'st-live'), el('span', 'st-dot'), el('strong', null, 'Live')));
    else if (st.source === 'archive' || st.source === 'imported') parts.push(seg('st-fallback', '◐ ' + label));
    else parts.push(seg('st-fallback', '◐ ' + offline));
    parts.push(snap);
    if (!snapshot) parts.push(st.espn ? 'Updated ' + fmtShort(Date.parse(st.espn.collectedAt)) : polled ? seg('st-note', 'Forecast polling ended for the season') : seg('st-miss', '✕ ESPN forecast timestamp unavailable'));
    if (!st.odds) parts.push(seg('st-miss', '✕ ' + oddsGone));
    if (stale.length) parts.push(seg('st-stale', '⚠ Stale projections'));
    parts.forEach(function (n, i) { if (i) add(box, ' · '); add(box, n); });
    // Details: the full provenance.
    var facts = el('dl', 'st-facts');
    function fact(k, v) { add(facts, el('dt', null, k), el('dd', null, v)); }
    fact('Source', st.source === 'live' ? 'Live published data' + (label ? ' · ' + label : '') : st.source === 'archive' || st.source === 'imported' ? label : offline);
    fact('Snapshot', 'As of ' + fmtDay(s.asOf) + ' · ' + snap.charAt(0).toLowerCase() + snap.slice(1));
    fact('ESPN forecast checked', snapshot ? 'Not part of this snapshot' : st.espn ? fmtShort(Date.parse(st.espn.collectedAt)) : polled ? 'Polling ended after the final regular-season week (week ' + s.regularSeasonWeeks + ')' : '✕ ESPN forecast timestamp unavailable');
    fact('Odds poll', st.odds ? fmtShort(st.odds.at) + ' (week ' + st.odds.week + ')' : '✕ ' + oddsGone);
    add(panel, facts);
    if (stale.length) {
      var warns = el('ul', 'st-warns');
      stale.forEach(function (m) { add(warns, el('li', 'st-stale', '⚠ Stale projections: ' + m)); });
      add(panel, warns);
    }
    renderPhoneStatus();   // Phase 3: the phone status line under the page title is a copy of this line and of the Details panel
  }
  // Details disclosure: the button toggles the panel (aria-expanded); Escape inside it closes it and returns focus to the button.
  function wireDetails() {
    var btn = $('status-details-btn'), panel = $('status-details');
    if (!btn || !panel) return;
    btn.addEventListener('click', function () { setDetails(panel.hidden); });
    [btn, panel].forEach(function (n) {
      n.addEventListener('keydown', function (e) {
        if (e.key !== 'Escape' || panel.hidden) return;
        setDetails(false); btn.focus();
      });
    });
  }

  // ---- phase ------------------------------------------------------------------
  function suggestPhase(s) {
    var left = s.regularSeasonWeeks - s.completedWeek, cw = s.completedWeek, rw = s.regularSeasonWeeks;
    if (cw >= rw) return ['review', 'All ' + rw + ' regular-season weeks are final.'];
    if (cw <= 0) return ['draft', 'No regular-season week is final yet.'];
    if (left <= 3) return ['playoffs', 'Week ' + cw + ' of ' + rw + ' is final and ' + left + ' regular-season ' + (left === 1 ? 'week remains' : 'weeks remain') + ', so seeding is still being decided.'];
    return ['season', 'Week ' + cw + ' of ' + rw + ' is final and more than three weeks remain.'];
  }
  function renderPhaseNote() {
    var note = $('phase-note');
    note.textContent = '';
    if (!st.season) return;
    var sug = ui.suggested;
    if (ui.userPhase && ui.phase !== sug[0]) {
      add(note, 'Showing the phase you picked. Suggested from the data: ' + PHASES[sug[0]] + '. ');
      var b = el('button', null, 'Use suggested phase');
      b.type = 'button';
      b.addEventListener('click', function () {
        ui.userPhase = false; ui.phase = sug[0]; savePrefs(); renderPhase();
        $('tab-' + ui.phase).focus(); // this button was removed by the re-render; keep keyboard focus on the new tab
      });
      add(note, b);
    } else add(note, 'Suggested for this week: ' + PHASES[sug[0]] + '. ' + sug[1]);
  }
  function renderTabs() {
    document.querySelectorAll('#phase-tabs [role=tab]').forEach(function (b) {
      var on = b.dataset.phase === ui.phase;
      b.setAttribute('aria-selected', String(on));
      b.tabIndex = on ? 0 : -1;
    });
  }
  function setPhase(p, focus) {
    ui.phase = p; ui.userPhase = true; savePrefs(); renderPhase();
    if (focus) $('tab-' + p).focus();
  }
  function wireTabs() {
    var tabs = Array.prototype.slice.call(document.querySelectorAll('#phase-tabs [role=tab]'));
    tabs.forEach(function (b, i) {
      b.addEventListener('click', function () { setPhase(b.dataset.phase, false); });
      b.addEventListener('keydown', function (e) {
        var j = e.key === 'ArrowRight' ? (i + 1) % tabs.length : e.key === 'ArrowLeft' ? (i + tabs.length - 1) % tabs.length :
          e.key === 'Home' ? 0 : e.key === 'End' ? tabs.length - 1 : -1;
        if (j < 0) return;
        e.preventDefault();
        setPhase(tabs[j].dataset.phase, true);
      });
    });
  }

  // ---- panel builders ---------------------------------------------------------
  function card(title) {
    var s = el('section', 'panel hybrid-card');
    add(s, el('h2', 'ribbon', title));
    for (var i = 1; i < arguments.length; i++) add(s, arguments[i]);
    return s;
  }
  function p(text) { return el('p', null, text); }
  function actions() { var d = el('div', 'action-row'); for (var i = 0; i < arguments.length; i++) add(d, arguments[i]); return d; }
  function grid(cls) { var d = el('div', cls + ' phase-grid'); for (var i = 1; i < arguments.length; i++) add(d, arguments[i]); return d; }
  function mini(value, label) { var d = el('div'); add(d, el('strong', null, value), el('span', null, label)); return d; }
  function team() { return st.standings.byId[ui.team]; }
  // UI7a design 1: the hero keeps its eyebrow, H1, one-line body and two buttons; buildPhase puts it above the card grids (a compact full-width band, see .lead-card in the CSS).
  function hero(eyebrow, lead, accent, body, primary, secondary) {
    var s = el('section', 'panel hybrid-card lead-card'), h = el('h1');
    add(h, lead + ' ', el('span', 'teal', accent));
    add(s, el('div', 'eyebrow', eyebrow), h, p(body), seasonPill(), actions(a(primary[0], primary[1], 'button primary'), a(secondary[0], secondary[1], 'button')));
    return s;
  }
  // UI7a design 6: a feature that is not built yet is one muted line, "Coming later: ...": no card, border, error colour or button (it replaces the old "unavailable" card builder).
  function later(text) { return el('p', 'home-note coming-later', 'Coming later: ' + text); }
  // UI10a design 5: the season summary pill under the hero's body line, from the data: "<n> week(s) remaining · <p> playoff spots · <b> bye(s)", or "Regular season complete · ..." with no week left.
  // A rule that is not a non-negative integer is left out; null (nothing appended) without a season or without both week counts. A muted pill, not a button.
  function seasonPill() {
    var s = st.season, r = s && s.rules || {}, parts = [], left;
    if (!s || !Number.isFinite(s.regularSeasonWeeks) || !Number.isFinite(s.completedWeek)) return null;
    left = Math.max(0, s.regularSeasonWeeks - s.completedWeek);
    parts.push(left > 0 ? left + (left === 1 ? ' week' : ' weeks') + ' remaining' : 'Regular season complete');
    if (Number.isInteger(r.playoffTeams) && r.playoffTeams >= 0) parts.push(r.playoffTeams + (r.playoffTeams === 1 ? ' playoff spot' : ' playoff spots'));
    if (Number.isInteger(r.byeSeeds) && r.byeSeeds >= 0) parts.push(r.byeSeeds + (r.byeSeeds === 1 ? ' bye' : ' byes'));
    return el('p', 'season-pill', parts.join(' · '));
  }
  // UI10a design 4: the original app's seven questions, in its order, as links to the hybrid routes (L.office, L.overview, L.trends, L.seeding, L.rooting, L.whatif, L.rankings).
  // This block is navigation, so it is exempt from the link-once rule of buildPhase. Its heading is a plain h2 (no ribbon class), so it is not one of the cards.
  function questionSection() {
    var s = el('section', 'panel hybrid-card home-questions'), g = el('div', 'question-grid');
    add(s, el('h2', null, 'What do you want to investigate?'), g);
    [[L.office, 'How well did I manage my roster?', 'Front Office report card and League awards'],
      [L.overview, 'Will I make the playoffs?', 'Projected playoff field and bracket'],
      [L.trends, 'How have the odds changed?', 'Explore historical probabilities'],
      [L.seeding, 'Where could I finish?', 'Seed probabilities for every team'],
      [L.rooting, 'Who should I root for?', 'Matchup impact and spoiler opportunities'],
      [L.whatif, 'What if I win or lose?', 'Pick winners and see the live impact'],
      [L.rankings, 'How good is my team?', 'CFP rankings and performance']].forEach(function (q) {
      var l = el('a', 'question-link');
      l.href = q[0];
      add(l, el('b', null, q[1]), el('small', null, q[2]));
      add(g, l);
    });
    return s;
  }
  // UI7a design 2: rows may carry cut (the playoff cutoff line above the first row outside the field) and the table a class of its own.
  function table(caption, heads, rows, label, cls) {
    var wrap = el('div', 'table-region'), t = el('table', 'simple-table' + (cls ? ' ' + cls : '')), tr = el('tr');
    wrap.tabIndex = 0; wrap.setAttribute('role', 'region'); wrap.setAttribute('aria-label', label || caption);
    add(t, el('caption', null, caption));
    heads.forEach(function (h) { var th = el('th', null, h); th.scope = 'col'; add(tr, th); });
    add(t, add(el('thead'), tr));
    var body = el('tbody');
    rows.forEach(function (r) {
      var row = el('tr', [r.focused ? 'focused' : '', r.cut ? 'cut' : ''].filter(Boolean).join(' '));
      r.cells.forEach(function (c) { add(row, c instanceof Node ? c : el('td', null, c)); });
      add(body, row);
    });
    add(t, body); add(wrap, t);
    return wrap;
  }
  // UI8b design 3: a team name in a table cell is a span with class ds-team (and ds-team-focus for the header's focus team); the cell text, including " (focus)", is unchanged.
  function teamCell(t) {
    var isFocus = t.id === ui.team, td = el('td');
    add(td, el('span', 'ds-team' + (isFocus ? ' ds-team-focus' : ''), t.name), isFocus ? ' (focus)' : null);
    return td;
  }
  function spotlight() {
    var t = team(), o = oddsFor(t.id), c = el('div');
    if (!o) {
      add(c, el('div', 'callout unavailable', null), p('Playoff odds are unavailable' + (st.source === 'bundled' ? ' in the bundled offline copy' : ' (data/odds-history.json could not be read)') + '. Record and seed below come from finalized scores.'));
      c.firstChild.textContent = 'Odds unavailable';
    } else {
      add(c, el('div', 'readout', chance(o.play, st.odds.runs)), p('Chance to make the playoffs (latest poll, week ' + st.odds.week + ')'));
    }
    var stats = el('div', 'mini-stats');
    add(stats, mini(recText(t), 'Record'), mini(FFFL_FORMAT.seed(t.seed, t.inField), 'Current seed'), mini(o && o.bye != null ? chance(o.bye, st.odds.runs) : '—', 'First-round bye'));
    add(c, stats, p('Current seed uses record, then points for. It is not the same as the modeled odds.'));
    return card('Team spotlight · ' + t.name, c);
  }
  // UI7a design 2: "Quick odds" and "Standings now" are one card, "Playoff race", with one table in current seed order (record, then points for): Seed, Team, Record, PF, Playoff %, Bye %.
  // The cut class goes on the first row outside the field (seed 8 with the default rules), as hybrid-league.js Standings does for seed 8; the CSS draws the line above it in the default order only.
  // The Playoff % cell keeps its bar; a bye of 0 and any missing figure read "—" (with no odds at all both odds columns are "—" and the "Odds unavailable" note stays). The links are the five
  // destinations no other card of the phase links (Playoff Trends, Seeding, Standings, Power rankings, Managers).
  var RACE_HEADS = ['Seed', 'Team', 'Record', 'PF', 'Playoff %', 'Bye %'];
  function playoffRace() {
    var ord = st.standings.ordered, field = ord.filter(function (t) { return t.inField; }).length, o0 = st.odds, cap;
    var rows = ord.map(function (t, i) {
      var o = oddsFor(t.id), play = el('td'), b, f;
      if (o) {
        b = el('span', 'bar'); f = el('i');
        f.style.width = Math.max(0, Math.min(100, o.play)) + '%';
        add(play, add(b, f), chance(o.play, o0.runs));
      } else play.textContent = '—';
      return { focused: t.id === ui.team, cut: !t.inField && i > 0 && ord[i - 1].inField,
        cells: [String(t.seed), teamCell(t), recText(t), FFFL_FORMAT.score(t.pf), play, o && o.bye > 0 ? chance(o.bye, o0.runs) : '—'] };
    });
    cap = 'Seeds after week ' + st.season.completedWeek + ' (record, then points for)' + (o0 ? '; odds from the latest published poll (week ' + o0.week + ')' : '') + '.' +
      (field > 0 && field < ord.length ? ' The line under seed ' + field + ' is the playoff cutoff: seeds below it are outside the field.' : '');
    return card('Playoff race',
      o0 ? null : el('div', 'callout unavailable', 'Odds unavailable: the published poll history could not be loaded' + (st.source === 'bundled' ? ' (it is not part of the bundled offline copy).' : '.')),
      table(cap, RACE_HEADS, rows, 'Playoff race', 'race-table'), pollLine(o0),
      actions(a('Playoff Trends', L.trends, 'button'), a('Seeding', L.seeding, 'button'), a('Standings', L.standings, 'button'), a('Power rankings', L.rankings, 'button'), a('Managers', L.managers, 'button')));
  }
  // UI10a design 3: the Favorite teams card (Playoff Race and Regular Season, after the Team spotlight): the favorites (ui.favs, set by renderPhase) in current seed order, with Team (a button;
  // data-fav-team is read by the one delegated click listener in wireFavorite: it sets the focus and opens Team outlook), Record, Seed and Playoff % (latest poll, "—" without odds).
  // The focus team is marked as in the Playoff race table. It has no links, so every destination is still linked once per phase.
  var FAV_HEADS = ['Team', 'Record', 'Seed', 'Playoff %'];
  function favTeamCell(t) {
    var isFocus = t.id === ui.team, td = el('td'), b = el('button', 'ds-team fav-team' + (isFocus ? ' ds-team-focus' : ''), t.name);
    b.type = 'button';
    b.setAttribute('data-fav-team', t.id);
    add(td, b, isFocus ? ' (focus)' : null);
    return td;
  }
  function favoritesCard() {
    var favs = ui.favs || [], o0 = st.odds, rows = st.standings.ordered.filter(function (t) { return favs.indexOf(t.id) >= 0; }).map(function (t) {
      var o = oddsFor(t.id);
      return { focused: t.id === ui.team, cells: [favTeamCell(t), recText(t), String(t.seed), o ? chance(o.play, o0.runs) : '—'] };
    });
    if (!rows.length) return card('Favorite teams', p('No favorites yet. Use ☆ Favorite beside Team focus to add teams.'));
    var c = card('Favorite teams', table('Favorite teams in current seed order (record, then points for)' + (o0 ? '; Playoff % from the latest published poll (week ' + o0.week + ')' : '; Playoff % is unavailable') + '.', FAV_HEADS, rows, 'Favorite teams', 'fav-table'));
    return add(c, pollLine(o0));
  }
  // UI7a design 3: the Front Office card is top-aligned in its grid row (class fo-card, see the CSS) instead of stretching to the taller card beside it.
  function frontOfficeCard(text) {
    var c = card('Front Office', p(text || 'Manager report card, draft and keeper returns, roster moves, lineup review, leaderboard and awards stay available all year.'),
      actions(a('Report card', L.office, 'button'), a('Leaderboard', L.leaderboard, 'button'), a('League awards', L.awards, 'button')));
    c.className += ' fo-card';
    return c;
  }
  // A starter total is shown only when it is a finite number; anything else reads "—" (an absent or malformed projection never reaches toFixed).
  function starterText(pr, id) { return pr && pr[id] && Number.isFinite(pr[id].starter) ? FFFL_FORMAT.score(pr[id].starter) : '—'; }
  function nextGame() {
    var s = st.season, t = team(), wk = s.weeks.filter(function (w) { return w.week === s.completedWeek + 1; })[0], g = wk && wk.games.filter(function (x) { return x.a === t.id || x.b === t.id; })[0], c = el('div');
    if (!g) {
      add(c, p('No remaining regular-season game for ' + t.name + ' is listed in the snapshot.'));
    } else {
      var oppId = g.a === t.id ? g.b : g.a, opp = st.standings.byId[oppId], pr = s.projections && s.projections.week === wk.week && s.projections.teams;
      add(c, el('div', 'matchup-head', 'vs ' + (opp ? opp.name : oppId)), p('Week ' + wk.week + ' · ' + t.name + ' ' + recText(t) + ' against ' + (opp ? recText(opp) : '')));
      var stats = el('div', 'mini-stats mini-4'), wv = el('strong', null, '…'), wl = el('span', null, 'Win chance (computing)');
      add(stats, mini(starterText(pr, t.id), 'Your projected starters'), mini(starterText(pr, oppId), 'Their projected starters'), mini(gapText(pr, t.id, oppId), 'Gap'), add(el('div'), wv, wl));
      add(c, stats, p((pr ? 'Totals are ESPN current starters with no estimated substitutions (snapshot note). They show availability as listed, not injury news.' : 'Starter projections are not in the snapshot.') +
        ' Gap is your total minus theirs. Win chance is from the 20,000-run forecast, the same number as the matchup watch on Playoff picture.'));
      winBegin({ input: st.input, team: t.id, opp: oppId, week: wk.week, value: wv, label: wl });
    }
    return card('Next game and lineup', c, actions(a('Rooting guide', L.rooting, 'button'), a('Lineups', L.lineups, 'button')));
  }
  // UI7a design 3: Gap = your projected starters minus theirs, one decimal, a real minus sign (U+2212) and a plus for a lead; "—" when either total is missing; 0.0 carries no sign.
  function gapText(pr, mine, theirs) {
    var x = pr && pr[mine] ? pr[mine].starter : null, y = pr && pr[theirs] ? pr[theirs].starter : null;
    if (!Number.isFinite(x) || !Number.isFinite(y)) return '—';
    return FFFL_FORMAT.signed(x - y);
  }
  // UI7a design 3: Win chance = this game's pA or pB for the focus team from the shared 20,000-run baseline (FFFL_HYBRID_SCENARIO.sharedBaseline, base.games {week, a, b, pA, pB}), the same cache and
  // the same numbers as the Playoff picture's matchup watch (hybrid-league.js overviewModel). Nothing runs unless the Regular Season phase is built (buildPhase clears `win` for every phase). A cached
  // baseline is read at once; otherwise the tile reads "…" / "Win chance (computing)" and the forecast starts 30 ms later (after paint, as hybrid-league.js openOverview does) once the Home page is
  // the visible view, and only that tile is updated. A result is dropped when the phase, the snapshot or the focus team changed meanwhile; a failure shows "—" and is not retried for that input.
  var win = null, winFailed = null;
  function winShow(req, v) { req.value.textContent = v == null ? '—' : chance(v, req.runs); req.label.textContent = 'Win chance'; }
  function winStale(req) { return win !== req || ui.phase !== 'season' || st.input !== req.input || ui.team !== req.team; }
  function winRead(req) {
    var m = globalThis.FFFL_HYBRID_SCENARIO.sharedBaseline(req.input), games = m && m.base && Array.isArray(m.base.games) ? m.base.games : [], v = null;
    var x = games.filter(function (q) { return q.week === req.week && ((q.a === req.team && q.b === req.opp) || (q.a === req.opp && q.b === req.team)); })[0];
    if (x) v = x.a === req.team ? x.pA : x.pB;
    req.runs = m && m.base ? m.base.runs : 0;
    return Number.isFinite(v) ? v : null;
  }
  function winRun(req) {
    var v = null;
    try { v = winRead(req); } catch (e) { winFailed = req.input; }
    if (!winStale(req)) winShow(req, v);
  }
  function winWait(req) {   // the Home page is not on screen (another #route is shown): try again after the next hash change
    function again() { window.removeEventListener('hashchange', again); winStart(req); }
    if (typeof window !== 'undefined' && window.addEventListener) window.addEventListener('hashchange', again);
  }
  function winStart(req) {
    setTimeout(function () {
      if (winStale(req)) return;
      if (ui.view !== 'home') { winWait(req); return; }
      winRun(req);
    }, 30);
  }
  function winBegin(req) {
    var S = globalThis.FFFL_HYBRID_SCENARIO;
    win = req;
    if (!S || typeof S.sharedBaseline !== 'function' || typeof S.hasBaseline !== 'function' || !req.input || winFailed === req.input) { winShow(req, null); return; }
    if (S.hasBaseline(req.input)) winRun(req); else winStart(req);
  }
  function seasonSummary() {
    var t = team(), c = el('div'), stats = el('div', 'mini-stats');
    add(stats, mini(recText(t), 'Record'), mini(FFFL_FORMAT.score(t.pf), 'Points for'), mini(FFFL_FORMAT.score(t.pa), 'Points against'));
    add(c, stats, p('Standing: #' + t.seed + ' of ' + st.standings.ordered.length + ' by record, then points for (through week ' + st.season.completedWeek + ').'));
    return card('Your season · ' + t.name, c);
  }
  function luckCard() {
    var fo = st.fo, row = fo && fo.teams[ui.team] && fo.teams[ui.team].summary, c = el('div');
    if (st.foLoading === true) {
      add(c, p('Loading Front Office data…'));   // UI9a: shown only until data/front-office.json arrives (ensureFo)
    } else if (!row || !Number.isFinite(row.allPlayExpectedWins) || !Number.isFinite(row.scheduleLuckWins)) {
      add(c, el('div', 'callout unavailable', 'Schedule luck unavailable: data/front-office.json could not be read for this team.'));
    } else {
      var stats = el('div', 'mini-stats'), l = row.scheduleLuckWins;
      add(stats, mini(String(row.wins), 'Actual wins'), mini(FFFL_FORMAT.score(row.allPlayExpectedWins), 'All-play expected wins'), mini(FFFL_FORMAT.signed(l), 'Schedule luck (wins)'));
      add(c, stats, p(l > 0.25 ? 'The schedule helped: more wins than all-play expectation.' : l < -0.25 ? 'The schedule hurt: fewer wins than all-play expectation.' : 'Wins are close to all-play expectation.'));
      if (fo.completedWeek !== st.season.completedWeek) add(c, p('Front Office report covers week ' + fo.completedWeek + ', not week ' + st.season.completedWeek + '.'));
    }
    return card('Schedule luck', c, actions(a('Skill & opportunity', L.opportunity, 'button')));   // UI7a design 1: Schedule luck is the hero's button in this phase
  }
  // `extra` (optional) is a node placed between the text and the buttons.
  function linkCard(title, text, links, extra) { return card(title, p(text), extra, actions.apply(null, links.map(function (l, i) { return a(l[0], l[1], 'button'); }))); }
  // UI7a design 4: Roster depth shows the focus team's weeksWithoutBackup for QB, K and D/ST (the position names in data/front-office.json teams[id].assessment.depth[]) as
  // "<n> of <weeksCovered> weeks without a backup"; one link to Skill & opportunity; without usable data the text is a one-line unavailable note.
  var DEPTH_POS = ['QB', 'K', 'D/ST'];
  function depthList() {
    var fo = st.fo, tm = fo && fo.teams && fo.teams[ui.team], list = tm && tm.assessment && Array.isArray(tm.assessment.depth) ? tm.assessment.depth : null, ul = el('ul', 'depth-list'), any = false;
    if (!list) return null;
    DEPTH_POS.forEach(function (pos) {
      var z = list.filter(function (x) { return x && x.position === pos; })[0], ok = !!z && Number.isFinite(z.weeksWithoutBackup) && Number.isFinite(z.weeksCovered), li = el('li');
      if (ok) any = true;
      add(li, el('strong', null, pos), ' ' + (ok ? z.weeksWithoutBackup + ' of ' + z.weeksCovered + ' weeks without a backup' : 'not in the report'));
      add(ul, li);
    });
    return any ? ul : null;
  }
  function rosterDepth() {
    var ul = depthList();
    return linkCard('Roster depth', st.foLoading === true ? 'Loading Front Office data…' : ul ? 'Weeks with no backup at each position, from the published Front Office report.' : 'Roster depth unavailable: data/front-office.json could not be read for this team.', [['Skill & opportunity', L.opportunity]], ul);
  }
  // UI7a design 5: one card replaces Injuries and lineups, Managers comparison and Individual decision grades: a link list (each link with its one-line description) and the "Coming later" note.
  function moreFrontOffice(items, note) {
    var ul = el('ul', 'link-list');
    items.forEach(function (m) { var li = el('li'); add(li, a(m[0], m[1]), el('span', null, m[2])); add(ul, li); });
    return card('More in Front Office', ul, later(note));
  }

  // ---- the four phases: each changes the first panels and the primary actions ----
  function buildPhase(ph) {
    var w = el('div');
    win = null;   // UI7a design 3: a Win chance request belongs to the Regular Season build that made it; any other build drops it
    // UI7a design 1: the hero is the first child (a full-width band above the grids) and each destination (href) is linked once in a phase:
    //   playoffs: hero Playoff picture, What-If; Playoff race Playoff Trends, Seeding, Standings, Power rankings, Managers; Front Office Report card, Leaderboard, League awards.
    //   season:   hero Schedule & paths, Team outlook; Next game Rooting guide, Lineups; Playoff race (as above); Front Office (as above).
    //   draft:    hero Draft & keepers, Roster moves; evidence Managers; Roster depth Skill & opportunity; Front Office (as above).
    //   review:   hero Report card, Schedule luck; Schedule luck card Skill & opportunity; More in Front Office Lineups, Managers.
    // UI10a: the question section (questionSection) directly under the hero in every phase is exempt from this rule: it is a navigation block that links seven destinations again by design.
    // The Favorite teams card (Playoff Race and Regular Season, after the Team spotlight) has buttons, not links.
    if (ph === 'playoffs') {
      add(w, hero('Playoff Race · after week ' + st.season.completedWeek, 'Track the', 'playoff race', 'Pick winners for the remaining games and see the bracket and your odds change.', ['Playoff picture', L.overview], ['What-If', L.whatif]),
        questionSection(),
        grid('secondary', spotlight(), favoritesCard(), frontOfficeCard()),
        grid('wide', playoffRace()));
    } else if (ph === 'season') {
      add(w, hero('Regular Season · week ' + (st.season.completedWeek + 1) + ' next', 'Get set for', 'game day', 'Check your next matchup, lineup totals and schedule paths.', ['Schedule & paths', L.schedule], ['Team outlook', L.team]),
        questionSection(),
        grid('dashboard', nextGame(), spotlight(), favoritesCard()),
        later('player news and injury-based lineup advice (they need league access and are not part of the published data yet).'),
        grid('dashboard', playoffRace(), frontOfficeCard('Lineup review and roster moves are in Front Office all season.')));
    } else if (ph === 'draft') {
      add(w, hero('Offseason & Draft · published evidence', 'Prepare for', 'draft day', 'Use draft and keeper returns and roster depth from the published Front Office reports.', ['Draft & keepers', L.draft], ['Roster moves', L.moves]),
        questionSection(),
        grid('secondary', linkCard('Draft & keeper evidence', 'Pick and keeper returns compared with same-round peers, in Front Office.', [['Managers', L.managers]]), rosterDepth()),
        later('draft board and live draft tracking (pre-draft tiers and manual tracking; no draft board data is published here).'),
        grid('secondary', seasonSummary(), frontOfficeCard()));
    } else {
      add(w, hero('Season Review · through week ' + st.season.completedWeek, 'Review your', 'season', 'See what drove your result: record, schedule luck and the Front Office report card.', ['Report card', L.office], ['Schedule luck', L.luck]),
        questionSection(),
        grid('secondary', seasonSummary(), luckCard()),
        grid('wide', moreFrontOffice([['Lineups', L.lineups, 'Weekly legal lineups for each team; injury impact is a section of the Report card.'], ['Managers', L.managers, 'Compare all 12 teams side by side with their Front Office evidence.']],
          'individual decision grades (known at the time and by outcome) and manager names with roster slots (they need league access); the overall report card is published.')));
    }
    return w;
  }
  function renderPhase() {
    renderTabs(); renderPhaseNote();
    var ws = $('workspace');
    ws.textContent = '';
    ws.setAttribute('aria-labelledby', 'tab-' + ui.phase);
    if (ui.loading) { add(ws, loadingState()); return; }
    // Never build phase panels without an accepted snapshot and its computed standings.
    if (!st.season || !st.standings) { add(ws, unavailableState()); return; }
    if (ui.phase === 'review' || ui.phase === 'draft') ensureFo();   // UI9a: only these two phases show Front Office data; set before the cards are built
    ui.favs = currentFavs();   // UI10a: the Favorite teams card reads this (the builders do not read storage or the favorites state)
    add(ws, buildPhase(ui.phase));
    homePostseason(ws.lastChild);
  }
  // FFFL-PS3: the one Post-season panel on Home, under the hero. It appears only when postseason.js has data (summary() is null otherwise) and shows the selected team's
  // game this week as the module computed it; the full view is one link away. It adds no other link target than the Post-season view.
  function homePostseason(built) {
    var sum = postseason && typeof postseason.summary === 'function' ? postseason.summary() : null;
    if (!built || !sum) return;
    var body = el('div');
    if (sum.message) add(body, p(sum.message));
    sum.rows.forEach(function (r) { add(body, p(r[0] + ': ' + r[1])); });
    var panel = card('Post-season · ' + sum.name, body, actions(a('Open the post-season view', L.postseason, 'button')));
    panel.id = 'home-postseason';
    built.insertBefore(panel, built.children[1] || null);
  }
  function loadingState() {
    var s = el('section', 'panel hybrid-card');
    add(s, el('h2', 'ribbon', 'Loading'), p('Loading the published snapshot…'));
    return s;
  }
  function unavailableState() {
    var s = el('section', 'panel hybrid-card'), c = el('div', 'callout unavailable');
    add(c, el('strong', null, 'Data unavailable'), p('The published snapshot (data/season-2026.json) could not be loaded and the bundled offline copy (data/embedded.js) is missing or invalid. No numbers are shown rather than guessing.'));
    add(s, el('h2', 'ribbon', 'Nothing to show yet'), c, actions(a('Data & Settings', L.data, 'button')));
    return s;
  }

  // ---- views: Home (default), Playoff Trends, What-If and the team views -------------------------------------
  // Route ids are the original app's (app.js:18). #odds is the original's id for Trends; any id not listed here shows Home.
  var ROUTES = { home: 'home', trends: 'trends', odds: 'trends', scenario: 'scenario', team: 'team', schedule: 'schedule', rooting: 'rooting',
    overview: 'overview', standings: 'standings', rankings: 'rankings', results: 'results', watch: 'watch',
    frontoffice: 'frontoffice', foleague: 'foleague', fodraft: 'fodraft', fomoves: 'fomoves', folineups: 'folineups', foluck: 'foluck',
    foopportunity: 'foopportunity', foawards: 'foawards', managers: 'managers',   // managers: preview-only (FFFL-04b)
    seeding: 'seeding', impact: 'impact',   // FFFL-03c: Seeding (the tracker in seeding mode) and Live impact (hybrid-impact.js)
    updates: 'updates',                     // FFFL-03d: Data & Settings (hybrid-data.js)
    postseason: 'postseason' };             // FFFL-PS3: Post-season (postseason.js)
  var PORTED = ['scenario', 'team', 'schedule', 'rooting'];            // rendered by hybrid-scenario.js
  var LEAGUE = ['overview', 'standings', 'rankings', 'results'];       // rendered by hybrid-league.js (FFFL-03b)
  var FRONT = ['frontoffice', 'foleague', 'fodraft', 'fomoves', 'folineups', 'foluck', 'foopportunity', 'foawards']; // rendered by front-office.js (FFFL-04a), original order (app.js:18)
  var WATCH = ['watch'];                                               // rendered by hybrid-playout.js (card 45), inside #ported-page
  var MANAGERS = ['managers'];                                         // rendered by hybrid-managers.js (FFFL-04b), inside #ported-page
  var IMPACT = ['impact'];                                             // rendered by hybrid-impact.js (FFFL-03c), inside #ported-page
  var UPDATES = ['updates'];                                           // rendered by hybrid-data.js (FFFL-03d), inside #ported-page
  var POSTSEASON = ['postseason'];                                     // rendered by postseason.js (FFFL-PS3), inside #ported-page
  var TRENDS = ['trends', 'seeding'];                                  // both show #trends-page and the one mounted tracker (Seeding is its seeding mode)
  var PAGE = {
    home: { title: 'FFFL Scenario Lab', skip: 'Skip to Home content', target: 'workspace' },
    trends: { title: 'Playoff Trends · FFFL Scenario Lab', skip: 'Skip to Playoff Trends content', target: 'trends-page' },
    seeding: { title: 'Seeding · FFFL Scenario Lab', skip: 'Skip to Seeding content', target: 'trends-page' },
    impact: { title: 'Live impact · FFFL Scenario Lab', skip: 'Skip to Live impact content', target: 'ported-page', label: 'Live impact content' },
    scenario: { title: 'What-If · FFFL Scenario Lab', skip: 'Skip to What-If content', target: 'ported-page', label: 'What-If content' },
    team: { title: 'Team outlook · FFFL Scenario Lab', skip: 'Skip to Team outlook content', target: 'ported-page', label: 'Team outlook content' },
    schedule: { title: 'Schedule & paths · FFFL Scenario Lab', skip: 'Skip to Schedule & paths content', target: 'ported-page', label: 'Schedule & paths content' },
    rooting: { title: 'Rooting guide · FFFL Scenario Lab', skip: 'Skip to Rooting guide content', target: 'ported-page', label: 'Rooting guide content' },
    overview: { title: 'Playoff picture · FFFL Scenario Lab', skip: 'Skip to Playoff picture content', target: 'ported-page', label: 'Playoff picture content' },
    standings: { title: 'Standings · FFFL Scenario Lab', skip: 'Skip to Standings content', target: 'ported-page', label: 'Standings content' },
    rankings: { title: 'Power rankings · FFFL Scenario Lab', skip: 'Skip to Power rankings content', target: 'ported-page', label: 'Power rankings content' },
    results: { title: 'Results · FFFL Scenario Lab', skip: 'Skip to Results content', target: 'ported-page', label: 'Results content' },
    watch: { title: 'Watch a matchup · FFFL Scenario Lab', skip: 'Skip to Watch a matchup content', target: 'ported-page', label: 'Watch a matchup content' },
    managers: { title: 'Managers · FFFL Scenario Lab', skip: 'Skip to Managers content', target: 'ported-page', label: 'Managers content' },
    updates: { title: 'Data & Settings · FFFL Scenario Lab', skip: 'Skip to Data & Settings content', target: 'ported-page', label: 'Data & Settings content' },
    postseason: { title: 'Post-season · FFFL Scenario Lab', skip: 'Skip to Post-season content', target: 'ported-page', label: 'Post-season content' },
    frontoffice: { title: 'Report card · FFFL Scenario Lab', skip: 'Skip to Report card content', target: 'fo-page', label: 'Report card content' },
    foleague: { title: 'Leaderboard · FFFL Scenario Lab', skip: 'Skip to Leaderboard content', target: 'fo-page', label: 'Leaderboard content' },
    fodraft: { title: 'Draft & keepers · FFFL Scenario Lab', skip: 'Skip to Draft & keepers content', target: 'fo-page', label: 'Draft & keepers content' },
    fomoves: { title: 'Roster moves · FFFL Scenario Lab', skip: 'Skip to Roster moves content', target: 'fo-page', label: 'Roster moves content' },
    folineups: { title: 'Lineups · FFFL Scenario Lab', skip: 'Skip to Lineups content', target: 'fo-page', label: 'Lineups content' },
    foluck: { title: 'Schedule luck · FFFL Scenario Lab', skip: 'Skip to Schedule luck content', target: 'fo-page', label: 'Schedule luck content' },
    foopportunity: { title: 'Skill & opportunity · FFFL Scenario Lab', skip: 'Skip to Skill & opportunity content', target: 'fo-page', label: 'Skill & opportunity content' },
    foawards: { title: 'League awards · FFFL Scenario Lab', skip: 'Skip to League awards content', target: 'fo-page', label: 'League awards content' }
  };
  function viewFromHash() {
    var id = location.hash.slice(1);
    return Object.prototype.hasOwnProperty.call(ROUTES, id) ? ROUTES[id] : 'home';
  }
  // Shown inside the tracker's container only while the tracker is not mounted (loading, no snapshot, module missing).
  function trendsMessage(text) {
    var box = $('trends-view'), s = el('section', 'panel');
    box.textContent = '';
    add(s, el('h2', null, 'Playoff Trends'), el('p', 'muted', text));
    add(box, s);
  }
  function closeTrendsDialog() {
    // Leaving Trends with the Expand chart dialog open (browser Back): close it so the tracker puts its content back.
    var d = document.querySelector('#trends-view dialog[open]');
    if (d) d.close();
  }
  function showView(v) {
    var onTrends = v === 'trends' || v === 'seeding', onPorted = PORTED.indexOf(v) >= 0, onLeague = LEAGUE.indexOf(v) >= 0, onManagers = MANAGERS.indexOf(v) >= 0, onWatch = WATCH.indexOf(v) >= 0, onImpact = IMPACT.indexOf(v) >= 0, onData = UPDATES.indexOf(v) >= 0, onPost = POSTSEASON.indexOf(v) >= 0, onShell = onPorted || onLeague || onManagers || onImpact || onData || onPost || onWatch, onFront = FRONT.indexOf(v) >= 0, skip = $('skip-link'), page = PAGE[v];
    if (!onTrends || v === 'seeding') closeTrendsDialog();   // the Expand chart dialog belongs to Trends: closed when leaving it and when entering Seeding
    ui.view = v;
    // Un-hide before activating: the tracker sizes its chart from the container's width.
    $('home-view').classList.toggle('hidden', v !== 'home');
    $('team-controls').classList.toggle('hidden', onTrends);
    $('trends-page').classList.toggle('hidden', !onTrends);
    $('trends-view').classList.toggle('hidden', !onTrends); // the tracker's 60 s refresh and Expand chart check this class
    $('ported-page').classList.toggle('hidden', !onShell);
    PORTED.concat(LEAGUE, WATCH, MANAGERS, IMPACT, UPDATES).forEach(function (id) { $('page-' + id).classList.toggle('hidden', id !== v); });
    $('teams-subnav').classList.toggle('hidden', !(v === 'team' || v === 'schedule' || v === 'rooting'));
    POSTSEASON.forEach(function (id) { $('page-' + id).classList.toggle('hidden', id !== v); });   // FFFL-PS3: Post-season is the fifth view inside #ported-page
    $('playoffs-subnav').classList.toggle('hidden', !(v === 'overview' || v === 'trends' || v === 'seeding' || v === 'impact' || v === 'postseason'));   // choice A: on all five Playoffs views (it sits outside both pages)
    if (onTrends) $('trends-page').setAttribute('aria-label', v === 'seeding' ? 'Seeding content' : 'Playoff Trends content');
    if (onTrends) $('trends-title').textContent = v === 'seeding' ? 'Seeding' : 'Playoff Trends';   // the page's one h1 (outside #trends-view, which the tracker rewrites)
    // The description of the one Trends page header follows the mode as well.
    if (onTrends) $('trends-desc').textContent = v === 'seeding' ? 'Seed-by-seed odds for all 12 teams.' : 'Playoff odds over time from every published poll.';
    $('league-subnav').classList.toggle('hidden', !(v === 'standings' || v === 'rankings' || v === 'results' || v === 'watch' || v === 'managers'));   // UI2: Managers is the fourth League page
    $('fo-page').classList.toggle('hidden', !onFront);   // the Front Office page sits outside #ported-page; its own sub-navigation (#subnav) is always visible inside it
    FRONT.forEach(function (id) { $('page-' + id).classList.toggle('hidden', id !== v); });
    if (onShell) $('ported-page').setAttribute('aria-label', page.label);
    if (onFront) $('fo-page').setAttribute('aria-label', page.label);
    document.querySelectorAll('.shell-nav a[data-views]').forEach(function (n) {
      if (n.dataset.views.split(' ').indexOf(v) >= 0) n.setAttribute('aria-current', 'page'); else n.removeAttribute('aria-current');
    });
    // Also covers the Front Office sub-navigation (#subnav carries the class teams-subnav): aria-current on the active Front Office view.
    document.querySelectorAll('.teams-subnav a[data-view]').forEach(function (n) {
      if (n.dataset.view === v) n.setAttribute('aria-current', 'page'); else n.removeAttribute('aria-current');
    });
    syncPhoneChrome(v);   // Phase 3: the current tab of the tab bar, the Front Office picker and the place of the phone status line
    txSchedule();         // Phase 3: a view that was hidden has no widths until now, so its tables are measured again
    skip.textContent = page.skip;
    skip.setAttribute('href', '#' + page.target);
    document.title = page.title;
    // Trends and Seeding are one mounted tracker in two modes (app.js:32): set the mode, then activate (render at the visible width + fetch data/odds-history.json)
    if (onTrends && trendsMounted) { globalThis.FFFL_ODDS_TRACKER.setMode(v === 'seeding' ? 'seeding' : 'trends'); globalThis.FFFL_ODDS_TRACKER.activate(); }
    if (onPorted && ported) ported.open(v); // the baseline forecast is computed the first time one of these views opens
    if (onLeague && league) league.open(v); // only the Playoff picture needs it (shared with the line above); the other three never compute it
    if (onManagers && managers) managers.open(); // computes the shared baseline if no other view has; fetches data/front-office.json once per input
    if (onImpact && impact) impact.open();   // the only view that computes the extra pregame comparison forecast, once per input (without liveModel it computes nothing)
    if (onData && dataView) dataView.open(); // Data & Settings computes nothing: it prints the shared input and reads data/history/index.json once
    if (playout) { if (onWatch) playout.open(); else playout.leave(); }   // card 45: leaving stops its animation, timers and sound
    if (onPost && postseason) postseason.open(); // FFFL-PS3: builds the view once and fetches data/postseason-2026.json (at most every 5 minutes); it never starts a forecast
    if (onFront && front) openFront(v);     // Front Office never starts a forecast; the module fetches and validates data/front-office.json itself
  }
  function wireViews() {
    window.addEventListener('hashchange', function () { showView(viewFromHash()); });
    // Move focus to the visible view's content without changing the hash (a hash change would re-route the page).
    $('skip-link').addEventListener('click', function (e) {
      e.preventDefault();
      var t = $(PAGE[ui.view].target);
      if (t) t.focus();
    });
  }
  // Menu button (FFFL-03d, choice C). The CSS shows it below 1280px once body has the class nav-js, and keeps the nav collapsed there until it is opened (class open).
  // Escape closes the nav and returns focus to the button; following a nav link or a hash change closes it too (focus inside the nav then moves to the button),
  // and so does widening the window to 1280px (focus is left alone: the nav is visible again).
  function wireNav() {
    var btn = $('nav-toggle'), nav = $('shell-nav');
    if (!btn || !nav) return;
    document.body.classList.add('nav-js');
    function setOpen(open) {
      nav.classList.toggle('open', open);
      btn.setAttribute('aria-expanded', String(open));
    }
    // Closing because a link was followed (or the address changed): when keyboard focus is inside the nav it would be lost to the page body once the nav is hidden,
    // so it moves to the Menu button, but only when that button is shown (below 1280px; at 1280px and wider the nav stays visible and focus is left alone).
    // The fragment navigation that follows the click clears focus to the body in the same tick, so focusing right away is not enough: a pending flag is set, and the
    // focus moves after the navigation, in the hashchange handler or in a setTimeout(0) fallback (a click on the current view's link fires no hashchange); the first to run wins.
    var pendingFocus = false;
    function focusMenuIfPending() {
      if (!pendingFocus) return;
      pendingFocus = false;
      if (btn.offsetParent !== null) btn.focus();
    }
    function closeFollowed() {
      var inside = nav.contains(document.activeElement);
      setOpen(false);
      if (inside && btn.offsetParent !== null) { pendingFocus = true; setTimeout(focusMenuIfPending, 0); }
    }
    btn.addEventListener('click', function () { setOpen(!nav.classList.contains('open')); });
    nav.addEventListener('click', function (e) { if (e.target.closest && e.target.closest('a')) closeFollowed(); });
    window.addEventListener('hashchange', function () { closeFollowed(); focusMenuIfPending(); });
    document.addEventListener('keydown', function (e) {
      if (e.key !== 'Escape' || !nav.classList.contains('open')) return;
      setOpen(false);
      btn.focus();
    });
    if (window.matchMedia) {
      var wide = window.matchMedia('(min-width:1280px)'), onWide = function () { if (wide.matches) setOpen(false); };
      if (wide.addEventListener) wide.addEventListener('change', onWide); else if (wide.addListener) wide.addListener(onWide);
    }
  }
  // Metric help on the ported views (FFFL-03d, H3). metric-help.js (unchanged) scans `.metric > span` and `.view .chip`, and the frozen hybrid-scenario.js and hybrid-league.js render
  // those labels as `.pv-metric` and `.pv-chip`. Inside the ported containers (not Home) each gets the original's class next to its own (`metric`, `chip`). It runs in a
  // MutationObserver callback, synchronously: metric-help.js's own observer scans in a requestAnimationFrame, so the classes are in place before that frame, and adding
  // a class is an attribute change, which neither observer sees (no loop; elements that already have the class are skipped).
  function wireMetricClasses() {
    var host = $('ported-page');
    if (!host) return;
    function mark() {
      host.querySelectorAll('.ported-body .pv-metric:not(.metric)').forEach(function (n) { n.classList.add('metric'); });
      host.querySelectorAll('.ported-body .pv-chip:not(.chip)').forEach(function (n) { n.classList.add('chip'); });
    }
    mark();
    new MutationObserver(mark).observe(host, { childList: true, subtree: true });
  }
  // Mount the existing tracker once the snapshot is accepted. {expand:'dialog'} is the opt-in: Expand chart opens the tracker's
  // in-page dialog directly instead of native fullscreen. The original app calls init with two arguments and keeps native fullscreen.
  function mountTrends() {
    var T = globalThis.FFFL_ODDS_TRACKER;
    if (trendsMounted) return;
    if (!st.season) { trendsMessage('Playoff Trends needs the published snapshot (data/season-2026.json or the bundled offline copy), and neither could be loaded. No numbers are shown rather than guessing.'); return; }
    if (!T || !globalThis.FFFL_ODDS) { trendsMessage('The Playoff Trends module (odds-history.js and odds-tracker.js) could not be loaded. Reload the page to try again.'); return; }
    try {
      T.init($('trends-view'), st.season, { expand: 'dialog' });
      trendsMounted = true;
    } catch (e) {
      trendsMessage('Playoff Trends could not start: ' + (e && e.message ? e.message : 'unknown error') + '. Reload the page to try again.');
      return;
    }
    if (TRENDS.indexOf(ui.view) >= 0) { T.setMode(ui.view === 'seeding' ? 'seeding' : 'trends'); T.activate(); }   // opened on #seeding: the mount starts in seeding mode
  }
  function portedMessage(text) {
    PORTED.forEach(function (id) {
      var box = $(id), s = el('section', 'panel hybrid-card pv-panel');
      box.textContent = '';
      add(s, p(text));
      add(box, s);
    });
  }
  // Hand the What-If and team containers to hybrid-scenario.js. It computes nothing until a ported view is opened.
  function mountPorted() {
    var S = globalThis.FFFL_HYBRID_SCENARIO;
    if (ported) return;
    if (!st.season || !st.input) { portedMessage('What-If and the team views need the published snapshot (data/season-2026.json or the bundled offline copy), and neither could be loaded. No numbers are shown rather than guessing.'); return; }
    if (!S || !S.mount || !globalThis.FFFL || !globalThis.FFFL_ODDS) { portedMessage('The What-If and team modules (engine.js, odds-history.js and hybrid-scenario.js) could not be loaded. Reload the page to try again.'); return; }
    ported = S.mount({
      containers: { scenario: $('scenario'), team: $('team'), schedule: $('schedule'), rooting: $('rooting') },
      getInput: function () { return st.input; },
      getFocus: function () { return ui.team; },
      setFocus: changeTeam,
      navigate: function (v) { location.hash = '#' + v; },
      // FFFL-04a (decision 3): hybrid-scenario.js calls this after every render of the team views, which rewrite #team, so the original's
      // "Overall outcome grade" card is appended again (front-office.js decides whether the focus team has one).
      afterTeamRender: function () { if (front && !previewInput()) front.teamRendered(); }   // FFFL-03e: the original adds no grade card to an imported preview (app.js:34)
    });
    if (PORTED.indexOf(ui.view) >= 0) ported.open(ui.view);
  }
  function leagueMessage(text) {
    LEAGUE.forEach(function (id) {
      var box = $(id), s = el('section', 'panel hybrid-card pv-panel');
      box.textContent = '';
      add(s, p(text));
      add(box, s);
    });
  }
  // Hand the Playoff picture, Standings, Power rankings and Results containers to hybrid-league.js. Each view renders the first time it opens.
  function mountLeague() {
    var Lg = globalThis.FFFL_HYBRID_LEAGUE;
    if (league) return;
    if (!st.season || !st.input) { leagueMessage('The league views need the published snapshot (data/season-2026.json or the bundled offline copy), and neither could be loaded. No numbers are shown rather than guessing.'); return; }
    if (!Lg || !Lg.mount || !globalThis.FFFL) { leagueMessage('The league modules (engine.js, hybrid-scenario.js and hybrid-league.js) could not be loaded. Reload the page to try again.'); return; }
    league = Lg.mount({
      containers: { overview: $('overview'), standings: $('standings'), rankings: $('rankings'), results: $('results') },
      getInput: function () { return st.input; },
      getFocus: function () { return ui.team; },
      setFocus: changeTeam,
      navigate: function (v) { location.hash = '#' + v; }
    });
    if (LEAGUE.indexOf(ui.view) >= 0) league.open(ui.view);
  }
  function managersMessage(text) {
    var box = $('managers'), s = el('section', 'panel hybrid-card pv-panel');
    box.textContent = '';
    add(s, p(text));
    add(box, s);
  }
  // Hand the Managers container to hybrid-managers.js. The view renders (and computes the shared baseline, if no other view has) the first time it opens.
  function mountManagers() {
    var Mg = globalThis.FFFL_HYBRID_MANAGERS;
    if (managers) return;
    if (!st.season || !st.input) { managersMessage('The Managers view needs the published snapshot (data/season-2026.json or the bundled offline copy), and neither could be loaded. No numbers are shown rather than guessing.'); return; }
    if (!Mg || !Mg.mount || !globalThis.FFFL || !globalThis.FFFL_ODDS) { managersMessage('The Managers module (engine.js, hybrid-scenario.js and hybrid-managers.js) could not be loaded. Reload the page to try again.'); return; }
    managers = Mg.mount({
      container: $('managers'),
      getInput: function () { return st.input; },
      getFocus: function () { return ui.team; },
      setFocus: changeTeam,
      loadFrontOffice: loadFo,   // UI9a: the shared loader (hybrid-managers.js keeps its own fetch only when this is absent)
      navigate: function (v) { location.hash = '#' + v; }
    });
    if (ui.view === 'managers') managers.open();
  }
  function impactMessage(text) {
    var box = $('impact'), s = el('section', 'panel hybrid-card pv-panel');
    box.textContent = '';
    add(s, p(text));
    add(box, s);
  }
  // Hand the Live impact container to hybrid-impact.js. It computes nothing until Live impact opens: then the shared baseline (if no other view has made it)
  // and one extra 20,000-run comparison forecast, both reused afterwards; without liveModel in the input it shows the original's unavailable text and computes nothing.
  function mountImpact() {
    var Im = globalThis.FFFL_HYBRID_IMPACT;
    if (impact) return;
    if (!st.season || !st.input) { impactMessage('Live impact needs the published snapshot (data/season-2026.json or the bundled offline copy), and neither could be loaded. No numbers are shown rather than guessing.'); return; }
    if (!Im || !Im.mount || !globalThis.FFFL || !globalThis.FFFL_ODDS) { impactMessage('The Live impact module (engine.js, hybrid-scenario.js and hybrid-impact.js) could not be loaded. Reload the page to try again.'); return; }
    impact = Im.mount({
      container: $('impact'),
      getInput: function () { return st.input; },
      getFocus: function () { return ui.team; }   // UI8b design 3: the focus team's name gets ds-team-focus
    });
    if (ui.view === 'impact') impact.open();
  }
  // FFFL-PS3: hand the Post-season container to postseason.js. It reads only data/postseason-2026.json (no snapshot needed), so it mounts at start-up; the data is
  // fetched when the view opens or when Home asks for the panel's facts (load), and at most every 5 minutes. The selected team is the app's (ui.team).
  function mountPostseason() {
    var P = globalThis.FFFL_POSTSEASON, box = $('postseason');
    if (postseason || !box) return;
    if (!P || typeof P.mount !== 'function') return;   // the container keeps its loading line; Home shows no panel
    postseason = P.mount(box, function () { return ui.team; });
    if (ui.view === 'postseason') postseason.open();
    postseason.load().then(function () { renderPhase(); });
  }
  // Card 45: hand the Watch a matchup container to hybrid-playout.js. It reads data/lineups-2026.json when the view first opens; the snapshot only supplies team names.
  function mountPlayout() {
    var P = globalThis.FFFL_HYBRID_PLAYOUT, box = $('watch');
    if (playout || !box) return;
    if (!P || !P.mount || !globalThis.FFFL || !globalThis.FFFL_FORMAT) {
      box.textContent = '';
      add(box, p('The Watch module (engine.js, number-format.js and hybrid-playout.js) could not be loaded. Reload the page to try again.'));
      return;
    }
    playout = P.mount({ container: box, getSeason: function () { return st.season; }, getFocus: function () { return ui.team; } });
    if (ui.view === 'watch') playout.open();
  }
  function dataMessage(text) {
    var box = $('updates'), s = el('section', 'panel hybrid-card pv-panel');
    box.textContent = '';
    add(s, p(text));
    add(box, s);
  }
  // Hand the Data & Settings container to hybrid-data.js. It prints the shared input (the original's two panels) and computes nothing; the two Export buttons only
  // download files; the archive select and Preview weekly JSON call back into archiveSwitch and importSwitch (snapshot switching, FFFL-03e).
  function mountData() {
    var D = globalThis.FFFL_HYBRID_DATA;
    if (dataView) return;
    if (!st.season || !st.input) { dataMessage('Data & Settings needs the published snapshot (data/season-2026.json or the bundled offline copy), and neither could be loaded. No numbers are shown rather than guessing.'); return; }
    if (!D || !D.mount) { dataMessage('The Data & Settings module (hybrid-scenario.js and hybrid-data.js) could not be loaded. Reload the page to try again.'); return; }
    dataView = D.mount({
      container: $('updates'),
      getInput: function () { return st.input; },
      getFocus: function () { return ui.team; },   // UI8b design 3: the focus team's name gets ds-team-focus
      onArchive: archiveSwitch,   // FFFL-03e: the archive select; this file fetches and switches
      onImport: importSwitch      // FFFL-03e: Preview weekly JSON hands over the parsed file
    });
    if (ui.view === 'updates') dataView.open();
  }
  function frontMessage(text) {
    FRONT.forEach(function (id) {
      var box = $(id), s = el('section', 'panel fo-panel');
      box.textContent = '';
      add(s, el('h2', null, 'Front Office'), p(text));
      add(box, s);
    });
  }
  // Hand the eight Front Office containers to hybrid-frontoffice.js, which mounts the unchanged front-office.js. Each view renders when it opens.
  function mountFront() {
    var F = globalThis.FFFL_HYBRID_FRONT_OFFICE;
    if (front) return;
    if (!st.season || !st.input) { frontMessage('Front Office needs the published snapshot (data/season-2026.json or the bundled offline copy), and neither could be loaded. No numbers are shown rather than guessing.'); return; }
    if (!F || !F.mount || !globalThis.FFFL_FRONT_OFFICE) { frontMessage('The Front Office modules (front-office.js and hybrid-frontoffice.js) could not be loaded. Reload the page to try again.'); return; }
    front = F.mount({
      getInput: function () { return st.input; },
      getFocus: function () { return ui.team; },
      setFocus: changeTeam,
      routes: ROUTES,
      compact: true,         // UI2: the page header in index.html has the h1; the module writes a one-line hero instead of its banner
      formatTime: fmtShort,  // UI2: the one time format "Dec 9, 4:02 PM"
      formatDay: fmtDay      // UI2: "Dec 8", for the hero line
    });
    if (FRONT.indexOf(ui.view) >= 0) openFront(ui.view);
  }

  // ---- controls -----------------------------------------------------------------
  // Display control (UI6). Width: Standard, Wide or Full (body classes standard and full; Wide is the default). Size: 90 to 200 percent in steps of 10, or Auto. The size is applied as CSS
  // zoom on the header and the page shell through the custom properties --ui-zoom (shell) and --ui-zoom-head (header), only at 900px and wider; below that the effective size is 100 percent
  // and the stored choice is kept. Auto = clamp(100, 200, round to the nearest 5 of window width / 21.94). Stored in the page's own preferences key as width and size (see savePrefs).
  var WIDTHS = { standard: 'Standard', wide: 'Wide', full: 'Full' };
  var SIZE_MIN = 90, SIZE_MAX = 200, SIZE_STEP = 10;
  function validWidth(w) { return typeof w === 'string' && Object.prototype.hasOwnProperty.call(WIDTHS, w) ? w : null; }
  function validSize(s) { return (s === 'auto' || (typeof s === 'number' && s >= SIZE_MIN && s <= SIZE_MAX && (s - SIZE_MIN) % SIZE_STEP === 0)) ? s : null; }
  function autoSize(w) {
    if (!(w > 0)) return 100;
    return Math.max(100, Math.min(200, Math.round(w / 21.94 / 5) * 5));
  }
  function isDesktop() { return !!(window.matchMedia && window.matchMedia('(min-width:900px)').matches); }
  function winWidth() { return typeof window.innerWidth === 'number' ? window.innerWidth : 0; }
  // The size the control shows: the stored choice, or the Auto value for this window.
  function shownSize() { return ui.size === 'auto' ? autoSize(winWidth()) : ui.size; }
  // The size actually applied: 100 below 900px.
  function effectiveSize() { return isDesktop() ? shownSize() : 100; }
  // The next step from a size that may be an Auto value (a multiple of 5): + goes to the next multiple of 10 above, - to the next one below, kept within 90 to 200.
  function stepSize(cur, dir) {
    var n = dir > 0 ? (Math.floor(cur / SIZE_STEP) + 1) * SIZE_STEP : (Math.ceil(cur / SIZE_STEP) - 1) * SIZE_STEP;
    return Math.max(SIZE_MIN, Math.min(SIZE_MAX, n));
  }
  // The header keeps its one row: its zoom is the size, but never more than window width / 1280 (inline nav) or / 700 (menu mode below 1280px).
  function headZoom(eff) {
    var w = winWidth();
    return w > 0 ? Math.min(eff, 100 * w / (w >= 1280 ? 1280 : 700)) : eff;
  }
  function setStep(btn, other, off) {
    if (!btn) return;
    if (off && other && !other.disabled && document.activeElement === btn) other.focus();
    btn.disabled = off;
  }
  function applyDisplay() {
    var eff = effectiveSize(), shown = shownSize(), body = document.body, bs = body.style;
    body.classList.toggle('standard', ui.width === 'standard');
    body.classList.toggle('full', ui.width === 'full');
    if (bs && bs.setProperty) { bs.setProperty('--ui-zoom', String(eff / 100)); bs.setProperty('--ui-zoom-head', String(headZoom(eff) / 100)); }
    document.querySelectorAll('#display-pop [data-width]').forEach(function (b) { b.setAttribute('aria-pressed', String(b.dataset.width === ui.width)); });
    var auto = $('size-auto'), val = $('size-value'), db = $('display-btn');
    if (auto) auto.setAttribute('aria-pressed', String(ui.size === 'auto'));
    if (val && val.textContent !== shown + '%') val.textContent = shown + '%';   // only when it changes, so the status region is not announced again on every resize
    setStep($('size-down'), $('size-up'), shown <= SIZE_MIN);
    setStep($('size-up'), $('size-down'), shown >= SIZE_MAX);
    if (db) db.textContent = 'Display · ' + WIDTHS[ui.width] + ' · ' + (ui.size === 'auto' ? 'Auto ' + shown + '%' : shown + '%');
    txSchedule();   // a new size or width changes the table widths: one table pass (offsets, tx-can), throttled like every other pass
  }
  function setWidth(w, save) {
    ui.width = validWidth(w) || 'wide';
    applyDisplay();
    if (save) savePrefs();
  }
  function setSize(s, save) {
    ui.size = validSize(s) || 100;
    applyDisplay();
    if (save) savePrefs();
  }
  function stepFrom(dir) { setSize(stepSize(shownSize(), dir), true); }
  function resetDisplay() { ui.width = 'wide'; setSize(100, true); }
  // Display button (UI2, extended in UI6): opens a popover with Width (Standard, Wide, Full), Size (decrease, increase, Auto) and Reset (Wide, 100 percent). Escape closes it with focus back on
  // the button; a click outside closes it, and focus goes back to the button unless the click moved focus to another control. A window resize re-applies the size (Auto follows the window).
  function wireDisplay() {
    var btn = $('display-btn'), pop = $('display-pop');
    if (!btn || !pop) return;
    if (window.addEventListener) window.addEventListener('resize', applyDisplay);
    pop.querySelectorAll('[data-size-step]').forEach(function (b) { b.addEventListener('click', function () { stepFrom(+b.getAttribute('data-size-step')); }); });
    pop.querySelectorAll('[data-size]').forEach(function (b) { b.addEventListener('click', function () { setSize('auto', true); }); });
    var rs = $('display-reset');
    if (rs) rs.addEventListener('click', resetDisplay);
    function setOpen(open, focusBack) {
      pop.hidden = !open;
      btn.setAttribute('aria-expanded', String(open));
      if (!open && focusBack) btn.focus();
    }
    btn.addEventListener('click', function () { setOpen(pop.hidden, false); });
    pop.querySelectorAll('[data-width]').forEach(function (b) { b.addEventListener('click', function () { setWidth(b.dataset.width, true); }); });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && !pop.hidden) setOpen(false, true);
    });
    document.addEventListener('click', function (e) {
      if (pop.hidden || pop.contains(e.target) || btn.contains(e.target)) return;
      var a = document.activeElement;
      setOpen(false, !a || a === document.body || pop.contains(a));
    });
  }
  // Header "?" (UI2): opens the existing Stats guide by activating the launcher metric-help.js adds after the page loads (hidden on this page by hybrid-preview.css). The button takes focus
  // first, so the guide's close hands focus back to it.
  function wireHelp() {
    var b = $('help-btn');
    if (!b) return;
    b.addEventListener('click', function () {
      var launch = document.querySelector('.mh-launch');
      if (!launch) return;
      b.focus();
      launch.click();
    });
  }
  // One place changes the team for every view: Home, What-If's Follow-a-team watch and the team views (app.js:34 changeFocus). The choice is saved
  // in this preview's own key and shared with the original app through the `focus` field of fffl-portal-v1.
  function changeTeam(id) {
    if (!st.standings || !st.standings.byId[id]) return;
    ui.team = id;
    savePrefs(); writePortalFocus(id);
    $('team-focus').value = id;
    renderTeamButton();
    renderPhase();
    if (ported) ported.focusChanged(id);
    if (league) league.focusChanged(id);
    if (managers) managers.focusChanged(id);
    if (impact && typeof impact.focusChanged === 'function') impact.focusChanged(id);   // UI8b design 3: moves ds-team-focus in place
    if (dataView && typeof dataView.focusChanged === 'function') dataView.focusChanged(id);   // UI8b design 3: same for the Data & Settings tables
    if (postseason) postseason.focusChanged(id);   // FFFL-PS3: the Post-season view draws again for the new team
    if (front) frontFocusChanged(id);
  }
  function setupTeams() {
    var sel = $('team-focus');
    sel.textContent = '';
    teamsAZ(st.season.teams).forEach(function (t) { var o = el('option', null, t.name); o.value = t.id; add(sel, o); });
    sel.disabled = false;
    sel.value = ui.team;
    sel.addEventListener('change', function () { changeTeam(sel.value); });
    wireFavorite();
    renderTeamButton();
  }
  // ---- Phase 3: phone navigation (below 900px) -------------------------------------------------------------------------------------------------------
  // Added on top of the Phase 2 markup, which stays in the page. Header: the team button opens the Team sheet. Tab bar: static markup in index.html (Home, Playoffs, What-If, League,
  // More); its current tab follows the route in showView (syncPhoneChrome). Switchers: the chips and the Home phase tabs get a short label next to the full one (the full label is the
  // accessible name; hybrid-preview.css shows one of the two) and Front Office gets a page picker button (its chips stay in the page, hidden on phones). Status: one line under the
  // page title, a copy of the status line with its own Details button and a copy of the Details panel. Sheets: Team, More and Pages share one dialog (openSheet, closeSheet).
  // hybrid-preview.css shows all of it below 900px only; at 900px and wider the page is the Phase 2 page.
  var SHORT_LABELS = {
    'sub-overview': 'Picture', 'sub-trends': 'Trends', 'sub-seeding': 'Seeding', 'sub-impact': 'Live',
    'sub-team': 'Outlook', 'sub-schedule': 'Schedule', 'sub-rooting': 'Rooting',
    'sub-standings': 'Standings', 'sub-rankings': 'Rankings', 'sub-results': 'Results', 'sub-watch': 'Watch', 'sub-managers': 'Managers',
    'tab-playoffs': 'Race', 'tab-season': 'Season', 'tab-draft': 'Draft', 'tab-review': 'Review'
  };
  var sh = { root: null, panel: null, title: null, list: null, done: null, opener: null };   // the one sheet; opener is set while it is open
  var ps = null;                                                                               // the phone status line: { box, line, btn, panel }

  // Team button: the focus team's name (ellipsis in CSS), accessible name "Team focus: <team>". It also refreshes the Favorite star and the Team sheet toggle (defined before this section).
  function renderTeamButton() {
    if (typeof renderFavorite === 'function') renderFavorite();
    var b = $('team-btn'), n = $('team-btn-name'), t = st.standings && ui.team != null ? st.standings.byId[ui.team] : null;
    if (!b || !n) return;
    n.textContent = t ? t.name : ui.loading ? 'Loading teams…' : 'Unavailable';
    b.setAttribute('aria-label', 'Team focus: ' + (t ? t.name : n.textContent));
    b.disabled = !t;
  }

  // The shared sheet. One dialog element serves Team, More and Pages: role dialog, aria-modal, labelled by its title, Done button, scrim. While it is open the page scroll is locked
  // (class sheet-open on the html element), Tab and Shift+Tab stay inside, Escape, Done and a tap on the scrim close it and focus returns to the opener (which has aria-haspopup and
  // aria-expanded). Only one sheet is open at a time: opening one closes any other.
  function sheetFocusables() {
    return Array.prototype.slice.call(sh.panel.querySelectorAll('a[href], button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled)'));
  }
  function openSheet(opener, titleText, fill) {
    if (!sh.root || !opener) return;
    if (sh.opener) closeSheet(false);
    sh.title.textContent = titleText;
    sh.list.textContent = '';
    if (typeof favSheetToggle === 'function') favSheetToggle(false);   // only the Team sheet shows the Favorite toggle (fillTeams adds it)
    fill(sh.list);
    sh.opener = opener;
    opener.setAttribute('aria-expanded', 'true');
    sh.root.hidden = false;
    document.documentElement.classList.add('sheet-open');
    sh.panel.scrollTop = 0;
    (sh.list.querySelector('[aria-current]') || sh.list.querySelector('a[href], button') || sh.done).focus();
  }
  function closeSheet(restoreFocus) {
    var opener = sh.opener;
    if (!opener) return;
    sh.opener = null;
    sh.root.hidden = true;
    document.documentElement.classList.remove('sheet-open');
    opener.setAttribute('aria-expanded', 'false');
    if (restoreFocus) opener.focus();
  }
  function buildSheet() {
    var root = el('div', 'sheet-root'), scrim = el('div', 'sheet-scrim'), panel = el('div', 'sheet'), handle = el('div', 'sheet-handle'), head = el('div', 'sheet-head'),
      title = el('h2', 'sheet-title'), done = el('button', 'sheet-done', 'Done'), list = el('div', 'sheet-list');
    root.hidden = true;
    handle.setAttribute('aria-hidden', 'true');
    title.id = 'sheet-title';
    done.type = 'button';
    panel.setAttribute('role', 'dialog'); panel.setAttribute('aria-modal', 'true'); panel.setAttribute('aria-labelledby', 'sheet-title'); panel.tabIndex = -1;
    add(head, title, done);
    add(panel, handle, head, list);
    add(root, scrim, panel);
    add(document.body, root);
    sh.root = root; sh.panel = panel; sh.title = title; sh.list = list; sh.done = done;
    scrim.addEventListener('click', function () { closeSheet(true); });
    done.addEventListener('click', function () { closeSheet(true); });
    document.addEventListener('keydown', function (e) {
      if (!sh.opener) return;
      if (e.key === 'Escape') { e.preventDefault(); closeSheet(true); return; }
      if (e.key !== 'Tab') return;
      var f = sheetFocusables(), first = f[0], last = f[f.length - 1], active = document.activeElement;
      if (!sh.panel.contains(active)) { e.preventDefault(); first.focus(); }
      else if (e.shiftKey && active === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && active === last) { e.preventDefault(); first.focus(); }
    });
    document.addEventListener('focusin', function (e) {
      if (sh.opener && !sh.panel.contains(e.target)) sh.done.focus();   // focus that lands outside the open sheet is brought back in
    });
    window.addEventListener('hashchange', function () { closeSheet(false); });   // browser Back or Forward while a sheet is open
    if (window.matchMedia) {
      var wide = window.matchMedia('(min-width:900px)'), onWide = function () { if (wide.matches) closeSheet(false); };
      if (wide.addEventListener) wide.addEventListener('change', onWide); else if (wide.addListener) wide.addListener(onWide);
    }
  }
  // Rows. A link row closes the sheet and lets the browser follow the link; a button row runs its action. The current row has aria-current and a check mark.
  function sheetRow(tag, label, note, current) {
    var r = el(tag, 'sheet-row'), t = el('span', 'sheet-text');
    if (tag === 'button') r.type = 'button';
    add(t, el('span', 'sheet-label', label));
    if (note) add(t, el('span', 'sheet-note', note));
    add(r, t);
    if (current) {
      var m = el('span', 'sheet-mark', '✓');
      m.setAttribute('aria-hidden', 'true');
      r.setAttribute('aria-current', tag === 'a' ? 'page' : 'true');
      add(r, m);
    }
    return r;
  }
  function sheetLink(label, note, href, current) {
    var r = sheetRow('a', label, note, current);
    r.href = href;
    r.addEventListener('click', function () { closeSheet(true); });
    return r;
  }
  // Team sheet: the teams A to Z (the one shared sortTeamsAZ), the focus team marked. A choice goes through the same path as the Team focus select: the value is set and its
  // change event runs changeTeam, so every view follows.
  function fillTeams(list) {
    if (!st.season) return;
    if (typeof favSheetToggle === 'function') favSheetToggle(true);   // in the sheet head, not in the list
    var teams = teamsAZ(st.season.teams);
    teams.forEach(function (t) {
      var r = sheetRow('button', t.name, '', t.id === ui.team);
      r.addEventListener('click', function () {
        var sel = $('team-focus');
        if (sel && t.id !== ui.team) { sel.value = t.id; sel.dispatchEvent(new Event('change', { bubbles: true })); }
        closeSheet(true);
      });
      add(list, r);
    });
  }
  // More sheet: Teams, Front Office, Data, Refresh data (runs the Refresh button of the Phase 2 header, hidden on phones).
  function fillMore(list) {
    var v = ui.view, ts = st.espn ? Date.parse(st.espn.collectedAt) : NaN;
    var when = !st.season ? 'No data loaded yet' : Number.isFinite(ts) ? 'Last updated ' + fmtShort(ts) : 'Last updated time unavailable';
    var rf = sheetRow('button', 'Refresh data', when, false);
    rf.addEventListener('click', function () {
      var b = $('refresh');
      closeSheet(true);
      if (b) b.click();
    });
    add(list,
      sheetLink('Teams', 'Team outlook · Schedule & paths · Rooting guide', L.team, v === 'team' || v === 'schedule' || v === 'rooting'),
      sheetLink('Front Office', 'Report card · Leaderboard · Draft & keepers · 5 more', L.office, FRONT.indexOf(v) >= 0),
      sheetLink('Data', 'Data & Settings', L.data, v === 'updates'),
      rf);
  }
  // Pages sheet (Front Office): the eight pages with the one-line descriptions of the page headers; the links are the same-document #<id> links of the chips.
  function fillPages(list) {
    FRONT.forEach(function (id) {
      var pg = $('page-' + id), ttl = pg && pg.querySelector('.pv-title'), desc = pg && pg.querySelector('.page-desc');
      add(list, sheetLink(ttl ? ttl.textContent : id, desc ? desc.textContent : '', '#' + id, ui.view === id));
    });
  }

  // Switchers: both labels in the page, one shown by CSS (the short one below 900px). The full label stays the accessible name, so every destination keeps one link and one name.
  function buildSwitchers() {
    Object.keys(SHORT_LABELS).forEach(function (id) {
      var n = $(id), full = n && n.textContent;
      if (!n || n.querySelector('.lbl-full')) return;
      n.setAttribute('aria-label', full);
      n.textContent = '';
      add(n, el('span', 'lbl-full', full), el('span', 'lbl-short', SHORT_LABELS[id]));
    });
  }
  // Front Office picker: the button "<page> · N of 8 ▾" above the chips, which phones do not show (the chips stay in the page for the week buttons that click #subnav links).
  function buildFoPicker() {
    var page = $('fo-page'), nav = $('subnav');
    if (!page || !nav) return;
    var wrap = el('div', 'fo-picker-wrap'), b = el('button', 'fo-picker');
    b.type = 'button'; b.id = 'fo-picker';
    b.setAttribute('aria-haspopup', 'dialog'); b.setAttribute('aria-expanded', 'false');
    add(b, el('span', 'fo-picker-name'), el('span', 'fo-picker-meta'), el('span', 'fo-picker-caret', '▾'));
    b.lastChild.setAttribute('aria-hidden', 'true');
    add(wrap, b);
    page.insertBefore(wrap, nav);
    b.addEventListener('click', function () { openSheet(b, 'Front Office pages', fillPages); });
  }
  function syncFoPicker(v) {
    var i = FRONT.indexOf(v), b = $('fo-picker'), ttl = i >= 0 && document.querySelector('#page-' + v + ' .pv-title');
    if (!b || i < 0 || !ttl) return;
    var count = (i + 1) + ' of ' + FRONT.length;
    b.querySelector('.fo-picker-name').textContent = ttl.textContent;
    b.querySelector('.fo-picker-meta').textContent = ' · ' + count;
    b.setAttribute('aria-label', ttl.textContent + ' · ' + count + '. Choose a Front Office page');
  }

  // Phone status line: built from the same data as the status bar (a copy of #freshness and of #status-details after every renderFreshness), so the wording, the markers and the
  // time format are the same. The Details button opens the copy of the Details panel in place, one tap from the line.
  function setPhoneDetails(open) {
    if (!ps) return;
    ps.panel.hidden = !open;
    ps.btn.setAttribute('aria-expanded', String(open));
    ps.btn.querySelector('.st-arrow').textContent = open ? '▾' : '▸';
  }
  function copyChildren(from, to) {
    to.textContent = '';
    Array.prototype.forEach.call(from.childNodes, function (n) { to.appendChild(n.cloneNode(true)); });
  }
  function buildPhoneStatus() {
    var box = el('div', 'phone-status'), row = el('div', 'ps-row'), line = el('div', 'ps-line'), btn = el('button', 'ps-details'), arrow = el('span', 'st-arrow', '▸'), panel = el('div', 'ps-panel');
    box.id = 'phone-status';
    line.setAttribute('role', 'status'); line.setAttribute('aria-live', 'polite');
    btn.type = 'button'; btn.id = 'phone-details-btn'; btn.hidden = true;
    btn.setAttribute('aria-expanded', 'false'); btn.setAttribute('aria-controls', 'phone-details');
    arrow.setAttribute('aria-hidden', 'true');
    add(btn, 'Details ', arrow);
    panel.id = 'phone-details'; panel.hidden = true;
    add(row, line, btn);
    add(box, row, panel);
    ps = { box: box, line: line, btn: btn, panel: panel };
    btn.addEventListener('click', function () { setPhoneDetails(panel.hidden); });
    [btn, panel].forEach(function (n) {
      n.addEventListener('keydown', function (e) {
        if (e.key !== 'Escape' || panel.hidden) return;
        setPhoneDetails(false); btn.focus();
      });
    });
    renderPhoneStatus();
  }
  function renderPhoneStatus() {
    var src = $('freshness'), det = $('status-details'), db = $('status-details-btn');
    if (!ps || !src || !det) return;
    copyChildren(src, ps.line);
    copyChildren(det, ps.panel);
    ps.btn.hidden = !!(db && db.hidden);
    ps.box.classList.toggle('ps-wrap', ps.btn.hidden);   // no Details (no data): the wording has nowhere else to appear, so the line wraps and shows it whole
    // The line is one line with an ellipsis, so a warning in it must not be cut off: the warning symbols found in the copy (stale, missing) go once each, in line order,
    // on the Details button as an aria-hidden marker (the line and the panel carry the wording). A re-render replaces the marker; no warning means no marker.
    var old = ps.btn.querySelector('.ps-mark'), found = [], mark;
    if (old) old.parentNode.removeChild(old);
    Array.prototype.forEach.call(ps.line.querySelectorAll('.st-stale, .st-miss'), function (n) {
      var c = n.classList.contains('st-stale') ? 'st-stale' : 'st-miss';
      if (found.indexOf(c) < 0) found.push(c);
    });
    if (found.length) {
      mark = el('span', 'ps-mark');
      mark.setAttribute('aria-hidden', 'true');
      found.forEach(function (c) { add(mark, el('span', c, c === 'st-stale' ? '⚠' : '✕')); });
      ps.btn.insertBefore(mark, ps.btn.firstChild);
    }
    if (ps.btn.hidden) setPhoneDetails(false);
  }
  // The line sits under the title of the page that shows (Home: under the phase tabs, above the hero) and moves with the route.
  function placePhoneStatus(v) {
    if (!ps) return;
    var host, before = null, pb, pg;
    if (v === 'home') {
      pb = document.querySelector('#home-view .phase-bar');
      if (!pb) return;
      host = pb.parentNode; before = pb.nextSibling;
    } else {
      pg = v === 'trends' || v === 'seeding' ? $('trends-page') : $('page-' + v);
      host = pg && pg.querySelector('.page-head-text');
    }
    if (host) host.insertBefore(ps.box, before);
  }
  // Called by showView: the tab bar's current tab (same data-views rule as the top nav), the Front Office picker label and the place of the status line.
  function syncPhoneChrome(v) {
    document.querySelectorAll('.tabbar [data-views]').forEach(function (n) {
      if (n.dataset.views.split(' ').indexOf(v) >= 0) n.setAttribute('aria-current', 'page'); else n.removeAttribute('aria-current');
    });
    syncFoPicker(v);
    placePhoneStatus(v);
  }
  function wirePhone() {
    document.body.classList.add('phone-js');   // below 900px the Front Office chips are replaced by the picker only when this script runs
    buildSwitchers();
    buildFoPicker();
    buildPhoneStatus();
    buildSheet();
    var tb = $('team-btn'), more = $('tb-more');
    if (tb) tb.addEventListener('click', function () { openSheet(tb, 'Team focus', fillTeams); });
    if (more) more.addEventListener('click', function () { openSheet(more, 'More', fillMore); });
  }

  /* ---- Shared table helper (UI3, design 7) and table component (UI4a): the base for Phase 4's table component ----
     UI4a part (sorting, Reset, saved sort): enhanceTables also makes every header of a component table a button.tx-sort inside its th (the label moves into the button; a metric-help
     "?" button stays beside it), shows the sort as aria-sort on the active th only (the arrow comes from CSS) and cycles three states per header: first click best first, second click
     reversed, third click back to the table's default order (the order as rendered, remembered per row set in txIdx). Best first: team and other text A-Z (the sortTeamsAZ rule,
     which ignores case and a leading "The"), rank/seed/place/pick/week/# columns lowest first, every other numeric column highest first; "—" and blank cells are always last and ties keep
     the default order. Numbers are read from the cell text (%, pts, pp, +, − and -, records "7–6" by wins then fewer losses, grades "B 85.95" by the number, arrows, streaks W3/L2).
     Rows whose cell count differs from the header are decorations of the default order and are hidden while a sort is on; a row class "cut" keeps its place and only its line is hidden
     (.tx-sorted). Above each region the helper adds a toolbar (.tx-bar, a sibling before the region) holding "Reset table", shown only while the table differs from its default; the
     toolbar is the place 4b adds its Columns button. The state of a table is {col, dir} under the table id (see txTableId), in memory and in fffl-table-v1:<id> (tableSave).
     Re-applying: after every render the same pass sorts the new rows again; reordering rows is itself a childList mutation, so a pass touches the DOM only when the order, a
     button, an attribute or the toolbar is actually different (a pass over a settled table changes nothing, hence no observer loop), and a Front Office dropdown is pushed at most
     3 times in a row for one table. Two dropdown pairs are kept in step with their headers through TX_SYNC (the only per-table knowledge here).
     Wide tables, rows and focus (UI4a): a column whose median cell text is over TX_LONG characters gets .tx-long on its cells and header and wraps in the CSS (txLong); a region that
     scrolls sideways and has no Team column pins its first column with the Team-column classes plus .tx-pin-lead (txPin, measured with every pin removed); where a table has a Team column
     and its renderer marks no row, the focus team's row gets .tx-focus by name (txFocus, also on the #team-focus change event); the CSS lets header labels wrap between words below
     900px and keeps the rows of the Front Office grade tables to one height. All of it hangs on the same class family, so 4b (Columns menu, reordering) extends the same pass.
     Columns (UI4b): the toolbar also holds a "Columns" button (.tx-cols). The button opens a menu: a popover (.tx-pop, role dialog, aria-modal false, labelled,
     in the toolbar; Escape, its close button and a click outside close it, Escape and the button return focus) at 900px and wider, the Phase 3 bottom sheet (openSheet) below; both list every
     column with a checkbox (the Team column's, and the first column of a table without Team, are disabled with a note) and ▲/▼ buttons "Move <header> up/down". A hidden column has the class
     .tx-col-hidden on its th and every td (CSS display:none; no cell is removed). A column starts hidden (txAuto) only while every body cell is blank ("—" or empty) or it is a text column
     whose cells all hold the same text, with two or more rows; never the pinned/locked columns, the Team column or the sorted column; it returns by itself when its data does, and the
     user's own choice (the hidden and shown lists) wins. UX1: nothing is added above the table for an auto-hidden column; its row in the Columns menu carries a muted hint, "No data yet" or
     "<value> in every row", tied to its checkbox (aria-describedby), until the user chooses. Order: the locked leading columns (up to and including Team, or just the first column) never move; the others move by
     the menu buttons or by dragging a header (HTML5 drag and drop on th[draggable]); the saved order is applied by header text after every render, a column that is not in it keeps its
     slot (txReorder). The state is {sort, hidden, shown, order} in the same fffl-table-v1:<id> key (txPersist, tableSave), written only while the table differs from its default;
     "Reset table" shows when sort, visibility or order differ and restores all three. The reorder moves the cells of every row together and only when the order is wrong, txPin runs after
     it in the same pass (its offsets follow the new first columns), and every toolbar part changes only when its signature changes, so a settled pass changes no child list.
     UI3 part: One helper and one class family serve every wide table; there is no per-table code. enhanceTables(root) finds each table inside a horizontally scrollable
     region (TX_REGIONS) and marks the region .tx-scroll. It pins the Team column (or the row-header column of a team table) with .tx-pin and .tx-pin-team, and
     a narrow rank or seed column directly before it with .tx-pin-rank (.tx-pin-first and .tx-pin-last mark the outer cells); the CSS makes them position:sticky.
     The left offset of the Team cells is the measured width of the rank column (in the table's own CSS px: the rect width divided by the header's currentCSSZoom), kept in the inline left and in --tx-off on the table.
     It keeps two state classes on the region: .tx-can while the region can scroll sideways (pinned cells then get a solid background) and .can-scroll-right
     while more is hidden on the right (the right-edge fade). It only adds classes, one inline left and one custom property, never markup, and it is safe to run
     after any render. It runs from a MutationObserver on the page containers (all renders, including the async ones), from showView, on resize and when a
     region scrolls, throttled to one pass per animation frame. */
  var TX_REGIONS = '.table-region, .fo-scroll, .odds-heat-scroll, #trends-view .table';
  var TX_RANK = /^(rank|seed|sim\. seed|seed \/ place|seed today|place|#)$/i, TX_SHORT = /^#?\d{1,3}$/;
  var txQueued = false;
  function txText(c) { return String(c && c.textContent != null ? c.textContent : '').replace(/\s+/g, ' ').trim(); }
  function txState(region) {
    var can = region.scrollWidth > region.clientWidth + 1;
    region.classList.toggle('tx-can', can);
    region.classList.toggle('can-scroll-right', can && region.scrollLeft + region.clientWidth < region.scrollWidth - 1);
  }
  function txPin(table, region) {
    var head = table.tHead && table.tHead.rows && table.tHead.rows[0], heads = head ? Array.prototype.slice.call(head.cells) : [], n = heads.length;
    var team = -1, rank = -1, rows = [], first, i, w = 0, z;
    Array.prototype.forEach.call(table.querySelectorAll('.tx-pin'), function (c) {
      c.classList.remove('tx-pin', 'tx-pin-team', 'tx-pin-lead', 'tx-pin-rank', 'tx-pin-first', 'tx-pin-last');
      c.style.left = '';
    });
    table.style.removeProperty('--tx-off');
    Array.prototype.forEach.call(table.rows || [], function (r) { if (r.cells && r.cells.length === n) rows.push(r); });
    for (i = 0; i < n; i++) if (/^team$/i.test(txText(heads[i]))) { team = i; break; }
    if (team < 0 && n && table.tBodies && table.tBodies[0] && table.tBodies[0].rows[0]) {
      first = table.tBodies[0].rows[0].cells[0];
      if (first && first.tagName === 'TH' && first.getAttribute('scope') === 'row') team = 0;   // a team table whose first column names the teams without a Team header
    }
    if (team < 0) {
      // UI4a: no Team column. A region that scrolls sideways (measured here, with every pin removed above, so the answer does not depend on the pin) pins its first column with
      // the Team-column classes (same sticky, solid background and 40% cap below 900px) plus .tx-pin-lead.
      if (n > 1 && region && region.scrollWidth > region.clientWidth + 1) {
        rows.forEach(function (r) { r.cells[0].classList.add('tx-pin', 'tx-pin-team', 'tx-pin-lead', 'tx-pin-first', 'tx-pin-last'); });
      }
      return;
    }
    if (team > 0) {
      var body = rows.filter(function (r) { return r.parentNode !== table.tHead; });
      if (TX_RANK.test(txText(heads[team - 1])) || (body.length && body.every(function (r) { return TX_SHORT.test(txText(r.cells[team - 1])); }))) rank = team - 1;
    }
    rows.forEach(function (r) {
      var t = r.cells[team], k = rank >= 0 ? r.cells[rank] : null;
      if (k) k.classList.add('tx-pin', 'tx-pin-rank', 'tx-pin-first');
      t.classList.add('tx-pin', 'tx-pin-team', 'tx-pin-last');
      if (!k) t.classList.add('tx-pin-first');
    });
    if (rank >= 0 && table.offsetWidth > 0) {
      // UI6: the rect is in on-screen px but left is a CSS length inside the zoomed shell, so the width is divided by the header's own zoom (currentCSSZoom; 1 when absent, zero or not a number).
      // UX1: the offset is exact, not rounded up: to 0.01 px, so the Team column starts where the rank column ends (the same value in the inline left and in --tx-off).
      z = heads[rank].currentCSSZoom;
      z = typeof z === 'number' && isFinite(z) && z > 0 ? z : 1;
      w = Math.round(heads[rank].getBoundingClientRect().width / z * 100) / 100;
      rows.forEach(function (r) { r.cells[team].style.left = w + 'px'; });
      table.style.setProperty('--tx-off', w + 'px');
    }
  }
  // ---- UI4a: sorting, Reset table, saved sort ----
  // Dropdown sync (design 2): the only per-table knowledge of the component. For each table (by its id, see txTableId): field = the id of the select whose value names the measure, dir = the
  // id of the Direction select (null: none), dflt = the module's own default value of the field select (front-office.js:6: sort 'lineupEfficiencyPct' and descending; draftSort 'pick'),
  // cols = select value -> header text. Leaderboard (League comparison, #foleague): #foSort + #foDirection; "desc" (Highest first) is best first, "asc" is the reversed state. The
  // Points scored and Acquisition utilization columns are inserted by front-office.js (keyCol) while their measure is chosen. Draft & keepers (#fodraft): #foDraftSort only (no direction
  // select), so the reversed state of its columns sorts the rendered rows in place. A header click sets the select(s) and dispatches a bubbling change (front-office.js:267 then renders);
  // a user change of a select is mirrored into the table state first (capture listener); any other column sorts in place and leaves the selects as they are.
  var TX_SYNC = [
    { id: 'foleague:League comparison', field: 'foSort', dir: 'foDirection', dflt: 'lineupEfficiencyPct', cols: {
      lineupEfficiencyPct: 'Lineup efficiency', draftRoundPeerMeanDelta: 'Draft value vs. round peers', recoverablePoints: 'Recoverable', hindsightReversibleLosses: 'Reversible losses',
      scheduleLuckWins: 'Schedule luck', acquisitionUtilizationPct: 'Acquisition utilization', points: 'Points scored' } },
    { id: 'fodraft:Draft and keeper report', field: 'foDraftSort', dir: null, dflt: 'pick', cols: { pick: 'Pick', points: 'Starter pts', delta: 'Draft value vs. round peers' } }
  ];
  // Lowest first besides TX_RANK: pick, week, W<n> (a week's rank column) and a projected rank. Everything else numeric is highest first.
  var TX_LOW = /^(pick|week|w\d+|(w\d+ )?projected rank)$/i;
  var TX_BADGE = '.pv-chip, .wi-note-tag, .noise-tag, .mh-info, [aria-hidden="true"]';   // chips, notes and help buttons are not part of a cell's value
  var txMem = {}, txIdx = new WeakMap(), txTries = {}, txSyncing = false, txRestore = null, txRestoreTries = 0;
  // UI4b: txCfg = the column choices per table id ({hidden, shown, order}, memory copy of the key); txColIdx = default position of each header cell (like txIdx for rows); txInfo = the column
  // model of each table from its last pass (what the Columns menu shows, hints included); txDrag = the header being dragged; txMenu = the open Columns menu; txUid = unique ids.
  var txCfg = {}, txColIdx = new WeakMap(), txInfo = {}, txDrag = null, txMenu = null, txUid = 0;
  // Table id = view id + ':' + name. View id: the page id without "page-" for a .ported-view or .fo-view (scenario, standings, managers, updates, foleague ...), "home" for the Home
  // view, "seeding" for the Seeding matrix and "trends" for the other Trends tables. Name: the region's aria-label, else the table caption, else the summary of the enclosing details,
  // else "table-<n>" (n counts the unnamed tables of the view in page order); a second table with the same id gets " (2)". Whitespace is collapsed, 80 characters at most.
  function txName(s) { return String(s || '').replace(/\s+/g, ' ').trim().slice(0, 80); }
  function txViewId(table) {
    var v = table.closest('.ported-view, .fo-view');
    if (v && v.id) return v.id.replace(/^page-/, '');
    if (table.closest('#home-view')) return 'home';
    if (table.closest('#trends-page')) return table.closest('.odds-heat-scroll') ? 'seeding' : 'trends';
    return 'page';
  }
  function txTableId(table, region, seen) {
    var view = txViewId(table), name = txName(region.getAttribute && region.getAttribute('aria-label')), d, s, id;
    if (!name && table.caption) name = txName(txText(table.caption));
    if (!name) { d = table.closest('details'); s = d && d.querySelector('summary'); if (s) name = txName(txText(s)); }
    if (!name) { seen['#' + view] = (seen['#' + view] || 0) + 1; name = 'table-' + seen['#' + view]; }
    id = view + ':' + name;
    seen[id] = (seen[id] || 0) + 1;
    return seen[id] > 1 ? id + ' (' + seen[id] + ')' : id;
  }
  function txMapFor(id) { return TX_SYNC.filter(function (m) { return m.id === id; })[0] || null; }
  // The saved state of a table, read once into memory: the sort (txMem) and the column choices (txCfg). A malformed part is ignored; a list keeps its strings only.
  function txStrs(a) {
    var out = [];
    if (Array.isArray(a)) a.forEach(function (s) { if (typeof s === 'string' && s !== '' && s.length <= 120 && out.indexOf(s) < 0 && out.length < 80) out.push(s); });
    return out;
  }
  function txLoad(id) {
    var s;
    if (Object.prototype.hasOwnProperty.call(txMem, id)) return;
    s = safeGet(TABLE_PREFIX + id);
    s = s && typeof s === 'object' ? s : {};
    txMem[id] = s.sort && typeof s.sort.col === 'string' && (s.sort.dir === 'best' || s.sort.dir === 'reverse') ? { col: s.sort.col, dir: s.sort.dir } : null;
    txCfg[id] = { hidden: txStrs(s.hidden), shown: txStrs(s.shown), order: txStrs(s.order) };
  }
  function txGet(id) { txLoad(id); return txMem[id]; }
  function txCfgOf(id) { txLoad(id); return txCfg[id]; }
  // Writes the whole state of a table: sort, hidden, shown, order, each only when it is not empty; nothing left means the key is removed.
  function txPersist(id) {
    var s = txGet(id), c = txCfgOf(id), v = {};
    if (s) v.sort = { col: s.col, dir: s.dir };
    ['hidden', 'shown', 'order'].forEach(function (k) { if (c[k].length) v[k] = c[k].slice(); });
    tableSave(id, Object.keys(v).length ? v : null);
  }
  function txSet(id, sort) { txLoad(id); txMem[id] = sort || null; txPersist(id); }
  function txClear(id) { txLoad(id); txMem[id] = null; txCfg[id] = { hidden: [], shown: [], order: [] }; txPersist(id); }
  // A cell's value text: the text without chips, notes and help buttons.
  function txVal(c) {
    var k;
    if (!c.querySelector || !c.querySelector(TX_BADGE)) return txText(c);
    k = c.cloneNode(true);
    Array.prototype.forEach.call(k.querySelectorAll(TX_BADGE), function (n) { n.parentNode.removeChild(n); });
    return txText(k);
  }
  // null = blank ("—", "–", "-", "…", "N/A", empty); {v} = a number; {s} = text. hdr is the header text (a streak and a "weeks" range read differently).
  function txParse(s, hdr) {
    var m, v;
    if (s === '' || /^(—|–|-|…|n\/a)$/i.test(s)) return null;
    s = s.replace(/(\d),(?=\d{3}\b)/g, '$1').replace(/\s*±\s*\d+(?=\s*pp$|$)/, '');   // "52% ± 2" sorts as 52%
    if (/streak/i.test(hdr) && (m = /^([WLT])(\d+)$/.exec(s))) return { v: m[1] === 'W' ? +m[2] : m[1] === 'L' ? -m[2] : 0 };
    if (!/weeks?|window/i.test(hdr) && (m = /^(\d+)\s*[–-]\s*(\d+)(?:\s*[–-]\s*(\d+))?$/.exec(s))) return { v: (+m[1] + (m[3] ? +m[3] / 2 : 0)) * 1000 - +m[2] };   // record: wins + ties/2, then fewer losses
    if ((m = /^[A-F][+−-]?\s+(\d+(?:\.\d+)?)/.exec(s))) return { v: +m[1] };   // a grade: "B 85.95" by the number
    m = /^([<>≈~#↑↓▲▼]|W(?=\d))?\s*([+−-])?\s*(\d+(?:\.\d+)?|\.\d+)\s*(%|pp|pts?|points?|seeds?|wins?|losses|departures)?$/i.exec(s);
    if (!m) return { s: s };
    v = +m[3];
    if (m[2] === '−' || m[2] === '-' || m[1] === '↓' || m[1] === '▼') v = -v;
    if (m[1] === '<') v -= 1e-6; else if (m[1] === '>') v += 1e-6;
    return { v: v };
  }
  // The shared A-Z order of team names (FFFL_ODDS_TRACKER.sortTeamsAZ: case ignored, a leading "The" ignored, then the id), with the same rule here if odds-tracker.js is absent.
  function txAZ(list) {
    var T = globalThis.FFFL_ODDS_TRACKER, key = function (t) { return String(t.name == null ? '' : t.name).trim().toLowerCase().replace(/^the\s+/, ''); };
    if (T && typeof T.sortTeamsAZ === 'function') return T.sortTeamsAZ(list);
    return list.slice().sort(function (a, b) { return key(a).localeCompare(key(b), 'en', { sensitivity: 'base' }) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0); });
  }
  // Column i of the data rows (in default order): {h, kind:'num'|'text', low, vals} with vals null for a blank cell.
  function txCol(heads, i, data) {
    var h = txVal(heads[i]), parsed = data.map(function (r) { return txParse(txVal(r.cells[i]), h); }), num = parsed.some(Boolean) && parsed.every(function (p) { return !p || p.v !== undefined; });
    return { h: h, kind: num ? 'num' : 'text', low: TX_RANK.test(h) || TX_LOW.test(h),
      vals: parsed.map(function (p) { return !p ? null : num ? p.v : p.s !== undefined ? p.s : String(p.v); }) };
  }
  // true when the first (best) state of the column runs upwards (A-Z, lowest first).
  function txBestAsc(col) { return col.kind === 'num' ? col.low : true; }
  // The data rows in the order of a state, blanks last, ties in default order (data is in default order, so the position k is the tie-break).
  function txSorted(col, data, dir) {
    var asc = txBestAsc(col) === (dir === 'best'), live = [], blank = [], by = {}, pad = function (k) { return String(100000 + k); };
    data.forEach(function (r, k) { if (col.vals[k] == null) blank.push(r); else live.push({ r: r, k: k }); });
    if (col.kind === 'num') {
      live.sort(function (a, b) { return (asc ? col.vals[a.k] - col.vals[b.k] : col.vals[b.k] - col.vals[a.k]) || a.k - b.k; });
    } else {
      live.forEach(function (x) { by[pad(asc ? x.k : 99999 - x.k)] = x; });
      live = txAZ(live.map(function (x) { return { name: col.vals[x.k], id: pad(asc ? x.k : 99999 - x.k) }; }));
      if (!asc) live.reverse();
      live = live.map(function (t) { return by[t.id]; });
    }
    return live.map(function (x) { return x.r; }).concat(blank);
  }
  function txSwap(a, b) {
    var pa = a.parentNode, pb = b.parentNode, na = a.nextSibling, nb = b.nextSibling;
    if (na === b) pa.insertBefore(b, a); else if (nb === a) pb.insertBefore(a, b); else { pb.insertBefore(a, nb); pa.insertBefore(b, na); }
  }
  function txButton(th) {
    var b = th.querySelector('.tx-sort'), kids;
    if (b) return b;
    kids = Array.prototype.filter.call(th.childNodes, function (c) {
      return !(c.nodeType === 1 && c.classList.contains('mh-info')) && !(c.nodeType === 3 && !c.textContent.trim());
    });
    b = el('button', 'tx-sort'); b.type = 'button';
    th.insertBefore(b, kids[0] || th.firstChild);
    kids.forEach(function (c) { b.appendChild(c); });
    return b;
  }
  function txVisible(table) { return typeof table.getClientRects === 'function' && table.getClientRects().length > 0; }
  // Dropdown helpers. The selects live in the table's page wrapper (.fo-view); the module re-renders on every change, so a select is found again after each dispatch.
  function txSelect(table, id) { var v = id && table.closest('.fo-view'); return v ? v.querySelector('#' + id) : null; }
  function txDdRead(table, map) {
    var f = txSelect(table, map.field), d = txSelect(table, map.dir);
    return f ? { field: f.value, desc: d ? d.value !== 'asc' : true } : null;
  }
  function txDdSort(map, dd) { return dd && map.cols[dd.field] ? { col: map.cols[dd.field], dir: dd.desc ? 'best' : 'reverse' } : null; }
  // The select values a state asks for: null state = the module's default; a column outside the mapping = null (leave the selects as they are).
  function txProject(map, sort) {
    var f;
    if (!sort) return { field: map.dflt, desc: true };
    for (f in map.cols) if (map.cols[f] === sort.col) return { field: f, desc: map.dir ? sort.dir === 'best' : true };
    return null;
  }
  // Sets the selects to want, one change event each (a bubbling change, as a user's choice). Returns true when at least one event was dispatched.
  // The first change makes the module replace the view's content, so the stale table can no longer reach the second select: the page wrapper (.fo-view, or the document) is
  // resolved once before the first dispatch and each select is looked up again by id inside it. Afterwards both selects are checked: a select that was not dispatched
  // (it was not there yet) and is still off gets one more round; a select that was dispatched is never dispatched twice, so a module that ignores the change costs one event.
  function txPush(table, map, want) {
    var view = table.closest('.fo-view'), changed = false, round, pairs = [[map.field, want.field, false], [map.dir, want.desc ? 'desc' : 'asc', false]];
    function find(id) { return id ? (view ? view.querySelector('#' + id) : $(id)) : null; }
    function off() { return pairs.some(function (p) { var s = !p[2] && find(p[0]); return s && s.value !== p[1]; }); }
    for (round = 0; round < 2 && off(); round++) {
      pairs.forEach(function (p) {
        var sel = p[2] ? null : find(p[0]);
        if (!sel || sel.value === p[1]) return;
        sel.value = p[1];
        if (sel.value !== p[1]) return;   // no such option: give up rather than loop
        p[2] = true;
        txSyncing = true;
        try { sel.dispatchEvent(new Event('change', { bubbles: true })); } finally { txSyncing = false; }
        changed = true;
      });
    }
    return changed;
  }
  // ---- UI4b: columns (order, hiding, empty columns) and the Columns menu ----
  // Column order. The default order is the order the header cells were first seen in (txColIdx; a re-render makes new cells and so a new default). The leading columns up to and including
  // the Team column (a team table), or just the first column (a table without Team), are the pinned ones: they are locked, stay first and cannot move. The saved order (header texts, the
  // movable columns only) is applied by header text; a column that is not in it keeps its slot, so the Leaderboard's inserted Rank-by column stays right after Team. The cells of every
  // row move together, and only when the order is not already right (a settled pass moves nothing). null when the header texts are empty or repeated (a table without a Columns menu).
  function txReorder(head, cur, id) {
    var heads = Array.prototype.slice.call(head.cells), n = heads.length, j = 0, k = 0, def, names, lock, team = -1, first, ord, movable, known, sorted, desired, pos;
    if (n < 2) return null;   // one column (or none): nothing to hide or move, so no menu, no auto-hide and no reordering
    heads.forEach(function (th) { if (txColIdx.has(th)) j = Math.max(j, txColIdx.get(th) + 1); });
    heads.forEach(function (th) { if (!txColIdx.has(th)) txColIdx.set(th, j++); });
    def = heads.slice().sort(function (a, b) { return txColIdx.get(a) - txColIdx.get(b); });
    names = def.map(function (th) { return txVal(th); });
    if (names.some(function (s, i) { return s === '' || names.indexOf(s) !== i; })) return null;
    for (j = 0; j < n; j++) if (/^team$/i.test(names[j])) { team = j; break; }
    if (team < 0 && cur[0]) { first = cur[0].cells[heads.indexOf(def[0])]; if (first && first.tagName === 'TH' && first.getAttribute('scope') === 'row') team = 0; }
    lock = team >= 0 ? team + 1 : (n > 1 ? 1 : 0);
    ord = txCfgOf(id).order;
    movable = def.slice(lock);
    known = movable.filter(function (th) { return ord.indexOf(names[def.indexOf(th)]) >= 0; });
    sorted = known.slice().sort(function (a, b) { return ord.indexOf(names[def.indexOf(a)]) - ord.indexOf(names[def.indexOf(b)]); });
    desired = def.slice(0, lock).concat(movable.map(function (th) { return known.indexOf(th) >= 0 ? sorted[k++] : th; }));
    if (desired.some(function (th, i) { return heads[i] !== th; })) {
      pos = desired.map(function (th) { return heads.indexOf(th); });
      [head].concat(cur).forEach(function (r) {
        var cells = Array.prototype.slice.call(r.cells), i;
        for (i = 0; i < n; i++) if (r.cells[i] !== cells[pos[i]]) r.insertBefore(cells[pos[i]], r.cells[i]);
      });
    }
    return { lock: lock, anchor: team >= 0 ? team : (n > 1 ? 0 : -1), defNames: names.slice(lock), orderDiffers: desired.some(function (th, i) { return def[i] !== th; }) };
  }
  // Auto-hide (decisions 2 and 4). null = keep the column. {value:null} = every body cell is blank ("—", empty: the txParse blanks). {value:'text'} = a text column (not numeric by
  // txParse) whose cells all hold the same text. Needs two or more rows. The caller never asks for a pinned, anchor or actively sorted column.
  function txAuto(data, k, h) {
    var vals, p;
    if (data.length < 2) return null;
    vals = data.map(function (r) { return txVal(r.cells[k]); });
    if (vals.every(function (v) { return txParse(v, h) === null; })) return { value: null };
    if (vals.every(function (v) { return v === vals[0]; }) && (p = txParse(vals[0], h)) && p.s !== undefined) return { value: vals[0] };
    return null;
  }
  // Visibility and the model of a table. A column is hidden by .tx-col-hidden on its th and every td (display:none by CSS, no cell removed): by the user's hidden list, else shown by the
  // user's shown list, else by the auto-hide rule. The anchor column (Team, or the first column of a table without Team) is always visible. txInfo[id] is what the menu
  // shows: per column in the current order its header, whether it is locked/anchor/hidden/auto-hidden, its note text (UX1: the menu hint of an auto-hidden column that the user has not chosen:
  // "No data yet" or "<value> in every row"; UX3: a blank column whose th carries data-blank-note shows that text instead of "No data yet") and whether
  // its arrows can move it. Returns true when order or visibility differ from the default. Movable header cells get draggable.
  function txColumns(id, heads, data, cols, mg, di) {
    var cfg = txCfgOf(id), info = [], differs = mg.orderDiffers, n = heads.length;
    heads.forEach(function (th, k) {
      var h = cols[k].h, locked = k < mg.lock, anchor = k === mg.anchor, auto = !locked && k !== di ? txAuto(data, k, h) : null, userH = cfg.hidden.indexOf(h) >= 0, userS = cfg.shown.indexOf(h) >= 0,
        hid = locked ? false : userH ? true : userS ? false : !!auto;   // a pinned (locked) column is always visible: a saved or automatic "hidden" is ignored for it
      if (!locked && hid !== !!auto) differs = true;
      info.push({ h: h, locked: locked, anchor: anchor, hidden: hid, auto: !!auto, up: !locked && k > mg.lock, down: !locked && k < n - 1,
        note: auto && hid && !userH ? (auto.value === null ? (th.getAttribute('data-blank-note') || 'No data yet') : auto.value + ' in every row') : '' });
      [th].concat(data.map(function (r) { return r.cells[k]; })).forEach(function (c) { if (c.classList.contains('tx-col-hidden') !== hid) c.classList.toggle('tx-col-hidden', hid); });
      if ((th.getAttribute('draggable') === 'true') === locked) { if (locked) th.removeAttribute('draggable'); else th.setAttribute('draggable', 'true'); }
    });
    txInfo[id] = { cols: info, def: mg.defNames };
    return differs;
  }
  // The user's show or hide choice for one column (the checkbox in the Columns menu). A choice equal to what the table does by itself is not stored.
  function txVisSet(id, h, visible) {
    var info = txInfo[id], c = info && info.cols.filter(function (x) { return x.h === h; })[0], cfg = txCfgOf(id);
    if (!c || c.locked) return;
    cfg.hidden = cfg.hidden.filter(function (x) { return x !== h; });
    cfg.shown = cfg.shown.filter(function (x) { return x !== h; });
    if (visible !== !c.auto) (visible ? cfg.shown : cfg.hidden).push(h);
    txPersist(id); txNow();
  }
  // Moves a movable column by one place in the list of movable columns (the menu buttons), or to the place of another one (a drop). Saved as the full order of the movable columns, or as
  // nothing when that is the default order.
  function txSetOrder(id, names) {
    var info = txInfo[id], cfg = txCfgOf(id), same = info && names.length === info.def.length && names.every(function (s, i) { return s === info.def[i]; });
    cfg.order = same ? [] : names;
    txPersist(id); txNow();
  }
  function txMovable(id) { var info = txInfo[id]; return info ? info.cols.filter(function (c) { return !c.locked; }).map(function (c) { return c.h; }) : []; }
  function txMove(id, h, delta) {
    var names = txMovable(id), i = names.indexOf(h), j = i + delta, t;
    if (i < 0 || j < 0 || j >= names.length) return;
    t = names[i]; names[i] = names[j]; names[j] = t;
    txSetOrder(id, names);
  }
  function txMoveTo(id, h, target, after) {
    var names = txMovable(id), i = names.indexOf(h), j;
    if (i < 0 || names.indexOf(target) < 0 || h === target) return;
    names.splice(i, 1);
    j = names.indexOf(target) + (after ? 1 : 0);
    names.splice(j, 0, h);
    txSetOrder(id, names);
  }
  // A full pass now (after a user's choice), which also refreshes an open menu.
  function txNow() { enhanceTables(document); }
  // The Columns menu: a popover (900px and wider; role dialog, aria-modal false, labelled, in the toolbar) or the Phase 3 bottom sheet (openSheet) below 900px. Both are filled by
  // txMenuFill: a checkbox per column (the Team column's is disabled and says why) and ▲ ▼ buttons named "Move <header> up/down", disabled at the ends and for locked columns. The open menu
  // is rebuilt only when the model it shows changes (a signature), and keeps keyboard focus on the same control.
  function txPopEl() {
    var pop = el('div', 'tx-pop'), head = el('div', 'tx-menu-head'), title = el('span', 'tx-menu-title', 'Columns'), close = el('button', 'tx-menu-close', '×'), body = el('div', 'tx-menu-body');
    title.id = 'tx-menu-title-' + (++txUid);
    close.type = 'button'; close.setAttribute('aria-label', 'Close columns menu');
    pop.hidden = true; pop.setAttribute('role', 'dialog'); pop.setAttribute('aria-modal', 'false'); pop.setAttribute('aria-labelledby', title.id);
    add(head, title, close); add(pop, head, body);
    return pop;
  }
  function txMenuSig(id) {
    var info = txInfo[id];
    return JSON.stringify(info ? info.cols.map(function (c) { return [c.h, c.hidden, c.anchor, c.locked, c.up, c.down, c.note]; }) : null);
  }
  function txMenuFill(box, id) {
    var info = txInfo[id], root = el('div', 'tx-menu');
    root.setAttribute('data-tx-for', id);
    add(root, el('p', 'tx-menu-hint', id.slice(id.indexOf(':') + 1) + ': tick a column to show it, use ▲ ▼ to move it. Saved on this device.'));
    info.cols.forEach(function (c) {
      var row = el('div', 'tx-menu-row'), lab = el('label', 'tx-menu-label'), cb = el('input'), note, text;
      cb.type = 'checkbox'; cb.checked = !c.hidden; cb.disabled = c.locked; cb.setAttribute('data-tx-ctl', 'box'); cb.setAttribute('data-tx-col', c.h);
      add(lab, cb, el('span', null, c.h)); add(row, lab);
      [['up', -1, '▲'], ['down', 1, '▼']].forEach(function (d) {
        var b = el('button', 'tx-menu-move', d[2]);
        b.type = 'button'; b.disabled = !c[d[0]]; b.setAttribute('aria-label', 'Move ' + c.h + ' ' + d[0]);
        b.setAttribute('data-tx-ctl', d[0]); b.setAttribute('data-tx-col', c.h); b.setAttribute('data-tx-move', String(d[1]));
        add(row, b);
      });
      // a locked column says why it can't be hidden; UX1: an auto-hidden column the user has not chosen carries its hint here (the only place it is shown); both are tied to the checkbox
      text = c.locked ? (/^team$/i.test(c.h) ? "The Team column can't be hidden: it names the team in every row." : c.anchor ? "The first column can't be hidden: it names the row."
        : "Pinned column: it stays first and can't be hidden.") : c.note;
      if (text) {
        note = el('span', 'tx-menu-note', text);
        note.id = 'tx-menu-note-' + (++txUid); cb.setAttribute('aria-describedby', note.id);
        add(row, note);
      }
      add(root, row);
    });
    box.textContent = '';
    add(box, root);
  }
  function txCtl(box, ctl, col) {
    return Array.prototype.filter.call(box.querySelectorAll('[data-tx-ctl]'), function (x) { return x.getAttribute('data-tx-ctl') === ctl && x.getAttribute('data-tx-col') === col && !x.disabled; })[0] || null;
  }
  function txMenuRefresh(box, id) {
    var sig = txMenuSig(id), a = document.activeElement, ctl = a && box.contains(a) && a.getAttribute ? [a.getAttribute('data-tx-ctl'), a.getAttribute('data-tx-col')] : null, f = null, alt;
    if (box.getAttribute('data-sig') === sig) return;
    txMenuFill(box, id);
    box.setAttribute('data-sig', sig);
    if (ctl && ctl[0]) {
      alt = ctl[0] === 'up' ? 'down' : ctl[0] === 'down' ? 'up' : 'box';
      f = txCtl(box, ctl[0], ctl[1]) || txCtl(box, alt, ctl[1]) || txCtl(box, 'box', ctl[1]);
      if (f) f.focus({ preventScroll: true });
    }
  }
  function txMenuBox(m) {
    if (m.sheet) return sh.opener === m.btn ? sh.list : null;
    var bar = m.btn.closest && m.btn.closest('.tx-bar');
    return bar ? bar.querySelector('.tx-menu-body') : null;
  }
  function txMenuClose(restore) {
    var m = txMenu, bar, pop;
    if (!m) return;
    txMenu = null;
    if (m.sheet) { closeSheet(restore); return; }
    bar = m.btn.closest && m.btn.closest('.tx-bar'); pop = bar && bar.querySelector('.tx-pop');
    if (pop) pop.hidden = true;
    m.btn.setAttribute('aria-expanded', 'false');
    if (restore) m.btn.focus();
  }
  function txMenuOpen(btn) {
    var bar = btn.closest('.tx-bar'), id = bar && bar.getAttribute('data-tx-for'), pop = bar && bar.querySelector('.tx-pop'), narrow = !!(sh.root && window.matchMedia && window.matchMedia('(max-width:899px)').matches), f;
    if (!id || !txInfo[id]) return;
    txMenuClose(false);
    txMenu = { id: id, btn: btn, sheet: narrow };
    if (narrow) {
      openSheet(btn, 'Columns', function (list) { txMenuFill(list, id); list.setAttribute('data-sig', txMenuSig(id)); });
      f = sh.list.querySelector('input:not(:disabled), button:not(:disabled)');   // openSheet focuses the first button, which may be a disabled arrow
      if (f) f.focus();
      return;
    }
    txMenuFill(pop.querySelector('.tx-menu-body'), id);
    pop.querySelector('.tx-menu-body').setAttribute('data-sig', txMenuSig(id));
    pop.hidden = false;
    btn.setAttribute('aria-expanded', 'true');
    f = pop.querySelector('input:not(:disabled)') || pop.querySelector('.tx-menu-close');
    if (f) f.focus();
  }
  function txMenuSync() {
    var m = txMenu, box;
    if (!m) return;
    if (m.sheet ? sh.opener !== m.btn : !(typeof m.btn.isConnected === 'boolean' ? m.btn.isConnected : document.body.contains(m.btn))) { txMenu = null; return; }
    if (!txInfo[m.id]) { txMenuClose(false); return; }
    box = txMenuBox(m);
    if (box) txMenuRefresh(box, m.id);
  }
  // The toolbar above a region: Columns, Reset table and the popover (UX1: no note line or Show button; the hint of an auto-hidden column is in the Columns menu). Everything is created once
  // and later only changed when it differs. The toolbar is hidden when none of its parts shows (a table without a Columns menu that is at its default; the popover is hidden while closed).
  function txBar(region, id, differs, model) {
    var bar = region.previousElementSibling, b, cb;
    if (!bar || !bar.classList || !bar.classList.contains('tx-bar')) {
      bar = el('div', 'tx-bar');
      cb = el('button', 'tx-cols', 'Columns'); cb.type = 'button'; cb.setAttribute('aria-haspopup', 'dialog'); cb.setAttribute('aria-expanded', 'false');
      b = el('button', 'tx-reset', 'Reset table'); b.type = 'button';
      add(bar, cb, b, txPopEl());
      region.parentNode.insertBefore(bar, region);
    }
    if (bar.getAttribute('data-tx-for') !== id) bar.setAttribute('data-tx-for', id);
    cb = bar.querySelector('.tx-cols');
    if (cb && cb.hidden === !!model) cb.hidden = !model;
    b = bar.querySelector('.tx-reset');
    if (b && b.hidden === differs) b.hidden = !differs;
    b = !Array.prototype.some.call(bar.children, function (c) { return !c.hidden; });
    if (bar.hidden !== b) bar.hidden = b;
  }
  // Long text (design 5): a column whose median cell text is longer than TX_LONG characters is prose (Grade basis, evidence, notes). Its cells and header get .tx-long, which the CSS lets
  // wrap within 24-36ch instead of running on one line (front-office.css and .simple-table set white-space:nowrap on every cell). Grade marks (.fo-grade) count as short, whatever
  // their disclosure text says. The class is only set or cleared when it differs, so a settled table is not touched.
  var TX_LONG = 40;
  function txLong(heads, data) {
    heads.forEach(function (th, k) {
      var lens = [], med, long;
      data.forEach(function (r) {
        var c = r.cells[k], t = c.textContent.trim();
        if (t !== '' && !/^(—|–|-)$/.test(t)) lens.push(c.querySelector('.fo-grade') ? 0 : t.length);
      });
      lens.sort(function (a, b) { return a - b; });
      med = lens.length ? lens[Math.floor(lens.length / 2)] : 0;
      long = med > TX_LONG;
      [th].concat(data.map(function (r) { return r.cells[k]; })).forEach(function (c) { if (c.classList.contains('tx-long') !== long) c.classList.toggle('tx-long', long); });
    });
  }
  // Focus row (O1, design 7): the focus team's display name (the Team select's team list: st.standings, else the selected option of #team-focus).
  function txFocusName() {
    var t = typeof st !== 'undefined' && typeof ui !== 'undefined' && st.standings && ui.team != null ? st.standings.byId[ui.team] : null, sel, o;
    if (t && t.name) return t.name;
    sel = $('team-focus'); o = sel && sel.selectedOptions && sel.selectedOptions[0];
    return o && !sel.disabled ? o.textContent : '';
  }
  // Names compare without case, spaces beyond one, a trailing "(focus)" or chip text (chips are dropped by txVal), so Seeding's CSS-uppercased names match as well.
  function txNorm(s) { return String(s || '').replace(/\s+/g, ' ').replace(/\s*\(focus\)$/i, '').trim().toLowerCase(); }
  // Where a table has a Team column (header "Team", else a row-header first column) and no row is marked focused or watched by its renderer, the focus team's row gets .tx-focus (the
  // CSS gives it the look of tr.focused, pinned cell included). A table with its own marks is left alone and loses a mark the helper set before. It follows the Team focus: txSchedule
  // runs on the #team-focus change event and after every render.
  function txFocus(heads, data) {
    var team = -1, i, name = txNorm(txFocusName()), own = false;
    for (i = 0; i < heads.length; i++) if (/^team$/i.test(txText(heads[i]))) { team = i; break; }
    if (team < 0 && data[0] && data[0].cells[0].tagName === 'TH' && data[0].cells[0].getAttribute('scope') === 'row') team = 0;
    if (team < 0) return;
    data.forEach(function (r) { if (r.classList.contains('focused') || r.classList.contains('watched')) own = true; });
    data.forEach(function (r) {
      var on = !own && name !== '' && txNorm(txVal(r.cells[team])) === name;
      if (r.classList.contains('tx-focus') !== on) r.classList.toggle('tx-focus', on);
    });
  }
  // One table of a region: header buttons, aria-sort, the saved or chosen sort, the toolbar. Skipped for anything that is not a real DOM table.
  function txSort(table, region, seen) {
    var head = table.tHead && table.tHead.rows && table.tHead.rows[0], heads, id, st, eff = null, map, dd = null, rows = [], data, cur, deco = [], cols = [], ci = -1, di = -1, ds, local, want, ps, desired, i, j, n, col, mg, differs;
    if (typeof table.closest !== 'function' || !head || !table.tBodies) return;
    heads = Array.prototype.slice.call(head.cells); n = heads.length;
    if (!n || heads.some(function (h) { return h.colSpan > 1; })) return;
    id = txTableId(table, region, seen);
    if (table.getAttribute('data-tx-id') !== id) table.setAttribute('data-tx-id', id);
    Array.prototype.forEach.call(table.tBodies, function (b) { Array.prototype.forEach.call(b.rows, function (r) { rows.push(r); }); });
    j = 0;
    rows.forEach(function (r) { if (txIdx.has(r)) j = Math.max(j, txIdx.get(r) + 1); });
    rows.forEach(function (r) { if (!txIdx.has(r)) txIdx.set(r, j++); });
    cur = rows.filter(function (r) { return r.cells.length === n; });
    rows.forEach(function (r) { if (r.cells.length !== n) deco.push(r); });
    data = cur.slice().sort(function (a, b) { return txIdx.get(a) - txIdx.get(b); });
    mg = txReorder(head, cur, id);   // UI4b: the saved column order, applied before anything reads a column by its place
    heads = Array.prototype.slice.call(head.cells);
    heads.forEach(function (th, k) {
      var ok = data.some(function (r) { return r.cells[k].textContent.trim() !== ''; }), h = txVal(th);
      if (ok) txButton(th);
      cols[k] = { h: h, ok: ok };
    });
    txLong(heads, data);
    txFocus(heads, data);
    st = txGet(id);
    if (st) for (i = 0; i < n; i++) if (cols[i].ok && cols[i].h === st.col) { ci = i; eff = st; break; }   // a saved column that no longer exists is ignored
    map = txMapFor(id);
    if (map) dd = txDdRead(table, map);
    // A saved measure whose column exists only while it is selected (Points scored, Acquisition utilization) is pushed to the selects although its column is not rendered yet;
    // the pass after the module's render then finds the column and shows its arrow.
    ps = eff || (map && st && txProject(map, st) ? st : null);
    if (map && ps && (txTries[id] || 0) < 3 && txVisible(table) && (want = txProject(map, ps)) && txPush(table, map, want)) {
      txTries[id] = (txTries[id] || 0) + 1;   // the module has re-rendered: the next pass finishes this table
      txSchedule();
      return;
    }
    if (!(map && ps && (txTries[id] || 0) >= 3)) txTries[id] = 0;
    local = !!eff && !(map && txProject(map, eff) && (map.dir || eff.dir === 'best'));
    ds = eff || (map ? txDdSort(map, dd) : null);
    if (ds) for (i = 0; i < n; i++) if (cols[i].ok && cols[i].h === ds.col) { di = i; break; }
    heads.forEach(function (th, k) {
      var asc, v;
      if (k === di) {
        col = txCol(heads, k, data);
        asc = txBestAsc(col) === (ds.dir === 'best');
        v = asc ? 'ascending' : 'descending';
        if (th.getAttribute('aria-sort') !== v) th.setAttribute('aria-sort', v);
      } else if (th.hasAttribute('aria-sort')) th.removeAttribute('aria-sort');
    });
    desired = local ? txSorted(txCol(heads, ci, data), data, eff.dir) : data;
    for (i = 0; i < cur.length; i++) {
      if (cur[i] === desired[i]) continue;
      j = cur.indexOf(desired[i], i);
      txSwap(cur[i], cur[j]);
      cur[j] = cur[i]; cur[i] = desired[i];
    }
    deco.forEach(function (r) { if (r.hidden !== local) r.hidden = local; });
    if (table.classList.contains('tx-sorted') !== local) table.classList.toggle('tx-sorted', local);
    differs = !!eff;
    if (mg) differs = txColumns(id, heads, data, cols, mg, di) || differs; else txInfo[id] = null;
    txBar(region, id, differs, mg ? txInfo[id] : null);
  }
  // A header click: the next state of the cycle (none -> best -> reverse -> default), saved, pushed to the dropdowns of a mapped table; the pass does the rest.
  function txClick(btn) {
    var th = btn.closest('th'), table = th && th.closest('table'), id = table && table.getAttribute('data-tx-id'), col, cur, map, dd, next;
    if (!id) return;
    col = txVal(th); cur = txGet(id); map = txMapFor(id);
    if (cur && cur.col !== col) cur = null;
    if (!cur && !txGet(id) && map) { dd = txDdSort(map, txDdRead(table, map)); if (dd && dd.col === col) cur = dd; }   // the shown dropdown order counts as the current state
    next = !cur ? { col: col, dir: 'best' } : cur.dir === 'best' ? { col: col, dir: 'reverse' } : null;
    txSet(id, next); txTries[id] = 0;
    txRestore = { id: id, col: col }; txRestoreTries = 0;
    if (map && txProject(map, next)) txPush(table, map, txProject(map, next));
    txSchedule();
  }
  function txResetTable(btn) {
    var bar = btn.closest('.tx-bar'), region = bar && bar.nextElementSibling, table = region && region.querySelector('table'), id = bar && bar.getAttribute('data-tx-for'), map = id && txMapFor(id);
    if (!id) return;
    txClear(id); txTries[id] = 0;   // sort, hidden, shown and order: the pass puts the columns and rows back
    if (map && table) txPush(table, map, txProject(map, null));
    txSchedule();
  }
  // Data & Settings: "Reset all tables" clears every fffl-table-v1: key and resets the open tables (sort, columns and order by the next pass; the dropdowns of the two synced tables here).
  function txResetAll() {
    tableClearAll(); txMem = {}; txCfg = {}; txTries = {};
    Array.prototype.forEach.call(document.querySelectorAll('.tx-bar'), function (bar) {
      var region = bar.nextElementSibling, table = region && region.querySelector('table'), map = txMapFor(bar.getAttribute('data-tx-for'));
      if (map && table) txPush(table, map, txProject(map, null));
    });
    txSchedule();
  }
  function txAllBar() {
    var page = $('page-updates'), u = $('updates'), bar, b;
    if (!page || !u || page.querySelector('.tx-all-bar')) return;
    bar = el('div', 'tx-all-bar'); b = el('button', 'tx-reset-all', 'Reset all tables'); b.type = 'button';
    add(bar, b, el('span', 'pv-small', 'Restores the default order of every table and clears the saved table settings.'));
    page.insertBefore(bar, u);
  }
  // After a pass: the Reset all control, and keyboard focus back on the header button that was pressed when a re-render replaced it.
  function txFinish() {
    var found = null;
    if (typeof document.getElementById !== 'function') return;
    txAllBar();
    txMenuSync();
    if (!txRestore) return;
    Array.prototype.forEach.call(document.querySelectorAll('table[data-tx-id]'), function (t) {
      if (found || t.getAttribute('data-tx-id') !== txRestore.id) return;
      Array.prototype.forEach.call(t.querySelectorAll('.tx-sort'), function (b) { if (!found && txVal(b.parentNode) === txRestore.col) found = b; });
    });
    if (found && (!document.activeElement || document.activeElement === document.body)) found.focus({ preventScroll: true });
    if (found || ++txRestoreTries > 3) txRestore = null;
  }
  function enhanceTables(root) {
    var host = root || document, seen = {};
    if (!host || typeof host.querySelectorAll !== 'function') return;
    Array.prototype.forEach.call(host.querySelectorAll(TX_REGIONS), function (region) {
      if (!region.classList || typeof region.querySelectorAll !== 'function') return;
      region.classList.add('tx-scroll');
      Array.prototype.forEach.call(region.querySelectorAll('table'), function (t) { txSort(t, region, seen); txPin(t, region); });
      txState(region);
    });
    txFinish();
  }
  function txSchedule() {
    if (txQueued) return;
    txQueued = true;
    var run = function () { txQueued = false; enhanceTables(document); };
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(run); else setTimeout(run, 0);
  }
  function wireTables() {
    if (typeof MutationObserver === 'function') {
      ['home-view', 'ported-page', 'fo-page', 'trends-page'].forEach(function (id) {
        var host = $(id);
        if (host) new MutationObserver(txSchedule).observe(host, { childList: true, subtree: true });
      });
    }
    window.addEventListener('resize', txSchedule);
    window.addEventListener('load', txSchedule);
    // UI4a: header buttons, Reset table and Reset all tables (delegated, so a re-render needs no new listener).
    document.addEventListener('click', function (e) {
      var t = e.target, ok = t && typeof t.closest === 'function', b = ok ? t.closest('.tx-sort, .tx-reset, .tx-reset-all, .tx-cols, .tx-menu-move, .tx-menu-close') : null, root;
      if (txMenu && !txMenu.sheet && ok && !t.closest('.tx-pop') && !(b && b.classList.contains('tx-cols'))) txMenuClose(false);   // a click outside the popover closes it
      if (!b) return;
      if (b.classList.contains('tx-sort')) txClick(b);
      else if (b.classList.contains('tx-reset')) txResetTable(b);
      else if (b.classList.contains('tx-reset-all')) txResetAll();
      else if (b.classList.contains('tx-cols')) { if (txMenu && txMenu.btn === b && !txMenu.sheet) txMenuClose(true); else txMenuOpen(b); }
      else if (b.classList.contains('tx-menu-close')) txMenuClose(true);
      else if (b.classList.contains('tx-menu-move')) { root = b.closest('.tx-menu'); if (root) txMove(root.getAttribute('data-tx-for'), b.getAttribute('data-tx-col'), +b.getAttribute('data-tx-move')); }
    });
    // UI4b: the Columns menu's checkboxes, Escape for the popover, and dragging a movable header onto another one (HTML5 drag and drop, pointer only; the menu buttons are the keyboard and
    // touch path). A drop on the left half of a header puts the column before it, on the right half after it.
    document.addEventListener('change', function (e) {
      var t = e.target, root = t && t.getAttribute && t.getAttribute('data-tx-ctl') === 'box' && typeof t.closest === 'function' ? t.closest('.tx-menu') : null;
      if (root) txVisSet(root.getAttribute('data-tx-for'), t.getAttribute('data-tx-col'), t.checked);
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && txMenu && !txMenu.sheet) { e.preventDefault(); txMenuClose(true); }
    });
    function dragTh(e) {
      var th = e.target && typeof e.target.closest === 'function' ? e.target.closest('th[draggable]') : null, table = th && th.closest('table');
      return th && table && table.getAttribute('data-tx-id') ? { th: th, id: table.getAttribute('data-tx-id') } : null;
    }
    document.addEventListener('dragstart', function (e) {
      var d = dragTh(e);
      if (!d) return;
      txDrag = { id: d.id, col: txVal(d.th) };
      if (e.dataTransfer) { e.dataTransfer.effectAllowed = 'move'; try { e.dataTransfer.setData('text/plain', txDrag.col); } catch (x) { /* some browsers refuse */ } }
    });
    document.addEventListener('dragover', function (e) {
      var d = txDrag && dragTh(e);
      if (!d || d.id !== txDrag.id) return;
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
    });
    document.addEventListener('drop', function (e) {
      var d = txDrag && dragTh(e), r;
      if (!d || d.id !== txDrag.id) return;
      e.preventDefault();
      r = d.th.getBoundingClientRect();
      txMoveTo(d.id, txDrag.col, txVal(d.th), e.clientX > r.left + r.width / 2);
      txDrag = null;
    });
    document.addEventListener('dragend', function () { txDrag = null; });
    // A Team focus change re-marks the focus rows of tables the change does not re-render (Seeding, Trends); this runs after the Team select's own handler (changeTeam) has set ui.team.
    document.addEventListener('change', function (e) { if (e.target && e.target.id === 'team-focus') txSchedule(); });
    // A user's choice in one of the synced dropdowns becomes the state of its table (capture: before front-office.js re-renders); the helper's own changes are skipped.
    document.addEventListener('change', function (e) {
      var t = e.target, m = t && !txSyncing && t.id && typeof t.closest === 'function' ? TX_SYNC.filter(function (x) { return x.field === t.id || x.dir === t.id; })[0] : null, v, f, d, ds;
      if (!m) return;
      v = t.closest('.fo-view'); f = v && v.querySelector('#' + m.field); d = v && m.dir ? v.querySelector('#' + m.dir) : null;
      if (!f) return;
      ds = txDdSort(m, { field: f.value, desc: d ? d.value !== 'asc' : true });
      txSet(m.id, ds && !(f.value === m.dflt && (!d || d.value === 'desc')) ? ds : null);
      txTries[m.id] = 0;
      txSchedule();
    }, true);
    document.addEventListener('scroll', function (e) {
      var t = e.target;
      if (t && t.classList && t.classList.contains('tx-scroll')) txState(t);
    }, true);
    if (document.fonts && document.fonts.ready && document.fonts.ready.then) document.fonts.ready.then(txSchedule);
    txSchedule();
  }

  function init() {
    globalThis.FFFL_LOAD_FRONT_OFFICE = loadFo;   // UI9a: front-office.js and hybrid-managers.js (via mountManagers) read Front Office data through this; each call resolves to its own parsed copy
    wireDisplay();
    wireDetails();
    wireHelp();
    wireTabs();
    wireViews();
    wireNav();
    wireRefresh();
    wireMetricClasses();
    wirePhone();
    wireTables();
    trendsMessage('Loading the published snapshot…');
    showView(viewFromHash());
    var mine = safeGet(PREFS_KEY) || {}, orig = safeGet(ORIGINAL_PREFS_KEY) || {};
    ui.size = validSize(mine.size) || 100;   // UI6: a stored size that is not "auto" or 90 to 200 in steps of 10 is ignored
    setWidth(validWidth(mine.width) || validWidth(orig.width) || 'wide', false);
    mountPostseason();   // FFFL-PS3: once, here; the module needs no snapshot
    ui.loading = true;
    renderPhase();
    load().then(function () {
      ui.loading = false;
      renderFreshness();
      if (!st.season) {
        var sel = $('team-focus'), o = el('option', null, 'Unavailable');
        sel.textContent = ''; add(sel, o); sel.disabled = true;
        renderTeamButton();
      } else {
        var ids = st.season.teams.map(function (t) { return t.id; });
        // The original's saved focus wins over this page's own copy: the original may have changed it since (changeTeam keeps both in step).
        // Order: the original's saved focus, this page's own saved team, 'dak' (the original's default, app.js:3-4), then the first team.
        var S0 = globalThis.FFFL_HYBRID_SCENARIO;
        ui.team = S0 && S0.defaultFocus ? S0.defaultFocus(ids, orig.focus, mine.team)
          : ids.indexOf(orig.focus) >= 0 ? orig.focus : ids.indexOf(mine.team) >= 0 ? mine.team : ids.indexOf('dak') >= 0 ? 'dak' : ids[0];
        ui.suggested = suggestPhase(st.season);
        ui.userPhase = !!(mine.phase && PHASES[mine.phase]);
        ui.phase = ui.userPhase ? mine.phase : ui.suggested[0];
        setupTeams();
      }
      renderPhase();
      mountTrends();
      mountFront();   // before the ported views: their first render calls afterTeamRender
      mountPorted();
      mountLeague();
      mountManagers();
      mountPlayout();
      mountImpact();
      mountData();
      if (postseason) postseason.focusChanged(ui.team);   // FFFL-PS3: the selected team is known now
    }).catch(function () { ui.loading = false; renderFreshness(); renderTeamButton(); renderPhase(); mountTrends(); mountFront(); mountPorted(); mountLeague(); mountManagers(); mountPlayout(); mountImpact(); mountData(); });
  }
  init();

  // The manual checks below are historical. Since FFFL-UI10b, classic.html is a redirect to index.html, so steps that open or compare the original app no longer apply.
  /* Manual regression checks (FFFL-01 round 2). Run in a real browser; the FFFL-03a Node test covers only What-If and the team logic.
     1. Odds 100%: serve app/ with `python -m http.server`, open index.html, Playoff Race tab.
        The Playoff race card (UI7a; was Quick odds) shows "100%" (not ">99.9%") for any team with 20000/20000 in the latest data/odds-history.json poll.
     2. Bad snapshot: in a scratch copy of app/ (never the repo), edit data/season-2026.json so weeks[0] is {"week":1}.
        Reload. Badge reads "Bundled offline copy" and Home renders from data/embedded.js. Also break embedded.js's
        weeks the same way: the page shows "Data unavailable" and no "Live published data" badge and no script error.
     3. Saved team: in DevTools remove fffl-portal-v1, set localStorage "fffl-hybrid-preview-v1" to {"team":"dak","width":"wide","phase":null},
        throttle the network to Slow 3G, reload, and click Standard while "Loading" shows. After load the stored team
        is still "dak" and the Team focus select shows Dakstreet Boys. During loading the panel says "Loading", never "Data unavailable".
        (When fffl-portal-v1 holds a valid focus, that team wins over this page's own saved team; see FFFL-03a check 9.)
     4. No data: from file:// with data/embedded.js renamed in a scratch copy, the Team focus select reads "Unavailable", not "Loading teams…".
     5. Keyboard focus: choose Offseason & Draft (default is Playoff Race), Tab to "Use suggested phase" and press Enter.
        Focus lands on the Playoff Race tab (visible focus ring) rather than the page body.
     6. Focus ring: Tab to "Playoff picture" and "What-If" in the hero card; the full 2px outline is visible
        on every side, including at 390 px width where the buttons touch the card edge. */

  /* Manual regression checks (FFFL-02: Playoff Trends and Expand chart). Real browser, no test files. B2/B3/B4/B6 need data over HTTP:
     run `python -m http.server` in app/ and use one origin (for example http://localhost:8000/) for every step below.
     From file:// the tracker shows its own "History unavailable" state; that is expected and only steps 1 and 8 apply.
     1. Routing (B2): open index.html. Home shows, the nav item Home has aria-current. Click Playoff Trends: the address ends
        in #trends, Trends shows, Home's phase tabs and cards are hidden, Playoff Trends has aria-current. Use the phase tabs on Home
        first, then go to Trends and Back: the phase you chose is kept. Open index.html#trends directly: Trends shows after loading.
        Tab from the page top to the skip link: it says "Skip to Playoff Trends content" on Trends and moves focus there, hash unchanged.
        The links "Open Playoff Trends in the original app" (classic.html#odds) and "Seeding & team outlooks in the original app"
        (classic.html#seeding) are visible and open the original views.
     2. Trends content (B2): metric menu, the six range presets, Chart settings & custom range (From/To, Apply, Pan, overview navigator),
        Follow live, dragging across the plot to zoom, the Inspect poll slider (mouse, then arrow keys, Home, End), the Selected poll table,
        orange model/week transition lines, gaps for missing values, the "Recovered December 3 live-preview history" panel labeled as
        separate from published odds. Numbers and labels match classic.html#odds at the same poll, teams, metric and range.
     3. Expand chart (B3): the button above the chart reads "Expand chart" (never "Fullscreen"). Click it: an in-page dialog opens at
        about 94% of the window width and 92% of its height with a visible margin and backdrop around it (not edge to edge); the browser does
        not enter native fullscreen. It shows the metric heading, the graph and the Selected poll table. The dialog's accessible name
        is "Expand chart" and its button now reads "Close".
     4. Close and focus (B3): note the teams, metric, range and selected poll, then change the poll with the slider inside the dialog.
        Click Close: the dialog closes and keyboard focus is on the "Expand chart" button (visible ring). Reopen, press Escape: same result.
        Teams, metric, range and the selected poll are unchanged by open and close; Follow live and custom range keep their state.
        With the dialog open, use Back (or edit the hash to #home): the dialog closes and Home shows.
     5. Original app unchanged (B3): open classic.html#odds from the same server. Its button reads "Fullscreen". Click it: the browser enters
        native fullscreen (the dialog is only a fallback when the browser refuses), and "Exit fullscreen" leaves it. Its labels match FFFL-01.
     6. Preferences (B4): choose different teams, a metric, a range (preset and custom) and select a poll in the original classic.html#odds.
        Open index.html#trends in the same browser profile and origin: the same teams, metric, range and poll are selected.
        Change them in the preview, return to classic.html#odds and reload: the original shows the preview's choices.
        DevTools > Application > Local Storage shows one fffl-trends-2026 key (no second Trends key); fffl-hybrid-preview-v1 holds only
        Home's team, width and phase. (FFFL-03a: fffl-portal-v1 is still not created by merely opening the preview; it changes only when you
        change team, and then only its `focus` field.)
     7. Home unchanged: switch back to Home. Panels, fonts, spacing and links look as they did in FFFL-01 (front-office.css loads on this page
        but Home must not shift). Since FFFL-03a the Home links to Playoff Trends, What-If and the team views open this page's own views;
        every other Home link still opens the original app by its own #route.
     8. Keyboard and widths (B6): at 390, 768, 1280 and 1600 px wide, with no horizontal scroll of the page (chart and table scroll areas may scroll):
        Tab through the nav, Trends links, every Trends control (menus, presets, buttons, checkboxes, date fields, sliders, the Inspect poll
        slider, disclosures) and the dialog; each shows a visible focus indicator, including the thumb of the Inspect poll slider.
        Open Expand chart at each width: the dialog fits the window with the graph and Selected poll visible by scrolling inside the dialog,
        Close and Escape both work. Repeat in Standard and Wide page width. */

  /* Manual regression checks (FFFL-03a: What-If and team paths; acceptance C3-C6). Real browser, one origin over HTTP (`python -m http.server`
     in app/; open index.html and classic.html from the same origin). Node: `node scripts/test-hybrid-scenario.mjs` from app/ covers C2.
     1. Routes (C5): index.html#scenario, #team, #schedule, #rooting each open the matching view with a "Open ... in the original app"
        link to classic.html#<same id> (visible, and it opens the original view). #odds opens Playoff Trends, #home and an unknown id such as #nothing open
        Home with no error. What-If and Teams in the nav have aria-current on their views. Home's links "What-If", "What-If",
        "Playoff Trends", "Schedule & paths", "Team outlook" and "Rooting guide" open this page's views; "Playoff picture",
        Front Office, Standings and Power rankings still open classic.html. The original (classic.html#scenario, #team, #odds) behaves as before.
     2. Baseline timing (decision 1): open index.html (Home). No 20,000-run forecast starts (the page stays responsive, no "Computing" text).
        Open #scenario or #team: "Computing the baseline forecast (20,000 modeled seasons)…" shows briefly, then the view renders; opening the other
        views afterwards is instant.
     3. What-If parity (C3): on classic.html#scenario and index.html#scenario, with the same team focus, make the same picks (click, then
        import the same file) for: no picks, a forced upset, an exact tie (Exact scores / tie > Lock tie), exact scores (Apply scores), opposite
        picks in two games, Pick all model favorites, and a cleared week. Compare the bracket, standings order and records, the seed-change
        arrows, the Odds column, the Follow a team watch (projected place, final record, playoff odds) and the status line. Picks survive the week tabs
        and All weeks; Locked picks only, Clear visible week (Clear all visible weeks on All weeks), Reset all behave the same. Export from one build
        and import in the other: same result. A file for another snapshot, with an unknown key, or with an invalid override is rejected in both
        (the preview shows "Import rejected: ..." under the header instead of an alert) and the picks do not change. From file:// the odds
        come from the 5,000-run main-thread forecast ("Conditional odds · 5,000 simulations"); over HTTP they come from the worker (10,000).
     4. Team views (C4): for three teams (a clinched or near-clinched team, a bubble team, and an eliminated or under-75 % team that shows the
        spoiler watch) compare #team (seed map), #schedule (If WIN / If LOSS, Pivotal, mean finish swing) and #rooting (rooting rows in order,
        spoiler watch rows) with classic.html#team, #schedule, #rooting: every value and label. Choosing a team on any page (Team focus, the Follow a
        team select, a team name button) changes the focus everywhere in the preview.
     5. Shared focus (C5): choose a team in the preview, open classic.html and reload: it is the original's focus. Choose another in the original,
        reload the preview: the preview shows it. DevTools > Local Storage: fffl-portal-v1 keeps its width and favorites unchanged
        (only `focus` changed); the preview wrote fffl-hybrid-preview-v1 and no other key.
     6. Keyboard (C6): Tab reaches every What-If control (Reset all, Export, Import, week tabs, tools, each team button, x, Exact scores, the
        score fields, Apply scores, Lock tie, Follow a team, Full standings) and the team-view buttons, each with a visible focus ring. After
        a pick, Clear, Lock tie, Apply scores or a week tab, focus stays on the same control (or on the matchup's first team button after x clears
        a pick). The status line is announced politely.
     7. Widths (C6): at 390, 768, 1280 and 1600 px in Standard and Wide: no horizontal page scroll; at 390 px the Follow-a-team bar stays at the top
        while scrolling the games, and Full standings / Show picks swaps the games and the live picture.
     8. Home and Trends (C6): same as FFFL-01 and FFFL-02 checks above; Home's next-game starter totals come from ESPN's current starters.
     9. Focus precedence: with fffl-portal-v1 {"focus":"got"} and fffl-hybrid-preview-v1 {"team":"dak",...}, reload: the Team focus is got.
        With both keys removed (fresh profile) the Team focus is Dakstreet Boys (dak), as in the original app, not the first team in the list.
     10. Focus after a team-name button (correction round): on #rooting or #schedule, Tab to a team-name button and press Enter. The page moves to
        Team outlook for that team and keyboard focus is on the page container (it is not lost to the page body: pressing Tab next goes to the
        Team outlook / Schedule & paths / Rooting guide links, and a screen reader starts at the Team outlook content).
     11. Status announcements (correction round): on #scenario with a screen reader or the DevTools accessibility tree, pick a game, then change
        the Follow a team select or press Full standings: the status line is announced when its text changes (Updating conditional playoff odds...,
        Conditional odds ...) and is not announced again when a re-render leaves the text the same.
     12. Score field escaping (correction round): export a scenario, edit the file so one override is {"winner":"<team id>","a":"x\" autofocus onfocus=\"alert(1)"},
        import it. It is accepted (the original accepts it too). Open Exact scores / tie on that game: the field is empty or shows the text
        harmlessly, no alert appears and DevTools shows no extra attributes on the input. */

  /* Manual regression checks (FFFL-03b: Playoff picture, Standings, Power rankings, Results; acceptance D3-D6). Real browser, one origin over HTTP
     (`python -m http.server` in app/; open index.html and classic.html from the same origin). Node: `node scripts/test-hybrid-league.mjs`
     from app/ covers D2 (values, wording, the half-even score, the weekly comparison with the pinned data/history/week-12.json, one shared baseline).
     Comparison rule: compare BOTH the rendered text (element.innerText, which applies text-transform and line breaks) and element.textContent of
     each view in classic.html#<id> and index.html#<id>, WITHOUT normalizing whitespace or casing, and state in the registered file which of
     the two was compared. The only expected differences are the ones named here: exclusions, additions, the hidden table captions (visually hidden,
     so they appear in textContent and in innerText) and the 03a items listed in check 7.
     1. Values (D3), per view with the same team focus. #overview: Projected playoff picture (seed / place, team, Division chip on seeds 1 and 2 only,
        current record, chance of this seed, playoffs, ESPN column; "—" when a team has no ESPN odds, otherwise the number with %, NOT clamped), the cut
        line above seed 8, "Expected-score standings & records" (open the disclosure), Projected first round (1 bye, 2 v 7, 3 v 6, 4 v 5) and Upcoming
        matchup watch (each week, both win probabilities and the bar). The original shows exactly these three panels on #overview; Current standings is
        on #standings. #standings: seed today, team, record, PF, PA, cut line, the subtitle. #rankings: every column including the previous-week column
        (W12), trend arrows, record, all-play, SOR surplus with sign, PF, score (one decimal) and projected rank; Ranking history (last four weeks,
        movement); Weekly snapshot comparison; How the ranking works. #results: open every week in the selector, finalized and future: labels,
        "· final", the default (the completed week), scores or "—" per game.
     2. Weekly snapshot comparison (D3): the table matches the original (W12 record, W13 record, PF added, ESPN odds then and now, Odds Δ) and ends
        with the snapshot's first source note. With data/history/week-12.json unreachable in BOTH builds (rename it in a scratch copy of app/, never
        the repo) both show "Previous-week archive unavailable. Ranking trends above still use completed game history." Before the fetch finishes both
        show "Loading previous-week archive…".
     3. Excluded and added content (D3, stated differences). Excluded: the Front Office manager-grade table under Standings (original) and the
        "Overall outcome grade" card on Team outlook and Home (choice B, FFFL-04). Replaced by the visible link "Leaderboard" (was "Manager grades: Front Office >
        Leaderboard" under the Standings table, which opens classic.html#foleague. Added: the line "Not played yet" above the games of every week after the
        completed week on #results (no projected scores). Also added for accessibility, with no visible text change: a hidden caption on every table,
        column-header scopes, and text names for the trend arrows ("up 2") and matchup bars ("Win probability: ...").
     4. Routes and links (D4): index.html#overview, #standings, #rankings and #results each open their view with an h1 and a visible "Open ...
        in the original app" link to classic.html#<same id> plus "Back to Home". An unknown id such as #nothing opens Home. The nav items Playoff picture,
        Standings, Power rankings and Results open the preview views and carry aria-current on them; Home's "Playoff picture", "Playoff
        picture", "Standings", "Power rankings" and "Open Standings" links open the preview; Seeding, Live impact and Front Office (Data & Settings, #updates, is a preview view since FFFL-03d)
        still open classic.html. The League sub-navigation (Standings, Power rankings, Results) shows on those three pages and the Playoffs sub-navigation
        (Playoff picture and Playoff Trends here; Seeding and Live impact in the original) on the Playoff picture, each with aria-current on the active
        link. Playoff Trends itself shows no new element. A team-name button on any new view sets the team focus (Team focus select, classic.html after a
        reload) and opens #team, with keyboard focus on the page container. DevTools > Local Storage: no new key or field; the selected Results week is
        not stored (reload: back to the completed week). The original (classic.html#overview, #standings, #rankings, #results, #scenario) behaves as before.
     5. Baseline timing (D5): open index.html (Home), #standings, #rankings and #results: no "Computing the baseline forecast (20,000 modeled
        seasons)…" text and the page stays responsive. Open #overview, #scenario or a team view first: the message shows briefly, then the view renders;
        the other two of these three are then instant (reload and try each of the three as the first one).
     6. Widths and keyboard (D6): at 390, 768, 1280 and 1600 px in Standard and Wide: no horizontal page scroll; the wide tables scroll inside their
        region (the region takes a visible focus ring from the keyboard and can be scrolled with the arrow keys). Tab reaches the Results week select, every
        team button, the disclosure summary, the sub-navigation and the table regions, each with a visible focus ring.
     7. No normalization needed (R1, D6): on #team, #schedule and #rooting compare text with normalization OFF. The Pivotal chip reads "Pivotal"
        (not "PIVOTAL": .pv-chip no longer sets text-transform and the original .chip has none), the metric label is an inline span under its
        number as in the original .metric span, the panel title is block-level like the original h2 (it was inline-block, which put a bare-text
        empty state beside the title and joined the two in innerText), and the empty states ("Regular season complete.", "No remaining games.") are bare text nodes
        under the title (as app.js:49), not paragraphs. Known remaining differences, all from FFFL-03a and not whitespace: the original's
        "Choose your team" panel (the Team focus select replaces it), the added "Forecast input: ..." line under each panel group, and the spoiler
        watch "No pure spoiler matchup..." message, which is a paragraph here and a bare text node in the original (same words, one blank line
        more in innerText). Team-name buttons have 2px of horizontal padding (.pv-link) that the original .teamlink does not.
        New views: panel titles, chips, trend arrows, bracket labels and metric labels are not uppercased by the preview; table header cells ARE
        uppercase in both builds (the original th has text-transform:uppercase and .lg-table th matches it). The What-If result table header on
        #scenario is not uppercase in the preview (03a), a known difference outside this check. */

  /* Manual regression checks (FFFL-04a: Front Office views; acceptance E3-E6). Real browser, one origin over HTTP (`python -m http.server` in app/;
     open index.html and classic.html from the same origin). Node: `node scripts/test-hybrid-league.mjs` covers the static link and script checks.
     Comparison rule (E3): for each route id compare BOTH element.textContent and element.innerText of the module container (the element whose id is the
     route: #frontoffice, #foleague, #fodraft, #fomoves, #folineups, #foluck, #foopportunity, #foawards) in classic.html#<id> and index.html#<id>,
     WITHOUT normalizing whitespace or casing, and state in the registered file which property was compared. The h1 comes from the module, so it is
     inside the container in both builds. Expected differences are only the ones named here: the page wrapper outside the container (the "Open ... in the
     original app" and "Back to Home" links, the sub-navigation) and the metric-help buttons (check 6).
     1. Values (E3): for at least three focus teams (one with a report card and injury card, the team with the highest outcome index and the one with the
        lowest) compare all eight routes. Report card (grade card, injury card, season review, KPIs, "Where your points came from", opportunities,
        "Investigate your season", Manager outcome profile), Leaderboard (the league comparison and the manager grade table), Draft & keepers (with its evidence
        coverage), Roster moves, Lineups, Schedule luck, Skill & opportunity (the quadrant: the same 12 dots with their labels, the axis text and the one
        focused dot for the focus team; roster depth, close games, readiness, waiver evidence) and League awards (the same leaders and qualifications).
     2. Controls (E3): after each control, compare again in both builds: Leaderboard Rank by (every field) and Direction, Draft Sort by, Roster moves
        Source, Lineups Week select and the week buttons. These values are module state, not stored: reload and each is back to its default in both builds.
     3. Data unavailable (E3): in a scratch copy of app/ (never the repo) make data/front-office.json unreachable (rename it). Each route shows the module's
        own "Management analytics have not been published yet..." message, the same text in both builds. Restore the file and the views come back.
     4. Team outlook grade card (E4): on #team for a team with a report card the original's "Overall outcome grade" card appears under the team panel with the
        same text as classic.html#team (letter grade, the "% management evidence" note, "Report card ›"). Change the team (Team focus, the Follow a team
        select, a team name button): the card follows the new team. Open #schedule, #rooting and back; run What-If picks and come back: the card is still there
        (the team views are drawn again and the hook adds it again). A team without a report card shows no card. The card button opens #frontoffice.
        Standings shows no grade table, and the "Leaderboard" link opens index.html#foleague, whose grade table has the same text
        as the original's Standings table (classic.html#standings) and Leaderboard.
     5. Routes and links (E5): each of the eight ids opens its view with an "Open <name> in the original app" link to classic.html#<same id> (visible, opens the
        original) and "Back to Home"; an unknown id such as #nothing opens Home. The nav item Front Office (and no other) has aria-current on all eight, and the
        Front Office sub-navigation (Report card, Leaderboard, Draft & keepers, Roster moves, Lineups, Schedule luck, Skill & opportunity, League awards, in that
        order) has aria-current on the active one. Home's Front Office links (the Front Office card: Report card, Leaderboard, League awards; Lineups; Draft & keepers
        (hero and cards), Roster moves, Skill & opportunity (hero and cards); Report card, Schedule luck, Schedule
        luck, Skill & opportunity, Report card) open the preview; Seeding and Live impact still open classic.html (Data & Settings, #updates, is a preview view since FFFL-03d). The module's own buttons (Investigate your season, Skill & opportunity ›, Draft & keepers ›, Report card ›) open the
        preview's views. A week button (Review Week N on the report card, W1..W13 in the season lineup log) opens Lineups on that week through the
        sub-navigation. A team button (Leaderboard, Skill & opportunity table, League awards) sets the Team focus (the select, and classic.html after a reload) and
        opens the Report card, with keyboard focus on the page container. DevTools > Local Storage: no new key or field; only fffl-hybrid-preview-v1, the Trends
        key and the focus field of fffl-portal-v1 change, as in FFFL-03a. The original (classic.html#frontoffice, #foleague, #foopportunity, #team, #odds)
        behaves as before.
     6. Metric help (choice B1): Front Office views show "?" buttons on KPI labels, table headers, section titles, the controls, award titles and the grade
        header; the Team outlook grade card and Playoff Trends show them as in the original; Home, What-If, the team views and the league views show none
        except the "? Stats guide" launcher, which is on every page, including Home. By keyboard: Tab to a "?" button or the launcher, Enter opens the dialog
        with focus in the search field, Escape closes it and focus returns to the button that opened it. The FFFL-02 Trends suite's control counts include the
        new "?" buttons (named in the E6 registration).
     7. Widths and keyboard (E6): at 390, 768, 1280 and 1600 px in Standard and Wide: no horizontal page scroll; the wide tables scroll inside their regions
        (each takes a visible focus ring and scrolls with the arrow keys); the quadrant fits its panel; the sub-navigation wraps. Tab reaches every sub-navigation
        link, the controls, the team and week buttons and the "?" buttons, each with a visible focus ring, and no uncaught exception shows in the console.
     8. Regression: run the FFFL-03b, FFFL-03a (functional, teams and visible) and FFFL-02 Trends suites against this page. Home, Trends and the 03a and 03b
        views are as before apart from the "?" buttons and the Stats guide launcher of check 6. Front Office never starts a forecast: opening #frontoffice first
        shows no "Computing the baseline forecast" text. */

  /* Manual regression checks (FFFL-04b: Managers; acceptance F3-F5). Real browser, one origin over HTTP (`python -m http.server` in app/; open
     index.html and classic.html from the same origin). Node: `node scripts/test-hybrid-managers.mjs` from app/ covers F2 (every table cell, search,
     every sort key in both directions, every card figure, the invalid-data cases, one shared forecast, the static route, nav, O1 and O5 checks).
     Comparison rule: the values on screen must equal the ones the Node test checks, for all 12 teams. State in the registered file how you compared.
     1. Table (F3): index.html#managers shows the heading "League managers", a search field labeled "Find a team or division", "12 of 12 teams",
        "1 selected" (the focus team) and one row per team: Compare checkbox, Seed (projected place, the same as the Playoff picture), Team, Manager,
        Division, Record, Points for, Points against, Streak (W3, L1 or T1) and Playoff odds (the same as the Playoff picture). Manager reads "Needs league
        access" in every row. The focus team's row is highlighted and carries the "Focus" chip. Opening Managers first shows "Computing the baseline forecast
        (20,000 modeled seasons)…" briefly, then the table; Playoff picture and What-If afterwards are instant.
     2. Search and sort (F3): type part of a team name, then of a division, in lower and upper case: the table and the count ("N of 12 teams", announced
        politely) follow; "league access" finds nothing and "No managers match that search." shows. Each sortable header (Seed, Team, Division, Record, Points
        for, Points against, Streak, Playoff odds) is a button inside its header cell: Enter or Space sorts ascending, again descending, and only the sorted
        header has aria-sort. Equal values stay in projected-place order. Keyboard focus stays on the pressed header, on the Compare checkbox you toggled and
        in the search field while you type; the table scrolls inside its region (the region takes a visible focus ring).
     3. Compare (F3): tick several teams: "N selected" follows and one card per team appears under "Manager comparison", in projected-place order, with record,
        points for, streak, seed today and projected place. "Open manager breakdown" shows points against, acquisitions, departures, trades, points by
        acquisition source, evidence coverage and the Week 13 roster (Player, How acquired) under "Roster at Week 13 from weekly snapshots; lineup slots need
        league access". Open a breakdown, tick another team: it stays open. "Clear selection" empties the selection and unticks every box; reload: the
        selection is back to the focus team (it is not stored).
     4. Card links (F3): "Report card", "Roster moves" and "Skill & opportunity" on a card set the Team focus to that team (the select above, and classic.html
        after a reload) and open #frontoffice, #fomoves and #foopportunity with keyboard focus on the Front Office page container.
     5. Data unavailable (F3): in a scratch copy of app/ (never the repo) rename data/front-office.json (also try a copy with a wrong season). The table renders
        as before and each card says "Front Office data is unavailable, ..." with the season-snapshot figures (record, points for, streak, seeds, points
        against) still shown.
     6. Routes and links (F4): #managers opens the view; an unknown id such as #nothing opens Home; "Standings in the original app" and "Front Office leaderboard
        in the original app" open classic.html#standings and classic.html#foleague; "Back to Home" works. The nav item Managers (and no other) has aria-current;
        Home's Playoff race card (UI7a; was Quick odds) has "Managers", with and without odds (it appears in the Playoff Race and Regular Season phases only).
        No sub-navigation shows on Managers. The nav label lists every view that stays in the page (O1).
     7. Front Office sub-navigation (O5): open index.html?x=1#folineups, press a week button (Review Week N, W1..W13): Lineups shows that week and the page
        is not reloaded. The sub-navigation links are #<id> and keep aria-current. DevTools > Local Storage: no new key or field (fffl-hybrid-preview-v1, the Trends
        key and the focus field of the portal key only). The original (classic.html#standings, #foleague, #frontoffice) behaves as before.
     8. Widths and keyboard (F5): at 390, 768, 1280 and 1600 px in Standard and Wide: no horizontal page scroll; the table scrolls inside its region; the cards sit
        side by side where there is room and stack at 599 px and below (390 px: one column); Tab reaches the search field, every sort button, every Compare
        checkbox, Clear selection, each card's three buttons and its breakdown summary, each with a visible focus ring; no uncaught exception in the console.
     9. Regression (F5): run the FFFL-04a, FFFL-03b, FFFL-03a and Trends suites against this page; name any expectation that decision 5 changed (the nav label, the
        Front Office sub-navigation hrefs, the new nav item and Home link). */

  /* Manual regression checks (FFFL-03c: Seeding, Live impact, Playoffs sub-navigation, shorter nav labels; acceptance G3-G5). Real browser, one origin over HTTP
     (`python -m http.server` in app/; open classic.html and index.html from that server).
     1. Seeding (G3): classic.html#seeding and index.html#seeding show the same tracker content. Compare the raw textContent and innerText of the tracker
        container (original: #odds, preview: #trends-view) WITHOUT normalizing whitespace or casing, after exercising every seeding control (team picks, the
        seed-outlook controls, any selector, the keyboard). Named differences only: the page wrappers outside the container and the Playoffs sub-navigation.
        State in the registered file which comparison rules you used.
     2. Mode switching (G3): in the preview, go Trends, Seeding, Trends (sub-navigation links, then the browser Back button): each entry shows its own mode, the
        Trends choices (teams, metric, range, poll) are the same after the round trip, and so they are in the original (classic.html#odds, #seeding, #odds).
        Reload on #seeding: the page opens in seeding mode. The Expand chart dialog still works on Trends; leave the page with it open (Back): it closes.
     3. Live impact (G3): classic.html#impact and index.html#impact show the same panel text (title, intro, eight column headers, twelve rows in the same
        order, closing note). Named difference: the preview table has a visually hidden caption. With a snapshot whose espn-current.json has no liveModel (a
        scratch copy of app/, never the repo) both show "Live scoring details are unavailable for this snapshot.".
     4. Routes and links (G4): #seeding and #impact open their views; an unknown id such as #nothing opens Home; each view has "Open Seeding in the original app"
        (Seeding; "Open Playoff Trends in the original app" on Trends) or "Open Live impact in the original app" plus "Back to Home". Home's "Seeding" opens
        index.html#seeding. The Playoffs sub-navigation (Playoff picture, Playoff Trends, Seeding, Live impact) shows on all four views, with
        aria-current on the active link, and on no other view; the nav items Playoffs (Playoff picture) and Trends (Playoff Trends) keep their own data-views, so
        no top-level nav item is current on Seeding or Live impact; the page title and skip link name the view. DevTools > Local Storage: no new key or field. The original (classic.html#odds, #seeding,
        #impact, #overview) behaves as before.
     5. Timing (G4): with the Network or Performance tab open, Home and every other view start no extra comparison forecast; the first visit to Live impact shows
        "Computing the pregame comparison forecast" briefly and runs it once; coming back to Live impact is immediate.
     6. Nav (G5): at 1280 px and 1600 px the shell nav shows no scrollbar (scrollWidth is not larger than clientWidth; report the measured widths). The visible
        labels are Playoffs, Trends, Rankings and Original app; headings, page titles, skip links and sub-navigation names keep the full names, and the nav
        aria-label still lists them.
     7. Widths and keyboard (G5): at 390, 768, 1280 and 1600 px in Standard and Wide: no horizontal page scroll; the Live impact table scrolls inside its region
        (focusable, with a visible focus ring); the impact column shows its sign as text and the up and down colours; Tab reaches the sub-navigation and
        every control with a visible focus ring; no uncaught exception in the console.
     8. Regression (G5): run the FFFL-04b, FFFL-04a, FFFL-03b, FFFL-03a and Trends suites against this page; name each expectation that decisions 2 to 4 changed
        (nav text, Seeding and Live impact targets, the Playoffs sub-navigation on the Trends page). */

  /* Manual regression checks (FFFL-03d: Data & Settings, metric help on the ported views, Menu button, Playoffs as the current item; acceptance H3-H5). Real browser, one origin over
     HTTP (`python -m http.server` in app/; open classic.html and index.html from that server). Node: `node scripts/test-hybrid-data.mjs` from app/ covers the content, the
     exports and the static checks (route, PAGE entry, nav item, container classes, Menu button markup, no storage write).
     1. Data & Settings (H3): classic.html#updates and index.html#updates show the same panel content. Compare the raw textContent and innerText of #updates in both builds
        WITHOUT normalizing whitespace or casing, after the archive list has loaded, and state in the registered file which property was compared. Named differences only: the
        page wrapper (links, the Refresh button and the note "Switching snapshots is available in the original app"), the disabled state of the archive select, Preview weekly JSON
        and Refresh, and the "?" buttons that metric-help.js adds in both builds. Export current snapshot and Export next-week packet template download byte-identical files
        (season-<season>-week-<n>.json, week-<n+1>-update.json) in both builds; on a snapshot at the last regular-season week the template button alerts "Regular season complete".
     2. Metric help (H3): What-If, Team outlook, Schedule & paths, Rooting guide, Playoff picture, Standings, Power rankings, Results, Live impact and Data & Settings match the
        original's container including its "?" buttons (compare as in check 1; the page wrappers differ). Managers shows the buttons on its matching headers.
     3. Routes and links (H4): #updates opens the view; an unknown id such as #nothing opens Home; its links open classic.html#updates; the nav item Data opens it and has aria-current;
        Playoffs has aria-current on the Playoff picture, Seeding and Live impact, Trends on Trends only. Home's "Data & Settings" button opens the view. DevTools > Local Storage: no
        new key or field.
     4. Menu button (H5): at 390, 768 and 1024 px (Standard and Wide) the Menu button shows and the nav is collapsed; Enter or Space and a click open the nav as a wrapped list
        and aria-expanded follows; Escape closes it and focus returns to the button; following a link closes it. At 1280 and 1600 px no Menu button shows and the nav does not scroll. */
})();
