"""Focused offline tests for the join between the 7D.1 audit and published grades."""
from copy import deepcopy
import importlib.util
from io import StringIO
from pathlib import Path
import unittest

spec = importlib.util.spec_from_file_location('preview', Path(__file__).with_name('front-office-injury-grade-preview.py'))
P = importlib.util.module_from_spec(spec)
spec.loader.exec_module(P)


def fixture():
    base = dict(season=2026, completedWeek=2, teams=[dict(id='a', name='Team A'), dict(id='b',name='Team B')],
                weeks=[dict(week=1,games=[dict(a='a',b='b',scoreA=60,scoreB=70)]),
                       dict(week=2,games=[dict(a='a',b='b',scoreA=90,scoreB=110)])])
    public = dict(season=2026,completedWeek=2,teams={})
    for team, other, actual, opponent, opt in [('a','b',[60,90],[70,110],[100,100]),('b','a',[70,110],[60,90],[100,120])]:
        public['teams'][team] = dict(draft=[dict(pick=i,keeper=False,originalStintPoints=1,
            roundPeerMean=1,roundPeerDelta=0) for i in range(1,4)],stints=[],trades=[],departures=[],
            assessment=dict(readinessPct=90),weeks=[dict(week=i+1,opponent=other,actual=actual[i],
            opponentPoints=opponent[i],optimalPoints=opt[i],provisionalActiveScores=0) for i in range(2)])
    P.G.apply(public)
    events = [dict(team='a',week=1,game='game1',player=name,status='out',locked=True,source='official review')
              for name in ('QB A','RB A')]
    events.append(dict(team='b',week=1,game='game1',player='WR B',status='unresolved',locked=False,source='review'))
    data = {P.EVENT:events, P.LINEUP:[dict(team='a',week=1,fixedStarters=['QB A','RB A'],actual=60,
            unrestricted=100,constrained=80,hindsightGapRemoved=20,remainingGap=20,provisionalActiveScores=0)],
            P.REPORT:[dict(season=2026,throughWeek=2,nflGames=2,knownCasesPassed=True,gradeChanges=0,
                           lineupComparisons=1,statusCounts={'out':2,'unresolved':1})]}
    return public, base, data


