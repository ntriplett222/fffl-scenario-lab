#!/usr/bin/env python3
"""Phase 3: outcome analytics, not a hindsight-based manager skill grade.
Consumes the verified Phase 2 bundle in runner memory. Only team aggregates logged.
"""
from collections import Counter, defaultdict
from pathlib import Path
import importlib.util
import json
import math
import sys

ROOT = Path(__file__).resolve().parents[1]
# Phase 1B authenticated FFFL roster settings. Verify against actual slots each week.
SLOTS = {0:1, 2:2, 4:2, 6:1, 16:1, 17:1, 23:1}
SOURCES = ('draft','keeper','waiver','free_agent','trade','unknown')
EPS = .01

def require(ok, message):
    if not ok: raise ValueError(message)
def num(x): return type(x) in (int,float) and math.isfinite(x)
def near(a,b): return num(a) and num(b) and abs(a-b)<EPS
def rnd(x): return round(x,3) if num(x) else None
def ratio(a,b): return rnd(100*a/b) if b>0 else None
def load(name):
    spec=importlib.util.spec_from_file_location(name, ROOT/'scripts'/f'{name}.py')
    mod=importlib.util.module_from_spec(spec); spec.loader.exec_module(mod); return mod

def resolve_scores(bundle):
    """Use a zero-only fallback after role-specific individual and team reconciliation.
    Never substitute a nonzero candidate. A fallback remains explicitly provisional.
    """
    index={(s['week'],s['team'],s['playerId']):s for s in bundle['performance']}
    require(len(index)==len(bundle['performance']),'duplicate performance row')
    comparison=defaultdict(Counter)
    for r in bundle['rosters']:
        for e in r['entries']:
            s=index[r['week'],r['team'],e['playerId']]
            if num(s['actual']) and num(s['poolCandidate']):
                comparison[e['role']]['compared']+=1
                comparison[e['role']]['matched']+=near(s['actual'],s['poolCandidate'])
    result={}; counts=Counter()
    for r in bundle['rosters']:
        for e in r['entries']:
            k=(r['week'],r['team'],e['playerId']); s=index[k]; role=e['role']; c=comparison[role]
            if num(s['actual']): value,source=s['actual'],'weekly_stat'
            elif (num(s['poolCandidate']) and s['poolCandidate']==0 and c['compared']>0 and c['matched']==c['compared']
                    and r['poolCandidateSupported'] and r['poolReconciled'] and r['poolKnownStarterAgreement']):
                value,source=0,'pool_zero_provisional'
            else: value,source=None,'missing'
            counts[role+'_'+source]+=1; result[k]=(value,source)
    return result,dict(counts),{k:dict(v) for k,v in comparison.items()}

def optimal(entries, values, slots=SLOTS):
    """Exact maximum weight legal assignment, each active player at most once.
    Excludes IR. Requires a full lineup and all active scores known. No kickoff claim.
    """
    active=[e for e in entries if e['role'] in ('starter','bench')]
    if any(not num(values.get(e['playerId'])) for e in active): return None
    require(len({e['playerId'] for e in active})==len(active),'duplicate active player')
    positions=[s for s,n in sorted(slots.items()) for _ in range(n)]
    full=(1<<len(positions))-1
    # mask -> (value, tuple of (slot index, player ID)); each step visits preexisting states only.
    dp={0:(0.,())}
    for e in active:
        p=e['playerId']; eligible=[i for i,s in enumerate(positions) if s in e['eligibleSlots']]
        nxt=dict(dp)
        for mask,(v,chosen) in dp.items():
            for i in eligible:
                bit=1<<i
                if mask&bit:continue
                new=mask|bit; score=v+values[p]
                if new not in nxt or score>nxt[new][0]+1e-9:
                    nxt[new]=(score,chosen+((i,p),))
        dp=nxt
    if full not in dp:return None
    score,chosen=dp[full]
    return dict(points=rnd(score),assignment=[{'slot':positions[i],'playerId':p} for i,p in sorted(chosen)])

