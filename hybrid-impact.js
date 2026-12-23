/* FFFL-03c · Live impact for the hybrid preview (route #impact). Port of liveExplanation() (app.js:17) and its unavailable text (app.js:31).
   Nothing is re-derived: the live side is the shared 20,000-run baseline (FFFL_HYBRID_SCENARIO.sharedBaseline, the original's `base`), the comparison
   side is one extra FFFL.forecast(copy of the input without liveModel, {}, 20000) with the original's arguments, computed only when Live impact first
   opens (pregameForecast, memoized per input) and reused afterwards. The forecast is seeded, so the same input gives the same numbers as the original.
   The wording is the original's, copied verbatim (TEXT; scripts/test-hybrid-impact.mjs checks each string against app.js).

   Two parts in one file, like hybrid-league.js and hybrid-managers.js:
   1. Pure part: no DOM at load. Exports globalThis.FFFL_HYBRID_IMPACT (works in a browser and under Node `vm`; see scripts/test-hybrid-impact.mjs).
      Needs FFFL_HYBRID_SCENARIO (loaded first) and, at call time, globalThis.FFFL.
   2. UI part: defined only when `document` exists. FFFL_HYBRID_IMPACT.mount({...}) renders into one container. Team names and states are escaped with
      esc() before they reach innerHTML; the percentage cells are already escaped by px(), exactly as in the original. This file keeps no state beyond the
      in-memory view and writes nothing to browser storage. It holds no identity field. */
