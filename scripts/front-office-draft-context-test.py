"""Offline regression for overlapping QB absences, ownership and point attribution."""
from collections import defaultdict
from copy import deepcopy
from types import SimpleNamespace


def run(module):
    ball = SimpleNamespace(teams=defaultdict(set),schedule=defaultdict(set),roster_codes=defaultdict(set),
                           medical_reports=defaultdict(set),played=set())
    team='one'
    players={1:'First QB',2:'Second QB',3:'Waiver QB'}
    base={'season':2001,'completedWeek':5,'teams':{team:{'weeks':[],'draft':[
        dict(name=players[p],pick=p,position='QB',originalStintWeeks=2 if p==1 else 5,
             outcomeGrade={'score':78}) for p in (1,2)],'reportCard':{'unchanged':True}}}}
    rosters=[]; ownership={}; scores={}
    for w in range(1,6):
        entries=[]
        for pid in (1,2,3):
            ball.teams[w,pid]={'X'}
            if w!=3: ball.schedule[w,'X']={'game'}
            if pid==1 and w in (2,4,5): ball.roster_codes[w,pid,'X']={('RES','R01')}
            if pid==2 and w in (2,4,5): ball.medical_reports[w,pid,'X']={True}
            if (w,pid) in ((1,1),(1,2),(5,2)):ball.played.add((w,pid))
            if pid==1 and w>2:continue
            entries.append(dict(playerId=pid,playerName=players[pid],role='starter' if pid==3 else 'bench',
                                eligibleSlots=[0,20],slot=0 if pid==3 else 20))
            ownership[w,team,pid]=('waiver' if pid==3 else 'draft',(team,pid,2 if pid==3 else 0,None))
            scores[w,team,pid]=(15 if pid==3 else 0,'weekly_stat')
        rosters.append(dict(week=w,team=team,entries=entries))
    bundle=dict(draft=[dict(team=team,playerId=p,pick=p) for p in (1,2)],rosters=rosters)
    analytics=SimpleNamespace(attribution=lambda b:(ownership,{}),resolve_scores=lambda b:(scores,{},{}))
    report=module.apply(deepcopy(base),bundle,ball,{},analytics)
    result=report['teams'][team]
    first,second=(p['availability'] for p in result['draft'])
    assert [(r['week'],r['held']) for r in first['missed']]==[(2,True),(4,False),(5,False)]
    assert second['benchPlayed']==[1,5] and second['byes']==[3]
    assert [r['week'] for r in result['draftAbsences'] if r['entireDraftedRoom']]==[2,4]
    assert result['draftAbsences'][0]['starters']==[dict(name='Waiver QB',source='waiver',points=15,provisional=False)]
    assert result['reportCard']==base['teams'][team]['reportCard']
    ball.roster_codes[2,1,'X']=set()
    assert module.apply(deepcopy(base),bundle,ball,{},analytics)['teams'][team]['draft'][0]['availability']['missed']==[]
    print('PASS: draft injury context, both QBs out, bye, post-departure continuity, played override, and actual replacement')


if __name__ == '__main__':
    import importlib.util
    from pathlib import Path

    spec = importlib.util.spec_from_file_location('draft_context', Path(__file__).with_name('front-office-draft-context.py'))
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    run(module)
