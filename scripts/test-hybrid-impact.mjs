// FFFL-03c host test: the pure part of hybrid-impact.js (Live impact rows) on the shared baseline of hybrid-scenario.js, against the unchanged shared
// engine, plus static checks of the preview files (Seeding mode, Live impact page, Playoffs sub-navigation, nav labels).
// Run from app/:  node scripts/test-hybrid-impact.mjs
// Node built-ins only. engine.js, espn-overlay.js, odds-history.js, hybrid-scenario.js and hybrid-impact.js are loaded into one vm context with no DOM,
// and the input is built from the pinned scripts/fixtures/week-13/season-2026.json and espn-current.json. Expectations are written separately from the module under
// test: the comparison forecast is recomputed here with this file's own copy-and-delete code BEFORE any call counter is installed, and every cell string is
// rebuilt with this file's own formatting code. One PASS line per check; exit code 1 on any failure.
// If the pinned input carries no liveModel, the pinned assertion is "unavailable" and the row logic is tested on a copy with a synthetic liveModel.
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { resolveTokens } from './css-tokens.mjs';

const app = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = f => fs.readFileSync(path.join(app, f), 'utf8');
const ctx = vm.createContext({});
for (const f of ['number-format.js', 'engine.js', 'espn-overlay.js', 'odds-history.js', 'hybrid-scenario.js', 'hybrid-impact.js']) vm.runInContext(read(f), ctx, { filename: f });
const E = ctx.FFFL, S = ctx.FFFL_HYBRID_SCENARIO, I = ctx.FFFL_HYBRID_IMPACT;
const readJSON = f => JSON.parse(read('scripts/fixtures/week-13/' + f));
const plain = x => JSON.parse(JSON.stringify(x));   // objects made inside the vm context have another Object.prototype: compare as plain JSON
const code = src => src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '').replace(/\s\/\/ .*$/gm, '');   // source without comments

let failed = 0, passed = 0;
function check(name, fn) {
  try { fn(); passed++; console.log('PASS ' + name); }
  catch (e) { failed++; console.log('FAIL ' + name + ': ' + (e && e.message ? e.message.split('\n')[0] : e)); }
}
function info(text) { console.log('INFO ' + text); }

// ---------------------------------------------------------------- loading
check('pure part loads with no DOM and exports FFFL_HYBRID_IMPACT', () => {
  assert.equal(typeof ctx.document, 'undefined');
  assert.equal(typeof I, 'object');
  assert.equal(typeof I.mount, 'undefined', 'the UI part must not exist without a document');
  for (const k of ['hasLive', 'hasPregame', 'pregameForecast', 'impactModel']) assert.equal(typeof I[k], 'function', k);
  assert.equal(typeof I.TEXT, 'object');
});
check('hybrid-impact.js without hybrid-scenario.js exports nothing (the preview reports the module as missing)', () => {
  const c2 = vm.createContext({});
  for (const f of ['engine.js', 'hybrid-impact.js']) vm.runInContext(read(f), c2, { filename: f });
  assert.equal(typeof c2.FFFL_HYBRID_IMPACT, 'undefined');
});
const impactSrc = read('hybrid-impact.js'), impactCode = code(impactSrc);
check('hybrid-impact.js stores nothing and names no identity field', () => {
  for (const w of ['localStorage', 'sessionStorage', 'indexedDB', 'document.cookie']) assert.ok(!impactCode.includes(w), w);
  for (const w of ['owner', 'email', 'swid', 'memberId', 'displayName']) assert.ok(!impactCode.toLowerCase().includes(w.toLowerCase()), w);
  assert.ok(!/front-office\.js|FFFL_FRONT_OFFICE|FFFL_ODDS_TRACKER/.test(impactCode), 'does not load or mount other modules');
});

