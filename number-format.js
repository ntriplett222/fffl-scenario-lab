/* FFFL-UI8c · The number rules of the hybrid pages, in one place. A plain script: it defines globalThis.FFFL_FORMAT (a frozen object of pure functions).
   No DOM, no storage, no network; it needs no other file. The hybrid modules call it; the shared Front Office files call it only when it is present.

   R1 percentages: pct() takes a percentage in 0-100 (negative inputs are out of scope); 1 decimal ("52.6%"). Exactly 0 and exactly 100 are bare ("0%", "100%"). A value that is not 0 or 100 but whose 1-decimal text is
      0.0 or 100.0 shows "<0.1%" or ">99.9%". Missing or not a number: "—".
   R2 scores and points: always 1 decimal ("66.0", "66.5"); "—" when missing.
   R3 grades: the letter and the score to 1 decimal ("B+ 86.0").
   R4 negatives: the real minus sign U+2212 on every negative number and signed difference. The sign comes from the ROUNDED text, so -0.04 and 0.04
      both show "0.0" (no sign). Positives keep "+" only where a function is signed (signed, pp).
   R5 records: an en dash ("6–7", "6–7–1" with ties).
   R6 out of the playoffs: "8th · Out"; a seed in the field keeps "#3".
   R7 SIMULATED chances: chance(x, runs), never pct(). Two standard errors (2 SE) of x over its own runs decide. From 1% to 99% inclusive: a whole percent when 2 SE <= 1 point, otherwise
      "52% ± 2" (2 SE rounded up to a whole point). Below 1% or above 99%: one decimal (pct(), with its "<0.1%" and ">99.9%") when 2 SE <= 0.2 points, otherwise "<1%" or ">99%". Exactly 0 and
      100 are bare; missing, or no runs, is "—".
   R8 a difference of two simulated chances from separate runs: gap(), whole points, "12 ± 2 pp" when 2 SE of the difference > 1 point. withinNoise() is true for a change smaller than that 2 SE;
      an exact zero is not. simLine() is the one line under an odds table.
   Not covered here: expected seed, counts, weeks, years, ranks, money, and numbers inside data text or form inputs. */
