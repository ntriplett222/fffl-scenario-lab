// FFFL-09a host test: the release candidate. The hybrid is served as index.html, the original is kept unchanged as classic.html.
// Static checks only: classic.html is byte-identical to the original (801a987:index.html), every relative file either page loads is on the
// publish allowlist of .github/workflows/espn-publish.yml and exists, the original's 21 route ids resolve in the hybrid (odds -> trends,
// unknown -> home; the real ROUTES table and viewFromHash() are run in a vm), no "hybrid preview" wording in user-visible strings, and the
// links between the two pages point the right way.
// Run from app/:  node scripts/test-hybrid-release.mjs
// Node built-ins only. One PASS line per check; exit code 1 on any failure.
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { resolveTokens } from './css-tokens.mjs';

const app = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const readBuf = f => fs.readFileSync(path.join(app, f));
const read = f => readBuf(f).toString('utf8');
const sha256 = b => crypto.createHash('sha256').update(b).digest('hex');
const code = src => src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '').replace(/\s\/\/ .*$/gm, '');   // JS source without comments
const noHtmlComments = src => src.replace(/<!--[\s\S]*?-->/g, '');

let failed = 0, passed = 0;
function check(name, fn) {
  try { fn(); passed++; console.log('PASS ' + name); }
  catch (e) { failed++; console.log('FAIL ' + name + ': ' + (e && e.message ? e.message.split('\n')[0] : e)); }
}

const CLASSIC_SHA = '0f1e2739e181be732ff3d952a9cce5fcf8c03d15694abac4f517a1c569ef8bee';   // 801a987:app/index.html, the original
const ORIGINAL_IDS = ['home', 'standings', 'rankings', 'results', 'overview', 'odds', 'seeding', 'impact', 'team', 'schedule', 'rooting', 'scenario',
  'frontoffice', 'foleague', 'fodraft', 'fomoves', 'folineups', 'foluck', 'foopportunity', 'foawards', 'updates'];
// FFFL-UI10b: classic.html is now a redirect page; the original's bytes are kept in scripts/fixtures/classic-original.html and every check
// that compared the original (sha, loaded files, inline icon) reads that fixture instead.
const CLASSIC_FIXTURE = 'scripts/fixtures/classic-original.html';
const index = read('index.html'), classic = read(CLASSIC_FIXTURE);
const hybridJs = fs.readdirSync(app).filter(f => /^hybrid-.*\.js$/.test(f)).sort();
const js = read('hybrid-preview.js');

// ---------------------------------------------------------------- the two pages
check('the kept copy of the original (scripts/fixtures/classic-original.html) is the original, byte for byte (sha256 of 801a987:index.html)', () => {
  assert.equal(sha256(readBuf(CLASSIC_FIXTURE)), CLASSIC_SHA);
});
check('the pages exist under their release names and hybrid-preview.html is gone', () => {
  assert.ok(fs.existsSync(path.join(app, 'index.html')) && fs.existsSync(path.join(app, 'classic.html')));
  assert.equal(fs.existsSync(path.join(app, 'hybrid-preview.html')), false);
  assert.ok(index.includes('id="ported-page"') && index.includes('hybrid-preview.js'), 'index.html is the hybrid');
  assert.ok(classic.includes('app.js?v=ui-3'), 'the fixture is the original');
  assert.ok(read('classic.html').includes("location.replace('index.html'"), 'classic.html is the redirect page');
});

