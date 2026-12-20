"""FFFL-PS4: every bot commit of "ESPN Refresh and Publish" says who started the run and what the post-season collector found.

Runs the collector step's and the publish step's own `run:` text from .github/workflows/espn-publish.yml in bash -e (GitHub's
default shell), with stub python3, node and git, and checks the exact commit message for each path. Real git then commits one
message, to show the body survives git's cleanup. How GitHub evaluates `run-name` is proven only on live runs; here its text is pinned.
"""
import os,re,shutil,subprocess,tempfile,unittest
from datetime import datetime,timezone
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
YML=(ROOT/'.github'/'workflows'/'espn-publish.yml').read_text(encoding='utf-8')
COLLECTOR='Collect post-season data and lineup checks'
PUBLISH='Validate and publish sanitized league data'
CLEAN='Clean temporary input'
RUN_NAME="run-name: ${{ inputs.scheduled_poll && 'ESPN publish - scheduled poll' || format('ESPN publish - {0} by {1}', github.event_name, github.actor) }}"
PASS_LINE='PASS: post-season W15 collected; tiers 4/4/4; lineups 12/12; ESPN records count 3-4 games'
STAMP=re.compile(r'\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z')

def steps(text):
 """Split the jobs' step lists on '      - ' as test-ui-phase9b.mjs does; a line indented less than a step's body ends the list."""
 out,cur=[],None
 for line in text.splitlines():
  if line.startswith('      - '):cur=[line];out.append(cur)
  elif cur is not None:
   if line.strip() and not line.startswith('        '):cur=None
   else:cur.append(line)
 return out
def step(name):
 found=[s for s in steps(YML) if s[0]=='      - name: '+name]
 assert len(found)==1,name;return found[0]
def run_block(s):
 i=s.index('        run: |');body=[]
 for line in s[i+1:]:
  if line.strip() and not line.startswith('          '):break
  body.append(line[10:])
 return '\n'.join(body).rstrip('\n')+'\n'
def script(name,front_office='',scheduled=''):
 text=run_block(step(name)).replace('${{ inputs.refresh_front_office }}',front_office).replace('${{ inputs.scheduled_poll }}',scheduled)
 assert '${{' not in text,name+': an expression the test does not know is left in run:';return text

STUBS={
 'python3':'''#!/bin/bash
if [ "$1" = scripts/espn-postseason.py ] && [ "$2" != --install ]; then
  printf '%s' "$STUB_COLLECTOR_STDOUT"
  if [ -n "$STUB_COLLECTOR_STDERR" ]; then printf '%s\\n' "$STUB_COLLECTOR_STDERR" >&2; fi
  exit "$STUB_COLLECTOR_EXIT"
fi
printf '%s\\n' "$*" >> "$STUB_LOG/python3.log"
exit 0
''',
 'node':'''#!/bin/bash
exit 0
''',
 'git':'''#!/bin/bash
printf '%s\\n' "$*" >> "$STUB_LOG/git.log"
case "$1" in
  diff) exit "$STUB_GIT_DIFF" ;;
  ls-files) exit 1 ;;
  commit) if [ "$2" = -F ]; then cp "$3" "$STUB_LOG/commit-message.txt"; fi; exit 0 ;;
esac
exit 0
''',
}

