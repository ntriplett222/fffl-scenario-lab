/* FFFL-04b · Managers comparison for the hybrid preview (public data only).
   A searchable, sortable 12-team table that leads with standing, record and points, a Compare checkbox per team, and side-by-side comparison cards
   that link each team to its Front Office evidence. Design reference: FFFL-Scenario-Lab-Hybrid.html leagueTable :1149-1166, managerDetail :1256-1263,
   managers :1264-1272, handlers :1363-1370. The original app has no Managers view; this is a preview-only route (#managers).

   Nothing is re-derived. Record, PF, PA and the current seed come from FFFL.seeds(FFFL.standings(data)); projected place and playoff odds come from the
   shared 20,000-run baseline (FFFL_HYBRID_SCENARIO.sharedBaseline, the same one the Playoff picture and the team views use); the streak is read from the
   finalized games (engine.js standings keeps only each team's own scores, so the result is taken from d.weeks); Front Office figures are read from
   data/front-office.json as published, after the same checks front-office.js:15 applies. Grades are not recomputed: the cards show evidence coverage and
   link to the Report card, which renders the grades.

   The public files hold no manager-identity field, so the Manager column reads "Needs league access" in every row until FFFL-05 provides approved
   manager fields. It is not searched; the shared table helper (hybrid-preview.js enhanceTables) sorts every column of the table, this one included, and keeps no sort of its own here. Roster slots and transaction timestamps are not published either and are not shown.

   Two parts in one file, like hybrid-league.js:
   1. Pure part: no DOM at load. Exports globalThis.FFFL_HYBRID_MANAGERS (works in a browser and under Node `vm`; see scripts/test-hybrid-managers.mjs).
      Needs FFFL_HYBRID_SCENARIO (loaded first) and, at call time, globalThis.FFFL.
   2. UI part: defined only when `document` exists. FFFL_HYBRID_MANAGERS.mount({...}) renders into one container. Data text is escaped with esc()
      before it reaches innerHTML. This file keeps all state in memory only: the selection is not persisted and nothing is written to browser storage. */
