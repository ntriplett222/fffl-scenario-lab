"""Manager Grading v2: calibrated outcomes, not decision-time skill.
Private IDs and eligibility stay in runner memory. No forced grade curve.
"""
from statistics import mean
import math
WEIGHTS={'draft':25,'keeper':5,'acquisitions':15,'departures':10,'trades':10,'lineups':25,'roster':10}
THRESHOLDS=((97,'A+'),(93,'A'),(90,'A−'),(87,'B+'),(83,'B'),(80,'B−'),(77,'C+'),(73,'C'),(70,'C−'),(67,'D+'),(63,'D'),(60,'D−'),(0,'F'))
def finite(x):return type(x) in (int,float) and math.isfinite(x)
def letter(x):return next((g for n,g in THRESHOLDS if x>=n),None) if finite(x) else None
def grade(score,basis,provisional=False):
    v=round(max(0,min(100,score)),2) if finite(score) else None
    return dict(score=v,letter=letter(v),basis=basis,provisional=bool(provisional))
def comparative(actual,benchmark,floor,basis,provisional=False):
    if not finite(actual) or not finite(benchmark):return grade(None,basis,provisional)
    return grade(75+50*(actual-benchmark)/max(floor,abs(actual)+abs(benchmark)),basis,provisional)
def efficiency(rows,basis,critical_weight=False):
    if not rows or any(not finite(w.get('optimalPoints')) or not finite(w.get('actual')) for w in rows):return grade(None,basis)
    weights=[1.5 if critical_weight and abs(w['actual']-w['opponentPoints'])<=10 else 1 for w in rows]
    opt=sum(w['optimalPoints']*k for w,k in zip(rows,weights))
    return grade(100*sum(w['actual']*k for w,k in zip(rows,weights))/opt if opt>0 else None,basis)
def average(rows,basis,minimum=1):
    scores=[g['score'] for g in rows if g and finite(g.get('score')) and not g.get('provisional')]
    return grade(mean(scores) if len(scores)>=minimum else None,basis)
def legal(entries,slots):
    """Bipartite slot matching; no score or injury assumptions."""
    positions=[s for s,n in sorted(slots.items()) for _ in range(n)]
    active=[e for e in entries if e['role'] in ('starter','bench')]
    matched={}
    def visit(i,seen):
        for e in active:
            p=e['playerId']
            if p in seen or positions[i] not in e['eligibleSlots']:continue
            seen.add(p)
            if p not in matched or visit(matched[p],seen):matched[p]=i;return True
        return False
    return all(visit(i,set()) for i in range(len(positions)))
def enrich(bundle,detail,p,A):
    """Evaluate marginal *potential* within each weekly snapshot; no claims about actual kickoff access.
    Drop/trade outcomes are separate observed windows, not additive causal points.
    """
    rows={(r['week'],r['team']):r for r in bundle['rosters']};scores,_,_=A.resolve_scores(bundle)
    for t,d in p['teams'].items():
        raw=detail[t]['stints']; assert len(raw)==len(d['stints'])
        wk={w['week']:w for w in detail[t]['weeks']}; checks=covered=0
        for w in wk:
            entries=rows[w,t]['entries']
            if not legal(entries,A.SLOTS):continue
            for e in entries:
                if e['role']=='starter' and e['slot'] in (0,2,4,6,23):
                    checks+=1;covered+=legal([z for z in entries if z['playerId']!=e['playerId']],A.SLOTS)
        d['assessment'].update(readinessChecks=checks,readinessCovered=covered,readinessPct=round(100*covered/checks,3) if checks else None)
        for z,sp in zip(d['stints'],raw):
            if z['source'] not in ('waiver','free_agent'):continue
            assert z['firstObservedWeek']==sp['firstObservedWeek'] and z['source']==sp['source']
            gains=[];comparable=essential=active=provisional=0
            for w in range(sp['firstObservedWeek'],sp['lastObservedWeek']+1):
                e=rows[w,t]['entries'];pid=sp['playerId'];found=next((x for x in e if x['playerId']==pid),None)
                if not found or found['role']=='ir':continue
                active+=1;opt=wk[w]['optimal']
                if not opt:continue
                vals={x['playerId']:scores[w,t,x['playerId']][0] for x in e}
                if wk[w].get('provisionalActiveScores',0):provisional+=1
                if pid not in {x['playerId'] for x in opt['assignment']}:
                    comparable+=1;continue
                remaining=[x for x in e if x['playerId']!=pid]
                if not legal(remaining,A.SLOTS):essential+=1;continue
                alt=A.optimal(remaining,vals,A.SLOTS)
                if not alt:continue
                comparable+=1;gain=max(0,opt['points']-alt['points'])
                if gain>.01:gains.append(gain)
            z.update(upgradePoints=round(sum(gains),3),upgradeWeeks=len(gains),upgradeComparableWeeks=comparable,essentialCoverageWeeks=essential,upgradeActiveWeeks=active,upgradeProvisionalWeeks=provisional)
