"""Phase 5: evidence-limited roster outcome assessment; no private records emitted."""
from collections import defaultdict, Counter
from statistics import mean
import math

POSITIONS={0:'QB',2:'RB',4:'WR',6:'TE',16:'D/ST',17:'K'}

def finite(v): return type(v) in (int,float) and math.isfinite(v)
def rnd(v): return round(v,3) if finite(v) else None

def percentile(v, peers):
    if not finite(v) or len(peers)<2 or not all(finite(x) for x in peers):return None
    # Midrank among OTHER teams; ties receive half credit.
    return rnd(100*sum((x<v)+.5*(x==v) for x in peers)/len(peers))

def assess(bundle, public, A):
    """Only aggregate fields and per-pick positions/benchmarks reach public payload."""
    teams=list(public['teams']); done=public['completedWeek']
    # Historical eligibility, not an inferred NFL position from a name. Ambiguous -> unknown.
    elig=defaultdict(set)
    for r in bundle['rosters']:
        for e in r['entries']:
            elig[e['playerId']].update(k for k in e['eligibleSlots'] if k in POSITIONS)
    pos={p:POSITIONS[next(iter(s))] for p,s in elig.items() if len(s)==1}
    draft_index={(p['team'],p['pick']):p for p in bundle.get('draft',[])}
    all_picks=[]
    for t,d in public['teams'].items():
        for p in d['draft']:
            raw=draft_index.get((t,p['pick']),{})
            p['position']=pos.get(raw.get('playerId'))
            all_picks.append((t,p))
    for t,p in all_picks:
        cohort=[q['originalStintPoints'] for ot,q in all_picks if (ot,q['pick'])!=(t,p['pick']) and p['keeper'] is False and q['keeper'] is False and p['position'] and p['position']==q['position'] and abs(p['round']-q['round'])<=2 and finite(q['originalStintPoints'])]
        p['positionPeerCount']=len(cohort)
        p['positionPeerMean']=rnd(mean(cohort)) if len(cohort)>=3 else None
        p['positionPeerDelta']=rnd(p['originalStintPoints']-p['positionPeerMean']) if finite(p['positionPeerMean']) else None
    rows={(r['week'],r['team']):r for r in bundle['rosters']}
    # Snapshot comparison only: don't assert waiver accessibility or absence of a claim.
    before=defaultdict(set)
    for p in bundle.get('draft',[]):before[0].add(p['playerId'])
    for r in bundle['rosters']:before[r['week']].update(e['playerId'] for e in r['entries'])
    confirmed=defaultdict(set)
    for x in bundle.get('ownership',[]):
        if x['action']=='add' and x['evidence']=='same_period':confirmed[x['toWeek'],x['team'],x['playerId']].update(x['eventIds'])
    waiver_moves=set()
    for ev in bundle.get('transactions',[]):
        w=ev['period']
        if ev['kind']!='WAIVER' or not 1<=w<=done:continue
        for m in ev['moves']:
            t,p=m['toTeam'],m['playerId']
            if m['action']=='ADD' and t in teams and ev['eventId'] in confirmed[w,t,p]:waiver_moves.add((w,t,p))
    for t,d in public['teams'].items():
        s=d['summary']; picks=[p for p in d['draft'] if p['keeper'] is False]; compared=[p for p in picks if finite(p['positionPeerDelta'])]
        depth=[]
        for k,label in POSITIONS.items():
            active_counts=[]; shortage=0; backup=0; covered=0
            for w in range(1,done+1):
                r=rows.get((w,t));
                if not r:continue
                e=[x for x in r['entries'] if x['role'] in ('starter','bench') and k in x['eligibleSlots']]
                active_counts.append(len(e)); needed=A.SLOTS.get(k,0); shortage+=len(e)<needed; backup+=len(e)>needed; covered+=1
            if covered:depth.append(dict(position=label,meanEligibleActive=rnd(mean(active_counts)),weeksWithoutBackup=covered-backup,weeksBelowBaseSlots=shortage,weeksCovered=covered))
        covered=[w for w in d['weeks'] if finite(w['optimalPoints'])]
        close=[w for w in covered if abs(w['actual']-w['opponentPoints'])<=10]
        late=[p['roundPeerDelta'] for p in picks if p['round']>=9 and finite(p.get('roundPeerDelta'))]
        gaps=[x['observedProductionGap'] for x in d['departures'] if finite(x.get('observedProductionGap')) and x['throughWeek']-x['firstAbsentWeek']==3]
        acq=sum(s['observedAcquisitionStints'].get(k,0) for k in ('waiver','free_agent'));  earned=s['pointsBySource']['waiver']+s['pointsBySource']['free_agent']
        other=[(w,ot,p) for w,ot,p in waiver_moves if ot!=t]
        prior_unowned=sum(p not in before[w-1] for w,ot,p in other if w-1 in before)
        d['assessment']=dict(positionDraftCompared=len(compared),nonKeeperPicks=len(picks),positionDraftMeanDelta=rnd(mean(p['positionPeerDelta'] for p in compared)) if compared else None,roundDraftMeanDelta=rnd(mean(p['roundPeerDelta'] for p in picks if finite(p.get('roundPeerDelta')))) if any(finite(p.get('roundPeerDelta')) for p in picks) else None,
            meanOptimalPoints=rnd(mean(w['optimalPoints'] for w in covered)) if covered else None,criticalGames=len(close),criticalEfficiency=rnd(100*sum(w['actual'] for w in close)/sum(w['optimalPoints'] for w in close)) if close and sum(w['optimalPoints'] for w in close)>0 else None,criticalReversibleLosses=sum(w['hindsightReversibleLoss'] for w in close),criticalTieToWins=sum(w['hindsightTieToWin'] for w in close),
            lateRoundDelta=rnd(sum(late)) if late else None,largestFullWindowDropGap=max(gaps) if gaps and max(gaps)>0 else None,acquisitionPointsPerStint=rnd(earned/acq) if acq>=5 else None,acquisitionStints=acq,depth=depth,otherTeamWaiverAcquisitions=len(other),priorSnapshotUnownedWaiverAcquisitions=prior_unowned,verifiedFailedClaims=None,verifiedHistoricalPriority=None)
    for t,d in public['teams'].items():
        a=d['assessment'];s=d['summary'];others=[x for ot,x in public['teams'].items() if ot!=t]
        # Round mean avoids penalizing teams with keepers/fewer comparable picks. Full league coverage required.
        draft_pct=percentile(a['roundDraftMeanDelta'],[x['assessment']['roundDraftMeanDelta'] for x in others]);line_pct=percentile(s['lineupEfficiencyPct'],[x['summary']['lineupEfficiencyPct'] for x in others]) if s.get('lineupsCovered')==done and all(x['summary'].get('lineupsCovered')==done for x in others) else None
        a.update(draftOutcomePercentile=draft_pct,lineupOutcomePercentile=line_pct,outcomeIndex=rnd(.5*draft_pct+.5*line_pct) if finite(draft_pct) and finite(line_pct) else None)
    public['assessmentMethod']='outcomes_v1_equal_draft_lineup_percentiles_not_skill'
    return public

