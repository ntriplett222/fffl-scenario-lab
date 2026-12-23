// Headless browser checks: node tests/browser/run.mjs [--root <folder>] [--only <pattern>]
// Serves the files the live site has (a check with prepare() gets its own copy of the app in the system's temporary folder), starts the installed Chromium and runs the checks in checks.mjs, four at a time. Node built-ins only.
// Prints one line per check and a summary line. Exit 0: all passed; 1: a check failed; 2: nothing could be run.
// CHROMIUM=<path> picks the browser. Details of failures are in .test-output/browser/results.txt.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { buildChecks } from './checks.mjs';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const OUT = path.join(REPO, '.test-output', 'browser');
const PARALLEL = 4;
const CHECK_MS = 45_000;    // one check
const TOTAL_MS = 170_000;   // the whole run
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp' };

const sleep = ms => new Promise(r => setTimeout(r, ms));
function usage(message) { console.error('browser checks: ' + message); process.exit(2); }

function options(argv) {
  let root = REPO, only = null;
  for (let i = 0; i < argv.length; i++) {
    const flag = argv[i], value = argv[i + 1];
    if (flag !== '--root' && flag !== '--only') usage('unknown argument: ' + flag);
    if (!value || value.startsWith('--')) usage(flag + ' needs a value');
    if (flag === '--root') root = path.resolve(value); else only = value;
    i++;
  }
  if (!fs.existsSync(path.join(root, 'index.html'))) usage('no index.html in ' + root);
  return { root: fs.realpathSync(root), only };
}

function findBrowser() {
  const runnable = f => { try { fs.accessSync(f, fs.constants.X_OK); return fs.statSync(f).isFile(); } catch { return false; } };
  if (process.env.CHROMIUM) return runnable(process.env.CHROMIUM) ? process.env.CHROMIUM : usage('CHROMIUM is not a program: ' + process.env.CHROMIUM);
  const folders = [...(process.env.PATH || '').split(path.delimiter).filter(Boolean), '/snap/bin'];
  for (const name of ['chromium', 'chromium-browser', 'google-chrome', 'google-chrome-stable']) {
    const found = folders.map(f => path.join(f, name)).find(runnable);
    if (found) return found;
  }
  return usage('no Chromium or Chrome found; set CHROMIUM=<path>');
}

// The files the live site has: what the website step of the publish workflow copies into _site/. Takes a URL path and gives the source
// file in the checked folder, or nothing when the site does not have it. Throws when the step or one of its cp lines cannot be read.
function published(root) {
  const text = fs.readFileSync(path.join(root, '.github', 'workflows', 'espn-publish.yml'), 'utf8').replace(/\r/g, '');
  const step = /- name: Build allowlisted public website\n([\s\S]*?)(?=\n\s*- (?:name|uses):|$)/.exec(text);
  if (!step) throw new Error('no "Build allowlisted public website" step');
  const copied = [];
  for (const line of step[1].split('\n').filter(l => /\bcp\b/.test(l) && !l.trim().startsWith('#'))) {
    const m = /^\s*(?:if \[ -f \S+ \]; then )?cp ([\w.*/ -]+?) _site\/((?:[\w.-]+\/)*)(?:; fi)?\s*$/.exec(line);
    if (!m || m[1].startsWith('-')) throw new Error('cannot read this line of the website step: ' + line.trim());
    for (const source of m[1].split(/ +/)) {
      const name = path.posix.basename(source).replace(/[.]/g, '\\.').replace(/\*/g, '[^/]*');
      copied.push({ url: new RegExp(`^/${m[2].replace(/[.]/g, '\\.')}${name}$`), folder: path.posix.dirname(source) });
    }
  }
  if (!copied.length) throw new Error('the website step copies no files');
  return url => {
    const found = copied.find(c => c.url.test(url));
    return found && path.join(found.folder, path.posix.basename(url));
  };
}

