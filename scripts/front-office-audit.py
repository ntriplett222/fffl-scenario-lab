#!/usr/bin/env python3
"""Read-only aggregate capability audit. Never publish raw ESPN payloads."""
import collections
import importlib.util
import json
import os
from pathlib import Path
import sys
from urllib import request, parse, error

ROOT = Path(__file__).resolve().parents[1]
KINDS = ('FREEAGENT','WAIVER','WAIVER_ERROR','TRADE_ACCEPT','TRADE_ACCEPTED','DROP','ADD')
STATUSES = ('EXECUTED','FAILED','CANCELLED','CANCELED','PENDING','INVALID','PROCESSED','REJECTED','VETOED')
ACTIONS = ('ADD','DROP','TRADE')

def obj(x): return x if isinstance(x, dict) else {}
def arr(x): return x if isinstance(x, list) else []
def num(x):
    import math
    return type(x) in (int,float) and math.isfinite(x)
def pid(e):
    p=obj(e.get('playerPoolEntry')); q=obj(p.get('player'))
    return e.get('playerId',p.get('id',q.get('id')))
def stat(e,w,source):
    p=obj(e.get('playerPoolEntry')); q=obj(p.get('player'))
    # Never use a season total or an unscoped appliedStatTotal as a historical weekly score.
    values=[s['appliedTotal'] for s in arr(q.get('stats') or p.get('stats')) if isinstance(s,dict) and s.get('scoringPeriodId')==w and s.get('statSourceId')==source and s.get('statSplitTypeId')==1 and num(s.get('appliedTotal'))]
    return values[0] if values and all(abs(v-values[0])<.001 for v in values) else None

def roster_summary(side,w,target,slots):
    r=obj(side.get('rosterForCurrentScoringPeriod'))
    if not isinstance(r.get('entries'),list): return None
    entries=[e for e in r['entries'] if isinstance(e,dict) and type(pid(e)) is int and pid(e)>0]
    ids=[pid(e) for e in entries]; starters=[e for e in entries if type(e.get('lineupSlotId')) is int and e['lineupSlotId'] not in (20,21)]
    bench=[e for e in entries if e.get('lineupSlotId') in (20,21)]
    totals=[stat(e,w,0) for e in starters]; all_actual=sum(stat(e,w,0) is not None for e in entries)
    slot_counts=collections.Counter(e['lineupSlotId'] for e in starters)
    valid_slots=all(k in slots and n<=slots[k] for k,n in slot_counts.items()) if slots else False
    def player(e): return obj(obj(e.get('playerPoolEntry')).get('player'))
    return dict(entries=len(entries),starters=len(starters),bench=len(bench),actual=all_actual,bench_actual=sum(stat(e,w,0) is not None for e in bench),projected=sum(stat(e,w,1) is not None for e in entries),eligible=sum(isinstance(player(e).get('eligibleSlots'),list) and bool(player(e)['eligibleSlots']) for e in entries),injury=sum('injuryStatus' in player(e) for e in entries),roster_unique=len(ids)==len(set(ids)),slot_valid=valid_slots,score_match=num(target) and len(starters)+len(bench)==len(entries) and all(v is not None for v in totals) and abs(sum(totals)-target)<.01,ids=set(ids))

def draft_summary(payload,teams):
    picks=obj(payload.get('draftDetail')).get('picks')
    if not isinstance(picks,list): return None
    good=[p for p in picks if isinstance(p,dict)]
    ids=[p.get('playerId') for p in good if type(p.get('playerId')) is int and p['playerId']>0]
    return dict(rows=len(picks),valid_player=len(ids),unique_players=len(set(ids)),team_mapped=sum(p.get('teamId') in teams for p in good),round=sum(type(p.get('roundId')) is int for p in good),overall_pick=sum(type(p.get('overallPickNumber')) is int for p in good),teams_with_picks=len({p['teamId'] for p in good if p.get('teamId') in teams}),keeper_field=sum('keeper' in p or 'isKeeper' in p for p in good),auction_field=sum(num(p.get('bidAmount')) for p in good))

