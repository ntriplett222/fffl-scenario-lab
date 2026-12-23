/* FFFL-03b · Playoff picture, Standings, Power rankings and Results for the hybrid preview.
   Port of the UI that lives inline in app.js: overview :44 (with bracket :35 and matchupWeeks :36-43; the Standings view is the overview's third
   panel moved by distribute('overview',{standings:[2]}) at :31), cfpScore :45, rankings :46, loadPriorComparison :47, results / showWeek :58-59, and the
   data-team click handler :67. No calculation is re-derived: every number comes from the shared engine (FFFL.seeds, standings, cfps, projectedCFP,
   validate) or from the 20,000-run baseline that hybrid-scenario.js prepares (sharedBaseline, the same FFFL.forecast(d,{},20000) plus
   FFFL_ODDS.projectedSeeds the original runs at app.js:10-13). Only the Playoff picture needs that baseline: Standings, Power rankings and Results never
   start it (they read the finalized data only).

   Two parts in one file, like hybrid-scenario.js:
   1. Pure part: no DOM at load. Exports globalThis.FFFL_HYBRID_LEAGUE (works in a browser and under Node `vm`; see scripts/test-hybrid-league.mjs).
      Needs FFFL_HYBRID_SCENARIO (loaded first) and, at call time, globalThis.FFFL. Formatting helpers (esc, p, px, n, rec, deltaLabel) are the ones
      hybrid-scenario.js already exports (app.js:2 and :8 rules).
   2. UI part: defined only when `document` exists. FFFL_HYBRID_LEAGUE.mount({...}) renders into #overview, #standings, #rankings and #results.
      Data text is escaped with esc() before it reaches innerHTML; plain messages use textContent.

   Differences from the original, all stated in hybrid-preview.js (FFFL-03b manual checks): the Front Office grade table is not shown on Standings
   (a link to Front Office > Leaderboard is, choice B); Results has a "Not played yet" line on weeks after the completed week; tables have a hidden
   caption and header scopes; team names are <button type="button">; trend arrows and matchup bars carry text equivalents (aria-label, no extra visible text).
   Storage: this file never touches localStorage. The selected Results week is not persisted (as in the original). */
