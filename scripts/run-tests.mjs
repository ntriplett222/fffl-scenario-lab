// Runs every test in scripts/ and every --self-test check, four at a time. Node built-ins only.
// Run from anywhere:  node scripts/run-tests.mjs [--only <pattern>] [--offline]
// Each test's full output goes to .test-output/<file>.log (self-tests: <file>.self-test.log).
// A test fails on a non-zero exit, on no output at all (it checked nothing) or after TIMEOUT_MS.
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const SELF = fileURLToPath(import.meta.url);
const root = path.resolve(path.dirname(SELF), '..');
const out = path.join(root, '.test-output');
const PARALLEL = 4;
const TIMEOUT_MS = 120_000;
const NETWORK = [];   // test names that need the network: --offline skips them
const SLOW_FIRST = ['scripts/espn-projected-lineups.py --self-test'];   // started first, to keep the whole run short

const isTestFile = f => f === 'validate.mjs' || /^test-.*\.(mjs|py)$/.test(f) || /-test\.py$/.test(f);

export function discover() {
  const files = fs.readdirSync(path.join(root, 'scripts')).sort();
  const tests = files.filter(isTestFile).map(f => ({ name: 'scripts/' + f, file: 'scripts/' + f, args: [], log: f + '.log' }));
  const selfTests = files
    .filter(f => f.endsWith('.py') && !isTestFile(f) && /self[-_]test/.test(fs.readFileSync(path.join(root, 'scripts', f), 'utf8')))
    .map(f => ({ name: 'scripts/' + f + ' --self-test', file: 'scripts/' + f, args: ['--self-test'], log: f + '.self-test.log' }));
  const rank = t => SLOW_FIRST.includes(t.name) ? 0 : 1;
  return [...tests, ...selfTests].sort((a, b) => rank(a) - rank(b));
}

// Resolves to '' on success, or to the reason for the failure.
function run(test) {
  return new Promise(resolve => {
    const log = path.join(out, test.log);
    const fd = fs.openSync(log, 'w');
    const child = spawn(test.file.endsWith('.py') ? 'python3' : process.execPath, [test.file, ...test.args],
      { cwd: root, stdio: ['ignore', fd, fd], env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1' } });
    fs.closeSync(fd);
    let timedOut = false;
    const timer = setTimeout(() => { timedOut = true; child.kill('SIGKILL'); }, TIMEOUT_MS);
    const done = reason => { clearTimeout(timer); resolve(reason); };
    child.on('error', e => done('could not start: ' + e.message));
    child.on('exit', (status, signal) => {
      if (timedOut) done('timed out');
      else if (status !== 0) done(signal ? 'killed by ' + signal : 'exit code ' + status);
      else done(fs.readFileSync(log, 'utf8').trim() ? '' : 'no output');
    });
  });
}

async function main(argv) {
  let only = null, offline = false;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--offline') offline = true;
    else if (argv[i] === '--only' && argv[i + 1] && !argv[i + 1].startsWith('--')) only = argv[++i];
    else throw new Error(argv[i] === '--only' ? '--only needs a pattern' : 'unknown argument: ' + argv[i]);
  }
  let tests = discover().filter(t => only === null || t.name.includes(only));
  const skipped = offline ? tests.filter(t => NETWORK.includes(t.name)) : [];
  tests = tests.filter(t => !skipped.includes(t));
  for (const t of skipped) console.log('skip ' + t.name + ' (needs the network)');
  if (!tests.length) throw new Error('no test to run' + (only === null ? '' : ' for --only ' + only));

  fs.mkdirSync(out, { recursive: true });
  for (const f of fs.readdirSync(out)) if (f.endsWith('.log')) fs.rmSync(path.join(out, f));
  let next = 0, failed = 0;
  const worker = async () => {
    while (next < tests.length) {
      const test = tests[next++];
      const reason = await run(test);
      if (reason) failed++;
      console.log(reason ? 'FAIL ' + test.name + ' (' + reason + ')' : 'ok ' + test.name);
    }
  };
  await Promise.all(Array.from({ length: PARALLEL }, worker));
  console.log(failed ? 'FAIL ' + failed + ' of ' + tests.length : 'PASS ' + tests.length + '/' + tests.length);
  if (failed) process.exitCode = 1;
}

// Run only when started directly, so the test can import discover().
if (process.argv[1] && fs.realpathSync(process.argv[1]) === SELF) {
  main(process.argv.slice(2)).catch(e => { console.error('run-tests: ' + e.message); process.exitCode = 2; });
}