def txn_summary(payload,seen):
    rows=payload.get('transactions')
    if not isinstance(rows,list): return None
    c=collections.Counter(); kinds=collections.Counter(); statuses=collections.Counter(); actions=collections.Counter()
    for t in rows:
        if not isinstance(t,dict): c['malformed']+=1; continue
        c['rows']+=1; k=t.get('type'); s=t.get('status')
        kinds[k if k in KINDS else 'OTHER_OR_MISSING']+=1
        statuses[s if s in STATUSES else 'OTHER_OR_MISSING']+=1
        ident=t.get('id',t.get('transactionId'))
        if isinstance(ident,(str,int)) and not isinstance(ident,bool):
            c['id_present']+=1
            if str(ident) not in seen: c['new_unique_ids']+=1; seen.add(str(ident))
        c['timestamp']+=int(any(num(t.get(x)) for x in ('proposedDate','processDate','executionDate','date')))
        c['period']+=int(type(t.get('scoringPeriodId')) is int)
        c['team']+=int(type(t.get('teamId')) is int)
        c['bid_field']+=int(any(num(t.get(x)) for x in ('bidAmount','bid','faabBid')))
        c['priority_field']+=int(any(num(t.get(x)) for x in ('waiverPriority','waiverOrder','priority')))
        c['failure_metadata']+=int(any(x in t and t[x] is not None for x in ('error','errorCode','errorMessage','message','errorDetails')))
        c['items_list']+=int(isinstance(t.get('items'),list)); items=arr(t.get('items'))
        for i in items:
            if not isinstance(i,dict): continue
            c['items']+=1; a=i.get('type'); actions[a if a in ACTIONS else 'OTHER_OR_MISSING']+=1
            c['item_player']+=int(type(i.get('playerId')) is int and i['playerId']>0)
            c['item_team']+=int(any(type(i.get(x)) is int for x in ('fromTeamId','toTeamId','teamId')))
    return dict(counts=dict(c),types=dict(kinds),statuses=dict(statuses),actions=dict(actions))

def emit(label, value): print(label+' '+json.dumps(value,sort_keys=True,separators=(',',':')),flush=True)

def transaction_fetch(C,w,filtered):
    """Reuse the authenticated, validated league endpoint; filter only documented types."""
    swid,s2=os.environ.get('ESPN_SWID'),os.environ.get('ESPN_S2')
    C.require(swid and s2,'Required secrets unavailable')
    args=[('view','mTransactions2'),('scoringPeriodId',w)]
    url=f'https://lm-api-reads.fantasy.espn.com/apis/v3/games/ffl/seasons/{C.SEASON}/segments/0/leagues/{C.LEAGUE}?'+parse.urlencode(args)
    headers={'Cookie':f'SWID={swid}; espn_s2={s2}','Accept':'application/json','User-Agent':'Mozilla/5.0'}
    if filtered: headers['X-Fantasy-Filter']=json.dumps({'transactions':{'filterType':{'value':list(KINDS)},'limit':1000}})
    try:
        with request.build_opener(C.NoRedirect()).open(request.Request(url,headers=headers),timeout=20) as res: payload=json.load(res)
    except error.HTTPError as e: raise C.CheckError(f'HTTP {e.code}') from None
    except Exception: raise C.CheckError('network/JSON failure') from None
    C.require(isinstance(payload,dict) and str(payload.get('id'))==str(C.LEAGUE) and str(payload.get('seasonId'))==str(C.SEASON),'Wrong league/season')
    return payload

