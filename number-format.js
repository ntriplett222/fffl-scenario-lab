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

  root.FFFL_FORMAT = Object.freeze({ minus: minus, pct: pct, pp: pp, score: score, signed: signed, grade: grade, record: record, seed: seed });
})(globalThis);
