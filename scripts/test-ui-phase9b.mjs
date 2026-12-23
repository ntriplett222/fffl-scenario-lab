// FFFL-UI9b host test: UI handoff Phase 9, part b (image files, head metadata, manifest, version stamp: designs 1-5, N2 and N3).
//   1 the seven image files in assets/: exact sha256 (the three the pages used to inline equal the bytes decoded from classic.html and style.css), PNG sizes;
//   2 index.html: no data:image, the icon, logo, apple-touch-icon and manifest links, each meta tag with its exact value;
//   3 manifest.webmanifest: parses, has its fields, its icons exist with their sizes;
//   4 the publish workflow: mkdir, the two cp lines (every new file, the manifest), the stamp step (position, if:, text);
//   5 the stamp logic of that step, ported to JS and PARSED FROM THE WORKFLOW TEXT (the grep, the exclusion and the sed expressions), run on index.html and on crafted input:
//     21 links stamped (17 scripts + 4 stylesheets; FFFL-PS3 added postseason.js and postseason.css, card 45 hybrid-playout.js and playout.css), nothing else touched, a second run changes nothing, the stamp follows the contents of the hashed files in link order;
//   6 classic.html and style.css are unchanged (sha256).
// Not covered here: the --stadium-art url() in the stylesheet (test-hybrid-theme.mjs checks it; this test does not read hybrid-preview.css, and the stamp runs on synthetic file contents);
// a real bash run of the step, the build, the browser, Chrome's manifest report and the social preview are the operator's (N6, N7).
// Run from app/:  node scripts/test-ui-phase9b.mjs
// Node built-ins only. One PASS line per check; exit code 1 on any failure.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

const app = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = f => fs.readFileSync(path.join(app, f), 'utf8');
const readBuf = f => fs.readFileSync(path.join(app, f));
const sha256 = b => crypto.createHash('sha256').update(b).digest('hex');
const count = (s, sub) => s.split(sub).length - 1;
// check() prints only the first line of a failure message, so messages are one line and carry the actual value: show() is JSON on one line, cut at n characters.
const show = (v, n = 400) => { const s = String(JSON.stringify(v)); return s.length > n ? s.slice(0, n) + '...' : s; };
const eq = (actual, expected, what) => assert.equal(actual, expected, what + ': got ' + show(actual) + ', expected ' + show(expected));
const same = (actual, expected, what) => assert.deepEqual(actual, expected, what + ': got ' + show(actual) + ', expected ' + show(expected));

let failed = 0, passed = 0;
function check(name, fn) {
  try { fn(); passed++; console.log('PASS ' + name); }
  catch (e) { failed++; console.log('FAIL ' + name + ': ' + (e && e.message ? e.message.split('\n')[0] : e)); }
}

// FFFL-UI10b: classic.html is a redirect page now; `classic` is the kept copy of the original page (scripts/fixtures/classic-original.html, same bytes and sha256).
const CLASSIC_FIXTURE = 'scripts/fixtures/classic-original.html';
const html = read('index.html'), classic = read(CLASSIC_FIXTURE), style = read('style.css'), yml = read('.github/workflows/espn-publish.yml');