(function (root) {
  'use strict';
  const H = root.FFFL_HYBRID_SCENARIO;
  if (!H || typeof H.sharedBaseline !== 'function') return;   // hybrid-scenario.js must load first; the preview then reports this module as missing

  /* ===================== Pure part ===================== */
  const { esc, px, n, rec } = H;
  function engine() {
    if (!root.FFFL) throw new Error('engine.js is not loaded');
    return root.FFFL;
  }

  // Acquisition source labels, copied from front-office.js:5 (srcNames).
  const SOURCE_NAMES = Object.freeze({ draft: 'Draft', keeper: 'Keeper', waiver: 'Waivers', free_agent: 'Free agency', trade: 'Trade', unknown: 'Unverified source' });
  const SOURCE_ORDER = Object.freeze(['draft', 'keeper', 'waiver', 'free_agent', 'trade', 'unknown']);
  const ACQUIRED = Object.freeze(['waiver', 'free_agent', 'trade']);          // the stints that count as acquisitions
  const sourceLabel = k => SOURCE_NAMES[k] || 'Unknown';

  // Wording. Static strings; nothing here comes from data.
  const TEXT = Object.freeze({
    pageTitle: 'League managers',
    sub: 'Compare all 12 teams. Select teams to see them side by side and open their Front Office evidence.',
    tableTitle: 'All league teams',
    tableCaption: 'All league teams: projected seed, team, manager, division, record, points for, points against, streak and playoff odds. Use the Compare checkbox to add a team to the comparison below.',
    seedNote: 'Seed is the projected place from the 20,000-run baseline, the same one the Playoff picture uses. Seed today (record, then points for) is on each comparison card.',
    searchLabel: 'Find a team or division',
    searchPlaceholder: 'Search all 12',
    clearSelection: 'Clear selection',
    emptySearch: 'No managers match that search.',
    managerHead: 'Manager',
    managerPlaceholder: 'Needs league access',
    compareHead: 'Compare',
    heads: Object.freeze([['seed', 'Seed'], ['name', 'Team'], ['division', 'Division'], ['record', 'Record'], ['pf', 'Points for'], ['pa', 'Points against'], ['streak', 'Streak'], ['odds', 'Playoff odds']]),
    comparisonTitle: 'Manager comparison',
    comparisonSub: 'Keep multiple managers visible side by side.',
    comparisonEmpty: 'Select a team from the league table to compare managers.',
    breakdown: 'Open manager breakdown',
    cardLinks: Object.freeze([['frontoffice', 'Report card'], ['fomoves', 'Roster moves'], ['foopportunity', 'Skill & opportunity']]),
    foLoading: 'Loading Front Office evidence…',
    foUnavailable: 'Front Office data is unavailable, so acquisitions, departures, trades, points by source, coverage and the roster are not shown. Open the Report card to try again.',
    noInput: 'The Managers view needs the published snapshot, and none could be loaded. Reload the page to try again.',
    computing: 'Computing the baseline forecast (' + H.RUNS.baseline.toLocaleString() + ' modeled seasons)…'   // same message as hybrid-league.js
  });
  const rosterNote = week => 'Roster at Week ' + week + ' from weekly snapshots; lineup slots need league access';
  const staleNote = (fw, dw) => 'Front Office data covers week ' + fw + ', not week ' + dw + '.';

  // ---- streak ----
  // The trailing run of identical results over the finalized games (d.weeks.slice(0, d.completedWeek), the games FFFL.standings counts):
  // "W3", "L1" or "T1"; "—" when the team has no finalized game. engine.js keeps only each team's own scores (history), so the results come from the games.
  function streak(data, id) {
    let kind = null, len = 0;
    for (const wk of data.weeks.slice(0, data.completedWeek)) {
      for (const g of wk.games) {
        if (g.a !== id && g.b !== id) continue;
        const mine = g.a === id ? g.scoreA : g.scoreB, theirs = g.a === id ? g.scoreB : g.scoreA;
        const r = mine > theirs ? 'W' : mine < theirs ? 'L' : 'T';
        if (r === kind) len++; else { kind = r; len = 1; }
      }
    }
    return kind ? kind + len : '—';
  }
  // Signed run for sorting: W positive, L negative, T and "—" zero.
  function streakValue(text) {
    const k = text[0], len = Number(text.slice(1));
    return k === 'W' ? len : k === 'L' ? -len : 0;
  }

  // ---- table rows ----
  // m: the shared baseline model { data, base, projectedField, actual, ranking } (FFFL_HYBRID_SCENARIO.sharedBaseline); data: the season snapshot.
  // One row per team, in data.teams order. oddsText is HTML-safe (px escapes), like the Playoff picture.
  function tableRows(m, data) {
    const E = engine(), current = E.seeds(E.standings(data));
    return data.teams.map(t => {
      const c = current.find(x => x.id === t.id), place = m.projectedField.find(x => x.id === t.id).seed, odds = m.base.teams.find(x => x.id === t.id).play;
      const sk = streak(data, t.id);
      return {
        id: t.id, name: t.name, division: t.division, manager: TEXT.managerPlaceholder,
        record: rec(c), wins: c.wins, losses: c.losses, ties: c.ties, pf: c.pf, pa: c.pa,
        seed: c.seed, place, odds, oddsText: H.cx(odds, m.base.runs), streak: sk, streakValue: streakValue(sk)
      };
    });
  }

  // ---- search ----
  // Case-insensitive substring over team name and division only (the Manager column is not searched); surrounding whitespace is ignored.
  function search(rows, q) {
    const s = String(q == null ? '' : q).trim().toLowerCase();
    if (!s) return rows.slice();
    return rows.filter(r => r.name.toLowerCase().includes(s) || r.division.toLowerCase().includes(s));
  }

  // ---- sort ----
  const weight = r => r.wins + r.ties / 2;
  const SORTERS = {
    seed: (a, b) => a.place - b.place,
    name: (a, b) => a.name.localeCompare(b.name),
    division: (a, b) => a.division.localeCompare(b.division),
    record: (a, b) => (weight(a) - weight(b)) || (a.pf - b.pf),
    pf: (a, b) => a.pf - b.pf,
    pa: (a, b) => a.pa - b.pa,
    streak: (a, b) => a.streakValue - b.streakValue,
    odds: (a, b) => a.odds - b.odds
  };
  const SORT_KEYS = Object.freeze(Object.keys(SORTERS));
  // Returns a new array. The tie order is always projected place, ascending, in both directions (the approved design's `|| a.seed-b.seed`).
  function sortRows(rows, key, descending) {
    const diff = SORTERS[key] || SORTERS.seed, dir = descending ? -1 : 1;
    return rows.slice().sort((a, b) => dir * diff(a, b) || a.place - b.place);
  }

  // ---- Front Office data ----
  // The same checks as front-office.js:15 validate(p, d), as true/false: schemaVersion 1, same season, an integer completedWeek in 1..regularSeasonWeeks,
  // a team object with one entry per team, and for every team a summary, one weeks entry per completed week and the four arrays draft, stints,
  // departures and trades. Added here: false when the file is newer than the snapshot (p.completedWeek > d.completedWeek).
  function validFrontOffice(p, d) {
    try {
      if (!p || p.schemaVersion !== 1 || p.season !== d.season || !Number.isInteger(p.completedWeek) || p.completedWeek < 1 || p.completedWeek > d.regularSeasonWeeks ||
        !p.teams || Object.keys(p.teams).length !== d.teams.length) return false;
      if (p.completedWeek > d.completedWeek) return false;
      return d.teams.every(t => {
        const x = p.teams[t.id];
        return !!(x && x.summary && Array.isArray(x.weeks) && x.weeks.length === p.completedWeek && ['draft', 'stints', 'departures', 'trades'].every(k => Array.isArray(x[k])));
      });
    } catch (e) { return false; }
  }

  const wellFormedStint = s => !!s && typeof s === 'object' && typeof s.name === 'string' && typeof s.source === 'string';

  // Front Office figures for one team's comparison card, read as published. Returns null when the file is not valid for this snapshot or the team is absent
  // (the card then says Front Office data is unavailable). Record, PF, PA, streak and seeds are not here: they come from tableRows (the season snapshot).
  //  acquisitions: stints whose source is waiver, free_agent or trade; unverified: stints with source "unknown", reported separately;
  //  departures and trades: the lengths of the published arrays; sources: points by acquisition source in the fixed order draft, keeper, waiver,
  //  free_agent, trade, unknown; coverage: reportCard.coveredWeight + "%" (the value is already a percentage), "—" when absent;
  //  roster: the stints still observed in the file's last week (lastObservedWeek === completedWeek), sorted by player name, with how each was acquired.
  function cardModel(p, d, id) {
    if (!validFrontOffice(p, d)) return null;
    const x = p.teams[id];
    if (!x) return null;
    const w = p.completedWeek, sbs = x.summary.pointsBySource || {};
    // Only well-formed stints (an object with a string name and a string source) are counted or listed; a malformed entry is skipped, not an error.
    const stints = x.stints.filter(wellFormedStint);
    return {
      id, week: w, stale: w !== d.completedWeek,
      acquisitions: stints.filter(s => ACQUIRED.includes(s.source)).length,
      unverified: stints.filter(s => s.source === 'unknown').length,
      departures: x.departures.length,
      trades: x.trades.length,
      sources: SOURCE_ORDER.map(k => ({ key: k, label: sourceLabel(k), points: sbs[k], text: Number.isFinite(sbs[k]) ? n(sbs[k]) + ' pts' : '—' })),
      coverage: x.reportCard && Number.isFinite(x.reportCard.coveredWeight) ? FFFL_FORMAT.pct(x.reportCard.coveredWeight) : '—',
      rosterWeek: w,
      roster: stints.filter(s => s.lastObservedWeek === w).map(s => ({ name: s.name, source: s.source, how: sourceLabel(s.source) })).sort((a, b) => a.name.localeCompare(b.name))
    };
  }

  const api = {
    TEXT, SORT_KEYS, SOURCE_ORDER, rosterNote, staleNote,
    streak, streakValue, tableRows, search, sortRows, validFrontOffice, cardModel
  };
  root.FFFL_HYBRID_MANAGERS = api;

  /* ===================== UI part (browser only) ===================== */
  if (typeof document === 'undefined') return;

  api.mount = function mount(opts) {
    const C = opts.container;
    const S = {
      input: null, data: null, rows: [], built: false, computing: false, failed: false, noInput: false,
      fo: { state: 'loading' }, foToken: 0, query: '', selected: new Set(), open: new Set(), focus: null
    };
    const q = sel => C.querySelector(sel);
    const metric = (a, b) => `<div class="pv-metric"><b>${esc(a)}</b><span>${esc(b)}</span></div>`;
    // UI8b designs 3 and 4: class names only. A streak that starts with W, L or T takes the win, loss or tie colour (its text is unchanged); a team name in a table cell or a card title is .ds-team, and .ds-team-focus marks the focus team.
    const streakClass = s => { const c = String(s).charAt(0); return c === 'W' ? 'ds-win' : c === 'L' ? 'ds-loss' : c === 'T' ? 'ds-tie' : ''; };
    const streakCell = s => streakClass(s) ? `<span class="${streakClass(s)}">${esc(s)}</span>` : esc(s);
    const streakMetric = s => `<div class="pv-metric"><b${streakClass(s) ? ` class="${streakClass(s)}"` : ''}>${esc(s)}</b><span>Streak</span></div>`;
    const teamClass = id => 'ds-team' + (id === S.focus ? ' ds-team-focus' : '');
    function message(text) {
      const s = document.createElement('section'), p = document.createElement('p');
      s.className = 'panel hybrid-card pv-panel'; p.textContent = text; s.appendChild(p);
      C.replaceChildren(s);
    }

    // ---- keyboard focus survives a re-render: the control is found again by its data-fid ----
    function activeFid() {
      const ae = document.activeElement;
      return ae && ae.dataset && ae.dataset.fid && C.contains(ae) ? ae.dataset.fid : null;
    }
    function restoreFid(fid) {
      if (!fid) return;
      for (const e of C.querySelectorAll('[data-fid]')) if (e.dataset.fid === fid) { e.focus({ preventScroll: true }); return; }
    }

    // ---- table ----
    // The rows are rendered in the default order (projected seed); the header buttons and the sort are the shared table helper's (hybrid-preview.js enhanceTables).
    const visibleRows = () => sortRows(search(S.rows, S.query), 'seed', false);
    function tableHtml(rows) {
      if (!rows.length) return `<p class="pv-small mg-empty">${esc(TEXT.emptySearch)}</p>`;
      const heads = TEXT.heads, h = k => heads.find(x => x[0] === k)[1], th = k => `<th scope="col">${esc(h(k))}</th>`;
      const head = `<th scope="col">${esc(TEXT.compareHead)}</th>${th('seed')}${th('name')}<th scope="col">${esc(TEXT.managerHead)}</th>` +
        ['division', 'record', 'pf', 'pa', 'streak', 'odds'].map(th).join('');
      const body = rows.map(r => {
        const mine = r.id === S.focus;
        return `<tr class="${mine ? 'focused' : ''}"><td><input type="checkbox" data-compare="${esc(r.id)}" data-fid="cmp:${esc(r.id)}" aria-label="Compare ${esc(r.name)}"${S.selected.has(r.id) ? ' checked' : ''}></td>` +
          `<td class="pos">#${r.place}</td><td><span class="${teamClass(r.id)}">${esc(r.name)}</span>${mine ? ' <span class="pv-chip">Focus</span>' : ''}</td><td class="pv-muted">${esc(r.manager)}</td>` +
          `<td>${esc(r.division)}</td><td>${esc(r.record)}</td><td>${esc(n(r.pf))}</td><td>${esc(n(r.pa))}</td><td>${streakCell(r.streak)}</td><td class="pv-odds">${r.oddsText}</td></tr>`;
      }).join('');
      return `<div class="table-region" role="region" tabindex="0" aria-label="${esc(TEXT.tableTitle)}"><table class="simple-table lg-table mg-table"><caption class="pv-sr">${esc(TEXT.tableCaption)}</caption>` +
        `<thead><tr>${head}</tr></thead><tbody>${body}</tbody></table></div>${S.sim}<p class="pv-small">${esc(TEXT.seedNote)}</p>`;
    }
    function updateTable() {
      const box = q('#mgTable'), fid = activeFid(), old = box.querySelector('.table-region'), left = old ? old.scrollLeft : 0, rows = visibleRows();
      box.innerHTML = tableHtml(rows);
      const region = box.querySelector('.table-region');
      if (region) region.scrollLeft = left;
      const count = q('#mgCount'), text = rows.length + ' of ' + S.rows.length + ' teams';
      if (count.textContent !== text) count.textContent = text;   // set only when it changes, so the polite announcement is not repeated
      restoreFid(fid);
    }
    function updateSelected() { q('#mgSelected').textContent = S.selected.size + ' selected'; }

    // ---- comparison cards ----
    function rosterHtml(cm, name) {
      if (!cm.roster.length) return `<p class="pv-small">No players were observed on this team in Week ${cm.rosterWeek}.</p>`;
      return `<div class="table-region" role="region" tabindex="0" aria-label="${esc('Roster at Week ' + cm.rosterWeek + ' for ' + name)}"><table class="simple-table mg-roster"><caption class="pv-sr">${esc('Roster at Week ' + cm.rosterWeek + ' for ' + name)}</caption>` +
        `<thead><tr><th scope="col">Player</th><th scope="col">How acquired</th></tr></thead><tbody>${cm.roster.map(r => `<tr><td>${esc(r.name)}</td><td>${esc(r.how)}</td></tr>`).join('')}</tbody></table></div>`;
    }
    function cardHtml(r) {
      const cm = S.fo.state === 'ok' ? cardModel(S.fo.p, S.data, r.id) : null;
      const status = cm ? (cm.stale ? `<p class="pv-small">${esc(staleNote(cm.week, S.data.completedWeek))}</p>` : '')
        : S.fo.state === 'loading' ? `<p class="pv-small">${esc(TEXT.foLoading)}</p>` : `<div class="callout unavailable"><p>${esc(TEXT.foUnavailable)}</p></div>`;
      let body = `<p>Points against <strong>${esc(n(r.pa))}</strong></p>`;
      if (cm) {
        body += `<p><strong>${cm.acquisitions}</strong> acquisitions (waiver, free-agent and trade stints)${cm.unverified ? ` · ${cm.unverified} with an unverified source` : ''} · <strong>${cm.departures}</strong> departures · <strong>${cm.trades}</strong> trades</p>` +
          `<h4>Points by acquisition source</h4><ul class="mg-sources">${cm.sources.map(s => `<li><span>${esc(s.label)}</span><strong>${esc(s.text)}</strong></li>`).join('')}</ul>` +
          `<p>Evidence coverage <strong>${esc(cm.coverage)}</strong></p>` +
          `<h4>Roster</h4><p class="pv-small">${esc(rosterNote(cm.rosterWeek))}</p>${rosterHtml(cm, r.name)}`;
      }
      return `<article class="mg-card"><h3 class="${teamClass(r.id)}">${esc(r.name)}</h3><p class="pv-small">${esc(r.division)} division · Manager: ${esc(r.manager)}</p>` +
        `<div class="pv-metrics mg-stats">${metric(r.record, 'Record')}${metric(n(r.pf), 'Points for')}${streakMetric(r.streak)}${metric('#' + r.seed, 'Seed today')}${metric('#' + r.place, 'Projected place')}</div>` +
        `<div class="action-row mg-links">${TEXT.cardLinks.map(([v, label]) => `<button type="button" class="button" data-mg-go="${v}" data-team="${esc(r.id)}" data-fid="go:${v}:${esc(r.id)}">${esc(label)}</button>`).join('')}</div>` +
        status + `<details class="pv-details" data-mg-details="${esc(r.id)}"${S.open.has(r.id) ? ' open' : ''}><summary data-fid="sum:${esc(r.id)}">${esc(TEXT.breakdown)}</summary>${body}</details></article>`;
    }
    function updateCards() {
      const fid = activeFid(), rows = sortRows(S.rows, 'seed', false).filter(r => S.selected.has(r.id));
      q('#mgCards').innerHTML = rows.length ? rows.map(cardHtml).join('') : `<p class="pv-small">${esc(TEXT.comparisonEmpty)}</p>`;
      restoreFid(fid);
    }

    // ---- page shell, built once per baseline ----
    function shell() {
      C.innerHTML = `<p class="pv-small mg-sub">${esc(TEXT.sub)}</p>` +
        `<section class="panel hybrid-card pv-panel"><h2 class="ribbon">${esc(TEXT.tableTitle)}</h2>` +
        `<div class="pv-controls mg-controls"><label>${esc(TEXT.searchLabel)} <input type="search" id="mgQuery" data-fid="search" autocomplete="off" placeholder="${esc(TEXT.searchPlaceholder)}"></label>` +
        `<span id="mgCount" class="pv-small" role="status" aria-live="polite"></span><span id="mgSelected" class="pv-small"></span>` +
        `<button type="button" data-mg-clear data-fid="clear">${esc(TEXT.clearSelection)}</button></div><div id="mgTable"></div></section>` +
        `<section class="panel hybrid-card pv-panel"><h2 class="ribbon">${esc(TEXT.comparisonTitle)}</h2><p>${esc(TEXT.comparisonSub)}</p><div id="mgCards" class="mg-cards"></div></section>`;
      q('#mgQuery').value = S.query;
      updateTable(); updateSelected(); updateCards();
    }

    // ---- Front Office data: fetched once per input; an unreachable or invalid file leaves the table as it is and the cards say so ----
    function loadFrontOffice(input) {
      const token = ++S.foToken, d = input.data;
      S.fo = { state: 'loading' };
      const done = fo => { if (token !== S.foToken) return; S.fo = fo; if (S.built) updateCards(); };
      try {
        // UI9a: the shared loader (hybrid-preview.js; one fetch per visit, its own parsed copy per call) when the page passes it, else this view's own revalidating fetch
        (typeof opts.loadFrontOffice === 'function' ? opts.loadFrontOffice()
          : fetch('data/front-office.json', { cache: 'no-cache' }).then(r => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); }))
          .then(p => done(validFrontOffice(p, d) ? { state: 'ok', p } : { state: 'unavailable' }), () => done({ state: 'unavailable' }));
      } catch (e) { done({ state: 'unavailable' }); }
    }

    function build(input) {
      const m = H.sharedBaseline(input);
      S.rows = tableRows(m, input.data);
      S.sim = H.simNote(m.base);
      shell();
      S.built = true;   // only once the page exists, so a late Front Office response never draws into a missing container
    }
    function failed(err) {
      S.failed = true;
      message('The managers view could not be built: ' + (err && err.message ? err.message : 'unknown error') + '. Reload the page to try again.');
    }

    // ---- open: render the first time the view is shown ----
    function open() {
      const input = opts.getInput();
      if (!input) { if (!S.noInput) { S.noInput = true; message(TEXT.noInput); } return; }
      if (S.input !== input) {   // first open (or a different input): start over, fetch Front Office once, select the focus team
        S.input = input; S.data = input.data; S.built = false; S.computing = false; S.failed = false; S.noInput = false;
        S.focus = opts.getFocus(); S.selected = new Set(S.data.teams.some(t => t.id === S.focus) ? [S.focus] : []);
        loadFrontOffice(input);
      }
      if (S.built || S.computing || S.failed) return;
      if (H.hasBaseline(input)) { try { build(input); } catch (err) { failed(err); } return; }
      S.computing = true;
      message(TEXT.computing);
      setTimeout(() => {
        try { build(input); } catch (err) { failed(err); }
        S.computing = false;
      }, 30);
    }
    function focusChanged(id) {
      S.focus = id;
      if (S.built) updateTable();   // the highlighted row follows the team focus
      // The cards are not drawn again on a focus change: the focus mark (UI8b design 3) on each card title is moved in place; a card is found by its details element.
      const cards = S.built ? q('#mgCards') : null;
      if (cards && typeof cards.querySelectorAll === 'function') cards.querySelectorAll('.mg-card').forEach(c => {
        const d = c.querySelector('[data-mg-details]'), h = c.querySelector('h3');
        if (d && h) h.classList.toggle('ds-team-focus', d.dataset.mgDetails === id);
      });
    }

    // ---- events ----
    function afterNavigate() {
      // The pressed button is about to be hidden with this view: once the route has changed (the preview's own hashchange handler runs first), put keyboard
      // focus on the Front Office page container, which all three destinations share.
      window.addEventListener('hashchange', function once() {
        window.removeEventListener('hashchange', once);
        const page = document.getElementById('fo-page');
        if (page) page.focus({ preventScroll: true });
      });
    }
    C.addEventListener('click', e => {
      const t = e.target;
      if (!t || typeof t.closest !== 'function') return;
      const go = t.closest('button[data-mg-go]');
      if (go && C.contains(go)) {
        const view = go.dataset.mgGo;
        opts.setFocus(go.dataset.team);
        afterNavigate();
        opts.navigate(view);
        return;
      }
      const clear = t.closest('button[data-mg-clear]');
      if (clear && C.contains(clear)) { S.selected.clear(); updateSelected(); updateTable(); updateCards(); }
    });
    C.addEventListener('change', e => {
      const t = e.target;
      if (!t || !t.dataset || !t.dataset.compare) return;
      if (t.checked) S.selected.add(t.dataset.compare); else S.selected.delete(t.dataset.compare);
      updateSelected(); updateCards();   // the table is left alone, so the checkbox keeps keyboard focus
    });
    C.addEventListener('input', e => {
      if (!e.target || e.target.id !== 'mgQuery') return;
      S.query = e.target.value;
      updateTable();   // the search field is outside the re-rendered region, so typing is not interrupted
    });
    // The breakdown disclosures keep their open state when the cards are drawn again (toggle does not bubble, hence the capture).
    C.addEventListener('toggle', e => {
      const t = e.target;
      if (!t || !t.dataset || !t.dataset.mgDetails) return;
      if (t.open) S.open.add(t.dataset.mgDetails); else S.open.delete(t.dataset.mgDetails);
    }, true);

    return { open, focusChanged };
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
