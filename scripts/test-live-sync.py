"""Offline integration test using synthetic private and public ESPN responses."""
import importlib.util,json,unittest
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
def load(name,file):
 spec=importlib.util.spec_from_file_location(name,ROOT/'scripts'/file); mod=importlib.util.module_from_spec(spec);spec.loader.exec_module(mod);return mod
S=load('sync','espn-sync.py');T=load('lineup_tests','test-espn-lineups.py')
class SyncTest(unittest.TestCase):
 def test_live_publication_inputs(self):
  league,future,ids=T.payloads();base=T.BASE
  board={'week':{'number':13},'season':{'year':2026,'type':2},'events':[{'competitions':[{'status':{'type':{'state':'in'} if i==1 else {'state':'pre','name':'STATUS_SCHEDULED'},'period':2,'clock':450},'competitors':[{'team':{'id':str(i)}},{'team':{'id':str(i+1)}}]}]} for i in range(1,29,2)]}
  teams={'sports':[{'leagues':[{'teams':[{'team':{'id':str(i)}} for i in range(1,33)]}]}]}
  packet,preview=S.prepare(base,lambda views,week=None:future[week] if week else league,lambda path,args:board if path=='scoreboard' else teams)
  self.assertIsNone(packet);self.assertEqual(preview['liveModel']['week'],13);self.assertEqual(len(preview['liveModel']['teams']),12);self.assertEqual(preview['liveModel']['teams']['dak']['state'],'live');self.assertEqual(preview['liveModel']['teams']['dak']['starterCount'],6);self.assertEqual(preview['nflCoverage']['gameStates']['in'],1)
if __name__=='__main__':unittest.main()
