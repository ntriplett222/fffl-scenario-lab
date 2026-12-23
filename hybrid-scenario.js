/* FFFL-03a · What-If Playoff Machine and team paths (Team outlook, Schedule & paths, Rooting guide) for the hybrid preview.
   Port of the UI that lives inline in app.js (teamView :49, scenario :50, isScores/cardWinner/projectedScores :51-53, renderMachineGames :54,
   scheduleSim :55, scenarioResult :57, click and change handlers :67-68). No calculation is re-derived: every number comes from the shared
   engine (engine.js: forecast, deterministic, future, center, validate), the ESPN overlay (espn-overlay.js: apply, model, staleMs) and
   odds-history.js (projectedSeeds), with the same arguments the original passes. sim-worker.js is reused unchanged.

   Two parts in one file:
   1. Pure part: no DOM at load. Exports globalThis.FFFL_HYBRID_SCENARIO (works in a browser and under Node `vm`; see
      scripts/test-hybrid-scenario.mjs). Needs globalThis.FFFL (engine.js) at call time, FFFL_ESPN and FFFL_ODDS for buildInput/prepare.
   2. UI part: defined only when `document` exists. FFFL_HYBRID_SCENARIO.mount({...}) renders What-If into #scenario and the team views into
      #team, #schedule and #rooting. Data text is escaped with esc() (same helper shape as app.js:2) before it reaches innerHTML; plain
      messages use textContent.

   Storage: this file never touches localStorage. The preview's own writes are in hybrid-preview.js; mergeFocus() and mergeFavorites() below build the only
   fffl-portal-v1 writes allowed (the focus and favorites fields, merged into the existing object). Picks are never persisted (as in the original). */