def movement_index(bundle):
    ix=defaultdict(list)
    for t in bundle['transactions']:
        for m in t['moves']:
            if m['action'] in ('ADD','TRADE') and m['toTeam']:
                ix[t['period'],m['toTeam'],m['playerId']].append(('add',t,m))
            if m['action'] in ('DROP','TRADE') and m['fromTeam']:
                ix[t['period'],m['fromTeam'],m['playerId']].append(('drop',t,m))
    return ix

def classify(t,m):
    if m['action']=='TRADE': return 'trade'
    return {'WAIVER':'waiver','FREEAGENT':'free_agent'}.get(t['kind'],'unknown')

def initial_source(p):
    return 'keeper' if p['keeper'] is True else 'draft' if p['keeper'] is False else 'unknown'

def attribution(bundle):
    """Attribute continuous observed ownership spells, not inferred exact kickoff timing.
    Same-period unique acquisition evidence required; churn/conflict -> unknown.
    """
    ix=movement_index(bundle)
    current={(p['team'],p['playerId']):(initial_source(p),0,None) for p in bundle['draft']}
    assignments={}; spells={}
    changes={(c['toWeek'],c['team'],c['playerId'],c['action']):c for c in bundle['ownership']}
    byweek=defaultdict(list)
    for r in bundle['rosters']:byweek[r['week']].append(r)
    for week,rows in sorted(byweek.items()):
        new={}
        for r in rows:
            t=r['team']
            for e in r['entries']:
                p=e['playerId']; key=(t,p); events=ix[week,t,p]; prev=current.get(key)
                if prev and not events: source,start,event=prev
                else:
                    adds=[(a,ev,m) for a,ev,m in events if a=='add']; drops=[a for a,ev,m in events if a=='drop']
                    c=changes.get((week,t,p,'add'))
                    if len(adds)==1 and not drops and not prev and c and c['evidence']=='same_period' and adds[0][1]['eventId'] in c['eventIds']:
                        _,ev,m=adds[0]; source,start,event=classify(ev,m),week,ev['eventId']
                    else: source,start,event='unknown',week,None
                new[key]=(source,start,event)
                # A new stint begins if source changes or the previous observed ownership ended.
                stint=(t,p,start,event)
                if stint not in spells:spells[stint]=dict(team=t,playerId=p,source=source,firstObservedWeek=week,lastObservedWeek=week,eventId=event,rosteredWeeks=0,starts=0,starterPoints=0.,benchWeeks=0,benchPoints=0.,missingBenchScores=0,provisionalScores=0)
                sp=spells[stint];sp['lastObservedWeek']=week;sp['rosteredWeeks']+=1
                assignments[week,t,p]=(source,stint)
        current=new
    return assignments,spells