// ---------------------------------------------------------------- wording is the original's (app.js source is the reference)
const appSrc = read('app.js');
check('TEXT: title, intro, the eight headers, closing note and unavailable sentence appear verbatim in app.js; literal values', () => {
  const T = I.TEXT;
  assert.equal(T.title, 'Live scoring impact');
  assert.equal(T.unavailable, 'Live scoring details are unavailable for this snapshot.');
  assert.deepStrictEqual(plain(T.heads), ['Team', 'State', 'Earned', 'ESPN finish', 'Weight remaining', 'Pregame', 'Live', 'Impact']);
  assert.ok(appSrc.includes("panel('" + T.title + "',"), 'title');
  assert.ok(appSrc.includes('<p>' + T.intro + '</p>'), 'intro');
  assert.ok(appSrc.includes("table(['" + T.heads.join("','") + "'],"), 'headers');
  assert.ok(appSrc.includes('<p class="small">' + T.note + '</p>'), 'closing note');
  assert.ok(appSrc.includes("panel('" + T.title + "','<p>" + T.unavailable + '</p>' + "')"), 'unavailable panel');
  assert.equal(T.computing, 'Computing the pregame comparison forecast (' + (20000).toLocaleString() + ' modeled seasons)…');
});

// ---------------------------------------------------------------- independent helpers (own code, not the module's)
const escHtml = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
function pctText(x) {   // UI8c R1: 1 decimal; exact 0 and 100 are bare; a value whose 1-decimal text is 0.0 or 100.0 shows <0.1% / >99.9%
  if (x == null) return '—';
  if (x === 0) return '0%';
  if (x === 100) return '100%';
  const t = x.toFixed(1);
  if (Number(t) === 0) return '<0.1%';
  if (t === '100.0') return '>99.9%';
  return t + '%';
}
// R7 (card 44): the rounding of a simulated chance, written out independently (runs: how many it was counted over).
function chanceText(x, runs = 20000) {
  if (x == null || x === 0 || x === 100) return pctText(x);
  const two = 200 * Math.sqrt(x / 100 * (1 - x / 100) / runs);
  if (x < 1 || x > 99) return two <= 0.2 + 1e-9 ? pctText(x) : x < 1 ? '<1%' : '>99%';
  return Math.round(x) + '%' + (two <= 1 + 1e-9 ? '' : ' ± ' + Math.ceil(two - 1e-9));
}
// R8 (card 44): a change smaller than two standard errors of the difference of two runs is noise; an exact zero is not.
function noiseOf(a, b, runs = 20000) { const v = x => x / 100 * (1 - x / 100) / runs; return Math.abs(a - b) > 1e-9 && Math.abs(a - b) < 200 * Math.sqrt(v(a) + v(b)); }
// UI8c R4 with pp: the sign comes from the ROUNDED text; a rounded zero has no sign; a negative uses U+2212
function ppText(d) {
  const t = d.toFixed(1), r = Number(t);
  return (r === 0 ? '0.0' : r > 0 ? '+' + t : '−' + t.slice(1)) + ' pp';
}
// UI8c correction round (attempt 2), R4: the up/down class also comes from the rounded value; a change that shows 0.0 pp has no class
function clsText(d) { const r = Number(d.toFixed(1)); return r > 0 ? 'up' : r < 0 ? 'down' : ''; }
const cellPct = x => escHtml(pctText(x));
const cellOdds = x => escHtml(chanceText(x));
const one = x => Number(x).toFixed(1);

// Rows the way app.js:17 builds them, from the reference forecasts and the raw states; the sort is spelled out with an explicit index tie-break.
function expectedRows(ref, refCmp, states, names) {
  const rows = ref.teams.map((t, idx) => {
    const p = refCmp.teams.find(x => x.id === t.id), s = states[t.id], diff = t.play - p.play;
    return {
      idx, abs: Math.abs(diff),
      row: {
        id: t.id, name: names[t.id], state: s.state + ' · ' + s.counts.final + '/' + s.starterCount + ' done',
        earned: s.score == null ? '—' : one(s.score), espnFinish: s.projected == null ? '—' : one(s.projected),
        weight: s.remainingFraction == null ? '—' : cellPct(s.remainingFraction * 100),
        pregame: cellOdds(p.play), live: cellOdds(t.play), diff,
        impact: ppText(diff), noise: noiseOf(t.play, p.play), cls: noiseOf(t.play, p.play) ? 'noise' : clsText(diff)
      }
    };
  });
  rows.sort((a, b) => b.abs - a.abs || a.idx - b.idx);
  return rows.map(r => r.row);
}
const withoutLive = d => { const c = JSON.parse(JSON.stringify(d)); delete c.liveModel; return c; };   // this file's own copy-and-delete