// ================================================================ 1 the image files
// sha256 of the seven files (the four rendered ones are pinned here: their source, runs/FFFL-UI9b/artwork/, is not in the app repository).
const ASSETS = {
  'assets/favicon.png': '6609c40e8d2c4c0116acfaa352b7ea5b76f9dc2a0bedffff0f5dc06946c6a510',
  'assets/stadium-logo.webp': '57e8872ee14cfd10af6f1036549464f1f6fea419c8340d6f30d53f7f0d97c5a3',
  'assets/stadium-art.svg': '41095fc16f99a4f4cfb2dfdfa477dc83abb15e84e4593e19ea35efa3062665d6',
  'assets/og-image.png': 'f7c2fee7d80818e77a19b90ee33034c1cbcbbb6e1fe56815d5ec2c40aa109461',
  'assets/icon-180.png': '5e9b12c7114563d66c16cc8e9ce209c6c7aa5a4bb3bbbdae36496a5086056fbd',
  'assets/icon-192.png': 'df525bdbd56a15a94d390ac6a8c14c8c468de3d03e9c208392ad955c36348bea',
  'assets/icon-512.png': '77a1b0492f0833c31a7a9981e30821f573e69ec6b8b941e305ac183f13b8fd20'
};
const PNG_SIZES = { 'assets/favicon.png': [96, 96], 'assets/og-image.png': [1200, 630], 'assets/icon-180.png': [180, 180], 'assets/icon-192.png': [192, 192], 'assets/icon-512.png': [512, 512] };
const CLASSIC_SHA = '0f1e2739e181be732ff3d952a9cce5fcf8c03d15694abac4f517a1c569ef8bee', STYLE_SHA = '1cc83ebde94fb9628da7ffa906626f9ba0e72dea87bafcff2019c2a7032bec53';

function pngSize(buf) {
  const sig = buf.subarray(0, 8).toString('hex');
  assert.equal(sig, '89504e470d0a1a0a', 'PNG signature: got ' + sig);
  assert.equal(buf.subarray(12, 16).toString('latin1'), 'IHDR', 'first chunk is IHDR');
  return [buf.readUInt32BE(16), buf.readUInt32BE(20)];
}
// the inline copies the originals still hold
function inlineBytes(src, open, close, label) {
  assert.equal(count(src, open), 1, label + ': the opening text occurs once: ' + open);
  const start = src.indexOf(open) + open.length, end = src.indexOf(close, start);
  assert.ok(end > start, label + ': the data URI is closed');
  return Buffer.from(src.slice(start, end), 'base64');
}

check('the kept copy of the original page and style.css are unchanged (sha256 pins)', () => {
  eq(sha256(readBuf(CLASSIC_FIXTURE)), CLASSIC_SHA, 'classic-original.html sha256');
  eq(sha256(readBuf('style.css')), STYLE_SHA, 'style.css sha256');
});
check('assets/ holds exactly the seven image files', () => {
  same(fs.readdirSync(path.join(app, 'assets')).sort(), Object.keys(ASSETS).map(f => path.posix.basename(f)).sort(), 'files in assets/');
});
for (const [f, h] of Object.entries(ASSETS)) {
  check(f + ' exists and has the pinned sha256', () => {
    assert.ok(fs.existsSync(path.join(app, f)), 'missing on disk: ' + f);
    const b = readBuf(f);
    assert.ok(b.length > 0, 'empty file');
    eq(sha256(b), h, f + ' sha256');
  });
}
check('assets/favicon.png equals the bytes of the icon classic.html inlines', () => {
  const want = inlineBytes(classic, '<link rel="icon" type="image/png" href="data:image/png;base64,', '">', 'classic.html');
  assert.ok(want.length > 1000, 'decoded icon length ' + want.length);
  assert.ok(readBuf('assets/favicon.png').equals(want), 'bytes differ from the decoded classic.html icon');
});
check('assets/stadium-logo.webp equals the bytes of the logo classic.html inlines', () => {
  const want = inlineBytes(classic, '<img class="stadium-logo" src="data:image/webp;base64,', '"', 'classic.html');
  assert.ok(want.length > 1000, 'decoded logo length ' + want.length);
  assert.ok(readBuf('assets/stadium-logo.webp').equals(want), 'bytes differ from the decoded classic.html logo');
});
check('assets/stadium-art.svg equals the bytes of the art style.css inlines', () => {
  const want = inlineBytes(style, '--stadium-art:url("data:image/svg+xml;base64,', '")', 'style.css');
  assert.ok(want.length > 1000, 'decoded art length ' + want.length);
  assert.ok(readBuf('assets/stadium-art.svg').equals(want), 'bytes differ from the decoded style.css art');
});
for (const [f, [w, h]] of Object.entries(PNG_SIZES)) {
  check(f + ' is a PNG of ' + w + 'x' + h, () => same(pngSize(readBuf(f)), [w, h], 'width and height from the IHDR chunk'));
}

