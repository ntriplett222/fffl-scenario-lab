/* FFFL-PS1 · The post-season page: a lineup check for every team, ranked by ESPN projection only. A plain script (no build step): it defines
   globalThis.FFFL_POSTSEASON, a frozen object of pure functions. They take the data object (data/postseason-2026.json), a team id and a "now" time
   (a Date or milliseconds) and return strings (HTML with every data text escaped) or plain structures. FFFL-PS3 adds mount(container, getTeam), the view inside the app
   (index.html#postseason and the Home panel's summary), which uses the same renderer. The standalone-page wiring at the bottom runs only when a document exists and
   the page marks itself (<body class="ps-page">), so loading this file in Node (scripts/test-postseason.mjs, in a vm context with no DOM) or in index.html runs none of it.

   Data contract: whatever `validate()` in scripts/espn-postseason.py accepts. Points the page handles:
   - lineups holds a SUBSET of the team ids: a team without a key has no game this week (a bye, or no roster data) but stays in the picker;
   - opponent may be null (a one-sided bye): the page says "Bye" and shows no opponent score or projection;
   - gain is >= 0; gain 0 with no moves shows ALREADY_BEST;
   - currentWeek null: final true means the post-season is over (the final bracket still shows), final false means no current week yet;
   - bracket games may have a null team: "Bye" in a week that has started (or after the last week), "TBD" in a later week or when both sides are null;
   - an unknown tier arrives as OTHER (tierRaw has the raw name) and gets a generic label; a team seed may be null.
   Missing or invalid data (no file, non-200, not JSON, schemaVersion other than 1, a missing top-level key) gives UNAVAILABLE and nothing else. */