// ---------------------------------------------------------------- input (app.js:15 refresh)
const snapshot = readJSON('season-2026.json'), espn = readJSON('espn-current.json');
const names = Object.fromEntries(snapshot.teams.map(t => [t.id, t.name]));
const input = S.buildInput(snapshot, { json: espn });
const data = input.data, pinnedLive = !!data.liveModel;
check('input: snapshot validated, ESPN overlay applied with the original label', () => {
  assert.equal(input.label, 'ESPN-integrated forecast');
  assert.ok(data.espnOverlay, 'overlay missing');
});
info(pinnedLive ? 'the pinned input carries liveModel (week ' + data.liveModel.week + '): the rows are checked on the pinned data and again on a synthetic copy'
  : 'the pinned input has NO liveModel: the pinned assertion is "unavailable"; the rows are checked on a copy with a synthetic liveModel');

// A synthetic liveModel on a deep copy: every state, null and zero cases.
function syntheticStates(d) {
  const out = {};
  d.teams.forEach((t, i) => {
    const k = i % 4;
    out[t.id] = k === 0 ? { state: 'live', score: 55.5 + i, projected: 110.26 + i, remainingFraction: 0.4, counts: { pre: 2, in: 3, final: 4, bye: 0, unknown: 0 }, starterCount: 9, explicitActualCoverage: 4 }
      : k === 1 ? { state: 'pregame', score: null, projected: null, remainingFraction: 1, counts: { pre: 9, in: 0, final: 0, bye: 0, unknown: 0 }, starterCount: 9, explicitActualCoverage: 0 }
      : k === 2 ? { state: 'locked', score: 98.76 + i, projected: 98.76 + i, remainingFraction: 0, counts: { pre: 0, in: 0, final: 9, bye: 0, unknown: 0 }, starterCount: 9, explicitActualCoverage: 9 }
      : { state: 'unavailable', score: null, projected: null, remainingFraction: null, counts: { pre: 0, in: 0, final: 0, bye: 0, unknown: 9 }, starterCount: 9, explicitActualCoverage: 0 };
  });
  return out;
}
const dataS = JSON.parse(JSON.stringify(data));
const statesS = syntheticStates(dataS);
dataS.liveModel = { week: dataS.completedWeek + 1, teams: statesS };
const inputS = { data: dataS, label: 'synthetic live model' };

// ---------------------------------------------------------------- reference forecasts, computed BEFORE the call counter is installed
const jobs = [];
if (pinnedLive) jobs.push({ label: 'pinned', inp: input, states: plain(espn.liveModel.teams) });
jobs.push({ label: 'synthetic', inp: inputS, states: statesS });
for (const j of jobs) {
  j.ref = E.forecast(j.inp.data, {}, 20000);                    // the original's base (app.js:10)
  j.refCmp = E.forecast(withoutLive(j.inp.data), {}, 20000);   // the original's comparison (app.js:17)
  j.before = JSON.stringify(j.inp.data);
}

// ---------------------------------------------------------------- the call counter
const realForecast = E.forecast, calls = [];
E.forecast = function (...a) { calls.push({ runs: a[2], hadLive: !!(a[0] && a[0].liveModel), overrides: plain(a[1]) }); return realForecast.apply(this, a); };