// ================================================================ 2 index.html
const SITE = 'https://ntriplett222.github.io/fffl-scenario-lab/';
const DESCRIPTION = 'Playoff odds, what-if scenarios and Front Office report cards for the FFFL fantasy football league.';
const headStart = html.indexOf('<head>'), headEnd = html.indexOf('</head>');
const head = html.slice(headStart, headEnd);
const META = [
  '<meta name="description" content="' + DESCRIPTION + '">',
  '<meta property="og:title" content="FFFL Scenario Lab">',
  '<meta property="og:description" content="' + DESCRIPTION + '">',
  '<meta property="og:type" content="website">',
  '<meta property="og:url" content="' + SITE + '">',
  '<meta property="og:image" content="' + SITE + 'assets/og-image.png">',
  '<meta property="og:image:width" content="1200">',
  '<meta property="og:image:height" content="630">',
  '<meta name="twitter:card" content="summary_large_image">',
  '<meta name="theme-color" content="#07151f">'
];
const ICON_TAG = '<link rel="icon" type="image/png" href="assets/favicon.png">';
const APPLE_TAG = '<link rel="apple-touch-icon" href="assets/icon-180.png">';
const MANIFEST_TAG = '<link rel="manifest" href="manifest.webmanifest">';
const LOGO_TAG = '<img class="stadium-logo" src="assets/stadium-logo.webp" alt="FFFL Scenario Lab — Fine &amp; Fit Footballers League" width="840" height="241">';

check('index.html has no data:image URI', () => eq(count(html, 'data:image'), 0, 'occurrences of data:image in index.html'));
check('index.html has a head, and the head holds 12 meta tags (charset, viewport and the ten below)', () => {
  assert.ok(headStart >= 0 && headEnd > headStart, 'head found: ' + show([headStart, headEnd]));
  eq(count(head, '<meta '), 12, 'meta tags in the head');
});
for (const tag of META) {
  check('index.html head has exactly once: ' + tag, () => {
    eq(count(html, tag), 1, 'occurrences in index.html');
    const at = html.indexOf(tag);
    assert.ok(at > headStart && at < headEnd, 'tag is inside <head>: at ' + at + ', head ' + headStart + '-' + headEnd);
  });
}
check('the tab icon, apple-touch-icon and manifest links are in the head, once each, with the exact tags', () => {
  for (const tag of [ICON_TAG, APPLE_TAG, MANIFEST_TAG]) {
    eq(count(html, tag), 1, 'occurrences of ' + tag);
    const at = html.indexOf(tag);
    assert.ok(at > headStart && at < headEnd, tag + ' is inside <head>');
  }
});
check('the logo is the one <img class="stadium-logo"> and links assets/stadium-logo.webp (alt, width and height as before)', () => {
  eq(count(html, '<img class="stadium-logo"'), 1, 'logo images');
  eq(count(html, LOGO_TAG), 1, 'occurrences of the exact logo tag');
});
check('the description is the same text in the meta tags and the manifest; og:image and og:url use the site URL and the og-image file', () => {
  const manifest = JSON.parse(read('manifest.webmanifest'));
  eq(manifest.description, DESCRIPTION, 'manifest description');
  assert.ok(META[5].includes('content="' + SITE + 'assets/og-image.png"'), 'og:image is the absolute URL of assets/og-image.png');
  assert.ok(fs.existsSync(path.join(app, 'assets/og-image.png')), 'assets/og-image.png exists');
  const color = /<meta name="theme-color" content="([^"]*)">/.exec(html);
  assert.ok(color, 'theme-color meta found');
  eq(color[1], manifest.theme_color, 'theme-color meta equals manifest theme_color');
});

