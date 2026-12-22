// Test of scripts/run-tests.mjs. The runner is copied into temporary folders with fake tests, so the real suite never runs from here.
// Also checks that every --self-test a workflow runs is in the runner's list.
// Run from app/:  node scripts/test-run-tests.mjs
// Node built-ins only (python3 for the fake Python tests). One PASS line per check; exit code 1 on any failure.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { discover } from './run-tests.mjs';

const app = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const runner = fs.readFileSync(path.join(app, 'scripts/run-tests.mjs'), 'utf8');

let failed = 0, passed = 0;
function check(name, fn) {
  try { fn(); passed++; console.log('PASS ' + name); }
  catch (e) { failed++; console.log('FAIL ' + name + ': ' + (e && e.message ? e.message.split('\n')[0] : e)); }
}

const temps = [];
// A temporary repository: the runner (with any [from, to] edits) and the given scripts. Returns a function that runs it.
function fake(files, edits = []) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fffl-run-tests-'));
  temps.push(dir);
  fs.mkdirSync(path.join(dir, 'scripts'));
  let source = runner;
  for (const [from, to] of edits) { assert.ok(source.includes(from), 'runner has ' + from); source = source.replace(from, to); }
  for (const [f, body] of Object.entries({ ...files, 'run-tests.mjs': source })) fs.writeFileSync(path.join(dir, 'scripts', f), body);
  const run = (...args) => {
    const r = spawnSync(process.execPath, [path.join(dir, 'scripts/run-tests.mjs'), ...args], { cwd: os.tmpdir(), encoding: 'utf8', timeout: 60_000 });
    const lines = r.stdout.trim().split('\n');
    return { status: r.status, lines, last: lines.at(-1), stderr: r.stderr };
  };
  run.log = f => fs.readFileSync(path.join(dir, '.test-output', f), 'utf8');
  run.logs = () => fs.readdirSync(path.join(dir, '.test-output')).sort();
  return run;
}

const OK = "console.log('checked');\n";

check('all passing: finds validate.mjs, test-*, *-test.py and self-tests; one log each; PASS n/n, exit 0', () => {
  const run = fake({
    'validate.mjs': OK,
    'test-a.mjs': "import fs from 'node:fs';\nfs.accessSync('scripts/test-a.mjs');\nconsole.log('ran from the root');\n",
    'test-b.py': "import os, sys\nprint(os.environ['PYTHONDONTWRITEBYTECODE'], repr(sys.stdin.read()))\n",
    'thing-test.py': "print('mentions --self-test but is a test file')\n",
    'thing.py': "import sys\ndef self_test():\n    print('self', sys.argv[1:])\nself_test()\n",
    'helper.py': "raise SystemExit(1)\n"
  });
  const r = run('--offline');
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.last, 'PASS 5/5');
  assert.deepEqual(r.lines.slice(0, -1).sort(), ['ok scripts/test-a.mjs', 'ok scripts/test-b.py', 'ok scripts/thing-test.py', 'ok scripts/thing.py --self-test', 'ok scripts/validate.mjs']);
  assert.deepEqual(run.logs(), ['test-a.mjs.log', 'test-b.py.log', 'thing-test.py.log', 'thing.py.self-test.log', 'validate.mjs.log']);
  assert.equal(run.log('test-b.py.log'), "1 ''\n");
  assert.equal(run.log('thing.py.self-test.log'), "self ['--self-test']\n");
});

check('a failing test, a silent one and a test that only defines a function each fail the run, with the reason', () => {
  const run = fake({
    'test-ok.mjs': OK,
    'test-bad.mjs': "console.error('broken');\nprocess.exit(3);\n",
    'test-blank.py': "print('  ')\n",
    'test-define.mjs': 'export function testSomething() { throw new Error("never called"); }\n'
  });
  const r = run();
  assert.equal(r.status, 1);
  assert.equal(r.last, 'FAIL 3 of 4');
  assert.deepEqual(r.lines.slice(0, -1).sort(), ['FAIL scripts/test-bad.mjs (exit code 3)', 'FAIL scripts/test-blank.py (no output)', 'FAIL scripts/test-define.mjs (no output)', 'ok scripts/test-ok.mjs']);
  assert.equal(run.log('test-bad.mjs.log'), 'broken\n');
});

check('a test that runs too long is killed and fails', () => {
  const r = fake({ 'test-hang.mjs': "console.log('start');\nsetTimeout(() => {}, 600000);\n" }, [['TIMEOUT_MS = 120_000', 'TIMEOUT_MS = 1000']])();
  assert.equal(r.status, 1);
  assert.deepEqual(r.lines, ['FAIL scripts/test-hang.mjs (timed out)', 'FAIL 1 of 1']);
});

check('--only runs the matching tests and clears the logs of the earlier run', () => {
  const run = fake({ 'test-a.mjs': OK, 'test-b.mjs': OK });
  assert.equal(run().last, 'PASS 2/2');
  const r = run('--only', 'test-b');
  assert.deepEqual(r.lines, ['ok scripts/test-b.mjs', 'PASS 1/1']);
  assert.deepEqual(run.logs(), ['test-b.mjs.log']);
});

check('--only with no match or no pattern, an unknown flag, and no tests at all are errors', () => {
  const run = fake({ 'test-a.mjs': OK });
  for (const args of [['--only', 'nothing'], ['--only'], ['--only', '--offline'], ['--olny', 'test-a'], ['test-a']]) {
    const r = run(...args);
    assert.notEqual(r.status, 0, args.join(' '));
    assert.ok(r.stderr.startsWith('run-tests: '), args.join(' ') + ': ' + r.stderr);
  }
  assert.notEqual(fake({})().status, 0, 'no tests');
});

check('--offline skips the tests in the network list and says so', () => {
  const run = fake({ 'test-a.mjs': OK, 'test-net.mjs': OK }, [['const NETWORK = [];', "const NETWORK = ['scripts/test-net.mjs'];"]]);
  assert.deepEqual(run('--offline').lines, ['skip scripts/test-net.mjs (needs the network)', 'ok scripts/test-a.mjs', 'PASS 1/1']);
  assert.equal(run().last, 'PASS 2/2');
});

check('every --self-test a workflow runs is in the runner\'s list', () => {
  const listed = new Set(discover().map(t => t.name));
  const dir = path.join(app, '.github/workflows');
  const named = new Set();
  let loops = 0;
  for (const f of fs.readdirSync(dir)) {
    const yml = fs.readFileSync(path.join(dir, f), 'utf8');
    let understood = 0;
    for (const m of yml.matchAll(/python3 (scripts\/[\w-]+\.py) --self-test/g)) { named.add(m[1]); understood++; }
    for (const m of yml.matchAll(/for script in ([\w\s-]+?)\s+do\s+python3 "scripts\/\$\{script\}\.py" --self-test/g)) {
      for (const s of m[1].trim().split(/\s+/)) named.add('scripts/' + s + '.py');
      understood++; loops++;
    }
    assert.equal(yml.split('--self-test').length - 1, understood, f + ': a --self-test in a form this check does not read');
  }
  assert.ok(named.size >= 11 && loops >= 1, 'found ' + named.size + ' scripts and ' + loops + ' loops');
  for (const s of named) assert.ok(listed.has(s + ' --self-test'), s);
});

for (const dir of temps) fs.rmSync(dir, { recursive: true, force: true });
console.log((failed ? 'FAIL' : 'PASS') + ': ' + passed + ' passed, ' + failed + ' failed');
if (failed) process.exitCode = 1;