for (const j of jobs) {
  const { label } = j;
  let m = null, cmp = null, rows = null;
  check(label + ': the live side is the shared baseline; the comparison is exactly one extra 20,000-run forecast of the input without liveModel, memoized', () => {
    assert.equal(S.hasBaseline(j.inp), false);
    assert.equal(I.hasPregame(j.inp.data), false);
    calls.length = 0;
    m = S.sharedBaseline(j.inp);
    assert.equal(calls.length, 1, 'the baseline is one forecast');
    const before = calls.length;
    cmp = I.pregameForecast(j.inp.data);
    const cmp2 = I.pregameForecast(j.inp.data);
    rows = I.impactModel(m, cmp);
    const rows2 = I.impactModel(S.sharedBaseline(j.inp), I.pregameForecast(j.inp.data));
    assert.equal(calls.length - before, 1, 'exactly one extra forecast, calls: ' + JSON.stringify(calls));
    assert.deepStrictEqual(plain(calls[1]), { runs: 20000, hadLive: false, overrides: {} }, 'the extra forecast: 20,000 runs, no liveModel, no overrides');
    assert.equal(calls[0].runs, 20000); assert.equal(calls[0].hadLive, true);
    assert.equal(cmp2, cmp, 'memoized: the same object');
    assert.equal(S.sharedBaseline(j.inp), m, 'the baseline is reused, not recomputed');
    assert.equal(I.hasPregame(j.inp.data), true);
    assert.deepStrictEqual(plain(rows2), plain(rows));
    assert.equal(JSON.stringify(j.inp.data), j.before, 'the input is not changed (liveModel is still there)');
  });
  check(label + ': the live side equals the reference baseline and the comparison equals the reference forecast without liveModel (JSON)', () => {
    assert.equal(JSON.stringify(m.base), JSON.stringify(j.ref), 'live side');
    assert.equal(JSON.stringify(cmp), JSON.stringify(j.refCmp), 'comparison side');
    if (Object.values(j.states).some(s => s.state === 'live' || s.state === 'locked')) assert.notEqual(JSON.stringify(j.ref), JSON.stringify(j.refCmp), 'the two sides differ, so the liveModel matters');
  });
  const exp = expectedRows(j.ref, j.refCmp, j.states, names);
  check(label + ': every Live impact row equals the independently built expectation (all 12 teams)', () => {
    assert.equal(rows.length, 12);
    assert.deepStrictEqual(plain(rows), plain(exp));
  });
  check(label + ': each cell string separately (team, state, earned, ESPN finish, weight remaining, pregame, live, signed impact, class)', () => {
    rows.forEach((r, i) => {
      const e = exp[i], tag = r.id;
      assert.equal(r.id, e.id, 'order ' + i);
      assert.equal(r.name, names[r.id], 'name ' + tag);
      const s = j.states[r.id];
      assert.equal(r.state, s.state + ' · ' + s.counts.final + '/' + s.starterCount + ' done', 'state ' + tag);
      assert.equal(r.earned, s.score == null ? '—' : one(s.score), 'earned ' + tag);
      assert.equal(r.espnFinish, s.projected == null ? '—' : one(s.projected), 'ESPN finish ' + tag);
      assert.equal(r.weight, s.remainingFraction == null ? '—' : cellPct(s.remainingFraction * 100), 'weight ' + tag);
      const pre = j.refCmp.teams.find(x => x.id === r.id).play, live = j.ref.teams.find(x => x.id === r.id).play;
      assert.equal(r.pregame, cellOdds(pre), 'pregame ' + tag);
      assert.equal(r.live, cellOdds(live), 'live ' + tag);
      assert.equal(r.diff, live - pre, 'diff ' + tag);
      assert.equal(r.impact, ppText(live - pre), 'impact ' + tag);
      assert.equal(r.cls, noiseOf(live, pre) ? 'noise' : clsText(live - pre), 'class ' + tag);
      assert.ok(/^(\+|−)?\d+\.\d pp$/.test(r.impact), 'impact shape ' + tag);
    });
  });
  check(label + ': rows are in order of absolute impact, largest first', () => {
    for (let i = 1; i < rows.length; i++) assert.ok(Math.abs(rows[i - 1].diff) >= Math.abs(rows[i].diff), 'row ' + i);
    assert.deepStrictEqual(plain(rows.map(r => r.id)), plain(exp.map(r => r.id)));
    assert.deepStrictEqual(plain(rows.map(r => r.id).sort()), plain(snapshot.teams.map(t => t.id).sort()), 'every team once');
  });
}

// ---------------------------------------------------------------- the pinned assertion when there is no liveModel
if (!pinnedLive) {
  check('pinned input without liveModel: Live impact is unavailable and starts no forecast', () => {
    calls.length = 0;
    assert.equal(I.hasLive(data), false);
    if (I.hasLive(data)) I.pregameForecast(data);   // what the UI path does: check hasLive first
    assert.equal(calls.length, 0);
    assert.equal(I.hasPregame(data), false);
  });
}

