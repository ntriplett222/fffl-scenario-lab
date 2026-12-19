// FFFL-UI10b host test: classic.html is retired. It is a redirect page to index.html, the hybrid no longer links to it or names the original app,
// and the original page's bytes are kept as scripts/fixtures/classic-original.html for the tests that compare against them.
// Static checks only (design 7 of advisor/tasks/FFFL-UI10b.md):
//   a  no classic.html in any href, script string or message of index.html and the hybrid-*.js files (comments excluded);
//   b  no rendered text "original app" in index.html and the hybrid-*.js code (comments excluded), no exceptions (amendment A1 reworded the 11 messages in the other hybrid files);
//   c  classic.html is exactly the design 1 page: its script, the noscript refresh, its link, and no other src or href but the canonical link and index.html;
//   d  every route id of app.js:18 opens a view of index.html (the real ROUTES table and viewFromHash() run in a vm);
//   e  the fixture is byte-identical to the original classic.html (sha256 0f1e2739...);
//   f  app.js, style.css and the two workflows are unchanged (sha256).
// Run from app/:  node scripts/test-ui-phase10b.mjs
// Node built-ins only. One PASS line per check; exit code 1 on any failure.
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

const app = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const readBuf = f => fs.readFileSync(path.join(app, f));
const read = f => readBuf(f).toString('utf8');
const sha256 = b => crypto.createHash('sha256').update(b).digest('hex');
const code = src => src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '').replace(/\s\/\/ .*$/gm, '');   // JS source without comments
const noHtmlComments = src => src.replace(/<!--[\s\S]*?-->/g, '');
const count = (s, t) => s.split(t).length - 1;

let failed = 0, passed = 0;
function check(name, fn) {
  try { fn(); passed++; console.log('PASS ' + name); }
  catch (e) { failed++; console.log('FAIL ' + name + ': ' + (e && e.message ? e.message.split('\n')[0] : e)); }
}

const FIXTURE = 'scripts/fixtures/classic-original.html';
const CLASSIC_SHA = '0f1e2739e181be732ff3d952a9cce5fcf8c03d15694abac4f517a1c569ef8bee';   // 801a987:app/index.html, the original page
const PINS = {
  'app.js': '57c056d154a93b021c8f993fb9fa9f0c6dd47f79ee3f0a3b71b96f1587360933',
  'style.css': '1cc83ebde94fb9628da7ffa906626f9ba0e72dea87bafcff2019c2a7032bec53',
  '.github/workflows/espn-publish.yml': '00b2febcc3ba3abbac9a050d74222bb7f687848d2619cdaafabec85ddaae7f15',
  '.github/workflows/validate.yml': '5338740920fe8a09cbd17f063f2c1cd66bc0f86bce4bdf7043a0aed68d0f99a6'
};
const ORIGINAL_IDS = ['home', 'standings', 'rankings', 'results', 'overview', 'odds', 'seeding', 'impact', 'team', 'schedule', 'rooting', 'scenario',
  'frontoffice', 'foleague', 'fodraft', 'fomoves', 'folineups', 'foluck', 'foopportunity', 'foawards', 'updates'];
const hybridJs = fs.readdirSync(app).filter(f => /^hybrid-.*\.js$/.test(f)).sort();
const index = read('index.html'), js = read('hybrid-preview.js'), classic = read('classic.html');


