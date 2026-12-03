#!/usr/bin/env python3
"""Read-only live model probe. Only aggregate fantasy-team data leaves memory."""
import importlib.util, json, sys
from pathlib import Path
from urllib import request, parse, error

ROOT=Path(__file__).resolve().parents[1]
spec=importlib.util.spec_from_file_location('preview',ROOT/'scripts/espn-preview.py')
P=importlib.util.module_from_spec(spec); spec.loader.exec_module(P); C=P.C

def public_json(path, args):
    url='https://site.api.espn.com/apis/site/v2/sports/football/nfl/'+path+'?'+parse.urlencode(args)
    req=request.Request(url,headers={'Accept':'application/json','User-Agent':'Mozilla/5.0'})
    try:
        with request.build_opener(C.NoRedirect()).open(req,timeout=30) as res: return json.load(res)
    except error.HTTPError as e: raise C.CheckError(f'NFL public API HTTP {e.code}') from None
    except Exception: raise C.CheckError('NFL public API network/JSON error') from None

def nfl_states(board, team_payload, week, season):
    C.require(board.get('week',{}).get('number')==week and board.get('season',{}).get('year')==season and board.get('season',{}).get('type')==2,'NFL scoreboard season/week mismatch')
    teams=team_payload['sports'][0]['leagues'][0]['teams']
    valid={int(x['team']['id']) for x in teams}; C.require(len(valid)==32,'Expected 32 NFL teams')
    events=board.get('events',[]); C.require(12<=len(events)<=16,'NFL scoreboard incomplete or unexpected game count')
    states={}
    for event in events:
        comps=event.get('competitions',[]); C.require(len(comps)==1,'Unexpected NFL competition count')
        comp=comps[0]; status=comp.get('status') or event.get('status') or {}; typ=status.get('type') or {}
        state=typ.get('state'); frac=None; phase='unknown'
        if state=='pre' and typ.get('name')=='STATUS_SCHEDULED': phase,frac='pre',1.0
        elif state=='post' and typ.get('completed') is True: phase,frac='final',0.0
        elif state=='in':
            period,clock=status.get('period'),status.get('clock')
            if type(period) is int and 1<=period<=4 and C.numeric(clock) and 0<=clock<=900:
                phase,frac='in',max(0.005,((4-period)*900+clock)/3600)
            elif type(period) is int and period>=5 and C.numeric(clock) and 0<=clock<=900: phase,frac='in',max(0.005,clock/3600)
        competitors=comp.get('competitors',[]); C.require(len(competitors)==2,'Unexpected NFL competitor count')
        for item in competitors:
            tid=int(item['team']['id']); C.require(tid in valid and tid not in states,'NFL team mapping duplicate/unknown'); states[tid]=(phase,frac)
    return valid,states

def explicit_actual(entry,week):
    pool=entry.get('playerPoolEntry') or {}; player=pool.get('player') or {}
    stats=player.get('stats') or pool.get('stats') or []
    vals=[s['appliedTotal'] for s in stats if s.get('statSourceId')==0 and s.get('statSplitTypeId')==1 and s.get('scoringPeriodId')==week and C.numeric(s.get('appliedTotal'))]
    if vals and all(C.equal(v,vals[0]) for v in vals): return vals[0],True
    value=pool.get('appliedStatTotal'); return (value if C.numeric(value) else None),False

def classify(side,week,valid,states):
    roster=(side.get('rosterForCurrentScoringPeriod') or {}).get('entries') or []
    starters=[e for e in roster if isinstance(e.get('lineupSlotId'),int) and e['lineupSlotId'] not in (20,21)]
    counts={k:0 for k in ('pre','in','final','bye','unknown')}; remaining=weight=0.; actuals=[]; explicit=0; complete=True
    for e in starters:
        pool=e.get('playerPoolEntry') or {}; player=pool.get('player') or {}; pid=player.get('proTeamId'); proj=C.player_projection(e,week)
        phase,frac=states.get(pid,('unknown',None))
        if pid in valid and pid not in states and proj==0: phase,frac='bye',0.
        counts[phase]+=1
        a,verified=explicit_actual(e,week); explicit+=verified
        if phase in ('final','bye'): actuals.append(0. if phase=='bye' and a is None else a)
        if not C.numeric(proj) or frac is None: complete=False; continue
        w=0. if phase=='bye' else max(1.,proj); weight+=w; remaining+=w*frac
    score=side.get('totalPointsLive'); projected=side.get('totalProjectedPointsLive')
    score=score if C.numeric(score) else None; projected=projected if C.numeric(projected) else None
    state='unavailable'; reason='incomplete game-state or score coverage'; frac=None
    if len(starters)==9 and complete and counts['unknown']==0 and score is not None:
        if counts['in']==0 and counts['final']==0 and counts['pre']>0 and abs(score)<0.001:
            state='pregame'; reason='no active starters have started'; frac=1.
        elif counts['in']==0 and counts['pre']==0 and len(actuals)==9 and all(C.numeric(v) for v in actuals) and abs(sum(actuals)-score)<.001:
            state='locked'; reason='all starters done or bye; player points reconcile'; frac=0.
        elif weight>0 and remaining>0 and projected is not None and (counts['in'] or counts['final']):
            state='live'; reason='ESPN projected finish, scaled remaining uncertainty'; frac=min(1.,remaining/weight)
    return {'state':state,'reason':reason,'score':score,'projected':projected,'remainingFraction':frac,'counts':counts,'explicitActualCoverage':explicit,'starterCount':len(starters)}

def build(base,fetch=C.fetch,public=public_json):
    captured={}
    def wrapped(views,week=None):
        p=fetch(views,week)
        if week==base['completedWeek']+1: captured['current']=p
        if week is None and 'mSettings' in views: captured['base']=p
        return p
    p=P.build(base,wrapped); week=base['completedWeek']+1
    board=public('scoreboard',{'dates':base['season'],'seasontype':2,'week':week,'limit':100})
    teams=public('teams',{'limit':100})
    valid,states=nfl_states(board,teams,week,base['season']); ids=C.map_teams(base,captured['base']['teams'])
    rows={}
    for _,pair in C.matchup_map(captured['current'],ids,week).values():
        for tid,side in pair.items(): rows[tid]=classify(side,week,valid,states)
    C.require(set(rows)=={t['id'] for t in base['teams']},'Incomplete live team coverage')
    p['liveModel']={'week':week,'teams':rows}; p['nflCoverage']={'scheduledTeams':len(states),'knownTeams':len(valid),'gameStates':{k:sum(v[0]==k for v in states.values())//2 for k in ('pre','in','final','unknown')}}
    return p

def main():
    C.require(len(sys.argv)==2,'Expected temporary output file')
    out=Path(sys.argv[1]).resolve(); C.require(out!=ROOT and ROOT not in out.parents,'Output must be outside repository')
    base=json.loads((ROOT/'data/season-2026.json').read_text()); C.require(base['completedWeek']<base['regularSeasonWeeks'],'Regular season complete')
    p=build(base); out.write_text(json.dumps(p,allow_nan=False)+'\n')
    print('PASS: Read-only ESPN fantasy and public NFL data collected; aggregate results only')
if __name__=='__main__':
    try: main()
    except C.CheckError as e: sys.exit('FAIL: '+str(e))
    except Exception: sys.exit('FAIL: Unexpected response/schema or local file error; no raw response logged.')