(function (root) {
  'use strict';

  var MINUS = '−', DASH = '—', EN = '–';

  // A number, or NaN for null, undefined, an empty string and anything that is not finite.
  function num(x) {
    var v = typeof x === 'number' ? x : (x == null || x === '' ? NaN : Number(x));
    return isFinite(v) ? v : NaN;
  }

  // The hyphen-minus that starts a number (before a digit, not after a letter or a digit) becomes U+2212. Records and ranges ("6-7") are left alone.
  function minus(str) { return String(str).replace(/(^|[^0-9A-Za-z])-(?=\d)/g, '$1' + MINUS); }

  // v rounded to `digits` decimals as text, in the JavaScript toFixed way, with no negative zero: "-0.0" is "0.0". The sign is kept as a hyphen-minus.
  function fixed(v, digits) {
    var t = v.toFixed(digits);
    return Number(t) === 0 ? t.replace('-', '') : t;
  }

  // R1
  function pct(x) {
    var v = num(x), t;
    if (v !== v) return DASH;
    if (v === 0) return '0%';
    if (v === 100) return '100%';
    t = v.toFixed(1);
    if (Number(t) === 0) return '<0.1%';
    if (t === '100.0') return '>99.9%';
    return minus(t) + '%';
  }

  // Float noise only: 2 SE of exactly 1 point (or 0.2) must count as "at most".
  var EPS = 1e-9;
  // Two standard errors, in points, of a chance x (0-100) over n runs (the same formula as FFFL.standardError in engine.js).
  function twoSE(x, n) { return 200 * Math.sqrt(x / 100 * (1 - x / 100) / n); }
  // Two standard errors of the difference of two chances from independent runs; NaN when a chance or its runs are missing.
  function diffSE(x, nx, y, ny) {
    var a = num(x), b = num(y);
    return a === a && b === b && nx > 0 && ny > 0 ? Math.sqrt(Math.pow(twoSE(a, nx), 2) + Math.pow(twoSE(b, ny), 2)) : NaN;
  }

  // R7
  function chance(x, runs) {
    var v = num(x), two, t;
    if (v !== v) return DASH;
    if (v === 0 || v === 100) return pct(v);
    if (!(runs > 0)) return DASH;
    two = twoSE(v, runs);
    if (v < 1 || v > 99) return two <= 0.2 + EPS ? pct(v) : v < 1 ? '<1%' : '>99%';
    t = Math.round(v) + '%';
    return two <= 1 + EPS ? t : t + ' ± ' + Math.ceil(two - EPS);
  }

  // R8: d is the difference to show (x - y, y - x or its size).
  function gap(d, x, nx, y, ny) {
    var v = num(d), two = diffSE(x, nx, y, ny);
    if (v !== v || two !== two) return DASH;
    return score(v, 0) + (two <= 1 + EPS ? '' : ' ± ' + Math.ceil(two - EPS)) + ' pp';
  }

  function withinNoise(x, nx, y, ny) {
    var two = diffSE(x, nx, y, ny), d = Math.abs(num(x) - num(y));
    return two === two && d > EPS && d < two;
  }

  // The seed of a stored poll. Polls do not record one, but scripts/espn-publish.mjs calls forecast() with no seed for its "poll" and "final" rows, so theirs is the engine's default for
  // the poll's week. Any other kind of row: null.
  function pollSeed(week, kind) { return (kind === 'poll' || kind === 'final') && Number.isInteger(week) ? 20261202 + week : null; }

  // An error limit as printed: rounded UP to one decimal, so it is never understated (0.707 reads "0.8").
  function limit(points) { var v = num(points); return v !== v ? DASH : (Math.ceil(v * 10 - 1e-6) / 10).toFixed(1); }

  // "Simulation: 20,000 runs · seed 20261214 · error up to ±0.8 points (two standard errors)." stored: the seed is derived for a published poll, not read from it.
  // final: the regular season is over (nothing left to simulate), which only the caller can know; odds that merely all came out 0 or 100 are not final.
  function simLine(runs, seed, stored, final) {
    if (final) return 'Results are final: the regular season is over, so there is no simulation error.';
    if (!(runs > 0)) return '';
    var s = seed == null ? 'seed not recorded' : 'seed ' + seed + (stored ? ' (the publish script’s default for that week; polls do not store it)' : '');
    return 'Simulation: ' + Number(runs).toLocaleString('en-US') + ' runs · ' + s + ' · error up to ±' + limit(twoSE(50, runs)) + ' points (two standard errors).';
  }

  // R2 (digits: 1 by default; 2 for the few values that keep two decimals) with R4
  function score(x, digits) {
    var v = num(x);
    return v !== v ? DASH : minus(fixed(v, digits == null ? 1 : digits));
  }

  // R4: "+" for a positive, the minus sign for a negative, no sign when the rounded text is zero. "+1.5", "−1.5", "0.0".
  function signed(x, digits) {
    var v = num(x), t;
    if (v !== v) return DASH;
    t = fixed(v, digits == null ? 1 : digits);
    return Number(t) === 0 ? t : t.charAt(0) === '-' ? MINUS + t.slice(1) : '+' + t;
  }

  // A difference in percentage points: "+10.0 pp", "−5.0 pp", "0.0 pp".
  function pp(x) {
    var s = signed(x, 1);
    return s === DASH ? s : s + ' pp';
  }

  // R3: "B+ 86.0". A missing score gives the letter alone; a missing letter gives the score alone; both missing gives "—".
  function grade(letter, sc) {
    var l = letter == null ? '' : String(letter), v = num(sc);
    if (v !== v) return l || DASH;
    return l ? l + ' ' + score(v, 1) : score(v, 1);
  }

  // R5
  function record(w, l, t) { return w + EN + l + (t ? EN + t : ''); }

  // 8th, 9th, 11th, 12th, 13th, 21st, 22nd
  function ordinal(n) {
    var a = Math.abs(n), r = a % 100, s = r >= 11 && r <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][a % 10] || 'th';
    return n + s;
  }

  // R6: a seed in the field is "#3" (inField true); out of the field it is "8th · Out".
  function seed(n, inField) {
    var v = num(n);
    if (v !== v) return DASH;
    return inField ? '#' + v : ordinal(v) + ' · Out';
  }

  root.FFFL_FORMAT = Object.freeze({ minus: minus, pct: pct, pp: pp, score: score, signed: signed, grade: grade, record: record, seed: seed,
    chance: chance, gap: gap, withinNoise: withinNoise, pollSeed: pollSeed, simLine: simLine, limit: limit,
    twoSE: twoSE, diffSE: diffSE });
})(globalThis);