(function (root) {
  'use strict';
  const H = root.FFFL_HYBRID_SCENARIO;
  if (!H || typeof H.sharedBaseline !== 'function') return;   // hybrid-scenario.js must load first; the preview then reports this module as missing

  /* ===================== Pure part ===================== */
  const { esc, px, ch, cx, simNote, n, rec, deltaLabel } = H;
  function engine() {
    if (!root.FFFL) throw new Error('engine.js is not loaded');
    return root.FFFL;
  }

  // Wording, verbatim from app.js (:44 overview, :46 rankings, :47 loadPriorComparison, :58 results). Static strings; nothing here comes from data.
  const TEXT = Object.freeze({
    fieldTitle: 'Projected playoff picture',
    fieldSub: 'Each team gets one place. Seed odds show how often that team finished there. The top seven qualify.',
    fieldHeads: Object.freeze(['Seed / place', 'Team', 'Playoffs', 'Current', 'Chance of this seed', 'ESPN']),
    expectedSummary: 'Expected-score standings & records',
    expectedNote: 'If each remaining game finishes at its expected score, these are the resulting standings and records.',
    expectedHeads: Object.freeze(['Place', 'Team', 'Forecast record']),
    bracketTitle: 'Projected first round',
    watchTitle: 'Upcoming matchup watch',
    watchSub: 'Win probabilities, with any exact-score tie probability excluded from both sides.',
    watchEmpty: 'No upcoming matchups in this snapshot.',
    standingsTitle: 'Current standings',
    standingsSub: 'Division winners take seeds 1–2; all ties by total points for.',
    standingsHeads: Object.freeze(['Seed today', 'Team', 'Division', 'Record', 'PF', 'PA']),   // UI7b 5: Division (data.teams[].division) after Team
    gradesLink: 'Leaderboard',          // choice B: the grade table waits for FFFL-04
    gradesHref: 'index.html#foleague',
    rankingsTitle: 'CFP-style power rankings',
    historyTitle: 'Ranking history',
    historyNote: 'Historical ranking trend is computed from actual weekly results, not earlier projected rankings.',
    priorTitle: 'Weekly snapshot comparison',
    howTitle: 'How the ranking works',
    howMetrics: Object.freeze([['40%', 'All-play win rate'], ['30%', 'Strength of record'], ['20%', 'Points per game'], ['10%', 'Actual win rate']]),
    howNote: 'Strength-of-record (SOR) surplus = actual wins minus expected wins of a neutral team against the same weekly opponent scores, excluding both teams in each matchup (10 neutral teams). All four components are min–max normalized across the 12-team league before weighting; equal-valued components receive 0.5. Ties count half. Projected ranks normalize expected final metrics from the current independent score distributions, not a single projected bracket. This custom composite matches the original infographic methodology; it is not an official CFP formula.',
    resultsTitle: 'Weekly scores & schedule',
    resultsLabel: 'Week',
    notPlayed: 'Not played yet',                                      // FFFL-03b decision 2: the only added content
    computing: 'Computing the baseline forecast (' + H.RUNS.baseline.toLocaleString() + ' modeled seasons)…'   // same message as hybrid-scenario.js
  });
  // The three states of the weekly snapshot comparison (app.js:46 loading text, :47 the other two).
  const PRIOR = Object.freeze({
    loading: 'Loading previous-week archive…',
    none: 'No prior completed week.',
    unavailable: 'Previous-week archive unavailable. Ranking trends above still use completed game history.'
  });
  const rankingsSub = cw => 'Current ranks use finalized games; projected final rank uses expected scoring distributions, not playoff seeds. ' + (cw > 1 ? 'Since W' + (cw - 1) : 'Trend') + ' = change from Week ' +   // UI7b decision A: the note uses the header's name (week 1 keeps "Trend")
    (cw - 1) + ' to Week ' + cw + '. All weeks are recalculated using the same formula.';

  const fteam = (base, id) => base.teams.find(t => t.id === id);
  const dirOf = d => d > 0 ? 'up' : d < 0 ? 'down' : '';
  const spoken = d => d > 0 ? 'up ' + d : d < 0 ? 'down ' + (-d) : 'no change';   // text equivalent of a trend arrow

  // ---- Playoff picture (app.js:44, bracket :35, matchupWeeks :36-43) ----
  // m: the shared baseline model { data, base, projectedField, actual, ranking } (FFFL_HYBRID_SCENARIO.sharedBaseline).
  function overviewModel(m) {
    const { data, base, projectedField, actual } = m, s = projectedField;
    const field = s.map(t => {
      const a = actual.find(x => x.id === t.id), f = fteam(base, t.id), ep = data.standingsCheck[t.id].espnPlayoffPct;
      return { id: t.id, seed: t.seed, division: t.seed <= 2, cut: t.seed === 8, record: rec(a), chance: t.distribution[t.seed - 1], play: f.play, espn: FFFL_FORMAT.pct(ep) };
    });
    const expected = base.projected.map(t => ({ id: t.id, seed: t.seed, place: '#' + t.seed, record: rec(t) }));
    const bracket = {
      bye: { id: s[0].id, label: '#1 · BYE' },
      games: [[1, 6], [2, 5], [3, 4]].map(([a, b]) => ({ label: `#${a + 1} vs #${b + 1}`, a: s[a].id, b: s[b].id }))
    };
    const weeks = [...new Set(base.games.map(g => g.week))].map(week => ({
      week, games: base.games.filter(g => g.week === week).map(g => ({ a: g.a, b: g.b, pA: g.pA, pB: g.pB, bar: g.pA }))
    }));
    return { field, runs: base.runs, seed: base.seed, final: !!base.games && !base.games.length, expected, bracket, watch: { weeks, empty: weeks.length ? null : TEXT.watchEmpty } };
  }

  // ---- Standings (the overview's third panel, app.js:44) ----
  function standingsModel(data) {
    const E = engine();
    const division = id => (data.teams.find(x => x.id === id) || {}).division || '—';
    return E.seeds(E.standings(data)).map(t => ({ id: t.id, seed: t.seed, division: division(t.id), cut: t.seed === 8, record: rec(t), pf: t.pf, pa: t.pa }));
  }

  // ---- Power rankings (app.js:45-47) ----
  // Score shown to one decimal with half-even rounding of power*1000 (the 1e-9 tolerance absorbs float noise), copied exactly from app.js:45.
  function cfpScore(power) { let x = power * 1000, k = Math.floor(x), r = x - k; return ((Math.abs(r - .5) < 1e-9 ? (k % 2 ? k + 1 : k) : Math.round(x)) / 10).toFixed(1); }

  function rankingsModel(data) {
    const E = engine(), cw = data.completedWeek, ranking = E.cfps(data), projected = E.projectedCFP(data);
    const previous = cw > 1 ? E.cfps({ ...data, completedWeek: cw - 1 }) : [];
    const weeks = Array.from({ length: cw }, (_, i) => i + 1), history = weeks.map(w => E.cfps({ ...data, completedWeek: w })), recent = weeks.slice(-4);
    const hasPrev = cw > 1;
    const rows = ranking.map(t => {
      const old = previous.find(x => x.id === t.id), delta = old ? old.rank - t.rank : 0;
      return {
        id: t.id, rank: t.rank, prevRank: hasPrev ? (old?.rank ?? null) : null, delta, trend: deltaLabel(delta, '—'), trendSpoken: spoken(delta), dir: dirOf(delta),
        record: rec(t), allPlay: 100 * t.allPlay, sor: t.sor, sorText: FFFL_FORMAT.signed(t.sor, 2), pf: t.pf, score: cfpScore(t.power),
        projectedRank: projected.find(x => x.id === t.id).rank
      };
    });
    const hrows = ranking.map(t => {
      const ranks = recent.map(w => history[w - 1].find(x => x.id === t.id).rank), delta = ranks[0] - ranks.at(-1);
      return { id: t.id, ranks, delta, movement: deltaLabel(delta, '—'), movementSpoken: spoken(delta), dir: dirOf(delta) };
    });
    return {
      hasPrev, ranking,
      // UI7b 6: the change columns say what they compare against: "Since W<cw-1>" (rank change from the previous week) and "Since W<first of the shown weeks>"; with nothing to compare against (week 1) the old names stay
      columns: ['Rank', 'Team', ...(hasPrev ? ['W' + (cw - 1)] : []), hasPrev ? 'Since W' + (cw - 1) : 'Trend', 'Record', 'All-play', 'SOR surplus', 'PF', 'Score', 'W' + data.regularSeasonWeeks + ' projected rank'],
      sub: rankingsSub(cw), rows,
      history: { columns: ['Team', ...recent.map(w => 'W' + w), recent.length > 1 ? 'Since W' + recent[0] : 'Movement'], weeks: recent, rows: hrows }
    };
  }

  // ---- Weekly snapshot comparison (app.js:47) ----
  const priorUrl = data => 'data/history/week-' + (data.completedWeek - 1) + '.json';
  // old: the validated previous-week snapshot; ranking: FFFL.cfps(data) rows (the table keeps their order).
  function priorComparisonModel(data, old, ranking) {
    const ps = engine().standings(old);
    return {
      columns: ['Team', 'W' + old.completedWeek + ' record', 'W' + data.completedWeek + ' record', 'PF added', 'ESPN odds then', 'ESPN odds now', 'Odds Δ'],
      rows: ranking.map(t => {
        const o = ps.find(x => x.id === t.id), a = old.standingsCheck[t.id].espnPlayoffPct, b = data.standingsCheck[t.id].espnPlayoffPct, delta = a == null || b == null ? null : b - a;
        return {
          id: t.id, oldRecord: rec(o), record: rec(t), pfAdded: t.pf - o.pf, then: a, now: b, delta,
          deltaText: delta == null ? '—' : FFFL_FORMAT.pp(delta), dir: dirOf(delta)
        };
      }),
      note: old.sourceNotes?.[0] || 'Archived source snapshot.',
      noteLabel: 'Week ' + old.completedWeek + ' archive note: '   // UI7b 6: the note is the archive's own text; the label says whose it is
    };
  }
  // fetchFn: (url, {cache}) => Promise<{ok, json()}> (the browser's fetch). Resolves to { state:'none'|'ok'|'unavailable', text?, model? } and never rejects:
  // a missing, unreadable or invalid archive (or any error while building the rows) is the original's "unavailable" state.
  async function loadPrior(data, ranking, fetchFn) {
    if (data.completedWeek < 2) return { state: 'none', text: PRIOR.none };
    try {
      const r = await fetchFn(priorUrl(data), { cache: 'no-cache' });
      if (!r.ok) throw new Error('No archived snapshot');
      const old = engine().validate(await r.json());
      return { state: 'ok', model: priorComparisonModel(data, old, ranking) };
    } catch (e) { return { state: 'unavailable', text: PRIOR.unavailable }; }
  }

  // ---- Results (app.js:58-59) ----
  // One option per week; each carries its games. Scores are shown as they are (0 stays 0); a missing score is '—'. Weeks after the completed week
  // are flagged notPlayed (decision 2): the page prints "Not played yet" above their games, and no projected score is shown.
  function resultsModel(data) {
    const cw = data.completedWeek;
    return {
      defaultWeek: cw,
      options: data.weeks.map(w => ({
        week: w.week, label: 'Week ' + w.week + (w.week <= cw ? ' · final' : ''), final: w.week <= cw, notPlayed: w.week > cw, selected: w.week === cw,
        games: w.games.map(g => {
          // UI7b 7: result 'a' | 'b' | 'tie' for a played week with two numeric scores, else null (an unplayed week has no winner and no margin); scores print with one decimal.
          const sa = g.scoreA ?? '—', sb = g.scoreB ?? '—', done = w.week <= cw && typeof sa === 'number' && typeof sb === 'number';
          const result = !done ? null : sa > sb ? 'a' : sb > sa ? 'b' : 'tie';
          return { a: g.a, b: g.b, scoreA: sa, scoreB: sb, textA: typeof sa === 'number' ? n(sa) : String(sa), textB: typeof sb === 'number' ? n(sb) : String(sb),
            result, margin: !done ? '' : result === 'tie' ? 'Tie' : 'by ' + n(Math.abs(sa - sb)) };
        })
      }))
    };
  }

  const api = {
    TEXT, PRIOR, rankingsSub, spoken,
    overviewModel, standingsModel, cfpScore, rankingsModel, priorUrl, priorComparisonModel, loadPrior, resultsModel
  };
  root.FFFL_HYBRID_LEAGUE = api;

  /* ===================== UI part (browser only) ===================== */
  if (typeof document === 'undefined') return;

  api.mount = function mount(opts) {
    const C = opts.containers, VIEWS = ['overview', 'standings', 'rankings', 'results'];
    const S = { done: {}, computing: false, failed: false, noInput: false, data: null, focus: null, active: null, src: null };
    const $ = id => document.getElementById(id);
    const name = id => esc(S.data.teams.find(t => t.id === id).name), plainName = id => S.data.teams.find(t => t.id === id).name;
    const link = id => `<button type="button" class="pv-link ds-team" data-team="${esc(id)}">${name(id)}</button>`;
    const metric = (a, b) => `<div class="pv-metric"><b>${a}</b><span>${b}</span></div>`;
    const panel = (title, body, sub = '') => `<section class="panel hybrid-card pv-panel"><h2 class="ribbon">${esc(title)}</h2>${sub ? `<p>${esc(sub)}</p>` : ''}${body}</section>`;
    // A trend arrow keeps its visible text; the spoken form ("up 2") is its accessible name.
    const arrow = (text, said) => `<span role="img" aria-label="${esc(said)}">${esc(text)}</span>`;
    // Scrollable region with a hidden caption (the table's accessible name and the cut-line note) and column-header scopes.
    function table(caption, heads, rows, label) {
      return `<div class="table-region" role="region" tabindex="0" aria-label="${esc(label)}"><table class="simple-table lg-table"><caption class="pv-sr">${esc(caption)}</caption>` +
        `<thead><tr>${heads.map(h => `<th scope="col">${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows.join('')}</tbody></table></div>`;
    }
    function message(view, text) {
      const s = document.createElement('section'), q = document.createElement('p');
      s.className = 'panel hybrid-card pv-panel'; q.textContent = text; s.appendChild(q);
      C[view].replaceChildren(s);
    }

    // UI1 1.9: class "focused" on every table row and card (.pv-match, .pv-metric) that holds a team button for the focus team. Views are cached, so the classes are
    // toggled in the existing DOM (no rebuild); called after every render, after the async weekly comparison loads, and from focusChanged.
    function mark(id) {
      const f = id !== undefined ? id : opts.getFocus ? opts.getFocus() : S.focus;
      VIEWS.forEach(v => {
        if (!C[v] || typeof C[v].querySelectorAll !== 'function') return;   // a container without a DOM (Node tests with fake containers) has nothing to mark
        C[v].querySelectorAll('tr, .pv-match, .pv-metric').forEach(x => {
          x.classList.toggle('focused', f != null && Array.from(x.querySelectorAll('button[data-team]')).some(b => b.dataset.team === f));
        });
        C[v].querySelectorAll('button.ds-team[data-team]').forEach(b => b.classList.toggle('ds-team-focus', f != null && b.dataset.team === f));
      });
    }

    // ---- Playoff picture ----
    function overviewHtml(m) {
      const om = overviewModel(m), cut = ' Rows from seed 8 down are outside the playoff field.';
      const field = table('Projected playoff picture: playoff odds, current record, chance of this seed and ESPN odds for each team.' + cut, TEXT.fieldHeads, om.field.map(r =>
        `<tr class="${r.cut ? 'cut' : ''}"><td class="pos">${r.seed}</td><td>${link(r.id)} ${r.division ? '<span class="pv-chip">Division</span>' : ''}</td><td class="pv-odds">${cx(r.play, om.runs)}</td>` +
        `<td>${esc(r.record)}</td><td>${cx(r.chance, om.runs)}</td><td>${esc(r.espn)}</td></tr>`), 'Projected playoff picture');
      const expected = table('Expected-score standings and forecast records.', TEXT.expectedHeads, om.expected.map(r =>
        `<tr><td>${esc(r.place)}</td><td>${link(r.id)}</td><td>${esc(r.record)}</td></tr>`), 'Expected-score standings');
      const b = om.bracket;
      const bracket = `<div class="pv-bracket">${metric(link(b.bye.id), esc(b.bye.label))}` +
        b.games.map(g => `<div class="pv-metric"><span>${esc(g.label)}</span><b>${link(g.a)}</b><span>vs.</span><b>${link(g.b)}</b></div>`).join('') + '</div>';
      const watch = om.watch.empty ? `<p class="pv-muted">${esc(om.watch.empty)}</p>` : `<div class="pv-weeks">${om.watch.weeks.map(w => `<section><h3>Week ${w.week}</h3>` + w.games.map(g =>
        // UI7a design 7: team A's share (pA) fills from the left in teal, team B's (pB) from the right in gold; the tie remainder is the neutral gap between them. Each team's name and % sit at its end of the bar.
        `<div class="pv-match"><div class="pv-ends"><span class="pv-end pv-end-a">${link(g.a)} <b class="pv-odds">${cx(g.pA, om.runs)}</b></span><span class="pv-end pv-end-b"><b class="pv-odds">${cx(g.pB, om.runs)}</b> ${link(g.b)}</span></div>` +
        `<div class="pv-bar pv-split" role="img" aria-label="${esc('Win probability: ' + plainName(g.a) + ' ' + ch(g.pA, om.runs) + ', ' + plainName(g.b) + ' ' + ch(g.pB, om.runs))}"><i class="pv-seg pv-seg-a" style="width:${Number(g.pA)}%"></i><i class="pv-seg pv-seg-b" style="width:${Number(g.pB)}%"></i></div></div>`).join('') + '</section>').join('')}</div>` + simNote(om);
      return panel(TEXT.fieldTitle, field + simNote(om) + `<details class="pv-details"><summary>${esc(TEXT.expectedSummary)}</summary><p>${esc(TEXT.expectedNote)}</p>${expected}</details>`, TEXT.fieldSub) +
        panel(TEXT.bracketTitle, bracket) + panel(TEXT.watchTitle, watch, TEXT.watchSub);
    }
    function openOverview(input) {
      if (H.hasBaseline(input)) { C.overview.innerHTML = overviewHtml(H.sharedBaseline(input)); S.done.overview = true; mark(); return; }
      if (S.computing || S.failed) return;
      S.computing = true;
      message('overview', TEXT.computing);
      setTimeout(() => {
        const cur = opts.getInput();
        if (cur && cur !== input) { S.computing = false; S.data = cur.data; S.src = cur; openOverview(cur); return; }   // the snapshot changed while waiting: build for the new one
        try { C.overview.innerHTML = overviewHtml(H.sharedBaseline(input)); S.done.overview = true; mark(); }
        catch (err) { S.failed = true; message('overview', 'The forecast could not be computed: ' + (err && err.message ? err.message : 'unknown error') + '. Reload the page to try again.'); }
        S.computing = false;
      }, 30);
    }

    // ---- Standings ----
    function renderStandings() {
      const rows = standingsModel(S.data), cut = ' Rows from seed 8 down are outside the playoff field.';
      C.standings.innerHTML = panel(TEXT.standingsTitle, table('Current standings by seed today.' + cut, TEXT.standingsHeads, rows.map(r =>
        `<tr class="${r.cut ? 'cut' : ''}"><td class="pos">${r.seed}</td><td>${link(r.id)}</td><td>${esc(r.division)}</td><td>${esc(r.record)}</td><td>${n(r.pf)}</td><td>${n(r.pa)}</td></tr>`), 'Current standings') +
        `<div class="action-row pv-grades"><a class="button" href="${esc(TEXT.gradesHref)}">${esc(TEXT.gradesLink)}</a></div>`, TEXT.standingsSub);
    }

    // ---- Power rankings ----
    function priorHtml(pm) {
      return table('Change since the previous week for each team: records, points for added and ESPN playoff odds.', pm.columns, pm.rows.map(r =>
        `<tr><td>${link(r.id)}</td><td>${esc(r.oldRecord)}</td><td>${esc(r.record)}</td><td>${n(r.pfAdded)}</td><td>${px(r.then)}</td><td>${px(r.now)}</td><td class="${r.dir}">${esc(r.deltaText)}</td></tr>`),
      'Weekly snapshot comparison') + `<p>${esc(pm.noteLabel + pm.note)}</p>`;
    }
    function renderRankings() {
      const rm = rankingsModel(S.data), d = S.data;
      const main = table('Power rankings: rank, previous rank, trend, record, all-play rate, strength-of-record surplus, points for, score and projected final rank.', rm.columns, rm.rows.map(r =>
        `<tr><td class="pos">${r.rank}</td><td>${link(r.id)}</td>${rm.hasPrev ? `<td>${r.prevRank == null ? '—' : r.prevRank}</td>` : ''}<td class="${r.dir}">${arrow(r.trend, r.trendSpoken)}</td>` +
        `<td>${esc(r.record)}</td><td>${px(r.allPlay)}</td><td>${esc(r.sorText)}</td><td>${n(r.pf)}</td><td>${esc(r.score)}</td><td>#${r.projectedRank}</td></tr>`), 'Power rankings');
      const hist = table('Rank of each team in each of the last four weeks, and movement over those weeks.', rm.history.columns, rm.history.rows.map(r =>
        `<tr><td>${link(r.id)}</td>${r.ranks.map((k, i) => `<td class="${i === r.ranks.length - 1 ? 'pos' : ''}">#${k}</td>`).join('')}<td class="${r.dir}">${arrow(r.movement, r.movementSpoken)}</td></tr>`), 'Ranking history');
      C.rankings.innerHTML = panel(TEXT.rankingsTitle, main, rm.sub) +
        panel(TEXT.historyTitle, hist + `<p>${esc(TEXT.historyNote)}</p>`) +
        panel(TEXT.priorTitle, `<div id="lgPrior"><p>${esc(PRIOR.loading)}</p></div>`) +
        panel(TEXT.howTitle, `<div class="pv-metrics">${TEXT.howMetrics.map(([a, b]) => metric(esc(a), esc(b))).join('')}</div><p>${esc(TEXT.howNote)}</p>`);
      const el = $('lgPrior');
      loadPrior(d, rm.ranking, (url, o) => fetch(url, o)).then(res => {
        const cur = opts.getInput();
        if (!cur || cur.data !== d || $('lgPrior') !== el) return;
        if (res.state === 'ok') { el.innerHTML = priorHtml(res.model); mark(); } else el.textContent = res.text;
      });
    }

    // ---- Results ----
    function renderResults() {
      const rm = resultsModel(S.data);
      // UI7b 7: "‹ Previous week" / "Next week ›" real buttons beside the select (the arrows are decoration, the name is the words)
      C.results.innerHTML = panel(TEXT.resultsTitle, `<div class="controls pv-controls"><button type="button" id="lgPrevWeek" class="pv-weekstep"><span aria-hidden="true">‹</span> Previous week</button>` +
        `<select id="lgWeek" aria-label="${esc(TEXT.resultsLabel)}">` +
        rm.options.map(o => `<option ${o.selected ? 'selected' : ''} value="${o.week}">${esc(o.label)}</option>`).join('') +
        '</select><button type="button" id="lgNextWeek" class="pv-weekstep">Next week <span aria-hidden="true">›</span></button></div><div id="lgWeekResults"></div>');
      showWeek(rm.defaultWeek, rm);
    }
    // The one way a week is shown (the select, the buttons and the first render all come here): it also puts the select on that week and disables the button at either end.
    function showWeek(week, rm) {
      const R = rm || resultsModel(S.data), i = R.options.findIndex(x => x.week === week), o = R.options[i], el = $('lgWeekResults');
      if (!o || !el) return;
      const sel = $('lgWeek'), prev = $('lgPrevWeek'), next = $('lgNextWeek');
      if (sel) sel.value = String(week);
      if (prev) prev.disabled = i <= 0;
      if (next) next.disabled = i >= R.options.length - 1;
      // winner's name and score bold (pv-win), loser's muted (pv-lose), a tie neither; an unplayed week has no result, so no class and no margin
      const line = (id, text, side, res) => `<div class="pv-line${!res ? '' : res === 'tie' ? ' ds-tie' : res === side ? ' pv-win' : ' pv-lose'}"><strong>${link(id)}</strong><span class="pv-score">${esc(text)}</span></div>`;
      el.innerHTML = (o.notPlayed ? `<p class="pv-notplayed">${esc(TEXT.notPlayed)}</p>` : '') +
        `<div class="pv-games">${o.games.map(g => `<div class="pv-match">${line(g.a, g.textA, 'a', g.result)}${line(g.b, g.textB, 'b', g.result)}` +
          `${g.result ? `<p class="pv-margin">${esc(g.margin)}</p>` : ''}</div>`).join('')}</div>`;
      mark();
    }
    function stepWeek(dir, btn) {
      const sel = $('lgWeek'); if (!sel) return;
      const rm = resultsModel(S.data), t = rm.options[rm.options.findIndex(x => x.week === +sel.value) + dir];
      if (!t) return;
      showWeek(t.week, rm);
      if (btn && btn.disabled && typeof sel.focus === 'function') sel.focus();   // the pressed button just reached its end and is disabled: keep keyboard focus on the page
    }

    // ---- events (app.js:67-68) ----
    function onClick(e) {
      const b = e.target.closest('button');
      if (b && (b.id === 'lgPrevWeek' || b.id === 'lgNextWeek')) { stepWeek(b.id === 'lgPrevWeek' ? -1 : 1, b); return; }
      if (!b || !b.dataset.team) return;
      opts.setFocus(b.dataset.team); opts.navigate('team');
      // The pressed button stays in a view that is about to be hidden: put keyboard focus on the page container (tabindex -1), as the 03a views do.
      const page = document.getElementById('ported-page');
      if (page) page.focus({ preventScroll: true });
    }
    function onChange(e) { if (e.target.id === 'lgWeek') showWeek(+e.target.value); }
    VIEWS.forEach(v => { C[v].addEventListener('click', onClick); C[v].addEventListener('change', onChange); });

    // ---- open: render a view the first time it is shown ----
    function open(view) {
      S.active = view;
      // A different input object than the one the views were built from (a new snapshot was loaded): drop what was built, so each view builds again from the new one.
      const now = opts.getInput();
      if (now && S.src && S.src !== now) { S.done = {}; S.failed = false; S.noInput = false; S.src = null; }
      if (!VIEWS.includes(view) || S.done[view]) { if (S.done[view]) mark(); return; }   // a cached view: bring its highlight up to date
      const input = now;
      if (!input) {
        if (!S.noInput) { S.noInput = true; VIEWS.forEach(v => message(v, 'The league views need the published snapshot, and none could be loaded. Reload the page to try again.')); }
        return;
      }
      S.data = input.data; S.src = input;
      try {
        if (view === 'overview') { openOverview(input); return; }
        if (view === 'standings') renderStandings();
        else if (view === 'rankings') renderRankings();
        else renderResults();
        S.done[view] = true; mark();
      } catch (err) {
        S.done[view] = true;
        message(view, 'This view could not be built: ' + (err && err.message ? err.message : 'unknown error') + '. Reload the page to try again.');
      }
    }
    // UI1 1.9: the league views follow the team focus with the class "focused" only (no text change); the cached DOM is updated in place.
    function focusChanged(id) { S.focus = id; mark(id); }
    return { open, focusChanged, isReady: view => !!S.done[view] };
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