def analyze(bundle,report,base,slots=SLOTS):
    teams=[t['id'] for t in base['teams']]; done=report['completedWeek']
    require(base['completedWeek']==done and report['season']==base['season'],'season mismatch')
    require(set(teams)=={r['team'] for r in bundle['rosters']},'team mismatch')
    require({(r['week'],r['team']) for r in bundle['rosters']}=={(w,t) for w in range(1,done+1) for t in teams} and len(bundle['rosters'])==len(teams)*done,'incomplete roster grid')
    scores,coverage,comparisons=resolve_scores(bundle); assignments,spells=attribution(bundle)
    rows={(r['week'],r['team']):r for r in bundle['rosters']}; opponent={}; official={}
    for w in base['weeks']:
        week=w['week']
        if week>done:continue
        for g in w['games']:
            for a,b,sc,opp in [('a','b','scoreA','scoreB'),('b','a','scoreB','scoreA')]:
                k=week,g[a];require(k not in official and near(rows[k]['officialPoints'],g[sc]),'canonical score mismatch')
                official[k]=g[sc];opponent[k]=(g[b],g[opp])
    require(len(official)==len(rows),'canonical matchup grid incomplete')
    details={}; summary={}
    for t in teams:
        pts=Counter({k:0. for k in SOURCES}); starts=Counter({k:0 for k in SOURCES}); weeks=[]
        for w in range(1,done+1):
            r=rows[w,t]; actual=r['officialPoints']; opp,opppts=opponent[w,t]; values={}; missing_starter=0; provisional=0
            starter_counts=Counter(e['slot'] for e in r['entries'] if e['role']=='starter')
            require(all(k in slots and n<=slots[k] for k,n in starter_counts.items()),'slot capacity mismatch')
            for e in r['entries']:
                p=e['playerId']; val,provenance=scores[w,t,p]; values[p]=val; source,stint=assignments[w,t,p];sp=spells[stint]
                sp['provisionalScores']+=provenance=='pool_zero_provisional'
                if e['role']=='starter':
                    require(e['slot'] in e['eligibleSlots'],'invalid actual lineup'); starts[source]+=1;sp['starts']+=1
                    if val is None:missing_starter+=1
                    else:pts[source]+=val;sp['starterPoints']+=val
                elif e['role']=='bench':
                    sp['benchWeeks']+=1
                    if val is None:sp['missingBenchScores']+=1
                    else:sp['benchPoints']+=val
                if e['role']!='ir':provisional+=provenance=='pool_zero_provisional'
            starter_values=[values[e['playerId']] for e in r['entries'] if e['role']=='starter']
            if not missing_starter:require(near(sum(starter_values),actual),'resolved actual lineup does not reconcile')
            else:pts['unknown']+=actual-sum(v for v in starter_values if v is not None)
            opt=optimal(r['entries'],values,slots) if starter_counts==Counter(slots) else None
            if opt is not None:require(opt['points']+EPS>=actual,'optimizer below actual')
            diff=rnd(max(0,opt['points']-actual)) if opt else None
            won=actual>opppts+1e-9; tied=abs(actual-opppts)<=1e-9
            allplay=sum(1 if actual>official[w,o]+1e-9 else .5 if abs(actual-official[w,o])<=1e-9 else 0 for o in teams if o!=t)/(len(teams)-1)
            # Alternative result uses actual opponent lineup, not their optimized roster.
            reversible=bool(not won and not tied and opt and opt['points']>opppts+1e-9)
            to_tie=bool(not won and not tied and opt and abs(opt['points']-opppts)<=1e-9)
            # A tie is half a win: a tie whose optimum beats the opponent would have been a win (gain: half a win).
            tie_to_win=bool(tied and opt and opt['points']>opppts+1e-9)
            weeks.append(dict(week=w,actual=actual,opponent=opp,opponentPoints=opppts,result='W' if won else 'T' if tied else 'L',allPlayExpectedWin=allplay,optimal=opt,recoverable=diff,hindsightReversibleLoss=reversible,hindsightTieInsteadOfLoss=to_tie,hindsightTieToWin=tie_to_win,provisionalActiveScores=provisional,missingStarterScores=missing_starter))
        require(near(sum(pts.values()),sum(w['actual'] for w in weeks)),'point attribution does not reconcile')
        covered=[w for w in weeks if w['optimal'] is not None]; optsum=sum(w['optimal']['points'] for w in covered); actsum=sum(w['actual'] for w in covered)
        wins=sum(w['result']=='W' for w in weeks);ties=sum(w['result']=='T' for w in weeks);expected=sum(w['allPlayExpectedWin'] for w in weeks)
        summary[t]=dict(points=rnd(sum(w['actual'] for w in weeks)),wins=wins,losses=done-wins-ties,ties=ties,allPlayExpectedWins=rnd(expected),scheduleLuckWins=rnd(wins+.5*ties-expected),pointsAgainst=rnd(sum(w['opponentPoints'] for w in weeks)),pointsBySource={k:rnd(pts[k]) for k in SOURCES},startsBySource=dict(starts),lineupsCovered=len(covered),lineupsWithProvisionalScores=sum(w['provisionalActiveScores']>0 for w in covered),recoverablePoints=rnd(sum(w['recoverable'] for w in covered)) if covered else None,lineupEfficiencyPct=ratio(actsum,optsum),hindsightReversibleLosses=sum(w['hindsightReversibleLoss'] for w in covered),hindsightTieInsteadOfLoss=sum(w['hindsightTieInsteadOfLoss'] for w in covered),hindsightTieToWins=sum(w['hindsightTieToWin'] for w in covered))
        details[t]=dict(weeks=weeks)
    # Draft capital: own original observed stint contribution, with round cohort comparison
    # (not a positional replacement value or decision-quality rating).
    draft=[]
    for p in bundle['draft']:
        sp=spells.get((p['team'],p['playerId'],0,None)); source=initial_source(p)
        draft.append(dict(**p,originalStintStarts=sp['starts'] if sp else 0,originalStintPoints=rnd(sp['starterPoints']) if sp else 0,originalStintWeeks=sp['rosteredWeeks'] if sp else 0,source=source))
    byround=defaultdict(list)
    for p in draft:
        if p['keeper'] is False:byround[p['round']].append(p)
    for p in draft:
        cohort=[q['originalStintPoints'] for q in byround[p['round']] if q['playerId']!=p['playerId']] if p['keeper'] is False else []
        p['roundPeerMean']=rnd(sum(cohort)/len(cohort)) if cohort else None
        p['roundPeerDelta']=rnd(p['originalStintPoints']-p['roundPeerMean']) if cohort else None
    # Only confirmed same-event paired replacements get a descriptive comparison.
    # Four subsequent finalized weeks; no extrapolation or causal claim.
    movements=[]
    for c in bundle['ownership']:
        if c['action']!='drop':continue
        t,p,w=c['team'],c['playerId'],c['toWeek']; end=min(done,w+3)
        evs=[e for e in bundle['transactions'] if e['eventId'] in c['eventIds']] if c['evidence']=='same_period' else []
        # Confirmed trade departures belong exclusively in the trade comparison.
        if any(m['action']=='TRADE' and m['fromTeam']==t and m['playerId']==p for ev in evs for m in ev['moves']):continue
        replacements=set()
        for ev in evs:
            for m in ev['moves']:
                if m['action'] in ('ADD','TRADE') and m['toTeam']==t:replacements.add(m['playerId'])
        outgoing=[m for ev in evs for m in ev['moves'] if m['action'] in ('DROP','TRADE') and m['fromTeam']==t]
        replacement=next(iter(replacements)) if len(evs)==1 and len(outgoing)==1 and len(replacements)==1 else None
        def starter_total(player, other):
            hits=[]
            for ww in range(w,end+1):
                for tt in teams:
                    if (tt!=t)!=other:continue
                    if any(e['playerId']==player and e['role']=='starter' for e in rows[ww,tt]['entries']):hits.append(scores[ww,tt,player][0])
            return (rnd(sum(hits)) if all(num(v) for v in hits) else None,len(hits))
        post,npost=starter_total(p,True)
        rep,nrep=starter_total(replacement,False) if replacement is not None else (None,0)
        movements.append(dict(team=t,playerId=p,firstAbsentWeek=w,throughWeek=end,evidence=c['evidence'],otherTeamStarterPoints=post,otherTeamStarts=npost,replacementPlayerId=replacement,replacementStarterPoints=rep,replacementStarts=nrep,observedProductionGap=rnd(post-rep) if num(post) and num(rep) else None))
    # Trade comparisons use only executed, explicitly typed movement items, with equal four-week windows.
    trades=[]
    for ev in bundle['transactions']:
        w=ev['period']
        if not 1<=w<=done:continue
        moves=[m for m in ev['moves'] if m['action']=='TRADE']
        for t in teams:
            incoming={m['playerId'] for m in moves if m['toTeam']==t};outgoing={m['playerId'] for m in moves if m['fromTeam']==t}
            if not incoming or not outgoing or incoming & outgoing:continue
            end=min(done,w+3)
            def traded_points(players, own_team):
                hits=[scores[ww,tt,e['playerId']][0] for ww in range(w,end+1) for tt in teams if (tt==t)==own_team for e in rows[ww,tt]['entries'] if e['role']=='starter' and e['playerId'] in players]
                return rnd(sum(hits)) if all(num(x) for x in hits) else None
            received=traded_points(incoming,True);surrendered=traded_points(outgoing,False)
            trades.append(dict(team=t,eventId=ev['eventId'],evidenceSource=ev.get('evidenceSource','executed_transaction_and_snapshot'),fromWeek=w,throughWeek=end,incoming=sorted(incoming),outgoing=sorted(outgoing),receivedStarterPoints=received,surrenderedStarterPoints=surrendered,observedProductionGap=rnd(received-surrendered) if num(received) and num(surrendered) else None))
    for t in teams:
        d=[p for p in draft if p['team']==t]; s=[sp for sp in spells.values() if sp['team']==t]; drops=[m for m in movements if m['team']==t]
        acquire=[sp for sp in s if sp['source'] in ('waiver','free_agent','trade')]
        # Event counts include executed acquisitions that never appear in a weekly snapshot.
        executed=Counter(classify(ev,m) for ev in bundle['transactions'] if 0<=ev['period']<=done for m in ev['moves'] if m['action'] in ('ADD','TRADE') and m['toTeam']==t)
        observed=Counter(sp['source'] for sp in acquire); started=Counter(sp['source'] for sp in acquire if sp['starts']>0)
        summary[t].update(draftPicks=len(d),keepers=sum(p['keeper'] is True for p in d),draftedOriginalStintsStarted=sum(p['originalStintStarts']>0 for p in d),draftRoundPeerMeanDelta=rnd(sum(p['roundPeerDelta'] for p in d if num(p['roundPeerDelta']))),executedAcquisitionItems=dict(executed),observedAcquisitionStints=dict(observed),acquisitionStintsStarted=dict(started),acquisitionStintsNeverStarted=sum(sp['starts']==0 for sp in acquire),observedDepartures=len(drops),departuresCorroborated=sum(m['evidence']=='same_period' for m in drops),departuresStartedElsewhere=sum(m['otherTeamStarts']>0 for m in drops),pairedReplacementComparisons=sum(m['observedProductionGap'] is not None for m in drops))
        team_trades=[x for x in trades if x['team']==t]
        summary[t].update(tradeComparisons=len(team_trades),observedRosterStints=len(s),observedBenchPlayerWeeks=sum(sp['benchWeeks'] for sp in s),knownBenchPoints=rnd(sum(sp['benchPoints'] for sp in s)),unknownBenchPlayerWeeks=sum(sp['missingBenchScores'] for sp in s),acquisitionUtilizationPct=ratio(sum(started.values()),sum(observed.values())))
        details[t].update(draft=d,stints=s,departures=drops,trades=team_trades)
    output=dict(schemaVersion=1,season=base['season'],completedWeek=done,scoreCoverage=coverage,poolComparisons=comparisons,decisionTimeVerified=False,failedClaimVisibilityVerified=False,method='snapshot_hindsight_v1',limitations=['snapshot_ownership_not_kickoff','pool_zero_provisional','historical_projection_timing_unverified','failed_claim_visibility_unverified','round_peer_comparison_not_positional_value','observed_production_not_causal'],teams=summary)
    return output,details