(function (root) {
  'use strict';
  const H = root.FFFL_HYBRID_SCENARIO;
  if (!H || typeof H.sharedBaseline !== 'function') return;   // hybrid-scenario.js must load first; the preview then reports this module as missing

  /* ===================== Pure part ===================== */
  const { esc, px, cx, simNote, n } = H;
  function engine() {
    if (!root.FFFL) throw new Error('engine.js is not loaded');
    return root.FFFL;
  }

  // Wording. The first six entries are copied from app.js:17 (panel title, intro, headers, closing note) and app.js:31 (unavailable); the rest is preview-only.
  const TEXT = Object.freeze({
    title: 'Live scoring impact',
    intro: 'Same-snapshot comparison: live-conditioned playoff odds versus the pregame-only model with the same current starter projections. This is not a change since the previous poll and does not isolate individual player causality. Unavailable teams fall back to pregame assumptions.',
    heads: Object.freeze(['Team', 'State', 'Earned', 'ESPN finish', 'Weight remaining', 'Pregame', 'Live', 'Impact']),
    note: 'The model narrows score uncertainty as starters finish; the NFL clock is a proxy, and forecasts assume current lineups. A completed team score is locked only after reconciliation.',
    unavailable: 'Live scoring details are unavailable for this snapshot.',
    // Preview-only wording (not in app.js):
    tableCaption: 'Live scoring impact by team, sorted by the size of the change in playoff odds (percentage points)',
    tableLabel: 'Live scoring impact table',
    computing: 'Computing the pregame comparison forecast (' + H.RUNS.baseline.toLocaleString() + ' modeled seasons)…',   // shown once, while the extra forecast runs
    noLive: "No live scoring yet: each team's change appears here once games start.",   // UI7a design 10: replaces the table while every change is 0.0 pp
    showAll: 'Show all teams',
    noInput: 'Live impact needs the published snapshot, which could not be loaded. Reload the page to try again.'
  });

  // app.js:17: `if(!data.liveModel)return ''`
  function hasLive(data) { return !!(data && data.liveModel); }

  // The comparison forecast of app.js:17: the input without liveModel, forecast with the same arguments as the baseline (app.js:10). Memoized per input
  // data object, so it runs once per input however often Live impact opens. A failure is not cached.
  const pregames = new WeakMap();
  function hasPregame(data) { return !!data && pregames.has(data); }
  function pregameForecast(data) {
    let c = pregames.get(data);
    if (!c) {
      const E = engine(), pre = E.copy(data);
      delete pre.liveModel;
      c = E.forecast(pre, {}, H.RUNS.baseline);
      pregames.set(data, c);
    }
    return c;
  }

  // R4 (UI8c): the up/down class follows the ROUNDED text of the cell, so -0.04 ("0.0 pp") gets no class, like an exact 0.
  function impactClass(diff) {
    const c = root.FFFL_FORMAT.pp(diff).charAt(0);
    return c === '+' ? 'up' : c === '−' ? 'down' : '';
  }

  // Rows exactly as app.js:17 builds them. m: the shared baseline model ({ data, base, ... }); compare: the pregame forecast. Sorted by absolute impact,
  // largest first (Array sort is stable, so equal impacts keep the forecast's team order as in the original).
  function impactModel(m, compare) {
    const states = m.data.liveModel.teams, names = new Map(m.data.teams.map(t => [t.id, t.name]));
    return m.base.teams.map(t => {
      const p = compare.teams.find(x => x.id === t.id), s = states[t.id], diff = t.play - p.play;
      return { t, p, s, diff };
    }).sort((a, b) => Math.abs(b.diff) - Math.abs(a.diff)).map(({ t, p, s, diff }) => { const noise = root.FFFL_FORMAT.withinNoise(t.play, m.base.runs, p.play, compare.runs); return {
      id: t.id,
      name: names.get(t.id),
      state: `${s.state} · ${s.counts.final}/${s.starterCount} done`,
      earned: s.score == null ? '—' : n(s.score),
      espnFinish: s.projected == null ? '—' : n(s.projected),
      weight: s.remainingFraction == null ? '—' : px(s.remainingFraction * 100),
      pregame: cx(p.play, compare.runs),
      live: cx(t.play, m.base.runs),
      diff,
      impact: root.FFFL_FORMAT.pp(diff),
      noise,
      cls: noise ? 'noise' : impactClass(diff)   // a change inside the simulation noise is greyed, with no up or down colour
    }; });
  }

  // UI7a design 10: true when no live scoring has moved any team, i.e. every row's change displays as 0.0 pp (a change of -0.04 shows "0.0 pp", so it counts as none). The test reads the same formatter as the cell, so the two always agree.
  function isFlat(rows) { return rows.length > 0 && rows.every(r => root.FFFL_FORMAT.pp(r.diff) === '0.0 pp'); }

  const api = { TEXT, hasLive, hasPregame, pregameForecast, impactModel, isFlat };
  root.FFFL_HYBRID_IMPACT = api;

  /* ===================== UI part (browser only) ===================== */
  if (typeof document === 'undefined') return;

  api.mount = function mount(opts) {
    const C = opts.container;
    const S = { input: null, built: false, computing: false, failed: false, noInput: false };
    function message(text) {
      const s = document.createElement('section'), p = document.createElement('p');
      s.className = 'panel hybrid-card pv-panel'; p.textContent = text; s.appendChild(p);
      C.replaceChildren(s);
    }
    function unavailable() {
      C.innerHTML = `<section class="panel hybrid-card pv-panel"><h2 class="ribbon">${esc(TEXT.title)}</h2><p>${esc(TEXT.unavailable)}</p></section>`;
    }
    // UI8b design 3: the team name is a span with class ds-team; ds-team-focus marks the focus team (opts.getFocus() at render, focusChanged() afterwards, in place).
    const teamClass = id => 'ds-team' + (typeof opts.getFocus === 'function' && opts.getFocus() === id ? ' ds-team-focus' : '');
    function tableHtml(rows, sim) {
      const head = TEXT.heads.map(h => `<th scope="col">${esc(h)}</th>`).join('');
      const body = rows.map(r => `<tr><td><span class="${teamClass(r.id)}">${esc(r.name)}</span></td><td>${esc(r.state)}</td><td>${r.earned}</td><td>${r.espnFinish}</td><td>${r.weight}</td>` +
        `<td>${r.pregame}</td><td>${r.live}</td><td class="${r.cls}">${esc(r.impact)}${r.noise ? ' <small class="noise-tag">within noise</small>' : ''}</td></tr>`).join('');
      return `<div class="table-region" role="region" tabindex="0" aria-label="${esc(TEXT.tableLabel)}"><table class="simple-table lg-table im-table">` +
        `<caption class="pv-sr">${esc(TEXT.tableCaption)}</caption><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table></div>` + simNote(sim);
    }
    // Design 10: with no live movement one line replaces the table and the 12 rows (still sorted by impact size) stay one click away; otherwise the table as before.
    function bodyHtml(rows, sim) {
      return isFlat(rows) ? `<p class="pv-small im-note">${esc(TEXT.noLive)}</p><details class="pv-details im-all"><summary>${esc(TEXT.showAll)}</summary>${tableHtml(rows, sim)}</details>` : tableHtml(rows, sim);
    }
    function build(input) {
      const m = H.sharedBaseline(input), rows = impactModel(m, pregameForecast(input.data));
      C.innerHTML = `<section class="panel hybrid-card pv-panel"><h2 class="ribbon">${esc(TEXT.title)}</h2><p>${esc(TEXT.intro)}</p>${bodyHtml(rows, m.base)}` +
        `<p class="pv-small">${esc(TEXT.note)}</p></section>`;
      S.built = true;
    }
    function failed(err) {
      S.failed = true;
      message('The Live impact view could not be built: ' + (err && err.message ? err.message : 'unknown error') + '. Reload the page to try again.');
    }

    // open: render the first time the view is shown. Without liveModel nothing is computed at all.
    function open() {
      const input = opts.getInput();
      if (!input) { if (!S.noInput) { S.noInput = true; message(TEXT.noInput); } return; }
      if (S.input !== input) { S.input = input; S.built = false; S.computing = false; S.failed = false; S.noInput = false; }
      if (S.built || S.computing || S.failed) return;
      if (!hasLive(input.data)) { unavailable(); S.built = true; return; }
      if (H.hasBaseline(input) && hasPregame(input.data)) { try { build(input); } catch (err) { failed(err); } return; }
      S.computing = true;
      message(TEXT.computing);
      setTimeout(() => {
        try { build(input); } catch (err) { failed(err); }
        S.computing = false;
      }, 30);
    }
    // A focus change does not draw the view again: the focus mark moves in place (the team is found by its name, which is unique in a league).
    function focusChanged(id) {
      if (typeof C.querySelectorAll !== 'function') return;
      const t = S.input && S.input.data && S.input.data.teams ? S.input.data.teams.find(x => x.id === id) : null, name = t ? t.name : null;
      C.querySelectorAll('.ds-team').forEach(s => s.classList.toggle('ds-team-focus', name != null && s.textContent === name));
    }
    return { open, focusChanged };
  };
})(globalThis);