def audit():
    spec=importlib.util.spec_from_file_location('collector',ROOT/'scripts/espn-collector.py'); C=importlib.util.module_from_spec(spec);spec.loader.exec_module(C)
    base=json.loads((ROOT/'data/season-2026.json').read_text()); C.require(base['season']==C.SEASON,'Canonical season mismatch')
    payload=C.fetch(['mSettings','mTeam','mDraftDetail','mMatchupScore']); ids=C.map_teams(base,payload['teams']); done=base['completedWeek']; current=obj(payload.get('status')).get('currentMatchupPeriod')
    C.require(type(done) is int and 0<=done<=base['regularSeasonWeeks'],'Invalid finalized week')
    C.require(type(current) is int and 1<=current<=25,'Current matchup week unavailable')
    emit('AUDIT',{'season':C.SEASON,'finalized_through':done,'current_matchup_period':current,'mapped_teams':len(ids),'mode':'aggregate_read_only'})
    settings=obj(payload.get('settings')); rs=obj(settings.get('rosterSettings')); sl=obj(rs.get('lineupSlotCounts')); slots={int(k):v for k,v in sl.items() if str(k).isdigit() and type(v) is int and v>0 and int(k) not in (20,21)}
    acq=obj(settings.get('acquisitionSettings')); draft=obj(settings.get('draftSettings'))
    emit('RULE_COVERAGE',{'starting_slots':slots,'bench_slots':sl.get('20'),'ir_slots':sl.get('21'),'waiver_rule_present':'waiverRule' in acq,'waiver_period_present':'waiverPeriod' in acq,'budget_field_present':any(k in acq for k in ('acquisitionBudget','faabBudget')),'draft_type_present':'type' in draft,'keeper_field_present':any(k in draft for k in ('keeperCount','keeperCountFuture','keeperOrderType'))})
    emit('DRAFT',draft_summary(payload,ids))
    total=collections.Counter(); roster_sets={}
    for w in range(1,done+1):
        try:
            p=C.fetch(['mTeam','mRoster','mMatchupScore','mBoxscore','mScoreboard'],w); games=C.matchup_map(p,ids,w); known=next(x for x in base['weeks'] if x['week']==w); rows=[]; ownership=collections.Counter(); by_team={}
            for g in known['games']:
                match=games.get(frozenset((g['a'],g['b'])))
                if not match: continue
                _,pair=match
                for side,target in (('a','scoreA'),('b','scoreB')):
                    tid=g[side]; q=roster_summary(pair[tid],w,g[target],slots)
                    if q is not None: ownership.update(q.pop('ids')); by_team[tid]={pid(e) for e in arr(obj(pair[tid].get('rosterForCurrentScoringPeriod')).get('entries')) if isinstance(e,dict) and type(pid(e)) is int and pid(e)>0};rows.append(q)
            c={'week':w,'matchups':len(games),'team_rosters':len(rows),'teams_score_reconciled':sum(q['score_match'] for q in rows),'teams_unique_roster':sum(q['roster_unique'] for q in rows),'teams_valid_slot_counts':sum(q['slot_valid'] for q in rows),'players_multiple_teams':sum(n>1 for n in ownership.values())}
            for k in ('entries','starters','bench','actual','bench_actual','projected','eligible','injury'): c[k]=sum(q[k] for q in rows)
            total.update({k:v for k,v in c.items() if k!='week'});roster_sets[w]=by_team;emit('WEEK_ROSTER',c)
        except C.CheckError: emit('WEEK_ROSTER',{'week':w,'status':'unavailable_or_validation_failed'})
    emit('ROSTER_TOTAL',dict(total)); emit('ROSTER_TRANSITIONS',{'adjacent_full_week_pairs':sum(len(roster_sets.get(w,{}))==len(roster_sets.get(w-1,{}))==12 for w in range(2,done+1)), 'note':'Roster differences are snapshots, not exact transaction timing.'})
    # Include scoring period zero (preseason) and current week, with bounded requests.
    seen={False:set(),True:set()}; availability=collections.Counter()
    for w in range(0,min(current,base['regularSeasonWeeks'])+1):
        for filtered in (False,True):
            label='filtered' if filtered else 'unfiltered'
            try:
                p=transaction_fetch(C,w,filtered); q=txn_summary(p,seen[filtered]); availability[label+'_list_present']+=int(q is not None)
                emit('WEEK_TRANSACTIONS',{'week':w,'query':label,'result':q})
            except C.CheckError: emit('WEEK_TRANSACTIONS',{'week':w,'query':label,'status':'unavailable_or_validation_failed'})
    emit('TRANSACTION_TOTAL',{'availability':dict(availability),'unique_ids_unfiltered':len(seen[False]),'unique_ids_filtered':len(seen[True]),'overlap':len(seen[False]&seen[True]),'note':'IDs counted in memory only. No proof of complete history, claim visibility, or historical priority.'})
    print('AUDIT COMPLETE: No raw data, private claims, player names/IDs, owners or credentials logged; no files written.',flush=True)

def self_test():
    def entry(i,slot,actual,proj): return {'playerId':i,'lineupSlotId':slot,'playerPoolEntry':{'player':{'eligibleSlots':[slot],'stats':[{'scoringPeriodId':1,'statSourceId':0,'statSplitTypeId':1,'appliedTotal':actual},{'scoringPeriodId':1,'statSourceId':1,'statSplitTypeId':1,'appliedTotal':proj}]}}}
    e=entry(1,0,10,12); b=entry(2,20,19,9); side={'rosterForCurrentScoringPeriod':{'entries':[e,b]}}
    q=roster_summary(side,1,10,{0:1}); assert q['score_match'] and q['bench_actual']==1 and q['projected']==2 and q['eligible']==2
    assert not roster_summary(side,2,10,{0:1})['score_match']; assert stat(e,2,0) is None; assert roster_summary({},1,10,{0:1}) is None
    assert not roster_summary(side,1,19,{0:1})['score_match']; assert not roster_summary(side,1,10,{2:1})['slot_valid']
    d=draft_summary({'draftDetail':{'picks':[{'playerId':1,'teamId':1,'roundId':1,'overallPickNumber':1}]}},{1:'a'});assert d['valid_player']==d['team_mapped']==d['overall_pick']==1
    seen=set(); payload={'transactions':[{'id':'PRIVATE-ID','type':'WAIVER_ERROR','status':'FAILED','errorMessage':'PRIVATE','items':[{'type':'ADD','playerId':123,'toTeamId':1}]}]}; a=txn_summary(payload,seen); assert a['counts']['new_unique_ids']==1 and a['counts']['failure_metadata']==1 and a['actions']['ADD']==1; assert txn_summary(payload,seen)['counts'].get('new_unique_ids',0)==0; assert 'PRIVATE' not in json.dumps(a) and '123' not in json.dumps(a); assert txn_summary({},seen) is None; assert txn_summary({'transactions':[]},seen)['counts']=={}
    print('PASS: weekly score scope, bench coverage, missing records, reconciliation, slot validation, draft coverage, transaction deduplication, aggregate privacy.')

if __name__=='__main__':
    if sys.argv[1:]==['--self-test']: self_test()
    elif not sys.argv[1:]:
        try: audit()
        except Exception: sys.exit('FAIL: Audit initialization or unexpected schema/network error; no raw response printed.')
    else: sys.exit('Usage: front-office-audit.py [--self-test]')
