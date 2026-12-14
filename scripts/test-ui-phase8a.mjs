// FFFL-UI8a host test: UI handoff Phase 8, part a (design tokens in hybrid-preview.css, no visual change).
//   1 resolving the tokens leaves no var(--ds- in the text (the old byte-for-byte sha256 pin of 8a is retired by UI8b 5);
//   2 the token block: first in the file, one heading, one :root rule, every token defined once, names, literal values, each token used, every --ds- name in use defined;
//   3 coverage of design 2, re-implemented here (not the Python tool): outside the exclusions no colour, font-size length (direct arguments of clamp/min/max included),
//     non-zero radius or positive margin/padding/gap length is literal; the excluded kinds (colours in ::backdrop rules included: they stay literal by the user's decision,
//     the one ::backdrop rule holds #02090dd9) are counted and printed; the analyser itself runs on crafted CSS;
//   4 resolveTokens (scripts/css-tokens.mjs) on crafted input;
//   5 the 20 tests (the 18 existing ones, test-ui-phase8b.mjs and test-ui-phase8c.mjs) that read hybrid-preview.css now read it through resolveTokens (their source text is scanned).
// Run from app/:  node scripts/test-ui-phase8a.mjs
// Node built-ins only (plus ./css-tokens.mjs). One PASS line per check; exit code 1 on any failure. What needs a browser (identical computed styles) is left to the operator (N5).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { resolveTokens } from './css-tokens.mjs';

const app = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = f => fs.readFileSync(path.join(app, f), 'utf8');
const sha256 = s => crypto.createHash('sha256').update(s, 'utf8').digest('hex');
const count = (s, sub) => s.split(sub).length - 1;
// check() prints only the first line of a failure message, so messages are one line and carry the actual value: show() is JSON on one line, cut at n characters.
const show = (v, n = 400) => { const s = String(JSON.stringify(v)); return s.length > n ? s.slice(0, n) + '...' : s; };
const eq = (actual, expected, what) => assert.equal(actual, expected, what + ': got ' + show(actual) + ', expected ' + show(expected));
const same = (actual, expected, what) => assert.deepEqual(actual, expected, what + ': got ' + show(actual) + ', expected ' + show(expected));
const outcome = fn => { try { return 'returned ' + show(fn()); } catch (e) { return 'threw ' + show(String(e && e.message)); } };   // what a call did, for the message of an assert.throws

let failed = 0, passed = 0;
function check(name, fn) {
  try { fn(); passed++; console.log('PASS ' + name); }
  catch (e) { failed++; console.log('FAIL ' + name + ': ' + (e && e.message ? e.message.split('\n')[0] : e)); }
}

