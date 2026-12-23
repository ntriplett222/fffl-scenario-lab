// Card 45: the maths behind "watch a matchup". Run from anywhere:  node scripts/test-playout.mjs
// Uses the fixture lineups and small built objects, never data/ (it changes during the day).
// Node built-ins only. One PASS line per check; exit code 1 on any failure.
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';

const app = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = f => fs.readFileSync(path.join(app, f), 'utf8');
vm.runInThisContext(read('engine.js'), { filename: 'engine.js' });
const F = globalThis.FFFL;
const FIXTURE = JSON.parse(read('scripts/fixtures/lineups/lineups-2026.json'));

let failed = 0, passed = 0;
function check(name, fn) {
  try { fn(); passed++; console.log('PASS ' + name); }
  catch (e) { failed++; console.log('FAIL ' + name + ': ' + (e && e.message)); }
}
const close = (x, y, by, what) => assert.ok(Math.abs(x - y) <= by, `${what || 'value'}: ${x} is not within ${by} of ${y}`);
const sum = a => a.reduce((x, y) => x + y, 0);
const tenth = x => Math.round(x * 10) / 10;

// ---- built objects
const player = (position, projection, kickoff = '2026-12-27T18:00:00Z', points = 0, name = position + ' ' + projection) =>
  ({ slot: position, name, position, nflTeam: 'X', kickoff, projection, points });
const emptySlot = () => ({ slot: 'K', name: null, position: null, nflTeam: null, kickoff: null, projection: null, points: null });
const team = (lineup, best = lineup) => ({ opponent: null, lineup, best });
const week = (phase, teams) => ({ phase, teams });
// 30 running backs who scored half or one and a half times their projection of 10: spread .5. 29 receivers: too few.
const history = (n, position) => Array.from({ length: n }, (_, i) => player(position, 10, null, i % 2 ? 5 : 15));
const spreadData = { weeks: {
  1: week('final', { a: team([...history(30, 'RB'), ...history(29, 'WR'), player('WR', 0, null, 9), player('WR', null, null, 9), player('WR', 8, null, null), emptySlot()]) }),
  2: week('final', { a: team(Array.from({ length: 30 }, () => player('RB', 10, null, 10))) }),
  3: week('current', { a: team(Array.from({ length: 30 }, () => player('RB', 10, null, 100))) }),
} };

check('spread: hand calculation, finished weeks only, projection above 0 and numeric points only', () => {
  const s = F.positionSpreads(spreadData);
  // weeks 1 and 2: 30 errors of 5 and 30 of 0 on projections of 10
  close(s.RB.spread, Math.sqrt(30 * 25 / (60 * 100)), 1e-12, 'RB');
  assert.equal(s.RB.playerWeeks, 60);
  assert.equal(s.RB.source, 'calculated');
  assert.deepEqual(s.WR, { spread: .70, playerWeeks: 29, source: 'fallback' });
});
check('spread: a left-out week is not used', () => {
  close(F.positionSpreads(spreadData, { excludeWeek: 2 }).RB.spread, .5, 1e-12, 'RB without week 2');
  assert.equal(F.positionSpreads(spreadData, { excludeWeek: '1' }).RB.spread, 0);
});
check('spread: no lineups object gives every fallback', () => {
  for (const none of [undefined, null]) {
    const s = F.positionSpreads(none);
    assert.deepEqual(Object.fromEntries(Object.entries(s).map(([p, x]) => [p, x.spread])), { QB: .5, RB: .6, WR: .7, TE: .7, K: .5, 'D/ST': .8 });
    assert.ok(Object.values(s).every(x => x.source === 'fallback' && x.playerWeeks === 0));
  }
});

// ---- simulation on the fixture: week 16 (current), two teams of which the data names no particular order
const [X, Y] = Object.keys(FIXTURE.weeks[16].teams).sort();
const sim = F.simulateMatchup(FIXTURE, 16, X, Y);
const swapped = F.simulateMatchup(FIXTURE, 16, Y, X);