// The published files of the checked folder only, never cached, on a port the system picks.
function serve(root, site) {
  const server = http.createServer((req, res) => {
    const end = (status, type, body) => { res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store' }); res.end(req.method === 'HEAD' ? undefined : body); };
    try {
      let url = decodeURIComponent(new URL(req.url, 'http://x').pathname);
      if (url.endsWith('/')) url += 'index.html';
      const source = site(url);
      if (!source) throw new Error('not published');
      const real = fs.realpathSync(path.join(root, source));
      if (!real.startsWith(root + path.sep) || !fs.statSync(real).isFile()) throw new Error('outside');
      end(200, MIME[path.extname(real)] || 'application/octet-stream', fs.readFileSync(real));
    } catch { end(404, 'text/plain', 'Not found'); }
  });
  return new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', () => resolve(server)); });
}

// ---------------- the browser process and its clean-up ----------------
let chrome = null, profile = null;

// Every process whose command line names this run's own profile folder (helpers that left the browser's process group).
function strays() {
  let pids = [];
  try { pids = fs.readdirSync('/proc').filter(d => /^\d+$/.test(d)); } catch { return []; }
  return pids.filter(pid => { try { return fs.readFileSync(`/proc/${pid}/cmdline`, 'utf8').includes(profile); } catch { return false; } }).map(Number);
}

// Synchronous, so it also works from a signal handler and from process 'exit'.
function cleanUp() {
  if (!profile) return;
  const kill = pid => { try { process.kill(pid, 'SIGKILL'); } catch { /* already gone */ } };
  const nap = () => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 100);
  if (chrome?.pid) kill(-chrome.pid);
  for (let i = 0; i < 30; i++) {
    const left = strays();
    if (!left.length) break;
    left.forEach(kill);
    nap();
  }
  try { fs.rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); } catch (e) { console.error('browser checks: could not delete ' + profile + ': ' + e.message); }
  profile = null;
}

async function startBrowser(program) {
  profile = fs.mkdtempSync(path.join(OUT, 'profile-'));
  chrome = spawn(program, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check',
    '--disable-background-networking', '--disable-breakpad', '--hide-scrollbars', '--lang=en-US', 'about:blank'], { detached: true, stdio: ['ignore', 'ignore', 'pipe'] });
  const url = await new Promise((resolve, reject) => {
    let text = '';
    const timer = setTimeout(() => reject(new Error('the browser did not start in 30 s')), 30_000);
    chrome.once('error', reject);
    chrome.once('exit', code => { if (text !== null) reject(new Error(`the browser stopped at once (exit ${code}): ${text.slice(-500)}`)); });
    chrome.stderr.on('data', d => {
      if (text === null) return;
      text += d;
      const m = /DevTools listening on (ws:\S+)/.exec(text);
      if (m) { clearTimeout(timer); text = null; resolve(m[1]); }
    });
  });
  return connect(url);
}

// ---------------- DevTools protocol ----------------
async function connect(url) {
  const ws = new WebSocket(url), pending = new Map(), listeners = new Map();
  let nextId = 0;
  await new Promise((resolve, reject) => { ws.addEventListener('open', resolve, { once: true }); ws.addEventListener('error', () => reject(new Error('no DevTools connection')), { once: true }); });
  ws.addEventListener('message', event => {
    const m = JSON.parse(event.data);
    if (m.method) { listeners.get(m.sessionId)?.(m.method, m.params); return; }
    const call = pending.get(m.id);
    if (!call) return;
    pending.delete(m.id); clearTimeout(call.timer);
    if (m.error) call.reject(new Error(`${call.method}: ${m.error.message}`)); else call.resolve(m.result);
  });
  ws.addEventListener('close', () => { for (const c of pending.values()) { clearTimeout(c.timer); c.reject(new Error('the browser connection closed')); } pending.clear(); });
  const send = (method, params = {}, sessionId) => new Promise((resolve, reject) => {
    if (ws.readyState !== WebSocket.OPEN) { reject(new Error('the browser connection closed')); return; }
    const id = ++nextId, timer = setTimeout(() => { pending.delete(id); reject(new Error('no answer to ' + method)); }, 30_000);
    pending.set(id, { method, resolve, reject, timer });
    ws.send(JSON.stringify({ id, method, params, sessionId }));
  });
  return { send, listeners, close: () => ws.close() };
}