const HEAD = '/* ===== FFFL-UI8a · design tokens ===== */';
const OPEN = HEAD + '\n:root{\n';
const NAME_RE = /^--ds-(color|fs|space|radius)-[a-z0-9-]+$/;
const LENGTH_VALUE = /^(?:\d+\.?\d*|\.\d+)(?:px|rem|em)$/;
const COLOUR_VALUE = /^(?:#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})|(?:rgb|hsl)a?\([^()]*\))$/i;

const RAW = read('hybrid-preview.css');   // the file as published, tokens included: this test reads it raw on purpose

// ---------------------------------------------------------------- the token block (written here, not by the tool that made it)
function splitBlock(raw) {
  assert.ok(raw.startsWith(OPEN), 'the file starts with the heading line and the :root rule: it starts with ' + show(raw.slice(0, OPEN.length + 20)));
  const close = raw.indexOf('}');
  assert.ok(close > OPEN.length && raw.slice(close - 1, close + 2) === '\n}\n', 'the :root rule closes with a line of its own: first } at ' + close + ', text around it ' + show(raw.slice(close - 1, close + 2)));
  const lines = raw.slice(OPEN.length, close - 1).split('\n');   // one line per token, without the last line break
  const tokens = new Map(), duplicates = [];
  for (const line of lines) {
    const m = /^ {2}(--[A-Za-z0-9_-]+):([^;]*);$/.exec(line);
    assert.ok(m, 'a token line is two spaces, --name, a colon, the value and a semicolon: ' + show(line));
    if (tokens.has(m[1])) duplicates.push(m[1]);
    tokens.set(m[1], m[2]);
  }
  return { block: raw.slice(0, close + 2), lines, tokens, duplicates, rest: raw.slice(close + 2) };
}
let blockCache = null;
const theBlock = () => blockCache || (blockCache = splitBlock(RAW));

// ---------------------------------------------------------------- coverage of design 2 (an independent analyser)
const NUL = '\u0000';
const NUL_RE = /\u0000/g;
const COLOUR = /#[0-9a-f]{3,8}(?![0-9a-z_-])|(?<![\w-])(?:rgba?|hsla?)\(/gi;
const LEN_IN = /(?<![\w.#])(\d+\.?\d*|\.\d+)([A-Za-z]+|%)/g;
const FS_LEN = /(?<![\w.#-])(\d+\.?\d*|\.\d+)([A-Za-z]+|%)/g;
const LEN_FULL = /^(\d+\.?\d*|\.\d+)([A-Za-z]+|%)?$/;
const SPACE_PROP = /^(?:(?:margin|padding)(?:-[a-z-]+)?|gap|row-gap|column-gap)$/;
const RADIUS_PROP = /^(?:-[a-z]+-)?border(?:-(?:top|bottom|start|end)-(?:left|right|start|end))?-radius$/;
const FS_DIRECT = ['clamp', 'min', 'max'];
const countColours = s => (s.match(COLOUR) || []).length;

// The text with every comment, string and url(...) replaced by NUL characters of the same length; the atoms are kept for counting.
function maskAtoms(text) {
  const n = text.length, out = [], atoms = [];
  let i = 0;
  while (i < n) {
    let end = -1, kind = null;
    if (text.startsWith('/*', i)) {
      const j = text.indexOf('*/', i + 2);
      assert.ok(j >= 0, 'a comment is closed: the one at offset ' + i + ' is not');
      end = j + 2; kind = 'comment';
    } else if (text[i] === '"' || text[i] === "'") {
      let j = i + 1;
      while (j < n && text[j] !== text[i]) j += text[j] === '\\' ? 2 : 1;
      assert.ok(j < n, 'a string is closed: the one at offset ' + i + ' is not');
      end = j + 1; kind = 'string';
    } else if (text.slice(i, i + 4).toLowerCase() === 'url(' && (i === 0 || !/[A-Za-z0-9_-]/.test(text[i - 1]))) {
      let j = i + 4;
      while (j < n && /\s/.test(text[j])) j++;
      if (text[j] === '"' || text[j] === "'") {
        const q = text[j];
        j++;
        while (j < n && text[j] !== q) j += text[j] === '\\' ? 2 : 1;
        j++;
      }
      j = text.indexOf(')', j);
      assert.ok(j >= 0, 'a url( is closed: the one at offset ' + i + ' is not');
      end = j + 1; kind = 'url';
    }
    if (kind) {
      atoms.push({ kind, text: text.slice(i, end) });
      out.push(NUL.repeat(end - i));
      i = end;
    } else {
      out.push(text[i]);
      i++;
    }
  }
  return { masked: out.join(''), atoms };
}

// Pieces of a value split at top-level spaces, commas, slashes and '!'; a function call is one piece.
function topLevelTokens(val) {
  const out = [];
  let depth = 0, cur = '';
  for (const ch of val) {
    if (depth === 0 && (/\s/.test(ch) || ',/!'.includes(ch))) {
      if (cur) out.push(cur);
      cur = '';
      continue;
    }
    cur += ch;
    if (ch === '(') depth++;
    else if (ch === ')' && depth > 0) depth--;
  }
  if (cur) out.push(cur);
  return out;
}

// The names of the function calls that are still open at p[pos], outermost first ('' for a bare parenthesis).
function callsBefore(p, pos) {
  const stack = [];
  for (let i = 0; i < pos; i++) {
    if (p[i] === '(') {
      let j = i;
      while (j > 0 && /[A-Za-z0-9_-]/.test(p[j - 1])) j--;
      stack.push(p.slice(j, i).toLowerCase());
    } else if (p[i] === ')' && stack.length) stack.pop();
  }
  return stack;
}

function analyse(prop, val, lit, bump, backdrop = false) {
  // a colour in a rule whose selector contains ::backdrop stays literal by the user's decision (::backdrop inherits custom properties only in newer engines): counted as an exclusion
  if (backdrop) bump('colours in ::backdrop rules (kept literal)', countColours(val));
  else lit.colours += countColours(val);
  bump('color-mix() with only var() colours (kept)', (val.match(/color-mix\(/g) || []).length);
  let category;
  if (prop === 'font-size' || prop === 'font') category = 'font-size';
  else if (RADIUS_PROP.test(prop)) category = 'radius';
  else if (SPACE_PROP.test(prop)) category = 'spacing';
  else return;
  let sizeSeen = false;
  for (const p of topLevelTokens(val)) {
    if (p.includes('(')) {
      const fn = p.slice(0, p.indexOf('(')).toLowerCase();
      if (fn === 'var' && p.startsWith('var(--ds-')) {   // a converted value
        if (prop === 'font') sizeSeen = true;
        continue;
      }
      if (prop === 'font-size') {
        // a px/rem/em length that is a direct argument of clamp()/min()/max() must be a token; the rest (inside calc(), vw, %) is excluded and counted
        for (const g of p.matchAll(FS_LEN)) {
          if (parseFloat(g[1]) === 0) continue;
          const calls = callsBefore(p, g.index);
          if (calls.length && calls.every(c => FS_DIRECT.includes(c))) {
            if (/^(?:px|rem|em)$/i.test(g[2])) lit['font-size']++;
            else bump('font-size viewport/% lengths directly in ' + calls[calls.length - 1] + '() (kept literal)');
          } else {
            bump('font-size lengths inside ' + (calls.length ? calls[calls.length - 1] : fn) + '()');
          }
        }
        continue;
      }
      const n = [...p.matchAll(LEN_IN)].filter(g => parseFloat(g[1]) !== 0).length;
      if (n) bump(category + ' lengths inside ' + fn + '()', n);
      if (prop === 'font' && !sizeSeen && fn !== 'var') sizeSeen = true;
      continue;
    }
    const m = LEN_FULL.exec(p);
    if (!m) {
      if ('+-'.includes(p[0]) && LEN_FULL.test(p.slice(1))) bump(category + ': signed length kept literal');
      else if (prop !== 'font') bump(category + ': keyword kept literal (auto, inherit, ...)');
      continue;
    }
    const num = parseFloat(m[1]), unit = m[2];
    if (prop === 'font') {
      if (sizeSeen || !unit) continue;   // the weight, or the line height after the size
      sizeSeen = true;
    }
    if (num === 0) bump(category + ': zero kept literal');
    else if (!unit) bump(category + ': unitless number kept literal');
    else lit[category]++;
  }
  if (prop === 'font' && !sizeSeen) bump('font shorthand without a length size (font:inherit)');
}

// text = the stylesheet after the token block. Returns what is still literal (must be 0) and what the exclusions hold.
function computeCoverage(text) {
  const lit = { colours: 0, 'font-size': 0, radius: 0, spacing: 0 };
  const exc = {};
  const bump = (k, n = 1) => { exc[k] = (exc[k] || 0) + n; };
  const { masked, atoms } = maskAtoms(text);
  for (const a of atoms) {
    if (a.kind === 'comment') bump('colours in comments', countColours(a.text));
    else if (a.kind === 'string') bump('colours in strings', countColours(a.text));
    else bump('colours in url()/data URIs', countColours(a.text));
  }
  bump('comments', atoms.filter(a => a.kind === 'comment').length);
  bump('url() values', atoms.filter(a => a.kind === 'url').length);

  const stack = [];   // one entry per open block: root = inside the existing :root rule, backdrop = inside a rule whose selector contains ::backdrop
  let start = 0, depth = 0;
  for (let i = 0; i < masked.length; i++) {
    const ch = masked[i];
    if (ch === '(' || ch === '[') depth++;
    else if (ch === ')' || ch === ']') depth--;
    else if (depth === 0 && (ch === '{' || ch === '}' || ch === ';')) {
      const piece = masked.slice(start, i);
      if (ch === '{') {
        const head = piece.replace(NUL_RE, '').replace(/\s+/g, ' ').trim();
        if (/^@(?:media|supports)\b/i.test(head)) {
          bump('@media/@supports conditions');
          bump('colours in @media/@supports conditions', countColours(head));
          bump('lengths in @media/@supports conditions', (head.match(LEN_IN) || []).length);
        }
        const isRoot = head === ':root' && text.slice(0, i).split('\n').length - 1 === 2;   // the existing :root rule is on line 3 of the old file
        const outer = stack.length > 0 ? stack[stack.length - 1] : { root: false, backdrop: false };
        stack.push({ root: isRoot || outer.root, backdrop: head.includes('::backdrop') || outer.backdrop });
      } else if (piece.replace(NUL_RE, '').trim()) {
        const colon = piece.indexOf(':');
        if (colon >= 0 && stack.length) {
          const prop = piece.slice(0, colon).replace(NUL_RE, '').trim().toLowerCase();
          const val = piece.slice(colon + 1);
          const inner = stack[stack.length - 1];
          if (inner.root) bump('colours in the existing :root', countColours(val));
          else analyse(prop, val, lit, bump, inner.backdrop);
        }
      }
      if (ch === '}' && stack.length) stack.pop();
      start = i + 1;
    }
  }
  return { lit, exc };
}
let coverageCache = null;
const coverage = () => coverageCache || (coverageCache = computeCoverage(theBlock().rest));

// ================================================================ 1 the textual proof
check('resolveTokens(hybrid-preview.css) leaves no var(--ds-: the file on disk has tokens, the resolved text has none (UI8b 5: the d670c50d pin is retired)', () => {
  assert.ok(RAW.includes('var(--ds-'), 'the file on disk uses the tokens: its sha256 is ' + sha256(RAW));
  const resolved = resolveTokens(RAW);
  assert.ok(!resolved.includes('var(--ds-'), 'no var(--ds- is left after resolving: first at offset ' + resolved.indexOf('var(--ds-') + ', ' + resolved.length + ' characters');
  assert.ok(!resolved.includes('--ds-'), 'no --ds- text is left: first at offset ' + resolved.indexOf('--ds-'));
  assert.ok(!resolved.includes('FFFL-UI8a'), 'the block heading is gone: FFFL-UI8a first at offset ' + resolved.indexOf('FFFL-UI8a'));
});

// ================================================================ 2 the token block
check('the token block is first: the file starts with the exact heading line, followed by one :root rule', () => {
  assert.ok(RAW.startsWith(HEAD + '\n'), 'heading first: the file starts with ' + show(RAW.slice(0, HEAD.length + 1)));
  assert.ok(RAW.startsWith(OPEN), ':root{ right after the heading: the file starts with ' + show(RAW.slice(0, OPEN.length)));
  eq(count(RAW, HEAD), 1, 'FFFL-UI8a heading lines in the file');
  const b = theBlock();
  eq(count(b.block, ':root'), 1, ':root rules in the block');
  eq(count(b.block, '{'), 1, 'opening braces in the block');
  eq(count(b.block, '}'), 1, 'closing braces in the block');
  assert.ok(b.rest.length > 0, 'the old file follows the block: ' + b.rest.length + ' characters after it');
});
check('every token is defined once, the block holds nothing but --ds- token lines, and there are tokens of all four kinds', () => {
  const b = theBlock();
  same(b.duplicates, [], 'names defined twice');
  eq(b.tokens.size, b.lines.length, 'tokens versus lines in the block (one token per line)');
  for (const name of b.tokens.keys()) assert.ok(name.startsWith('--ds-'), 'only --ds- names: ' + name);
  for (const kind of ['color', 'fs', 'space', 'radius']) {
    assert.ok([...b.tokens.keys()].some(n => n.startsWith('--ds-' + kind + '-')), 'a --ds-' + kind + '- token exists: none of the ' + b.tokens.size + ' tokens starts with it');
  }
});
check('token names match --ds-(color|fs|space|radius)-<lowercase words and digits>', () => {
  for (const name of theBlock().tokens.keys()) assert.ok(NAME_RE.test(name), 'bad token name: ' + name);
});
check('colour names say what the colour is for: they contain a letter word and never spell the hex digits', () => {
  let n = 0;
  for (const [name, value] of theBlock().tokens) {
    if (!name.startsWith('--ds-color-')) continue;
    n++;
    const role = name.slice('--ds-color-'.length);
    assert.ok(/[a-z]{3,}/.test(role), 'a colour name has a letter word: ' + name);
    assert.ok(!/^[0-9a-f]{3,8}$/.test(role), 'a colour name is not a bare hex string: ' + name);
    if (value.startsWith('#')) assert.ok(!role.includes(value.slice(1).toLowerCase()), 'the name does not spell its hex digits: ' + name);
  }
  assert.ok(n > 0, 'colour tokens were checked: ' + n);
});
check('token values are literals of their kind: no var(), colours are hex/rgb/hsl, lengths are positive px/rem/em (or 50% for the round radius)', () => {
  for (const [name, value] of theBlock().tokens) {
    assert.ok(!value.includes('var('), 'no var() in a token value: ' + name + ':' + value);
    eq(value, value.trim(), 'no stray space in the value of ' + name);
    if (name.startsWith('--ds-color-')) assert.ok(COLOUR_VALUE.test(value), 'colour literal: ' + name + ':' + value);
    else if (name === '--ds-radius-round') eq(value, '50%', 'value of ' + name);
    else {
      assert.ok(LENGTH_VALUE.test(value), 'length literal: ' + name + ':' + value);
      assert.ok(parseFloat(value) > 0, 'a positive length: ' + name + ':' + value);
    }
  }
});
check('each token is used at least once outside the block, and every --ds- name in use is defined', () => {
  const b = theBlock();
  for (const name of b.tokens.keys()) assert.ok(count(b.rest, 'var(' + name + ')') >= 1, 'defined but never used: ' + name);
  const uses = [...b.rest.matchAll(/var\((--ds-[A-Za-z0-9_-]+)\)/g)].map(m => m[1]);
  assert.ok(uses.length >= b.tokens.size, 'at least one use per token: ' + uses.length + ' uses of ' + b.tokens.size + ' tokens');
  for (const name of uses) assert.ok(b.tokens.has(name), 'used but not defined: ' + name);
  eq(count(b.rest, '--ds-'), uses.length, '--ds- texts outside the block versus var(--ds-name) uses (every --ds- text is a use)');
});

// ================================================================ 3 coverage of design 2
check('coverage: no hex, rgb() or hsl() colour is left outside the exclusions (comments, strings, url(), @media conditions, the existing :root, the block)', () => {
  eq(coverage().lit.colours, 0, 'literal colours left (counts ' + show(coverage().lit) + ')');
});
check('coverage: no font-size length is left literal, also inside the font shorthand and as a direct argument of clamp(), min() or max()', () => {
  eq(coverage().lit['font-size'], 0, 'literal font-size lengths left (counts ' + show(coverage().lit) + ')');
});
check('coverage: no non-zero border-radius length is left literal', () => {
  eq(coverage().lit.radius, 0, 'literal radius lengths left (counts ' + show(coverage().lit) + ')');
});
check('coverage: no positive margin, padding, gap, row-gap or column-gap length is left literal', () => {
  eq(coverage().lit.spacing, 0, 'literal spacing lengths left (counts ' + show(coverage().lit) + ')');
});
check('clamp(), min() and max() font sizes: their px lengths are tokens, the vw parts and everything inside calc() stay literal', () => {
  const rest = theBlock().rest;
  const has = (needle, what) => assert.ok(rest.includes(needle), what + ': this text is not in the stylesheet: ' + show(needle));
  has('h1{font-size:clamp(var(--ds-fs-34),5vw,var(--ds-fs-60))', 'h1');
  has('.lead-card>h1{grid-column:1;font-size:clamp(var(--ds-fs-26),2.6vw,var(--ds-fs-34))', 'lead card h1');
  has('.readout{font-size:clamp(var(--ds-fs-48),6vw,var(--ds-fs-70))', 'readout');
  has('.matchup-head{font-size:clamp(var(--ds-fs-20),2vw,var(--ds-fs-28))', 'matchup head');
  has('font-size:clamp(min(var(--ds-fs-48),calc(6vw / var(--ui-zoom,1))),calc(6vw / var(--ui-zoom,1)),var(--ds-fs-70))', 'the zoom-aware readout: min() argument tokenized, calc() literal');
  assert.ok(count(rest, 'calc(6vw / var(--ui-zoom,1))') >= 2, 'the calc() parts keep their literal 6vw: found ' + count(rest, 'calc(6vw / var(--ui-zoom,1))') + ' of at least 2');
});
check('coverage: every excluded kind is counted and listed', () => {
  const { exc } = coverage();
  const b = theBlock();
  const kinds = { color: 0, fs: 0, space: 0, radius: 0 };
  for (const name of b.tokens.keys()) kinds[NAME_RE.exec(name)[1]]++;
  const all = Object.assign({}, exc, {
    'colours in the new token block': kinds.color, 'fs lengths in the new token block': kinds.fs,
    'space lengths in the new token block': kinds.space, 'radius lengths in the new token block': kinds.radius,
  });
  console.log('     excluded or kept literal (card design item 2), with the number of each; the block holds ' + b.tokens.size + ' tokens:');
  const width = Math.max(...Object.keys(all).map(k => k.length)) + 2;   // one column for every label, always at least two spaces before the count
  for (const k of Object.keys(all).sort()) console.log('       ' + k.padEnd(width) + all[k]);
  for (const k of ['@media/@supports conditions', 'lengths in @media/@supports conditions', 'comments', 'url() values', 'colours in the existing :root',
    'font-size lengths inside calc()', 'spacing: zero kept literal', 'radius: zero kept literal']) {
    assert.ok(all[k] > 0, 'the stylesheet has some of: ' + k + ' (count ' + all[k] + ')');
  }
  eq(all['colours in the existing :root'], 9, 'the nine colours of the old :root rule stay as they are');
  eq(all['colours in the new token block'], kinds.color, 'colours in the block versus colour tokens');
  eq(exc['colours in @media/@supports conditions'], 0, 'a media condition cannot hold a colour');
  eq(all['colours in ::backdrop rules (kept literal)'], 1, 'the one ::backdrop rule keeps its one literal colour');
});
check('the ::backdrop rule keeps its literal colour: exactly one rule with ::backdrop in its selector, holding #02090dd9 and no var(--ds-', () => {
  // ::backdrop inherits custom properties only in newer engines, so a :root token is undefined there in older browsers (user decision 2026-12-13)
  const { masked } = maskAtoms(theBlock().rest);   // comments, strings and url() values are NULs here, so a brace in a comment cannot confuse the rule scan
  const rules = [...masked.matchAll(/([^{}]*)\{([^{}]*)\}/g)]
    .map(m => ({ selector: m[1].replace(NUL_RE, '').replace(/\s+/g, ' ').trim(), declarations: m[2].replace(NUL_RE, '').trim() }))
    .filter(r => r.selector.includes('::backdrop'));
  const found = rules.map(r => r.selector + '{' + r.declarations + '}');
  eq(rules.length, 1, 'rules whose selector contains ::backdrop (found ' + show(found) + ')');
  assert.ok(rules[0].declarations.includes('#02090dd9'), 'the ::backdrop rule holds the literal #02090dd9: ' + show(found[0]));
  assert.ok(!rules[0].declarations.includes('var(--ds-'), 'the ::backdrop rule holds no var(--ds-: ' + show(found[0]));
});
check('the coverage analyser finds literals: crafted CSS with one of each kind', () => {
  const dirty = [
    '.a{color:#fff;background:rgba(1,2,3,.5);font-size:13px;border-radius:5px;margin:4px 0;padding:0 .5rem;gap:2px}',
    '#x .dialog::backdrop{background:#02090dd9}',
    '.dialog::backdrop,.other::backdrop{background:rgba(2,9,13,.85)}',
    'h1{font-size:clamp(34px,5vw,60px)}',
    '.b{font-size:calc(2vw + 3px);margin:calc(4px + 1px) auto;border-radius:0;padding:-3px}',
    '@media(min-width:600px){.c{font:14px/1.2 sans-serif;border-top-left-radius:50%}}',
  ].join('\n');
  const { lit, exc } = computeCoverage(dirty);
  eq(lit.colours, 2, 'literal colours (#fff and rgba() in .a; the two ::backdrop rules are not counted)');
  eq(lit['font-size'], 4, 'literal font-size lengths (13px, 34px, 60px and the 14px of the font shorthand)');
  eq(lit.radius, 2, 'literal radius lengths (5px and 50%)');
  eq(lit.spacing, 3, 'literal spacing lengths (4px, .5rem and 2px)');
  eq(exc['@media/@supports conditions'], 1, '@media conditions');
  eq(exc['lengths in @media/@supports conditions'], 1, 'lengths in @media conditions (600px)');
  eq(exc['font-size lengths inside calc()'], 2, 'font-size lengths inside calc() (2vw and 3px)');
  eq(exc['font-size viewport/% lengths directly in clamp() (kept literal)'], 1, 'viewport lengths directly in clamp() (5vw)');
  eq(exc['spacing lengths inside calc()'], 2, 'spacing lengths inside calc()');
  eq(exc['spacing: signed length kept literal'], 1, 'signed spacing lengths');
  eq(exc['colours in ::backdrop rules (kept literal)'], 2, 'colours in ::backdrop rules (#02090dd9 and rgba(), kept literal, not a problem)');
});
check('the coverage analyser stays at zero on converted CSS, and ignores comments, strings and url() values', () => {
  const clean = [
    '.a{color:var(--ds-color-red);font-size:var(--ds-fs-13);border-radius:var(--ds-radius-5);margin:var(--ds-space-4) 0;padding:var(--ds-space-4) var(--ds-space-8);font:var(--ds-fs-15)/1.5 "S U",serif}',
    'h1{font-size:clamp(var(--ds-fs-34),5vw,var(--ds-fs-60))}',
    '.d{background:url(data:image/png;base64,AAAA#fff);content:"#abc 12px";/* #fff font-size:12px */margin:0}',
    '#trends-view .dialog::backdrop{background:#02090dd9}',
  ].join('\n');
  const { lit, exc } = computeCoverage(clean);
  same(lit, { colours: 0, 'font-size': 0, radius: 0, spacing: 0 }, 'literals left in converted CSS (a literal colour in a ::backdrop rule is the exclusion, not a literal)');
  eq(exc['colours in comments'], 1, 'colours in comments');
  eq(exc['colours in strings'], 1, 'colours in strings');
  eq(exc['colours in url()/data URIs'], 1, 'colours in url()/data URIs');
  eq(exc.comments, 1, 'comments');
  eq(exc['url() values'], 1, 'url() values');
  eq(exc['colours in ::backdrop rules (kept literal)'], 1, 'colours in ::backdrop rules');
});

// ================================================================ 4 resolveTokens on crafted input
const TOKEN_BLOCK = HEAD + '\n:root{\n  --ds-space-4:4px;\n  --ds-color-red:#ffaba2;\n  --ds-fs-1rem:1rem;\n}\n';
check('resolveTokens removes exactly the block: the bytes before and after it are unchanged', () => {
  const pre = '/* pre */\n:root{--gold:#f4cc68}\n', post = '.z{margin:0;color:var(--gold)}\n';
  eq(resolveTokens(pre + TOKEN_BLOCK + post), pre + post, 'a block between two texts');
  eq(resolveTokens(TOKEN_BLOCK + post), post, 'a block at the very start');
  eq(resolveTokens(TOKEN_BLOCK), '', 'a file that is only the block');
});
check('resolveTokens replaces every var(--ds-name) by the value of the block, in every place and for every kind', () => {
  const css = TOKEN_BLOCK + '.a{margin:var(--ds-space-4) var(--ds-space-4)}.b{color:var(--ds-color-red);font-size:var(--ds-fs-1rem)}\n@media(min-width:600px){.c{padding:0 var(--ds-space-4)}}\n';
  const expected = '.a{margin:4px 4px}.b{color:#ffaba2;font-size:1rem}\n@media(min-width:600px){.c{padding:0 4px}}\n';
  const out = resolveTokens(css);
  eq(out, expected, 'the resolved text');
  assert.ok(!out.includes('var(--ds-'), 'no var(--ds- is left: ' + show(out));
});
check('resolveTokens leaves every other var() alone: var(--gold), var(--tx-off,0px), var(--ui-zoom,1) and the like', () => {
  const css = TOKEN_BLOCK + '.a{color:var(--gold);margin:var(--tx-off,0px) var(--ds-space-4);width:calc(6vw / var(--ui-zoom,1));left:var(--team-color)}\n';
  const expected = '.a{color:var(--gold);margin:var(--tx-off,0px) 4px;width:calc(6vw / var(--ui-zoom,1));left:var(--team-color)}\n';
  eq(resolveTokens(css), expected, 'the resolved text, other var() untouched');
});
check('resolveTokens throws on an undefined --ds- token, with or without a block', () => {
  const withBlock = () => resolveTokens(TOKEN_BLOCK + '.a{margin:var(--ds-space-99)}\n');
  const withoutBlock = () => resolveTokens('.a{margin:var(--ds-space-4)}\n');
  assert.throws(withBlock, /undefined token: --ds-space-99/, 'an undefined token with a block must throw "undefined token: --ds-space-99"; the call ' + outcome(withBlock));
  assert.throws(withoutBlock, /undefined token: --ds-space-4/, 'an undefined token without a block must throw "undefined token: --ds-space-4"; the call ' + outcome(withoutBlock));
});
check('resolveTokens throws on a token defined twice', () => {
  const twice = HEAD + '\n:root{\n  --ds-space-4:4px;\n  --ds-space-4:5px;\n}\n.a{margin:var(--ds-space-4)}\n';
  const call = () => resolveTokens(twice);
  assert.throws(call, /token defined twice: --ds-space-4/, 'a token defined twice must throw "token defined twice: --ds-space-4"; the call ' + outcome(call));
});
check('resolveTokens returns input without the block unchanged (empty text, old CSS, other var() uses)', () => {
  for (const css of ['', '\n', '.a{color:var(--gold);margin:var(--tx-off,0px)}\n', ':root{--bg:#0a1b26;--ds-fake:1}\n.a{margin:4px}\n', '/* FFFL-UI8a design tokens */\n.a{margin:4px}\n']) {
    eq(resolveTokens(css), css, 'input without a block ' + show(css));
  }
});
check('resolveTokens handles a block with CRLF line breaks (the line break after the rule goes with it)', () => {
  const crlf = HEAD + '\r\n:root{\r\n  --ds-space-4:4px;\r\n}\r\n';
  eq(resolveTokens(crlf + '.a{margin:var(--ds-space-4)}\r\n'), '.a{margin:4px}\r\n', 'a CRLF block resolved');
});
check('resolveTokens is a pure function: the same input gives the same output twice, and the input string is not changed', () => {
  const css = TOKEN_BLOCK + '.a{margin:var(--ds-space-4)}\n';
  const copy = String(css);
  eq(resolveTokens(css), resolveTokens(css), 'the same crafted input resolved twice');
  eq(css, copy, 'the input string after resolving');
  const first = resolveTokens(RAW), second = resolveTokens(RAW);
  assert.equal(first, second, 'the stylesheet resolved twice gives different text: sha256 ' + sha256(first) + ' and ' + sha256(second));
});

// ================================================================ 5 the existing tests read the stylesheet through resolveTokens
const TESTS = ['test-ui-phase1.mjs', 'test-ui-phase2.mjs', 'test-ui-phase3.mjs', 'test-ui-phase4a.mjs', 'test-ui-phase4b.mjs', 'test-ui-phase5.mjs', 'test-ui-phase6.mjs',
  'test-ui-phase7a.mjs', 'test-ui-phase7b.mjs', 'test-ui-phase7c.mjs', 'test-ui-phase8b.mjs', 'test-ui-phase8c.mjs', 'test-ui-ux1.mjs', 'test-hybrid-data.mjs', 'test-hybrid-theme.mjs', 'test-hybrid-impact.mjs',
  'test-hybrid-switch.mjs', 'test-hybrid-managers.mjs', 'test-hybrid-league.mjs', 'test-hybrid-release.mjs'];
const IMPORT_LINE = "import { resolveTokens } from './css-tokens.mjs';";
const READS = /\b(?:read|readBuf)\(\s*['"]hybrid-preview\.css['"]/g;
const FS_READS = /readFileSync\([^)]*hybrid-preview\.css/g;
const WRAPPED = /\bresolveTokens\(\s*read\(\s*'hybrid-preview\.css'\s*\)\s*\)/g;
check('the 20 listed tests are exactly the test-*.mjs files in scripts/ that read hybrid-preview.css (test-ui-phase8b.mjs added by UI8b 5, test-ui-phase8c.mjs by UI8c 2d)', () => {
  eq(TESTS.length, 20, 'tests listed');
  eq(new Set(TESTS).size, 20,'distinct names in the list (no name twice)');
  const found = fs.readdirSync(path.join(app, 'scripts'))
    .filter(f => /^test-.*\.mjs$/.test(f) && f !== 'test-ui-phase8a.mjs')
    .filter(f => { const s = read('scripts/' + f); return /\b(?:read|readBuf)\(\s*['"]hybrid-preview\.css['"]/.test(s) || /readFileSync\([^)]*hybrid-preview\.css/.test(s); })
    .sort();
  const want = [...TESTS].sort();
  const unexpected = found.filter(f => !want.includes(f)), missing = want.filter(f => !found.includes(f));
  assert.deepEqual(found, want, 'files that read the stylesheet: found ' + found.length + ', expected ' + want.length + '; unexpected ' + show(unexpected) + '; missing ' + show(missing));
});
for (const f of TESTS) {
  check(f + ' imports resolveTokens and reads hybrid-preview.css only through it', () => {
    const src = read('scripts/' + f);
    eq(count(src, IMPORT_LINE), 1, 'import lines in ' + f);
    eq((src.match(READS) || []).length, 1, 'reads of the stylesheet in ' + f);
    eq((src.match(FS_READS) || []).length, 0, 'readFileSync reads of the stylesheet in ' + f);
    eq((src.match(WRAPPED) || []).length, 1, 'reads that are the argument of resolveTokens in ' + f);
    eq(count(src, 'resolveTokens'), 2, 'occurrences of resolveTokens (only the import and that read) in ' + f);
    assert.ok(src.indexOf(IMPORT_LINE) < src.indexOf('resolveTokens(read('), 'imported before it is used: import at ' + src.indexOf(IMPORT_LINE) + ', use at ' + src.indexOf('resolveTokens(read('));
  });
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
