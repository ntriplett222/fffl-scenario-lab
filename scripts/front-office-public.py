#!/usr/bin/env python3
"""Publish only derived fantasy performance views. No source payloads, IDs, claim records or timestamps of transactions."""
import json,sys,os,math,tempfile,datetime,importlib.util
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
def load(name):
    spec=importlib.util.spec_from_file_location(name,ROOT/'scripts'/f'{name}.py'); m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m);return m
def require(ok,msg):
    if not ok:raise ValueError(msg)
def take(d,keys):return {k:d[k] for k in keys if k in d}
SUMMARY='points wins losses ties allPlayExpectedWins scheduleLuckWins pointsAgainst pointsBySource startsBySource lineupsCovered lineupsWithProvisionalScores recoverablePoints lineupEfficiencyPct hindsightReversibleLosses hindsightTieInsteadOfLoss hindsightTieToWins draftPicks keepers draftedOriginalStintsStarted draftRoundPeerMeanDelta executedAcquisitionItems observedAcquisitionStints acquisitionStintsStarted acquisitionStintsNeverStarted observedDepartures departuresCorroborated departuresStartedElsewhere pairedReplacementComparisons tradeComparisons observedRosterStints observedBenchPlayerWeeks knownBenchPoints unknownBenchPlayerWeeks acquisitionUtilizationPct'.split()
def build(bundle,report,base,A):
    out,detail=A.analyze(bundle,report,base)
    names={e['playerId']:e.get('playerName') for r in bundle['rosters'] for e in r['entries'] if e.get('playerName')}
    def name(p):return names.get(p,'Player name unavailable')
    rows={(r['week'],r['team']):r for r in bundle['rosters']};scores,_,_=A.resolve_scores(bundle)
    pub={}
    for t,s in out['teams'].items():
        d=detail[t]; weeks=[]
        for w in d['weeks']:
            wk=w['week'];r=rows[wk,t]; opt=w['optimal'];actual={e['playerId'] for e in r['entries'] if e['role']=='starter'};best={e['playerId'] for e in opt['assignment']} if opt else set();
            def player(p):
                val,source=scores[wk,t,p];return {'name':name(p),'points':val,'provisional':source=='pool_zero_provisional'}
            item=take(w,'week actual opponent opponentPoints result allPlayExpectedWin recoverable hindsightReversibleLoss hindsightTieInsteadOfLoss hindsightTieToWin provisionalActiveScores missingStarterScores'.split());item.update(optimalPoints=opt['points'] if opt else None,swapIn=[player(p) for p in sorted(best-actual)] if opt else [],swapOut=[player(p) for p in sorted(actual-best)] if opt else []);weeks.append(item)
        draft=[dict(name=name(x['playerId']),**take(x,'pick round keeper originalStintStarts originalStintPoints originalStintWeeks roundPeerMean roundPeerDelta'.split())) for x in d['draft']]
        stints=[dict(name=name(x['playerId']),**take(x,'source firstObservedWeek lastObservedWeek rosteredWeeks starts starterPoints benchWeeks benchPoints missingBenchScores provisionalScores'.split())) for x in d['stints']]
        drops=[dict(name=name(x['playerId']),replacement=name(x['replacementPlayerId']) if x['replacementPlayerId'] is not None else None,**take(x,'firstAbsentWeek throughWeek evidence otherTeamStarterPoints otherTeamStarts replacementStarterPoints replacementStarts observedProductionGap'.split())) for x in d['departures']]
        trades=[dict(received=[name(p) for p in x['incoming']],surrendered=[name(p) for p in x['outgoing']],**take(x,'fromWeek throughWeek receivedStarterPoints surrenderedStarterPoints observedProductionGap evidenceSource'.split())) for x in d['trades']]
        pub[t]={'summary':take(s,SUMMARY),'weeks':weeks,'draft':draft,'stints':stints,'departures':drops,'trades':trades}
    result={**take(out,'schemaVersion season completedWeek scoreCoverage poolComparisons decisionTimeVerified failedClaimVisibilityVerified method limitations'.split()),'generatedAt':datetime.datetime.now(datetime.timezone.utc).isoformat(),'teams':pub}
    if all('observedAcquisitionStints' in x['summary'] for x in result['teams'].values()):
        result=load('front-office-assessment').assess(bundle,result,A)
        result=load('front-office-grades').apply(result,bundle,detail,A)
    validate(result,base);return result