// One page in its own browser context (so no storage is shared), collecting everything that counts as an error.
async function openPage(browser, { base, width, height, allowed404 }) {
  const { browserContextId } = await browser.send('Target.createBrowserContext');
  const { targetId } = await browser.send('Target.createTarget', { url: 'about:blank', browserContextId, newWindow: true });
  const { sessionId } = await browser.send('Target.attachToTarget', { targetId, flatten: true });
  const send = (method, params) => browser.send(method, params, sessionId);
  const problems = [], requests = new Map(), sessions = [sessionId];
  let closed = false;
  const report = (kind, text) => problems.push(`${kind}: ${String(text).split('\n').slice(0, 4).join(' | ')}`);
  const listen = (method, p) => {
    if (method === 'Runtime.exceptionThrown') report('exception', p.exceptionDetails.exception?.description ?? p.exceptionDetails.text);
    else if (method === 'Runtime.consoleAPICalled' && (p.type === 'error' || p.type === 'assert')) report('console', p.args.map(a => a.value ?? a.description ?? a.type).join(' '));
    else if (method === 'Log.entryAdded' && p.entry.level === 'error' && p.entry.source !== 'network') report('log', p.entry.text);   // network errors: below
    else if (method === 'Network.requestWillBeSent') requests.set(p.requestId, p.request.url);
    else if (method === 'Network.responseReceived' && p.response.status >= 400) {
      requests.delete(p.requestId);   // the app may never read the body of an error answer, so it never "finishes"
      if (!(p.response.status === 404 && allowed404(p.response.url))) report('request', `HTTP ${p.response.status} ${p.response.url}`);
    }
    else if (method === 'Network.loadingFinished') requests.delete(p.requestId);
    else if (method === 'Network.loadingFailed') { if (!p.canceled) report('request', `${p.errorText} ${requests.get(p.requestId) ?? ''}`); requests.delete(p.requestId); }
    else if (method === 'Page.javascriptDialogOpening') { report('dialog', p.message); send('Page.handleJavaScriptDialog', { accept: true }).catch(() => {}); }
    else if (method === 'Target.attachedToTarget') {   // a web worker: its exceptions count too
      sessions.push(p.sessionId);
      browser.listeners.set(p.sessionId, listen);
      browser.send('Runtime.enable', {}, p.sessionId).catch(() => {});
      browser.send('Runtime.runIfWaitingForDebugger', {}, p.sessionId).catch(() => {});
    }
  };
  browser.listeners.set(sessionId, listen);
  for (const domain of ['Page', 'Runtime', 'Network', 'Log']) await send(domain + '.enable');
  await send('Target.setAutoAttach', { autoAttach: true, waitForDebuggerOnStart: true, flatten: true });
  const mobile = width < 900;
  await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile });
  await send('Emulation.setTouchEmulationEnabled', { enabled: mobile, maxTouchPoints: mobile ? 5 : 1 });
  await send('Emulation.setTimezoneOverride', { timezoneId: 'UTC' });
  await send('Emulation.setFocusEmulationEnabled', { enabled: true });

  // Runs a function in the page and returns its (awaited) value.
  const evaluate = async (fn, ...args) => {
    const r = await send('Runtime.evaluate', { expression: `(${fn})(${args.map(a => JSON.stringify(a)).join(',')})`, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
    return r.result.value;
  };
  // Waits until fn returns something truthy; fails with `what` after the time limit.
  const poll = async (what, fn, args = [], timeout = 20_000) => {
    const end = Date.now() + timeout;
    let last;
    while (!closed && Date.now() < end) {
      try { const value = await evaluate(fn, ...args); if (value) return value; } catch (e) { last = e; }
      await sleep(60);
    }
    throw new Error(what + (last ? ` (${last.message.split('\n')[0]})` : ''));
  };
  // Waits until nothing is being fetched and the element's content has stopped changing.
  const stable = async selector => {
    const end = Date.now() + 15_000;
    let last = null, same = 0;
    while (!closed && Date.now() < end) {
      const now = await evaluate(s => { const e = document.querySelector(s); return e ? e.textContent.length + ':' + e.innerHTML.length : 'none'; }, selector);
      same = now === last && !requests.size ? same + 1 : 0;
      last = now;
      if (same >= 2) return;
      await sleep(150);
    }
    throw new Error(`${selector} never stopped changing`);
  };
  const open = async (url, preload) => {
    if (preload) await send('Page.addScriptToEvaluateOnNewDocument', { source: preload });
    const r = await send('Page.navigate', { url: base + url });
    if (r.errorText) throw new Error(`cannot open ${url}: ${r.errorText}`);
    await poll(`${url} did not finish loading`, () => location.href !== 'about:blank' && document.readyState === 'complete');
  };
  const close = async () => {
    closed = true;
    sessions.forEach(s => browser.listeners.delete(s));
    await browser.send('Target.disposeBrowserContext', { browserContextId }).catch(() => {});
  };
  return { width, height, evaluate, poll, stable, open, close, problems };
}

// Resolves to [] on success, or to the reasons for the failure.
// A copy of the checked folder in the system's temporary folder, changed by the check's prepare(), with its own server. The checked folder is only read.
const copies = [];
const removeCopies = () => copies.splice(0).forEach(c => { c.server?.close(); c.server?.closeAllConnections(); fs.rmSync(c.dir, { recursive: true, force: true }); });
async function ownSite(root, prepare) {
  const copy = { dir: fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'fffl-copy-'))) };
  copies.push(copy);
  fs.cpSync(root, copy.dir, { recursive: true, filter: f => !['.git', '.test-output', 'node_modules'].includes(path.basename(f)) });
  prepare(copy.dir);
  copy.server = await serve(copy.dir, published(copy.dir));
  return { dir: copy.dir, base: `http://127.0.0.1:${copy.server.address().port}/` };
}