// ---------------------------------------------------------------- the unavailable path (app.js:31)
check('unavailable path: an input without liveModel has hasLive false and no extra forecast is computed when hasLive is checked first', () => {
  const espnNoLive = JSON.parse(JSON.stringify(espn)); delete espnNoLive.liveModel;
  const variants = [S.buildInput(snapshot), S.buildInput(snapshot, { missing: true }), S.buildInput(snapshot, { json: espnNoLive })];
  assert.ok(variants[2].data.espnOverlay, 'the overlay applies without a liveModel');
  calls.length = 0;
  for (const v of variants) {
    assert.equal(I.hasLive(v.data), false);
    if (I.hasLive(v.data)) I.pregameForecast(v.data);   // the UI path
    assert.equal(I.hasPregame(v.data), false);
  }
  assert.equal(calls.length, 0, 'forecast calls: ' + JSON.stringify(calls));
  assert.equal(I.hasLive(null), false); assert.equal(I.hasLive(undefined), false); assert.equal(I.hasLive({}), false);
  assert.equal(I.hasLive(inputS.data), true);
});
check('pregameForecast of one input does not touch another input; a failure is not cached', () => {
  const other = JSON.parse(JSON.stringify(dataS));
  assert.equal(I.hasPregame(other), false);
  const bad = JSON.parse(JSON.stringify(dataS)); bad.teams = null;
  assert.throws(() => I.pregameForecast(bad));
  assert.equal(I.hasPregame(bad), false);
  assert.equal(I.hasPregame(other), false);
});
E.forecast = realForecast;   // the counter is no longer needed

// ---------------------------------------------------------------- cell rules on crafted inputs (no forecast)
check('impactModel cell rules on crafted inputs: dashes, tiny and exact percentages, signs, ties keep the forecast order, names stay raw', () => {
  const st = (state, score, projected, remainingFraction, final, starterCount) => ({ state, score, projected, remainingFraction, counts: { final }, starterCount });
  const m = {
    data: {
      teams: [{ id: 'a', name: 'A <b>' }, { id: 'b', name: 'B' }, { id: 'c', name: 'C' }, { id: 'd', name: 'D' }, { id: 'e', name: 'E' }],
      liveModel: { teams: {
        a: st('live', 50, 101.26, 0.5, 2, 9), b: st('pregame', null, null, null, 0, 9), c: st('locked', 99, 99, 0, 9, 9),
        d: st('live', 10.04, 0, 0.0004, 1, 8), e: st('unavailable', null, null, null, 0, 9)
      } }
    },
    base: { runs: 20000, teams: [{ id: 'a', play: 60 }, { id: 'b', play: 40 }, { id: 'c', play: 100 }, { id: 'd', play: 0.04 }, { id: 'e', play: 20 }] }
  };
  const compare = { runs: 20000, teams: [{ id: 'e', play: 20.03 }, { id: 'd', play: 0.04 }, { id: 'c', play: 100 }, { id: 'b', play: 42.5 }, { id: 'a', play: 57.5 }] };
  const rows = I.impactModel(m, compare);
  const want = [
    { id: 'a', name: 'A <b>', state: 'live · 2/9 done', earned: '50.0', espnFinish: '101.3', weight: '50.0%', pregame: '58%', live: '60%', diff: 2.5, impact: '+2.5 pp', noise: false, cls: 'up' },
    { id: 'b', name: 'B', state: 'pregame · 0/9 done', earned: '—', espnFinish: '—', weight: '—', pregame: '43%', live: '40%', diff: -2.5, impact: '−2.5 pp', noise: false, cls: 'down' },
    { id: 'e', name: 'E', state: 'unavailable · 0/9 done', earned: '—', espnFinish: '—', weight: '—', pregame: '20%', live: '20%', diff: 20 - 20.03, impact: '0.0 pp', noise: true, cls: 'noise' },
    { id: 'c', name: 'C', state: 'locked · 9/9 done', earned: '99.0', espnFinish: '99.0', weight: '0%', pregame: '100%', live: '100%', diff: 0, impact: '0.0 pp', noise: false, cls: '' },
    { id: 'd', name: 'D', state: 'live · 1/8 done', earned: '10.0', espnFinish: '0.0', weight: '&lt;0.1%', pregame: '&lt;0.1%', live: '&lt;0.1%', diff: 0, impact: '0.0 pp', noise: false, cls: '' }
  ];
  assert.deepStrictEqual(plain(rows), plain(want));
});

