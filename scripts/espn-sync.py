#!/usr/bin/env python3
"""Collect sanitized forecast and (only on confirmed rollover) one weekly import packet."""
import copy
import importlib.util
import json
import sys
from datetime import datetime, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location('preview', ROOT/'scripts/espn-preview.py')
P = importlib.util.module_from_spec(spec)
spec.loader.exec_module(P)
C = P.C
live_spec = importlib.util.spec_from_file_location('live', ROOT/'scripts/espn-live-preview.py')
L = importlib.util.module_from_spec(live_spec)
live_spec.loader.exec_module(L)
VIEWS = ['mSettings','mTeam','mStandings','mMatchup','mMatchupScore','mRoster']
FIELDS = {'wins':'wins','losses':'losses','ties':'ties','pf':'pointsFor','pa':'pointsAgainst'}


def official_standings(payload, ids, target):
    result={}
    for t in payload['teams']:
        tid=ids[t['id']]; rec=t.get('record',{}).get('overall',{})
        row={k:rec.get(v) for k,v in FIELDS.items()}
        C.require(all(C.numeric(v) for v in row.values()),f'{tid}: incomplete standings')
        C.require(all(type(row[k]) is int and row[k]>=0 for k in ('wins','losses','ties')) and sum(row[k] for k in ('wins','losses','ties'))==target,f'{tid}: standings not finalized through W{target}')
        row['espnPlayoffPct']=None # No verified current ESPN probability field.
        result[tid]=row
    C.require(len(result)==12,'Incomplete independent standings')
    return result


def reconcile_scores(base, standings):
    totals={t['id']:{'wins':0,'losses':0,'ties':0,'pf':0,'pa':0} for t in base['teams']}
    for w in base['weeks'][:base['completedWeek']]:
        for g in w['games']:
            a,b=totals[g['a']],totals[g['b']]; x,y=g['scoreA'],g['scoreB']
            a['pf']+=x; a['pa']+=y; b['pf']+=y; b['pa']+=x
            if x==y: a['ties']+=1; b['ties']+=1
            elif x>y: a['wins']+=1; b['losses']+=1
            else: a['losses']+=1; b['wins']+=1
    for tid,t in totals.items():
        C.require(all(C.equal(t[k],standings[tid][k]) for k in FIELDS),f'{tid}: score/standings reconciliation failed')


def prepare(base, fetch=C.fetch, public=L.public_json):
    done=base['completedWeek']; last=base['regularSeasonWeeks']
    C.require(base['season']==C.SEASON,'Canonical season mismatch')
    if done==last: return None,None
    payload=fetch(VIEWS); ids=C.map_teams(base,payload['teams']); C.verify_schedule(base,payload,ids)
    rules=payload.get('settings',{}).get('scheduleSettings',{})
    C.require(rules.get('matchupPeriodCount')==last and rules.get('playoffTeamCount')==7 and rules.get('playoffSeedingRule')=='TOTAL_POINTS_SCORED','ESPN league settings changed or unavailable')
    current=payload.get('status',{}).get('currentMatchupPeriod')
    C.require(type(current) is int and current>=done+1,'ESPN current week unavailable or behind baseline')
    if current==done+1:
        C.require(not C.check_standings(base,payload,ids),'Standings changed before week rollover; wait for ESPN finalization or investigate correction')
        return None,L.build(base,fetch,public)
    target=done+1
    C.require(current==target+1,'More than one week advanced; manual reconciliation required')
    candidate=copy.deepcopy(base); games=C.matchup_map(payload,ids,target)
    for g in candidate['weeks'][target-1]['games']:
        raw,pair=games[frozenset((g['a'],g['b']))]
        a,b=pair[g['a']],pair[g['b']]; x,y=a.get('totalPoints'),b.get('totalPoints')
        C.require(C.numeric(x) and C.numeric(y),'Final scores incomplete')
        home,away=raw.get('home',{}),raw.get('away',{})
        h,v=home.get('totalPoints'),away.get('totalPoints')
        C.require(C.numeric(h) and C.numeric(v),'Missing official home/away score')
        expected='HOME' if h>v else 'AWAY' if v>h else 'TIE'
        C.require(raw.get('winner')==expected,f'W{target}: result not final or winner inconsistent')
        g.update(scoreA=x,scoreB=y)
    standings=official_standings(payload,ids,target)
    candidate.update(completedWeek=target,standingsCheck=standings,projections=None)
    reconcile_scores(candidate,standings)
    # Verify all historical scores again against the new baseline.
    C.verify_schedule(candidate,payload,ids)
    preview=L.build(candidate,fetch,public) if target<last else None
    if target==last:
        end=fetch(VIEWS); endids=C.map_teams(candidate,end['teams'])
        C.require(endids==ids and end.get('status',{}).get('currentMatchupPeriod')==current,'ESPN changed during collection')
        C.verify_schedule(candidate,end,endids)
        C.require(not C.check_standings(candidate,end,endids),'Final standings changed during collection')
    date=datetime.now(ZoneInfo('America/Kentucky/Louisville')).date().isoformat()
    packet={'schemaVersion':1,'season':base['season'],'baseCompletedWeek':done,'completedWeek':target,'asOf':date,'games':candidate['weeks'][target-1]['games'],'standingsCheck':standings,'projections':preview['projectionWeeks'][str(target+1)] if preview else None,'sourceNotes':[f'W{target} automatically reconciled against ESPN final scores and independent standings after matchup-period rollover. ESPN playoff percentages unavailable; not carried forward.']}
    return packet,preview


def main():
    C.require(len(sys.argv)==2,'Expected temporary directory')
    out=Path(sys.argv[1]).resolve(); C.require(out!=ROOT and ROOT not in out.parents,'Output must be outside repository')
    out.mkdir(parents=True,exist_ok=True)
    C.require(not any((out/name).exists() for name in ('packet.json','preview.json')),'Temporary output already exists')
    base=json.loads((ROOT/'data/season-2026.json').read_text())
    packet,preview=prepare(base)
    for name,data in [('packet.json',packet),('preview.json',preview)]:
        if data is not None: (out/name).write_text(json.dumps(data,allow_nan=False)+'\n')
    print('PASS: '+(f'W{packet["completedWeek"]} confirmed final; all 12 records and PF/PA reconciled' if packet else 'No weekly rollover needed'))
    print('PASS: '+('Forecast inputs collected for '+', '.join('W'+k for k in preview['projectionWeeks']) if preview else 'Regular season complete; no future regular-season projections required'))

if __name__=='__main__':
    try: main()
    except C.CheckError as e: sys.exit('FAIL: '+str(e))
    except Exception: sys.exit('FAIL: Unexpected response/schema or local file error; no raw response logged.')