def apply(p,bundle=None,detail=None,A=None):
    teams=p['teams']; all_draft=[(t,z) for t,d in teams.items() for z in d['draft']]
    if bundle is not None:enrich(bundle,detail,p,A)
    for t,d in teams.items():
        a=d.get('assessment',{});s=d.get('summary',{})
        for z in d['draft']:
            if z['keeper'] is True:
                peers=[q['originalStintPoints'] for ot,q in all_draft if ot!=t and q['keeper'] is True and finite(q.get('originalStintPoints'))]
                z['outcomeGrade']=comparative(z['originalStintPoints'],mean(peers) if len(peers)>=3 else None,40,'Keeper contribution versus other keepers; cost not known')
            elif z['keeper'] is False:
                z['outcomeGrade']=comparative(z['originalStintPoints'],z.get('positionPeerMean'),40,'Same position ±2 rounds') if finite(z.get('positionPeerMean')) else comparative(z['originalStintPoints'],z.get('roundPeerMean'),40,'Same-round non-keeper peers')
            else:z['outcomeGrade']=grade(None,'Keeper designation unknown')
        pickups=[z for z in d['stints'] if z['source'] in ('waiver','free_agent')]
        for z in pickups:
            n=z.get('upgradeWeeks',0);gain=z.get('upgradePoints',0)
            z['outcomeGrade']=grade(75+2.5*gain/n if n else None,'Marginal optimal-lineup points per positive upgrade week; zero/unused depth not penalized; coverage-only value reported separately')
        for z in d['departures']:
            window=z['throughWeek']-z['firstAbsentWeek']+1
            z['outcomeGrade']=comparative(z.get('replacementStarterPoints'),z.get('otherTeamStarterPoints'),10*window,'Replacement vs released player observed starter production',window<4) if finite(z.get('observedProductionGap')) else grade(None,'No verified paired replacement')
        for z in d['trades']:
            window=z['throughWeek']-z['fromWeek']+1
            z['outcomeGrade']=comparative(z.get('receivedStarterPoints'),z.get('surrenderedStarterPoints'),10*window,'Received vs surrendered observed starter production',window<4)
        for w in d['weeks']:w['outcomeGrade']=efficiency([w],'Actual / optimal legal snapshot lineup points')
        # Portfolio value in actual points per pick; do not average bounded individual grades.
        picks=[z for z in d['draft'] if z['keeper'] is False and finite(z.get('roundPeerDelta'))]
        delta=mean(z['roundPeerDelta'] for z in picks) if len(picks)>=3 else None
        # Only material, complete paired releases count. Zero/zero is neither a success nor failure.
        drops=[z for z in d['departures'] if z['throughWeek']-z['firstAbsentWeek']==3 and finite(z.get('observedProductionGap')) and (z.get('replacementStarterPoints')!=0 or z.get('otherTeamStarterPoints')!=0)]
        trade=[z for z in d['trades'] if z['throughWeek']-z['fromWeek']==3 and finite(z.get('observedProductionGap'))]
        up=sum(z.get('upgradeWeeks',0) for z in pickups); gain=sum(z.get('upgradePoints',0) for z in pickups)
        cats={
            'draft':grade(75+1.5*delta if finite(delta) else None,'Portfolio: 75 + 1.5 × mean same-round surplus per non-keeper pick'),
            'keeper':average([z['outcomeGrade'] for z in d['draft'] if z['keeper'] is True],'Keeper production vs peers; cost not known'),
            'acquisitions':grade(75+2.5*gain/up if up else None,'75 + 2.5 × marginal points per positive upgrade player-week; no penalty for unused depth or unavailable waivers'),
            'departures':grade(75-mean(z['observedProductionGap'] for z in drops) if len(drops)>=2 else None,'75 + mean net replacement points, ≥2 material paired complete four-week releases'),
            'trades':average([z['outcomeGrade'] for z in trade],'Complete four-week trade outcomes'),
            'lineups':efficiency(d['weeks'],'All weekly lineup outcomes; actual close games (≤10 pts) weighted 1.5×',True),
            'roster':grade(a.get('readinessPct'),'Percent of legal lineup stress tests still fillable after removing one offensive starter; no IR, no required K/D/ST backup')}
        for k,g in cats.items():g['weight']=WEIGHTS[k]
        covered=sum(WEIGHTS[k] for k,g in cats.items() if finite(g['score']))
        overall=grade(sum(WEIGHTS[k]*g['score'] for k,g in cats.items() if finite(g['score']))/covered if covered>=40 and finite(cats['draft']['score']) and finite(cats['lineups']['score']) else None,'Weighted observed outcomes v2; available categories only; no causal skill claim')
        d['reportCard']={'overall':overall,'categories':cats,'coveredWeight':covered,'totalWeight':100}
        a.update(acquisitionUpgradePoints=round(gain,3),acquisitionUpgradeWeeks=up,acquisitionCoverageWeeks=sum(z.get('essentialCoverageWeeks',0) for z in pickups),materialReleaseComparisons=len(drops),draftPortfolioMeanDelta=round(delta,3) if finite(delta) else None)
        # Structured facts, not generic advice or a speculative explanation of manager intent.
        d['seasonReview']={'strengths':sorted([k for k,g in cats.items() if finite(g['score']) and g['score']>=80],key=lambda k:-cats[k]['score'])[:3], 'priorities':sorted([k for k,g in cats.items() if finite(g['score']) and g['score']<80],key=lambda k:cats[k]['score'])[:3], 'unscored':[k for k,g in cats.items() if not finite(g['score'])]}
    p['gradingMethod']='observed_outcomes_v2';return p