def self_test():
    # Full miniature two-team, two-week normalized schema, flexible slots and negative D/ST.
    slots={2:1,23:1,16:1}; teams=['a','b']; roster=[]; perf=[]
    def row(w,t,players):
        entries=[];target=0
        for p,slot,role,elig,val,pool in players:
            entries.append(dict(playerId=p,role=role,slot=slot,eligibleSlots=elig))
            perf.append(dict(week=w,team=t,playerId=p,actual=val,poolCandidate=pool,projection=9,projectionDecisionTimeVerified=False))
            if role=='starter':target+=pool if val is None else val
        roster.append(dict(week=w,team=t,entries=entries,officialPoints=target,poolCandidateSupported=True,poolKnownStarterAgreement=True,poolReconciled=True))
        return target
    def p(pid,slot,role,elig,v,pool=None):return (pid,slot,role,elig,v,v if pool is None else pool)
    a1=row(1,'a',[p(1,2,'starter',[2,23],5),p(2,23,'starter',[2,23],10),p(-1,16,'starter',[16],-2),p(3,20,'bench',[2,23,20],20),p(8,20,'bench',[2,23,20],None,0),p(9,21,'ir',[2,23,21],99)])
    b1=row(1,'b',[p(4,2,'starter',[2,23],12),p(5,23,'starter',[23],7),p(-2,16,'starter',[16],2)])
    a2=row(2,'a',[p(1,2,'starter',[2,23],7),p(6,23,'starter',[23],15),p(-1,16,'starter',[16],3),p(8,20,'bench',[2,23],1)])
    b2=row(2,'b',[p(3,2,'starter',[2,23],30),p(5,23,'starter',[23],4),p(-2,16,'starter',[16],-2),p(4,20,'bench',[2,23],0)])
    d=[dict(team=t,playerId=pid,pick=i,round=1,keeper=(pid==1)) for i,(t,pid) in enumerate([('a',1),('a',2),('a',-1),('a',3),('a',8),('a',9),('b',4),('b',5),('b',-2)],1)]
    tx=[dict(eventId=1,period=2,kind='WAIVER',moves=[dict(action='DROP',playerId=3,fromTeam='a',toTeam=None),dict(action='ADD',playerId=6,fromTeam=None,toTeam='a')]),dict(eventId=2,period=2,kind='FREEAGENT',moves=[dict(action='ADD',playerId=3,fromTeam=None,toTeam='b')])]
    own=[dict(team=t,playerId=pid,toWeek=2,action=act,evidence='same_period',eventIds=[ev]) for t,pid,act,ev in [('a',3,'drop',1),('a',6,'add',1),('b',3,'add',2)]]
    bundle=dict(draft=d,rosters=roster,performance=perf,transactions=tx,ownership=own)
    base=dict(season=2026,completedWeek=2,teams=[{'id':t} for t in teams],weeks=[dict(week=w,games=[dict(a='a',b='b',scoreA=a,scoreB=b)]) for w,a,b in [(1,a1,b1),(2,a2,b2)]])
    report=dict(season=2026,completedWeek=2)
    out,detail=analyze(bundle,report,base,slots);a=out['teams']['a'];b=out['teams']['b']
    assert a['hindsightReversibleLosses']==1 and a['recoverablePoints']==15 and a['lineupsCovered']==2
    assert a['pointsBySource']['keeper']==12 and a['pointsBySource']['waiver']==15 and b['pointsBySource']['free_agent']==30
    assert out['scoreCoverage']['bench_pool_zero_provisional']==1 and a['lineupsWithProvisionalScores']==1
    assert detail['a']['departures'][0]['observedProductionGap']==15
    assert a['scheduleLuckWins']==0 and a['acquisitionStintsStarted']['waiver']==1
    assert len(detail['a']['weeks'][0]['optimal']['assignment'])==3
    assert all('playerId' not in json.dumps(x) for x in out['teams'].values())
    perf[3]['poolCandidate']=999 # known bench score contradicts candidate: fallback must stop
    out2,_=analyze(bundle,report,base,slots); assert out2['scoreCoverage']['bench_missing']==1 and out2['teams']['a']['lineupsCovered']==1
    # Optimizer handles overlapping FLEX eligibility exactly; not greedy.
    x=[dict(playerId=1,role='starter',eligibleSlots=[2,23]),dict(playerId=2,role='starter',eligibleSlots=[2]),dict(playerId=3,role='bench',eligibleSlots=[23])]
    assert optimal(x,{1:20,2:19,3:1},{2:1,23:1})['points']==39
    assert optimal(x,{1:20,2:None,3:1},{2:1,23:1}) is None
    # A loss never gets the tie-to-win flag; the loss flags keep their meaning.
    assert detail['a']['weeks'][0]['hindsightTieToWin'] is False and a['hindsightTieToWins']==0 and b['hindsightTieToWins']==0
    # Tied week (20-20): a tie is half a win, so an optimum above the opponent flips it to a win; an equal optimum does not.
    # An optimum below the actual score is refused above, so "below" is reached only as an uncovered lineup (no optimum).
    def tie_case(bench,dst=True):
        ro=[];pe=[]
        for t,pl in (('a',[(1,2,'starter',[2,23],10),(2,23,'starter',[23],5 if dst else 10)]+([(-1,16,'starter',[16],5)] if dst else [])+([(3,20,'bench',[2,23,20],bench)] if bench is not None else [])),('b',[(4,2,'starter',[2,23],10),(5,23,'starter',[23],5),(-2,16,'starter',[16],5)])):
            ro.append(dict(week=1,team=t,entries=[dict(playerId=q,role=role,slot=slot,eligibleSlots=elig) for q,slot,role,elig,_ in pl],officialPoints=sum(v for _,_,role,_,v in pl if role=='starter'),poolCandidateSupported=True,poolKnownStarterAgreement=True,poolReconciled=True))
            pe+=[dict(week=1,team=t,playerId=q,actual=v,poolCandidate=v,projection=9,projectionDecisionTimeVerified=False) for q,_,_,_,v in pl]
        sa=ro[0]['officialPoints'];sb=ro[1]['officialPoints']
        return analyze(dict(draft=[],rosters=ro,performance=pe,transactions=[],ownership=[]),dict(season=2026,completedWeek=1),dict(season=2026,completedWeek=1,teams=[{'id':'a'},{'id':'b'}],weeks=[dict(week=1,games=[dict(a='a',b='b',scoreA=sa,scoreB=sb)])]),slots)
    out,detail=tie_case(15);wa,wb=detail['a']['weeks'][0],detail['b']['weeks'][0]
    assert wa['result']=='T' and wb['result']=='T' and wa['optimal']['points']==30 and wb['optimal']['points']==20
    assert wa['hindsightTieToWin'] is True and wa['hindsightReversibleLoss'] is False and wa['hindsightTieInsteadOfLoss'] is False
    assert wb['hindsightTieToWin'] is False and wb['hindsightReversibleLoss'] is False and wb['hindsightTieInsteadOfLoss'] is False
    sa,sb=out['teams']['a'],out['teams']['b']
    assert (sa['ties'],sa['wins'],sa['losses'],sa['hindsightTieToWins'],sa['hindsightReversibleLosses'],sa['hindsightTieInsteadOfLoss'])==(1,0,0,1,0,0) and sb['hindsightTieToWins']==0
    out,detail=tie_case(5);wa=detail['a']['weeks'][0]
    assert wa['optimal']['points']==20 and wa['result']=='T' and not (wa['hindsightTieToWin'] or wa['hindsightReversibleLoss'] or wa['hindsightTieInsteadOfLoss']) and out['teams']['a']['hindsightTieToWins']==0
    out,detail=tie_case(None,False);wa=detail['a']['weeks'][0]
    assert wa['optimal'] is None and wa['result']=='T' and wa['hindsightTieToWin'] is False and out['teams']['a']['hindsightTieToWins']==0 and out['teams']['a']['lineupsCovered']==0
    print('PASS: score fallback provenance and refusal, legal FLEX optimization, IR exclusion, negative D/ST, source attribution, ownership stints, paired drop comparison, all-play luck, reconciliation, aggregate privacy, tie-to-win flag (optimum above, equal, uncovered).')

def main():
    R=load('front-office-reconstruct');C=R.load('espn-collector');A=R.load('front-office-audit')
    base=json.loads((ROOT/'data/season-2026.json').read_text()); bundle,report=R.reconstruct(C,A,base)
    summary,details=analyze(bundle,report,base)
    # Emit only league team aliases and aggregate statistics. No names, player IDs, claims, or raw data.
    print('ANALYTICS_COVERAGE '+json.dumps({k:v for k,v in summary.items() if k!='teams'},sort_keys=True,allow_nan=False),flush=True)
    for team,values in sorted(summary['teams'].items()):
        print('MANAGER_OUTCOMES '+json.dumps(dict(team=team,**values),sort_keys=True,allow_nan=False),flush=True)
    print('PASS: historical reconstruction and outcome analytics complete. No private records written or published.',flush=True)

if __name__=='__main__':
    if sys.argv[1:]==['--self-test']:self_test()
    elif not sys.argv[1:]:
        try:main()
        except Exception:sys.exit('FAIL: Analytics reconstruction or validation error; no source details logged.')
    else:sys.exit('Usage: front-office-analytics.py [--self-test]')