class PreviewTests(unittest.TestCase):
    def test_weighted_grades_and_read_only(self):
        p,b,a = fixture()
        original = deepcopy((p,b,a))
        out = P.preview(p,b,a)
        one = next(t for t in out['teams'] if t['id']=='a')
        two = next(t for t in out['teams'] if t['id']=='b')
        self.assertEqual((one['lineup']['current']['score'],one['lineup']['adjusted']['score']), (72,81.82))
        self.assertEqual(one['overall']['adjusted']['score'],80.34)
        self.assertEqual(one['coverage']['verifiedExit'],1)
        self.assertEqual(one['weightedGap'],30)
        self.assertEqual(two['coverage']['open'],1)
        self.assertEqual(two['coverage']['verifiedExit'],0)
        self.assertEqual(two['overall']['current']['score'],two['overall']['adjusted']['score'])
        self.assertEqual((p,b,a),original)
        self.assertEqual(out['weeks'][0]['players'],['QB A','RB A'])

    def test_missing_scores_preserve_unscored_season(self):
        p,b,a = fixture()
        p['teams']['a']['weeks'][0]['optimalPoints']=None
        P.G.apply(p)
        a[P.LINEUP][0].update(unrestricted=None, constrained=None, reason='incomplete_lineup_or_scores')
        t = next(r for r in P.preview(p,b,a)['teams'] if r['id']=='a')
        self.assertEqual((t['coverage']['verifiedExit'],t['coverage']['usable'],t['coverage']['graded']),(1,0,1))
        self.assertIsNone(t['lineup']['adjusted']['score'])
        self.assertIsNone(t['overall']['adjusted']['score'])

    def test_no_injuries_reproduce_all_grades(self):
        p,b,a = fixture()
        a[P.EVENT].clear()
        a[P.LINEUP].clear()
        a[P.REPORT][0].update(statusCounts={},lineupComparisons=0)
        r = P.preview(p,b,a)
        self.assertFalse(r['weeks'])
        for t in r['teams']:
            self.assertEqual(t['lineup']['current'],t['lineup']['adjusted'])
            self.assertEqual(t['overall']['current'],t['overall']['adjusted'])

    def test_stale_incomplete_or_duplicate_inputs_stop(self):
        def changes(p,b,a):
            return [
                lambda: a[P.REPORT][0].update(throughWeek=1),
                lambda: a[P.LINEUP].append(a[P.LINEUP][0]),
                lambda: a[P.EVENT].append(a[P.EVENT][0]),
                lambda: a[P.LINEUP][0].update(unrestricted=101),
                lambda: a[P.LINEUP][0].update(constrained=58),
                lambda: a[P.LINEUP][0].update(fixedStarters=['QB A']),
                lambda: a[P.LINEUP].clear(),
                lambda: a[P.EVENT][0].update(status='returned'),
                lambda: a[P.EVENT][0].update(source=None),
                lambda: p['teams']['a']['weeks'][0].update(actual=64),
                lambda: p['teams']['a']['reportCard']['overall'].update(score=98),
                lambda: p['teams']['a']['weeks'].pop()]
        for i in range(len(changes(*fixture()))):
            with self.subTest(case=i):
                p,b,a=fixture()
                changes(p,b,a)[i]()
                with self.assertRaises(P.PreviewError):
                    P.preview(p,b,a)
        with self.assertRaises(P.PreviewError):
            P.read_audit(StringIO('unrelated line\n'))

    def test_published_grades_reproduce_preview_and_preserve_roster_facts(self):
        p,b,a = fixture()
        prior = deepcopy((p,b,a))
        baseline = P.preview(p,b,a)
        published = P.publish_grades(p,b,a)
        team = published['teams']['a']
        w = team['weeks'][0]
        self.assertEqual(team['reportCard']['categories']['lineups']['score'],81.82)
        self.assertEqual(team['reportCard']['overall']['score'],80.34)
        self.assertEqual((w['optimalPoints'],w['verifiedExit']['optimalPoints'],w['actual']), (100,80,60))
        self.assertEqual((w['outcomeGrade']['score'],w['verifiedExit']['originalGrade']['score']), (75,60))
        self.assertEqual([z['name'] for z in w['verifiedExit']['starters']],['QB A','RB A'])
        self.assertEqual(team['seasonReview']['strengths'],['roster','lineups'])
        self.assertEqual(team['lineupGrading']['originalLineup']['score'],72)
        self.assertNotIn('verifiedExit', published['teams']['b']['weeks'][0])
        self.assertEqual(published['teams']['b']['weeks'][0],p['teams']['b']['weeks'][0])
        self.assertEqual(P.original_snapshot(published),p)
        self.assertEqual(P.publish_grades(published,b,a),published)
        self.assertEqual(P.preview(published,b,a),dict(baseline,publicIsAdjusted=True))
        self.assertEqual((p,b,a),prior)

    def test_unusable_and_zero_gap_comparisons(self):
        p,b,a = fixture()
        a[P.LINEUP][0].update(unrestricted=None,constrained=None,reason='incomplete_lineup_or_scores')
        w = P.publish_grades(p,b,a)['teams']['a']['weeks'][0]
        self.assertIsNone(w['verifiedExit']['optimalPoints'])
        self.assertEqual(w['outcomeGrade'],p['teams']['a']['weeks'][0]['outcomeGrade'])
        a[P.LINEUP][0].update(unrestricted=100,constrained=100,hindsightGapRemoved=0,remainingGap=40)
        t = P.publish_grades(p,b,a)['teams']['a']
        self.assertEqual(t['lineupGrading']['coverage']['changedBenchmark'],0)
        self.assertEqual(t['weeks'][0]['outcomeGrade']['score'],60)

    def test_ties_share_rank(self):
        rows = [{'lineup':{'adjusted':{'score':s}}} for s in (90,90,87,None)]
        P.rank(rows,'lineup','adjusted')
        self.assertEqual([r['lineup']['adjusted'].get('rank') for r in rows],[1,1,3,None])


if __name__ == '__main__':
    unittest.main()