def validate(p):
    for d in p['teams'].values():
        if 'reportCard' not in d:continue
        card=d['reportCard'];cats=card['categories'];assert set(cats)==set(WEIGHTS)
        assert all(g['weight']==WEIGHTS[k] for k,g in cats.items())
        cov=sum(WEIGHTS[k] for k,g in cats.items() if finite(g['score']));assert card['coveredWeight']==cov
        for g in [card['overall'],*cats.values(),*(z['outcomeGrade'] for key in ('draft','stints','departures','trades','weeks') for z in d[key] if 'outcomeGrade' in z)]:
            assert g['score'] is None or 0<=g['score']<=100;assert g['letter']==letter(g['score'])
        if finite(card['overall']['score']):assert abs(card['overall']['score']-sum(WEIGHTS[k]*g['score'] for k,g in cats.items() if finite(g['score']))/cov)<.011
        for z in d['stints']:
            if 'upgradeWeeks' in z:assert 0<=z['upgradeWeeks']<=z['upgradeComparableWeeks']<=z['upgradeActiveWeeks'] and z['upgradeComparableWeeks']+z['essentialCoverageWeeks']<=z['upgradeActiveWeeks'] and z['upgradePoints']>=0
        a=d.get('assessment',{});assert a.get('readinessCovered',0)<=a.get('readinessChecks',0)

def self_test():
    assert sum(WEIGHTS.values())==100 and letter(97)=='A+' and letter(89.9)=='B+' and letter(90)=='A−'
    assert comparative(20,20,40,'x')['score']==75
    assert comparative(60,20,40,'x')['score']==100
    assert comparative(20,60,40,'x')['score']==50
    assert comparative(None,0,40,'x')['letter'] is None
    assert average([grade(90,'x',True)],'x')['score'] is None
    assert efficiency([{'actual':90,'optimalPoints':100}],'x')['letter']=='A−'
    entries=[{'playerId':1,'role':'starter','eligibleSlots':[2,23]},{'playerId':2,'role':'bench','eligibleSlots':[23]},{'playerId':3,'role':'ir','eligibleSlots':[2,23]}]
    assert legal(entries,{2:1,23:1}) and not legal(entries[1:],{2:1,23:1})
    p={'teams':{'a':{'draft':[{'keeper':False,'originalStintPoints':30,'roundPeerMean':20,'roundPeerDelta':10} for _ in range(3)],'stints':[{'source':'waiver','upgradeWeeks':0,'upgradePoints':0,'upgradeComparableWeeks':0,'upgradeActiveWeeks':0,'essentialCoverageWeeks':0}],'departures':[],'trades':[],'weeks':[{'actual':90,'opponentPoints':50,'optimalPoints':100}],'assessment':{'readinessPct':90}}}}
    apply(p);validate(p);c=p['teams']['a']['reportCard'];assert c['coveredWeight']==60 and c['overall']['score']==90 and c['categories']['trades']['score'] is None and c['categories']['acquisitions']['score'] is None
    p['teams']['a']['stints'][0].update(upgradeWeeks=2,upgradePoints=20,upgradeComparableWeeks=2,upgradeActiveWeeks=2,essentialCoverageWeeks=0);apply(p);validate(p);assert p['teams']['a']['reportCard']['categories']['acquisitions']['score']==100
    assert efficiency([{'actual':100,'optimalPoints':100,'opponentPoints':50},{'actual':60,'optimalPoints':100,'opponentPoints':65}],'x',True)['score']==76
    print('PASS: v2 portfolio grading, plus/minus, opportunity-safe acquisition, legal readiness, close-game weighting and weighted coverage')
if __name__=='__main__':self_test()
