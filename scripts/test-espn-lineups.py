"""Offline regression tests for empty starter positions. No credentials/network."""
import copy, importlib.util, json, unittest
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
spec=importlib.util.spec_from_file_location('live', ROOT/'scripts/espn-live-preview.py')
L=importlib.util.module_from_spec(spec); spec.loader.exec_module(L); C=L.C; P=L.P
# This fixture exercises Week 13 with Week 14 still available for forecasts.
BASE=json.loads((ROOT/'data/history/week-12.json').read_text())

def entry(i, week=13, projection=8.85, slot=0, actual=None, pro=1):
    stats=[] if projection is None else [{'statSourceId':1,'statSplitTypeId':1,'scoringPeriodId':week,'appliedTotal':projection}]
    if actual is not None: stats.append({'statSourceId':0,'statSplitTypeId':1,'scoringPeriodId':week,'appliedTotal':actual})
    return {'playerId':i,'lineupSlotId':slot,'playerPoolEntry':{'player':{'id':i,'proTeamId':pro,'stats':stats}}}

def side(count,week=13):
    return {'rosterForCurrentScoringPeriod':{'entries':[entry(i+1,week) for i in range(count)]+[entry(50,week,90,20),entry(51,week,90,21)]},'totalPointsLive':0,'totalProjectedPointsLive':round(count*8.85,4)}

def payloads():
    # Reproduce the season baseline using synthetic ESPN-shaped responses.
    ids={t['id']:i+1 for i,t in enumerate(BASE['teams'])}; schedule=[]
    for w in BASE['weeks']:
        for g in w['games']:
            h={'teamId':ids[g['a']]}; a={'teamId':ids[g['b']]}; row={'home':h,'away':a,'matchupPeriodId':w['week']}
            if w['week']<=BASE['completedWeek']:
                h['totalPoints']=g['scoreA'];a['totalPoints']=g['scoreB'];row['winner']='HOME' if g['scoreA']>g['scoreB'] else 'AWAY' if g['scoreA']<g['scoreB'] else 'TIE'
            schedule.append(row)
    teams=[]
    for t in BASE['teams']:
        rec=BASE['standingsCheck'][t['id']]; teams.append({'id':ids[t['id']],'name':t['name'],'record':{'overall':{'wins':rec['wins'],'losses':rec['losses'],'ties':rec['ties'],'pointsFor':rec['pf'],'pointsAgainst':rec['pa']}}})
    league={'teams':teams,'schedule':schedule,'status':{'currentMatchupPeriod':BASE['completedWeek']+1},'settings':{'scheduleSettings':{'matchupPeriodCount':BASE['regularSeasonWeeks'],'playoffTeamCount':7,'playoffSeedingRule':'TOTAL_POINTS_SCORED'}}}
    future={}
    for week in range(BASE['completedWeek']+1,BASE['regularSeasonWeeks']+1):
        q=copy.deepcopy(league)
        for g in q['schedule']:
            if g['matchupPeriodId']==week:
                for k in ('home','away'):
                    count=6 if g[k]['teamId']==ids['dak'] and week==13 else 9
                    g[k].update(side(count,week))
        future[week]=q
    return league,future,ids

class LineupTests(unittest.TestCase):
    def test_six_starters(self):
        s=side(6); self.assertEqual(len(C.occupied_starters(s,13)),6)
        l=L.classify(s,13,{1},{1:('pre',1.)}); self.assertEqual(l['state'],'pregame'); self.assertEqual(l['starterCount'],6); self.assertAlmostEqual(l['projected'],53.1)
    def test_full_and_empty(self):
        for count in (9,0):
            s=side(count); self.assertEqual(len(C.occupied_starters(s,13)),count); self.assertEqual(L.classify(s,13,{1},{1:('pre',1.)})['state'],'pregame')
    def test_placeholder(self):
        s=side(6);s['rosterForCurrentScoringPeriod']['entries'].append({'playerId':0,'lineupSlotId':2});self.assertEqual(len(C.occupied_starters(s,13)),6)
    def test_missing_roster(self):
        for s in ({},{'rosterForCurrentScoringPeriod':{}},{'rosterForCurrentScoringPeriod':{'entries':None}}):
            with self.assertRaises(C.CheckError): C.occupied_starters(s,13)
    def test_contradictory_empty(self):
        s=side(0);s['totalProjectedPointsLive']=50
        with self.assertRaises(C.CheckError): C.occupied_starters(s,13)
    def test_missing_projection(self):
        league,future,ids=payloads();g=next(g for g in future[13]['schedule'] if g['matchupPeriodId']==13 and ids['dak'] in (g['home']['teamId'],g['away']['teamId']));s=next(g[k] for k in ('home','away') if g[k]['teamId']==ids['dak']);s['rosterForCurrentScoringPeriod']['entries'][0]=entry(1,projection=None)
        with self.assertRaisesRegex(C.CheckError,'missing projection data'): P.build(BASE,lambda views,week=None: future[week] if week else league)
    def test_preview_six_then_restore_and_zero(self):
        league,future,ids=payloads();fetch=lambda views,week=None: future[week] if week else league
        a=P.build(BASE,fetch);self.assertAlmostEqual(a['projectionWeeks']['13']['teams']['dak']['starter'],53.1);self.assertAlmostEqual(a['projectionWeeks']['14']['teams']['dak']['starter'],79.65)
        g=next(g for g in future[13]['schedule'] if g['matchupPeriodId']==13 and ids['dak'] in (g['home']['teamId'],g['away']['teamId']));s=next(g[k] for k in ('home','away') if g[k]['teamId']==ids['dak'])
        s.update(side(0));a=P.build(BASE,fetch);self.assertEqual(a['projectionWeeks']['13']['teams']['dak']['starter'],0)
        s.update(side(9));a=P.build(BASE,fetch);self.assertAlmostEqual(a['projectionWeeks']['13']['teams']['dak']['starter'],79.65)
    def test_live_and_locked_partial(self):
        s=side(6);s['totalPointsLive']=12;s['totalProjectedPointsLive']=40
        self.assertEqual(L.classify(s,13,{1},{1:('in',.5)})['state'],'live')
        s['rosterForCurrentScoringPeriod']['entries']=[entry(i+1,actual=2) for i in range(6)];s['totalProjectedPointsLive']=12
        self.assertEqual(L.classify(s,13,{1},{1:('final',0.)})['state'],'locked')
        s['totalPointsLive']=13; self.assertEqual(L.classify(s,13,{1},{1:('final',0.)})['state'],'unavailable')
    def test_excess_starters(self):
        with self.assertRaises(C.CheckError): C.occupied_starters(side(10),13)

if __name__=='__main__': unittest.main()
