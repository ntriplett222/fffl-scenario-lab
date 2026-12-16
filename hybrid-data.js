/* FFFL-03d · Data & Settings for the hybrid preview (route #updates). Port of the original's #updates view: the "Preferences & archives" panel (app.js:31) and
   updates() (app.js:60), with the two Export buttons of app.js:61, :63 and :67 (download, template, exportData, exportTemplate).
   Nothing is re-derived: the view reads the one shared input (FFFL_HYBRID_SCENARIO.buildInput: the validated snapshot, plus the ESPN overlay when it applies) that
   every preview view uses, and prints what app.js prints from it. `source` in the original is the label of that input ("ESPN-integrated forecast", ...).
   The wording is the original's, copied verbatim (TEXT; scripts/test-hybrid-data.mjs checks each string against app.js).

   Snapshot switching (FFFL-03e): the archive select and Preview weekly JSON are enabled and hand the user's choice to callbacks from the mount options
   (opts.onArchive(value), opts.onImport(parsedJson)); hybrid-preview.js fetches, builds the new input and switches, so this file keeps its one read-only fetch.
   Refresh is the header button of the page, as in the original. The pure part holds mergePacket (app.js:64) and importSnapshot (app.js:67). The select lists
   "Latest published" plus the entries of data/history/index.json, read once with a plain fetch (read only), and shows the archive the input came from.

   Two parts in one file, like hybrid-impact.js:
   1. Pure part: no DOM at load. Exports globalThis.FFFL_HYBRID_DATA (works in a browser and under Node `vm`; see scripts/test-hybrid-data.mjs). Needs
      FFFL_HYBRID_SCENARIO (loaded first) for the formatting helpers esc and n (app.js:2).
   2. UI part: defined only when `document` exists. FFFL_HYBRID_DATA.mount({...}) renders into one container. Every value that comes from data is escaped with
      esc() before it reaches innerHTML. The two Export buttons download a file exactly as app.js does (same JSON text, same file names). This file keeps
      nothing in the browser: it holds only the in-memory view and writes no browser storage of any kind. It holds no identity field. */