// ---------------------------------------------------------------- publish allowlist
const yml = read('.github/workflows/espn-publish.yml');
const allow = [];   // relative paths (globs allowed) the "Build allowlisted public website" step copies into _site
for (const line of yml.split('\n')) {
  const m = line.match(/\bcp\s+([^;]+?)\s+_site\/(\S*?)\s*(?:;|$)/);
  if (!m) continue;
  for (const t of m[1].trim().split(/\s+/)) allow.push(m[2] + path.posix.basename(t));   // the path the file has inside _site (destination folder + file name)
}
const globRe = p => new RegExp('^' + p.split('*').map(s => s.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('[^/]*') + '$');
const isAllowed = p => allow.some(a => a === p || globRe(a).test(p));
const refPath = s => s.split('#')[0].split('?')[0];
const isLocal = s => !/^([a-z][a-z0-9+.-]*:|\/\/|#)/i.test(s);
function loads(html) {
  const out = [];
  for (const m of html.matchAll(/<script\b[^>]*\bsrc="([^"]+)"/g)) if (isLocal(m[1])) out.push(refPath(m[1]));
  for (const m of html.matchAll(/<link\b[^>]*\bhref="([^"]+)"/g)) if (isLocal(m[1])) out.push(refPath(m[1]));
  return out;
}
// Literal paths in fetch/getJSON/soft/importScripts/new Worker calls. A literal without a query string that is followed by "+" is a prefix the
// script extends at run time ('data/history/' + file, 'data/history/week-' + n + '.json'): { p, prefix: true }. Comments are not stripped (minified code).
const fetched = f => {
  const src = read(f), out = [];
  for (const m of src.matchAll(/\b(?:fetch|getJSON|soft|importScripts)\(\s*'([^']+)'(\s*\+)?/g)) {
    if (isLocal(m[1])) out.push({ p: refPath(m[1]), prefix: !!m[2] && !m[1].includes('?') });
  }
  for (const m of src.matchAll(/new Worker\(\s*'([^']+)'/g)) out.push({ p: refPath(m[1]), prefix: false });
  return out;
};

check('the publish allowlist has the cp lines for the pages, the hybrid scripts and the data files', () => {
  assert.ok(allow.length >= 20, 'parsed ' + allow.length + ' entries');
  for (const f of ['data/season-2026.json', 'data/embedded.js', 'data/history/index.json', 'data/history/week-12.json', 'data/front-office.json']) assert.ok(isAllowed(f), f);
  for (const bad of ['data/data/embedded.js', 'data/history/data/history/index.json']) assert.equal(allow.includes(bad), false, 'destination folder doubled: ' + bad);
  for (const f of ['index.html', 'classic.html', 'hybrid-preview.css', 'hybrid-preview.js', 'hybrid-scenario.js', 'hybrid-league.js', 'hybrid-frontoffice.js',
    'hybrid-managers.js', 'hybrid-impact.js', 'hybrid-data.js',
    'hybrid-playout.js', 'playout.css']) assert.ok(isAllowed(f), f);
});
for (const [name, html] of [['index.html', index], ['classic-original.html (fixture)', classic]]) {
  check(name + ': every script and stylesheet it loads is on the allowlist and exists', () => {
    const files = loads(html);
    assert.ok(files.length >= 8, 'found ' + files.length + ' references');
    for (const f of files) {
      assert.ok(isAllowed(f), 'not on the publish allowlist: ' + f);
      assert.ok(fs.existsSync(path.join(app, f)), 'missing on disk: ' + f);
    }
  });
}
check('every fetch, importScripts and Worker path in the scripts both pages load is on the allowlist and exists', () => {
  const scripts = new Set(['sim-worker.js']);
  for (const f of [...loads(index), ...loads(classic)]) if (f.endsWith('.js') && f !== 'data/embedded.js') scripts.add(f);
  for (const f of hybridJs) scripts.add(f);
  let n = 0;
  for (const s of scripts) {
    for (const { p, prefix } of fetched(s)) {
      n++;
      if (prefix) {
        assert.ok(allow.some(a => a.startsWith(p)), s + ': no allowlist entry starts with ' + p);
        assert.ok(fs.statSync(path.join(app, path.dirname(p))).isDirectory(), s + ': missing directory for ' + p);
      } else {
        assert.ok(isAllowed(p), s + ': not on the publish allowlist: ' + p);
        assert.ok(p === 'data/espn-current.json' || fs.existsSync(path.join(app, p)), s + ': missing on disk: ' + p);   // espn-current.json is optional: espn-publish.yml removes it after the final week (:112-114, :151)
      }
    }
  }
  assert.ok(n >= 10, 'found ' + n + ' fetch paths');
  for (const p of ['data/season-2026.json', 'data/espn-current.json', 'data/odds-history.json', 'data/front-office.json', 'data/recovered-live-preview.json', 'data/history/index.json', 'data/history/week-12.json']) {
    assert.ok(isAllowed(p), p);
  }
});

// ---------------------------------------------------------------- routes: the original's ids open the matching hybrid view
function routeTable() {
  const m = js.match(/var ROUTES = (\{[\s\S]*?\});/), f = js.match(/function viewFromHash\(\) \{[\s\S]*?\n  \}/);
  assert.ok(m && f, 'ROUTES and viewFromHash found');
  const ctx = vm.createContext({ location: { hash: '' } });
  vm.runInContext('var ROUTES = ' + m[1] + ';\n' + f[0], ctx);
  return id => { ctx.location.hash = id === null ? '' : '#' + id; return vm.runInContext('viewFromHash()', ctx); };
}
check('the original has the 21 route ids this test lists (app.js:18)', () => {
  const src = read('app.js'), start = src.indexOf('const routes={');
  assert.ok(start >= 0);
  const ids = [...src.slice(start + 'const routes={'.length, src.indexOf('};', start)).matchAll(/(?:^|,)(\w+):\[/g)].map(m => m[1]);
  assert.deepEqual(ids, ORIGINAL_IDS);
  assert.equal(ids.length, 21);
});
check('all 21 original ids open the matching hybrid view (odds opens Trends, the others the same id)', () => {
  const view = routeTable(), PAGE = js.slice(js.indexOf('var PAGE = {'), js.indexOf('function viewFromHash'));
  for (const id of ORIGINAL_IDS) {
    const want = id === 'odds' ? 'trends' : id;
    assert.equal(view(id), want, '#' + id);
    assert.ok(new RegExp('\\b' + want + ': \\{ title: ').test(PAGE), 'PAGE entry for ' + want);
  }
  assert.equal(view('trends'), 'trends');
  assert.equal(view('managers'), 'managers');
});
check('an unknown id, an empty hash and object property names show Home', () => {
  const view = routeTable();
  for (const id of ['nothing', 'Home', 'ODDS', 'hybrid-preview', 'constructor', '__proto__', 'toString', 'hasOwnProperty', '']) assert.equal(view(id), 'home', JSON.stringify(id));
  assert.equal(view(null), 'home');
});

// ---------------------------------------------------------------- no "preview" wording in the UI
check('no "hybrid preview" or preview tag in the page: title, markup, noscript text and CSS', () => {
  const visible = noHtmlComments(index);
  assert.ok(/<title>FFFL Scenario Lab<\/title>/.test(visible), 'static title');
  assert.equal(/hybrid preview/i.test(visible), false, 'index.html text');
  assert.equal(/preview-tag/.test(visible), false, 'tag markup');
  assert.equal(/preview-tag/.test(resolveTokens(read('hybrid-preview.css'))), false, 'tag CSS');
  assert.ok(/<noscript>[\s\S]*?<\/noscript>/.test(visible) && !/preview/i.test(visible.match(/<noscript>[\s\S]*?<\/noscript>/)[0]), 'noscript text');
});
check('page titles are "<view> · FFFL Scenario Lab" for all 24 pages; no "hybrid preview" in any string of the scripts', () => {
  const PAGE = js.slice(js.indexOf('var PAGE = {'), js.indexOf('function viewFromHash'));
  const titles = [...PAGE.matchAll(/title: '([^']*)'/g)].map(m => m[1]);
  assert.equal(titles.length, 24);
  for (const t of titles) assert.ok(t === 'FFFL Scenario Lab' || /^[^·]+ · FFFL Scenario Lab$/.test(t), t);
  assert.equal(titles.filter(t => t === 'FFFL Scenario Lab').length, 1, 'only Home has the bare name');
  for (const f of hybridJs) assert.equal(/hybrid preview/i.test(code(read(f))), false, f);
});

// ---------------------------------------------------------------- links
check('no link, string or comment in the hybrid page or scripts targets hybrid-preview.html', () => {
  for (const f of ['index.html', ...hybridJs]) assert.equal(read(f).includes('hybrid-preview.html'), false, f);
});
// FFFL-UI10b: nothing in the hybrid links to the original any more; every in-app link targets index.html#<id>.
check('no link in index.html targets classic.html; every in-app link targets index.html#<id>', () => {
  const anchors = [...noHtmlComments(index).matchAll(/<a\b[^>]*\bhref="([^"]+)"[^>]*>([^<]*)<\/a>/g)].map(m => ({ href: m[1], text: m[2] }));
  assert.ok(anchors.length >= 27, 'found ' + anchors.length + ' anchors (27 expected: skip link, 7 nav, 4 Playoffs chips, 3 Teams chips, 4 League chips, 8 Front Office chips)');
  for (const a of anchors) {
    assert.equal(/classic\.html/i.test(a.href), false, 'link to the original: ' + a.text + ' -> ' + a.href);
    assert.equal(/original app/i.test(a.text), false, 'original-app link text: ' + a.text);
    if (/^index\.html/.test(a.href)) assert.ok(/^index\.html#\w+$/.test(a.href), 'in-app link: ' + a.text + ' -> ' + a.href);
  }
  assert.equal(noHtmlComments(index).includes('classic.html'), false, 'no classic.html anywhere in the markup');
  assert.equal(/orig-link|trends-link|page-head-links/.test(noHtmlComments(index)), false, 'no orig-link, trends-link or page-head-links markup');
  assert.equal(js.includes('trends-link'), false, 'showView sets no trends-link fragment');
});
check('the link table, the Front Office fallback and the grades link follow the same rule', () => {
  assert.equal(js.includes("home: 'classic.html',"), false, 'no L.home entry');
  const strings = [...code(js).matchAll(/'(?:index|classic)\.html[^']*'/g)].map(m => m[0]);
  assert.ok(strings.length >= 20, 'found ' + strings.length + ' link strings');
  for (const s of strings) assert.ok(/^'index\.html#\w+'$/.test(s), s);   // only index.html#<id>; classic.html is a redirect page now
  const fo = read('hybrid-frontoffice.js');
  assert.equal(code(fo).includes('classic.html'), false, 'Front Office fallback no longer opens classic.html');
  assert.ok(fo.includes("else { location.hash = '#' + id; window.scrollTo(0, 0); }"), 'Front Office fallback sets the hash');
  assert.ok(read('hybrid-league.js').includes("gradesHref: 'index.html#foleague',"), 'grades link');
});

// ---------------------------------------------------------------- tab icon (FFFL-09b)
// FFFL-UI9b: index.html links the icon as a file (assets/favicon.png); the file holds the bytes of classic.html's inline icon, which stays as it was.
check('index.html has exactly one tab icon link, inside <head>, linking assets/favicon.png whose bytes equal the icon inlined in classic.html', () => {
  const FILE_TAG = '<link rel="icon" type="image/png" href="assets/favicon.png">';
  const PREFIX = '<link rel="icon" type="image/png" href="data:image/png;base64,';
  assert.equal([...index.matchAll(/<link\b[^>]*\brel=["']?(?:shortcut )?icon\b/gi)].length, 1, 'one icon link tag in index.html');
  assert.equal(index.split(FILE_TAG).length - 1, 1, 'the icon link tag occurs once in index.html');
  const at = index.indexOf(FILE_TAG);
  assert.ok(at > index.indexOf('<head>') && at < index.indexOf('</head>'), 'icon link is inside <head>');
  assert.equal(index.includes('data:image/'), false, 'index.html holds no data:image URI');
  assert.equal(classic.split(PREFIX).length - 1, 1, 'classic.html keeps its one inline icon link');
  const start = classic.indexOf(PREFIX) + PREFIX.length, end = classic.indexOf('">', start);
  assert.ok(end - start > 1000, 'classic.html icon data is complete');
  const want = Buffer.from(classic.slice(start, end), 'base64'), got = readBuf('assets/favicon.png');
  assert.equal(got.length, want.length);
  assert.ok(got.equals(want), 'assets/favicon.png differs from the decoded classic.html icon');
});

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) { console.log('FAILED'); process.exitCode = 1; } else console.log('ALL PASS');
