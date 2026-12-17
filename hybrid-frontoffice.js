/* FFFL-04a · Front Office in the hybrid shell: mount, router and grade-card glue. Exports FFFL_HYBRID_FRONT_OFFICE.
   It mounts the existing front-office.js, which stays unchanged: its open(view, data, teamId, preview) renders the view into the
   element whose id is the route (frontoffice, foleague, fodraft, fomoves, folineups, foluck, foopportunity, foawards), fetches and validates
   data/front-office.json itself and draws every number. Nothing is calculated here.
   `preview` is always false: true means an imported snapshot and shows "Not available for imported previews". Front Office never starts a forecast.
   The module is coupled to the original page in three places; each is handled here, not in the module:
   1. [data-fo-team] buttons (leaderboard, awards, quadrant table) look for the original's team select and click a report-card button. That select
      does not exist in this page, so the module does nothing; this file's click listener sets the shared team focus (opts.setFocus) and opens
      #frontoffice instead, as the original does.
   2. [data-fo-week] buttons (season review, lineup log) click "#subnav [data-view=folineups]" when the current view is not Lineups. The Front Office
      sub-navigation in index.html has that id and link, so the module reaches Lineups through it. This file does not intercept them.
   3. The module's own links to other views ("Investigate your season", "Explore skill & opportunity", "Full manager report card") are
      button[data-view], which only the original's router handles. This file's click listener opens the same id in this page when the page has the
      view (opts.routes); for an id the page has no route for it still sets the hash to that id, and the page's rule for an unknown id shows Home (FFFL-UI10b:
      it no longer leaves for classic.html, which is a redirect to this page).
   Team outlook grade card: teamRendered() calls the module's overviewGrades('team', data, teamId, false), which appends the original's "Overall outcome grade"
   card into #team when the focus team has a report card. hybrid-scenario.js calls it after every render of the team views (they rewrite #team).
   This file never reads or writes browser storage and creates no element that stands in for the original's team select. */
(function (root) {
  'use strict';
  var VIEWS = ['frontoffice', 'foleague', 'fodraft', 'fomoves', 'folineups', 'foluck', 'foopportunity', 'foawards'];

  function isView(v) { return VIEWS.indexOf(v) >= 0; }
  // A short explanation inside a view's container (same markup shape as the module's own status messages).
  function message(v, text) {
    var box = document.getElementById(v), s = document.createElement('section'), h = document.createElement('h2'), p = document.createElement('p');
    if (!box) return;
    s.className = 'panel fo-panel';
    h.textContent = 'Front Office';
    p.textContent = text;
    s.appendChild(h); s.appendChild(p);
    box.textContent = '';
    box.appendChild(s);
  }
  function showing() {
    var page = document.getElementById('fo-page');
    return !!page && !page.classList.contains('hidden');
  }

  // opts: { getInput() -> { data }, getFocus() -> team id, setFocus(id), routes: { <route id>: ... } (the ids this page has), compact: true for the page header layout, formatDay(iso) -> "Dec 8" }.
  // Returns { open(v), focusChanged(id), teamRendered() }.
  function mount(opts) {
    var current = null;   // the Front Office view that was opened last (the one on screen while #fo-page is shown)
    var routes = opts.routes || {};
    // UI2: this page asks the module for its compact mode (no banner and no h1: the page header in index.html has the h1; a one-line hero instead). The original page never sets it.
    if (root.FFFL_FRONT_OFFICE && opts.compact) root.FFFL_FRONT_OFFICE.compact = { formatDay: opts.formatDay };

    function open(v) {
      var M = root.FFFL_FRONT_OFFICE, input = opts.getInput();
      if (!isView(v)) return;
      current = v;
      if (!M || typeof M.open !== 'function') { message(v, 'The Front Office module (front-office.js) could not be loaded. Reload the page to try again.'); return; }
      if (!input || !input.data) { message(v, 'Front Office needs the published snapshot (data/season-2026.json or the bundled offline copy), and neither could be loaded. No numbers are shown rather than guessing.'); return; }
      try { root.FFFL_FRONT_OFFICE.open(v, input.data, opts.getFocus(), false); }
      catch (err) { message(v, 'Front Office could not start: ' + (err && err.message ? err.message : 'unknown error') + '. Reload the page to try again.'); }
    }
    // Same as the original's changeFocus (app.js:34): the Front Office view on screen is drawn again for the new team.
    function focusChanged() {
      if (current && showing()) open(current);
    }
    // Called by hybrid-scenario.js at the end of every render of the team views. The module decides by itself whether the focus team has a report card,
    // and it keeps one request ticket, so a later call replaces an earlier one that is still loading.
    function teamRendered() {
      var M = root.FFFL_FRONT_OFFICE, input = opts.getInput();
      if (!M || typeof M.overviewGrades !== 'function' || !input || !input.data) return;
      try { root.FFFL_FRONT_OFFICE.overviewGrades('team', input.data, opts.getFocus(), false); } catch (err) { /* the card is optional: Team outlook is complete without it */ }
    }

    // One delegated listener per container: the eight views (#fo-page) and Team outlook (#team, where the grade card is appended).
    // Only [data-fo-team] and button[data-view] are handled; a[data-view] (the sub-navigations) and [data-fo-week] are left alone.
    function wire(box) {
      if (!box) return;
      box.addEventListener('click', function (e) {
        var t = e.target;
        if (!t || typeof t.closest !== 'function') return;
        var team = t.closest('[data-fo-team]');
        if (team && box.contains(team)) {
          opts.setFocus(team.dataset.foTeam);
          location.hash = '#frontoffice';
          // The re-render removed the pressed button: keep keyboard focus on the page container instead of letting it fall to the body.
          var page = document.getElementById('fo-page');
          if (page) page.focus({ preventScroll: true });
          return;
        }
        var b = t.closest('button[data-view]');
        if (b && box.contains(b)) {
          var id = b.dataset.view;
          if (Object.prototype.hasOwnProperty.call(routes, id)) { location.hash = '#' + id; window.scrollTo(0, 0); }
          else { location.hash = '#' + id; window.scrollTo(0, 0); }   // FFFL-UI10b: an id this page has no route for shows Home under the page's rule (no leaving the page)
        }
      });
    }
    wire(document.getElementById('fo-page'));
    wire(document.getElementById('team'));

    return { open: open, focusChanged: focusChanged, teamRendered: teamRendered };
  }

  root.FFFL_HYBRID_FRONT_OFFICE = { mount: mount, views: VIEWS.slice() };
})(typeof globalThis !== 'undefined' ? globalThis : this);