class Run:
 """One job: optionally the collector step, then the publish step, sharing RUNNER_TEMP like the real job."""
 def __init__(self,test,*,event='workflow_dispatch',actor='ntriplett222',scheduled='true',front_office='',collector=True,
              stdout=PASS_LINE+'\n',stderr='',code=0,staged=True):
  self.tmp=Path(tempfile.mkdtemp(prefix='ps4-'));test.addCleanup(shutil.rmtree,self.tmp,True)
  self.bin,self.log,self.temp,self.work=(self.tmp/d for d in ('bin','log','runner-temp','work'))
  for d in (self.bin,self.log,self.temp,self.work):d.mkdir()
  for n,body in STUBS.items():p=self.bin/n;p.write_text(body,encoding='utf-8');p.chmod(0o755)
  self.output=self.tmp/'github-output.txt';self.output.write_text('',encoding='utf-8')
  self.env={'PATH':str(self.bin)+os.pathsep+os.environ.get('PATH','/usr/bin:/bin'),'HOME':str(self.tmp),'LC_ALL':'C',
   'RUNNER_TEMP':str(self.temp),'GITHUB_OUTPUT':str(self.output),'GITHUB_EVENT_NAME':event,'GITHUB_ACTOR':actor,
   'GITHUB_RUN_NUMBER':'1234','GITHUB_RUN_ID':'20123456789','GITHUB_RUN_ATTEMPT':'1','POLL_MINUTES':'auto','SCHEDULED_POLL':scheduled,
   'STUB_LOG':str(self.log),'STUB_COLLECTOR_STDOUT':stdout,'STUB_COLLECTOR_STDERR':stderr,'STUB_COLLECTOR_EXIT':str(code),
   'STUB_GIT_DIFF':'1' if staged else '0'}
  self.before=now()
  self.collector=self.bash(script(COLLECTOR)) if collector else None
  self.publish=self.bash(script(PUBLISH,front_office,scheduled)) if self.collector is None or self.collector.returncode==0 else None
  self.after=now()
 def bash(self,text):
  f=self.tmp/'step.sh';f.write_text(text,encoding='utf-8')
  return subprocess.run(['bash','--noprofile','--norc','-e',str(f)],cwd=self.work,env=self.env,capture_output=True,text=True,timeout=60)
 def message(self):
  p=self.log/'commit-message.txt';return p.read_text(encoding='utf-8') if p.exists() else None
 def note(self):return self.temp/'fffl-postseason-note.txt'
