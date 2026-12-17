// FFFL-03f host test: the hybrid preview carries the original's stadium art and logo (as files holding the same bytes since FFFL-UI9b), with the original's body background layers and logo sizes.
// Static checks of style.css, classic.html, hybrid-preview.css, index.html and hybrid-preview.js; nothing here runs the preview's own code.
// Run from app/:  node scripts/test-hybrid-theme.mjs
// Node built-ins only. One PASS line per check; exit code 1 on any failure.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { resolveTokens } from './css-tokens.mjs';

const app = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = f => fs.readFileSync(path.join(app, f), 'utf8');
const sha256 = s => crypto.createHash('sha256').update(s).digest('hex');
const count = (s, needle) => s.split(needle).length - 1;

let failed = 0, passed = 0;
function check(name, fn) {
  try { fn(); passed++; console.log('PASS ' + name); }
  catch (e) { failed++; console.log('FAIL ' + name + ': ' + (e && e.message ? e.message.split('\n')[0] : e)); }
}

const style = read('style.css'), index = read('scripts/fixtures/classic-original.html');   // FFFL-UI10b: classic.html is a redirect now; the fixture holds the original's bytes
const css = resolveTokens(read('hybrid-preview.css')), html = read('index.html');

// ---------------------------------------------------------------- extraction (string search and anchored patterns only)
const ART_OPEN = '--stadium-art:url("';
function stadiumArt(src, label) {
  assert.equal(count(src, ART_OPEN), 1, label + ': exactly one --stadium-art definition');
  const start = src.indexOf(ART_OPEN) + ART_OPEN.length;
  const end = src.indexOf('")', start);
  assert.ok(end > start, label + ': --stadium-art value is closed');
  return src.slice(start, end);
}
function logoImg(src, label) {
  const all = [...src.matchAll(/<img class="stadium-logo" src="([^"]*)" alt="([^"]*)"/g)];
  assert.equal(all.length, 1, label + ': exactly one <img class="stadium-logo">');
  return { src: all[0][1], alt: all[0][2] };
}
function bodyWide(src, label) {
  const all = [...src.matchAll(/(background:linear-gradient\(180deg,#04121c48[^}]*)\}/g)];
  assert.equal(all.length, 1, label + ': exactly one wide-screen body background');
  return all[0][1];
}
function bodyNarrow(src, label) {
  const all = [...src.matchAll(/@media\(max-width:760px\)\{body\{(background:[^}]*)\}/g)];
  assert.equal(all.length, 1, label + ': exactly one 760 px body background');
  return all[0][1];
}
function logoRules(src, label) {
  const all = [...src.matchAll(/(?<!\.score-header )\.stadium-logo\{[^}]*\}/g)].map(m => m[0]);   // the phone-width rules scoped to .score-header have their own check
  assert.equal(all.length, 3, label + ': three .stadium-logo rules');
  return all;
}

const artOrig = stadiumArt(style, 'style.css'), artPrev = stadiumArt(css, 'hybrid-preview.css');
const logoOrig = logoImg(index, 'classic.html'), logoPrev = logoImg(html, 'index.html');
const wideOrig = bodyWide(style, 'style.css'), narrowOrig = bodyNarrow(style, 'style.css');
const rulesOrig = logoRules(style, 'style.css');

// ---------------------------------------------------------------- assets
check('the original sources hold the expected data URIs', () => {
  assert.ok(artOrig.startsWith('data:image/svg+xml;base64,') && artOrig.length > 1000);
  assert.ok(logoOrig.src.startsWith('data:image/webp;base64,') && logoOrig.src.length > 1000);
});
// FFFL-UI9b: the preview now links the art and the logo as files; the files hold the same bytes the original still inlines as base64.
const decoded = uri => Buffer.from(uri.slice(uri.indexOf(',') + 1), 'base64');
const fileBytes = f => fs.readFileSync(path.join(app, f));
check('--stadium-art in hybrid-preview.css links assets/stadium-art.svg, whose bytes are style.css\'s decoded data URI', () => {
  assert.equal(artPrev, 'assets/stadium-art.svg');
  const want = decoded(artOrig), got = fileBytes('assets/stadium-art.svg');
  assert.equal(got.length, want.length);
  assert.equal(sha256(got), sha256(want));
  assert.ok(got.equals(want), 'file bytes differ from the decoded style.css data URI');
});
check('the logo src in index.html links assets/stadium-logo.webp, whose bytes are classic.html\'s decoded data URI', () => {
  assert.equal(logoPrev.src, 'assets/stadium-logo.webp');
  const want = decoded(logoOrig.src), got = fileBytes('assets/stadium-logo.webp');
  assert.equal(got.length, want.length);
  assert.equal(sha256(got), sha256(want));
  assert.ok(got.equals(want), 'file bytes differ from the decoded classic.html data URI');
});
check('the logo alt equals classic.html (em dash and &amp; kept as written)', () => {
  assert.equal(logoOrig.alt, 'FFFL Scenario Lab — Fine &amp; Fit Footballers League');
  assert.equal(logoPrev.alt, logoOrig.alt);
});

// ---------------------------------------------------------------- body background
check('wide-screen body background equals style.css exactly', () => {
  assert.equal(wideOrig, 'background:linear-gradient(180deg,#04121c48,#06151e62 45%,#06151e26),var(--stadium-art) center bottom/cover no-repeat fixed,var(--bg)');
  assert.equal(bodyWide(css, 'hybrid-preview.css'), wideOrig);
  const rule = css.slice(css.indexOf('\nbody{margin:0'), css.indexOf('}', css.indexOf('\nbody{margin:0')));
  assert.ok(rule.includes(wideOrig), 'the declaration is in the base body rule');
});
check('760 px body background equals style.css exactly', () => {
  assert.equal(narrowOrig, 'background:linear-gradient(180deg,#05141ee0,#071d25c9 35%,#07151de6),var(--stadium-art) center top/auto 100vh no-repeat,var(--bg)');
  assert.equal(bodyNarrow(css, 'hybrid-preview.css'), narrowOrig);
});
check('the old pure-CSS body gradient and its fixed attachment are gone', () => {
  assert.equal(css.includes('#0b2a24'), false);
  assert.equal(css.includes('background-attachment'), false);
});

// ---------------------------------------------------------------- logo sizes
check('.stadium-logo size rules equal style.css at the same breakpoints', () => {
  const [base, mid, narrow] = rulesOrig;
  assert.equal(base, '.stadium-logo{display:block;width:clamp(184px,14vw,250px);height:auto;max-height:67px;object-fit:contain;object-position:left center}');
  assert.equal(mid, '.stadium-logo{width:175px;max-height:59px}');
  assert.equal(narrow, '.stadium-logo{width:180px;max-height:57px}');
  assert.deepEqual(logoRules(css, 'hybrid-preview.css'), rulesOrig);
  assert.ok(css.includes('@media(max-width:1199px){' + mid + '}'), '1199 px rule');
  assert.ok(css.includes('@media(max-width:760px){body{' + narrowOrig + '}' + narrow + '}'), '760 px rule');
  const bi = css.indexOf(base), mi = css.indexOf('@media(max-width:1199px){' + mid), ni = css.indexOf('@media(max-width:760px){body{');
  assert.ok(bi >= 0 && bi < mi && mi < ni, 'base rule first, then 1199 px, then 760 px');
  assert.equal(css.slice(bi - 1, bi), '\n', 'the base rule is top level');
});
check('phone logo widths: .score-header .stadium-logo equals front-office.css .portal-header .stadium-logo at 760 px and 360 px', () => {
  const fo = read('front-office.css');
  const orig = {};
  const foRules = [...fo.matchAll(/\.portal-header \.stadium-logo \{(width:[^}]*)\}/g)];
  assert.equal(foRules.length, 2, 'front-office.css: two .portal-header .stadium-logo width rules');
  for (const m of foRules) {
    const head = fo.slice(fo.lastIndexOf('@media', m.index), m.index);
    const bp = head.match(/^@media \(max-width:(\d+)px\) \{/);
    assert.ok(bp, 'front-office.css: the rule at offset ' + m.index + ' is inside a max-width media block');
    assert.equal(/\n\}/.test(head), false, 'front-office.css: the media block is still open at the rule');
    orig[bp[1]] = m[1];
  }
  assert.deepEqual(Object.keys(orig).sort(), ['360', '760']);
  assert.equal(orig['760'], 'width:min(32vw,155px)');
  assert.equal(orig['360'], 'width:27vw');
  const prev = {}, at = {};
  const prevRules = [...css.matchAll(/@media\(max-width:(\d+)px\)\{\.score-header \.stadium-logo\{(width:[^}]*)\}\}/g)];
  assert.equal(prevRules.length, 2, 'hybrid-preview.css: two .score-header .stadium-logo width rules');
  for (const m of prevRules) { prev[m[1]] = m[2]; at[m[1]] = m.index; }
  assert.deepEqual(prev, orig, 'the widths and breakpoints equal front-office.css');
  // placement: after the base rule and the style.css-derived rules (so the 0,2,0 selector also wins by order), 760 px before 360 px, in the top section
  const [base, mid] = rulesOrig;
  const last = css.indexOf('@media(max-width:760px){body{' + narrowOrig + '}');
  assert.ok(css.indexOf(base) >= 0 && css.indexOf(base) < css.indexOf('@media(max-width:1199px){' + mid) && css.indexOf('@media(max-width:1199px){' + mid) < last, 'style.css-derived rules in order');
  assert.ok(last < at['760'] && at['760'] < at['360'], 'phone rules come after the style.css-derived rules, 760 px before 360 px');
  assert.ok(at['360'] < css.indexOf('FFFL-04b'), 'in the top section, before the FFFL-04b block');
});

// ---------------------------------------------------------------- markup
check('the CSS oval and the brand text are gone from both files', () => {
  for (const [name, text] of [['hybrid-preview.css', css], ['index.html', html]]) {
    assert.equal(text.includes('stadium-mark'), false, name + ' still has stadium-mark');
    assert.equal(text.includes('brand-text'), false, name + ' still has brand-text');
  }
});
check('the brand holds the logo and no preview tag', () => {
  const m = html.match(/<div class="brand">([\s\S]*?)<\/div>/);
  assert.ok(m, 'brand div');
  assert.equal(count(m[1], '<img class="stadium-logo"'), 1);
  assert.equal(m[1].includes('preview-tag') || m[1].includes('Hybrid preview'), false, 'the Hybrid preview tag is removed');
  assert.equal(/preview-tag/.test(css), false, 'no style rule for the removed tag');
  assert.equal(/preview-tag|Hybrid preview/.test(html), false, 'no tag class or text anywhere in the page');
});
check('the first <header comes before the Menu button and the nav is intact', () => {
  assert.ok(html.indexOf('<header') >= 0 && html.indexOf('<header') < html.indexOf('id="nav-toggle"'));
  assert.ok(html.includes('<nav class="shell-nav" aria-label="Scenario Lab views ('));
});
check('no placeholder text remains', () => {
  assert.equal(/__FFFL_/.test(css), false);
  assert.equal(/__FFFL_/.test(html), false);
});

// ---------------------------------------------------------------- placement in the CSS
check('markers are unchanged and in order (04b, 03d, 03c)', () => {
  assert.equal(count(css, 'FFFL-03c'), 1);
  assert.equal(count(css, 'FFFL-03d'), 1);
  assert.equal(count(css, 'FFFL-04b'), 1);
  const i04b = css.indexOf('FFFL-04b'), i03d = css.indexOf('FFFL-03d'), i03c = css.indexOf('FFFL-03c');
  assert.ok(i04b < i03d && i03d < i03c, 'order 04b, 03d, 03c');
});
check('every stadium and preview-tag rule sits before the FFFL-04b, FFFL-03d and FFFL-03c blocks', () => {
  const i04b = css.indexOf('FFFL-04b'), i03d = css.indexOf('FFFL-03d'), i03c = css.indexOf('FFFL-03c');
  let n = 0;
  for (const m of css.matchAll(/stadium|preview-tag/g)) {
    n++;
    assert.ok(m.index < i04b && m.index < i03d && m.index < i03c, 'occurrence at offset ' + m.index + ' is after a marker');
  }
  assert.ok(n >= 6, 'expected the art, body, logo and tag rules');
});
check('the comment this task added (FFFL-03f) has no braces', () => {
  const start = css.indexOf('/* FFFL-03f');
  assert.ok(start >= 0, 'the FFFL-03f comment is present');
  const end = css.indexOf('*/', start);
  assert.ok(end > start, 'the FFFL-03f comment is closed');
  const comment = css.slice(start, end + 2);
  assert.equal(/[{}]/.test(comment), false, 'brace in comment: ' + comment);
});

// ---------------------------------------------------------------- the rest stays as it was
check('the theme parts of hybrid-preview.js are unchanged (FFFL-03e replaced the whole-file hash pin): the script carries no stadium art, logo or preview-tag handling', () => {
  assert.equal(/stadium|preview-tag|stadium-logo|data:image/.test(fs.readFileSync(path.join(app, 'hybrid-preview.js'), 'utf8')), false);
});

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) { console.log('FAILED'); process.exitCode = 1; } else console.log('ALL PASS');
