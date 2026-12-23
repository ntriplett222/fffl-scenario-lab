// Card 44: no simulated chance looks more exact than it is, and the model's numbers did not change. Run from anywhere:  node scripts/test-engine-precision.mjs
//   A forecast() gives the numbers it gave before the card (scripts/fixtures/engine-before-card-44.js is that engine.js, frozen), on the current season file and the Week 11-14 archives.
//     Both engines read the same files in the same run, so a data update by the publish workflow cannot break this check.
//   B the default seed and seed 1 agree on Weeks 12 and 13;   C the rounding rule on both sides of every limit;   D no simulated chance reaches pct().
// Node built-ins only. One PASS line per check; exit code 1 on any failure. The forecasts of A run on at most four worker threads.
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';

const SELF = fileURLToPath(import.meta.url), app = path.resolve(path.dirname(SELF), '..');
const read = f => fs.readFileSync(path.join(app, f), 'utf8');
function load(...files) {
  const ctx = vm.createContext({});
  for (const f of files) vm.runInContext(read(f), ctx, { filename: f });
  return ctx;
}
const BEFORE = 'scripts/fixtures/engine-before-card-44.js';
const FILES = ['data/season-2026.json', ...[11, 12, 13, 14].map(w => 'data/history/week-' + w + '.json')];
const RUNS = [2000, 5000, 10000, 20000];

// ---- A, in a worker: one file and run count, both engines, without and with a picked winner (the underdog of the first open game, so the pick changes something).
function compare({ file, runs }) {
  const now = load('engine.js').FFFL, was = load(BEFORE).FFFL, text = read(file), out = [];
  const d = now.validate(JSON.parse(text)), old = was.validate(JSON.parse(text)), game = now.future(d)[0];
  const picks = [{}];
  if (game) {
    const base = now.standings(d), centre = id => now.center(d, base.find(t => t.id === id), game.week);
    picks.push({ [game.key]: { winner: centre(game.a) < centre(game.b) ? game.a : game.b } });
  }
  for (const o of picks) {
    const f = JSON.parse(JSON.stringify(now.forecast(d, o, runs))), before = JSON.stringify(was.forecast(old, o, runs));
    const { seed, precision } = f;
    delete f.seed; delete f.precision;
    out.push({ file, runs, picked: Object.keys(o).length, same: JSON.stringify(f) === before, seed, precision, week: d.completedWeek });
  }
  return out;
}