(function (root) {
  'use strict';
  const H = root.FFFL_HYBRID_SCENARIO;
  if (!H || typeof H.esc !== 'function' || typeof H.n !== 'function') return;   // hybrid-scenario.js must load first; the preview then reports this module as missing

  /* ===================== Pure part ===================== */
  const { esc } = H;
  // R2 (UI8c): a score with one decimal and the real minus sign, from the shared formatter. Only null keeps today's "0.0" (Number(null)); undefined and NaN show "—"; the comparison in model() uses this same function on both sides.
  const n = x => root.FFFL_FORMAT.score(x === null ? 0 : x);

  // Wording copied from app.js:31 (Preferences & archives) and :60 (Data & weekly updates). The model note and the ESPN intro are split where app.js inserts a value.
  const TEXT = Object.freeze({
    prefsTitle: 'Preferences & archives',
    archiveLabel: 'Finalized weekly archive',
    archiveAria: 'Snapshot history',
    latest: 'Latest published',
    archiveNote: 'Weekly archives show finalized snapshots. Playoff Trends and Seeding use the separately recorded poll history.',
    updatesTitle: 'Data & weekly updates',
    publishedA: 'Published data: ',
    publishedB: '. Completed week ',
    publishedC: '.',
    importData: 'Preview weekly JSON',
    exportData: 'Export current snapshot',
    exportTemplate: 'Export next-week packet template',
    localNote: 'Local imports are validated and affect only this tab. To publish to everyone, commit the validated snapshot to the GitHub repository using the included import script. Refresh restores the published version.',
    espnTitle: 'ESPN forecast inputs',
    espnCheck: 'Last published check: ',
    espnBlurb: '. Published forecasts use the finalized scores and current ESPN projections. ',
    oddsAvailable: 'Available ESPN playoff odds come from the finalized snapshot.',
    oddsUnavailable: 'ESPN playoff odds are unavailable for this snapshot.',
    assumptionsTitle: 'Input assumptions',
    assumptionHeads: Object.freeze(['Team', 'Starter', 'Adjusted', 'Assumption']),
    noProjections: 'No current lineup projections; forecast is historical only.',
    modelNoteA: 'Next-week model: 50% historical average + 50% adjusted projection, with historical score deviations resampled independently. Future weeks with ESPN projections use the same 50/50 blend; otherwise historical scores. When live inputs are available, Week ',
    modelNoteB: ' uses ESPN projected finish and remaining-scoring-weight uncertainty; finalized CFP and standings remain unchanged. Exact ties count half a win; identical record and PF use stable ID as a provisional fallback (league secondary tiebreaker unknown). Model estimates are not ESPN odds.',
    importRejected: 'Import rejected: ',   // app.js:62 pick(): alert('Import rejected: '+e.message)
    // Preview-only wording (not in app.js; UI7b designs 11, 12 and 10):
    commissioner: 'Commissioner tools',
    notesA: 'Source notes published with the Week ',
    notesB: ' snapshot:',
    noAdjustment: '—',
    adjustedBlankNote: 'Same as Starter in every row',
    // Preview-only wording (not in app.js):
    noInput: 'Data & Settings needs the published snapshot, which could not be loaded. Open Data & Settings in the original app instead.'
  });

  // ---- the data panel of updates() (app.js:60), as plain values ----
  // data: the input data (after the ESPN overlay when it applies); source: the input's label. Cells are raw text; the HTML builder escapes them.
  function model(data, source) {
    const ov = data.espnOverlay;
    let espn = null;
    if (ov) {
      const weeks = Object.keys(ov.projectionWeeks), vals = Object.values(ov.projectionWeeks), live = ov.liveDiagnostic;
      const anyOdds = Object.values(data.standingsCheck || {}).some(t => t.espnPlayoffPct != null);
      espn = {
        intro: TEXT.espnCheck + new Date(ov.collectedAt).toLocaleString() + TEXT.espnBlurb + (anyOdds ? TEXT.oddsAvailable : TEXT.oddsUnavailable),
        heads: ['Team', ...weeks.map(w => 'W' + w + ' starter'), 'Current score', 'Live projected finish'],
        rows: data.teams.map(t => [t.name, ...vals.map(w => n(w.teams[t.id].starter)), live[t.id].score == null ? '—' : n(live[t.id].score), live[t.id].projected == null ? '—' : n(live[t.id].projected)])
      };
    }
    const assumptions = data.projections
      ? { heads: TEXT.assumptionHeads.slice(), rows: data.teams.map(t => { const x = data.projections.teams[t.id], s = n(x.starter), a = n(x.adjusted); return [t.name, s, a === s ? TEXT.noAdjustment : a, x.note]; }) }   // UI7b 10: Adjusted only where it differs from Starter at the shown precision
      : null;
    return {
      published: TEXT.publishedA + source + TEXT.publishedB + data.completedWeek + TEXT.publishedC,
      espn,
      notes: (data.sourceNotes || []).slice(),
      notesLabel: TEXT.notesA + data.completedWeek + TEXT.notesB,
      assumptions,
      modelNote: TEXT.modelNoteA + (data.completedWeek + 1) + TEXT.modelNoteB
    };
  }

  // ---- markup (the original's structure; the preview's panel and table classes) ----
  const panel = (title, body) => `<section class="panel hybrid-card pv-panel"><h2 class="ribbon">${esc(title)}</h2>${body}</section>`;
  // A scrollable region named by aria-label and header scopes. No caption: the rendered text must equal the original's.
  function table(label, heads, rows) {
    return `<div class="table-region" role="region" tabindex="0" aria-label="${esc(label)}"><table class="simple-table lg-table wide"><thead><tr>${heads.map(h => `<th scope="col"${label === TEXT.assumptionsTitle && h === TEXT.assumptionHeads[2] ? ` data-blank-note="${esc(TEXT.adjustedBlankNote)}"` : ''}>${esc(h)}</th>`).join('')}</tr></thead>` +
      `<tbody>${rows.map(r => '<tr>' + r.map(c => c && c.html ? c.html : `<td>${esc(c)}</td>`).join('') + '</tr>').join('')}</tbody></table></div>`;
  }
  // The select's options, as archiveList() (app.js:16) fills them: "Latest published" and one option per entry of data/history/index.json.
  // selected: the archive path the shown snapshot came from (the original sets the select to it after an archive switch); absent or "latest": Latest published.
  function archiveOptionsHtml(entries, selected) {
    const list = Array.isArray(entries) ? entries : [];
    const on = e => selected != null && selected !== 'latest' && e && e.path === selected ? ' selected' : '';
    return `<option value="latest">${esc(TEXT.latest)}</option>` + list.map(e => `<option value="${esc(e && e.path)}"${on(e)}>${esc(e && e.label)}</option>`).join('');
  }
  // app.js:31, the "Preferences & archives" panel.
  function preferencesHtml(entries, selected) {
    return panel(TEXT.prefsTitle,
      `<div class="pv-prefs-row"><div class="controls"><label>${esc(TEXT.archiveLabel)} <select id="archive" aria-label="${esc(TEXT.archiveAria)}">${archiveOptionsHtml(entries, selected)}</select></label></div>` +
      `<p>${esc(TEXT.archiveNote)}</p></div>`);   // UI7b 9: one short row (label, select and note); CSS wraps it on phones
  }
  // app.js:60, the "Data & weekly updates" panel. Preview weekly JSON and the two Export buttons work.
  // UI8b design 3: the team name in the first cell is a ds-team span (plus ds-team-focus for the focus team); the text is unchanged. focusName: the focus team's name or null.
  const teamCell = (name, focusName) => ({ html: `<td><span class="ds-team${focusName != null && name === focusName ? ' ds-team-focus' : ''}">${esc(name)}</span></td>` });
  function updatesHtml(data, source, focusName) {
    const m = model(data, source);
    let espn = '';
    if (m.espn) espn = `<h3>${esc(TEXT.espnTitle)}</h3><p>${esc(m.espn.intro)}</p>` + table(TEXT.espnTitle, m.espn.heads, m.espn.rows.map(r => [teamCell(r[0], focusName)].concat(r.slice(1))));
    const assumptions = m.assumptions ? table(TEXT.assumptionsTitle, m.assumptions.heads, m.assumptions.rows.map(r => [
      teamCell(r[0], focusName), r[1], r[2], { html: `<td style="white-space:normal;min-width:170px">${esc(r[3])}</td>` }
    ])) : `<p>${esc(TEXT.noProjections)}</p>`;
    // UI7b 11: the three buttons and the local-import note sit in a disclosure that is closed by default; the buttons keep their ids (the mount's click handler finds them by id).
    const tools = `<details class="pv-tools"><summary>${esc(TEXT.commissioner)}</summary>` +
      `<div class="controls"><button type="button" id="importData">${esc(TEXT.importData)}</button>` +
      `<button type="button" id="exportData">${esc(TEXT.exportData)}</button><button type="button" id="exportTemplate">${esc(TEXT.exportTemplate)}</button></div>` +
      `<p>${esc(TEXT.localNote)}</p></details>`;
    // UI7b 12: the notes are labelled with the snapshot week and listed; no notes, no label and no list.
    const notes = m.notes.length ? `<p class="pv-notes-label">${esc(m.notesLabel)}</p><ul class="pv-notes">${m.notes.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : '';
    return panel(TEXT.updatesTitle,
      `<p>${esc(m.published)}</p>` + tools + espn +
      `<h3>${esc(TEXT.assumptionsTitle)}</h3>` + notes + assumptions +
      `<p>${esc(m.modelNote)}</p>`);
  }
  // The whole container: input is { data, label[, archive] } (the preview's shared input; archive is the history path it was loaded from, if any); entries is the
  // parsed data/history/index.json (or null before it is read).
  function viewHtml(input, entries, focusName) { return preferencesHtml(entries, input.archive) + updatesHtml(input.data, input.label, focusName); }

  // ---- importing a weekly file (app.js:64 mergePacket, :67 importData) ----
  function engine() {
    if (!root.FFFL) throw new Error('engine.js is not loaded');
    return root.FFFL;
  }
  // app.js:64, statement for statement (same checks in the same order, so every rejection carries the original's message).
  function mergePacket(d, x) {
    const E = engine();
    if (x.season !== d.season || x.baseCompletedWeek !== d.completedWeek || x.completedWeek !== d.completedWeek + 1 || !Array.isArray(x.games)) throw Error('Packet does not advance the selected snapshot by exactly one week');
    let y = E.copy(d), w = y.weeks[x.completedWeek - 1];
    if (!w || x.games.length !== w.games.length) throw Error('Incorrect game count');
    for (let g of w.games) { let match = x.games.find(z => z.a === g.a && z.b === g.b); if (!match) throw Error('Schedule mismatch'); g.scoreA = match.scoreA; g.scoreB = match.scoreB; }
    Object.assign(y, { completedWeek: x.completedWeek, asOf: x.asOf, standingsCheck: x.standingsCheck, projections: x.projections ?? null, sourceNotes: [...(d.sourceNotes || []), ...(x.sourceNotes || [])] });
    delete y.espnOverlay; delete y.projectionWeeks;
    return E.validate(y);
  }
  // app.js:67 importData: a next-week packet (baseCompletedWeek present) is merged onto the current snapshot d; anything else must be a full snapshot.
  function importSnapshot(d, x) { return x.baseCompletedWeek != null ? mergePacket(d, x) : engine().validate(x); }

  // ---- exports (app.js:61 download, :63 template, :67 exportData / exportTemplate) ----
  const serialize = obj => JSON.stringify(obj, null, 2) + '\n';
  function template(data) {
    const w = data.completedWeek + 1;
    if (w > data.regularSeasonWeeks) throw Error('Regular season complete');
    return {
      schemaVersion: 1, season: data.season, baseCompletedWeek: data.completedWeek, completedWeek: w, asOf: 'YYYY-MM-DD',
      games: data.weeks[w - 1].games.map(g => ({ ...g, scoreA: null, scoreB: null })),
      standingsCheck: Object.fromEntries(data.teams.map(t => [t.id, { wins: null, losses: null, ties: null, pf: null, pa: null, espnPlayoffPct: null }])),
      projections: w < data.regularSeasonWeeks ? { week: w + 1, teams: Object.fromEntries(data.teams.map(t => [t.id, { starter: null, adjusted: null, note: '' }])) } : null,
      sourceNotes: ['Replace null scores and standings from official screenshots. Set projections to null if unavailable.']
    };
  }
  // { name, text }: the file name and the exact text the original's download() writes.
  function snapshotFile(data) { return { name: `season-${data.season}-week-${data.completedWeek}.json`, text: serialize(data) }; }
  function templateFile(data) { const t = template(data); return { name: `week-${data.completedWeek + 1}-update.json`, text: serialize(t) }; }

  const api = { TEXT, model, archiveOptionsHtml, preferencesHtml, updatesHtml, viewHtml, serialize, template, snapshotFile, templateFile, mergePacket, importSnapshot };
  root.FFFL_HYBRID_DATA = api;

  /* ===================== UI part (browser only) ===================== */
  if (typeof document === 'undefined') return;

  api.mount = function mount(opts) {
    const C = opts.container;
    const S = { input: null, built: false, failed: false, entries: null, loading: false };
    function message(text) {
      const s = document.createElement('section'), p = document.createElement('p');
      s.className = 'panel hybrid-card pv-panel'; p.textContent = text; s.appendChild(p);
      C.replaceChildren(s);
    }
    function fillArchive() {
      const sel = C.querySelector('#archive');
      if (sel) sel.innerHTML = archiveOptionsHtml(S.entries, S.input ? S.input.archive : null);
    }
    // Read once: the same plain read as app.js:16 (no cache option). A failure leaves only "Latest published".
    function readEntries() {
      return fetch('data/history/index.json', { cache: 'no-cache' }).then(r => r.ok ? r.json() : []);
    }
    function loadEntries() {
      if (S.entries || S.loading) return;
      S.loading = true;
      Promise.resolve().then(opts.readEntries || readEntries).catch(() => []).then(x => {
        S.entries = Array.isArray(x) ? x : [];
        S.loading = false;
        fillArchive();
      });
    }
    // The focus team's name in the shown input (null when there is no focus or no such team).
    function focusNameOf(id) {
      const teams = S.input && S.input.data && S.input.data.teams ? S.input.data.teams : [], t = id == null ? null : teams.find(x => x.id === id);
      return t ? t.name : null;
    }
    // Same as app.js:61: an anchor with a Blob URL, clicked once, revoked after a second.
    function download(file) {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([file.text], { type: 'application/json' }));
      a.download = file.name;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    }
    // app.js:62 pick(): a file chooser; the file is parsed and handed to opts.onImport, and any error is shown as "Import rejected: <message>".
    function importText(text) {
      try { opts.onImport(JSON.parse(text)); } catch (err) { alert(TEXT.importRejected + err.message); }
    }
    function pick() {
      const i = document.createElement('input');
      i.type = 'file'; i.accept = '.json,application/json';
      i.onchange = async () => {
        if (!i.files || !i.files.length) return;
        let text;
        try { text = await i.files[0].text(); } catch (err) { alert(TEXT.importRejected + err.message); return; }
        importText(text);
      };
      i.click();
    }
    // app.js:68: the chosen entry goes to opts.onArchive; its errors are shown with alert(e.message).
    function chooseArchive(value) {
      if (typeof opts.onArchive !== 'function') return Promise.resolve();
      return Promise.resolve().then(() => opts.onArchive(value)).catch(err => alert(err && err.message ? err.message : String(err)));
    }
    C.addEventListener('change', e => {
      const el = e.target;
      if (el && el.id === 'archive' && !el.disabled) chooseArchive(el.value);
    });
    C.addEventListener('click', e => {
      const b = e.target && e.target.closest ? e.target.closest('button') : null;
      if (!b || !C.contains(b) || b.disabled || !S.input) return;
      if (b.id === 'importData') { if (typeof opts.onImport === 'function') pick(); return; }
      if (b.id === 'exportData') download(snapshotFile(S.input.data));
      else if (b.id === 'exportTemplate') {
        let file;
        try { file = templateFile(S.input.data); } catch (err) { alert(err.message); return; }   // app.js:67: alert(e.message)
        download(file);
      }
    });

    // open: render the first time the view is shown for an input; the archive list is read the first time it opens.
    function open() {
      const input = opts.getInput();
      if (!input || !input.data) { S.input = null; S.built = false; message(TEXT.noInput); return; }
      if (S.input !== input) { S.input = input; S.built = false; S.failed = false; }
      if (!S.built && !S.failed) {
        // A new snapshot rewrites the container: keep keyboard focus on the control that had it.
        const ae = typeof document !== 'undefined' ? document.activeElement : null, keep = ae && ae.id && C.contains(ae) ? ae.id : null;
        try {
          C.innerHTML = viewHtml(input, S.entries, focusNameOf(typeof opts.getFocus === 'function' ? opts.getFocus() : null)); S.built = true;
          const again = keep ? C.querySelector('#' + keep) : null;
          // The Commissioner tools disclosure is rebuilt closed and a control inside a closed <details> cannot take focus: open the one that holds it first.
          const box = again && typeof again.closest === 'function' ? again.closest('details') : null;
          if (box) box.open = true;
          if (again && typeof again.focus === 'function') again.focus({ preventScroll: true });
        }
        catch (err) {
          S.failed = true;
          message('The Data & Settings view could not be built: ' + (err && err.message ? err.message : 'unknown error') + '. Open Data & Settings in the original app instead.');
        }
      }
      loadEntries();
    }
    // A focus change does not draw the view again: the focus mark moves in place (the team is found by its name, which is unique in a league).
    function focusChanged(id) {
      if (typeof C.querySelectorAll !== 'function') return;
      const name = focusNameOf(id);
      C.querySelectorAll('.ds-team').forEach(s => s.classList.toggle('ds-team-focus', name != null && s.textContent === name));
    }
    return { open, chooseArchive, importText, focusChanged };
  };
})(globalThis);