// ---------------------------------------------------------------- static checks of the preview files
const html = read('index.html'), js = read('hybrid-preview.js'), css = resolveTokens(read('hybrid-preview.css'));
check('nav (UI2, seven groups): the short labels, every kept id, href and data-views; Trends, Rankings, Results, Managers and Original app are no longer nav items; the aria-label keeps the full names', () => {
  assert.ok(html.includes('<a href="index.html#overview" id="nav-overview" data-views="overview trends seeding impact postseason">Playoffs</a>'), 'Playoffs');
  assert.ok(!html.includes('id="nav-trends"') && html.includes('<a class="button" id="sub-trends" data-view="trends" href="index.html#trends">Playoff Trends</a>'), 'Trends is a Playoffs chip');
  assert.ok(!html.includes('id="nav-rankings"') && html.includes('<a class="button" id="sub-rankings" data-view="rankings" href="index.html#rankings">Power rankings</a>'), 'Rankings is a League chip');
  const headerHtml = html.slice(html.indexOf('<header'), html.indexOf('</header>'));
  assert.ok(!headerHtml.includes('classic.html') && !html.includes('<a href="classic.html">Original app</a>'), 'no Original app item in the header');
  assert.ok(!html.includes('>Original app home<'), 'old label');
  for (const old of ['id="nav-overview" data-views="overview">Playoff picture', 'id="nav-trends" data-views="trends">Playoff Trends', 'id="nav-rankings" data-views="rankings">Power rankings']) assert.ok(!html.includes(old), old);
  for (const [id, label] of [['home', 'Home'], ['scenario', 'What-If'], ['frontoffice', 'Front Office'], ['team', 'Teams'], ['standings', 'League']]) {
    assert.ok(new RegExp(`<a href="index\\.html#${id}" id="nav-${id}" data-views="[^"]*"[^>]*>${label}</a>`).test(html), 'unchanged ' + id);
  }
  assert.ok(!html.includes('id="nav-results"') && !html.includes('id="nav-managers"'), 'Results and Managers are League chips, not nav items');
  assert.ok(html.includes('<a href="index.html#updates" id="nav-updates" data-views="updates">Data</a>'));
  const label = html.match(/<nav class="shell-nav" aria-label="([^"]*)"/)[1];
  for (const v of ['Home', 'Playoff picture', 'Playoff Trends', 'What-If', 'Teams', 'Standings', 'Power rankings', 'Results', 'Front Office', 'Managers']) assert.ok(label.includes(v), 'aria-label ' + v);
  assert.ok(!/original app/i.test(label), 'UI2: the aria-label no longer names the original app (no Original app item)');
  // headings, titles and skip texts keep the full names
  assert.ok(html.includes('<h1 class="pv-title">Playoff picture</h1>') && html.includes('<h1 class="pv-title">Power rankings</h1>'));
  assert.ok(js.includes("title: 'Playoff picture · FFFL Scenario Lab'") && js.includes("title: 'Playoff Trends · FFFL Scenario Lab'") && js.includes("title: 'Power rankings · FFFL Scenario Lab'"));
  assert.ok(js.includes("skip: 'Skip to Playoff picture content'") && js.includes("skip: 'Skip to Playoff Trends content'") && js.includes("skip: 'Skip to Power rankings content'"));
});
check('routes: #seeding and #impact are preview views with their PAGE entries; L and Home point inside the preview', () => {
  assert.ok(/\bseeding: 'seeding'/.test(js) && /\bimpact: 'impact'/.test(js), 'ROUTES');
  assert.ok(js.includes("seeding: { title: 'Seeding · FFFL Scenario Lab', skip: 'Skip to Seeding content', target: 'trends-page' }"), 'PAGE seeding');
  assert.ok(js.includes("impact: { title: 'Live impact · FFFL Scenario Lab', skip: 'Skip to Live impact content', target: 'ported-page', label: 'Live impact content' }"), 'PAGE impact');
  assert.ok(js.includes("seeding: 'index.html#seeding'") && js.includes("impact: 'index.html#impact'"), 'L targets');
  assert.ok(!js.includes("seeding: 'classic.html#seeding'") && !js.includes("impact: 'classic.html#impact'"), 'old L targets');
  assert.ok(js.includes("a('Seeding', L.seeding, 'button')"), 'Home Seed outlook uses L.seeding');
});
check('Seeding is a mode switch of the mounted tracker: setMode(seeding|trends) then activate, after the page is un-hidden', () => {
  assert.ok(js.includes("globalThis.FFFL_ODDS_TRACKER.setMode(v === 'seeding' ? 'seeding' : 'trends');"), 'setMode');
  const iShow = js.indexOf('function showView(v)'), iUnhide = js.indexOf("$('trends-page').classList.toggle('hidden', !onTrends);", iShow), iMode = js.indexOf('.setMode(v ===', iShow), iAct = js.indexOf('.activate();', iMode);
  assert.ok(iShow > 0 && iUnhide > iShow && iMode > iUnhide && iAct > iMode, 'order: un-hide, setMode, activate');
  assert.ok(js.includes("var onTrends = v === 'trends' || v === 'seeding'") || js.includes("onTrends = v === 'trends' || v === 'seeding'"), 'seeding shows the Trends page');
  assert.equal((js.match(/\.setMode\(/g) || []).length, 2, 'setMode in showView and when the tracker mounts');
});
check('Expand chart dialog: showView closes an open Trends dialog when entering Seeding, before setMode switches the tracker', () => {
  const body = js.slice(js.indexOf('function showView(v) {'), js.indexOf('function wireViews('));
  assert.ok(body.startsWith('function showView(v) {'), 'showView body found');
  const iClose = body.indexOf("if (!onTrends || v === 'seeding') closeTrendsDialog();"), iMode = body.indexOf("setMode(v === 'seeding' ? 'seeding' : 'trends')");
  assert.ok(iClose >= 0, 'the close call covers Seeding as well as every view that is not Trends');
  assert.ok(iMode >= 0, 'setMode call found');
  assert.ok(iClose < iMode, 'the dialog is closed before setMode renders into the surface');
});
check('Trends page has no original-app link (FFFL-UI10b: no trends-link, no showView fragment line); no Back to Home; the old Seeding & team outlooks link is gone', () => {
  const tr = html.slice(html.indexOf('<section id="trends-page"'), html.indexOf('</section>', html.indexOf('<section id="trends-page"')));
  assert.ok(tr.length > 100, 'trends page section found');
  assert.ok(!tr.includes('trends-link') && !tr.includes('classic.html'), 'no trends-link element');
  assert.equal((tr.match(/class="orig-link"/g) || []).length, 0, 'no orig-link');
  assert.ok(!js.includes('trends-link'), 'showView sets no link fragment');
  assert.ok(!tr.includes('Back to Home') && !tr.includes('in the original app'), 'the old link pair is gone');
  assert.ok(!html.includes('Seeding &amp; team outlooks in the original app'), 'old link text');
  assert.ok(!tr.includes('subnav'), 'the sub-navigation is not inside the page section');
});
check('Live impact page: h1, no "View in original app" link (FFFL-UI10b; UI2: no Back to Home) and the container, inside #ported-page', () => {
  assert.ok(html.includes('<div id="page-impact" class="ported-view hidden">'));
  assert.ok(html.includes('<h1 class="pv-title">Live impact</h1>'));
  assert.ok(!html.includes('href="classic.html#impact"'), 'no original-app link');
  const page = html.slice(html.indexOf('<div id="page-impact"'), html.indexOf('<div id="impact"'));
  assert.ok(!page.includes('Back to Home') && !page.includes('in the original app'), 'the old link pair is gone');
  assert.ok(html.includes('<div id="impact" class="ported-body view">'));
  assert.ok(html.indexOf('id="page-impact"') > html.indexOf('<section id="ported-page"') && html.indexOf('id="page-impact"') < html.indexOf('<section id="fo-page"'), 'inside #ported-page');
  assert.ok(js.includes("var IMPACT = ['impact']") || /var IMPACT = \[/.test(js), 'impact list');
});
check('Playoffs sub-navigation: one element, five in-preview links with data-view (FFFL-PS3: Post-season first), visible on all five Playoffs views, outside both pages', () => {
  assert.equal((html.match(/id="playoffs-subnav"/g) || []).length, 1, 'exactly one element with the id');
  const start = html.indexOf('<nav id="playoffs-subnav"'), po = html.slice(start, html.indexOf('</nav>', start));
  assert.ok(/class="[^"]*\bteams-subnav\b/.test(po.split('>')[0]), 'keeps teams-subnav for the aria-current loop');
  for (const [id, label] of [['postseason', 'Post-season'], ['overview', 'Playoff picture'], ['trends', 'Playoff Trends'], ['seeding', 'Seeding'], ['impact', 'Live impact']]) {
    assert.ok(po.includes(`data-view="${id}" href="index.html#${id}">${label}</a>`), id);
  }
  assert.ok(!po.includes('classic.html'), 'no link to the original');
  assert.equal((po.match(/<a /g) || []).length, 5);
  assert.ok(start > html.indexOf('id="home-view"') && start < html.indexOf('<section id="trends-page"') && start < html.indexOf('<section id="ported-page"'), 'before both pages');
  assert.ok(js.includes("$('playoffs-subnav').classList.toggle('hidden', !(v === 'overview' || v === 'trends' || v === 'seeding' || v === 'impact' || v === 'postseason'));"), 'visibility line');
  assert.ok(!js.includes("classList.toggle('hidden', v !== 'overview')"), 'the old visibility line is gone');
});
check('script order and mounts: scenario < league < managers < impact < metric-help < preview; mountImpact after mountManagers in both paths', () => {
  const at = f => html.indexOf('<script src="' + f + '">');
  const o = ['hybrid-scenario.js', 'hybrid-league.js', 'hybrid-managers.js', 'hybrid-impact.js', 'metric-help.js', 'hybrid-preview.js'].map(at);
  assert.ok(o[0] > 0 && o.every((x, i) => i === 0 || x > o[i - 1]), 'script order ' + o);
  assert.equal((js.match(/mountImpact\(\)/g) || []).length, 3, 'definition and the two mount paths');
  assert.ok(js.includes('mountManagers();\n      mountImpact();') || js.indexOf('mountManagers();') < js.indexOf('mountImpact();'), 'after mountManagers');
  assert.ok(js.includes('impact.open()'), 'entry opens the view');
  assert.ok(js.includes('FFFL_HYBRID_IMPACT'), 'mounts the module');
});
check('storage: hybrid-preview.js keeps its two keys and no new field; the only addition is the UI4a table key family (fffl-table-v1:)', () => {
  assert.equal((js.match(/localStorage\.setItem/g) || []).length, 3, 'the two existing writes plus the UI4a table write (tableSave)');
  assert.equal((js.match(/'fffl-/g) || []).length, 3, 'two quoted fffl- keys plus the UI4a fffl-table-v1: prefix');
  const keys = new Set([...js.matchAll(/'(fffl-[a-z0-9-]+)'/g)].map(x => x[1]));
  assert.deepStrictEqual([...keys].sort(), ['fffl-hybrid-preview-v1', 'fffl-portal-v1']);
});
check('CSS: the Live impact rules are scoped to #page-impact (or im-table) and add no rule for Home or Front Office', () => {
  const iMark = css.indexOf('FFFL-03c');
  assert.ok(iMark > 0, 'a FFFL-03c block exists');
  const block = css.slice(css.indexOf('*/', iMark) + 2, css.lastIndexOf('/*', css.indexOf('FFFL-UI7b')));   // the rules after the block's own comment, up to where the UI7b block starts
  assert.ok(block.length > 60, 'the block has rules');
  const rules = [...block.matchAll(/(?:^|\})\s*([^{}@]+)\{/g)].map(x => x[1].trim()).filter(Boolean);
  assert.ok(rules.length > 0);
  for (const r of rules) for (const sel of r.split(',')) assert.ok(/#page-impact|\.im-table/.test(sel), 'scoped: ' + sel.trim());
});

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) { console.log('FAILED'); process.exitCode = 1; } else console.log('ALL PASS');