(function (root) {
  'use strict';

  var DATA_URL = 'data/postseason-2026.json';
  var STORE_KEY = 'fffl-postseason-team';
  var STALE_MS = 6 * 60 * 60 * 1000;
  var DASH = '—', DOT = ' · ';
  var UNAVAILABLE = "Post-season data isn't available yet.";
  var FIXED_TEXT = "Ranked by ESPN projection only. Injury news isn't weighed: Doubtful and Questionable players are flagged, not adjusted. Check before kickoff.";
  var ALREADY_BEST = 'Your lineup already has the highest ESPN projection';
  var NO_GAME = 'No game for this team this week.';
  var OVER = 'The post-season is over.';
  var PENDING = 'No lineups are available yet. Check back when the next post-season week starts.';
  var STALE_TEXT = 'Warning: this data is more than 6 hours old and may be out of date. Check ESPN for the latest before you set your lineup.';
  var REQUIRED = ['schemaVersion', 'season', 'collectedAt', 'currentWeek', 'final', 'credit', 'teams', 'bracket', 'lineups'];
  var TIER_ORDER = ['WINNERS_BRACKET', 'WINNERS_CONSOLATION_LADDER', 'LOSERS_CONSOLATION_LADDER', 'OTHER'];
  var TIER_LABEL = {
    WINNERS_BRACKET: 'Winners bracket',
    WINNERS_CONSOLATION_LADDER: 'Consolation ladder (winners)',
    LOSERS_CONSOLATION_LADDER: 'Consolation ladder (losers)',
    OTHER: 'Other game'
  };
  var STATUS_LABEL = { ACTIVE: 'Active', QUESTIONABLE: 'Questionable', DOUBTFUL: 'Doubtful', OUT: 'Out', INJURY_RESERVE: 'Injured reserve', SUSPENSION: 'Suspended', OTHER: 'Other' };
  var STATUS_PHRASE = { OUT: 'ruled out', INJURY_RESERVE: 'on injured reserve', SUSPENSION: 'suspended' };
  var FLAG_RANK = { MUST_CHANGE: 0, DOUBTFUL: 1, QUESTIONABLE: 2, BYE: 3, EMPTY: 4, NO_PROJECTION: 5 };
  var FLAG_CLASS = { MUST_CHANGE: 'must', DOUBTFUL: 'doubtful', QUESTIONABLE: 'questionable', BYE: 'info', EMPTY: 'info', NO_PROJECTION: 'info' };
  var MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  var ENT = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  var HAS = Object.prototype.hasOwnProperty;

  // ------------------------------------------------------------ small helpers
  function has(o, k) { return o !== null && typeof o === 'object' && HAS.call(o, k); }
  function isObj(x) { return x !== null && typeof x === 'object' && !Array.isArray(x); }
  function isNum(x) { return typeof x === 'number' && isFinite(x); }
  function list(x) { return Array.isArray(x) ? x : []; }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return ENT[c]; }); }
  function pad2(n) { return (n < 10 ? '0' : '') + n; }

  // One decimal, no negative zero; the dash for anything that is not a finite number.
  function fmt(x) {
    if (!isNum(x)) return DASH;
    var t = x.toFixed(1);
    return Number(t) === 0 ? t.replace('-', '') : t;
  }

  function toMs(now) {
    if (isNum(now)) return now;
    if (now && typeof now.getTime === 'function') return now.getTime();   // a Date, also one made in another realm
    return Date.now();
  }

  // ------------------------------------------------------------ loading and validating
  function isValid(d) {
    if (!isObj(d)) return false;
    for (var i = 0; i < REQUIRED.length; i++) if (!has(d, REQUIRED[i])) return false;
    if (d.schemaVersion !== 1) return false;
    if (!isObj(d.teams) || Object.keys(d.teams).length === 0) return false;
    if (!Array.isArray(d.bracket) || !isObj(d.lineups) || typeof d.credit !== 'string') return false;
    return true;
  }

  // The parsed data, or null for text that is not JSON or not the schema this page reads.
  function parseData(text) {
    var d;
    try { d = JSON.parse(text); } catch (e) { return null; }
    return isValid(d) ? d : null;
  }

  // Resolves to the data object, or to null for anything wrong: no fetch, a rejected fetch, a status other than 200, unreadable or invalid JSON. Never rejects.
  function loadData(fetchFn) {
    if (typeof fetchFn !== 'function') return Promise.resolve(null);
    var p;
    try { p = Promise.resolve(fetchFn(DATA_URL, { cache: 'no-cache' })); } catch (e) { return Promise.resolve(null); }
    return p.then(function (res) {
      if (!res || res.status !== 200 || typeof res.text !== 'function') return null;
      return Promise.resolve(res.text()).then(parseData);
    }).catch(function () { return null; });
  }

  // ------------------------------------------------------------ teams and the picker
  function nameOf(data, id) {
    var t = has(data.teams, id) ? data.teams[id] : null;
    return isObj(t) && typeof t.name === 'string' && t.name !== '' ? t.name : String(id);
  }

  // The picker entries, in the file's team order: [{ id, name, seed }].
  function teamOptions(data) {
    return Object.keys(data.teams).map(function (id) {
      var t = data.teams[id];
      return { id: id, name: nameOf(data, id), seed: isObj(t) && isNum(t.seed) ? t.seed : null };
    });
  }

  // The team id in a "#team=<id>" hash (with or without the #), or null when the hash has no team part.
  function hashTeam(hash) {
    var parts = String(hash == null ? '' : hash).replace(/^#/, '').split('&');
    for (var i = 0; i < parts.length; i++) {
      if (parts[i].indexOf('team=') === 0) {
        try { return decodeURIComponent(parts[i].slice(5)); } catch (e) { return ''; }
      }
    }
    return null;
  }

  function teamHash(id) { return '#team=' + encodeURIComponent(id); }

  // The hash wins over the stored choice; an unknown id (in the hash, or stored) falls back to the first team.
  function chooseTeam(data, hash, stored) {
    var ids = Object.keys(data.teams), h = hashTeam(hash);
    if (h !== null) return has(data.teams, h) ? h : ids[0];
    if (typeof stored === 'string' && has(data.teams, stored)) return stored;
    return ids[0];
  }

  // ------------------------------------------------------------ the week of one team
  // kind: 'over' (final), 'pending' (no current week yet), 'nogame' (no lineup key for this team) or 'game' (lu is the lineup).
  function weekState(data, id) {
    if (data.final === true) return { kind: 'over' };
    if (data.currentWeek === null || data.currentWeek === undefined) return { kind: 'pending' };
    if (!has(data.lineups, id) || !isObj(data.lineups[id])) return { kind: 'nogame' };
    return { kind: 'game', lu: data.lineups[id] };
  }

  function stateMessage(kind) {
    return '<p class="note">' + esc(kind === 'over' ? OVER : kind === 'pending' ? PENDING : NO_GAME) + '</p>';
  }

  function tierLabel(g) {
    var key = has(TIER_LABEL, g.tier) ? g.tier : 'OTHER';
    if (key === 'OTHER' && typeof g.tierRaw === 'string' && g.tierRaw !== '') return TIER_LABEL.OTHER + ' (' + g.tierRaw.replace(/_/g, ' ').toLowerCase() + ')';
    return TIER_LABEL[key];
  }

  // The bracket or ladder name of the game this team plays in the given week, or null.
  function tierFor(data, id, week) {
    var weeks = list(data.bracket);
    for (var i = 0; i < weeks.length; i++) {
      if (!isObj(weeks[i]) || weeks[i].week !== week) continue;
      var games = list(weeks[i].games);
      for (var j = 0; j < games.length; j++) if (isObj(games[j]) && (games[j].home === id || games[j].away === id)) return tierLabel(games[j]);
    }
    return null;
  }

  function facts(rows) {
    return '<dl class="facts">' + rows.map(function (r) { return '<dt>' + esc(r[0]) + '</dt><dd>' + esc(r[1]) + '</dd>'; }).join('') + '</dl>';
  }

  // ------------------------------------------------------------ section: This week
  // The label and value rows of the This week section for a team that has a game ('game' state); null for any other state. thisWeekHtml and homeSummary share it.
  function weekRows(data, id) {
    var st = weekState(data, id);
    if (st.kind !== 'game') return null;
    var lu = st.lu, opp = lu.opponent === undefined ? null : lu.opponent, tier = tierFor(data, id, lu.week);
    var t = data.teams[id], seed = isObj(t) && isNum(t.seed) ? t.seed : null;
    var rows = [['Team', nameOf(data, id) + (seed !== null ? ' (seed ' + seed + ')' : '')], ['Week', 'Week ' + lu.week]];
    if (tier) rows.push(['Bracket', tier]);
    if (opp === null) {
      rows.push(['Opponent', 'Bye']);
      rows.push(['Live score', 'You ' + fmt(lu.points)]);
      rows.push(['ESPN projection', 'You ' + fmt(lu.projected)]);
    } else {
      var on = nameOf(data, opp);
      rows.push(['Opponent', on]);
      rows.push(['Live score', 'You ' + fmt(lu.points) + DOT + on + ' ' + fmt(lu.opponentPoints)]);
      rows.push(['ESPN projection', 'You ' + fmt(lu.projected) + DOT + on + ' ' + fmt(lu.opponentProjected)]);
    }
    return rows;
  }

  function thisWeekHtml(data, id) {
    var rows = weekRows(data, id);
    if (rows === null) return stateMessage(weekState(data, id).kind);
    return facts(rows);
  }

  // The Home panel's facts for one team: { teamId, name, rows: [[label, value]], message }. rows holds Week, Opponent, Bracket (when there is one) and Live score for a
  // team with a game; message is the fixed sentence for a team with no game, a post-season that is over, or no current week. null for data that is not the schema.
  function homeSummary(data, teamId) {
    if (!isValid(data)) return null;
    var id = has(data.teams, teamId) ? teamId : Object.keys(data.teams)[0], rows = weekRows(data, id), keep = ['Week', 'Opponent', 'Bracket', 'Live score'];
    if (rows === null) {
      var kind = weekState(data, id).kind;
      return { teamId: id, name: nameOf(data, id), rows: [], message: kind === 'over' ? OVER : kind === 'pending' ? PENDING : NO_GAME };
    }
    return { teamId: id, name: nameOf(data, id), rows: rows.filter(function (r) { return keep.indexOf(r[0]) >= 0; }), message: '' };
  }

  // ------------------------------------------------------------ section: Lineup check
  function sortFlags(flags) {
    return flags.map(function (f, i) { return { f: f, i: i }; }).filter(function (x) { return isObj(x.f); }).sort(function (a, b) {
      var ra = has(FLAG_RANK, a.f.flag) ? FLAG_RANK[a.f.flag] : 9, rb = has(FLAG_RANK, b.f.flag) ? FLAG_RANK[b.f.flag] : 9;
      return ra - rb || a.i - b.i;
    }).map(function (x) { return x.f; });
  }

  function statusOfName(roster, name) {
    for (var i = 0; i < roster.length; i++) if (isObj(roster[i]) && roster[i].name === name) return roster[i].status;
    return null;
  }

  function flagText(f, roster) {
    var who = (f.name == null ? '' : f.name + ' ') + '(' + f.slot + ')', where = f.inBest ? ', still in the best lineup' : ', not in the best lineup';
    switch (f.flag) {
      case 'MUST_CHANGE': return 'Must change: ' + who + ' is ' + (has(STATUS_PHRASE, statusOfName(roster, f.name)) ? STATUS_PHRASE[statusOfName(roster, f.name)] : 'unavailable') + ' this week';
      case 'DOUBTFUL': return 'Doubtful: ' + who + where;
      case 'QUESTIONABLE': return 'Questionable: ' + who + where;
      case 'BYE': return 'Bye week: ' + who + ' has no game this week';
      case 'EMPTY': return 'Empty slot: ' + f.slot + ' has no player';
      case 'NO_PROJECTION': return 'No ESPN projection: ' + who + ' counts as 0';
      default: return String(f.flag) + ': ' + who;
    }
  }

  function moveText(m) {
    var slot = m.slot + ': ';
    if (m['in'] != null && m.out != null) return slot + 'start ' + m['in'] + ', bench ' + m.out;
    if (m['in'] != null) return slot + 'start ' + m['in'] + ' (fills the empty slot)';
    if (m.out != null) return slot + 'bench ' + m.out + ' (no replacement available)';
    return slot + 'no change';
  }

  function lineupCheckHtml(data, id) {
    var st = weekState(data, id);
    if (st.kind !== 'game') return stateMessage(st.kind);
    var lu = st.lu, c = isObj(lu.check) ? lu.check : {}, roster = list(lu.roster);
    var moves = list(c.moves).filter(isObj), flags = sortFlags(list(c.flags)), best = list(c.best).filter(isObj);
    var out = [];
    out.push('<p class="totals">ESPN projection: current starters ' + esc(fmt(c.currentProjected)) + ', best lineup ' + esc(fmt(c.bestProjected)) + '</p>');
    if (moves.length === 0 && !(isNum(c.gain) && c.gain > 0)) {
      out.push('<p class="best-note">' + esc(ALREADY_BEST) + '</p>');
    } else {
      out.push('<p class="gain">Gain: ' + (isNum(c.gain) ? '+' + esc(fmt(c.gain)) + ' points' : esc(DASH)) + ' with these moves</p>');
      out.push('<ul class="moves">' + moves.map(function (m) { return '<li>' + esc(moveText(m)) + '</li>'; }).join('') + '</ul>');
    }
    if (flags.length) {
      out.push('<h3>Flags</h3><ul class="flags">' + flags.map(function (f) {
        return '<li class="flag flag-' + (has(FLAG_CLASS, f.flag) ? FLAG_CLASS[f.flag] : 'info') + '">' + esc(flagText(f, roster)) + '</li>';
      }).join('') + '</ul>');
    }
    var empty = list(c.emptyInBest);
    if (empty.length) out.push('<p class="empty-best">No eligible player for: ' + esc(empty.join(', ')) + '. Those slots stay empty in the best lineup.</p>');
    var lockedBest = best.filter(function (b) { return b.locked === true; }).map(function (b) { return b.name + ' (' + b.slot + ')'; });
    if (lockedBest.length) out.push('<p class="locked">Locked, game already started, so the slot stays: ' + esc(lockedBest.join(', ')) + '</p>');
    var lockedBench = roster.filter(function (r) { return isObj(r) && r.slot === 'BENCH' && r.locked === true; }).map(function (r) { return r.name; });
    if (lockedBench.length) out.push('<p class="locked">Locked on the bench, can\'t move in: ' + esc(lockedBench.join(', ')) + '</p>');
    return out.join('');
  }

  // ------------------------------------------------------------ section: Roster
  function rosterHtml(data, id) {
    var st = weekState(data, id);
    if (st.kind !== 'game') return stateMessage(st.kind);
    var rows = list(st.lu.roster).filter(isObj);
    if (!rows.length) return '<p class="note">No players on this roster.</p>';
    var head = [['Slot', ''], ['Player', ''], ['Pos', ''], ['NFL team', ''], ['Status', ''], ['Proj', ' num'], ['Pts', ' num']];
    var h = '<div class="table-wrap"><table class="roster"><thead><tr>' + head.map(function (c) { return '<th scope="col" class="c' + c[1] + '">' + esc(c[0]) + '</th>'; }).join('') + '</tr></thead><tbody>';
    rows.forEach(function (r) {
      var status = (has(STATUS_LABEL, r.status) ? STATUS_LABEL[r.status] : String(r.status == null ? DASH : r.status)) + (r.locked === true ? DOT + 'Locked' : '') + (r.game === 'bye' ? DOT + 'Bye' : '');
      var cls = r.slot === 'BENCH' ? ' bench' : r.slot === 'IR' ? ' ir' : '';
      h += '<tr class="row' + cls + '"><td>' + esc(r.slot) + '</td><td class="who">' + esc(r.name) + '</td><td>' + esc(r.position) + '</td><td>' + esc(r.nflTeam == null ? DASH : r.nflTeam) +
        '</td><td>' + esc(status) + '</td><td class="num">' + esc(fmt(r.projection)) + '</td><td class="num">' + esc(fmt(r.points)) + '</td></tr>';
    });
    return h + '</tbody></table></div>';
  }

  // ------------------------------------------------------------ section: Bracket
  function sideHtml(data, s, label) {
    if (s.id == null) return '<span class="side"><span class="team tbd">' + esc(label) + '</span></span>';
    return '<span class="side' + (s.won ? ' win' : '') + '"><span class="team">' + esc(nameOf(data, s.id)) + '</span>' +
      (isNum(s.pts) ? ' <span class="pts">' + esc(fmt(s.pts)) + '</span>' : '') + (s.won ? ' <span class="won">won</span>' : '') + '</span>';
  }

  function gameHtml(data, w, g, mine, extra) {
    var cw = data.currentWeek, started = data.final === true || (isNum(cw) && w.week <= cw);
    var oneSided = (g.home == null) !== (g.away == null);
    var label = oneSided && started ? 'Bye' : 'TBD';
    var sides = [{ id: g.home, pts: g.homePoints, won: g.winner === 'HOME' }, { id: g.away, pts: g.awayPoints, won: g.winner === 'AWAY' }];
    if (sides[0].id == null && sides[1].id != null) sides.reverse();   // the real team first, then "Bye" or "TBD"
    var isMine = mine !== undefined && (g.home === mine || g.away === mine);
    return '<li class="game' + (isMine ? ' mine' : '') + '">' + sideHtml(data, sides[0], label) + ' <span class="vs">vs</span> ' + sideHtml(data, sides[1], label) +
      (g.winner === 'TIE' ? ' <span class="tie">Tie</span>' : '') + (extra || '') + '</li>';
  }

  function bracketHtml(data, id) {
    var weeks = list(data.bracket).filter(isObj);
    if (!weeks.length) return '<p class="note">No post-season games yet.</p>';
    return weeks.map(function (w) {
      var games = list(w.games).filter(isObj), mine = id;
      var title = 'Week ' + w.week + (w.week === data.currentWeek ? ' (this week)' : '');
      var groups = TIER_ORDER.map(function (tier) {
        var inTier = games.filter(function (g) { return (has(TIER_LABEL, g.tier) ? g.tier : 'OTHER') === tier; });
        if (!inTier.length) return '';
        var name = tier === 'OTHER' ? 'Other games' : TIER_LABEL[tier];
        return '<h4>' + esc(name) + '</h4><ul class="games">' + inTier.map(function (g) {
          var raw = tier === 'OTHER' && typeof g.tierRaw === 'string' && g.tierRaw !== '' ? ' <span class="raw">' + esc(g.tierRaw.replace(/_/g, ' ').toLowerCase()) + '</span>' : '';
          return gameHtml(data, w, g, mine, raw);
        }).join('') + '</ul>';
      }).join('');
      return '<div class="bweek"><h3>' + esc(title) + '</h3>' + (groups || '<p class="note">No games.</p>') + '</div>';
    }).join('');
  }

  // ------------------------------------------------------------ the "Updated" line and the stale warning
  function utcStamp(d) {
    return d.getUTCDate() + ' ' + MONTHS[d.getUTCMonth()] + ' ' + d.getUTCFullYear() + ', ' + pad2(d.getUTCHours()) + ':' + pad2(d.getUTCMinutes()) + ' UTC';
  }

  function agoText(ms) {
    if (!(ms >= 60000)) return 'just now';
    var min = Math.floor(ms / 60000);
    if (min < 60) return min + ' min ago';
    var h = Math.floor(min / 60);
    return h < 48 ? h + ' h ago' : Math.floor(h / 24) + ' days ago';
  }

  // { known, stale, text }: stale is true when collectedAt is more than 6 hours before now (or is not a readable time).
  function updatedInfo(data, now, fmtTime) {
    var t = Date.parse(data.collectedAt);
    if (!isFinite(t)) return { known: false, stale: true, text: 'Updated: time unknown' };
    var age = toMs(now) - t, show = typeof fmtTime === 'function' ? fmtTime : utcStamp;
    return { known: true, stale: age > STALE_MS, text: 'Updated ' + show(new Date(t)) + ' (' + agoText(age) + ')' };
  }

  function updatedHtml(data, now, fmtTime) {
    var u = updatedInfo(data, now, fmtTime);
    return '<p class="updated">' + esc(u.text) + '</p>' + (u.stale ? '<p class="stale" role="alert">' + esc(STALE_TEXT) + '</p>' : '');
  }

  // ------------------------------------------------------------ the whole page for one team
  // data null (or not the schema) gives { available: false, message: UNAVAILABLE }; otherwise every part as a string.
  function buildView(data, teamId, now, fmtTime) {
    if (!isValid(data)) return { available: false, message: UNAVAILABLE };
    var id = has(data.teams, teamId) ? teamId : Object.keys(data.teams)[0];
    return {
      available: true,
      teamId: id,
      options: teamOptions(data),
      updated: updatedHtml(data, now, fmtTime),
      stale: updatedInfo(data, now, fmtTime).stale,
      thisWeek: thisWeekHtml(data, id),
      lineup: lineupCheckHtml(data, id),
      roster: rosterHtml(data, id),
      bracket: bracketHtml(data, id),
      note: FIXED_TEXT,
      credit: data.credit
    };
  }

  // ------------------------------------------------------------ one renderer for the standalone page and the app view
  var LOADING = 'Loading post-season data…';
  var REFETCH_MS = 5 * 60 * 1000;

  function localTime(d) {
    try { return d.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }); } catch (e) { return utcStamp(d); }
  }

  // els: message, content, footer, updated, thisWeek, lineup, roster, bracket, note, credit (elements).
  function showMessage(els, text) {
    els.message.textContent = text;
    els.message.hidden = false;
    els.content.hidden = true;
    els.footer.hidden = true;
  }

  // Fills the elements for one team. Returns the view (see buildView), or null after showing the unavailable message (no data, or a render that threw).
  function paint(els, data, teamId) {
    var v;
    try { v = buildView(data, teamId, new Date(), localTime); } catch (e) { v = { available: false }; }
    if (!v.available) { showMessage(els, UNAVAILABLE); return null; }
    try {
      els.updated.innerHTML = v.updated;
      els.thisWeek.innerHTML = v.thisWeek;
      els.lineup.innerHTML = v.lineup;
      els.roster.innerHTML = v.roster;
      els.bracket.innerHTML = v.bracket;
      els.note.textContent = v.note;
      els.credit.textContent = v.credit;
      els.message.hidden = true;
      els.content.hidden = false;
      els.footer.hidden = false;
    } catch (e) { showMessage(els, UNAVAILABLE); return null; }
    return v;
  }

  // The view inside the app (FFFL-PS3). container is the app's own element; getTeam returns the app's selected team id. The team picker is the app's: this view has none.
  // open() fetches the data the first time and again when the last fetch is more than 5 minutes old; load() does the same without drawing (the Home panel uses it);
  // focusChanged() draws again for the app's new team; summary() is the Home panel's facts, or null while there is no data. Nothing is computed.
  function mount(container, getTeam) {
    var dc = root.document, m = { data: null, tried: false, at: 0, pending: null, opened: false, els: null, clock: false };
    function el(tag, cls, text) {
      var n = dc.createElement(tag);
      if (cls) n.className = cls;
      if (text != null) n.textContent = text;
      return n;
    }
    function team() { try { return typeof getTeam === 'function' ? getTeam() : null; } catch (e) { return null; } }
    function build() {
      var message = el('p', 'ps-message', LOADING), content = el('div', 'ps-content'), foot = el('div', 'ps-foot'), credit = el('p', 'ps-credit'),
        updated = el('div', 'ps-updated'), note = el('p', 'ps-fixed'), parts = {};
      message.setAttribute('role', 'status');
      content.hidden = true;
      foot.hidden = true;
      content.appendChild(updated);
      content.appendChild(note);
      [['thisWeek', 'This week'], ['lineup', 'Lineup check'], ['roster', 'Roster'], ['bracket', 'Bracket']].forEach(function (s) {
        var sec = el('section', 'ps-section'), h = el('h2', null, s[1]), body = el('div', 'ps-body');
        h.id = 'psv-h-' + s[0];
        sec.setAttribute('aria-labelledby', h.id);
        sec.appendChild(h);
        sec.appendChild(body);
        content.appendChild(sec);
        parts[s[0]] = body;
      });
      foot.appendChild(credit);
      while (container.firstChild) container.removeChild(container.firstChild);
      container.appendChild(message);
      container.appendChild(content);
      container.appendChild(foot);
      m.els = { message: message, content: content, footer: foot, updated: updated, thisWeek: parts.thisWeek, lineup: parts.lineup, roster: parts.roster, bracket: parts.bracket, note: note, credit: credit };
    }
    function paintNow() {
      if (!m.els) return;
      if (!m.tried) { showMessage(m.els, LOADING); return; }
      paint(m.els, m.data, team());
    }
    function load() {
      if (m.pending) return m.pending;
      if (m.tried && Date.now() - m.at <= REFETCH_MS) return Promise.resolve(m.data);
      var f = typeof root.fetch === 'function' ? root.fetch.bind(root) : null;
      m.pending = loadData(f).then(function (d) {
        m.pending = null;
        m.tried = true;
        m.at = Date.now();
        if (d || !m.data) m.data = d;   // a failed re-fetch keeps the data already shown (the stale warning still applies)
        return m.data;
      });
      return m.pending;
    }
    function startClock() {
      if (m.clock || typeof root.setInterval !== 'function') return;
      m.clock = true;
      root.setInterval(function () {
        try { if (m.opened && m.els && m.data && !m.els.content.hidden) m.els.updated.innerHTML = updatedHtml(m.data, new Date(), localTime); } catch (e) { /* the next full render repairs it */ }
      }, 60000);
    }
    function open() {
      m.opened = true;
      if (!m.els) build();
      paintNow();
      return load().then(function () { paintNow(); startClock(); }).catch(function () { /* drawn state stays */ });
    }
    function focusChanged() { if (m.opened) paintNow(); }
    function summary() { return m.data ? homeSummary(m.data, team()) : null; }
    return Object.freeze({ open: open, load: load, focusChanged: focusChanged, summary: summary });
  }

  root.FFFL_POSTSEASON = Object.freeze({
    DATA_URL: DATA_URL, STORE_KEY: STORE_KEY, UNAVAILABLE: UNAVAILABLE, FIXED_TEXT: FIXED_TEXT, ALREADY_BEST: ALREADY_BEST, NO_GAME: NO_GAME, OVER: OVER, PENDING: PENDING,
    STALE_TEXT: STALE_TEXT, STALE_MS: STALE_MS, REFETCH_MS: REFETCH_MS,
    isValid: isValid, parseData: parseData, loadData: loadData, teamOptions: teamOptions, hashTeam: hashTeam, teamHash: teamHash, chooseTeam: chooseTeam,
    weekState: weekState, thisWeekHtml: thisWeekHtml, lineupCheckHtml: lineupCheckHtml, rosterHtml: rosterHtml, bracketHtml: bracketHtml,
    updatedInfo: updatedInfo, updatedHtml: updatedHtml, buildView: buildView, homeSummary: homeSummary, mount: mount, esc: esc, fmt: fmt
  });

  // ------------------------------------------------------------ the standalone page (runs only on a page that marks itself: <body class="ps-page">)
  if (typeof root.document === 'undefined' || !root.document || typeof root.document.getElementById !== 'function') return;

  var doc = root.document;
  if (!(doc.body && doc.body.classList && typeof doc.body.classList.contains === 'function' && doc.body.classList.contains('ps-page'))) return;
  function byId(id) { return doc.getElementById(id); }
  var state = { data: null, team: null };

  function readStore() { try { return root.localStorage.getItem(STORE_KEY); } catch (e) { return null; } }
  function writeStore(v) { try { root.localStorage.setItem(STORE_KEY, v); } catch (e) { /* storage blocked: the choice stays in the URL */ } }

  function pageEls() {
    return {
      message: byId('ps-message'), content: byId('ps-content'), footer: byId('ps-footer'), updated: byId('ps-updated'), thisWeek: byId('ps-this-week'),
      lineup: byId('ps-lineup'), roster: byId('ps-roster'), bracket: byId('ps-bracket'), note: byId('ps-note'), credit: byId('ps-credit')
    };
  }

  function showUnavailable() { showMessage(pageEls(), UNAVAILABLE); }

  function render() {
    var v = paint(pageEls(), state.data, state.team);
    if (v) { try { byId('ps-picker').value = v.teamId; } catch (e) { /* the picker keeps its value */ } }
  }

  function renderUpdated() {
    try { if (state.data) byId('ps-updated').innerHTML = updatedHtml(state.data, new Date(), localTime); } catch (e) { /* the next full render repairs it */ }
  }

  function fillPicker() {
    var sel = byId('ps-picker');
    while (sel.firstChild) sel.removeChild(sel.firstChild);
    teamOptions(state.data).forEach(function (o) {
      var opt = doc.createElement('option');
      opt.value = o.id;
      opt.textContent = o.name;
      sel.appendChild(opt);
    });
  }

  function onPick() {
    state.team = chooseTeam(state.data, teamHash(byId('ps-picker').value), null);
    writeStore(state.team);
    try { root.history.replaceState(null, '', teamHash(state.team)); } catch (e) { /* the hash stays as it was */ }
    render();
  }

  function onHash() {
    state.team = chooseTeam(state.data, root.location.hash, readStore());
    render();
  }

  function start() {
    var f = typeof root.fetch === 'function' ? root.fetch.bind(root) : null;
    loadData(f).then(function (data) {
      state.data = data;
      if (!data) { showUnavailable(); return; }
      try {
        fillPicker();
        state.team = chooseTeam(data, root.location.hash, readStore());
        byId('ps-picker').addEventListener('change', onPick);
        root.addEventListener('hashchange', onHash);
        root.setInterval(renderUpdated, 60000);
        render();
      } catch (e) { showUnavailable(); }
    });
  }

  if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', start); else start();
})(globalThis);