def validate(p,base):
    require(p['schemaVersion']==1 and p['season']==base['season'] and p['completedWeek']==base['completedWeek'],'snapshot mismatch')
    require(set(p['teams'])=={t['id'] for t in base['teams']},'team mismatch')
    done=p['completedWeek'];forbidden={'playerId','eventId','eventIds','timestamps','owner','owners','members','cookie','swid','espn_s2','eligibleSlots','poolCandidate','projection','transactionId'}
    def walk(v):
        if isinstance(v,dict):
            require(not forbidden.intersection(v),'private field');[walk(x) for x in v.values()]
        elif isinstance(v,list):[walk(x) for x in v]
        elif isinstance(v,float):require(math.isfinite(v),'nonfinite number')
    walk(p)
    for t,d in p['teams'].items():
        s=d['summary'];require([w['week'] for w in d['weeks']]==list(range(1,done+1)),'week mismatch');require(abs(sum(s['pointsBySource'].values())-s['points'])<.02,'source mismatch');require(s['wins']+s['losses']+s['ties']==done,'record mismatch');require(abs(sum(w['actual'] for w in d['weeks'])-s['points'])<.02,'weekly points mismatch');require(s['lineupsCovered']==sum(w['optimalPoints'] is not None for w in d['weeks']),'lineup coverage mismatch')
        # A tie flips to a win only on a tied week with a known optimum; the season count sums the covered weeks.
        flags=[w.get('hindsightTieToWin',False) for w in d['weeks']];require(all(type(f) is bool for f in flags),'tie-to-win flag invalid')
        require(all(not f or (w['result']=='T' and w['optimalPoints'] is not None) for f,w in zip(flags,d['weeks'])),'tie-to-win flag on a week that is not a covered tie')
        require(s.get('hindsightTieToWins',0)==sum(f for f,w in zip(flags,d['weeks']) if w['optimalPoints'] is not None),'tie-to-win count mismatch')
        if 'assessment' in d:
            a=d['assessment'];require(a['verifiedFailedClaims'] is None and a['verifiedHistoricalPriority'] is None,'unverified claim or priority asserted');require(0<=a['priorSnapshotUnownedWaiverAcquisitions']<=a['otherTeamWaiverAcquisitions'],'waiver snapshot counts invalid');require(0<=a['positionDraftCompared']<=a['nonKeeperPicks'],'draft coverage mismatch');require(all(a[k] is None or 0<=a[k]<=100 for k in ('draftOutcomePercentile','lineupOutcomePercentile','outcomeIndex')),'outcome percentile invalid');require(a['criticalReversibleLosses']<=a['criticalGames']<=done,'close game counts invalid');require(0<=a.get('criticalTieToWins',0)<=a['criticalGames'],'close tie-to-win count invalid')
    if p.get('gradingMethod'):load('front-office-grades').validate(p)
    return True