// ================================================================ 3 the manifest
const manifestText = read('manifest.webmanifest');
check('manifest.webmanifest parses and has name, short_name, start_url, scope, display, background_color, theme_color', () => {
  const m = JSON.parse(manifestText);
  same(
    [m.name, m.short_name, m.start_url, m.scope, m.display, m.background_color, m.theme_color],
    ['FFFL Scenario Lab', 'FFFL Lab', './', './', 'standalone', '#07151f', '#07151f'],
    'name, short_name, start_url, scope, display, background_color, theme_color');
  assert.ok(typeof m.description === 'string' && m.description.length > 20, 'description is a text: ' + show(m.description));
});
check('manifest.webmanifest lists the 192 and 512 icons as image/png, sizes equal to the real PNG size, files in the assets list', () => {
  const m = JSON.parse(manifestText);
  assert.ok(Array.isArray(m.icons), 'icons is an array');
  same(m.icons.map(i => i.src), ['assets/icon-192.png', 'assets/icon-512.png'], 'icon srcs');
  for (const i of m.icons) {
    eq(i.type, 'image/png', 'type of ' + i.src);
    assert.ok(i.src in ASSETS, i.src + ' is one of the seven asset files');
    const [w, h] = pngSize(readBuf(i.src));
    eq(i.sizes, w + 'x' + h, 'sizes of ' + i.src);
    assert.ok(typeof i.purpose === 'string' && i.purpose.length > 0, 'purpose of ' + i.src + ': ' + show(i.purpose));
  }
});
check('manifest.webmanifest has no data: URI and no absolute URL', () => {
  eq(count(manifestText, 'data:'), 0, 'data: in the manifest');
  eq(count(manifestText, 'http'), 0, 'http in the manifest');
});

// ================================================================ 4 the publish workflow
const lines = yml.split(/\r?\n/);
const starts = lines.map((l, i) => (/^      - /.test(l) ? i : -1)).filter(i => i >= 0);
const steps = starts.map((s, k) => ({ start: s, text: lines.slice(s, k + 1 < starts.length ? starts[k + 1] : lines.length).join('\n') }));
const stepIndex = head0 => steps.findIndex(s => s.text.startsWith(head0));
const BUILD_I = stepIndex('      - name: Build allowlisted public website'), STAMP_I = stepIndex('      - name: Stamp script and stylesheet links'), UPLOAD_I = stepIndex('      - uses: actions/upload-pages-artifact@v5');
const ifOf = i => { const m = /^\s+if: (.*?)\s*$/m.exec(steps[i] ? steps[i].text : ''); return m ? m[1] : null; };
const buildLines = BUILD_I >= 0 ? steps[BUILD_I].text.split('\n') : [];
const cps = buildLines.map(l => /^\s*cp\s+(.+?)\s+(_site\/\S*)\s*$/.exec(l)).filter(Boolean).map(m => ({ files: m[1].split(/\s+/), dest: m[2] }));
const STAMP_TEXT = STAMP_I >= 0 ? steps[STAMP_I].text : '';
const RUN_LINES = STAMP_TEXT.split('\n').slice(STAMP_TEXT.split('\n').findIndex(l => /^\s+run: \|\s*$/.test(l)) + 1);