// ---------------------------------------------------------------- a: no classic.html in the hybrid
check('a1 index.html has no classic.html: no href, no text, no script string (HTML comments excluded)', () => {
  const body = noHtmlComments(index);
  assert.equal(body.includes('classic.html'), false, 'classic.html in the markup');
  assert.equal(/\bhref="[^"]*classic/i.test(body), false, 'href to classic');
  assert.equal(/<script\b[\s\S]*?<\/script>/i.test(body) && /<script\b(?![^>]*\bsrc=)[^>]*>[\s\S]*?classic[\s\S]*?<\/script>/i.test(body), false, 'inline script names classic');
});
check('a2 no hybrid-*.js file has classic.html in its code (comments excluded: strings, links, messages)', () => {
  assert.ok(hybridJs.length >= 7, 'hybrid files found: ' + hybridJs.join(', '));
  for (const f of hybridJs) assert.equal(code(read(f)).includes('classic.html'), false, f);
});
check('a3 every link string in the hybrid scripts is index.html#<id>; there is no L.home entry and no trends-link element or reference', () => {
  const strings = [...code(js).matchAll(/'(?:index|classic)\.html[^']*'/g)].map(m => m[0]);
  assert.ok(strings.length >= 20, 'found ' + strings.length + ' link strings');
  for (const s of strings) assert.ok(/^'index\.html#\w+'$/.test(s), s);
  assert.equal(/\bhome: '/.test(js.slice(js.indexOf('var L = {'), js.indexOf('};', js.indexOf('var L = {')))), false, 'L.home removed');
  assert.equal(js.includes('L.home'), false, 'L.home not referenced');
  assert.equal(js.includes('trends-link') || index.includes('trends-link'), false, 'trends-link');
});

// ---------------------------------------------------------------- b: no "original app" in rendered text
check('b1 index.html: no "original app", "Original app" or "classic" in the rendered text, the attributes or the noscript text (HTML comments excluded)', () => {
  const body = noHtmlComments(index);
  assert.equal(/original app/i.test(body), false, 'original app');
  assert.equal(/\bclassic\b/i.test(body), false, 'classic');
  assert.equal(/orig-link|page-head-links/.test(body), false, 'link markup');
  assert.ok(body.includes('<noscript><p class="panel hybrid-card">This page needs JavaScript.</p></noscript>'), 'noscript text');
  assert.ok(/Not an official ESPN or CFP product<\/footer>/.test(body), 'footer ends with the disclaimer, no link');
});
check('b2 hybrid-preview.js and hybrid-data.js: no "original app" in the code (strings; comments excluded) and the closing sentence is "Reload the page to try again."', () => {
  for (const f of ['hybrid-preview.js', 'hybrid-data.js']) {
    const c = code(read(f));
    assert.equal(/original app/i.test(c), false, f + ': original app');
    assert.ok(count(c, 'Reload the page to try again.') >= 2, f + ': reload message count ' + count(c, 'Reload the page to try again.'));
    assert.equal(/\binstead\.'/.test(c), false, f + ': an "... instead." message is left');
  }
  assert.ok(count(code(js), 'Reload the page to try again.') >= 8, 'hybrid-preview.js has its eight reload messages');
  assert.equal(code(js).includes("'Original app'"), false, 'no More sheet entry for the original app');
  assert.equal(/Open the original|Original app/.test(code(js)), false, 'no Open-the-original text');
});
check('b3 no hybrid-*.js file says "original app" in its code (strings; comments excluded), and each error message closes with "Reload the page to try again."', () => {
  assert.ok(hybridJs.length >= 7, 'hybrid files found: ' + hybridJs.join(', '));
  for (const f of hybridJs) {
    const c = code(read(f));
    assert.equal(/original app/i.test(c), false, f + ': original app');
    assert.equal(/\binstead\.'/.test(c), false, f + ': an "... instead." message is left');
  }
  for (const [f, n] of [['hybrid-scenario.js', 2], ['hybrid-managers.js', 2], ['hybrid-impact.js', 2], ['hybrid-league.js', 3], ['hybrid-frontoffice.js', 2]]) {
    assert.equal(count(code(read(f)), 'Reload the page to try again.'), n, f + ': reload messages');
  }
});
check('b4 the Front Office fallback sets the hash instead of leaving the page', () => {
  const fo = read('hybrid-frontoffice.js');
  assert.ok(fo.includes("else { location.hash = '#' + id; window.scrollTo(0, 0); }"), 'fallback sets location.hash');
  assert.equal(/location\.href\s*=/.test(code(fo)), false, 'no location.href assignment');
});

// ---------------------------------------------------------------- c: classic.html is the redirect page
const REDIRECT = [
  '<!doctype html>',
  '<html lang="en">',
  '<head>',
  "<script>location.replace('index.html' + location.hash);</script>",
  '<noscript><meta http-equiv="refresh" content="0; url=index.html"></noscript>',
  '<meta charset="utf-8">',
  '<meta name="viewport" content="width=device-width, initial-scale=1">',
  '<meta name="robots" content="noindex">',
  '<link rel="canonical" href="index.html">',
  '<title>FFFL Scenario Lab</title>',
  '</head>',
  '<body>',
  '<p>The original FFFL Scenario Lab app has been retired. <a href="index.html">Open the current app.</a></p>',
  '</body>',
  '</html>'
].join('\n');
check('c1 classic.html is exactly the design 1 page (line endings and one final newline aside)', () => {
  assert.equal(classic.replace(/\r\n/g, '\n').replace(/\n+$/, ''), REDIRECT);
});
check('c2 classic.html: one head script (replace, not assign, so Back does not return), the noscript refresh, noindex and the canonical link', () => {
  assert.equal(count(classic, '<script'), 1, 'one script element');
  assert.equal(/<script\b[^>]*\bsrc=/i.test(classic), false, 'no external script');
  assert.ok(classic.includes("location.replace('index.html' + location.hash)"), 'the script keeps the hash');
  assert.equal(/location\.(href|assign)\b/.test(classic), false, 'no href or assign');
  assert.equal(count(classic, '<noscript><meta http-equiv="refresh" content="0; url=index.html"></noscript>'), 1, 'noscript refresh');
  assert.ok(classic.indexOf('<noscript>') > classic.indexOf('<head>') && classic.indexOf('</noscript>') < classic.indexOf('</head>'), 'noscript inside head');
  assert.equal(count(classic, '<meta name="robots" content="noindex">'), 1, 'noindex');
  assert.equal(count(classic, '<link rel="canonical" href="index.html">'), 1, 'canonical');
});
check('c3 classic.html loads nothing: every src and href is the canonical link or the one anchor to index.html; no image, style, storage or fetch', () => {
  const refs = [...classic.matchAll(/\b(src|href)="([^"]*)"/g)].map(m => m[1] + '=' + m[2]);
  assert.deepEqual(refs, ['href=index.html', 'href=index.html'], 'canonical link, then the anchor');
  assert.equal(/<img|<iframe|<link rel="(?:stylesheet|icon|manifest)|data:|url\(/i.test(classic), false, 'no loaded resource');
  assert.equal(/localStorage|sessionStorage|indexedDB|document\.cookie|fetch\(|XMLHttpRequest/.test(classic), false, 'writes and reads nothing');
  assert.ok(Buffer.byteLength(classic) < 1000, 'small page: ' + Buffer.byteLength(classic) + ' bytes');
});
check('c4 the redirect target keeps the hash: the script, run in a vm, replaces with index.html plus each hash (none, #team, #odds, an unknown id)', () => {
  const m = classic.match(/<script>([\s\S]*?)<\/script>/);
  assert.ok(m, 'script found');
  for (const hash of ['', '#team', '#odds', '#nothing', '#foawards']) {
    const calls = [];
    vm.runInNewContext(m[1], { location: { hash, replace: u => calls.push(u) } });
    assert.deepEqual(calls, ['index.html' + hash], 'replace for hash ' + JSON.stringify(hash));
  }
});

// ---------------------------------------------------------------- d: the original's route ids open a view of index.html
function routeTable() {
  const m = js.match(/var ROUTES = (\{[\s\S]*?\});/), f = js.match(/function viewFromHash\(\) \{[\s\S]*?\n  \}/);
  assert.ok(m && f, 'ROUTES and viewFromHash found');
  const ctx = vm.createContext({ location: { hash: '' } });
  vm.runInContext('var ROUTES = ' + m[1] + ';\n' + f[0], ctx);
  return id => { ctx.location.hash = id === null ? '' : '#' + id; return vm.runInContext('viewFromHash()', ctx); };
}
check('d1 the route ids of app.js:18 are the 21 this test lists', () => {
  const src = read('app.js'), start = src.indexOf('const routes={');
  assert.ok(start >= 0, 'routes table found');
  const ids = [...src.slice(start + 'const routes={'.length, src.indexOf('};', start)).matchAll(/(?:^|,)(\w+):\[/g)].map(m => m[1]);
  assert.deepEqual(ids, ORIGINAL_IDS);
});
check('d2 every one of them opens its own view in index.html (odds opens Trends); an unknown id opens Home, so classic.html#<id> lands on the same view', () => {
  const view = routeTable(), PAGE = js.slice(js.indexOf('var PAGE = {'), js.indexOf('function viewFromHash'));
  for (const id of ORIGINAL_IDS) {
    const want = id === 'odds' ? 'trends' : id;
    assert.equal(view(id), want, '#' + id);
    assert.ok(new RegExp('\\b' + want + ': \\{ title: ').test(PAGE), 'PAGE entry for ' + want);
  }
  for (const id of ['nothing', 'Home', 'constructor', '__proto__', '']) assert.equal(view(id), 'home', JSON.stringify(id));
  assert.equal(view(null), 'home');
});

// ---------------------------------------------------------------- e, f: the fixture and the unchanged files
check('e the fixture is the original page, byte for byte (sha256 of 801a987:app/index.html), and is not the redirect', () => {
  const b = readBuf(FIXTURE);
  assert.equal(sha256(b), CLASSIC_SHA);
  assert.ok(b.toString('utf8').includes('app.js?v=ui-3'), 'loads app.js');
  assert.notEqual(sha256(b), sha256(readBuf('classic.html')), 'classic.html differs from the fixture');
});
check('f app.js, style.css and both workflows are byte-identical to the baseline (sha256)', () => {
  for (const [f, h] of Object.entries(PINS)) {
    if (f.startsWith('.github/') && !fs.existsSync(path.join(app, f))) continue;   // a checkout without the workflows skips them, as the older tests do
    assert.equal(sha256(readBuf(f)), h, f);
  }
});
check('f2 the publish workflow still copies classic.html, app.js and style.css (it is unchanged, so the redirect page is published)', () => {
  const yml = read('.github/workflows/espn-publish.yml');
  assert.ok(/\bcp\b[^\n]*\bclassic\.html\b/.test(yml), 'classic.html is on a cp line');
  assert.ok(/\bcp\b[^\n]*\bapp\.js\b/.test(yml) && /\bcp\b[^\n]*\bstyle\.css\b/.test(yml), 'app.js and style.css are on cp lines');
  assert.equal(yml.includes('scripts/fixtures'), false, 'the fixture is not published');
});

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) { console.log('FAILED'); process.exitCode = 1; } else console.log('ALL PASS');