def self_test():
    load('front-office-grades').self_test()
    load('front-office-draft-context-test').run(load('front-office-draft-context'))
    class Fake:
        @staticmethod
        def analyze(b,r,base):
            summary=dict(points=10,wins=0,losses=0,ties=1,pointsBySource={'draft':10},lineupsCovered=1,hindsightReversibleLosses=0,hindsightTieInsteadOfLoss=0,hindsightTieToWins=1)
            w=dict(week=1,actual=10,opponent='a',opponentPoints=10,result='T',optimal={'points':12,'assignment':[{'slot':0,'playerId':2}]},recoverable=2,hindsightReversibleLoss=False,hindsightTieInsteadOfLoss=False,hindsightTieToWin=True)
            return dict(schemaVersion=1,season=2026,completedWeek=1,teams={'a':summary}),{'a':dict(weeks=[w],draft=[],stints=[],departures=[],trades=[])}
        @staticmethod
        def resolve_scores(b):return {(1,'a',1):(10,'weekly_stat'),(1,'a',2):(12,'weekly_stat')},{},{}
    b={'rosters':[dict(week=1,team='a',entries=[dict(playerId=1,playerName='Example A',role='starter'),dict(playerId=2,playerName='Example B',role='bench')])]};base=dict(season=2026,completedWeek=1,teams=[{'id':'a'}]);p=build(b,{},base,Fake);assert p['teams']['a']['weeks'][0]['swapIn'][0]['name']=='Example B';assert 'playerId' not in json.dumps(p)
    # The tie-to-win week flag and season count pass through; tampered payloads are rejected for the stated reason.
    from copy import deepcopy
    assert p['teams']['a']['weeks'][0]['hindsightTieToWin'] is True and p['teams']['a']['summary']['hindsightTieToWins']==1 and validate(p,base)
    def rejects(change,why):
        q=deepcopy(p);change(q['teams']['a'])
        try:validate(q,base)
        except ValueError as e:assert why in str(e),(why,str(e))
        else:raise AssertionError('accepted: '+why)
    def set_week(**kw):return lambda d:d['weeks'][0].update(kw)
    rejects(set_week(result='W'),'not a covered tie')
    rejects(set_week(result='L'),'not a covered tie')
    rejects(set_week(hindsightTieToWin=1),'flag invalid')
    rejects(lambda d:d['summary'].update(hindsightTieToWins=0),'count mismatch')
    rejects(lambda d:d['summary'].update(hindsightTieToWins=2),'count mismatch')
    rejects(lambda d:d['summary'].pop('hindsightTieToWins'),'count mismatch')
    rejects(lambda d:(d['weeks'][0].update(optimalPoints=None),d['summary'].update(lineupsCovered=0,hindsightTieToWins=0)),'not a covered tie')
    q=deepcopy(p);q['teams']['a']['weeks'][0].update(result='L',hindsightTieToWin=False);q['teams']['a']['summary'].update(wins=0,losses=1,ties=0,hindsightTieToWins=0);assert validate(q,base)
    q=deepcopy(p);q['teams']['a']['assessment']=dict(verifiedFailedClaims=None,verifiedHistoricalPriority=None,priorSnapshotUnownedWaiverAcquisitions=0,otherTeamWaiverAcquisitions=0,positionDraftCompared=0,nonKeeperPicks=0,draftOutcomePercentile=None,lineupOutcomePercentile=None,outcomeIndex=None,criticalGames=1,criticalReversibleLosses=0,criticalTieToWins=1);assert validate(q,base)
    rejects(lambda d:d.update(assessment=dict(q['teams']['a']['assessment'],criticalTieToWins=2)),'close tie-to-win count invalid')
    p['teams']['a']['playerId']=123
    try:validate(p,base)
    except ValueError:pass
    else:raise AssertionError('privacy check failed')
    print('PASS: derived payload, substitution evidence, private-field rejection, reconciliation, tie-to-win pass-through and tampered flag or count rejection')

def main():
    collector = load('espn-collector')
    base = json.loads((ROOT / 'data/season-2026.json').read_text())
    bundle, report = load('front-office-reconstruct').reconstruct(collector, load('front-office-audit'), base)
    public = build(bundle, report, base, load('front-office-analytics'))
    settings = collector.fetch(['mSettings'])['settings']
    impact = load('front-office-injury-impact')
    screened = impact.screening(bundle, base)
    evidence = impact.grading_evidence(bundle, base, settings, screened)
    adjusted = load('front-office-injury-grade-preview').publish_grades(public, base, evidence)
    load('front-office-draft-context').apply(adjusted, bundle, screened[0], settings, impact.F)
    validate(adjusted, base)
    dest = ROOT / 'data/front-office.json'
    raw = json.dumps(adjusted, allow_nan=False, separators=(',', ':'))
    with tempfile.NamedTemporaryFile(mode='w', encoding='utf-8', dir=dest.parent, delete=False) as tmp:
        try:
            tmp.write(raw)
            tmp.close()
            os.replace(tmp.name, dest)
        finally:
            Path(tmp.name).unlink(missing_ok=True)
    teams = adjusted['teams'].values()
    reviewed = sum(t['lineupGrading']['coverage']['usable'] for t in teams)
    changed = sum(t['lineupGrading']['coverage']['changedBenchmark'] for t in teams)
    print(f'PASS: Published {len(teams)} report cards through Week {adjusted["completedWeek"]}. '
          f'{reviewed} team-weeks had a verified comparison and {changed} benchmarks changed.')

if __name__=='__main__':
    if sys.argv[1:]==['--self-test']:self_test()
    elif not sys.argv[1:]:
        try:main()
        except Exception:sys.exit('FAIL: Front Office collection/validation failed; no private details logged.')
    else:sys.exit('Invalid arguments')
