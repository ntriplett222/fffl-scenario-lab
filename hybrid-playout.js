/* Card 45 · Watch a matchup (route #watch). One week's matchup, simulated by engine.js and drawn as an 8-bit football game, one starter at a time.
   The page does no simulation maths of its own: every score, win chance and lead change comes from FFFL.simulateMatchup, the run choices, runSlots,
   runTimeline and the run totals. The football is decoration sized by those points. Ported from the owner's prototype; the artwork is drawn in code.

   Two parts in one file, like hybrid-impact.js:
   1. Pure part: no DOM at load. Exports globalThis.FFFL_HYBRID_PLAYOUT (see scripts/test-hybrid-playout.mjs). Needs globalThis.FFFL and FFFL_FORMAT at call time.
      Every name from the data is escaped with esc() before it reaches HTML.
   2. UI part: defined only when `document` exists. FFFL_HYBRID_PLAYOUT.mount({container, getSeason, getFocus}) returns {open, leave}. It reads
      data/lineups-2026.json the first time the view opens. Sound and music start off on every visit and no AudioContext exists until one is turned on;
      only picker and viewing choices are stored, under their own localStorage key. */
(function (root) {
  'use strict';

  /* ===================== Pure part ===================== */
  const KEY = 'fffl-watch', FILE = 'data/lineups-2026.json';
  // The only choices kept between visits. The week and matchup are not stored: each visit opens the current week and the focus team's game.
  const PREFS = ['lineup', 'view', 'still', 'speed', 'skin'];
  const storedPrefs = o => Object.fromEntries(PREFS.filter(k => o && Object.hasOwn(o, k)).map(k => [k, o[k]]));
  const TEXT = Object.freeze({
    loading: 'Loading the published lineups…',
    missing: 'The projected lineups have not been published yet, so there is no matchup to watch. No numbers are shown rather than guessing.',
    unreadable: 'The projected lineups could not be loaded. Reload the page to try again.',
    broken: 'The matchup could not be computed from the published lineups. Reload the page to try again.',
    decoration: 'The football is decoration, and one run is not a forecast.',
    finished: 'This week is finished: these runs are simulated from projections and are not the real results.',
    partial: 'This playout uses projections only and does not include points already scored this week.',
    noProjection: 'no projection',
    emptySlot: 'Empty slot'
  });
  // Fantasy team colours [main, trim]: the players, benches and bars wear these. A team not listed takes one of SPARE.
  const COLOURS = { wod: ['#e8412c', '#ffd23f'], nix: ['#7fd6ff', '#1d3557'], doug: ['#9b59b6', '#f1c40f'], got: ['#f2c14e', '#6a2c91'], wow: ['#ff7aa2', '#2b2d42'],
    meg: ['#f5f5f5', '#d7263d'], oj: ['#ff9f1c', '#3d2c8d'], rick: ['#b8b8b8', '#c1121f'], chuba: ['#00b3b3', '#fde74c'], hot: ['#a0522d', '#ffb347'],
    ench: ['#b388eb', '#2e1a47'], dak: ['#2f6fd6', '#ff8c1a'] };
  const SPARE = [['#7bd88f', '#14361f'], ['#ffd1dc', '#5a1030']];

  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const engine = () => { if (!root.FFFL) throw new Error('engine.js is not loaded'); return root.FFFL; };
  const format = () => { if (!root.FFFL_FORMAT) throw new Error('number-format.js is not loaded'); return root.FFFL_FORMAT; };
  // A simulated chance (0-100), rounded to what the runs support; a player's or team's points, one decimal.
  const chance = (x, runs) => format().chance(x, runs);
  const points = x => format().score(x, 1);

  // Kickoff times in US Eastern.
  let eastern = null;
  function easternParts(iso) {
    const t = Date.parse(iso);
    if (!Number.isFinite(t)) return null;
    eastern = eastern || new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hourCycle: 'h23' });
    const p = Object.fromEntries(eastern.formatToParts(t).map(x => [x.type, x.value]));
    const h = Number(p.hour) % 24;
    return { day: p.weekday, date: p.day, month: p.month, hour: h + Number(p.minute) / 60, time: `${h % 12 || 12}:${p.minute} ${h >= 12 ? 'PM' : 'AM'}` };
  }
  const slotName = iso => { const e = easternParts(iso); return e ? `${e.day} ${e.time}` : 'No game'; };
  const kickText = iso => { const e = easternParts(iso); return e ? `${e.day} ${e.date} ${e.month}, ${e.time} ET` : 'No kickoff time'; };

  // The weeks in the file; the default is the one being played, otherwise the latest.
  function weekList(lineups) {
    const weeks = Object.keys(lineups?.weeks ?? {}).map(Number).filter(Number.isFinite).sort((x, y) => x - y);
    const current = weeks.find(w => lineups.weeks[w].phase === 'current');
    return { weeks, initial: current ?? weeks[weeks.length - 1] ?? null };
  }
  // The week's real matchups (from `opponent`, each pair once) and the teams without one.
  function weekMatchups(lineups, week) {
    const teams = lineups.weeks[week].teams, seen = new Set(), games = [], idle = [];
    for (const [id, team] of Object.entries(teams)) {
      if (seen.has(id)) continue;
      const other = team.opponent;
      if (other != null && other !== id && Object.hasOwn(teams, other) && !seen.has(other)) { games.push([id, other]); seen.add(id); seen.add(other); }
      else { idle.push(id); seen.add(id); }
    }
    return { games, idle };
  }
  function teamInfo(season, id) {
    const found = season?.teams?.find(t => t.id === id), list = season?.teams ?? [];
    return { id, name: found?.name ?? id, tag: String(id).toUpperCase().slice(0, 5),
      colour: (Object.hasOwn(COLOURS, id) ? COLOURS[id] : SPARE[Math.max(0, list.indexOf(found)) % SPARE.length]) };
  }
  // The selection, made valid for the file: a week that exists and two different teams of it.
  function validSelection(lineups, sel = {}, focus) {
    const list = weekList(lineups), week = list.weeks.includes(Number(sel.week)) ? Number(sel.week) : list.initial;
    const teams = Object.keys(lineups.weeks[week].teams), m = weekMatchups(lineups, week);
    let { a, b } = sel;
    if (!teams.includes(a) || !teams.includes(b) || a === b) {
      const game = m.games.find(g => g.includes(focus)) ?? m.games[0] ?? [teams[0], teams[1]];
      [a, b] = game[1] === focus ? [game[1], game[0]] : game;
    }
    return { week, a, b, kind: ['typical', 'underdog', 'random'].includes(sel.kind) ? sel.kind : 'typical', lineup: sel.lineup === 'best' ? 'best' : 'set' };
  }

  function chooseRun(sim, kind, rng) {
    const E = engine();
    return kind === 'underdog' ? E.underdogRun(sim) : kind === 'random' ? E.randomRun(sim, rng ?? Math.random) : E.typicalRun(sim);
  }
  // Everything the view shows about one matchup. `keep` reuses a simulation when only the run changes.
  function buildModel(lineups, season, sel, { rng, keep } = {}) {
    const E = engine();
    const sim = keep ?? E.simulateMatchup(lineups, sel.week, sel.a, sel.b, { lineup: sel.lineup });
    const pick = chooseRun(sim, sel.kind, rng);
    const teams = sim.ids.map(id => teamInfo(season, id));
    const week = lineups.weeks[sel.week], final = week.phase === 'final';
    // A starter of either team has points or is locked. A player who has not played can carry 0 points.
    const partial = !final && sim.ids.some((id, side) => [...week.teams[id].lineup, ...sim.lineups[side]].some(p => p.locked || p.points));
    const players = sim.lineups.map((l, side) => l.map((p, i) => ({
      name: p.empty ? TEXT.emptySlot : p.name, pos: p.position ?? p.slot, nfl: p.nflTeam ?? '', slot: p.slot, proj: p.projection ?? 0,
      empty: p.empty, noProjection: p.noProjection, kick: p.kickoff, inj: !final && p.status && p.status !== 'ACTIVE' ? p.status : '',
      points: sim.points[side][pick.run * l.length + i]
    })));
    const slots = E.runSlots(sim, pick.run).map(g => ({ ...g, key: slotName(g.kickoff), when: kickText(g.kickoff) }));
    return {
      sel: { ...sel }, week: sim.week, phase: week.phase, partial, sim, run: pick.run, pick, teams, players, slots,
      timeline: E.runTimeline(sim, pick.run), totals: [sim.totals[0][pick.run], sim.totals[1][pick.run]],
      credit: lineups.credit ?? '', collectedAt: lineups.collectedAt ?? '',
      changes: sim.ids.map(id => {
        const t = week.teams[id], set = new Set(t.lineup.map(p => p.name)), best = new Set(t.best.map(p => p.name));
        return { in: t.best.filter(p => p.name != null && !set.has(p.name)).map(p => p.name), out: t.lineup.filter(p => p.name != null && !best.has(p.name)).map(p => p.name),
          gain: (t.projectedBest ?? 0) - (t.projectedSet ?? 0) };
      })
    };
  }
  // The run as the playback's events: each slot, one play per starter (empty slots have no play), the slot's end, then the final.
  // share0 and share are the engine's win chances before and after a play; wp0 and wp are side A's as fractions, for the animation.
  function buildEvents(M) {
    const events = [];
    let share = M.sim.winShare, n = 0, at = 0;
    M.slots.forEach((slot, k) => {
      const mine = M.timeline.slice(at, at += slot.players.length).filter(p => !M.players[p.side][p.index].empty);
      if (!mine.length) return;
      events.push({ t: 'slot', k, first: n });
      for (const p of mine) {
        const wp0 = share[0] / 100, wp = p.winShare[0] / 100, need = p.needs;
        events.push({ t: 'play', k, s: p.side, j: p.index, v: p.points, score: p.score, share0: share, share: p.winShare, wp0, wp, need, leadChange: p.leadChange,
          clutch: p.leadChange || Math.abs(wp - wp0) >= .2, n: n++ });
        share = p.winShare;
      }
      events.push({ t: 'end', k });
    });
    events.push({ t: 'final' });
    return events;
  }

  // One side's win chance before and after a play, rounded from the engine's own figures.
  const swingText = (event, side, runs) => `${chance(event.share0[side], runs)} to ${chance(event.share[side], runs)}`;

  function runLabel(M) {
    const n = M.pick.count.toLocaleString('en-US');
    if (M.pick.kind === 'underdog') return `an underdog win (a middle result of the ${n} runs ${M.teams[M.pick.side].name} won, with both teams near their usual score in those runs)`;
    if (M.pick.kind === 'random') return 'a random run';
    return M.sel.kind === 'underdog' ? 'the typical run (there is no underdog win to show)' : 'the typical run (a middle result, with both teams near their usual score)';
  }
  const dot = t => `<span class="pw-dot" style="background:${t.colour[0]}" aria-hidden="true"></span>`;
  // Next to the action, also on phones and in full screen: each side's share of runs, the projected points and what the football is.
  function oddsHtml(M) {
    const side = s => `<span class="pw-side">${dot(M.teams[s])}<b>${esc(M.teams[s].tag)}</b> wins <b data-share="${s}">${chance(M.sim.winShare[s], M.sim.runs)}</b> of runs · projected <b data-projected="${s}">${points(M.sim.projected[s])}</b></span>`;
    return `<p class="pw-shares">${side(0)}${side(1)}</p><p class="pw-decor">${TEXT.decoration}${M.phase === 'final' ? ' ' + TEXT.finished : ''}</p>` + (M.partial ? `<p class="pw-decor pw-partial">${TEXT.partial}</p>` : '');
  }
  function playerNotes(p) {
    return (p.noProjection ? ` <span class="pw-q">${TEXT.noProjection}</span>` : '') + (p.inj ? ` <span class="pw-q">${esc(p.inj.toLowerCase().replace(/_/g, ' '))}</span>` : '');
  }
  // One side's starters in kickoff order (no kickoff last). The "This run" cells are filled as the run plays.
  function lineupHtml(M, s) {
    const T = M.teams[s], time = p => { const t = Date.parse(p.kick); return Number.isFinite(t) ? t : Infinity; };
    const rows = M.players[s].map((p, j) => ({ p, j })).sort((x, y) => (time(x.p) === time(y.p) ? 0 : time(x.p) - time(y.p)) || x.j - y.j);
    return `<h2>${dot(T)}${esc(T.name)}</h2><table class="pw-lu"><thead><tr><th class="pw-cslot">Slot</th><th>Player</th><th class="pw-cgame">Game</th><th class="pw-n">Proj.</th><th class="pw-n">This run</th></tr></thead><tbody>` +
      rows.map(({ p, j }) => `<tr id="pw-r${s}-${j}"><td class="pw-cslot">${esc(p.slot)}</td><td>${esc(p.name)}${p.empty ? ` <span class="pw-q">${esc(p.slot)}</span>` : ` <span class="pw-soft">${esc(p.pos)}, ${esc(p.nfl)}</span>`}${playerNotes(p)}<span class="pw-gm">${esc(slotName(p.kick))}</span></td><td class="pw-cgame">${esc(slotName(p.kick))}</td><td class="pw-n">${p.noProjection || p.empty ? '—' : points(p.proj)}</td><td class="pw-n" id="pw-v${s}-${j}"></td></tr>`).join('') +
      `</tbody><tfoot><tr><td class="pw-cslot"></td><td><b>Total</b></td><td class="pw-cgame"></td><td class="pw-n"><b>${points(M.sim.projected[s])}</b></td><td class="pw-n" id="pw-t${s}"></td></tr></tfoot></table>`;
  }
  // Slot by slot: points appear once a slot is finished (done[k]).
  function slotsHtml(M, done = [], current = -1) {
    return `<thead><tr><th>Kickoff</th><th class="pw-n">${esc(M.teams[0].tag)}</th><th class="pw-n">${esc(M.teams[1].tag)}</th><th class="pw-n">Score</th></tr></thead><tbody>` +
      M.slots.map((g, k) => `<tr${current === k && !done[k] ? ' class="pw-cur"' : ''}><td>${esc(g.key)}<span class="pw-when">${esc(g.when)}</span></td><td class="pw-n">${done[k] ? points(g.totals[0]) : ''}</td><td class="pw-n">${done[k] ? points(g.totals[1]) : ''}</td><td class="pw-n">${done[k] ? `${points(g.score[0])}–${points(g.score[1])}` : ''}</td></tr>`).join('') + '</tbody>';
  }
  // The final scorecard: each side's starters, best first, with this run's points against the projection. best: {s, j} of the player of the game.
  function scorecardHtml(M, best) {
    const top = Math.max(1, ...M.players.flat().map(p => Math.max(p.points, p.proj)));
    const signed = x => format().signed(x, 1);
    const col = s => {
      const T = M.teams[s], rows = M.players[s].map((p, j) => ({ p, j })).sort((x, y) => y.p.points - x.p.points || y.p.proj - x.p.proj);
      const diff = M.totals[s] - M.sim.projected[s];
      return `<div class="pw-sccol" style="--tc:${T.colour[0]}"><h3><span>${dot(T)}${esc(T.name)}</span><span class="pw-sctotal">${points(M.totals[s])}</span></h3>` +
        `<table class="pw-sct"><thead><tr><th>Player</th><th class="pw-n">Proj.</th><th class="pw-n">Run</th><th class="pw-n">+/−</th></tr></thead><tbody>` +
        rows.map(({ p, j }) => {
          const x = p.points - p.proj, star = best && best.s === s && best.j === j;
          return `<tr${star ? ' class="pw-star"' : ''}><td>${star ? '<span aria-hidden="true">★ </span><span class="pw-sr">Player of the game: </span>' : ''}${esc(p.name)} <span class="pw-soft">${p.empty ? esc(p.slot) : `${esc(p.pos)}, ${esc(p.nfl)}`}</span>${playerNotes(p)}<span class="pw-scbar" aria-hidden="true"><i style="width:${(p.points / top * 100).toFixed(1)}%"></i><u style="left:${(p.proj / top * 100).toFixed(1)}%"></u></span></td>` +
            `<td class="pw-n">${p.noProjection || p.empty ? '—' : points(p.proj)}</td><td class="pw-n"><b>${points(p.points)}</b></td><td class="pw-n">${x >= 0 ? '▲' : '▼'} ${signed(x)}</td></tr>`;
        }).join('') +
        `</tbody><tfoot><tr><td>Total</td><td class="pw-n">${points(M.sim.projected[s])}</td><td class="pw-n" data-total="${s}">${points(M.totals[s])}</td><td class="pw-n">${signed(diff)}</td></tr></tfoot></table></div>`;
    };
    return `<div class="pw-scard" role="group" aria-label="Player scorecard"><span class="pw-glab">Player scorecard</span><div class="pw-scgrid">${col(0)}${col(1)}</div>` +
      `<p class="pw-small">Best first. The bar is this run's points; the thin mark is the projection. ★ Player of the game.</p></div>`;
  }
  const POSITIONS = ['QB', 'RB', 'WR', 'TE', 'K', 'D/ST'];
  function spreadText(sim) {
    return POSITIONS.map(p => { const s = sim.spreads[p]; return `${p} ${Math.round(s.spread * 100)}%${s.source === 'fallback' ? ' (fallback)' : ''}`; }).join(', ');
  }
  function howHtml(M) {
    const sim = M.sim, fallback = POSITIONS.some(p => sim.spreads[p].source === 'fallback'), at = M.collectedAt ? kickText(M.collectedAt) : '';
    return `<ul>
<li><b>The football.</b> ${TEXT.decoration} Each starter gets one play when their kickoff comes up: a run for a running back, a throw for a quarterback, a catch for a receiver or tight end, a kick for a kicker, a sack and return for a defence. The play gains 2 yards per point. Who blocks, who falls and where the ball is caught are made up.</li>
<li><b>The runs.</b> This matchup was simulated ${sim.runs.toLocaleString('en-US')} times with a fixed seed (${sim.seed}), so it gives the same answer each time. The shares carry a sampling error of about ±${format().limit(2 * sim.standardError)} points (two standard errors). A tie counts as half a win to each. The typical run is a middle result, with both teams near their usual score: from the runs close to the median winning margin, the one whose two totals are nearest each team's median total. Its player lines are still a single draw.</li>
<li><b>Spread.</b> Each player's points are drawn around their projection. How far they stray is measured from this season's projections and actual points, one figure per position (standard deviation as a share of the projection): ${spreadText(sim)}.${fallback ? ' Positions marked "fallback" have too few finished games so far, so a set figure is used.' : ''} Players are drawn independently: a quarterback and his receiver are not linked.</li>
<li><b>Finished weeks</b> are also simulated from projections. They are not the real results.</li>
<li><b>Games in progress.</b> ${TEXT.partial}</li>
<li><b>Not the What-If odds.</b> This chance comes from player projections, while What-If uses each team's past scores, so the two can differ.</li>
<li><b>Live win chance.</b> After each play, the same runs are counted again with every finished player fixed at their points in this run.</li>
<li><b>Lineups and projections</b> are the published ones${at ? `, collected ${esc(at)}` : ''}. ${esc(M.credit)}. A player with no projection counts as 0.</li>
<li><b>Themes</b> change page colours only. Credits, all MIT licensed: SynthWave '84 by Robb Owen; Dracula by Dracula Theme; Tokyo Night by Enkia; Night Owl by Sarah Drasner; Cobalt2 by Wes Bos and Roberto Achar; Nord by Sven Greb; Gruvbox (VS Code port) by JD; Catppuccin by Catppuccin; GitHub Light and GitHub Dark High Contrast by GitHub (Primer). FFFL Retro is this page's own palette.</li>
</ul>`;
  }
  function lineupNote(M) {
    const on = M.sel.lineup === 'best';
    const parts = M.changes.map((c, s) => c.in.length
      ? `${M.teams[s].tag} starts ${c.in.join(', ')} for ${c.out.join(', ') || 'an empty slot'} (${format().signed(c.gain, 1)} projected)`
      : `${M.teams[s].tag} is already optimal`);
    return `${on ? 'Optimal lineups (highest projected): ' : 'Lineups as set. With Optimal lineups on, '}${parts.join('; ')}.`;
  }

  // Theme colours, from each theme's own published palette (credits under "How this works").
  // bg/panel/panel2/ink/soft/line/acc: the view. screen/screen2/sline/sink/ssoft/smute/bench: the scoreboards, chart and bench strip,
  // which stay dark in every theme so team colours read the same. onacc: text on the accent. cur: the slot being played.
  // sacc (optional, else acc): accent-coloured text on the dark scoreboards. The contrast of every pair in use is checked by scripts/test-hybrid-playout.mjs.
  const SKIN = (name, light, v) => { const [bg, panel, panel2, ink, soft, line, acc, onacc, shadow, screen, screen2, sline, sink, ssoft, smute, warn, cur, bench, sacc = acc] = v.split(' ');
    return { name, light, c: { bg, panel, panel2, ink, soft, line, acc, onacc, shadow, screen, screen2, sline, sink, ssoft, smute, warn, cur, bench, sacc } }; };
  const SKINS = {
    synthwave84: SKIN("SynthWave '84", false, '#262335 #333041 #403d4d #ffffff #a4a9ce #7686c9 #ff7edb #171520 #100f16 #171520 #0f0e15 #413f48 #ffffff #d1d0d2 #97969b #fede5d #513754 #201e29'),
    retro: SKIN('FFFL Retro', false, '#241431 #33203f #3f2a4d #fbeedd #d9c4cf #8e709e #ff5a3c #1b0c12 #160b1f #160b1f #0f0815 #3a2547 #ffe9c7 #d9c4cf #8f7a99 #ffcf5a #5a2a2a #1d1229'),
    dracula: SKIN('Dracula', false, '#282a36 #343641 #41434d #f8f8f2 #b7bfd4 #7e8dba #bd93f9 #191a21 #121217 #191a21 #101115 #414247 #f8f8f2 #cbccc8 #949494 #f1fa8c #514968 #222329'),
    tokyonight: SKIN('Tokyo Night', false, '#1a1b26 #232431 #2b2d3b #c0c8e8 #9aa1c3 #5a74bc #7aa2f7 #16161e #0f0f15 #16161e #0e0e14 #30323f #c0c8e8 #9aa1c3 #7d839d #ff9e64 #303853 #1c1c25'),
    nightowl: SKIN('Night Owl', false, '#011627 #0e2233 #1b2e3f #d6deeb #9aa9ad #5f7e97 #c792ea #011627 #010f1b #011627 #010e19 #273a4a #d6deeb #abb6c4 #788594 #ecc48d #363a5a #0a1e2f'),
    cobalt2: SKIN('Cobalt2', false, '#193549 #274154 #354d5f #ffffff #cccccc #789bb6 #ffc600 #122738 #0d1b27 #122738 #0c1924 #3d4e5c #ffffff #d0d4d7 #949ea5 #ffa71a #484d36 #1b3040'),
    nord: SKIN('Nord', false, '#2e3440 #383e4a #424854 #eceff4 #c3cad9 #8d94a2 #88c0d0 #2e3440 #20242d #2e3440 #1e222a #4d535e #d8dee9 #bdc3ce #9fa5af #ebcb8b #475763 #353b47'),
    gruvbox: SKIN('Gruvbox Dark', false, '#282828 #343330 #3f3d39 #ebdbb2 #c4b59c #8c867c #fb4934 #242424 #1c1c1c #282828 #1a1a1a #4b4841 #ebdbb2 #c4b796 #9e9680 #fabd2f #603831 #302f2e'),
    mocha: SKIN('Catppuccin Mocha', false, '#1e1e2e #28293a #333446 #cdd6f4 #a7afc9 #7a7d90 #cba6f7 #11111b #0c0c13 #11111b #0b0b12 #333442 #cdd6f4 #a7afc9 #7c8195 #f9e2af #473f5d #191924'),
    latte: SKIN('Catppuccin Latte', true, '#e8ebef #eff1f5 #e2e4ea #3c3f58 #52556b #7c7f93 #8839ef #ffffff #a2a5b3 #1e1e2e #14141e #3e3f52 #cdd6f4 #aab1cc #878ca3 #a50f31 #d8c9f4 #252536 #9c5bf2'),
    githublight: SKIN('GitHub Light', true, '#f6f6f6 #ffffff #ededee #1f2328 #4f5862 #7f8996 #0969da #ffffff #959799 #1f2328 #14171a #474b4f #ffffff #d2d3d4 #9a9c9e #953800 #c9def7 #282c31 #2e80e0'),
    githubdarkhc: SKIN('GitHub Dark High Contrast', false, '#010409 #101318 #1f2227 #ffffff #b7bdc8 #b7bdc8 #409eff #010409 #010306 #010409 #010306 #2f3135 #ffffff #cccdce #8d8e90 #ffb757 #1b324b #0b0e13')
  };
  const api = { KEY, FILE, TEXT, esc, chance, points, slotName, kickText, easternParts, weekList, weekMatchups, teamInfo, validSelection, storedPrefs, swingText, buildModel, buildEvents,
    runLabel, oddsHtml, lineupHtml, slotsHtml, scorecardHtml, howHtml, lineupNote, spreadText, SKINS };
  root.FFFL_HYBRID_PLAYOUT = api;
  if (typeof document === 'undefined') return;

  /* ===================== UI part ===================== */
  const sw = (id, label, extra) => `<button type="button" id="pw-${id}" class="pw-sw${extra || ''}" role="switch" aria-checked="false"><span class="pw-trk" aria-hidden="true"></span>${label}</button>`;
  const grp = (label, html, extra) => `<div class="pw-grp${extra || ''}" role="group" aria-label="${label}"><span class="pw-glab" aria-hidden="true">${label}</span><div class="pw-grow">${html}</div></div>`;
  const SHELL = `<div class="pw-mini" aria-hidden="true"><div><span id="pw-mta"></span><div class="pw-ms" id="pw-msa">0.0</div></div><div class="pw-mm"><div id="pw-mslot"></div><div id="pw-mwin"></div></div><div class="pw-mb"><span id="pw-mtb"></span><div class="pw-ms" id="pw-msb">0.0</div></div><button type="button" id="pw-mplay" tabindex="-1">Play</button></div>
<details class="pw-mpick" id="pw-mpick"><summary><span class="pw-glab">Matchup</span><span id="pw-msum"></span></summary><div class="pw-pick">
  <label class="pw-field">Week <select id="pw-week"></select></label>
  <div class="pw-chips" id="pw-chips" role="group" aria-label="This week's matchups"></div>
  <div class="pw-any" role="group" aria-label="Any two teams"><select id="pw-ta" aria-label="First team"></select><span class="pw-soft" aria-hidden="true">v</span><select id="pw-tb" aria-label="Second team"></select><button type="button" id="pw-swap" aria-label="Swap sides">Swap</button></div>
  <label class="pw-field">Colours <select id="pw-skin"></select></label>
  <p class="pw-small" id="pw-wknote"></p>
</div></details>
<div class="pw-grid">
  <section class="pw-stage" id="pw-stage" aria-label="Playout">
    <div class="pw-fsbar"><button type="button" id="pw-fsctl" aria-expanded="true" aria-controls="pw-ctrls pw-opts">Hide controls</button><button type="button" id="pw-fsexit">Exit full screen</button></div>
    <div class="pw-odds" id="pw-odds"></div>
    <div class="pw-bezel"><canvas id="pw-cv" width="320" height="232" role="img" aria-label="Pixel football field showing the run"></canvas><div class="pw-bcard" id="pw-bcard" hidden></div></div>
    <div class="pw-plain" id="pw-plain"><div class="pw-sb">
      <div><div class="pw-tm" id="pw-pa"></div><div class="pw-sc" id="pw-psa">0.0</div></div>
      <div class="pw-mid"><div id="pw-pslot"></div><div id="pw-pwin"></div></div>
      <div><div class="pw-tm" id="pw-pb"></div><div class="pw-sc" id="pw-psb">0.0</div></div>
    </div></div>
    <div class="pw-leadlab"><span id="pw-lla"></span><span class="pw-soft">Win chance now</span><span id="pw-llb"></span></div>
    <div class="pw-lead" aria-hidden="true"><span id="pw-la"></span><span id="pw-lb"></span></div>
    <div class="pw-scrub"><div class="pw-rail"><input type="range" id="pw-scrub" min="0" max="1000" step="1" value="0" aria-label="Playback position" aria-describedby="pw-scrubtxt"><div class="pw-ticks" id="pw-ticks" aria-hidden="true"></div></div><span id="pw-scrubtxt" class="pw-scrubtxt"></span></div>
    <div class="pw-ctrls" id="pw-ctrls">
      <button type="button" id="pw-play" class="pw-primary">Play</button>
      ${grp('Move', '<button type="button" id="pw-restart">Restart</button><button type="button" id="pw-next" class="pw-nofs">Next slot</button><button type="button" id="pw-skip" class="pw-nofs">Skip to final</button>')}
      ${grp('Pace', '<label class="pw-field">Speed <select id="pw-speed"><option value="0.5">0.5×</option><option value="1">1×</option><option value="2">2×</option><option value="4">4×</option></select></label>')}
    </div>
    <p class="pw-leadtxt" id="pw-leadtxt"></p>
    <p class="pw-ticker" id="pw-ticker"></p>
    <div class="pw-final" id="pw-final" hidden><p id="pw-finaltxt"></p><div class="pw-ctrls" id="pw-finalbtns"></div><div id="pw-finalhl"></div></div>
    <div class="pw-ctrls" id="pw-opts">
      ${grp('Watch', '<label class="pw-field">Run <select id="pw-kind"><option value="typical">Typical run</option><option value="underdog">An underdog win</option><option value="random">A random run</option></select></label>' + sw('lineup', 'Optimal lineups') + '<span class="pw-seg" role="group" aria-label="View"><button type="button" id="pw-vfield" aria-pressed="true">Field</button><button type="button" id="pw-vplain" aria-pressed="false">Scoreboard</button></span><button type="button" id="pw-fsgo">Full screen</button>', ' pw-nofs')}
      ${grp('Sound and motion', sw('music', 'Music') + sw('sound', 'Sound') + sw('motion', 'Reduce motion', ' pw-nofs'))}
    </div>
  </section>
  <div class="pw-aside">
    <div class="pw-card"><h2>This run</h2><p id="pw-runnote"></p><p class="pw-small" id="pw-lunote"></p></div>
    <div class="pw-card"><h2>Win chance, play by play</h2><svg id="pw-swing" viewBox="0 0 300 120" role="slider" tabindex="0" aria-label="Win chance through the run. Tap or use the arrow keys to jump to a play."></svg><p class="pw-small" id="pw-swnote"></p></div>
    <div class="pw-card"><h2>Slot by slot</h2><table class="pw-slots" id="pw-slots"></table></div>
  </div>
</div>
<section class="pw-lineups" aria-label="Lineups"><div class="pw-card" id="pw-lua"></div><div class="pw-card" id="pw-lub"></div></section>
<section class="pw-how pw-card"><h2>How this works</h2><div id="pw-how"></div></section>
<p class="pw-sr" id="pw-live" aria-live="polite"></p>`;

  api.mount = function mount(opts) {
    const box = opts.container;
    const $ = id => box.querySelector('#pw-' + id);
    const F = engine();
    const win = root, doc = document;
    const mq = q => win.matchMedia ? win.matchMedia(q) : { matches: false };
    const mqNarrow = mq('(max-width:600px)'), mqStill = mq('(prefers-reduced-motion: reduce)');
    const P = { week: null, a: null, b: null, kind: 'typical', lineup: 'set', view: null, still: null, speed: 1, skin: 'synthwave84' };
    try { Object.assign(P, storedPrefs(JSON.parse(win.localStorage.getItem(KEY) || '{}'))); } catch (e) { /* storage blocked */ }
    const save = () => { try { win.localStorage.setItem(KEY, JSON.stringify(storedPrefs(P))); } catch (e) { /* storage blocked */ } };
    let picked = false;   // a week or matchup was chosen on this page; it then holds until the page is closed

    let data = null, loading = false, built = false, active = false, raf = 0, last = 0;
    let M = null, EV = [], E = null, NPLAYS = 0, SLOTIX = [[], []], FS = false, PAL = SKINS.synthwave84.c;
    const VIEW = () => FS ? 'field' : (P.view || (mqNarrow.matches ? 'plain' : 'field'));
    const STILL = () => P.still === null || P.still === undefined ? mqStill.matches : !!P.still;
    const colour = (side, k) => M.teams[side].colour[k || 0];
    const timeOf = p => { const t = Date.parse(p.kick); return Number.isFinite(t) ? t : 9e15; };

    function message(text) {
      box.innerHTML = `<section class="panel hybrid-card pv-panel"><p>${esc(text)}</p></section>`;
      built = false;
    }

    /* ---------- build ---------- */
    function shell() {
      box.innerHTML = SHELL;
      built = true;
      $('skin').innerHTML = Object.entries(SKINS).map(([k, s]) => `<option value="${k}">${esc(s.name)}</option>`).join('');
      $('week').innerHTML = weekList(data).weeks.map(w => `<option value="${w}">Week ${w}${data.weeks[w].phase === 'final' ? ' (finished)' : ''}</option>`).join('');
      wire();
      applySkin();
    }
    function picker() {
      const season = opts.getSeason(), name = id => teamInfo(season, id).name;
      const m = weekMatchups(data, P.week), games = m.games;
      const options = Object.keys(data.weeks[P.week].teams).map(id => `<option value="${esc(id)}">${esc(name(id))}${m.idle.includes(id) ? ' (no matchup this week)' : ''}</option>`).join('');
      $('ta').innerHTML = options; $('tb').innerHTML = options;
      $('ta').value = P.a; $('tb').value = P.b; $('week').value = String(P.week); $('kind').value = P.kind; $('speed').value = String(P.speed);
      $('msum').textContent = `${name(P.a)} v ${name(P.b)} · Week ${P.week}`;
      $('chips').innerHTML = games.map(g => {
        const [a, b] = g[0] === P.b && g[1] === P.a ? [g[1], g[0]] : g;
        return `<button type="button" data-a="${esc(a)}" data-b="${esc(b)}" aria-pressed="${a === P.a && b === P.b}">${esc(name(a))} v ${esc(name(b))}</button>`;
      }).join('');
      $('wknote').textContent = m.idle.length ? `No matchup in Week ${P.week}: ${m.idle.map(name).join(', ')}. ${m.idle.length > 1 ? 'They' : 'It'} can still be picked below.` : '';
    }
    // Builds the model for the selection. `keep` reuses the simulation (another run of the same matchup).
    function load(keep) {
      try {
        const sel = validSelection(data, P, opts.getFocus && opts.getFocus());
        Object.assign(P, sel);
        if (!built) shell();
        M = buildModel(data, opts.getSeason(), sel, { keep });
        M.ids = [0, 1];
      } catch (e) {
        if (win.console) win.console.error(e);
        message(TEXT.broken); return;
      }
      save(); picker();
      EV = buildEvents(M); NPLAYS = EV.filter(e => e.t === 'play').length;
      SLOTIX = [[], []];
      EV.forEach(e => { if (e.t === 'play') SLOTIX[e.s][e.j] = e.k; });
      $('odds').innerHTML = oddsHtml(M);
      $('lua').innerHTML = lineupHtml(M, 0); $('lub').innerHTML = lineupHtml(M, 1);
      $('how').innerHTML = howHtml(M);
      $('runnote').textContent = `Playing ${runLabel(M)}.`;
      $('lunote').textContent = lineupNote(M);
      $('lineup').setAttribute('aria-checked', String(P.lineup === 'best'));
      for (const [id, s] of [['pa', 0], ['pb', 1], ['mta', 0], ['mtb', 1]]) { $(id).textContent = M.teams[s].tag; $(id).style.setProperty('--tc', colour(s)); }
      reset(); applyView();
    }

    /* ---------- playback ---------- */
    function dur(ev) {
      if (ev.t === 'slot') return 2600;
      if (ev.t === 'end') return 1000;
      if (ev.t === 'final') return 3000;
      return STILL() ? 1100 : 2000 + 40 * Math.min(ev.v, 30);
    }
    const playP = ev => STILL() ? 1 : seg(E.t / dur(ev), .08, .92);
    function setPlaying(on) {
      E.playing = on;
      $('play').textContent = $('mplay').textContent = on ? 'Pause' : 'Play';
    }
    function reset() {
      E = { i: 0, t: 0, playing: false, started: false, sc: [0, 0], shown: [0, 0], from: [0, 0], wp: M.sim.winShare[0] / 100, wpDone: M.sim.winShare[0] / 100, share: M.sim.winShare,
        cam: null, banner: null, parts: [], slotDone: [], curSlot: -1, celebrate: 0, play: null, pre: null, done: new Map(), cnt: [0, 0], last: '', light: null, fade: 0, hold: 0, replay: null, shake: 0 };
      box.querySelectorAll('tr.pw-now').forEach(r => r.classList.remove('pw-now'));
      for (let s = 0; s < 2; s++) M.players[s].forEach((p, j) => { const c = $(`v${s}-${j}`); if (c) c.textContent = ''; });
      $('t0').textContent = ''; $('t1').textContent = '';
      setPlaying(false);
      const text = `Ready: ${M.teams[0].name} v ${M.teams[1].name}, Week ${M.week}. Press Play.`;
      $('ticker').textContent = text;
      swKey = ''; $('final').hidden = true; slotTable(); hud(); status(); scrubSync();
    }
    function start() { if (!E.started) { E.started = true; E.t = 0; begin(EV[0]); } }
    const slotTable = () => { $('slots').innerHTML = slotsHtml(M, E.slotDone, E.curSlot); };
    const lead = () => E.shown[0] - E.shown[1];
    const winText = share => { const s = share[0] >= share[1] ? 0 : 1; return `${M.teams[s].tag} ${chance(share[s], M.sim.runs)} to win`; };
    // The visible line changes with every event. The live region gets at most one message at a time, and above 1x only slots and the final.
    let liveTimer = 0, liveAt = 0;
    function say(text, important) {
      $('ticker').textContent = text;
      if (!important && (P.speed > 1 || Date.now() - liveAt < 2500)) return;
      clearTimeout(liveTimer);
      liveTimer = setTimeout(() => { liveAt = Date.now(); if (built) $('live').textContent = text; }, 150);
    }
    const playerWords = (s, p) => `${M.teams[s].tag}'s ${p.name} (${p.pos}${p.nfl ? ', ' + p.nfl : ''})`;
    const lastName = p => {
      if (p.pos === 'D/ST') return p.name;
      const t = p.name.split(' ').filter(w => w && !SUFFIX.has(w.toUpperCase()));
      return t[t.length - 1] || p.name;
    };
    const nameList = list => {
      const n = list.map(lastName);
      if (n.length > 3) return `${n.slice(0, 2).join(', ')} and ${n.length - 2} others`;
      return n.length > 1 ? `${n.slice(0, -1).join(', ')} and ${n[n.length - 1]}` : n[0];
    };
    const projWords = p => p.noProjection ? TEXT.noProjection : `projected ${points(p.proj)}`;
    function begin(ev) {
      if (!ev) return;
      E.hold = 0; if (E.banner && E.banner.keep) E.banner = null;
      if (ev.t === 'slot') {
        const g = M.slots[ev.k]; E.curSlot = ev.k; E.last = '';
        const rows = [0, 1].map(s => g.players.filter(p => p.side === s).map(p => M.players[s][p.index]).filter(p => !p.empty));
        const n = rows[0].length + rows[1].length, pl = k => `${k} player${k === 1 ? '' : 's'}`;
        E.banner = { intro: rows, text: g.key.toUpperCase(), sub: `${g.noGame ? 'No kickoff time' : g.when.replace(' ET', '')} - ${pl(n)}`.toUpperCase(), t: 0 };
        const who = s => `${M.teams[s].tag} ${rows[s].length ? rows[s].map(p => `${lastName(p)} (${p.pos})`).join(', ') : 'nobody'}`;
        say(`${g.key}: ${pl(n)} take the field. ${who(0)}. ${who(1)}.`, true);
        slotTable();
      } else if (ev.t === 'play') {
        const p = M.players[ev.s][ev.j];
        E.from = E.sc.slice(); E.banner = null; E.wp = ev.wp0;
        E.play = makePlay(ev);
        box.querySelectorAll('tr.pw-now').forEach(r => r.classList.remove('pw-now'));
        const row = $(`r${ev.s}-${ev.j}`); if (row) row.classList.add('pw-now');
        if (ev.need !== null) {
          E.hold = 2200;
          E.banner = { text: 'LAST ONE UP', sub: `${shortName(p)} NEEDS ${points(ev.need)} TO WIN`, t: 0, side: ev.s, hold: 1, keep: 1 };
          say(`Last one up: ${playerWords(ev.s, p)} needs ${points(ev.need)} to win, ${projWords(p)}.`, true);
        } else say(`${E.last ? E.last + ' ' : ''}Up: ${playerWords(ev.s, p)}, ${projWords(p)}.`);
      } else if (ev.t === 'end') {
        const g = M.slots[ev.k];
        say(`${E.last ? E.last + ' ' : ''}${g.key} done: ${M.teams[0].tag} +${points(g.totals[0])}, ${M.teams[1].tag} +${points(g.totals[1])}.`, true);
      } else if (ev.t === 'final') {
        E.sc = M.totals.slice(); E.shown = E.sc.slice();
        const w = E.sc[0] === E.sc[1] ? null : E.sc[0] > E.sc[1] ? 0 : 1;
        E.banner = { text: 'FINAL', sub: w === null ? 'A TIE' : `${M.teams[w].tag} WINS`, t: 0, side: w, fin: 1 };
        if (w !== null) { burst(w, 80); E.celebrate = 2400; }
        say(`Final of this run: ${M.teams[0].tag} ${points(E.sc[0])}, ${M.teams[1].tag} ${points(E.sc[1])}. ${w === null ? 'A tie.' : `${M.teams[w].name} won this run.`}`, true);
        showFinal(w); status();
      }
    }
    function finish(ev) {
      if (ev.t === 'play') {
        E.sc = ev.score.slice(); E.shown = E.sc.slice(); E.wp = ev.wp; E.wpDone = ev.wp; E.share = ev.share;
        E.done.set(`${ev.s}-${ev.j}`, ev.v); E.cnt[ev.s]++;
        const p = M.players[ev.s][ev.j], T = M.teams[ev.s];
        const mine = w => ev.s ? 1 - w : w, swing = mine(ev.wp) - mine(ev.wp0);
        const c = $(`v${ev.s}-${ev.j}`); if (c) c.textContent = points(ev.v);
        $('t0').textContent = points(E.sc[0]); $('t1').textContent = points(E.sc[1]);
        if (ev.leadChange) {
          const s = E.sc[0] > E.sc[1] ? 0 : 1;
          E.banner = { text: 'LEAD CHANGE', sub: `${M.teams[s].tag} IN FRONT`, t: 0, side: s, hold: 1 };
          burst(s, 30);
        } else if (ev.v >= 20) {
          E.banner = { text: 'BIG DAY', sub: `${p.name.toUpperCase()} ${points(ev.v)}`, t: 0, side: ev.s, hold: 1 };
          burst(ev.s, 50); E.celebrate = 1400;
        } else if (Math.abs(swing) >= .2) {
          E.banner = { text: 'BIG SWING', sub: `${T.tag} ${swingText(ev, ev.s, M.sim.runs).toUpperCase()}`, t: 0, side: swing > 0 ? ev.s : 1 - ev.s, hold: 1 };
        } else if (p.proj >= 8 && ev.v < 3) {
          E.banner = { text: 'STUFFED', sub: `${p.name.toUpperCase()} ${points(ev.v)}`, t: 0, hold: 1 };
        }
        E.last = `${T.tag}: ${p.name} ${points(ev.v)} (${E.play ? E.play.desc + ', ' : ''}${projWords(p)}). Now ${winText(ev.share)}.`;
      } else if (ev.t === 'end') {
        E.slotDone[ev.k] = true; slotTable();
      }
      hud(); status();
    }
    function step(dt) {
      if (!E.playing) return;
      if (E.replay && E.replay.wait > 0) { E.replay.wait -= dt; if (E.replay.wait <= 0) nextReplay(); return; }
      if (E.hold > 0) { E.hold -= dt; if (E.hold <= 0) { E.hold = 0; if (E.banner && E.banner.keep) E.banner = null; } return; }
      E.t += dt;
      while (E.i < EV.length && E.t >= dur(EV[E.i])) {
        const ev = EV[E.i];
        E.t -= dur(ev); finish(ev); sfxEnd(ev);
        if (E.replay && ev.t === 'play') { E.replay.wait = 1800; E.t = dur(ev) - 1; hud(); return; }
        E.i++;
        if (E.i < EV.length) { begin(EV[E.i]); sfxBegin(EV[E.i]); }
      }
      if (E.i >= EV.length) { E.i = EV.length - 1; setPlaying(false); }
      const ev = EV[E.i];
      if (ev.t === 'play' && E.play) {
        const p = playP(ev), g = E.play.g(p);
        if (!E.midSfx && p >= .12) { E.midSfx = true; sfxMid(ev); }
        if (!STILL() && E.play.tk && E.hitFor !== E.play && p >= E.play.tk.t) { E.hitFor = E.play; sfx('hit'); }
        // between two engine scores while the play is drawn
        E.shown = E.from.slice(); E.shown[ev.s] = E.from[ev.s] + ev.v * g;
        E.wp = ev.wp0 + (ev.wp - ev.wp0) * g;
      }
      hud();
    }
    function jumpTo(pred) {
      if (!E.started) { start(); if (pred(EV[0]) && EV[0].t !== 'slot') return; }
      E.t = 0;
      while (E.i < EV.length - 1 && !pred(EV[E.i])) { finish(EV[E.i]); E.i++; begin(EV[E.i]); }
      E.shown = E.sc.slice(); hud(); status(); scrubSync();
    }
    // Play n (0-based) from a fresh start, so nothing is counted twice; NPLAYS means the final.
    function jumpPlay(n, keepReplay, tap) {
      const R = keepReplay ? E.replay : null;
      const atEnd = tap && E.started && EV[E.i].t === 'final';
      const playing = E.playing || atEnd;
      reset(); start(); E.replay = R;
      jumpTo(n >= NPLAYS ? (ev => ev.t === 'final') : (ev => ev.t === 'play' && ev.n === n));
      E.parts = []; E.celebrate = 0;
      if (n >= NPLAYS) { setPlaying(false); sfx('final'); }
      else { setPlaying(playing); if (playing) sfxBegin(EV[E.i]); }
    }
    // The playback bar: the run as one timeline of event lengths. Seeking replays finish() from the start, so it only moves the display.
    function tline() { let tot = 0; const at = EV.map(ev => { const a = tot; tot += dur(ev); return a; }); return { at, tot }; }
    function tpos() {
      if (!E.started) return 0;
      const { at, tot } = tline();
      return Math.min(tot, at[E.i] + Math.min(E.t, dur(EV[E.i])));
    }
    function seekTo(ms) {
      const { at, tot } = tline();
      ms = Math.max(0, Math.min(tot - 1, ms));
      let i = 0; while (i < EV.length - 1 && at[i + 1] <= ms) i++;
      const off = Math.min(ms - at[i], dur(EV[i]) - 1), playing = E.playing;
      if (!E.started || i < E.i) { reset(); start(); }
      while (E.i < i) { finish(EV[E.i]); E.i++; begin(EV[E.i]); }
      setPlaying(playing); E.replay = null;
      E.t = off; E.parts = []; E.celebrate = 0; E.shake = 0;
      if (off > 0) { E.hold = 0; if (E.banner && E.banner.keep) E.banner = null; }
      const ev = EV[E.i];
      if (ev.t === 'play' && E.play) {
        const p = playP(ev), g = E.play.g(p);
        E.midSfx = p >= .12;
        E.hitFor = E.tkFor = E.play.tk && p >= E.play.tk.t ? E.play : null;
        E.shown = E.from.slice(); E.shown[ev.s] = E.from[ev.s] + ev.v * g;
        E.wp = ev.wp0 + (ev.wp - ev.wp0) * g;
      } else E.shown = E.sc.slice();
      if (E.banner && E.banner.intro && off > 0) E.banner.t = Math.max(E.banner.t, 220);
      hud(); status(); scrubText();
    }
    const playStarts = () => { const { at } = tline(); return EV.map((ev, i) => ev.t === 'play' || ev.t === 'final' ? at[i] : -1).filter(a => a >= 0); };
    function scrubText() {
      const ev = E.started && EV[E.i];
      let s;
      if (!ev) s = `Kickoff · 0 of ${NPLAYS} played`;
      else if (ev.t === 'final') s = `Final · ${NPLAYS} of ${NPLAYS} played`;
      else s = `${M.slots[E.curSlot].key} · ${ev.t === 'play' ? `play ${ev.n + 1} of ${NPLAYS}` : `${E.cnt[0] + E.cnt[1]} of ${NPLAYS} played`}`;
      const t = $('scrubtxt');
      if (t.textContent !== s) { t.textContent = s; $('scrub').setAttribute('aria-valuetext', s); }
    }
    const SC = { drag: false, was: false, sig: '' };
    function scrubSync() {
      const r = $('scrub'), { at, tot } = tline(), sig = `${M.sim.seed}|${M.run}|${EV.length}|${tot}`;
      if (sig !== SC.sig || !$('ticks').firstChild) {
        SC.sig = sig;
        $('ticks').innerHTML = EV.map((ev, i) => ev.t === 'slot' && i > 0 ? `<i style="left:${(at[i] / tot * 100).toFixed(2)}%"></i>` : '').join('');
      }
      if (!SC.drag) { const v = String(Math.round(tpos() / tot * 1000)); if (r.value !== v) r.value = v; }
      scrubText();
    }
    const scrubHold = () => { if (!SC.drag) { SC.drag = true; SC.was = E.playing; E.playing = false; } };
    function scrubLet() {
      if (!SC.drag) return;
      SC.drag = false;
      setPlaying(SC.was && EV[E.i].t !== 'final');
    }

    /* ---------- final: highlights, replays, player of the game, scorecard ---------- */
    let HL = [];
    function replayTo(n) {
      const R = E.replay;
      jumpPlay(n, true); if (!E.playing) sfxBegin(EV[E.i]);
      setPlaying(true);
      const ev = EV[E.i];
      say(`Replay ${R.idx + 1} of ${R.list.length}: ${playerWords(ev.s, M.players[ev.s][ev.j])}.`, true);
    }
    function nextReplay() {
      const R = E.replay; R.wait = 0; R.idx++;
      if (R.idx < R.list.length) replayTo(R.list[R.idx]);
      else { E.replay = null; jumpPlay(NPLAYS); }
    }
    function startReplay(list) {
      audio(); E.replay = { list, idx: 0, wait: 0 }; replayTo(list[0]);
      const v = VIEW() === 'plain' ? $('plain') : $('cv');
      if (v.getBoundingClientRect().top < 0) v.scrollIntoView({ block: 'start', behavior: STILL() ? 'auto' : 'smooth' });
      $('play').focus({ preventScroll: true });
    }
    function showFinal(w) {
      $('finaltxt').innerHTML = `<b>Final of this run${M.sel.lineup === 'best' ? ' (optimal lineups)' : ''}: ${esc(M.teams[0].tag)} <span data-final="0">${points(E.sc[0])}</span>, ${esc(M.teams[1].tag)} <span data-final="1">${points(E.sc[1])}</span>.</b> ${w === null ? 'A tie in this run.' : `${esc(M.teams[w].name)} won this run.`} Across all ${M.sim.runs.toLocaleString('en-US')} runs: ${esc(M.teams[0].tag)} ${chance(M.sim.winShare[0], M.sim.runs)}, ${esc(M.teams[1].tag)} ${chance(M.sim.winShare[1], M.sim.runs)}.`;
      const choices = [['underdog', 'Watch an underdog win'], ['random', P.kind === 'random' ? 'Watch another random run' : 'Watch a random run'], ['typical', 'Watch the typical run']].filter(o => o[0] !== P.kind || o[0] === 'random');
      $('finalbtns').innerHTML = choices.map(o => `<button type="button" data-kind="${o[0]}">${o[1]}</button>`).join('') + '<button type="button" data-kind="again">Watch again</button>';
      // the 3 biggest win-chance swings, in the order they happened, and the player of the game
      const plays = EV.filter(e => e.t === 'play'), sw3 = e => Math.abs(e.wp - e.wp0);
      HL = plays.filter(e => sw3(e) >= .005).sort((x, y) => sw3(y) - sw3(x) || x.n - y.n).slice(0, 3).sort((x, y) => x.n - y.n);
      const pair = (s, e) => swingText(e, s, M.sim.runs);
      const line = e => { const up = e.wp >= e.wp0 ? 0 : 1; return `<b>${esc(M.teams[e.s].tag)}: ${esc(M.players[e.s][e.j].name)} ${points(e.v)}</b> <span>${esc(M.teams[up].tag)} ${pair(up, e)}</span>`; };
      const cand = plays.filter(e => w === null || e.s === w), gain = e => w === null ? sw3(e) : (w ? e.wp0 - e.wp : e.wp - e.wp0);
      const best = cand.slice().sort((x, y) => gain(y) - gain(x) || y.v - x.v)[0];
      let potg = '';
      E.best = best || null;
      if (best) {
        const p = M.players[best.s][best.j], T = M.teams[best.s];
        potg = `<div class="pw-potg"><span class="pw-glab">Player of the game</span><b>${esc(p.name)}</b> (${esc(p.pos)}, ${esc(p.nfl)}, ${esc(T.tag)}): ${points(best.v)} points, ${esc(projWords(p))}.${gain(best) >= .005 ? ` Took ${esc(T.tag)} from ${pair(best.s, best)} to win.` : ''}</div>`;
      }
      $('finalhl').innerHTML = potg + (HL.length ? `<ol class="pw-hl" aria-label="Biggest swings">${HL.map(e => `<li><span>${line(e)}</span><button type="button" data-rep="${e.n}">Replay</button></li>`).join('')}</ol>
<div class="pw-ctrls"><button type="button" data-rep="all">Replay the ${HL.length > 1 ? `${HL.length} biggest swings` : 'biggest swing'}</button></div>` : '') + scorecardHtml(M, best);
      $('final').hidden = false;
    }

    /* ---------- scoreboards, status line and swing chart ---------- */
    const slotTitle = () => { const ev = EV[E.i]; return E.curSlot < 0 || !ev ? 'KICKOFF' : ev.t === 'final' ? 'FINAL' : M.slots[E.curSlot].key.toUpperCase(); };
    function hud() {
      const sa = points(E.shown[0]), sb = points(E.shown[1]);
      $('psa').textContent = $('msa').textContent = sa; $('psb').textContent = $('msb').textContent = sb;
      $('pslot').textContent = $('mslot').textContent = slotTitle();
      const wa = E.wp * 100;
      $('la').style.cssText = `width:${wa}%;background:${colour(0)}`;
      $('lb').style.cssText = `width:${100 - wa}%;background:${colour(1)}`;
      const label = `Pixel football field. ${M.teams[0].tag} ${points(E.sc[0])}, ${M.teams[1].tag} ${points(E.sc[1])}. ${winText(E.share)}.`;
      if ($('cv').getAttribute('aria-label') !== label) $('cv').setAttribute('aria-label', label);
      swing();
    }
    // The line under the bar changes only when a play ends. "Still to come" adds up the projections of starters who have not played yet.
    function status() {
      const share = E.share, d = E.sc[0] - E.sc[1], played = E.cnt[0] + E.cnt[1];
      const left = [0, 1].map(s => M.players[s].filter((p, j) => !p.empty && !E.done.has(`${s}-${j}`)));
      const toCome = left.map(l => l.reduce((t, p) => t + p.proj, 0));
      const fin = E.started && EV[E.i].t === 'final';
      const fav = share[0] >= share[1] ? 0 : 1, n = k => `${k} player${k === 1 ? '' : 's'}`;
      const ld = Math.abs(d) < .05 ? null : d > 0 ? 0 : 1, tag = s => esc(M.teams[s].tag);
      let t;
      if (fin) t = `<b>Final of this run: ${ld === null ? `level at ${points(E.sc[0])}` : `${tag(ld)} wins by ${points(Math.abs(d))}`}.</b>`;
      else {
        const state = !played ? 'Before kickoff' : ld === null ? `Level at ${points(E.sc[0])}` : `${tag(ld)} leads by ${points(Math.abs(d))}`;
        t = `<b>${state}</b> · Still to come: ${tag(0)} ${points(toCome[0])} projected (${n(left[0].length)}), ${tag(1)} ${points(toCome[1])} (${n(left[1].length)}).`;
        if (ld !== null && played) {
          // what the side behind needs: the gap, plus what the leader is still projected to add
          const behind = 1 - ld;
          if (!left[behind].length) t += ` ${tag(behind)} has no one left to play.`;
          else {
            const { target, need } = F.toPass(E.sc[behind], E.sc[ld], left[ld].map(p => p.proj));
            t += `<span class="pw-needs"><b>${tag(behind)} needs ${points(need)}</b> from ${esc(nameList(left[behind]))} (projected ${points(toCome[behind])})${left[ld].length ? ` to pass ${tag(ld)}'s projected ${points(target)}` : ' to win'}.</span>`;
          }
        }
      }
      $('leadtxt').innerHTML = t;
      $('lla').innerHTML = `${dot(M.teams[0])}${tag(0)} <b>${chance(share[0], M.sim.runs)}</b>`;
      $('llb').innerHTML = `<b>${chance(share[1], M.sim.runs)}</b> ${tag(1)} ${dot(M.teams[1])}`;
      $('pwin').textContent = $('mwin').textContent = fin ? (ld === null ? 'A TIE' : `${M.teams[ld].tag} WINS`) : `${M.teams[fav].tag} ${chance(share[fav], M.sim.runs)} TO WIN`;
    }
    let swKey = '';
    function swing() {
      const ev = EV[E.i], cur = E.started && ev.t === 'play' && E.play ? ev : null;
      const done = E.cnt[0] + E.cnt[1];
      const gf = cur ? E.play.g(playP(cur)) : 0;
      const key = `${M.sim.seed}|${M.run}|${done}|${Math.round(gf * 40)}`;
      if (key === swKey) return; swKey = key;
      const T = Math.max(1, NPLAYS), X = i => 6 + i * 288 / T, Y = w => 8 + (1 - w) * 104, y50 = Y(.5);
      const plays = EV.filter(e => e.t === 'play');
      const pts = [[X(0), Y(M.sim.winShare[0] / 100)]];
      for (let i = 0; i < done; i++) pts.push([X(i + 1), Y(plays[i].wp)]);
      if (cur && gf > 0 && done < NPLAYS) pts.push([X(done + gf), Y(E.wp)]);
      const line = pts.map(q => q[0].toFixed(1) + ',' + q[1].toFixed(1)).join(' ');
      const end = pts[pts.length - 1];
      const area = `${pts[0][0].toFixed(1)},${y50} ${line} ${end[0].toFixed(1)},${y50}`;
      const seps = EV.filter(e => e.t === 'slot' && e.first > 0).map(e => `<line x1="${X(e.first).toFixed(1)}" x2="${X(e.first).toFixed(1)}" y1="4" y2="116" style="stroke:var(--pw-sline)"/>`).join('');
      const sv = $('swing');
      sv.innerHTML = `<defs><clipPath id="pw-swa"><rect x="0" y="0" width="300" height="${y50}"/></clipPath><clipPath id="pw-swb"><rect x="0" y="${y50}" width="300" height="${120 - y50}"/></clipPath></defs>
<rect width="300" height="120" style="fill:var(--pw-screen)"/>${seps}<line x1="0" x2="300" y1="${y50}" y2="${y50}" style="stroke:var(--pw-smute)" stroke-dasharray="3 3"/>
<polygon points="${area}" fill="${colour(0)}" opacity=".55" clip-path="url(#pw-swa)"/><polygon points="${area}" fill="${colour(1)}" opacity=".55" clip-path="url(#pw-swb)"/>
<polyline points="${line}" fill="none" style="stroke:var(--pw-sink)" stroke-width="2" stroke-linejoin="round"/><circle cx="${end[0].toFixed(1)}" cy="${end[1].toFixed(1)}" r="3.5" style="fill:var(--pw-sink)"/>`;
      sv.setAttribute('aria-valuemin', 0); sv.setAttribute('aria-valuemax', T); sv.setAttribute('aria-valuenow', done);
      sv.setAttribute('aria-valuetext', `${done} of ${T} players played. ${winText(E.share)}.`);
      $('swnote').textContent = `Before kickoff: ${winText(M.sim.winShare)}.${done ? ` After ${done} of ${T} players: ${winText(E.share)}.` : ''} Above the dashed line favours ${M.teams[0].tag}, below favours ${M.teams[1].tag}. Tap the chart to jump to a play.`;
    }

    /* ---------- plays (decoration sized by points) ---------- */
    const W = 320, H = 232, PPY = 4, FY = 72, FB = 188, MY = 130;
    const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
    const seg = (p, a, b) => clamp((p - a)/(b - a), 0, 1);
    const sm = t => t*t*(3 - 2*t);
    const lerp = (a, b, t) => a + (b - a)*t;
    const out = t => 1 - (1 - t)*(1 - t);
    /* still moving when it ends, so a carrier is hit at speed rather than stopping first */
    const hitEase = t => t*(1.6 - .6*t);
    const spotX = ld => 10 + clamp(50 + 2*ld, 1, 99);
    function keys(K){
      return p => {
        if (p <= K[0][0]) return {x:K[0][1], y:K[0][2]};
        for (let i = 1; i < K.length; i++) if (p <= K[i][0]) { const t = (p - K[i-1][0])/(K[i][0] - K[i-1][0]); return {x:lerp(K[i-1][1], K[i][1], t), y:lerp(K[i-1][2], K[i][2], t)}; }
        const l = K[K.length - 1]; return {x:l[1], y:l[2]};
      };
    }
    function stay(a){ a.f = () => ({x:a.bx, y:a.by}); }
    function chase(a, tgt, t0, rate, lag, ox, oy){
      a.f = p => { const q = sm(seg(p, t0, t0 + rate)), t = tgt(clamp(p - lag, 0, 1)); return {x:lerp(a.bx, t.x + ox, q), y:lerp(a.by, t.y + oy, q)}; };
    }
    function freeze(a, t){ const f = a.f; a.f = p => f(Math.min(p, t)); a.down = p => p >= t; }
    /* display only: the ball carrier is brought down at the moment the gain ends, instead of stopping while the defence
       catches up. The tackler is a free defender, preferably one in front who meets the carrier head-on; otherwise the
       nearest one, who comes in from the side. Carrier and tackler fall together; draw() and step() add the puff and the hit. */
    function tackle(S, car, pool, tc, dir, lead){
      const f0 = car.f, at = f0(tc), ts = Math.max(0, tc - .18);
      car.f = p => f0(Math.min(p, tc)); car.down = p => p >= tc;
      S.tk = {t:tc, x:at.x, y:at.y};
      const ok = pool.filter(d => d !== car && !d.down(tc));
      if (lead && ok.includes(lead)) {
        /* the deep defender reads the play, then comes up (or drops back, staying in front) to meet the carrier face to face */
        const g0 = lead.f, t0 = .12, from = g0(t0), tx = at.x + dir*1.4, ty = at.y + clamp(from.y - at.y, -3, 3);
        lead.f = p => {
          if (p <= t0) return g0(p);
          const q = sm(seg(p, t0, tc)), x = lerp(from.x, tx, q), ahead = f0(Math.min(p, tc)).x + dir*lerp(5, 1.4, seg(p, t0, tc));
          return {x: dir > 0 ? Math.max(x, ahead) : Math.min(x, ahead), y: lerp(from.y, ty, q)};
        };
        lead.down = p => p >= tc; lead.faceAt = p => p > t0 ? -dir : lead.face;
        S.tk.head = true; return;
      }
      if (!ok.length) return;
      const dist = d => { const q = d.f(ts); return Math.hypot((q.x - at.x)*PPY, q.y - at.y); };
      const near = l => l.reduce((a, b) => dist(b) < dist(a) ? b : a);
      const front = ok.filter(d => (d.f(ts).x - at.x)*dir > .5 && dist(d) < 70);
      const head = front.length > 0, d = near(head ? front : ok), g0 = d.f, from = g0(ts), face = d.face;
      const sy = Math.sign(from.y - at.y) || 1;
      const tx = head ? at.x + dir*1.4 : at.x + dir*.3, ty = head ? at.y + clamp(from.y - at.y, -3, 3) : at.y + sy*5;
      d.f = p => { if (p <= ts) return g0(p); const q = seg(p, ts, tc); return {x:lerp(from.x, tx, q*q*(2 - q)), y:lerp(from.y, ty, q)}; };
      d.down = p => p >= tc; d.faceAt = p => p > ts ? (Math.sign(at.x - from.x) || -dir) : face;
      S.tk.head = head;
    }
    function jostle(a, k, push){ a.f = p => { const q = sm(seg(p, .06, .2)); return {x:a.bx + push*q + Math.sin(p*38 + k)*.25*q, y:a.by + Math.cos(p*31 + k)*1.2*q}; }; }
    function formation(od, x0, offId, defId){
      const A = [];
      const add = (team, role, x, y, face) => { const a = {team, role, bx:x, by:y, face, ph:A.length*.37, down:() => false}; stay(a); A.push(a); return a; };
      const ol = [-2, -1, 0, 1, 2].map(k => add(offId, 'OL', x0 - od*.9, MY + k*9, od));
      const te = add(offId, 'TE', x0 - od*.9, MY + 28, od);
      const qb = add(offId, 'QB', x0 - od*4, MY, od);
      const rb = add(offId, 'RB', x0 - od*6.5, MY + 9, od);
      const w1 = add(offId, 'WR', x0 - od*1, MY - 46, od);
      const w2 = add(offId, 'WR', x0 - od*1, MY + 46, od);
      const dl = [-1.5, -.5, .5, 1.5].map(k => add(defId, 'DL', x0 + od*1.3, MY + k*10, -od));
      const lb = [-1, 1].map(k => add(defId, 'LB', x0 + od*5, MY + k*16, -od));
      const cb = [w1, w2].map(w => add(defId, 'CB', x0 + od*5, w.by + 4, -od));
      const sf = add(defId, 'S', x0 + od*13, MY - 6, -od);
      return {A, ol, te, qb, rb, w1, w2, dl, lb, cb, sf};
    }
    const SUFFIX = new Set(['JR.', 'SR.', 'JR', 'SR', 'II', 'III', 'IV', 'V']);
    function shortName(p){
      if (p.pos === 'D/ST') return clean(p.name.replace(' D/ST', ''));
      const t = clean(p.name).split(' ').filter(w => w && !SUFFIX.has(w));
      return t[t.length - 1] || clean(p.name);
    }
    function makePlay(ev){
      const p = M.players[ev.s][ev.j], heroId = ev.s, oppId = 1 - ev.s;
      const dir = ev.s ? -1 : 1;
      const l0 = E.sc[0] - E.sc[1], l1 = l0 + (ev.s ? -ev.v : ev.v);
      const X0 = spotX(l0), X1 = spotX(l1), Y = 2*ev.v, raw1 = 50 + 2*l1;
      const Xe = raw1 > 99 || raw1 < 1 ? clamp(X0 + dir*Y, 3, 117) : X1, D = Math.abs(Xe - X0);
      const c = {X0, X1, Xe, Y, D, dir, td: Xe >= 110 || Xe <= 10, yd: Math.round(Y), rnd: F.rng(M.run*7919 + ev.n*104729 + 13)};
      const S = {label: shortName(p), team: heroId, v: ev.v, big: ev.v >= 10};
      if (p.pos === 'D/ST') { S.F = formation(-dir, X0, oppId, heroId); dstPlay(S, c); }
      else {
        S.F = formation(dir, X0, heroId, oppId);
        if (p.pos === 'RB') runPlay(S, c);
        else if (p.pos === 'K') kickPlay(S, c);
        else passPlay(S, c, p.pos);
      }
      S.A = S.F.A;
      return S;
    }
    const yards = n => `${n === 8 || n === 11 || n === 18 || (n >= 80 && n < 90) ? 'an' : 'a'} ${n}`;
    function runPlay(S, c){
      const F = S.F, {qb, rb} = F, {X0, Xe, Y, dir:od, rnd} = c;
      const gapY = MY + (rnd() < .5 ? -1 : 1)*(3 + rnd()*8), stuffed = Y < 2;
      const amp = stuffed ? 0 : Math.min(12, 3 + Y*.3), wig = 1 + Math.min(3, Math.floor(Y/12));
      const hx = qb.bx - od*.4, xs = X0 - od*.4;
      qb.f = keys([[0, qb.bx, qb.by], [.15, hx, qb.by], [.45, hx - od*1.5, qb.by - 10]]);
      const e = p => (stuffed || c.td ? out : hitEase)(seg(p, .25, .88));
      rb.f = p => {
        if (p < .15) { const t = sm(seg(p, 0, .15)); return {x:lerp(rb.bx, hx - od*.6, t), y:lerp(rb.by, MY + 3, t)}; }
        if (p < .25) { const t = seg(p, .15, .25); return {x:lerp(hx - od*.6, xs, t), y:lerp(MY + 3, gapY, t)}; }
        return {x:lerp(xs, Xe, e(p)), y:gapY + amp*Math.sin(seg(p, .25, .88)*Math.PI*wig)};
      };
      S.hero = rb; S.g = p => p < .25 ? 0 : e(p);
      S.ball = p => { const a = (p < .15 ? qb : rb).f(p); return {x:a.x + od*.3, y:a.y - 5, z:0}; };
      F.ol.forEach((o, k) => jostle(o, k, od*.3)); jostle(F.te, 9, od*.3);
      F.dl.forEach((d, k) => stuffed && k > 0 && k < 3 ? chase(d, rb.f, .15, .25, 0, od*1.1, k === 1 ? -3 : 3) : jostle(d, k + 4, -od*.3));
      [F.w1, F.w2].forEach(w => { w.f = keys([[0, w.bx, w.by], [.1, w.bx, w.by], [.45, w.bx + od*5, w.by + (w.by < MY ? 8 : -8)]]); });
      const ch = [...F.lb, ...F.cb, F.sf];
      ch.forEach((d, k) => chase(d, rb.f, .2 + k*.04, .3, .06 + k*.03, -od*(1 + k*.5), k % 2 ? 5 : -5));
      if (Y >= 14) freeze(F.lb[0], .5);
      if (Y >= 24) freeze(F.lb[1], .62);
      if (Y >= 34) freeze(F.sf, .74);
      if (!c.td) tackle(S, rb, [...F.dl, ...ch], stuffed ? .5 : .88, od, stuffed ? null : F.sf);
      S.desc = stuffed ? 'drawn as a run stuffed at the line' : `drawn as ${yards(c.yd)}-yard run`;
    }
    function passPlay(S, c, pos){
      const F = S.F, {qb} = F, {X0, Xe, Y, D, dir:od, rnd} = c;
      const wr = rnd() < .5 ? F.w1 : F.w2, rec = pos === 'TE' ? F.te : wr;
      const inc = Y < 1, cf = D < 4 ? 1 : .5 + rnd()*.25;
      const C = inc ? X0 + od*9 : X0 + od*D*cf, cy = lerp(rec.by, MY, .45);
      [F.w1, F.w2].filter(w => w !== rec).forEach(w => { w.f = keys([[0, w.bx, w.by], [.08, w.bx, w.by], [.5, w.bx + od*9, w.by + (w.by < MY ? 12 : -12)]]); });
      qb.f = keys([[0, qb.bx, qb.by], [.08, qb.bx, qb.by], [.28, qb.bx - od*3, qb.by]]);
      const route = keys([[0, rec.bx, rec.by], [.08, rec.bx, rec.by], [.32, lerp(rec.bx, C, .6), rec.by], [.52, C, cy]]);
      const ry = cy + (rnd() - .5)*16, rac = p => (c.td ? out : hitEase)(seg(p, .52, .88));
      rec.f = p => inc || p <= .52 ? route(Math.min(p, .6)) : {x:lerp(C, Xe, rac(p)), y:lerp(cy, ry, seg(p, .52, .88))};
      const qp = qb.f(.32), rp = route(.52), peak = Math.min(40, 6 + Math.abs(rp.x - qp.x)*PPY*.25);
      S.ball = p => {
        if (p < .32) { const a = qb.f(p); return {x:a.x + od*.3, y:a.y - 5, z:0}; }
        if (p < .52) { const t = seg(p, .32, .52); return {x:lerp(qp.x, rp.x, t), y:lerp(qp.y, rp.y, t) - 5, z:Math.sin(Math.PI*t)*peak}; }
        if (inc) { const t = seg(p, .52, .7); return {x:rp.x + od*1.5*t, y:rp.y - 5 + 5*t, z:Math.abs(Math.sin(t*Math.PI*2))*3*(1 - t)}; }
        const a = rec.f(p); return {x:a.x + od*.3, y:a.y - 5, z:0};
      };
      const fC = inc || !D ? 1 : clamp((C - X0)/(Xe - X0), 0, 1);
      S.g = inc ? (p => p < .52 ? 0 : 1) : (p => p < .32 ? 0 : p < .52 ? fC*seg(p, .32, .52) : fC + (1 - fC)*rac(p));
      F.ol.forEach((o, k) => jostle(o, k, -od*.4));
      if (rec !== F.te) jostle(F.te, 9, -od*.3);
      F.rb.f = keys([[0, F.rb.bx, F.rb.by], [.2, qb.bx - od*1.5, MY + 8]]);
      F.dl.forEach((d, k) => chase(d, qb.f, .08, .3, 0, od*1.6, (k - 1.5)*5));
      F.cb.forEach((b, k) => { const w = k ? F.w2 : F.w1; chase(b, w === rec || rec === F.te && k === 0 ? rec.f : w.f, .08, .2, .06, od*1.2, 4); });
      F.lb.forEach((b, k) => chase(b, rec.f, .3, .35, .12, -od*1.5, k ? 6 : -6));
      chase(F.sf, rec.f, .35, .3, .08, od*1.5, -4);
      if (!inc && !c.td) tackle(S, rec, [...F.cb, ...F.lb, F.sf], .88, od, F.sf);
      S.hero = pos === 'QB' ? qb : rec;
      S.desc = inc ? (pos === 'QB' ? 'drawn as an incomplete pass' : 'drawn as a dropped pass') : `drawn as ${yards(c.yd)}-yard ${pos === 'QB' ? 'pass' : 'catch'}`;
    }
    function kickPlay(S, c){
      const F = S.F, {X0, Xe, Y, dir:od, rnd} = c, miss = Y < 1;
      const Hd = F.qb, K = F.rb;
      Hd.bx = X0 - od*7; Hd.by = MY; K.bx = X0 - od*10; K.by = MY - 5;
      F.w1.bx = F.w2.bx = X0 - od*.9; F.w1.by = MY - 36; F.w2.by = MY + 36;
      [Hd, F.w1, F.w2].forEach(stay);
      K.f = keys([[0, K.bx, K.by], [.16, K.bx, K.by], [.3, Hd.bx - od*.7, MY - 1], [.5, Hd.bx + od*1.5, MY - 1], [1, Hd.bx + od*2, MY - 1]]);
      const end = miss ? {x:X0 + od*12, y:MY + 30} : {x:Xe, y:MY};
      const peak = miss ? 14 : Math.min(50, 16 + Y*.8);
      S.ball = p => {
        if (p < .05) return {x:X0, y:MY - 4, z:0};
        if (p < .15) { const t = seg(p, .05, .15); return {x:lerp(X0, Hd.bx, t), y:MY - 4, z:Math.sin(Math.PI*t)*3}; }
        if (p < .3) return {x:Hd.bx + od*.2, y:MY - 3, z:0};
        const t = seg(p, .3, .85); return {x:lerp(Hd.bx, end.x, t), y:lerp(MY - 3, end.y, t), z:Math.sin(Math.PI*t)*peak};
      };
      S.g = miss ? (p => p < .85 ? 0 : 1) : (p => p < .3 ? 0 : seg(p, .3, .85));
      F.ol.forEach((o, k) => jostle(o, k, -od*.3)); jostle(F.te, 9, -od*.3);
      F.dl.forEach((d, k) => k === 1 || k === 2 ? chase(d, () => ({x:Hd.bx, y:MY}), .12, .3, 0, od*2.5, k === 1 ? -5 : 5) : jostle(d, k, -od*.3));
      [...F.lb, ...F.cb, F.sf].forEach((d, k) => chase(d, () => end, .4 + k*.03, .45, 0, (k % 2 ? 1 : -1)*(1 + k), (k - 2)*6));
      S.hero = K;
      S.desc = miss ? 'drawn as a missed kick' : `drawn as ${yards(c.yd)}-yard kick`;
      void rnd;
    }
    function dstPlay(S, c){
      const F = S.F, {qb} = F, {X0, Xe, Y, D, dir:hd, rnd} = c, hero = F.dl[1];
      S.hero = hero;
      if (Y < 1) {
        qb.f = keys([[0, qb.bx, qb.by], [.08, qb.bx, qb.by], [.28, qb.bx + hd*3, qb.by]]);
        const rec = F.w1, route = keys([[0, rec.bx, rec.by], [.08, rec.bx, rec.by], [.5, rec.bx - hd*8, MY - 30]]);
        rec.f = route;
        const qp = qb.f(.32), rp = route(.52);
        S.ball = p => {
          if (p < .32) { const a = qb.f(p); return {x:a.x, y:a.y - 5, z:0}; }
          if (p < .52) { const t = seg(p, .32, .52); return {x:lerp(qp.x, rp.x, t), y:lerp(qp.y, rp.y, t) - 5, z:Math.sin(Math.PI*t)*14}; }
          const t = seg(p, .52, .7); return {x:rp.x, y:rp.y - 5 + 5*t, z:Math.abs(Math.sin(t*Math.PI*2))*3*(1 - t)};
        };
        S.g = p => p < .52 ? 0 : 1;
        F.dl.forEach((d, k) => chase(d, qb.f, .08, .3, 0, -hd*1.6, (k - 1.5)*5));
        chase(F.cb[0], rec.f, .08, .2, .05, -hd*1.2, 4);
        S.desc = 'a quiet day for the defence, drawn as an incomplete pass';
        return;
      }
      const sackOnly = Y < 7 || D < 7, sx = sackOnly ? X0 + hd*D : X0 + hd*6;
      qb.f = keys([[0, qb.bx, qb.by], [.08, qb.bx, qb.by], [.3, sx, qb.by]]);
      F.dl.forEach((d, k) => chase(d, qb.f, .08, .28, 0, -hd*1, (k - 1.5)*4));
      const toQB = hero.f, s0 = toQB(.46), ry = MY + (rnd() - .5)*40;
      const ret = p => (c.td ? out : hitEase)(seg(p, .46, .88));
      if (!sackOnly) hero.f = p => p < .46 ? toQB(p) : {x:lerp(s0.x, Xe, ret(p)), y:lerp(s0.y, ry, seg(p, .46, .88))};
      S.ball = p => {
        if (p < .36) { const a = qb.f(p); return {x:a.x, y:a.y - 5, z:0}; }
        if (sackOnly) { const a = qb.f(p); return {x:a.x, y:a.y - 1, z:0}; }
        if (p < .46) { const t = seg(p, .36, .46); return {x:lerp(sx, s0.x, t), y:lerp(qb.by - 1, s0.y - 5, t), z:Math.abs(Math.sin(t*Math.PI*2))*4*(1 - t)}; }
        const a = hero.f(p); return {x:a.x + hd*.3, y:a.y - 5, z:0};
      };
      const fS = !D ? 1 : clamp((sx - X0)/(Xe - X0), 0, 1);
      S.g = p => p < .1 ? 0 : p < .36 ? fS*seg(p, .1, .36) : sackOnly ? 1 : p < .46 ? fS : fS + (1 - fS)*ret(p);
      F.ol.forEach((o, k) => sackOnly ? jostle(o, k, hd*.5) : chase(o, hero.f, .46, .35, .1 + k*.02, -hd*(1 + k*.5), (k - 2)*4));
      [F.te, F.rb, F.w1, F.w2].forEach((o, k) => sackOnly ? stay(o) : chase(o, hero.f, .5, .35, .14 + k*.02, -hd*(2 + k), k % 2 ? 7 : -7));
      [...F.lb, ...F.cb, F.sf].forEach((d, k) => sackOnly ? chase(d, qb.f, .2, .4, 0, -hd*(2 + k*.5), (k - 2)*7) : chase(d, hero.f, .46, .3, .04, hd*(1 + k*.4), (k % 2 ? 1 : -1)*(6 + k*2)));
      tackle(S, qb, F.dl.filter(d => sackOnly || d !== hero), .36, -hd);
      if (!sackOnly && !c.td) tackle(S, hero, [...F.ol, F.te, F.rb, F.w1, F.w2], .88, hd);
      S.desc = sackOnly ? `drawn as ${yards(c.yd)}-yard sack` : `drawn as a strip-sack and return worth ${c.yd} yards`;
    }

    /* ---------- pixel art ---------- */
    let cv = null, cx = null;
    const FONT = {A:'25755',B:'65656',C:'34443',D:'65556',E:'74647',F:'74644',G:'34553',H:'55755',I:'72227',J:'11152',K:'55655',L:'44447',M:'57755',N:'65555',O:'25552',P:'65644',Q:'25563',R:'65655',S:'34216',T:'72222',U:'55557',V:'55552',W:'55775',X:'55255',Y:'55222',Z:'71247',
      '0':'75557','1':'26227','2':'61247','3':'61216','4':'55711','5':'74616','6':'34652','7':'71222','8':'25252','9':'25316','.':'00002','-':'00700','+':'02720','!':'22202',':':'02020','/':'11244',"'":'22000',' ':'00000','%':'51245','<':'12421','>':'42124','\u00b1':'27207',',':'00024','&':'25257'};
    /* the one wide glyph: a 5-pixel hash for jersey numbers, so it cannot read as an H */
    const HASH = ['01010','11111','01010','11111','01010'];
    function tw(s, k){ let n = 0; for (const ch of s) n += ch === '#' ? 6 : 4; return n*k - k; }
    function txt(s, x, y, k, c, g2){
      const cc = g2 || cx;
      cc.fillStyle = c;
      for (const ch of s) {
        if (ch === '#') { for (let r = 0; r < 5; r++) for (let q = 0; q < 5; q++) if (HASH[r][q] === '1') cc.fillRect(x + q*k, y + r*k, k, k); x += 6*k; continue; }
        const g = FONT[ch] || FONT[' '];
        for (let r = 0; r < 5; r++) { const b = +g[r]; for (let q = 0; q < 3; q++) if (b & (4 >> q)) cc.fillRect(x + q*k, y + r*k, k, k); }
        x += 4*k;
      }
    }
    function ctxt(s, y, k, c){ txt(s, Math.round((W - tw(s, k))/2), y, k, c); }
    function clean(s){ return s.normalize('NFD').replace(/[̀-ͯ]/g,'').toUpperCase().replace(/[^A-Z0-9 .\-+!:/'%,&]/g,''); }
    const SPR = [
     ['..hhh..','.hhhhv.','.hhhs..','..jjj..','.jtjjs.','.jjjj..','..ppp..','..p.p..','.k...k.','kk...kk'],
     ['..hhh..','.hhhhv.','.hhhs..','..jjj..','.jtjjs.','.jjjj..','..ppp..','..pp...','..kk...','..kkk..']];
    function sprite(x, y, id, face, fr, down, cut, kit, ring){
      const [m, t] = M.teams[id].colour, pal = kit ? {h:kit[0], v:'#e8e8e8', s:'#c68642', j:kit[1], t:kit[2], p:'#f2efe6', k:'#1b1b1b'} : {h:m, v:'#e8e8e8', s:'#c68642', j:m, t, p:'#f2efe6', k:'#1b1b1b'};
      const rows = SPR[fr], X = Math.round(x), Y = Math.round(y), nr = cut || rows.length;
      if (ring && !down) {
        /* soft outline so a dark kit still reads against a dark bench (and a light kit on a light one) */
        cx.fillStyle = ring;
        for (let r = 0; r < nr; r++) for (let c = 0; c < 7; c++) {
          if (rows[r][face > 0 ? c : 6 - c] === '.') continue;
          for (const [dx, dy] of [[1,0],[-1,0],[0,1],[0,-1]]) {
            const rr = r + dy, cc = c + dx, o = rr < 0 || rr >= nr || cc < 0 || cc > 6 || rows[rr][face > 0 ? cc : 6 - cc] === '.';
            if (o) cx.fillRect(X + c + dx, Y + r + dy, 1, 1);
          }
        }
      }
      if (down) {
        cx.fillStyle = 'rgba(0,0,0,.25)'; cx.fillRect(X - 1, Y + 10, 10, 1);
        for (let r = 0; r < rows.length; r++) for (let c = 0; c < 7; c++) {
          const ch = rows[r][c]; if (ch === '.') continue;
          cx.fillStyle = pal[ch]; cx.fillRect(X - 1 + (face > 0 ? 9 - r : r), Y + 3 + c, 1, 1);
        }
        return;
      }
      for (let r = 0; r < nr; r++) for (let c = 0; c < 7; c++) {
        const ch = rows[r][face > 0 ? c : 6 - c]; if (ch === '.') continue;
        cx.fillStyle = pal[ch]; cx.fillRect(X + c, Y + r, 1, 1);
      }
      if (!cut) { cx.fillStyle = 'rgba(0,0,0,.25)'; cx.fillRect(X + 1, Y + 10, 5, 1); }
    }
    const crowd = [], stars = [];
    (function(){ const r = F.rng(7);
      for (let row = 0; row < 3; row++) for (let x = 0; x < W; x += 4) crowd.push({x: x + (row % 2)*2, y: 51 + row*6, k: r() < .2 ? 2 : r() < .5 ? 1 : 0, ph: r()*6, sk: ['#c68642','#8d5524','#f1c27d','#e0ac69'][Math.floor(r()*4)]});
      for (let i = 0; i < 26; i++) stars.push({x: Math.floor(r()*W), y: 35 + Math.floor(r()*12), ph: r()*6});
    })();
    function burst(side, n){
      if (STILL()) return;
      const c = M.teams[side].colour;
      for (let i = 0; i < n; i++) E.parts.push({x: Math.random()*W, y: 34 - Math.random()*40, vx: (Math.random() - .5)*20, vy: 20 + Math.random()*40, c: c[i % 2], life: 2.6});
    }
    const LIGHT = {
      day:  {sky:['#5ea8e0','#7cbde9','#a6d4f0'], stand:'#6a5579', step:'#5a4668', turf:['#3c9a3f','#45a948'], chalk:'#ffffff'},
      dusk: {sky:['#3b2a6b','#a3477a','#f0864a'], stand:'#4a3258', step:'#3a2547', turf:['#348239','#3c903f'], chalk:'#fff1dc'},
      night:{sky:['#07051a','#0d0a24','#151032'], stand:'#2c1c38', step:'#221530', turf:['#2b7130','#317d35'], chalk:'#fff7e8'}
    };
    function lightOf(){
      const slot = M.slots[E.curSlot >= 0 ? E.curSlot : 0], et = slot && easternParts(slot.kickoff);
      return !et ? 'night' : et.hour < 15.5 ? 'day' : et.hour < 18 ? 'dusk' : 'night';
    }
    function pregame(){
      if (!E.pre) { const F = formation(1, spotX(0), M.ids[0], M.ids[1]); E.pre = {A:F.A, ball:() => ({x:spotX(0), y:MY - 3, z:0}), g:() => 0, hero:null}; }
      return E.pre;
    }
    function drawSky(L, mode, now, cam){
      L.sky.forEach((c, i) => { cx.fillStyle = c; cx.fillRect(0, 34 + i*5, W, 5); });
      if (mode === 'day') {
        cx.fillStyle = '#fff3a0'; cx.fillRect(250, 36, 6, 6); cx.fillStyle = '#ffe36b'; cx.fillRect(251, 37, 4, 4);
        cx.fillStyle = '#eef7ff'; for (const [x, y, w] of [[40, 38, 14], [46, 36, 6], [150, 40, 18], [156, 38, 8]]) cx.fillRect(Math.round((x - cam*.05 + W*2) % W), y, w, 2);
      } else if (mode === 'dusk') {
        cx.fillStyle = '#ffcf6b'; cx.fillRect(60, 44, 10, 4); cx.fillRect(62, 42, 6, 2);
      } else {
        for (const s of stars) { cx.fillStyle = !STILL() && Math.sin(now/400 + s.ph) > .6 ? '#ffffff' : '#8f86b8'; cx.fillRect(s.x, s.y, 1, 1); }
      }
    }
    function drawTowers(mode){
      if (mode === 'day') return;
      const on = mode === 'night' ? '#fffbe0' : '#ffe9a8';
      for (const x of [18, W - 22]) {
        cx.fillStyle = '#3d3548'; cx.fillRect(x + 1, 41, 2, 31);
        cx.fillStyle = 'rgba(255,248,200,.25)'; cx.fillRect(x - 6, 34, 16, 10);
        cx.fillStyle = on; cx.fillRect(x - 3, 36, 10, 5);
        cx.fillStyle = '#c9b98a'; for (let i = 0; i < 3; i++) cx.fillRect(x - 2 + i*3, 38, 2, 1);
      }
    }
    function drawCones(){
      cx.fillStyle = 'rgba(255,250,215,.05)';
      for (const [x, s] of [[18, 1], [W - 22, -1]]) {
        cx.beginPath(); cx.moveTo(x - 2, 41); cx.lineTo(x + 6, 41); cx.lineTo(x + 2 + s*150, FB); cx.lineTo(x + 2 + s*20, FB); cx.closePath(); cx.fill();
      }
    }
    function drawStands(L, now, cam){
      cx.fillStyle = L.stand; cx.fillRect(0, 48, W, 24);
      cx.fillStyle = L.step; for (let y = 49; y < 70; y += 6) cx.fillRect(0, y + 5, W, 1);
      const ld = Math.sign(lead()), A = M.ids[0], B = M.ids[1];
      for (const h of crowd) {
        const x = Math.round((((h.x - cam*.3) % W) + W) % W), side = x < W/2 ? 0 : 1, id = side ? B : A;
        const loud = (side === 0 ? ld > 0 : ld < 0);
        let bob = 0;
        if (!STILL()) bob = E.celebrate > 0 && E.banner && E.banner.side === side ? Math.round(Math.sin(now/80 + h.ph)) : loud && E.started ? (Math.sin(now/220 + h.ph) > .5 ? -1 : 0) : 0;
        cx.fillStyle = h.sk; cx.fillRect(x, h.y + bob, 1, 1);
        cx.fillStyle = h.k === 2 ? '#d9c4cf' : M.teams[id].colour[h.k]; cx.fillRect(x, h.y + 1 + bob, 2, 2);
      }
      cx.fillStyle = PAL.screen; cx.fillRect(0, 70, W, 2);
    }
    function drawField(L, cam, A, B){
      for (let yd = 0; yd < 120; yd += 10) {
        const x = yd*PPY - cam;
        if (x > W || x + 10*PPY < 0) continue;
        if (yd === 0 || yd === 110) { cx.fillStyle = colour(yd ? B : A); cx.fillRect(x, FY, 10*PPY, FB - FY); continue; }
        cx.fillStyle = L.turf[(yd/10) % 2]; cx.fillRect(x, FY, 10*PPY, FB - FY);
      }
      for (const [yd, id] of [[0, A], [110, B]]) {
        const x = yd*PPY - cam, tag = M.teams[id].tag;
        if (x > W || x + 40 < 0) continue;
        cx.save(); cx.translate(x + 20, FY + (FB - FY)/2); cx.rotate(yd ? Math.PI/2 : -Math.PI/2);
        let xx = -tw(tag, 2)/2;
        cx.fillStyle = M.teams[id].colour[1];
        for (const ch of tag) { const g = FONT[ch] || FONT[' ']; for (let r = 0; r < 5; r++) { const b = +g[r]; for (let q = 0; q < 3; q++) if (b & (4 >> q)) cx.fillRect(Math.round(xx + q*2), r*2 - 5, 2, 2); } xx += 8; }
        cx.restore();
      }
      cx.fillStyle = L.chalk;
      for (let yd = 10; yd <= 110; yd += 5) {
        const x = yd*PPY - cam; if (x < -2 || x > W) continue;
        cx.globalAlpha = yd % 10 ? .45 : .9; cx.fillRect(x, FY, 1, FB - FY); cx.globalAlpha = 1;
      }
      for (let yd = 1; yd < 100; yd++) { const x = (10 + yd)*PPY - cam; if (x < 0 || x > W) continue; cx.fillRect(x, FY + 38, 1, 2); cx.fillRect(x, FB - 40, 1, 2); }
      for (let yd = 10; yd <= 90; yd += 10) {
        const x = (10 + yd)*PPY - cam, n = String(Math.min(yd, 100 - yd)); if (x < -10 || x > W + 10) continue;
        txt(n, x - tw(n, 1)/2 - .5|0, FY + 6, 1, L.chalk); txt(n, x - tw(n, 1)/2 - .5|0, FB - 11, 1, L.chalk);
      }
    }
    function drawPosts(cam){
      for (const wx of [1, 119]) {
        const x = Math.round(wx*PPY - cam); if (x < -10 || x > W + 10) continue;
        cx.fillStyle = 'rgba(0,0,0,.25)'; cx.fillRect(x - 6, MY + 1, 13, 1);
        cx.fillStyle = '#ffd23f'; cx.fillRect(x, MY - 16, 1, 16); cx.fillRect(x - 6, MY - 17, 13, 1); cx.fillRect(x - 6, MY - 34, 1, 17); cx.fillRect(x + 6, MY - 34, 1, 17);
      }
    }
    const POSL = {QB:'QB', RB:'RB', WR:'WR', TE:'TE', K:'K', 'D/ST':'DST'};
    /* slot intro card: who takes the field in this slot, before the first snap */
    function drawIntro(bn, dt, ev){
      bn.t += dt;
      const A = M.ids[0], B = M.ids[1], R = bn.intro, max = 12;
      const rows = Math.min(max, Math.max(1, R[0].length, R[1].length));
      const w = W - 16, h = 34 + 9 + rows*7 + 6, y0 = Math.round(34 + (FB - 34 - h)/2);
      const x0 = 8 + Math.round(STILL() ? 0 : Math.max(0, 1 - bn.t/220)*W);
      cx.fillStyle = PAL.screen2; cx.fillRect(x0 - 2, y0 - 2, w + 4, h + 4);
      cx.fillStyle = PAL.acc; cx.fillRect(x0, y0, w, h);
      cx.fillStyle = PAL.screen2; cx.fillRect(x0 + 2, y0 + 2, w - 4, h - 4);
      const t1 = clean(bn.text), t2 = clean(bn.sub);
      txt(t1, x0 + Math.round((w - tw(t1, 2))/2), y0 + 6, 2, PAL.sink);
      txt(t2, x0 + Math.round((w - tw(t2, 1))/2), y0 + 20, 1, PAL.ssoft);
      cx.fillStyle = PAL.sline; cx.fillRect(x0 + 8, y0 + 29, w - 16, 1); cx.fillRect(x0 + w/2, y0 + 33, 1, h - 39);
      [A, B].forEach((id, s) => {
        const cx0 = x0 + (s ? w/2 + 8 : 8), cw = Math.floor((w/2 - 14)/4);
        txt(M.teams[id].tag, cx0, y0 + 34, 1, colour(id));
        const L = R[s];
        if (!L.length) { txt('NOBODY', cx0, y0 + 43, 1, PAL.smute); return; }
        L.slice(0, L.length > max ? max - 1 : max).forEach((p, i) => {
          const lab = POSL[p.pos] || p.pos, nm = shortName(p).slice(0, cw - lab.length - 1);
          txt(nm, cx0, y0 + 43 + i*7, 1, PAL.sink); txt(lab, cx0 + tw(nm, 1) + 4, y0 + 43 + i*7, 1, PAL.smute);
        });
        if (L.length > max) txt(`+${L.length - max + 1} MORE`, cx0, y0 + 43 + (max - 1)*7, 1, PAL.smute);
      });
      if (ev && ev.t !== 'slot') E.banner = null;
    }
    /* the FINAL card: each side's starters, best first, with this run's points (green at or above ESPN's projection, red below).
       The star marks the player of the game. Display only. */
    const STAR = ['00100','01110','11111','01110','01010'];
    function drawFinalCard(bn, dt){
      bn.t += dt;
      const rows = Math.max(M.players[0].length, M.players[1].length);
      const w = W - 16, h = 40 + rows*7 + 4, y0 = Math.round(34 + (FB - 34 - h)/2);
      const x0 = 8 + Math.round(STILL() ? 0 : Math.max(0, 1 - bn.t/220)*W);
      cx.fillStyle = PAL.screen2; cx.fillRect(x0 - 2, y0 - 2, w + 4, h + 4);
      cx.fillStyle = bn.side !== null && bn.side !== undefined ? colour(M.ids[bn.side]) : PAL.acc; cx.fillRect(x0, y0, w, h);
      cx.fillStyle = PAL.screen2; cx.fillRect(x0 + 2, y0 + 2, w - 4, h - 4);
      const t1 = 'FINAL', t2 = clean(bn.sub || '');
      txt(t1, x0 + Math.round((w - tw(t1, 2))/2), y0 + 5, 2, PAL.sink);
      txt(t2, x0 + Math.round((w - tw(t2, 1))/2), y0 + 18, 1, PAL.ssoft);
      cx.fillStyle = PAL.sline; cx.fillRect(x0 + 8, y0 + 26, w - 16, 1); cx.fillRect(x0 + w/2, y0 + 30, 1, h - 34);
      const best = E.best;
      [0, 1].forEach(s => {
        const id = M.ids[s], c0 = x0 + (s ? w/2 + 7 : 7), c1 = x0 + (s ? w - 7 : w/2 - 6);
        const tot = points(E.sc[s]);
        txt(M.teams[id].tag, c0, y0 + 30, 1, colour(id)); txt(tot, c1 - tw(tot, 1), y0 + 30, 1, PAL.sink);
        const R = M.players[s].map((p, j) => ({p, j, v: M.players[s][j].points})).sort((a, b) => b.v - a.v || b.p.proj - a.p.proj);
        R.forEach((r, i) => {
          const y = y0 + 40 + i*7, pts = points(r.v), lab = POSL[r.p.pos] || r.p.pos;
          let x = c0;
          if (best && best.s === s && best.j === r.j) {
            cx.fillStyle = '#ffd23f';
            for (let a = 0; a < 5; a++) for (let q = 0; q < 5; q++) if (STAR[a][q] === '1') cx.fillRect(x + q, y + a, 1, 1);
            x += 7;
          }
          const room = Math.floor((c1 - tw(pts, 1) - 4 - tw(lab, 1) - 4 - x + 1)/4), nm = shortName(r.p).slice(0, Math.max(3, room));
          txt(nm, x, y, 1, PAL.sink); txt(lab, x + tw(nm, 1) + 4, y, 1, PAL.smute);
          txt(pts, c1 - tw(pts, 1), y, 1, r.v >= r.p.proj ? '#9be564' : '#ff9a8a');
        });
      });
    }
    /* bench labels: initials (D/ST: its NFL team), centred under each 16-pixel column */
    function benchTag(p){
      if (p.pos === 'D/ST') return clean(p.nfl);
      const t = clean(p.name).split(' ').filter(w => w && !SUFFIX.has(w));
      return t.length > 1 ? t[0][0] + t[t.length - 1][0] : (t[0] || '').slice(0, 2);
    }
    function lum(c){
      const n = parseInt(c.slice(1), 16);
      return (.299*(n >> 16) + .587*(n >> 8 & 255) + .114*(n & 255))/255;
    }
    /* outline colour for a bench shirt, only when it is too close to the bench colour to read */
    function benchRing(shirt){
      const lb = lum(PAL.bench);
      if (Math.abs(lum(shirt) - lb) > .22) return null;
      return lb < .5 ? 'rgba(255,255,255,.38)' : 'rgba(0,0,0,.38)';
    }
    /* bench order: by kickoff, then lineup order */
    function benchSeq(s){
      const L = M.players[s];
      return L.map((p, j) => j).sort((a, b) => timeOf(L[a]) - timeOf(L[b]) || a - b);
    }
    function drawBench(now){
      cx.fillStyle = PAL.bench; cx.fillRect(0, FB, W, H - FB);
      cx.fillStyle = PAL.sline; cx.fillRect(0, FB, W, 1); cx.fillRect(W/2 - 1, FB + 3, 1, H - FB - 6);
      const ev = EV[E.i], cur = E.started && ev && ev.t === 'play' ? `${ev.s}-${ev.j}` : null;
      for (let s = 0; s < 2; s++) {
        const id = s, L = M.players[s];
        cx.fillStyle = colour(id); cx.fillRect(s ? W/2 + 4 : 4, H - 2, W/2 - 8, 1);
        const seq = benchSeq(s);
        seq.forEach((j, k) => {
          const p = L[j], x = (s ? W/2 + 8 : 8) + k*16, key = `${s}-${j}`, cx0 = x + 3.5;
          const lab = POSL[p.pos] || p.pos;
          const live0 = E.started && SLOTIX[s][j] === E.curSlot && !(ev && ev.t === 'final');
          const kit = null, ring = benchRing(colour(id));
          if (p.empty) { txt('-', Math.round(cx0 - 1), FB + 12, 1, PAL.smute); txt(lab, Math.round(cx0 - tw(lab, 1)/2), FB + 21, 1, PAL.smute); return; }
          const ini = benchTag(p);
          txt(ini, Math.round(cx0 - tw(ini, 1)/2), FB + 29, 1, key === cur ? PAL.sink : E.done.has(key) ? PAL.ssoft : live0 ? '#ffd23f' : PAL.smute);
          if (key === cur) {
            cx.fillStyle = colour(id); cx.fillRect(x + 2, FB + 12, 3, 1); cx.fillRect(x + 3, FB + 11, 1, 1);
            txt(lab, Math.round(cx0 - tw(lab, 1)/2), FB + 21, 1, PAL.sink);
            return;
          }
          if (E.done.has(key)) {
            const v = E.done.get(key), sv = String(Math.round(v));
            txt(sv, Math.round(cx0 - tw(sv, 1)/2), FB + 3, 1, v >= p.proj ? '#9be564' : '#ff9a8a');
            sprite(x, FB + 12, id, s ? -1 : 1, 0, false, 7, kit, ring);
            cx.fillStyle = '#6b4a2e'; cx.fillRect(x - 1, FB + 18, 9, 2);
            txt(lab, Math.round(cx0 - tw(lab, 1)/2), FB + 21, 1, PAL.smute);
            return;
          }
          const live = E.started && SLOTIX[s][j] === E.curSlot && !(ev && ev.t === 'final');
          if (!live) cx.globalAlpha = .6;
          const bob = live && !STILL() && E.playing ? (Math.floor(now/140 + k) % 2) : 0;
          sprite(x, FB + 9 - bob, id, s ? -1 : 1, live && !STILL() && E.playing ? Math.floor(now/140 + k) % 2 : 0, false, 0, kit, ring);
          cx.globalAlpha = 1;
          txt(lab, Math.round(cx0 - tw(lab, 1)/2), FB + 21, 1, live ? '#ffd23f' : PAL.smute);
        });
      }
    }
    function draw(now, dt){
      const A = M.ids[0], B = M.ids[1];
      const ev = EV[E.i], inPlay = E.started && ev && ev.t === 'play' && E.play;
      const p = inPlay ? playP(ev) : 1, f = inPlay ? (STILL() ? 1 : E.t/dur(ev)) : 1;
      const S = E.play || pregame();
      const ball = S.ball(p);
      const target = clamp(ball.x*PPY - W/2, 0, 120*PPY - W);
      if (E.cam === null || STILL()) E.cam = target; else E.cam += (target - E.cam)*Math.min(1, dt/220);
      const cam = Math.round(E.cam) + (E.shake > 0 ? (Math.floor(now/40) % 2 ? 1 : -1) : 0);
      if (E.shake > 0) E.shake -= dt;
      const mode = lightOf();
      if (E.light !== mode) { if (E.light && !STILL()) E.fade = 700; E.light = mode; }
      const L = LIGHT[mode];
      drawSky(L, mode, now, cam);
      drawStands(L, now, cam);
      drawTowers(mode);
      drawField(L, cam, A, B);
      drawPosts(cam);
      if (mode === 'night') drawCones();
      // players
      const list = S.A.map(a => { const q = a.f(p), q2 = a.f(Math.max(0, p - .012)); return {a, x:q.x, y:q.y, mv: Math.abs(q.x - q2.x)*PPY + Math.abs(q.y - q2.y) > .08, dn: a.down(p)}; });
      list.sort((u, v) => u.y - v.y);
      for (const o of list) {
        const sx = o.x*PPY - cam;
        if (sx < -10 || sx > W + 10) continue;
        const run = o.mv && !STILL() && E.playing;
        let yy = o.y;
        if (o.a === S.hero && inPlay && f > .93 && !o.dn && !STILL() && E.playing && S.big) yy -= Math.abs(Math.sin(now/110))*3;
        sprite(sx - 3, yy - 10, o.a.team, o.a.faceAt ? o.a.faceAt(p) : o.a.face, run ? Math.floor(now/110 + o.a.ph) % 2 : 0, o.dn);
      }
      // the tackle: a puff of turf and a small shake at the moment of contact
      const tk = S.tk;
      if (tk && inPlay && p >= tk.t && E.tkFor !== S) {
        E.tkFor = S;
        if (E.playing && !STILL()) {
          E.shake = 150;
          const px = tk.x*PPY - cam;
          for (let i = 0; i < 12; i++) E.parts.push({x: px + (Math.random() - .5)*10, y: tk.y - 1 - Math.random()*3, vx: (Math.random() - .5)*36, vy: -6 - Math.random()*16, c: i % 3 ? L.turf[1] : '#e6dcb4', life: .3 + Math.random()*.2});
        }
      }
      // ball
      const bx = Math.round(ball.x*PPY - cam), by = Math.round(ball.y - ball.z);
      if (ball.z > 1) { cx.fillStyle = 'rgba(0,0,0,.3)'; cx.fillRect(bx - 1, Math.round(ball.y + 5), 3, 1); }
      cx.fillStyle = '#7a3e12'; cx.fillRect(bx - 1, by, 3, 2); cx.fillStyle = '#fff7e8'; cx.fillRect(bx, by, 1, 1);
      // hero tag and points pop
      if (S.hero) {
        const h = S.hero.f(p), hx = Math.round(h.x*PPY - cam), dn = S.hero.down(p);
        const tag = S.label, ty = Math.round(h.y - (dn ? 14 : 20));
        const tx = clamp(Math.round(hx - tw(tag, 1)/2), 1, W - tw(tag, 1) - 1);
        cx.fillStyle = 'rgba(15,8,21,.8)'; cx.fillRect(tx - 2, ty - 2, tw(tag, 1) + 4, 9);
        cx.fillStyle = colour(S.team); cx.fillRect(tx - 2, ty + 6, tw(tag, 1) + 4, 1);
        txt(tag, tx, ty, 1, '#ffe9c7');
        if (f > .9 && ev && (ev.t !== 'play' || inPlay)) {
          const s = '+' + points(S.v);
          const up = STILL() ? 0 : Math.round(4*seg(f, .9, 1));
          const px = clamp(Math.round(hx - tw(s, 2)/2), 1, W - tw(s, 2) - 1), py = ty - 15 - up;
          cx.fillStyle = 'rgba(15,8,21,.8)'; cx.fillRect(px - 2, py - 2, tw(s, 2) + 4, 14);
          txt(s, px, py, 2, colour(S.team));
        }
      }
      // particles
      if (E.parts.length) {
        for (const q of E.parts) { q.x += q.vx*dt/1000; q.y += q.vy*dt/1000; q.life -= dt/1000; cx.fillStyle = q.c; cx.fillRect(Math.round(q.x), Math.round(q.y), 2, 2); }
        E.parts = E.parts.filter(q => q.life > 0 && q.y < FB);
      }
      if (E.celebrate > 0) E.celebrate -= dt;
      drawBench(now);
      // scoreboard
      cx.fillStyle = PAL.screen2; cx.fillRect(0, 0, W, 34);
      cx.fillStyle = PAL.sline; cx.fillRect(0, 33, W, 1);
      const ta = M.teams[A].tag, tb = M.teams[B].tag;
      cx.fillStyle = colour(A); cx.fillRect(6, 4, 4, 26); cx.fillStyle = colour(B); cx.fillRect(W - 10, 4, 4, 26);
      txt(ta, 14, 4, 2, colour(A)); txt(tb, W - 14 - tw(tb, 2), 4, 2, colour(B));
      const s1 = points(E.shown[0]), s2 = points(E.shown[1]);
      txt(s1, 14, 16, 3, PAL.sink); txt(s2, W - 14 - tw(s2, 3), 16, 3, PAL.sink);
      ctxt(slotTitle(), 4, 1, PAL.ssoft);
      const d = lead();
      ctxt(Math.abs(d) >= .05 ? (d > 0 ? ta : tb) + ' +' + points(Math.abs(d)) : 'LEVEL', 12, 1, Math.abs(d) >= .05 ? colour(d > 0 ? A : B) : PAL.smute);
      const wt = winText(E.share).toUpperCase();
      ctxt(wt, 20, 1, PAL.sink);
      const bw = 100, bxs = (W - bw)/2, wa = Math.round(bw*E.wp);
      cx.fillStyle = colour(A); cx.fillRect(bxs, 28, wa, 3); cx.fillStyle = colour(B); cx.fillRect(bxs + wa, 28, bw - wa, 3);
      cx.fillStyle = PAL.screen2; cx.fillRect(bxs + bw/2, 27, 1, 5);
      // banner
      const bn = E.banner;
      if (bn && bn.intro) drawIntro(bn, dt, ev);
      else if (bn && bn.fin) drawFinalCard(bn, dt);
      else if (bn) {
        bn.t += dt;
        const blink = !STILL() && bn.hold && bn.t < 900 && Math.floor(bn.t/150) % 2;
        const t1 = clean(bn.text), t2 = clean(bn.sub || '');
        const bw2 = Math.max(tw(t1, 3), tw(t2, 1)) + 16, bh = t2 ? 34 : 24, bY = FY + 20;
        const slide = STILL() ? 0 : Math.max(0, 1 - bn.t/220)*W;
        const x0 = Math.round((W - bw2)/2 + slide);
        cx.fillStyle = PAL.screen2; cx.fillRect(x0 - 2, bY - 2, bw2 + 4, bh + 4);
        cx.fillStyle = bn.side !== undefined && bn.side !== null ? colour(M.ids[bn.side]) : PAL.acc; cx.fillRect(x0, bY, bw2, bh);
        cx.fillStyle = PAL.screen2; cx.fillRect(x0 + 2, bY + 2, bw2 - 4, bh - 4);
        txt(t1, x0 + Math.round((bw2 - tw(t1, 3))/2), bY + 6, 3, blink ? PAL.sacc : PAL.sink);
        if (t2) txt(t2, x0 + Math.round((bw2 - tw(t2, 1))/2), bY + 25, 1, PAL.ssoft);
        if (bn.keep) {}
        else if (!bn.hold && bn.t > 1600 && ev && ev.t !== 'slot' && ev.t !== 'final') E.banner = null;
        else if (bn.hold && bn.t > 1500) E.banner = null;
      }
      const tag = (s, x, c) => { cx.fillStyle = 'rgba(15,8,21,.8)'; cx.fillRect(x - 2, 36, tw(s, 1) + 4, 9); txt(s, x, 38, 1, c); };
      if (E.replay) tag(`REPLAY ${E.replay.idx + 1}/${E.replay.list.length}`, 4, PAL.sink);
      if (inPlay && ev.clutch && E.playing && !STILL() && !E.hold) tag('SLOW-MO', W - 4 - tw('SLOW-MO', 1), PAL.sacc);
      if (E.fade > 0) { cx.fillStyle = `rgba(8,4,14,${(E.fade/700*.85).toFixed(3)})`; cx.fillRect(0, 34, W, FB - 34); E.fade -= dt; }
    }
    /* ---------- sound: all made here with Web Audio, no files ---------- */
    let AC = null, MASTER = null, MUSIC = null, CROWD = null, NOISE = null, bedNow = -1;
    let soundOn = false, musicOn = false;
    const SOUND = () => soundOn;
    const NOTE = n => 440*Math.pow(2, (n - 69)/12);
    function audio(){ return SOUND() ? ctx() : null; }
    function ctx(){
      if (!soundOn && !musicOn) return null;
      if (!AC) {
        try { AC = new (win.AudioContext || win.webkitAudioContext)(); } catch(e) { return null; }
        MASTER = AC.createGain(); MASTER.gain.value = SOUND() ? .45 : 0; MASTER.connect(AC.destination);
        MUSIC = AC.createGain(); MUSIC.gain.value = 0; MUSIC.connect(AC.destination);
        const len = AC.sampleRate*2; NOISE = AC.createBuffer(1, len, AC.sampleRate);
        const d = NOISE.getChannelData(0); for (let i = 0; i < len; i++) d[i] = Math.random()*2 - 1;
        const src = AC.createBufferSource(); src.buffer = NOISE; src.loop = true;
        const bp = AC.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 650; bp.Q.value = .5;
        CROWD = AC.createGain(); CROWD.gain.value = 0;
        src.connect(bp); bp.connect(CROWD); CROWD.connect(MASTER); src.start();
      }
      if (AC.state === 'suspended') AC.resume();
      return AC;
    }
    function tone(f, t0, d, o = {}){
      const osc = AC.createOscillator(), g = AC.createGain(), v = o.vol ?? .08;
      osc.type = o.type || 'square'; osc.frequency.setValueAtTime(f, t0);
      if (o.f2) osc.frequency.exponentialRampToValueAtTime(o.f2, t0 + (o.slide || d));
      g.gain.setValueAtTime(0, t0); g.gain.linearRampToValueAtTime(v, t0 + .006); g.gain.exponentialRampToValueAtTime(.0004, t0 + d);
      if (o.pw && PULSE[o.pw]) osc.setPeriodicWave(PULSE[o.pw]);
      osc.connect(g); g.connect(o.out || MASTER); osc.start(t0); osc.stop(t0 + d + .03);
    }
    function hiss(t0, d, o = {}){
      const s = AC.createBufferSource(), fl = AC.createBiquadFilter(), g = AC.createGain();
      s.buffer = NOISE; fl.type = o.type || 'lowpass'; fl.frequency.setValueAtTime(o.f || 800, t0); fl.Q.value = o.q || .7;
      if (o.f2) fl.frequency.exponentialRampToValueAtTime(o.f2, t0 + d);
      g.gain.setValueAtTime(o.vol ?? .15, t0); g.gain.exponentialRampToValueAtTime(.0004, t0 + d);
      s.connect(fl); fl.connect(g); g.connect(o.out || MASTER); s.start(t0, Math.random()*1.5); s.stop(t0 + d + .03);
    }

    /* Background music: an original 16-bar loop (C, Am, F, G, then F, G, Em, Am...), made from tones like the effects.
       Melody: one token per eighth note, '-' holds, '.' rests. */
    const PULSE = {};
    const MUS = {
      bpm: 116,
      chords: [[48,'M'],[45,'m'],[41,'M'],[43,'M'],[48,'M'],[45,'m'],[41,'M'],[43,'M'],
               [41,'M'],[43,'M'],[40,'m'],[45,'m'],[41,'M'],[43,'M'],[48,'M'],[48,'M']],
      lead: ['76 - 79 - 84 - 79 76','81 - 76 - 72 - 76 -','77 - 81 - 84 - 81 77','79 - - - 74 76 77 79',
             '76 - 79 - 84 - 86 84','81 - 84 - 88 - 84 81','77 79 81 - 84 - 81 -','79 - 83 - 86 - - -',
             '84 - 81 - 77 - 81 -','83 - 79 - 74 - 79 -','79 - 76 - 71 - 76 79','81 - - - 84 - 81 -',
             '77 - 81 - 84 - 89 -','86 - 83 - 79 - 83 86','84 - 79 - 76 - 79 -','72 - - - . . . .'].map(b => b.split(' ')),
      on: false, step: 0, next: 0, timer: null
    };
    function musicStep(s, t){
      const bar = Math.floor(s/16) % 16, k = s % 16, sixteenth = 60/MUS.bpm/4;
      const [root, q] = MUS.chords[bar], third = q === 'M' ? 4 : 3;
      if (k % 2 === 0) {
        const e = k/2, tok = MUS.lead[bar][e];
        if (tok !== '-' && tok !== '.') {
          let len = 1; while (e + len < 8 && MUS.lead[bar][e + len] === '-') len++;
          tone(NOTE(+tok), t, len*2*sixteenth*.95, {pw:'25', vol:.07, out:MUSIC});
        }
        const b = [0, 12, 0, 12, 7, 12, 0, 12][e];
        tone(NOTE(root + b), t, sixteenth*1.8, {type:'triangle', vol:.16, out:MUSIC});
        hiss(t, .03, {type:'highpass', f:7000, vol: e % 2 ? .02 : .035, out:MUSIC});
        if (e === 0 || e === 4) tone(150, t, .14, {type:'sine', vol:.22, f2:48, out:MUSIC});
        if (e === 2 || e === 6) hiss(t, .1, {type:'bandpass', f:1900, q:.8, vol:.07, out:MUSIC});
      }
      if (bar >= 8) {
        const arp = [0, third, 7, 12][k % 4];
        tone(NOTE(root + 24 + arp), t, sixteenth*.8, {pw:'12', vol:.025, out:MUSIC});
      }
    }
    function musicTick(){
      if (!MUS.on || !AC) return;
      while (MUS.next < AC.currentTime + .3) { musicStep(MUS.step, MUS.next); MUS.next += 60/MUS.bpm/4; MUS.step = (MUS.step + 1) % 256; }
    }
    function musicStart(){
      if (!musicOn || !active || document.hidden || MUS.on || !ctx()) return;
      if (!PULSE['25']) for (const [k, w] of [['25', .25], ['12', .125]]) {
        const n = 32, re = new Float32Array(n), im = new Float32Array(n);
        for (let i = 1; i < n; i++) im[i] = 2*Math.sin(Math.PI*i*w)/(Math.PI*i);
        PULSE[k] = AC.createPeriodicWave(re, im);
      }
      MUS.on = true; MUS.next = AC.currentTime + .1;
      MUSIC.gain.cancelScheduledValues(AC.currentTime); MUSIC.gain.setTargetAtTime(.32, AC.currentTime, .3);
      MUS.timer = setInterval(musicTick, 50); musicTick();
    }
    function musicStop(){
      if (!MUS.on) return;
      MUS.on = false; clearInterval(MUS.timer);
      if (MUSIC) { MUSIC.gain.cancelScheduledValues(AC.currentTime); MUSIC.gain.setTargetAtTime(0, AC.currentTime, .08); }
    }
    const bed = () => SOUND() && E && E.playing ? .03 : 0;
    function roar(level, secs){
      if (!CROWD) return;
      const t = AC.currentTime, g = CROWD.gain;
      g.cancelScheduledValues(t); g.setValueAtTime(g.value, t);
      g.linearRampToValueAtTime(level, t + .2); g.linearRampToValueAtTime(bed(), t + .2 + secs); bedNow = bed();
    }
    function tune(notes, t, step, o){ notes.forEach((n, i) => tone(NOTE(n), t + i*step, o.d || step*1.6, o)); }
    function sfx(name, v){
      if (!audio() || !MASTER) return;
      const t = AC.currentTime + .02;
      if (name === 'whistle') { for (let i = 0; i < 10; i++) tone(i % 2 ? 3050 : 2750, t + i*.032, .05, {type:'sine', vol:.07}); }
      else if (name === 'hut') { tone(170, t, .09, {vol:.06, f2:110}); hiss(t, .04, {vol:.06, f:1800}); }
      else if (name === 'kick') { tone(160, t, .2, {type:'sine', vol:.3, f2:45}); hiss(t, .05, {vol:.15, f:2500}); }
      else if (name === 'throw') { hiss(t, .4, {vol:.07, type:'bandpass', f:500, f2:3200, q:2}); }
      else if (name === 'run') { for (let i = 0; i < 5; i++) hiss(t + i*.1, .05, {vol:.07, f:450}); }
      else if (name === 'rush') { hiss(t, .25, {vol:.12, f:300, f2:1200}); tone(120, t + .2, .15, {type:'sine', vol:.2, f2:50}); }
      else if (name === 'hit') { hiss(t, .16, {vol:.2, f:380}); tone(95, t, .14, {type:'sine', vol:.22, f2:45}); }
      else if (name === 'points') {
        const k = Math.max(1, Math.min(6, 1 + Math.floor(v/5))), sc = [0, 4, 7, 12, 16, 19];
        tune(sc.slice(0, k).map(n => 72 + n), t + .05, .07, {vol:.05, d:.14});
      }
      else if (name === 'heart') { for (let i = 0; i < (v || 2); i++) { tone(60, t + i*.6, .14, {type:'sine', vol:.38, f2:40}); tone(54, t + i*.6 + .2, .16, {type:'sine', vol:.28, f2:38}); } }
      else if (name === 'nothing') { tone(NOTE(64), t + .05, .14, {vol:.045}); tone(NOTE(60), t + .2, .22, {vol:.045}); }
      else if (name === 'stuffed') { tone(NOTE(62), t + .05, .25, {type:'triangle', vol:.13, f2:NOTE(61)}); tone(NOTE(58), t + .32, .5, {type:'triangle', vol:.13, f2:NOTE(52)}); }
      else if (name === 'lead') { tune([67, 71, 74, 79, 83, 86], t + .05, .06, {vol:.05, d:.12}); roar(.22, 1.6); }
      else if (name === 'bigday') { tune([72, 76, 79, 84], t + .05, .11, {vol:.06, d:.18}); tone(NOTE(88), t + .5, .6, {vol:.06}); roar(.3, 2.2); }
      else if (name === 'swing') { tone(NOTE(60), t + .05, .7, {type:'sawtooth', vol:.035, f2:NOTE(84), slide:.6}); roar(.16, 1.2); }
      else if (name === 'final') {
        [48, 55, 60].forEach(n => tone(NOTE(n), t, 1.1, {type:'sawtooth', vol:.03}));
        tune([67, 72, 76, 79, 84], t + 1.0, .13, {vol:.055, d:.22}); roar(.32, 3);
      }
    }
    function sfxBegin(ev){
      if (!ev) return;
      if (ev.t === 'slot') sfx('whistle');
      else if (ev.t === 'play') {
        E.midSfx = false;
        if (ev.need !== null && ev.need !== undefined) sfx('heart', 4);
        else { if (ev.clutch && !STILL()) sfx('heart', 2); sfx('hut'); }
      }
      else if (ev.t === 'final') sfx('final');
    }
    function sfxMid(ev){
      const pos = M.players[ev.s][ev.j].pos;
      sfx(pos === 'K' ? 'kick' : pos === 'RB' ? 'run' : pos === 'D/ST' ? 'rush' : 'throw');
    }
    function sfxEnd(ev){
      if (ev.t !== 'play') return;
      const pos = M.players[ev.s][ev.j].pos, b = E.banner && E.banner.text;
      if (pos !== 'K' && !(E.play && E.play.tk && !STILL())) sfx('hit');
      if (b === 'LEAD CHANGE') sfx('lead');
      else if (b === 'BIG DAY') sfx('bigday');
      else if (b === 'BIG SWING') sfx('swing');
      else if (b === 'STUFFED') sfx('stuffed');
      else if (ev.v < 1) sfx('nothing');
      else sfx('points', ev.v);
    }


    /* ---------- the animation loop: it runs only while the view is open and the tab is shown ---------- */
    const PACE = .75;   // 1x is a relaxed pace
    let BC = null, bcTimer = 0, bcAt = 0;
    function loop(now) {
      raf = 0;
      if (!active || doc.hidden || !built || !M) return;
      const dt = Math.min(100, Math.max(0, now - last)) * PACE; last = now;
      // a lead change or a big swing plays at half the chosen speed (not with reduced motion)
      const ev = EV[E.i], slow = E.playing && !STILL() && !E.hold && ev.t === 'play' && ev.clutch ? .5 : 1;
      step(dt * P.speed * slow);
      if (VIEW() === 'field') draw(now, dt * P.speed * slow);
      scrubSync();
      if (BC && now - bcAt > 300) { bcAt = now; benchCard(BC); }
      if (CROWD && bed() !== bedNow) { bedNow = bed(); CROWD.gain.cancelScheduledValues(AC.currentTime); CROWD.gain.setTargetAtTime(bedNow, AC.currentTime, .3); }
      raf = win.requestAnimationFrame(loop);
    }
    function run() { if (!raf && active && !doc.hidden && built) { last = win.performance.now(); raf = win.requestAnimationFrame(loop); } }
    // Stops playback, timers, animation and sound.
    function halt() {
      if (raf) { win.cancelAnimationFrame(raf); raf = 0; }
      clearTimeout(liveTimer); clearTimeout(bcTimer);
      if (built && E) { SC.drag = false; setPlaying(false); benchCard(null); }
      musicStop();
      if (AC && AC.state === 'running') AC.suspend();
    }

    /* ---------- controls ---------- */
    function applyView() {
      box.classList.toggle('pw-plainview', VIEW() === 'plain');
      box.classList.toggle('pw-still', STILL());
      $('vfield').setAttribute('aria-pressed', String(VIEW() === 'field')); $('vplain').setAttribute('aria-pressed', String(VIEW() === 'plain'));
      $('motion').setAttribute('aria-checked', String(STILL()));
    }
    // Page colours of this view only. The field, sky and team colours stay the same in every theme.
    function applySkin() {
      const k = Object.hasOwn(SKINS, P.skin) ? P.skin : 'synthwave84', sk = SKINS[k];
      for (const [n, v] of Object.entries(sk.c)) box.style.setProperty('--pw-' + n, v);
      box.style.colorScheme = sk.light ? 'light' : 'dark';
      box.classList.toggle('pw-lightskin', sk.light);
      PAL = sk.c; $('skin').value = k;
    }
    function setFS(on) {
      if (FS === on || !built) return;
      FS = on;
      $('stage').classList.toggle('pw-fs', on); $('stage').classList.remove('pw-noctl');
      $('fsctl').setAttribute('aria-expanded', 'true'); $('fsctl').textContent = 'Hide controls';
      doc.body.style.overflow = on ? 'hidden' : '';
      applyView(); hud();
    }
    function exitFS() {
      const ex = doc.exitFullscreen || doc.webkitExitFullscreen;
      if ((doc.fullscreenElement || doc.webkitFullscreenElement) && ex) { const p = ex.call(doc); if (p && p.catch) p.catch(() => {}); }
      setFS(false);
    }
    // bench card: hover a bench player (mouse) or tap one (touch) to see who it is
    function benchAt(e) {
      const r = cv.getBoundingClientRect();
      const x = (e.clientX - r.left) * W / r.width, y = (e.clientY - r.top) * H / r.height;
      if (y < FB || y > H || !M) return null;
      const s = x >= W / 2 ? 1 : 0, base = s ? W / 2 + 8 : 8, k = Math.floor((x - base + 4.5) / 16);
      const seq = benchSeq(s);
      if (k < 0 || k >= seq.length) return null;
      return { s, j: seq[k], cx: base + k * 16 + 3.5 };
    }
    function benchCard(hit) {
      const c = $('bcard');
      if (!hit) { c.hidden = true; BC = null; return; }
      BC = hit;
      const { s, j } = hit, p = M.players[s][j], key = `${s}-${j}`, ev = EV[E.i];
      const cur = E.started && ev.t === 'play' && ev.s === s && ev.j === j;
      const state = E.done.has(key) ? `${points(E.done.get(key))} points, ${projWords(p)}` : cur ? `On the field now, ${projWords(p)}` : `${kickText(p.kick)}, ${projWords(p)}`;
      const html = `<b>${esc(p.name)}</b><span class="pw-dot" style="background:${colour(s)}"></span>${esc(p.pos)}${p.nfl ? ', ' + esc(p.nfl) : ''} · ${esc(M.teams[s].tag)}<br><span>${esc(state)}</span>`;
      if (c.innerHTML !== html) c.innerHTML = html;
      c.hidden = false;
      const bz = c.parentElement, cr = cv.getBoundingClientRect(), br = bz.getBoundingClientRect();
      const px = cr.left - br.left + hit.cx * cr.width / W, top = cr.top - br.top + FB * cr.height / H;
      c.style.left = `${Math.round(Math.max(4, Math.min(bz.clientWidth - c.offsetWidth - 4, px - c.offsetWidth / 2)))}px`;
      c.style.top = `${Math.round(top - c.offsetHeight - 6)}px`;
    }
    function play() {
      if (E.started && EV[E.i].t === 'final' && !E.playing && E.t > 0) reset();
      audio(); const fresh = !E.started;
      start(); setPlaying(!E.playing);
      if (fresh && E.playing) sfxBegin(EV[E.i]);
    }
    function restart() { audio(); reset(); start(); setPlaying(true); sfxBegin(EV[E.i]); }
    const choose = change => { picked = picked || 'week' in change || 'a' in change; Object.assign(P, change); load(); };
    // Listeners on elements of the shell; the shell is built again after a notice, and these go with it.
    function wire() {
      cv = $('cv'); cx = cv.getContext('2d'); cx.imageSmoothingEnabled = false;
      $('week').onchange = e => choose({ week: Number(e.target.value), a: null, b: null });
      const other = id => Object.keys(data.weeks[P.week].teams).find(t => t !== id);
      $('ta').onchange = e => { const a = e.target.value; choose({ a, b: a === P.b ? (P.a !== a ? P.a : other(a)) : P.b }); };
      $('tb').onchange = e => { const b = e.target.value; choose({ b, a: b === P.a ? (P.b !== b ? P.b : other(b)) : P.a }); };
      $('swap').onclick = () => choose({ a: P.b, b: P.a });
      $('chips').onclick = e => { const b = e.target.closest('button'); if (!b) return; choose({ a: b.dataset.a, b: b.dataset.b }); const again = $('chips').querySelector('[aria-pressed=true]'); if (again) again.focus(); };
      $('play').onclick = play;
      $('mplay').onclick = play;
      $('restart').onclick = restart;
      $('next').onclick = () => {
        audio(); if (E.replay) { jumpPlay(NPLAYS); return; }
        if (!E.started) { start(); }
        const k = EV[E.i].k; jumpTo(ev => (ev.t === 'slot' && ev.k > k) || ev.t === 'final'); sfxBegin(EV[E.i]);
      };
      $('skip').onclick = () => { audio(); if (E.replay) { jumpPlay(NPLAYS); return; } jumpTo(ev => ev.t === 'final'); setPlaying(false); sfx('final'); };
      const scrub = $('scrub');
      scrub.addEventListener('pointerdown', () => { audio(); scrubHold(); });
      scrub.addEventListener('input', e => { scrubHold(); seekTo(Number(e.target.value) / 1000 * tline().tot); });
      for (const type of ['change', 'pointerup', 'pointercancel']) scrub.addEventListener(type, scrubLet);
      scrub.addEventListener('keydown', e => {
        const k = e.key, st = playStarts(), now = tpos();
        let to = null;
        if (k === 'ArrowRight' || k === 'ArrowUp') to = st.find(a => a > now + 1);
        else if (k === 'ArrowLeft' || k === 'ArrowDown') { const back = st.filter(a => a < now - 400); to = back.length ? back[back.length - 1] : 0; }
        else if (k === 'Home') to = 0;
        else if (k === 'End') to = st[st.length - 1];
        else if (k !== 'PageUp' && k !== 'PageDown') return;
        e.preventDefault();
        if (to === undefined || to === null) return;
        audio(); seekTo(to);
        if (EV[E.i].t === 'final') setPlaying(false);
        scrubSync();
      });
      cv.addEventListener('pointermove', e => { if (e.pointerType === 'mouse') benchCard(benchAt(e)); });
      cv.addEventListener('pointerleave', e => { if (e.pointerType === 'mouse') benchCard(null); });
      cv.addEventListener('pointerdown', e => {
        if (e.pointerType === 'mouse') return;
        const hit = benchAt(e);
        clearTimeout(bcTimer);
        if (hit && !(BC && BC.s === hit.s && BC.j === hit.j)) { benchCard(hit); bcTimer = setTimeout(() => benchCard(null), 4000); }
        else benchCard(null);
      });
      $('sound').onclick = () => {
        soundOn = !soundOn; $('sound').setAttribute('aria-checked', String(soundOn));
        if (soundOn) { audio(); if (MASTER) MASTER.gain.setTargetAtTime(.45, AC.currentTime, .05); sfx('whistle'); }
        else if (MASTER) MASTER.gain.setTargetAtTime(0, AC.currentTime, .05);
      };
      $('music').onclick = () => {
        musicOn = !musicOn; $('music').setAttribute('aria-checked', String(musicOn));
        if (musicOn) musicStart(); else musicStop();
      };
      $('sound').setAttribute('aria-checked', String(soundOn)); $('music').setAttribute('aria-checked', String(musicOn));
      $('fsgo').onclick = () => {
        setFS(true);
        const s = $('stage'), req = s.requestFullscreen || s.webkitRequestFullscreen;
        if (req) try { const p = req.call(s); if (p && p.catch) p.catch(() => {}); } catch (e) { /* the fixed stage still covers the window */ }
        $('play').focus();
      };
      $('fsexit').onclick = () => { exitFS(); $('fsgo').focus(); };
      $('fsctl').onclick = () => {
        const hide = !$('stage').classList.contains('pw-noctl');
        $('stage').classList.toggle('pw-noctl', hide);
        $('fsctl').setAttribute('aria-expanded', String(!hide)); $('fsctl').textContent = hide ? 'Show controls' : 'Hide controls';
      };
      $('speed').onchange = e => { P.speed = Number(e.target.value); save(); };
      $('kind').onchange = e => { P.kind = e.target.value; load(M.sim); };
      $('lineup').onclick = () => choose({ lineup: P.lineup === 'best' ? 'set' : 'best' });
      $('vfield').onclick = () => { P.view = 'field'; save(); applyView(); };
      $('vplain').onclick = () => { P.view = 'plain'; save(); applyView(); };
      $('motion').onclick = () => { P.still = !STILL(); save(); E.parts = []; applyView(); };
      $('skin').onchange = e => { P.skin = e.target.value; save(); applySkin(); };
      $('finalbtns').onclick = e => {
        const b = e.target.closest('button'); if (!b) return;
        if (b.dataset.kind !== 'again') { P.kind = b.dataset.kind; load(M.sim); }
        restart(); $('play').focus({ preventScroll: true });
      };
      $('finalhl').onclick = e => {
        const b = e.target.closest('button'); if (!b) return;
        startReplay(b.dataset.rep === 'all' ? HL.map(x => x.n) : [Number(b.dataset.rep)]);
      };
      // swing chart: tap a point to watch the play that made it; arrow keys step one play
      const curPlay = () => { const ev = EV[E.i]; return !E.started ? 0 : ev.t === 'play' ? ev.n : ev.t === 'final' ? NPLAYS : E.cnt[0] + E.cnt[1]; };
      $('swing').onclick = e => {
        const r = $('swing').getBoundingClientRect(), T = Math.max(1, NPLAYS);
        const i = clamp(Math.round(((e.clientX - r.left) / r.width * 300 - 6) * T / 288), 0, T);
        audio(); jumpPlay(Math.max(0, i - 1), false, true);
      };
      $('swing').onkeydown = e => {
        const k = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[e.key];
        const n = k ? curPlay() + k : e.key === 'Home' ? 0 : e.key === 'End' ? NPLAYS : null;
        if (n === null) return;
        e.preventDefault(); audio(); jumpPlay(clamp(n, 0, NPLAYS));
      };
      // phone: a small scoreboard pinned to the top once the Play row scrolls away
      if (win.IntersectionObserver) new win.IntersectionObserver(([en]) => box.classList.toggle('pw-minion', !en.isIntersecting && en.boundingClientRect.top < 0)).observe($('ctrls'));
    }

    // Listeners outside the shell, added once.
    const changed = () => { if (built && M) applyView(); };
    for (const m of [mqNarrow, mqStill]) if (m.addEventListener) m.addEventListener('change', changed);
    // browsers allow audio only after a tap or key press: music that is switched on resumes with the next one
    const wake = () => musicStart();
    box.addEventListener('pointerdown', wake);
    box.addEventListener('keydown', e => {
      wake();
      if (e.key === ' ' && built && E && !e.target.closest('button, select, input, summary, a')) { e.preventDefault(); play(); }
    });
    doc.addEventListener('keydown', e => { if (e.key === 'Escape' && FS) { exitFS(); $('fsgo').focus(); } });
    const fsChange = () => { if (FS && !(doc.fullscreenElement || doc.webkitFullscreenElement)) setFS(false); };
    doc.addEventListener('fullscreenchange', fsChange); doc.addEventListener('webkitfullscreenchange', fsChange);
    doc.addEventListener('visibilitychange', () => { if (doc.hidden) halt(); else run(); });

    /* ---------- the data: read the first time the view opens, and again after five minutes ---------- */
    let text = null, readAt = 0;
    function fetchLineups() {
      loading = true;
      win.fetch(FILE, { cache: 'no-cache' }).then(r => {
        if (r.status === 404) throw Object.assign(new Error('missing'), { missing: true });
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return r.text();
      }).then(t => {
        const parsed = JSON.parse(t);
        if (!weekList(parsed).weeks.length) throw new Error('no weeks');
        readAt = Date.now();
        if (t === text && built) return;
        halt(); text = t; data = parsed; built = false;
        if (!picked) P.week = P.a = P.b = null;   // newer lineups: follow the current week again
        load(); run();
      }).catch(e => {
        if (data && built) return;   // keep what is shown if only a later read failed
        message(e && e.missing ? TEXT.missing : TEXT.unreadable);
      }).finally(() => { loading = false; });
    }
    return {
      open() {
        active = true;
        if (data && !built) load();
        run();
        if (!loading && (!data || Date.now() - readAt > 300000)) {
          if (!data) message(TEXT.loading);
          fetchLineups();
        }
      },
      leave() {
        if (!active) return;
        active = false;
        if (FS) exitFS();
        halt();
      }
    };
  };
})(globalThis);