async function runCheck(browser, site, check, dir) {
  let page = null, timer, late = false;
  const work = (async () => {
    page = await openPage(browser, { ...site, width: check.width, height: check.height });
    if (late) { await page.close(); return []; }
    await check.run(page, dir);
    await sleep(100);   // let errors that are still on their way arrive
    return [];
  })().catch(e => [e.message.split('\n')[0]]);
  const limit = new Promise(resolve => { timer = setTimeout(() => { late = true; resolve([`not finished after ${CHECK_MS / 1000} s`]); }, CHECK_MS); });
  const failures = await Promise.race([work, limit]);
  clearTimeout(timer);
  const reasons = page ? [...page.problems, ...failures] : failures;
  await page?.close();
  return reasons;
}

async function main() {
  const { root, only } = options(process.argv.slice(2));
  let checks;
  try { checks = buildChecks(root).filter(c => only === null || c.name.includes(only)); } catch (e) { usage('cannot read the data in ' + root + ': ' + e.message); }
  if (!checks.length) usage('no check matches --only ' + only);
  let site;
  try { site = published(root); } catch (e) { usage('cannot read the published file list in ' + root + ': ' + e.message); }
  const program = findBrowser();

  for (const [signal, code] of [['SIGINT', 130], ['SIGTERM', 143], ['SIGHUP', 129]]) process.on(signal, () => { cleanUp(); process.exit(code); });
  process.on('exit', cleanUp);
  process.on('exit', removeCopies);
  fs.mkdirSync(OUT, { recursive: true });
  const details = path.join(OUT, 'results.txt');
  fs.writeFileSync(details, `root ${root}\n`);

  // A data file the publish workflow copies only when it exists may be missing; the app then gets a 404 for it.
  const workflow = path.join(root, '.github', 'workflows', 'espn-publish.yml');
  const optional = new Set([...fs.readFileSync(workflow, 'utf8').matchAll(/if \[ -f (data\/[\w.-]+) \]/g)].map(m => '/' + m[1]));

  const done = new Set();
  let failed = 0, server, browser;
  const finish = (check, reasons) => {
    if (done.has(check)) return;
    done.add(check);
    if (reasons.length) { failed++; fs.appendFileSync(details, `\nFAIL ${check.name}\n  ${reasons.join('\n  ')}\n`); }
    console.log(reasons.length ? `FAIL ${check.name} (${reasons[0].slice(0, 200)})` : `ok ${check.name}`);
  };
  const summary = () => console.log(failed ? `FAIL ${failed} of ${checks.length}` : `PASS ${checks.length}/${checks.length}`);
  const overall = setTimeout(() => {
    checks.forEach(c => finish(c, [`overall time limit of ${TOTAL_MS / 1000} s reached`]));
    summary();
    process.exit(1);
  }, TOTAL_MS);

  try {
    server = await serve(root, site);
    const base = `http://127.0.0.1:${server.address().port}/`;
    const allowed404 = folder => url => { const p = new URL(url).pathname; return optional.has(p) && !fs.existsSync(path.join(folder, p)); };
    browser = await startBrowser(program);
    let next = 0;
    const worker = async () => {
      while (next < checks.length) {
        const check = checks[next++];
        const run = async () => {
          const own = check.prepare ? await ownSite(root, check.prepare) : { dir: root, base };
          return runCheck(browser, { base: own.base, allowed404: allowed404(own.dir) }, check, own.dir);
        };
        finish(check, await run().catch(e => [e.message]));
      }
    };
    await Promise.all(Array.from({ length: PARALLEL }, worker));
    summary();
    if (failed) process.exitCode = 1;
  } catch (e) {
    console.error('browser checks: ' + e.message);
    process.exitCode = 2;
  } finally {
    clearTimeout(overall);
    browser?.close();
    server?.closeAllConnections();
    server?.close();
    removeCopies();
    cleanUp();
  }
}

main();