check('simulation: the week being played is left out of its spreads, and the line-ups and projected totals are the published ones', () => {
  const past = F.simulateMatchup(FIXTURE, 3, X, Y, { runs: 10 });
  assert.deepEqual(past.spreads, F.positionSpreads(FIXTURE, { excludeWeek: 3 }));
  assert.notDeepEqual(past.spreads, F.positionSpreads(FIXTURE));
  assert.equal(sim.runs, 10000);
  sim.ids.forEach((id, s) => {
    close(sim.projected[s], FIXTURE.weeks[16].teams[id].projectedSet, 1e-9, 'projected ' + id);
    assert.deepEqual(sim.lineups[s].map(p => p.name), FIXTURE.weeks[16].teams[id].lineup.map(p => p.name));
  });
  const best = F.simulateMatchup(FIXTURE, 16, X, Y, { runs: 10, lineup: 'best' });
  close(best.projected[0], FIXTURE.weeks[16].teams[X].projectedBest, 1e-9, 'projected best');
});
check('simulation: the same seed gives identical output; another seed does not', () => {
  assert.deepEqual(F.simulateMatchup(FIXTURE, 16, X, Y), sim);
  assert.equal(sim.seed, F.matchupSeed(16, Y, X));
  assert.notEqual(sim.seed, F.matchupSeed(15, X, Y));
  assert.notDeepEqual(F.simulateMatchup(FIXTURE, 16, X, Y, { seed: 1 }).totals, sim.totals);
});
check('simulation: swapping the teams mirrors the result exactly, run choices, slots and win chances included', () => {
  assert.equal(swapped.seed, sim.seed);
  for (const k of ['ids', 'lineups', 'projected', 'points', 'totals', 'winShare']) assert.deepEqual(swapped[k], [sim[k][1], sim[k][0]], k);
  assert.deepEqual(swapped.margins, sim.margins.map(m => -m || 0));
  assert.deepEqual(swapped.runOrder, sim.runOrder.slice().reverse());
  assert.equal(swapped.standardError, sim.standardError);
  for (const pick of [F.typicalRun, F.underdogRun]) {
    const a = pick(sim), b = pick(swapped);
    assert.equal(b.run, a.run);
    assert.deepEqual(F.runTimeline(swapped, b.run).map(p => [1 - p.side, p.index, p.points, p.score[1], p.score[0], p.winShare[1], p.winShare[0]]),
      F.runTimeline(sim, a.run).map(p => [p.side, p.index, p.points, ...p.score, ...p.winShare]));
  }
});
check('simulation: a player\'s mean and standard deviation are close to projection and projection x spread, in tenths', () => {
  let seen = 0;
  sim.lineups.forEach((l, s) => l.forEach((p, i) => {
    if (!(p.projection > 0)) return;
    const x = Array.from({ length: sim.runs }, (_, r) => sim.points[s][r * l.length + i]);
    const mean = sum(x) / x.length, sd = Math.sqrt(sum(x.map(v => (v - mean) ** 2)) / x.length), want = p.projection * sim.spreads[p.position].spread;
    close(mean, p.projection, 4 * want / Math.sqrt(sim.runs) + .05, p.name + ' mean');
    close(sd, want, .08 * want, p.name + ' standard deviation');
    assert.ok(x.every(v => v >= 0 && v === tenth(v)), p.name + ' tenths');
    seen++;
  }));
  assert.ok(seen > 10);
});
check('simulation: win shares count a tie as half, add up to 100 and carry the engine\'s standard error', () => {
  for (const m of [sim, F.simulateMatchup(FIXTURE, 3, Y, X, { runs: 997 })]) {
    close(m.winShare[0] + m.winShare[1], 100, 1e-9, 'sum');
    close(m.winShare[0], 100 * (m.margins.filter(v => v > 0).length + m.margins.filter(v => v === 0).length / 2) / m.runs, 1e-9, 'share');
    close(m.standardError, F.standardError(m.winShare[0], m.runs), 1e-9, 'standard error');
  }
});
// The rule, worked out here by brute force: of the runs within 1% of all runs on either side of the list's median-margin run, with its
// winner, the one whose totals are closest to the two teams' median totals over the list; then the lowest run number.
const middleValue = x => { const v = [...x].sort((a, b) => a - b); return (v[Math.floor((v.length - 1) / 2)] + v[Math.floor(v.length / 2)]) / 2; };
function typicalByHand(m, wins) {
  const inOrder = Array.from(m.runOrder).filter(wins);
  // counted from team A's side when A is drawn first, from B's otherwise, so that both orders meet at the same run
  const mid = m.flipped ? inOrder.length - 1 - Math.floor(inOrder.length / 2) : Math.floor(inOrder.length / 2);
  const reach = Math.floor(m.runs / 100), winner = Math.sign(m.margins[inOrder[mid]]);
  const usual = m.totals.map(t => middleValue(inOrder.map(i => Math.round(t[i] * 10))));
  const off = i => [0, 1].reduce((z, s) => z + (Math.round(m.totals[s][i] * 10) - usual[s]) ** 2, 0);
  return inOrder.slice(Math.max(0, mid - reach), mid + reach + 1).filter(i => Math.sign(m.margins[i]) === winner)
    .sort((a, b) => off(a) - off(b) || a - b)[0];
}
check('run choice: the typical run is a middle result with both teams near their median totals; the underdog run the same among the underdog\'s wins', () => {
  for (const m of [sim, swapped, F.simulateMatchup(FIXTURE, 3, X, Y, { runs: 999 })]) {
    const t = F.typicalRun(m), u = F.underdogRun(m), dog = m.winShare[0] < m.winShare[1] ? 0 : 1;
    assert.equal(t.run, typicalByHand(m, () => true), 'typical');
    assert.equal(u.kind, 'underdog');
    assert.equal(u.side, dog);
    const wins = i => dog ? m.margins[i] < 0 : m.margins[i] > 0;
    assert.equal(u.count, Array.from(m.runOrder).filter(wins).length);
    assert.ok(wins(u.run));
    assert.equal(u.run, typicalByHand(m, wins), 'underdog');
  }
});
// 201 built runs with margins from -10 to 10: the median-margin run (100) has totals far from both teams' usual 100.
check('run choice: a run with usual totals beats the exact median margin, only within the 1% window and only with the same winner', () => {
  const runs = 201, a = new Float64Array(runs).fill(100), b = new Float64Array(runs).fill(100), margins = new Float64Array(runs);
  for (let i = 0; i < runs; i++) margins[i] = i - 100 + 1;   // run 100 has margin 1
  for (let i = 98; i <= 102; i++) { a[i] = 140; b[i] = 140; }
  const fake = { runs, margins, totals: [a, b], flipped: false, winShare: [50, 50], runOrder: Int32Array.from({ length: runs }, (_, i) => i) };
  a[99] = b[99] = 100;    // closest, but margin 0: not the same winner
  a[101] = 101; b[101] = 100;
  a[103] = b[103] = 100;  // usual totals, but 3 runs away: the window is 2
  assert.equal(F.typicalRun(fake).run, 101);
});
check('run choice: a random run follows its seed or generator', () => {
  assert.deepEqual(F.randomRun(sim, 7), F.randomRun(sim, 7));
  assert.equal(F.randomRun(sim, 7).run, Math.floor(F.rng(7)() * sim.runs));
  assert.equal(F.randomRun(sim, () => .9999999).run, sim.runs - 1);
  assert.throws(() => F.randomRun(sim), /seed/);
});
check('slots: kickoff order, slot totals add up to the team totals and those equal the run totals', () => {
  for (let run = 0; run < 200; run++) {
    const slots = F.runSlots(sim, run);
    const times = slots.filter(g => !g.noGame).map(g => Date.parse(g.kickoff));
    assert.deepEqual(times, [...new Set(times)].sort((a, b) => a - b));
    for (const s of [0, 1]) {
      for (const g of slots) assert.equal(g.totals[s], tenth(sum(g.players.filter(p => p.side === s).map(p => p.points))));
      assert.equal(tenth(sum(slots.map(g => g.totals[s]))), sim.totals[s][run]);
      assert.equal(slots.at(-1).score[s], sim.totals[s][run]);
    }
    assert.equal(slots.flatMap(g => g.players).length, sim.lineups[0].length + sim.lineups[1].length);
  }
});
check('live win chance: the win share before anyone has played, the result (0, 50 or 100) after everyone', () => {
  const { run } = F.typicalRun(sim), plays = F.runTimeline(sim, run);
  assert.deepEqual(F.liveWinShare(sim, run, []), sim.winShare);
  const result = r => { const m = sim.margins[r]; return m > 0 ? [100, 0] : m < 0 ? [0, 100] : [50, 50]; };
  assert.deepEqual(F.liveWinShare(sim, run, plays), result(run));
  assert.deepEqual(plays.at(-1).winShare, result(run));
  assert.deepEqual(plays.at(-1).score, [sim.totals[0][run], sim.totals[1][run]]);
  assert.deepEqual(plays[4].winShare, F.liveWinShare(sim, run, plays.slice(0, 5)));
  assert.throws(() => F.liveWinShare(sim, run, [{ side: 0, index: 99 }]), /Unknown player/);
  assert.throws(() => F.runSlots(sim, sim.runs), /Unknown run/);
});