if (!isMainThread) {
  parentPort.postMessage(compare(workerData));
} else {
  let failed = 0, passed = 0;
  async function check(name, fn) {
    try { await fn(); passed++; console.log('PASS ' + name); }
    catch (e) { failed++; console.log('FAIL ' + name + ': ' + (e && e.message)); }
  }

  await check('A forecast(): every number is the one the engine gave before, at 2,000, 5,000, 10,000 and 20,000 runs, with and without a picked winner; seed and precision are returned', async () => {
    const jobs = FILES.flatMap(file => RUNS.map(runs => ({ file, runs }))), results = [];
    let next = 0;
    const one = job => new Promise((resolve, reject) => { const w = new Worker(SELF, { workerData: job }); w.once('message', resolve); w.once('error', reject); });
    await Promise.all(Array.from({ length: 4 }, async () => { while (next < jobs.length) results.push(...await one(jobs[next++])); }));
    assert.ok(results.some(r => r.picked), 'at least one file has an open game to pick');
    for (const r of results) {
      const at = `${r.file}, ${r.runs} runs, ${r.picked} picks`;
      assert.ok(r.same, 'numbers changed: ' + at);
      assert.equal(r.seed, 20261202 + r.week, 'default seed: ' + at);
      assert.ok(Math.abs(r.precision - 100 / Math.sqrt(r.runs)) < 1e-9, 'precision (two standard errors of a 50% chance, in points): ' + at);
    }
  });

  const E = load('engine.js').FFFL, F = load('number-format.js').FFFL_FORMAT;

  await check('A the seed argument: the default seed given explicitly is the same forecast, another seed is not; rng and standardError are exported', () => {
    const d = E.validate(JSON.parse(read('data/history/week-12.json'))), plain = JSON.stringify(E.forecast(d, {}, 2000));
    assert.equal(JSON.stringify(E.forecast(d, {}, 2000, 20261214)), plain);
    assert.notEqual(JSON.stringify(E.forecast(d, {}, 2000, 1).teams), JSON.stringify(JSON.parse(plain).teams));
    assert.equal(E.forecast(d, {}, 10, 0).seed, 0, 'seed 0 is a seed, not "no seed"');
    const a = E.rng(7), b = E.rng(7);
    assert.deepEqual([a(), a(), a()], [b(), b(), b()]);
    assert.equal(E.standardError(50, 10000), 0.5);
    assert.equal(E.standardError(0, 100), 0);
    assert.equal(E.standardError(50, 0), null);
  });

  await check('B Weeks 12 and 13 at 20,000 runs: the default seed and seed 1 agree within three standard errors of the difference for playoffs, top four and bye, all 12 teams', () => {
    const far = [];
    for (const week of [12, 13]) {
      const d = E.validate(JSON.parse(read('data/history/week-' + week + '.json'))), a = E.forecast(d, {}, 20000), b = E.forecast(d, {}, 20000, 1);
      assert.equal(a.teams.length, 12);
      a.teams.forEach((t, i) => {
        for (const k of ['play', 'top4', 'bye']) {
          const x = t[k], y = b.teams[i][k], limit = 3 * Math.hypot(E.standardError(x, 20000), E.standardError(y, 20000));
          if (Math.abs(x - y) > limit + 1e-9) far.push(`W${week} ${t.id} ${k}: ${x} and ${y}, limit ${limit.toFixed(3)}`);
        }
      });
    }
    assert.deepEqual(far, []);
  });

  // 2 standard errors at x% of n runs is 200*sqrt(q(1-q)/n): at 50% it is exactly 1 point for n = 10,000.
  await check('C whole percent or "± h": both sides of 2 SE = 1 point, h rounded up, and both ends of 1%-99%', () => {
    assert.equal(F.chance(50, 10000), '50%');
    assert.equal(F.chance(50, 10001), '50%');
    assert.equal(F.chance(50, 9999), '50% ± 2');
    assert.equal(F.chance(50, 2500), '50% ± 2', '2 SE exactly 2 stays 2');
    assert.equal(F.chance(50, 2499), '50% ± 3');
    assert.equal(F.chance(52.4, 20000), '52%');
    assert.equal(F.chance(52.6, 20000), '53%');
    assert.equal(F.chance(1, 20000), '1%');
    assert.equal(F.chance(99, 20000), '99%');
    assert.equal(F.chance(1, 100), '1% ± 2');
    assert.equal(F.chance(99, 100), '99% ± 2');
  });
  await check('C below 1% and above 99%: one decimal when 2 SE <= 0.2 points, else "<1%" or ">99%"', () => {
    // at 0.5%, 2 SE = 0.2 points exactly for n = 4 * 0.005 * 0.995 / 0.002^2 = 4975
    assert.equal(F.chance(0.5, 4975), '0.5%');
    assert.equal(F.chance(0.5, 4974), '<1%');
    assert.equal(F.chance(99.5, 4975), '99.5%');
    assert.equal(F.chance(99.5, 4974), '>99%');
    assert.equal(F.chance(0.995, 20000), '1.0%', 'just under 1% keeps its decimal');
    assert.equal(F.chance(99.005, 20000), '99.0%');
    assert.equal(F.chance(0.04, 20000), '<0.1%');
    assert.equal(F.chance(99.96, 20000), '>99.9%');
    assert.equal(F.chance(0.04, 2), '<1%');
    assert.equal(F.chance(99.96, 2), '>99%');
  });
  await check('C exact 0 and 100 are bare, a missing value or run count is a dash, and pct() is unchanged', () => {
    assert.deepEqual([F.chance(0, 20000), F.chance(100, 20000), F.chance(0, 0), F.chance(null, 20000), F.chance(NaN, 20000), F.chance(50), F.chance(50, 0)],
      ['0%', '100%', '0%', '—', '—', '—', '—']);
    assert.deepEqual([F.pct(52.6), F.pct(0.04), F.pct(99.96), F.pct(null)], ['52.6%', '<0.1%', '>99.9%', '—']);
    assert.equal(F.chance(50, 9999).includes('± 2'), 2 * E.standardError(50, 9999) > 1, 'the formatter and the engine use one standard error');
  });
  await check('C differences: conditional odds in whole points with "± h" past 2 SE = 1 point of the difference; noise below 2 SE, never for an exact zero', () => {
    // two chances of 50%: 2 SE of the difference is 1 point for n = 20,000 each
    assert.equal(F.gap(12.4, 56.2, 1e9, 43.8, 1e9), '12 pp');
    assert.equal(F.gap(0, 50, 20000, 50, 20000), '0 pp');
    assert.equal(F.gap(0, 50, 19999, 50, 19999), '0 ± 2 pp');
    assert.equal(F.gap(-4.2, 45.8, 20000, 50, 20000), '−4 pp');
    assert.equal(F.gap(12, 56, 0, 44, 20000), '—');
    assert.equal(F.gap(12, null, 20000, 44, 20000), '—');
    assert.equal(F.withinNoise(50.99, 20000, 50, 20000), true);
    assert.equal(F.withinNoise(51.01, 20000, 50, 20000), false);
    assert.equal(F.withinNoise(50, 20000, 50.99, 20000), true, 'the sign does not matter');
    assert.equal(F.withinNoise(50, 20000, 50, 20000), false, 'an exact zero');
    assert.equal(F.withinNoise(null, 20000, 50, 20000), false);
  });
  await check('C the line under a table names runs, seed and error; a poll seed is derived only for the rows the publish script writes with no seed', () => {
    assert.equal(F.simLine(20000, 20261214), 'Simulation: 20,000 runs · seed 20261214 · error up to ±0.7 points (two standard errors).');
    assert.equal(F.simLine(5000, null), 'Simulation: 5,000 runs · seed not recorded · error up to ±1.4 points (two standard errors).');
    assert.equal(F.simLine(20000, 20261215, true), 'Simulation: 20,000 runs · seed 20261215 (the publish script’s default for that week; polls do not store it) · error up to ±0.7 points (two standard errors).');
    assert.equal(F.simLine(0, 1), '');
    assert.deepEqual([F.pollSeed(13, 'poll'), F.pollSeed(14, 'final'), F.pollSeed(12, 'recovered')], [E.defaultSeed(13), E.defaultSeed(14), null]);
    assert.ok(read('scripts/espn-publish.mjs').includes('E.forecast(candidate,{},H.RUNS)'), 'the publish script still passes no seed; if it does, pollSeed() is wrong');
  });

  // Every call of a percentage formatter that is left in the pages that show odds. All of these are figures that are not simulated (or the helper's own definition).
  // A new call fails this check: a simulated chance goes through chance() (ch, cx, chanceText) with its runs.
  await check('D no simulated chance reaches pct(): the only calls left are ESPN odds, all-play rates, weight remaining, Front Office coverage and the tracker’s recovered samples', () => {
    const calls = (file, names) => {
      const src = read(file).replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');   // code only
      return [...src.matchAll(new RegExp(`(?<![\\w$])(?:${names})\\((?:[^()]|\\((?:[^()]|\\([^()]*\\))*\\))*\\)`, 'g'))].map(m => m[0]);
    };
    const PAGES = 'p|px|FFFL_FORMAT\\.pct|F\\.pct';
    assert.deepEqual(calls('hybrid-scenario.js', PAGES), ['FFFL_FORMAT.pct(x)', 'p(x)']);   // the definitions of p and px
    assert.deepEqual(calls('hybrid-league.js', PAGES), ['FFFL_FORMAT.pct(ep)', 'px(r.then)', 'px(r.now)', 'px(r.allPlay)']);
    assert.deepEqual(calls('hybrid-managers.js', PAGES), ['FFFL_FORMAT.pct(x.reportCard.coveredWeight)']);
    assert.deepEqual(calls('hybrid-impact.js', PAGES), ['px(s.remainingFraction * 100)']);
    assert.deepEqual(calls('hybrid-preview.js', 'pct|FFFL_FORMAT\\.pct'), []);
    // the tracker's own pct(n) turns a count into a number; its formatter is pctText, used for the recovered samples (their run count is not published) and, without number-format.js, inside chanceText
    assert.deepEqual(calls('odds-tracker.js', 'pctText|FFFL_FORMAT\\.pct|FF\\(\\)\\.pct'), ['FF().pct(v)', 'pctText(v)', 'pctText(s.odds[id])']);
  });

  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
}