check('the build step creates _site/assets (in the mkdir line) and the steps are in order: build, stamp, upload', () => {
  assert.ok(BUILD_I >= 0 && STAMP_I >= 0 && UPLOAD_I >= 0, 'step indexes build/stamp/upload: ' + show([BUILD_I, STAMP_I, UPLOAD_I]));
  eq(STAMP_I, BUILD_I + 1, 'the stamp step comes right after the build step');
  eq(UPLOAD_I, STAMP_I + 1, 'the upload step comes right after the stamp step');
  const mk = buildLines.filter(l => /^\s*mkdir -p\s/.test(l));
  eq(mk.length, 1, 'mkdir lines in the build step');
  const dirs = mk[0].trim().split(/\s+/).slice(2);
  assert.ok(dirs.includes('_site/assets') && dirs.includes('_site/data/history'), 'mkdir creates _site/assets and _site/data/history: ' + show(dirs));
});
check('the stamp step has the same if: as the build step and the upload step', () => {
  eq(ifOf(BUILD_I), "steps.publish.outputs.deploy == 'true'", 'if: of the build step');
  eq(ifOf(STAMP_I), ifOf(BUILD_I), 'if: of the stamp step');
  eq(ifOf(UPLOAD_I), ifOf(BUILD_I), 'if: of the upload step');
});
check('one cp line copies exactly the seven image files into _site/assets/', () => {
  const to = cps.filter(c => c.dest === '_site/assets/');
  eq(to.length, 1, 'cp lines with the destination _site/assets/');
  same([...to[0].files].sort(), Object.keys(ASSETS).sort(), 'files copied to _site/assets/');
});
check('the top-level cp line (the one with index.html) copies manifest.webmanifest once, and the file exists', () => {
  const top = cps.filter(c => c.dest === '_site/' && c.files.includes('index.html'));
  eq(top.length, 1, 'top-level cp lines');
  eq(top[0].files.filter(f => f === 'manifest.webmanifest').length, 1, 'manifest.webmanifest in that cp list');
  eq(cps.reduce((n, c) => n + c.files.filter(f => f === 'manifest.webmanifest').length, 0), 1, 'manifest.webmanifest in all cp lists');
  assert.ok(fs.existsSync(path.join(app, 'manifest.webmanifest')), 'manifest.webmanifest exists');
});
check('every file the head and the manifest link is in a cp list: favicon, apple-touch-icon, manifest, the manifest icons, og-image', () => {
  const copied = new Set();
  for (const c of cps) for (const f of c.files) copied.add(c.dest.replace(/^_site\//, '') + path.posix.basename(f));
  for (const f of ['assets/favicon.png', 'assets/icon-180.png', 'manifest.webmanifest', 'assets/icon-192.png', 'assets/icon-512.png', 'assets/og-image.png', 'assets/stadium-logo.webp', 'assets/stadium-art.svg']) {
    assert.ok(copied.has(f), 'not copied into _site: ' + f);
  }
});

// ---- the stamp logic, parsed from the stamp step's text
const V_LINE = RUN_LINES.find(l => /^\s*v=\$\(/.test(l)) || '';
const SED_LINE = RUN_LINES.find(l => /^\s*sed -E -i "/.test(l)) || '';
// a sed s/pattern/replacement/flags expression -> { re, repl(v) }: \N becomes $N and $v the stamp
function parseSed(expr) {
  const m = /^s\/(.*?)\/(.*?)\/(g?)$/.exec(expr);
  assert.ok(m, 'a sed s/// expression: ' + expr);
  return { re: new RegExp(m[1], m[3] === 'g' ? 'g' : ''), repl: v => m[2].replace(/\\(\d)/g, (_, d) => '$' + d).replace(/\$v/g, () => v) };
}
const GREPS = [...V_LINE.matchAll(/grep -(oE|v) '([^']*)'/g)];
const EXTRACT_EXPR = /\bsed -E '(s\/[^']*)'/.exec(V_LINE);
const SED_SCRIPT = /^\s*sed -E -i "(.*)" (_site\/index\.html)\s*$/.exec(SED_LINE);
let SELECT = null, EXCLUDE = null, EXTRACT = null, SEDS = [];
if (GREPS.length === 2 && GREPS[0][1] === 'oE' && GREPS[1][1] === 'v' && EXTRACT_EXPR && SED_SCRIPT) {
  SELECT = new RegExp(GREPS[0][2], 'g');
  EXCLUDE = new RegExp(GREPS[1][2]);
  EXTRACT = parseSed(EXTRACT_EXPR[1]);
  SEDS = SED_SCRIPT[1].replace(/\\"/g, '"').split('; ').map(parseSed);
}
// runs the step's logic: names = the links in the order they appear; v = first 8 hex of the sha256 over the contents of the linked files except those under data/;
// out = index.html with the sed expressions applied. A linked file that is missing fails like xargs/cat does in the step.
function runStamp(text, contents) {
  const names = (text.match(SELECT) || []).map(s => s.replace(EXTRACT.re, EXTRACT.repl('')));
  const hashed = names.filter(n => !EXCLUDE.test(n));
  const parts = hashed.map(n => { if (!(n in contents)) throw new Error('missing linked file: ' + n); return contents[n]; });
  const v = sha256(Buffer.concat(parts)).slice(0, 8);
  return { names, hashed, v, out: applySeds(text, v) };
}
function applySeds(text, v) { let out = text; for (const s of SEDS) out = out.replace(s.re, s.repl(v)); return out; }

const SCRIPT_LINKS = ['data/embedded.js', 'engine.js', 'espn-overlay.js', 'number-format.js', 'front-office.js', 'odds-history.js', 'odds-tracker.js', 'hybrid-scenario.js',
  'hybrid-league.js', 'hybrid-managers.js', 'hybrid-impact.js', 'hybrid-data.js', 'metric-help.js', 'hybrid-frontoffice.js', 'postseason.js', 'hybrid-playout.js', 'hybrid-preview.js'];
const SHEET_LINKS = ['front-office.css', 'hybrid-preview.css', 'postseason.css', 'playout.css'];
const LINKS = [...SHEET_LINKS, ...SCRIPT_LINKS];   // link order in index.html: the four stylesheets in the head (FFFL-PS3 added postseason.css, card 45 playout.css), then the scripts
// the links by a different, looser reader: every local script src and every stylesheet href, in document order
const isLocal = s => !/^([a-z][a-z0-9+.-]*:|\/\/|#)/i.test(s);
const looseLinks = text => [...text.matchAll(/<script\b[^>]*\bsrc="([^"]+)"|<link\b[^>]*\brel="stylesheet"[^>]*\bhref="([^"]+)"/g)].map(m => m[1] || m[2]).filter(isLocal);
const contentsOf = (names, rev = '1') => Object.fromEntries(names.map(n => [n, Buffer.from('rev' + rev + ' of ' + n)]));

check('the stamp step text: set -eo pipefail, then v=$(grep ... | sed ... | grep -v ... | xargs cat | sha256sum | cut -c1-8), then one sed -i on _site/index.html only', () => {
  assert.ok(STAMP_I >= 0, 'stamp step found');
  assert.ok(RUN_LINES.length > 0 && RUN_LINES[0].trim() === 'set -eo pipefail', 'first command of the run is set -eo pipefail: ' + show(RUN_LINES[0]));
  assert.ok(RUN_LINES.some(l => /^\s*#/.test(l)), 'the step has a comment line');
  assert.ok(V_LINE.length > 0, 'a v=$( line');
  assert.ok(/^\s*v=\$\(grep -oE '[^']*' _site\/index\.html \| sed -E '[^']*' \| grep -v '[^']*' \| xargs -I\{\} cat _site\/\{\} \| sha256sum \| cut -c1-8\)\s*$/.test(V_LINE), 'the v= pipeline has the expected shape: ' + V_LINE.trim());
  eq(GREPS.length, 2, 'greps in the v= line');
  assert.ok(SED_SCRIPT, 'a sed -E -i "..." _site/index.html line: ' + show(SED_LINE.trim()));
  eq(RUN_LINES.filter(l => /\bsed\b/.test(l) && !/^\s*#/.test(l) && !/^\s*v=/.test(l)).length, 1, 'sed lines other than the one in the v= pipeline');
  eq(SEDS.length, 2, 'sed expressions in the script');
});
check('the stamp step is a content hash: no git log, no commit SHA, no mention of classic.html, number-format.js or a cp command', () => {
  for (const bad of ['git log', 'git rev-parse', 'GITHUB_SHA', 'github.sha', 'classic.html', 'number-format.js']) eq(count(STAMP_TEXT, bad), 0, 'occurrences of ' + bad + ' in the stamp step');
  eq(STAMP_TEXT.split('\n').filter(l => /\bcp\s/.test(l)).length, 0, 'lines with a cp command in the stamp step');
  eq(count(STAMP_TEXT, 'sha256sum'), 1, 'sha256sum in the stamp step');
});
check('the stamp step selects the 17 script and 4 stylesheet links of index.html, in link order (the workflow\'s own grep, run in JS)', () => {
  assert.ok(SELECT, 'the stamp logic was parsed from the workflow');
  same(looseLinks(html), LINKS, 'links found by the loose reader of index.html');
  const r = runStamp(html, contentsOf(LINKS));
  same(r.names, LINKS, 'links selected by the workflow grep');
  eq(r.names.length, 21, 'selected links');
  eq(r.names.filter(n => n.endsWith('.js')).length, 17, 'scripts');
  eq(r.names.filter(n => n.endsWith('.css')).length, 4, 'stylesheets');
});
check('the stamp is the first 8 hex of the sha256 over the contents of the linked files in link order, without those under data/ (20 files)', () => {
  const contents = contentsOf(LINKS), r = runStamp(html, contents);
  const hashedWant = LINKS.filter(n => !n.startsWith('data/'));
  same(r.hashed, hashedWant, 'files in the hash');
  eq(r.hashed.length, 20, 'files in the hash');
  const h = crypto.createHash('sha256');
  for (const n of hashedWant) h.update(contents[n]);
  const want = h.digest('hex').slice(0, 8);
  assert.ok(/^[0-9a-f]{8}$/.test(r.v), 'stamp is 8 hex characters: ' + r.v);
  eq(r.v, want, 'stamp');
});
check('index.html stamped: exactly the 21 links carry ?v=<stamp>, and removing the stamps gives back the original text (nothing else touched)', () => {
  const r = runStamp(html, contentsOf(LINKS));
  eq(count(r.out, '?v='), 21, '?v= occurrences in the stamped page');
  eq(count(r.out, '?v=' + r.v), 21, 'occurrences of ?v=<stamp>');
  same(looseLinks(r.out), LINKS.map(n => n + '?v=' + r.v), 'links of the stamped page');
  assert.ok(r.out.split('?v=' + r.v).join('') === html, 'the stamped page minus the stamps differs from index.html');
});
check('stamped page: the icon, apple-touch-icon, manifest, og:image, logo and the head comment are unchanged, and there are no classic.html anchors (FFFL-UI10b)', () => {
  const r = runStamp(html, contentsOf(LINKS));
  for (const t of [ICON_TAG, APPLE_TAG, MANIFEST_TAG, META[5], LOGO_TAG]) eq(count(r.out, t), 1, 'occurrences of ' + t + ' in the stamped page');
  eq(count(r.out, 'href="classic.html"'), count(html, 'href="classic.html"'), 'href="classic.html" anchors');
  eq(count(html, 'href="classic.html"'), 0, 'index.html has no classic.html anchors since FFFL-UI10b');
  const comment = /<!-- front-office\.css carries[^\n]*-->/.exec(html);
  assert.ok(comment, 'head comment found');
  eq(count(r.out, comment[0]), 1, 'the head comment in the stamped page');
});
check('a second run is idempotent: the sed expressions applied to the stamped page change nothing (no double stamp)', () => {
  const r = runStamp(html, contentsOf(LINKS));
  const again = applySeds(r.out, r.v), third = applySeds(again, 'deadbeef');
  assert.ok(again === r.out, 'stamped page changed on the second run');
  assert.ok(third === r.out, 'stamped page changed on a run with another stamp');
  eq(count(again, '?v='), 21, '?v= occurrences after the second run');
  eq(count(again, '?v=' + r.v + '?v='), 0, 'double stamps');
});
check('the stamp changes when the content of any one of the 20 hashed files changes, and then every one of the 21 links shows the new stamp', () => {
  const base = runStamp(html, contentsOf(LINKS));
  for (const n of LINKS.filter(x => !x.startsWith('data/'))) {
    const c = contentsOf(LINKS);
    c[n] = Buffer.from('changed ' + n);
    const r = runStamp(html, c);
    assert.notEqual(r.v, base.v, 'stamp did not change when ' + n + ' changed: ' + r.v);
    eq(count(r.out, '?v=' + r.v), 21, 'links with the new stamp after changing ' + n);
    eq(count(r.out, '?v=' + base.v), 0, 'links with the old stamp after changing ' + n);
  }
});
check('a data-only build keeps the stamp: changing data/embedded.js gives the same stamp and the same stamped page', () => {
  const c1 = contentsOf(LINKS), c2 = contentsOf(LINKS);
  c2['data/embedded.js'] = Buffer.from('another poll of the data');
  const a = runStamp(html, c1), b = runStamp(html, c2);
  eq(b.v, a.v, 'stamp after a data-only change');
  assert.ok(b.out === a.out, 'stamped page differs after a data-only change');
});
check('the same contents give the same stamp twice; the stamp follows the link order (two stylesheet links swapped give another stamp)', () => {
  const c = contentsOf(LINKS);
  eq(runStamp(html, c).v, runStamp(html, c).v, 'stamp on two runs with the same contents');
  const swapped = html.replace(/(<link rel="stylesheet" href="front-office\.css">)(\r?\n)(<link rel="stylesheet" href="hybrid-preview\.css">)/, '$3$2$1');
  assert.ok(swapped !== html, 'the two stylesheet links are adjacent lines and were swapped');
  const r = runStamp(swapped, c);
  same(r.names.slice(0, 2), ['hybrid-preview.css', 'front-office.css'], 'link order after the swap');
  assert.notEqual(r.v, runStamp(html, c).v, 'stamp did not follow the link order');
});
check('a linked file that is missing fails the stamp (the port throws like cat inside xargs under pipefail)', () => {
  const c = contentsOf(LINKS);
  delete c['engine.js'];
  assert.throws(() => runStamp(html, c), /missing linked file: engine\.js/);
});
check('the sed expressions on crafted input: stamp .js in script src and .css in stylesheet href only; leave stamped, absolute, other-rel and anchor links and comments alone', () => {
  const v = 'abcd1234';
  const cases = [
    ['<script src="a.js"></script>', '<script src="a.js?v=abcd1234"></script>'],
    ['<script src="sub/b.js"></script>', '<script src="sub/b.js?v=abcd1234"></script>'],
    ['<script src="c.js?v=1"></script>', '<script src="c.js?v=1"></script>'],
    ['<script src="https://x.example/d.js"></script>', '<script src="https://x.example/d.js"></script>'],
    ['<link rel="stylesheet" href="e.css">', '<link rel="stylesheet" href="e.css?v=abcd1234">'],
    ['<link rel="stylesheet" href="f.css?v=2">', '<link rel="stylesheet" href="f.css?v=2">'],
    ['<link rel="stylesheet" href="https://x.example/g.css">', '<link rel="stylesheet" href="https://x.example/g.css">'],
    ['<link rel="icon" type="image/png" href="x.png">', '<link rel="icon" type="image/png" href="x.png">'],
    ['<link rel="manifest" href="manifest.webmanifest">', '<link rel="manifest" href="manifest.webmanifest">'],
    ['<a href="classic.html">Classic</a>', '<a href="classic.html">Classic</a>'],
    ['<script src="data.json"></script>', '<script src="data.json"></script>'],
    ['<!-- front-office.css carries the rules -->', '<!-- front-office.css carries the rules -->']
  ];
  for (const [input, want] of cases) {
    const got = applySeds(input, v);
    eq(got, want, 'sed on ' + input);
    eq(applySeds(got, v), want, 'second sed on ' + input);
  }
});

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) { console.log('FAILED'); process.exitCode = 1; } else console.log('ALL PASS');