// ---- a small built matchup: no projection, projection 0, empty slot, no kickoff, another week's pairing
const EARLY = '2026-12-25T18:00:00Z', LATE = '2026-12-27T18:00:00Z';
const built = { weeks: { 16: week('current', {
  a: team([player('QB', 20, LATE), player('RB', null, EARLY), player('WR', 0, null), emptySlot()], [player('QB', 30, LATE)]),
  b: team([player('TE', 18, EARLY)]),
  c: team([player('K', null, null)]),
  d: team([player('K', null, null)]),
}) } };

check('missing projection, projection 0, empty slot and no kickoff: 0 in every run, flagged, and grouped last', () => {
  const m = F.simulateMatchup(built, 16, 'a', 'b', { runs: 500 }), l = m.lineups[0];
  assert.deepEqual(l.map(p => p.noProjection), [false, true, false, false]);
  assert.deepEqual(l.map(p => p.empty), [false, false, false, true]);
  for (let r = 0; r < m.runs; r++) assert.equal(sum(Array.from(m.points[0].slice(r * 4 + 1, r * 4 + 4))), 0);
  assert.equal(m.projected[0], 20);
  const slots = F.runSlots(m, F.typicalRun(m).run);
  assert.deepEqual(slots.map(g => [g.kickoff, g.noGame]), [[EARLY, false], [LATE, false], [null, true]]);
  assert.deepEqual(slots[2].players.map(p => p.index), [2, 3]);
  assert.equal(F.simulateMatchup(built, 16, 'a', 'b', { runs: 5, lineup: 'best' }).projected[0], 30);
});
check('a matchup with nothing to score: level at 50 each, and the underdog run falls back to the typical run', () => {
  const m = F.simulateMatchup(built, 16, 'c', 'd', { runs: 20 });
  assert.deepEqual(m.winShare, [50, 50]);
  assert.equal(F.underdogRun(m).kind, 'typical');
  assert.ok(F.runTimeline(m, 0).every(p => p.needs === null && !p.leadChange));
});
check('what the side behind needs: the leader\'s score plus the projections to come, to the tenth, and a tenth more', () => {
  assert.deepEqual(F.toPass(90, 95, [5.04]), { target: 100, need: 10.1 });
  assert.deepEqual(F.toPass(12.3, 20, []), { target: 20, need: 7.8 });
  assert.deepEqual(F.toPass(50, 40, [1.25]), { target: 41.3, need: .1 });
  // half a tenth rounds up, whatever adding the parts as fractions would give
  assert.deepEqual(F.toPass(0, 1.1, [2.2, 3.3, 4.45]), { target: 11.1, need: 11.2 });
  const r = F.rng(3);
  for (let n = 0; n < 2000; n++) {
    const behind = Math.floor(r() * 900) / 10, leader = behind + Math.floor(r() * 300) / 10;
    const { target, need } = F.toPass(behind, leader, [Math.floor(r() * 3000) / 100, Math.floor(r() * 3000) / 100]);
    assert.equal(tenth(behind + need), tenth(target + .1), `${behind} and ${leader}`);
    assert.equal(target, tenth(target));
    assert.equal(need, tenth(need));
  }
});
check('lead changes and what the last player needs', () => {
  const m = F.simulateMatchup(built, 16, 'a', 'b', { runs: 500 });
  let asked = 0;
  for (let run = 0; run < 500; run++) {
    // b's tight end plays early, a's quarterback last
    const plays = F.runTimeline(m, run), last = plays.find(p => p.side === 0 && p.index === 0), te = plays.find(p => p.side === 1);
    assert.equal(last.needs, tenth(te.points + .1));
    assert.equal(last.leadChange, te.points > 0 && last.points > te.points);
    assert.equal(plays.filter(p => p.needs !== null).length, 1);
    asked += last.points >= last.needs;
  }
  close(asked / 5, m.winShare[0], 5, 'share of runs in which he gets what he needs');
});
check('errors: unknown week, unknown team, the same team twice, bad options, no lineups', () => {
  assert.throws(() => F.simulateMatchup(built, 9, 'a', 'b'), /Unknown week: 9/);
  assert.throws(() => F.simulateMatchup(null, 16, 'a', 'b'), /Unknown week/);
  assert.throws(() => F.simulateMatchup(built, 16, 'a', 'zz'), /Unknown team in week 16: zz/);
  assert.throws(() => F.simulateMatchup(built, 16, 'a', 'a'), /two different teams/);
  assert.throws(() => F.simulateMatchup(built, 16, 'a', 'b', { lineup: 'x' }), /Unknown lineup/);
  assert.throws(() => F.simulateMatchup(built, 16, 'a', 'b', { runs: 0 }), /Runs/);
});

console.log(failed ? `${failed} failed, ${passed} passed` : `${passed} passed`);
process.exitCode = failed ? 1 : 0;