def self_test():
    from copy import deepcopy
    class Fake:
        SLOTS={0:1,2:2}
        @staticmethod
        def resolve_scores(b):return {},{},{}
    teams=['a','b','c','d']; raw=[]; rosters=[]; public={'completedWeek':1,'teams':{}}
    for i,t in enumerate(teams):
        raw.append(dict(team=t,pick=i+1,playerId=i+1,keeper=False,round=9));rosters.append(dict(week=1,team=t,entries=[dict(playerId=i+1,role='starter',eligibleSlots=[0,20])]))
        public['teams'][t]=dict(summary=dict(lineupEfficiencyPct=70+5*i,lineupsCovered=1,observedAcquisitionStints={'waiver':5},pointsBySource={'waiver':10*i,'free_agent':0}),draft=[dict(pick=i+1,round=9,keeper=False,originalStintPoints=10*i,roundPeerDelta=10*i-15)],weeks=[dict(actual=10*i,opponentPoints=10*i+1,optimalPoints=10*i+2,hindsightReversibleLoss=True,hindsightTieToWin=False)],departures=[])
    # Team b: a tied week (a tie is a close game) whose optimum is above the opponent; it is not a loss.
    public['teams']['b']['weeks']=[dict(actual=10,opponentPoints=10,optimalPoints=12,hindsightReversibleLoss=False,hindsightTieToWin=True)]
    bundle=dict(draft=raw,rosters=rosters,transactions=[],ownership=[])
    x=assess(bundle,deepcopy(public),Fake);a=x['teams']['a'];d=x['teams']['d']
    assert a['draft'][0]['positionPeerCount']==3 and a['draft'][0]['positionPeerDelta']==-20
    assert d['assessment']['outcomeIndex']==100 and a['assessment']['outcomeIndex']==0
    assert a['assessment']['verifiedFailedClaims'] is None and d['assessment']['acquisitionPointsPerStint']==6
    assert a['assessment']['depth'][0]['weeksWithoutBackup']==1
    assert percentile(2,[2,2,2])==50 and percentile(None,[1,2,3]) is None
    b=x['teams']['b']['assessment']
    assert (b['criticalGames'],b['criticalReversibleLosses'],b['criticalTieToWins'])==(1,0,1)
    assert (a['assessment']['criticalGames'],a['assessment']['criticalReversibleLosses'],a['assessment']['criticalTieToWins'])==(1,1,0)
    print('PASS: positional peer cohort, minimum samples, tied percentiles, outcome index, depth, close games, close tie that flips to a win, waiver uncertainty')
if __name__=='__main__':
    import sys
    if sys.argv[1:]==['--self-test']:self_test()
    else:sys.exit('Use --self-test; assessment is called by the publication engine.')