def now():return datetime.now(timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ')

class ProvenanceTest(unittest.TestCase):
 def stamped(self,r,msg):
  """Return msg with its Collected time replaced by <T>, after checking the time falls inside the run."""
  m=re.search(r'^Collected: (.*)$',msg,re.M);self.assertIsNotNone(m,msg)
  self.assertRegex(m.group(1),STAMP);self.assertTrue(r.before<=m.group(1)<=r.after,(r.before,m.group(1),r.after))
  return msg.replace(m.group(1),'<T>')
 def ok(self,r):
  for p in (r.collector,r.publish):
   if p is not None:self.assertEqual(p.returncode,0,p.stdout+p.stderr)

 def test_01_scheduled_poll_with_collector(self):
  r=Run(self);self.ok(r)
  self.assertIn(PASS_LINE,r.collector.stdout,'the collector line is still printed to the run log')
  self.assertEqual(self.stamped(r,r.message()),'Record ESPN playoff odds poll\n\nTrigger: scheduled poll (Cloudflare scheduler)\n'
   'Run: 1234 (id 20123456789), event workflow_dispatch, attempt 1\nCollected: <T>\nCollector: '+PASS_LINE+'\n')
  self.assertEqual(r.output.read_text(encoding='utf-8'),'deploy=true\n')
  self.assertIn('commit -F '+str(r.temp/'fffl-commit-message.txt'),(r.log/'git.log').read_text(encoding='utf-8'))
 def test_02_manual_dispatch_with_collector(self):
  r=Run(self,scheduled='false');self.ok(r)
  self.assertEqual(self.stamped(r,r.message()),'Record ESPN playoff odds poll\n\nTrigger: other (workflow_dispatch by ntriplett222)\n'
   'Run: 1234 (id 20123456789), event workflow_dispatch, attempt 1\nCollected: <T>\nCollector: '+PASS_LINE+'\n')
 def test_03_push_without_collector(self):
  r=Run(self,event='push',scheduled='',collector=False);self.ok(r)
  self.assertEqual(r.message(),'Record ESPN playoff odds poll\n\nTrigger: other (push by ntriplett222)\n'
   'Run: 1234 (id 20123456789), event push, attempt 1\n','no Collected or Collector line when the collector did not run')
 def test_04_front_office_via_workflow_call(self):
  r=Run(self,scheduled='false',front_office='true',collector=False);self.ok(r)
  self.assertEqual(r.message(),'Publish Front Office manager analytics\n\nTrigger: other (workflow_dispatch by ntriplett222)\n'
   'Run: 1234 (id 20123456789), event workflow_dispatch, attempt 1\n')
 def test_05_no_change_makes_no_commit(self):
  r=Run(self,staged=False);self.ok(r)
  self.assertIsNone(r.message());self.assertNotIn('commit',(r.log/'git.log').read_text(encoding='utf-8'))
  self.assertEqual(r.output.read_text(encoding='utf-8'),'deploy=false\n')
 def test_06_failing_collector_fails_the_step_with_its_code_and_writes_no_note(self):
  for code in (1,3):
   r=Run(self,stdout='',stderr='FAIL: Unexpected response/schema or local file error; no raw response logged.',code=code)
   self.assertEqual(r.collector.returncode,code);self.assertIn('FAIL: Unexpected',r.collector.stderr)
   self.assertFalse(r.note().exists());self.assertIsNone(r.publish)
 def test_07_collector_text_is_not_expanded_by_the_shell(self):
  line='PASS: post-season W15 $(touch pwned) `touch pwned2` $HOME %s %d \\n; lineups 12/12'
  r=Run(self,stdout=line+'\nsecond line ignored\n');self.ok(r)
  self.assertTrue(self.stamped(r,r.message()).endswith('\nCollector: '+line+'\n'),r.message())
  self.assertEqual(sorted(p.name for p in r.work.iterdir()),[],'no file was created by collector text')
 def test_08_collector_without_output(self):
  r=Run(self,stdout='');self.ok(r)
  self.assertTrue(self.stamped(r,r.message()).endswith('\nCollected: <T>\nCollector: (no output)\n'))
 def test_09_skip_line_is_recorded_as_is(self):
  r=Run(self,stdout='SKIP: regular season in progress\n');self.ok(r)
  self.assertTrue(r.message().endswith('\nCollector: SKIP: regular season in progress\n'))
 def test_10_real_git_keeps_the_body(self):
  git=shutil.which('git');self.assertIsNotNone(git,'git is needed for this check')
  r=Run(self);self.ok(r);repo=r.tmp/'repo';repo.mkdir()
  env={'PATH':os.environ.get('PATH','/usr/bin:/bin'),'HOME':str(r.tmp),'GIT_CONFIG_GLOBAL':os.devnull,'GIT_CONFIG_NOSYSTEM':'1',
   'GIT_AUTHOR_NAME':'t','GIT_AUTHOR_EMAIL':'t@example.invalid','GIT_COMMITTER_NAME':'t','GIT_COMMITTER_EMAIL':'t@example.invalid'}
  g=lambda *a:subprocess.run([git,*a],cwd=repo,env=env,capture_output=True,text=True,check=True).stdout
  g('init','-q');g('commit','-q','--allow-empty','-F',str(r.log/'commit-message.txt'))
  self.assertEqual(g('log','-1','--format=%B'),r.message()+'\n')
  self.assertEqual(g('log','-1','--format=%s'),'Record ESPN playoff odds poll\n')
 def test_11_workflow_text(self):
  lines=YML.splitlines()
  self.assertEqual(lines[0],'name: ESPN Refresh and Publish');self.assertEqual(lines[1],RUN_NAME)
  self.assertIn("        if: github.event_name == 'workflow_dispatch' && inputs.refresh_espn",step(COLLECTOR))
  self.assertIn('          SCHEDULED_POLL: ${{ inputs.scheduled_poll }}',step(PUBLISH))
  clean=run_block(step(CLEAN)) if '        run: |' in step(CLEAN) else next(l for l in step(CLEAN) if l.startswith('        run: '))
  for f in ('fffl-sync','fffl-postseason.json','fffl-postseason-out.txt','fffl-postseason-note.txt','fffl-commit-message.txt'):
   self.assertIn('"$RUNNER_TEMP/'+f+'"',clean,f)
  self.assertEqual(YML.count('git commit '),1,'one commit command, with -F');self.assertNotIn('git commit -m',YML)
if __name__=='__main__':unittest.main()
