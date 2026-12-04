"""FFFL report cards: observed outcome grades, not causal skill estimates."""
from statistics import mean
import math
WEIGHTS={'draft':20,'keeper':5,'acquisitions':20,'departures':15,'trades':10,'lineups':20,'closeGames':10}
def finite(x):return type(x) in (int,float) and math.isfinite(x)
def letter(x):return None if not finite(x) else 'A' if x>=90 else 'B' if x>=80 else 'C' if x>=70 else 'D' if x>=60 else 'F'
def grade(score,basis,provisional=False):
    v=round(max(0,min(100,score)),2) if finite(score) else None
    return dict(score=v,letter=letter(v),basis=basis,provisional=bool(provisional))
def comparative(actual,benchmark,floor,basis,provisional=False):
    if not finite(actual) or not finite(benchmark):return grade(None,basis,provisional)
    return grade(75+50*(actual-benchmark)/max(floor,abs(actual)+abs(benchmark)),basis,provisional)
def average(rows,basis,minimum=1):
    scores=[g['score'] for g in rows if g and finite(g.get('score')) and not g.get('provisional')]
    return grade(mean(scores) if len(scores)>=minimum else None,basis)
def efficiency(rows,basis):
    if not rows or any(not finite(w.get('optimalPoints')) or not finite(w.get('actual')) for w in rows):return grade(None,basis)
    opt=sum(w['optimalPoints'] for w in rows)
    return grade(100*sum(w['actual'] for w in rows)/opt if opt>0 else None,basis)
def apply(p):
    teams=p['teams']; all_draft=[(t,z) for t,d in teams.items() for z in d['draft']]; all_stints=[(t,z) for t,d in teams.items() for z in d['stints'] if z['source'] in ('waiver','free_agent') and z['rosteredWeeks']>=2]
    for t,d in teams.items():
        for z in d['draft']:
            if z['keeper'] is True:
                peers=[q['originalStintPoints'] for ot,q in all_draft if ot!=t and q['keeper'] is True and finite(q.get('originalStintPoints'))]
                z['outcomeGrade']=comparative(z['originalStintPoints'],mean(peers) if len(peers)>=3 else None,40,'Keeper contribution versus other keepers; cost not adjusted')
            elif z['keeper'] is False:
                z['outcomeGrade']=comparative(z['originalStintPoints'],z.get('positionPeerMean'),40,'Same position ±2 rounds') if finite(z.get('positionPeerMean')) else comparative(z['originalStintPoints'],z.get('roundPeerMean'),40,'Same-round non-keeper peers')
            else:z['outcomeGrade']=grade(None,'Keeper designation unknown')
        for z in d['stints']:
            if z['source'] not in ('waiver','free_agent'):continue
            peers=[q['starterPoints']/q['rosteredWeeks'] for ot,q in all_stints if ot!=t and q['source']==z['source'] and abs(q['rosteredWeeks']-z['rosteredWeeks'])<=2 and finite(q.get('starterPoints'))]
            actual=z['starterPoints']/z['rosteredWeeks'] if z['rosteredWeeks']>=2 else None
            z['outcomeGrade']=comparative(actual,mean(peers) if len(peers)>=3 else None,5,'Starter points per rostered week vs same source, similar duration (other teams); depth not graded')
        for z in d['departures']:
            window=z['throughWeek']-z['firstAbsentWeek']+1
            z['outcomeGrade']=comparative(z.get('replacementStarterPoints'),z.get('otherTeamStarterPoints'),10*window,'Replacement vs released player observed starter production',window<4) if finite(z.get('observedProductionGap')) else grade(None,'No verified paired replacement')
        for z in d['trades']:
            window=z['throughWeek']-z['fromWeek']+1
            z['outcomeGrade']=comparative(z.get('receivedStarterPoints'),z.get('surrenderedStarterPoints'),10*window,'Received vs surrendered observed starter production',window<4)
        for w in d['weeks']:
            w['outcomeGrade']=efficiency([w],'Actual / optimal legal snapshot lineup points')
        close=[w for w in d['weeks'] if abs(w['actual']-w['opponentPoints'])<=10]; other=[w for w in d['weeks'] if w not in close]
        cats={
            'draft':average([z['outcomeGrade'] for z in d['draft'] if z['keeper'] is False],'Non-keeper pick outcomes',3),
            'keeper':average([z['outcomeGrade'] for z in d['draft'] if z['keeper'] is True],'Keeper outcome; no cost adjustment'),
            'acquisitions':average([z.get('outcomeGrade') for z in d['stints'] if z['source'] in ('waiver','free_agent')],'Comparable waiver/free-agent stints',2),
            'departures':average([z['outcomeGrade'] for z in d['departures']],'Paired four-week release outcomes',2),
            'trades':average([z['outcomeGrade'] for z in d['trades']],'Four-week observed trade outcomes'),
            'lineups':efficiency(other,'Non-close game lineup efficiency'),
            'closeGames':efficiency(close,'Close game lineup efficiency (margin ≤10)') if len(close)>=3 else grade(None,'At least three close games required')}
        # When fewer than three close games, combine them with the other lineup weeks, so no weeks are lost.
        if len(close)<3:cats['lineups']=efficiency(d['weeks'],'All weekly lineup outcomes; fewer than three close games')
        for k,g in cats.items():g['weight']=WEIGHTS[k]
        covered=sum(WEIGHTS[k] for k,g in cats.items() if finite(g['score']))
        overall=grade(sum(WEIGHTS[k]*g['score'] for k,g in cats.items() if finite(g['score']))/covered if covered>=40 and finite(cats['draft']['score']) and finite(cats['lineups']['score']) else None,'Weighted observed outcomes, available categories only')
        d['reportCard']={'overall':overall,'categories':cats,'coveredWeight':covered,'totalWeight':100}
    p['gradingMethod']='observed_outcomes_v1';return p

def validate(p):
    for d in p['teams'].values():
        if 'reportCard' not in d:continue
        card=d['reportCard']; cats=card['categories']; assert set(cats)==set(WEIGHTS)
        cov=sum(WEIGHTS[k] for k,g in cats.items() if finite(g['score']));assert card['coveredWeight']==cov
        for g in [card['overall'],*cats.values(),*(z['outcomeGrade'] for key in ('draft','stints','departures','trades','weeks') for z in d[key] if 'outcomeGrade' in z)]:
            assert g['score'] is None or 0<=g['score']<=100;assert g['letter']==letter(g['score'])
        if finite(card['overall']['score']):assert abs(card['overall']['score']-sum(WEIGHTS[k]*g['score'] for k,g in cats.items() if finite(g['score']))/cov)<.011

def self_test():
    assert comparative(20,20,40,'x')['score']==75
    assert comparative(60,20,40,'x')['score']==100
    assert comparative(20,60,40,'x')['score']==50
    assert comparative(None,0,40,'x')['letter'] is None
    assert average([grade(90,'x',True)],'x')['score'] is None
    assert efficiency([{'actual':90,'optimalPoints':100}],'x')['letter']=='A'
    p={'teams':{'a':{'draft':[{'keeper':False,'originalStintPoints':30,'roundPeerMean':20} for _ in range(3)],'stints':[],'departures':[],'trades':[],'weeks':[{'actual':90,'opponentPoints':50,'optimalPoints':100}]}}}
    apply(p);validate(p);c=p['teams']['a']['reportCard'];assert c['coveredWeight']==40 and c['overall']['score']==87.5 and c['categories']['trades']['score'] is None
    print('PASS: outcome grades, neutral benchmark, missing evidence, weighted coverage and reconciliation')
if __name__=='__main__':self_test()