(function (root) {
  'use strict';

  /* ===================== Pure part ===================== */
  // Run counts exactly as the original uses them: baseline app.js:10, worker app.js:55 (runs:10000), main-thread fallback app.js:55.
  const RUNS = Object.freeze({ baseline: 20000, worker: 10000, fallback: 5000 });
  const LABEL = Object.freeze({
    snapshot: 'Published snapshot',
    overlay: 'ESPN-integrated forecast',
    overlayFailed: 'Published snapshot (ESPN overlay unavailable or invalid)',
    bundled: 'Bundled offline snapshot'
  });
  const WORKER_ERROR = 'Odds unavailable; projected seeds still update instantly.';

  function engine() {
    if (!root.FFFL) throw new Error('engine.js is not loaded');
    return root.FFFL;
  }

  // Formatting helpers: same rules as app.js:2 (esc, p, px, n, rec) and :8 (seedsLabel).
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  // FFFL-UI8c: the number rules live in number-format.js (FFFL_FORMAT, read at call time); these keep their names and delegate.
  // n keeps today's 0.0 for a null (Number(null) = 0); anything else that is not a number shows "—".
  const p = x => FFFL_FORMAT.pct(x);
  const px = x => esc(p(x));
  const n = x => FFFL_FORMAT.score(x === null ? 0 : x);
  // p and px are for figures that are not simulated (ESPN odds, all-play, weight remaining). Every simulated chance goes through ch or cx, with the runs it was counted over.
  const ch = (x, runs) => FFFL_FORMAT.chance(x, runs);
  const cx = (x, runs) => esc(ch(x, runs));
  const count = x => Number(x).toLocaleString('en-US');
  // The one line under an odds table: the forecast's runs, seed and error. A forecast with no game left to simulate is final.
  const note = text => `<p class="pv-small sim-line">${esc(text)}</p>`;
  const simNote = f => note(FFFL_FORMAT.simLine(f.runs, f.seed, false, f.final || (Array.isArray(f.games) && !f.games.length)));
  // Panels with conditional figures: the line names the runs the figures shown rest on and the largest two standard errors among them (a difference as a difference), never the total runs' error.
  const lineStart = base => `Simulation: ${count(base.runs)} runs · seed ${base.seed ?? 'not recorded'}. `;
  const runRange = ns => { const lo = Math.min(...ns), hi = Math.max(...ns); return (lo === hi ? count(lo) : count(lo) + ' to ' + count(hi)) + ' runs'; };
  const chances = list => list.filter(([x, runs]) => Number.isFinite(x) && runs > 0);
  const differences = list => list.filter(([x, nx, y, ny]) => Number.isFinite(x) && Number.isFinite(y) && nx > 0 && ny > 0);
  // No figure has an error estimate when every one of them came out 0% or 100%: say that rather than print ±0.0.
  const upTo = errors => Math.max(...errors) > 0 ? `up to ±${FFFL_FORMAT.limit(Math.max(...errors))} points` : 'not measurable (the odds behind it are all 0% or 100%)';
  function scheduleNote(base, tm) {
    const shown = chances(tm.schedule.flatMap(x => [[x.win[tm.focus], x.winRuns], [x.loss[tm.focus], x.lossRuns]]));
    const all = `The win chances rest on all of them: error up to ±${FFFL_FORMAT.limit(FFFL_FORMAT.twoSE(50, base.runs))} points. `;
    return lineStart(base) + all + (shown.length ? `Each If WIN and If LOSS figure rests only on the runs with that result, ${runRange(shown.map(x => x[1]))}: error ${upTo(shown.map(([x, runs]) => FFFL_FORMAT.twoSE(x, runs)))} (two standard errors).` : 'No If WIN or If LOSS figure is available.');
  }
  function rootingNote(base, tm) {
    const shown = differences(tm.guide.map(x => [x.x, x.nx, x.y, x.ny]));
    return lineStart(base) + (shown.length ? `Each impact is the difference between two smaller sets of those runs, ${runRange(shown.flatMap(x => [x[1], x[3]]))} each: error of an impact ${upTo(shown.map(x => FFFL_FORMAT.diffSE(...x)))} (two standard errors).` : 'No impact figure is available.');
  }
  function spoilerNote(base, tm) {
    const odds = chances(tm.spoilers.flatMap(x => [[x.ob, x.lossRuns], [x.oa, x.winRuns]])), own = differences(tm.spoilers.map(x => [x.ownA, x.winRuns, x.ownB, x.lossRuns]));
    if (!odds.length || !own.length) return lineStart(base) + 'No conditional figure is available.';
    return lineStart(base) + `Each figure here rests only on the runs with that result, ${runRange(odds.map(x => x[1]))}: error of an opponent’s odds ${upTo(odds.map(([x, runs]) => FFFL_FORMAT.twoSE(x, runs)))}, ` +
      `of your benefit (a difference) ${upTo(own.map(x => FFFL_FORMAT.diffSE(...x)))} (two standard errors).`;
  }
  const rec = t => FFFL_FORMAT.record(t.wins, t.losses, t.ties);
  const seedsLabel = x => FFFL_FORMAT.seed(x, !(x > 7));
  const deltaLabel = (d, zero) => d > 0 ? '↑' + d : d < 0 ? '↓' + (-d) : zero;

  // ---- forecast input (app.js:15 refresh) ----
  // snapshot: parsed data/season-2026.json. espn: undefined (not tried) | { json } (loaded) | { missing: true } (HTTP error) | { failed: true }
  // (network or parse error). Mirrors refresh(): validate the snapshot (throws if invalid so the caller falls back to the bundled copy),
  // apply the overlay when it loads and applies, otherwise keep the snapshot alone with the original's label.
  function buildInput(snapshot, espn) {
    const E = engine();
    let d = E.validate(snapshot), label = LABEL.snapshot;
    if (espn && espn.failed) label = LABEL.overlayFailed;
    else if (espn && espn.json !== undefined) {
      try { d = root.FFFL_ESPN.apply(d, espn.json); label = LABEL.overlay; } catch (e) { label = LABEL.overlayFailed; }
    }
    return { data: d, label };
  }
  function bundledInput(embedded) { return { data: engine().validate(embedded), label: LABEL.bundled }; }
  // The status text of app.js:14 (without the LOCAL PREVIEW prefix, which only applies to imported snapshots).
  function statusLine(d, source, runs, now) {
    const O = root.FFFL_ESPN, t = now == null ? Date.now() : now, ov = d.espnOverlay;
    let s = `${source} · Week ${d.completedWeek} finalized · ${d.asOf} · ${runs.toLocaleString()} modeled seasons`;
    if (ov) {
      s += ' · ESPN checked ' + new Date(ov.collectedAt).toLocaleString() + (t - Date.parse(ov.collectedAt) > O.staleMs(d) ? ' (stale: refresh overdue)' : '') +
        ' · ' + (O.model(d) === 'live-v1' ? 'live-conditioned model' : 'pre-game model') + ' · ' + (ov.pollMinutes || 5) + ' min target';
    }
    return s;
  }

  // ---- baseline (app.js:10-13) ----
  function prepare(data, runs) {
    const E = engine(), base = E.forecast(data, {}, runs || RUNS.baseline);
    const counts = base.teams.map(t => t.distribution.map(x => Math.round(x * base.runs / 100)));
    const places = root.FFFL_ODDS.projectedSeeds(base.teams, counts);
    const projectedField = base.teams.map((t, i) => ({ ...t, seed: places[i] })).sort((a, b) => a.seed - b.seed);
    return { data, base, projectedField, actual: E.seeds(E.standings(data)), ranking: E.cfps(data) };
  }
  // FFFL-03b: one prepared baseline per input, shared by What-If, the team views and the Playoff picture (hybrid-league.js). Keyed by the input's
  // data object; whichever view needs the 20,000-run forecast first computes it, the others reuse it. A failed prepare() is not cached.
  const baselines = new WeakMap();
  function hasBaseline(input) { return !!input && baselines.has(input.data); }
  function sharedBaseline(input) {
    let m = baselines.get(input.data);
    if (!m) { m = prepare(input.data); baselines.set(input.data, m); }
    return m;
  }

  // ---- picks (app.js:51-53, :67) ----
  const isScores = o => Number.isFinite(o?.a) && Number.isFinite(o?.b);
  const cardWinner = (g, o) => isScores(o) ? (o.a === o.b ? 'tie' : o.a > o.b ? g.a : g.b) : (o?.winner || '');
  const fteam = (base, id) => base.teams.find(t => t.id === id);
  function weeksOf(data) { return [...new Set(engine().future(data).map(g => g.week))]; }
  function projectedScores(data, base, overrides, g) {
    const E = engine();
    let a = E.center(data, fteam(base, g.a), g.week), b = E.center(data, fteam(base, g.b), g.week);
    const o = overrides[g.key] || {};
    if (isScores(o)) return [o.a, o.b];
    if (o.winner === g.a && a <= b) a = b + .5;
    if (o.winner === g.b && b <= a) b = a + .5;
    return [a, b];
  }
  function favoriteOf(data, base, g) {
    const E = engine();
    return E.center(data, fteam(base, g.a), g.week) >= E.center(data, fteam(base, g.b), g.week) ? g.a : g.b;
  }
  // The functions below return a new overrides object and never change their input.
  function togglePick(overrides, key, teamId) {
    const o = { ...overrides };
    if (overrides[key]?.winner === teamId) delete o[key]; else o[key] = { winner: teamId };
    return o;
  }
  function clearPick(overrides, key) { const o = { ...overrides }; delete o[key]; return o; }
  // Score inputs are strings from <input type=number>; null when either is empty or not finite (app.js:67 "Enter both scores first.").
  function parseScores(a, c) { return a === '' || c === '' || !Number.isFinite(+a) || !Number.isFinite(+c) ? null : { a: +a, b: +c }; }
  function applyScores(overrides, key, a, c) {
    const s = parseScores(a, c);
    if (!s) throw new Error('Enter both scores first.');
    return { ...overrides, [key]: s };
  }
  // Lock tie: both sides get Math.round(x+y)/2 of the currently projected scores (app.js:67).
  function lockTie(data, base, overrides, key) {
    const g = engine().future(data).find(x => x.key === key);
    if (!g) throw new Error('Unknown game ' + key);
    const [x, y] = projectedScores(data, base, overrides, g), v = Math.round((x + y)) / 2;
    return { ...overrides, [key]: { a: v, b: v } };
  }
  function modelFavorites(data, base, overrides) {
    const o = { ...overrides };
    for (const g of engine().future(data)) o[g.key] = { winner: favoriteOf(data, base, g) };
    return o;
  }
  function clearWeek(data, overrides, week) {
    const o = { ...overrides };
    for (const g of engine().future(data).filter(x => week === 'all' || x.week === week)) delete o[g.key];
    return o;
  }
  const lockedCount = overrides => Object.keys(overrides).length;

  // ---- picks across a snapshot switch (app.js:10 start) ----
  // prev and next are shared inputs { data, label[, preview] }. start() keeps the picks only when the same snapshot is loaded again: same season, same
  // completed week, same source label, and not a local preview (preview is false on both sides); otherwise the picks are cleared.
  function sameSnapshot(prev, next) {
    return !!(prev && prev.data && next && next.data && prev.data.season === next.data.season && prev.data.completedWeek === next.data.completedWeek &&
      prev.label === next.label && !!prev.preview === !!next.preview && !next.preview);
  }
  // The picks after a switch: for the same snapshot only the games still in E.future(next.data), else none.
  function carryOverrides(prev, next, overrides) {
    if (!sameSnapshot(prev, next)) return {};
    const keys = new Set(engine().future(next.data).map(g => g.key));
    return Object.fromEntries(Object.entries(overrides || {}).filter(([k]) => keys.has(k)));
  }

  // ---- scenario files (app.js:67 simExport / simImport) ----
  function exportScenario(data, overrides) { return { season: data.season, completedWeek: data.completedWeek, overrides: engine().copy(overrides) }; }
  // Throws on a file for a different snapshot, an unknown game key or an invalid override; otherwise returns the new overrides.
  // Pure: the caller keeps its current overrides when this throws.
  function importScenario(data, x) {
    if (!x || typeof x !== 'object' || x.season !== data.season || x.completedWeek !== data.completedWeek || !x.overrides || typeof x.overrides !== 'object') throw new Error('Scenario belongs to a different snapshot');
    const gs = engine().future(data);
    for (const [k, o] of Object.entries(x.overrides)) {
      const g = gs.find(y => y.key === k);
      if (!g || !o || !(Number.isFinite(o.a) && Number.isFinite(o.b) || [g.a, g.b].includes(o.winner))) throw new Error('Invalid scenario game');
    }
    return engine().copy(x.overrides);
  }

  // ---- simulation requests (app.js:55) ----
  function workerRequest(data, overrides) { return { data, overrides: engine().copy(overrides), runs: RUNS.worker }; }
  // What sim-worker.js computes for a request.
  function workerForecast(req) { const E = engine(); return E.forecast(E.validate(req.data), req.overrides, req.runs); }
  function fallbackForecast(data, overrides) { return engine().forecast(data, overrides, RUNS.fallback); }

  // ---- projected bracket, standings and watch (app.js:57) ----
  function resultView(m, overrides, f, watchId) {
    const E = engine(), order = E.deterministic(m.data, overrides), baseline = m.base.projected, locked = Object.keys(overrides).length;
    const odds = f || (!locked ? m.base : null);
    const rows = order.map(t => ({
      id: t.id, seed: t.seed, record: rec(t), delta: baseline.find(x => x.id === t.id).seed - t.seed,
      play: odds ? odds.teams.find(x => x.id === t.id).play : null, watched: t.id === watchId
    }));
    const wt = order.find(t => t.id === watchId) || order[0], ow = odds ? odds.teams.find(t => t.id === wt.id) : null;
    return { order, rows, locked, odds, watch: { id: wt.id, seed: wt.seed, record: rec(wt), delta: baseline.find(t => t.id === wt.id).seed - wt.seed, play: ow ? ow.play : null } };
  }
  function statusText(pending, error, locked, odds, base) {
    return pending ? 'Updating conditional playoff odds…' : error ? error : locked ? 'Conditional odds · ' + (odds?.runs ?? 0).toLocaleString() + ' simulations' : 'Baseline model · ' + base.runs.toLocaleString() + ' simulations';
  }

  // ---- FFFL-UI5: every What-If figure that shares a name with published data is marked as simulated ----
  // The marker: one small "SIM" pill (class wi-sim). role="img" with aria-label gives it the accessible name "Simulated" (a bare span cannot carry a name; the visible text "SIM" is
  // an abbreviation that a screen reader would spell out, so the image role replaces it with the word). It is used on the follow-a-team strip, the bracket and the standings table.
  const SIM_PILL = '<span class="wi-sim" role="img" aria-label="Simulated">SIM</span>';
  // The status line above the result panel (a plain element, not a live region: #wiStatus is the page's one polite live region, so nothing is announced twice).
  // The Reset all button is handled by the same click case as #simReset.
  function simStatusLine(locked) {
    return locked
      ? 'Simulated scenario · ' + locked + (locked === 1 ? ' pick' : ' picks') + ' locked · <button type="button" id="wiReset" class="wi-simreset">Reset all</button>'
      : 'Simulated baseline (no picks yet)';
  }

  // ---- team views (app.js:7, :48-49) ----
  const gameProb = (g, id) => g.a === id ? g.pA : g.pB;
  const oppOf = (g, id) => g.a === id ? g.b : g.a;
  const cond = (g, id, win, target) => g.conditional[(g.a === id) === win ? 0 : 1].teams[target];
  const condRuns = (g, id, win) => g.conditional[(g.a === id) === win ? 0 : 1].n;
  function seedImpact(g, id) {
    const a = cond(g, id, true, id), b = cond(g, id, false, id);
    return a.meanSeed == null || b.meanSeed == null ? 0 : b.meanSeed - a.meanSeed;
  }
  function teamModel(m, selected) {
    const { data, base, ranking, actual, projectedField } = m;
    const t = fteam(base, selected), r = ranking.find(x => x.id === selected), a = actual.find(x => x.id === selected);
    const gs = base.games.filter(g => [g.a, g.b].includes(selected));
    const critical = gs.slice().sort((x, y) => Math.abs(seedImpact(y, selected)) - Math.abs(seedImpact(x, selected)))[0], next = gs[0];
    const focus = t.play >= 95 ? (a.seed <= 2 ? 'bye' : 'top4') : 'play';
    const metricName = focus === 'bye' ? 'No. 1 seed' : focus === 'top4' ? 'Top-four seed' : 'Playoffs';
    const guide = next ? base.games.filter(g => g.week === next.week).map(g => {
      const x = cond(g, g.a, true, selected)[focus], y = cond(g, g.a, false, selected)[focus];
      return { g, x, y, nx: condRuns(g, g.a, true), ny: condRuns(g, g.a, false), who: x >= y ? g.a : g.b, impact: Math.abs(x - y) };
    }).sort((x, y) => y.impact - x.impact) : [];
    const schedule = gs.map(g => ({
      g, opp: oppOf(g, selected), prob: gameProb(g, selected), win: cond(g, selected, true, selected), loss: cond(g, selected, false, selected),
      winRuns: condRuns(g, selected, true), lossRuns: condRuns(g, selected, false), swing: seedImpact(g, selected), pivotal: g === critical
    }));
    const spoilers = gs.map(g => {
      const o = oppOf(g, selected), ot = fteam(base, o), of = ot.play >= 95 ? (actual.find(x => x.id === o).seed <= 2 ? 'bye' : 'top4') : 'play';
      const ownA = cond(g, selected, true, selected).play, ownB = cond(g, selected, false, selected).play;
      return { g, o, of, own: ownA - ownB, ownA, ownB, winRuns: condRuns(g, selected, true), lossRuns: condRuns(g, selected, false), oa: cond(g, selected, true, o)[of], ob: cond(g, selected, false, o)[of] };
    }).filter(x => x.own < 10 && x.ob - x.oa >= 10);
    return {
      t, r, a, gs, critical, next, focus, metricName, guide, schedule, spoilers,
      projectedSeed: projectedField.find(x => x.id === selected).seed,
      showSpoilers: t.play < 75 || (data.standingsCheck[selected].espnPlayoffPct ?? 100) < 75
    };
  }

  // ---- shared team focus (decision 4, choice B) ----
  // raw: the current localStorage string of fffl-portal-v1 (or null). Returns the JSON string to write: the existing object with only
  // `focus` set, or {"focus":id} alone when the key is absent. Returns null when the stored text is not valid JSON (leave it alone).
  function mergeFocus(raw, id) {
    let cur = null;
    if (typeof raw === 'string') { try { cur = JSON.parse(raw); } catch (e) { return null; } }
    const keep = cur && typeof cur === 'object' && !Array.isArray(cur) ? cur : {};
    return JSON.stringify({ ...keep, focus: id });
  }
  // ---- shared favorites (FFFL-UI10a) ----
  // Same rule as mergeFocus, for the `favorites` field that the original app keeps in the same fffl-portal-v1 object. raw: the current stored string (or null). Returns the JSON string to
  // write: the existing object with only `favorites` set to list, or {"favorites":list} alone when the key is absent. Returns null when the stored text is not valid JSON (leave it alone).
  function mergeFavorites(raw, list) {
    let cur = null;
    if (typeof raw === 'string') { try { cur = JSON.parse(raw); } catch (e) { return null; } }
    const keep = cur && typeof cur === 'object' && !Array.isArray(cur) ? cur : {};
    return JSON.stringify({ ...keep, favorites: list });
  }

  // The value attribute of a score field. An imported override may carry any string in a/b next to a valid winner (importScenario accepts it, as the
  // original does), so the text is escaped before it reaches innerHTML.
  const scoreFieldValue = (o, side) => esc(o?.[side] ?? '');
  // Live-region helper: the next text when it differs from the current one, otherwise null (leave the region alone so it is not announced again).
  const textIfChanged = (current, next) => current === next ? null : next;
  // Team focus when the page loads: the original's saved focus, then this page's own saved team, then 'dak' (the original's default, app.js:3-4), then the first team.
  function defaultFocus(ids, portalFocus, ownTeam) {
    return ids.includes(portalFocus) ? portalFocus : ids.includes(ownTeam) ? ownTeam : ids.includes('dak') ? 'dak' : ids[0];
  }

  const api = {
    scoreFieldValue, textIfChanged, defaultFocus,
    RUNS, LABEL, esc, p, px, ch, cx, count, simNote, note, scheduleNote, rootingNote, spoilerNote, n, rec, seedsLabel, deltaLabel,
    buildInput, bundledInput, statusLine, prepare, sharedBaseline, hasBaseline,
    isScores, cardWinner, weeksOf, projectedScores, favoriteOf, togglePick, clearPick, parseScores, applyScores, lockTie, modelFavorites, clearWeek, lockedCount,
    sameSnapshot, carryOverrides, exportScenario, importScenario, workerRequest, workerForecast, fallbackForecast, resultView, statusText,
    seedImpact, teamModel, mergeFocus, mergeFavorites, SIM_PILL, simStatusLine
  };
  root.FFFL_HYBRID_SCENARIO = api;

  /* ===================== UI part (browser only) ===================== */
  if (typeof document === 'undefined') return;

  api.mount = function mount(opts) {
    const C = opts.containers, VIEWS = ['scenario', 'team', 'schedule', 'rooting'], E = root.FFFL;
    const S = {
      m: null, data: null, label: '', statusNote: '', overrides: {}, simWeek: 0, watch: '', lockedOnly: false, mobile: false,
      worker: null, timer: null, version: 0, forecast: null, pending: false, error: '', computing: false, failed: false, active: null,
      src: null, keepWeek: false   // src: the input object the built result came from; keepWeek: the same snapshot was reloaded, so the week tab stays
    };
    const $ = id => document.getElementById(id);
    const team = id => S.data.teams.find(t => t.id === id), name = id => esc(team(id).name);
    const link = id => `<button type="button" class="pv-link ds-team${id === S.watch ? ' ds-team-focus' : ''}" data-team="${esc(id)}">${name(id)}</button>`;
    const teamText = id => `<b class="ds-team${id === S.watch ? ' ds-team-focus' : ''}">${name(id)}</b>`;
    const metric = (a, b) => `<div class="pv-metric"><b>${a}</b><span>${b}</span></div>`;
    const panel = (title, body, sub = '') => `<section class="panel hybrid-card pv-panel"><h2 class="ribbon">${title}</h2>${sub ? `<p>${sub}</p>` : ''}${body}</section>`;

    // ---- focus retention: after a re-render, keyboard focus returns to the control that had it (matched by data-fid) ----
    function currentFocus() {
      const ae = document.activeElement;
      if (!ae || !ae.dataset || !ae.dataset.fid || !VIEWS.some(v => C[v].contains(ae))) return null;
      const card = ae.closest('[data-machine-game]');
      return { fid: ae.dataset.fid, game: card ? card.dataset.machineGame : null };
    }
    function findFid(fid) {
      for (const v of VIEWS) for (const e of C[v].querySelectorAll('[data-fid]')) if (e.dataset.fid === fid) return e;
      return null;
    }
    function restoreFocus(a) {
      if (!a) return;
      let e = findFid(a.fid);
      if ((!e || e.disabled) && a.game) {   // UI7a design 11: a cleared pick has no × button any more (it is rendered only on a card with a pick), so its fid is not found: continue on that matchup's first team button
        const card = [...C.scenario.querySelectorAll('[data-machine-game]')].find(x => x.dataset.machineGame === a.game);
        e = card && card.querySelector('.wi-pick');
      }
      if (!e) e = $('machineGames');          // the matchup is gone (Locked picks only): land on the list, not on the page body
      if (e) e.focus({ preventScroll: true });
    }
    function keepFocus(fn) { const a = currentFocus(); fn(); restoreFocus(a); }
    function notice(text) { const el = $('wiNotice'); if (el) el.textContent = text; }

    function message(text) {
      VIEWS.forEach(id => {
        const s = document.createElement('section'), q = document.createElement('p');
        s.className = 'panel hybrid-card pv-panel'; q.textContent = text; s.appendChild(q);
        C[id].replaceChildren(s);
      });
    }

    // ---- team views (app.js:49) ----
    function sourceNote() { return `<p class="pv-small pv-source">Forecast input: ${esc(S.statusNote)}</p>`; }
    function renderTeamViews() {
      // A benefit of 9.5 to just under 10 points rounds to "10", which would contradict the "under 10" rule beside it.
      const benefitText = x => { const t = FFFL_FORMAT.gap(x.own, x.ownA, x.winRuns, x.ownB, x.lossRuns); return x.own < 10 ? t.replace(/^10(?= )/, 'just under 10') : t; };
      keepFocus(() => {
        const tm = teamModel(S.m, S.watch), t = tm.t, r = tm.r, me = S.watch, metricName = tm.metricName, R = S.m.base.runs;
        C.team.innerHTML = panel(name(me) + ' · seed map',
          `<div class="pv-metrics">${metric(rec(t), 'Current record')}${metric(n(t.pf), 'Points for')}${metric(cx(t.play, R), 'Modeled playoff odds')}${metric('#' + r.rank, 'CFP rank')}</div>` +
          `<div class="pv-metrics pv-metrics-5">${metric(seedsLabel(t.best), 'Best observed in simulation')}${metric(seedsLabel(tm.projectedSeed), 'Projected seed')}` +
          `${metric(seedsLabel(t.likelySeed), `Most common seed / place (${cx(t.distribution[t.likelySeed - 1], R)})`)}${metric(seedsLabel(t.worst), 'Worst observed in simulation')}` +
          `${metric(esc(String(t.modeRecord ?? '').replace(/-/g, '–')), `Most common final record (${cx(t.modeRecordPct, R)})`)}</div>` +
          `<div class="pv-seedchart">${t.distribution.map((v, i) => `<div class="pv-col ${i > 6 ? 'out' : ''}" title="Place ${i + 1}: ${cx(v, R)}"><i style="height:${v.toFixed(2)}%">${v >= 1 ? `<span class="pv-pct">${cx(v, R)}</span>` : ''}</i><span class="pv-place">${i + 1}</span></div>`).join('')}</div>` +   // UI7b 1: the % label is inside its bar and rides its top edge (no fixed label row); under 1% has no label
          '<p>Observed seed range is not a mathematical guarantee or proof of elimination.</p>' + simNote(S.m.base)) + sourceNote();
        // UI7b 2: If WIN teal, If LOSS red (classes pv-ifwin / pv-ifloss); a win-chance bar (the focus team's share, teal on the neutral track) beside "N% win", with a text equivalent
        const pct = v => Math.max(0, Math.min(100, Number(v) || 0)).toFixed(2) + '%';
        const tile = (cls, a, b) => `<div class="pv-metric ${cls}"><b>${a}</b><span>${b}</span></div>`;
        C.schedule.innerHTML = panel('Remaining schedule', tm.schedule.length ? tm.schedule.map(x =>
          `<div class="pv-match"><div class="pv-row"><strong>W${x.g.week} vs ${link(x.opp)} ${x.pivotal ? '<span class="pv-chip">Pivotal</span>' : ''}</strong>` +
          `<span class="pv-oddswrap">${Number.isFinite(x.prob) ? `<span class="pv-winbar" role="img" aria-label="${esc('Win chance: ' + ch(x.prob, R))}"><i style="width:${pct(x.prob)}"></i></span>` : ''}<span class="pv-odds">${cx(x.prob, R)} win</span></span></div>` +
          `<div class="pv-metrics">${tile('pv-ifwin', cx(x.win[tm.focus], x.winRuns), 'If WIN · ' + metricName)}${tile('pv-ifloss', cx(x.loss[tm.focus], x.lossRuns), 'If LOSS · ' + metricName)}</div>` +
          `<p class="pv-small">Mean finish swing: ${FFFL_FORMAT.score(x.swing, 2)} places.</p><p class="pv-small sim-n">If WIN rests on ${count(x.winRuns)} runs, If LOSS on ${count(x.lossRuns)}.</p></div>`).concat(note(scheduleNote(S.m.base, tm))).join('') : 'Regular season complete.') + sourceNote();
        const next = tm.next, guideMax = Math.max(0, ...tm.guide.map(x => x.impact));
        // UI7b 4: the matchups first, then the rule as one muted line under them
        const jerkRule = '<p class="pv-small pv-rule">Own playoff benefit under 10 percentage points; opponent postseason impact at least 10 percentage points.</p>';
        C.rooting.innerHTML = panel('Rooting guide · ' + (next ? 'Week ' + next.week : 'Final'), tm.guide.length ?
          tm.guide.map(x => { const size = FFFL_FORMAT.gap(x.impact, x.x, x.nx, x.y, x.ny); return `<div class="pv-row"><span>${link(x.who)} over ${link(oppOf(x.g, x.who))}</span><span class="pv-impact"><span class="pv-impbar" role="img" aria-label="${esc('Impact ' + size + ' of the largest ' + FFFL_FORMAT.score(guideMax, 0) + ' pp')}"><i style="width:${guideMax > 0 ? pct(100 * x.impact / guideMax) : pct(0)}"></i></span><span class="pv-odds">${size}</span></span></div><p class="pv-small sim-n">Compares ${count(x.nx)} runs with ${count(x.ny)}.</p>`; }).join('') +   // UI7b 3: bar = impact / largest impact in the list
          '<p>Each result considered independently, ranked by modeled impact on ' + metricName.toLowerCase() + '.</p>' : 'No remaining games.') + (tm.guide.length ? note(rootingNote(S.m.base, tm)) : '') +
          (tm.showSpoilers ? panel('Jerk Role / spoiler watch', tm.spoilers.length ? tm.spoilers.map(x =>
            `<div class="pv-match"><strong>W${x.g.week} vs ${link(x.o)}</strong><p>Opponent ${x.of === 'bye' ? 'bye' : x.of === 'top4' ? 'top-four' : 'playoff'} odds: ${cx(x.ob, x.lossRuns)} → ${cx(x.oa, x.winRuns)} if you win. Your playoff benefit: ${benefitText(x)}.</p><p class="pv-small sim-n">Win: ${count(x.winRuns)} runs. Loss: ${count(x.lossRuns)} runs.</p></div>`).join('') + jerkRule + note(spoilerNote(S.m.base, tm)) :
            '<p>No pure spoiler matchup meets the threshold; winning may primarily help your own playoff path.</p>' + jerkRule) : '') + sourceNote();
      });
      // After-render hook (FFFL-04a): the writes above replaced everything in #team, so the preview re-applies the Team outlook grade card here.
      if (typeof opts.afterTeamRender === 'function') opts.afterTeamRender();
    }

    // ---- What-If (app.js:50, :54, :55, :57) ----
    function weekButtons(attr, withCounts) {
      const fut = E.future(S.data), weeks = [...new Set(fut.map(g => g.week)), 'all'];
      return weeks.map(w => {
        const on = w === S.simWeek, count = withCounts ? ` · ${fut.filter(g => (w === 'all' || g.week === w) && S.overrides[g.key]).length}/${fut.filter(g => w === 'all' || g.week === w).length}` : '';
        return `<button type="button" data-simweek="${w}" data-fid="${attr}:${w}" class="${on ? 'active' : ''}" aria-pressed="${on}">${w === 'all' ? 'All weeks' : 'Week ' + w}${count}</button>`;
      }).join('');
    }
    function skeleton() {
      const weeks = api.weeksOf(S.data);
      if (S.simWeek !== 'all' && !weeks.includes(S.simWeek)) S.simWeek = weeks[0];
      C.scenario.innerHTML = `<section class="panel hybrid-card pv-panel wi-header"><div><div class="eyebrow">INTERACTIVE PLAYOFF MACHINE</div><h2>Pick the winners. See the playoff picture.</h2>` +
        `<p>Tap a team to lock a win; tap it again to return to the model. Unpicked games use expected scores.</p></div>` +
        `<div class="wi-actions"><button type="button" id="simReset" data-fid="simReset">Reset all</button><button type="button" id="simExport" data-fid="simExport">Export</button><button type="button" id="simImport" data-fid="simImport">Import</button></div></section>` +
        `<p id="wiNotice" class="wi-notice" role="alert"></p><div class="wi-watch" id="machineWatch"></div>` +
        `<div id="wiSimStatus" class="wi-simstatus" data-locked="${lockedCount(S.overrides)}">${simStatusLine(lockedCount(S.overrides))}</div>` +
        `<div class="wi-layout"><section class="panel hybrid-card pv-panel wi-picks"><div class="wi-pickhead"><div><h2 class="ribbon">Remaining games</h2><p id="pickCount" class="pv-small"></p></div>` +
        `<div class="wi-weekswitch" role="group" aria-label="Matchup week">${weekButtons('wk', false)}</div></div>` +
        `<div class="wi-tools"><button type="button" id="simFavorites" data-fid="simFavorites">Pick all model favorites</button><button type="button" id="simClearWeek" data-fid="simClearWeek">Clear visible week</button>` +
        `<button type="button" id="simLocked" data-fid="simLocked" aria-pressed="${S.lockedOnly}">${S.lockedOnly ? 'Show all games' : 'Locked picks only'}</button></div>` +
        `<div id="machineGames" tabindex="-1"></div></section>` +
        `<section class="panel hybrid-card pv-panel wi-result" id="machineResult"><div class="wi-resulthead"><h2 class="ribbon">Simulated playoff picture</h2><span class="wi-live">SIMULATED</span></div>` +
        `<div id="wiStatus" class="wi-status" role="status" aria-live="polite"></div><div id="scenarioResult"></div></section></div>` + sourceNote();
    }
    function renderGames() {
      const el = $('machineGames');
      if (!el) return;
      keepFocus(() => {
        const d = S.data, ov = S.overrides, base = S.m.base, gs = E.future(d), weeks = [...new Set(gs.map(g => g.week))];
        $('pickCount').textContent = `${Object.keys(ov).length} of ${gs.length} games locked · picks saved across week tabs`;
        el.classList.toggle('all-weeks', S.simWeek === 'all');
        $('simClearWeek').textContent = S.simWeek === 'all' ? 'Clear all visible weeks' : 'Clear visible week';
        $('simLocked').setAttribute('aria-pressed', String(S.lockedOnly));
        $('simLocked').textContent = S.lockedOnly ? 'Show all games' : 'Locked picks only';
        C.scenario.querySelectorAll('[data-simweek]').forEach(b => { const on = (b.dataset.simweek === 'all' ? 'all' : +b.dataset.simweek) === S.simWeek; b.classList.toggle('active', on); b.setAttribute('aria-pressed', String(on)); });
        el.innerHTML = weeks.map(w => `<div class="wi-week ${w === S.simWeek || S.simWeek === 'all' ? 'visible-week' : ''}"><h3>Week ${w} <span class="pv-muted">${gs.filter(g => g.week === w && ov[g.key]).length}/6 picked</span></h3><div class="wi-grid">${gs.filter(g => g.week === w && (!S.lockedOnly || ov[g.key])).map(g => {
          const o = ov[g.key] || {}, winner = cardWinner(g, o), f = base.games.find(x => x.key === g.key), [a, b] = projectedScores(d, base, ov, g), fav = favoriteOf(d, base, g), k = esc(g.key);
          return `<article class="wi-card ${winner ? 'locked' : ''}" data-machine-game="${k}"><div class="wi-meta"><span>${winner === 'tie' ? 'TIE LOCKED' : isScores(o) ? 'SCORES LOCKED' : winner ? 'WINNER LOCKED' : 'MODEL DEFAULT'}</span>` +
            (winner ? `<button type="button" class="wi-clear" data-clearpick="${k}" data-fid="clear:${k}" aria-label="Clear selection: ${name(g.a)} vs ${name(g.b)}">×</button>` : '') + `</div>` +
            [[g.a, a, f.pA], [g.b, b, f.pB]].map(([id, x, win]) => `<button type="button" class="wi-pick ${winner === id ? 'chosen' : winner && winner !== 'tie' ? 'not-chosen' : ''}" data-pick="${esc(id)}" data-key="${k}" data-fid="pick:${k}:${esc(id)}" aria-pressed="${winner === id}">` +
              `<span class="wi-pickname">${name(id)}<small>${rec(S.m.actual.find(t => t.id === id))} · ${cx(win, base.runs)} win${!winner && fav === id ? ' · favorite' : ''}</small></span>` +
              `<span class="wi-pickscore">${n(x)}<small>${winner === id ? '✓ Picked to win' : isScores(o) ? 'LOCKED' : 'EST.'}</small></span></button>`).join('') +
            `<details class="wi-advanced" ${isScores(o) ? 'open' : ''}><summary>Exact scores / tie</summary><div class="wi-editor">` +
            `<label class="pv-small">${name(g.a)}<input type="number" step="0.5" data-machine-score="a" data-fid="score:${k}:a" value="${scoreFieldValue(o, 'a')}" placeholder="${n(a)}"></label>` +
            `<label class="pv-small">${name(g.b)}<input type="number" step="0.5" data-machine-score="b" data-fid="score:${k}:b" value="${scoreFieldValue(o, 'b')}" placeholder="${n(b)}"></label></div>` +
            `<div class="wi-editor-actions"><button type="button" data-applyscores="${k}" data-fid="apply:${k}">Apply scores</button><button type="button" data-tiepick="${k}" data-fid="tie:${k}">Lock tie</button></div></details></article>`;
        }).join('')}</div></div>`).join('') || '<p>Regular season complete.</p>';
      });
    }
    function renderResult(f) {
      if (f === undefined) f = S.forecast;
      if (!$('scenarioResult')) return;
      keepFocus(() => {
        const v = resultView(S.m, S.overrides, f, S.watch), s = v.order, wt = v.watch;
        const statusEl = $('wiStatus'), nextStatus = textIfChanged(statusEl.textContent, statusText(S.pending, S.error, v.locked, v.odds, S.m.base));
        if (nextStatus !== null) statusEl.textContent = nextStatus;   // an unchanged line is not rewritten, so it is not announced again
        const simEl = $('wiSimStatus');   // FFFL-UI5: rewritten only when the number of locked games changes (data-locked), so a focused Reset all button is not replaced under the keyboard
        if (simEl && simEl.dataset.locked !== String(v.locked)) { simEl.dataset.locked = String(v.locked); simEl.innerHTML = simStatusLine(v.locked); }
        const aboutOpen = $('scenarioResult').querySelector('.wi-about[open]') ? ' open' : '';   // UI1 1.6: the disclosure keeps its state across re-renders
        $('scenarioResult').innerHTML = `<div class="wi-secthead"><h3 class="wi-subtitle">Simulated bracket</h3>${SIM_PILL}</div><div class="wi-bracket">${[[0], [1, 6], [2, 5], [3, 4]].map(arr => `<div class="wi-bgame">${arr.map(i => `<div><span>#${i + 1}</span> ${teamText(s[i].id)}</div>`).join('')}${arr.length === 1 ? '<small>FIRST-ROUND BYE</small>' : ''}</div>`).join('')}</div>` +
          `<div class="table-region" role="region" tabindex="0" aria-label="Simulated standings for this scenario"><table class="simple-table"><caption>Simulated standings (seeds 8–12 are out) ${SIM_PILL}</caption><thead><tr>${['Sim. seed', 'Team', 'Sim. record', 'Δ', 'Sim. odds'].map(h => `<th scope="col">${h}</th>`).join('')}</tr></thead><tbody>` +
          v.rows.map((r, i) => `<tr class="${r.seed === 8 ? 'cut' : ''} ${r.watched ? 'watched' : ''}"><td class="pos">${r.seed}</td><td><span class="wi-teamname ds-team${r.watched ? ' ds-team-focus' : ''}">${name(r.id)}</span>${r.seed === 1 ? '<small class="wi-note-tag">BYE</small>' : r.seed === 2 ? '<small class="wi-note-tag">DIVISION</small>' : ''}</td><td>${r.record}</td><td class="${r.delta > 0 ? 'up' : r.delta < 0 ? 'down' : ''}">${deltaLabel(r.delta, '—')}</td><td>${v.odds ? cx(r.play, v.odds.runs) : '…'}</td></tr>`).join('') +
          '</tbody></table></div><details class="wi-about"' + aboutOpen + '><summary aria-label="About these figures" data-fid="wiAbout">?</summary><p class="pv-small">Seed change compares with the unmodified forecast. Seeds 8–12 are out. Projected points decide record ties; winner-only picks are not guaranteed tiebreakers. Enter exact scores to test those.</p>' +
          '<p class="pv-small">The bracket and standings are one projection: expected scores plus your picks. The odds column is a simulation estimate, the share of modeled seasons in which a team qualifies given your picks.</p>' +
          '<p class="pv-small">Why can these seeds differ from Playoff picture? Simulated seeds use expected scores plus your picks. Playoff picture shows the published odds from 20,000 modeled seasons, with none of your picks applied.</p></details>' + (v.odds ? simNote(v.odds) : '');
        const T = globalThis.FFFL_ODDS_TRACKER, watchTeams = T && typeof T.sortTeamsAZ === 'function' ? T.sortTeamsAZ(S.data.teams) : S.data.teams;   // UI1 1.8: A-Z when the tracker is loaded
        $('machineWatch').innerHTML = `<div class="wi-watchtop"><label><span class="eyebrow">FOLLOW A TEAM ${SIM_PILL}</span><select id="watchTeam" data-fid="watchTeam" aria-label="Follow a team">${watchTeams.map(t => `<option value="${esc(t.id)}" ${t.id === wt.id ? 'selected' : ''}>${esc(t.name)}</option>`).join('')}</select></label>` +
          `<div class="wi-stat"><b>${seedsLabel(wt.seed)}</b><small>Simulated place ${deltaLabel(wt.delta, '')}</small></div><div class="wi-stat"><b>${wt.record}</b><small>Simulated final record</small></div><div class="wi-stat"><b>${v.odds ? cx(wt.play, v.odds.runs) : '…'}</b><small>Simulated playoff odds</small></div>` +
          `<button type="button" id="mobileResults" data-fid="mobileResults" aria-expanded="${S.mobile}">${S.mobile ? 'Show picks' : 'Full standings'}</button></div>` +
          `<div class="wi-watchweeks" role="group" aria-label="Matchup week">${weekButtons('wkw', true)}</div>` +
          `<div class="wi-mini">${s.slice(0, 7).map(t => `<span title="${name(t.id)}">${t.seed} ${teamText(t.id)}</span>`).join('')}</div>`;
        C.scenario.classList.toggle('wi-mobile-results', S.mobile);
      });
    }
    function terminateWorker() { if (S.worker) { S.worker.terminate(); S.worker = null; } }
    function scheduleSim() {
      clearTimeout(S.timer);
      const version = ++S.version;
      S.error = ''; S.forecast = null; terminateWorker();
      if (!lockedCount(S.overrides)) { S.pending = false; renderResult(S.m.base); return; }
      S.pending = true; renderResult();
      S.timer = setTimeout(() => {
        if (version !== S.version) return;
        try {
          if (location.protocol === 'file:') throw new Error('Worker requires hosted mode');
          const w = new Worker('sim-worker.js?v=2.0');
          S.worker = w;
          w.onmessage = e => { if (version !== S.version) return; S.pending = false; S.forecast = e.data.result || null; S.error = e.data.error || ''; terminateWorker(); renderResult(S.forecast); };
          w.onerror = () => { if (version !== S.version) return; S.pending = false; S.error = WORKER_ERROR; terminateWorker(); renderResult(); };
          w.postMessage(workerRequest(S.data, S.overrides));
        } catch (err) {
          if (version !== S.version) return;
          try { S.forecast = fallbackForecast(S.data, S.overrides); S.pending = false; renderResult(S.forecast); }
          catch (err2) { S.pending = false; S.error = WORKER_ERROR; renderResult(); }
        }
      }, 140);
    }
    function redraw() { renderGames(); scheduleSim(); }

    // ---- files (app.js:61-62) ----
    function download(obj, file) {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([JSON.stringify(obj, null, 2) + '\n'], { type: 'application/json' }));
      a.download = file; a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    }
    function pickFile(cb) {
      const i = document.createElement('input');
      i.type = 'file'; i.accept = '.json,application/json';
      i.onchange = async () => { if (i.files.length) try { cb(JSON.parse(await i.files[0].text())); } catch (e) { notice('Import rejected: ' + e.message); } };
      i.click();
    }

    // ---- events (app.js:67-68) ----
    function onClick(e) {
      const b = e.target.closest('button');
      if (!b) return;
      const d = b.dataset;
      if (d.team) {
        opts.setFocus(d.team); opts.navigate('team');
        // The re-render removed the pressed button: put keyboard focus on the page container (tabindex -1) instead of letting it fall to <body>.
        const page = document.getElementById('ported-page');
        if (page) page.focus({ preventScroll: true });
        return;
      }
      if (d.simweek) { S.simWeek = d.simweek === 'all' ? 'all' : +d.simweek; S.mobile = false; renderGames(); renderResult(); return; }
      if (d.pick) { S.overrides = api.togglePick(S.overrides, d.key, d.pick); notice(''); redraw(); return; }
      if (d.clearpick) { S.overrides = api.clearPick(S.overrides, d.clearpick); notice(''); redraw(); return; }
      if (d.applyscores || d.tiepick) {
        const key = d.applyscores || d.tiepick;
        try {
          if (d.tiepick) S.overrides = api.lockTie(S.data, S.m.base, S.overrides, key);
          else { const box = b.closest('[data-machine-game]'); S.overrides = api.applyScores(S.overrides, key, box.querySelector('[data-machine-score=a]').value, box.querySelector('[data-machine-score=b]').value); }
        } catch (err) { notice(err.message); return; }
        notice(''); redraw(); return;
      }
      switch (b.id) {
        case 'simLocked': S.lockedOnly = !S.lockedOnly; renderGames(); break;
        case 'simReset': case 'wiReset': {   // FFFL-UI5: the status line's Reset all is the same case; its button disappears at 0 picks, so the keyboard lands on the header's Reset all
          const fromStatus = b.id === 'wiReset';
          S.overrides = {}; notice(''); redraw();
          if (fromStatus && $('simReset')) $('simReset').focus({ preventScroll: true });
          break;
        }
        case 'simFavorites': S.overrides = modelFavorites(S.data, S.m.base, S.overrides); notice(''); redraw(); break;
        case 'simClearWeek': S.overrides = clearWeek(S.data, S.overrides, S.simWeek); notice(''); redraw(); break;
        case 'mobileResults': S.mobile = !S.mobile; renderResult(); break;
        case 'simExport': download(exportScenario(S.data, S.overrides), 'fffl-scenario.json'); break;
        case 'simImport': pickFile(x => { S.overrides = importScenario(S.data, x); notice(''); redraw(); }); break;
      }
    }
    function onChange(e) {
      const el = e.target;
      if (el.id === 'watchTeam') opts.setFocus(el.value);
    }
    VIEWS.forEach(v => { C[v].addEventListener('click', onClick); C[v].addEventListener('change', onChange); });

    // ---- first open: compute the baseline once (app.js:10), then render all four views ----
    function compute(input) {
      S.m = sharedBaseline(input);
      S.src = input;
      S.data = input.data; S.label = input.label;
      S.statusNote = (input.preview ? 'LOCAL PREVIEW · ' : '') + statusLine(S.data, S.label, S.m.base.runs);   // app.js:14 puts the prefix on imported snapshots
      S.watch = opts.getFocus();
      if (!S.keepWeek) S.simWeek = S.data.completedWeek + 1;   // app.js:10: a new snapshot starts at its next week, the same one keeps the tab
      S.keepWeek = false;
      skeleton();
      renderGames();
      if (Object.keys(S.overrides).length) scheduleSim(); else renderResult(S.m.base);   // app.js:65 onRender: carried picks get their conditional estimate, no picks show the baseline
      renderTeamViews();
    }
    // Drop the built result so the next open() builds again (as hybrid-impact.js, hybrid-managers.js and hybrid-data.js do when the input changes).
    function dropBuilt() {
      clearTimeout(S.timer); S.version++; terminateWorker();
      S.m = null; S.src = null; S.failed = false; S.pending = false; S.error = ''; S.forecast = null;
    }
    // Called by the preview on every switch to a new snapshot, whether or not a view is open: the picks follow the original's start() rule.
    function inputChanged(prev, next) {
      const built = !!S.m;
      S.overrides = carryOverrides(prev, next, S.overrides);
      S.keepWeek = sameSnapshot(prev, next) && (built || S.keepWeek);   // app.js:10 keeps the tab on every same-snapshot start(), also on a second switch before the view was rebuilt
      if (!sameSnapshot(prev, next)) S.mobile = false;
      dropBuilt();
    }
    function open(view) {
      S.active = view;
      if (S.m && S.src && S.src !== opts.getInput()) dropBuilt();   // a different input object than the one built from: build again
      if (S.m || S.computing || S.failed) return;
      const input = opts.getInput();
      if (!input) { S.failed = true; message('What-If and the team views need the published snapshot, and none could be loaded. Reload the page to try again.'); return; }
      S.computing = true;
      message('Computing the baseline forecast (' + RUNS.baseline.toLocaleString() + ' modeled seasons)…');
      setTimeout(() => {
        try { compute(opts.getInput() || input); }
        catch (err) { S.failed = true; message('The forecast could not be computed: ' + (err && err.message ? err.message : 'unknown error') + '. Reload the page to try again.'); }
        S.computing = false;
      }, 30);
    }
    function focusChanged(id) {
      S.watch = id;
      if (!S.m) return;
      renderTeamViews();
      renderResult();
    }
    return { open, focusChanged, inputChanged, isReady: () => !!S.m };
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
