#!/usr/bin/env python3
"""Phase 1B: read-only historical reconciliation and coverage audit.
Never publish raw ESPN payloads or personal claim details.
"""
import collections
import importlib.util
import json
import os
from pathlib import Path
import sys
from urllib import request, parse, error

ROOT = Path(__file__).resolve().parents[1]
KINDS = ('FREEAGENT','WAIVER','WAIVER_ERROR','TRADE_ACCEPT','TRADE_ACCEPTED','DROP','ADD')
FILTERS = ('FREEAGENT','WAIVER','WAIVER_ERROR','TRADE_ACCEPT')
# D/ST units can have negative ESPN IDs; zero is an empty slot, not a player.
def valid_id(x): return type(x) is int and x != 0
def empty_id(x): return type(x) is int and x == 0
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
    raw=r['entries']; entries=[e for e in raw if isinstance(e,dict) and valid_id(pid(e))]
    ids=[pid(e) for e in entries]
    starters=[e for e in entries if type(e.get('lineupSlotId')) is int and e['lineupSlotId'] in slots]
    bench=[e for e in entries if e.get('lineupSlotId')==20]
    ir=[e for e in entries if e.get('lineupSlotId')==21]
    invalid=len(entries)-len(starters)-len(bench)-len(ir)
    def player(e): return obj(obj(e.get('playerPoolEntry')).get('player'))
    def eligible(e): return arr(player(e).get('eligibleSlots'))
    def stats(e):
        p=obj(e.get('playerPoolEntry')); return arr(player(e).get('stats') or p.get('stats'))
    def stamp(e,source):
        return any(isinstance(z,dict) and z.get('scoringPeriodId')==w and z.get('statSourceId')==source and z.get('statSplitTypeId')==1 and any(num(z.get(k)) or isinstance(z.get(k),str) and bool(z[k]) for k in ('lastUpdated','lastUpdatedDate','updatedAt','timestamp','asOf','createdAt')) for z in stats(e))
    def match(v): return num(target) and all(num(x) for x in v) and abs(sum(v)-target)<.01
    totals=[stat(e,w,0) for e in starters]
    # These alternate totals are diagnostics, NOT replacements for scoped historical stats.
    pool_totals=[obj(e.get('playerPoolEntry')).get('appliedStatTotal') for e in starters]
    entry_totals=[e.get('appliedStatTotal') for e in starters]
    slot_counts=collections.Counter(e['lineupSlotId'] for e in starters)
    valid_slots=bool(slots) and not invalid and all(n<=slots[k] for k,n in slot_counts.items())
    slot_elig=all(e['lineupSlotId'] in eligible(e) for e in starters)
    malformed=sum(not isinstance(e,dict) or (not valid_id(pid(e)) and not empty_id(pid(e))) for e in raw)
    complete=all(v is not None for v in totals)
    residual=abs(sum(totals)-target) if complete and num(target) else None
    missing=[e for e in entries if stat(e,w,0) is None]
    return dict(entries=len(entries),starters=len(starters),bench=len(bench),ir=len(ir),
        negative_ids=sum(i<0 for i in ids),negative_starters=sum(pid(e)<0 for e in starters),
        negative_dst_eligible=sum(pid(e)<0 and 16 in eligible(e) for e in entries),
        empty_placeholders=sum(isinstance(e,dict) and empty_id(pid(e)) for e in raw),
        malformed_entries=malformed,
        unknown_slots=invalid,empty_starting_slots=max(0,sum(slots.values())-len(starters)),
        actual=len(entries)-len(missing),starter_actual=sum(v is not None for v in totals),
        bench_actual=sum(stat(e,w,0) is not None for e in bench),ir_actual=sum(stat(e,w,0) is not None for e in ir),
        missing_actual_with_projection=sum(stat(e,w,1) is not None for e in missing),
        missing_actual_with_pool_total=sum(num(obj(e.get('playerPoolEntry')).get('appliedStatTotal')) for e in missing),
        projected=sum(stat(e,w,1) is not None for e in entries),
        projection_timestamp_field=sum(stamp(e,1) for e in entries),
        eligible=sum(bool(eligible(e)) for e in entries),injury=sum('injuryStatus' in player(e) for e in entries),
        injury_timestamp_field=sum(any(player(e).get(k) is not None for k in ('injuryStatusUpdated','injuryStatusDate','injuryStatusLastUpdated')) for e in entries),
        roster_unique=len(ids)==len(set(ids)),slot_valid=valid_slots,starter_eligibility_valid=slot_elig,
        starters_scored=complete,score_match=valid_slots and not malformed and len(ids)==len(set(ids)) and match(totals),
        official_match=num(side.get('totalPoints')) and num(target) and abs(side['totalPoints']-target)<.01,
        pool_total_match=valid_slots and match(pool_totals),entry_total_match=valid_slots and match(entry_totals),
        residual=residual,ids=set(ids))

def draft_summary(payload,teams):
    picks=obj(payload.get('draftDetail')).get('picks')
    if not isinstance(picks,list): return None
    good=[p for p in picks if isinstance(p,dict)]
    ids=[p.get('playerId') for p in good if valid_id(p.get('playerId'))]
    return dict(rows=len(picks),valid_player=len(ids),unique_players=len(set(ids)),negative_ids=sum(i<0 for i in ids),duplicate_players=len(ids)-len(set(ids)),team_mapped=sum(p.get('teamId') in teams for p in good),round=sum(type(p.get('roundId')) is int for p in good),overall_pick=sum(type(p.get('overallPickNumber')) is int for p in good),teams_with_picks=len({p['teamId'] for p in good if p.get('teamId') in teams}),keeper_field=sum('keeper' in p or 'isKeeper' in p for p in good),auction_field=sum(num(p.get('bidAmount')) for p in good))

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
            c['item_player']+=int(valid_id(i.get('playerId')))
            c['item_team']+=int(any(type(i.get(x)) is int for x in ('fromTeamId','toTeamId','teamId')))
    return dict(counts=dict(c),types=dict(kinds),statuses=dict(statuses),actions=dict(actions))

def emit(label, value): print(label+' '+json.dumps(value,sort_keys=True,separators=(',',':')),flush=True)

def transaction_fetch(C,w,kind=None):
    """Reuse the authenticated, validated league endpoint; filter only documented types."""
    swid,s2=os.environ.get('ESPN_SWID'),os.environ.get('ESPN_S2')
    C.require(swid and s2,'Required secrets unavailable')
    args=[('view','mTransactions2'),('scoringPeriodId',w)]
    url=f'https://lm-api-reads.fantasy.espn.com/apis/v3/games/ffl/seasons/{C.SEASON}/segments/0/leagues/{C.LEAGUE}?'+parse.urlencode(args)
    headers={'Cookie':f'SWID={swid}; espn_s2={s2}','Accept':'application/json','User-Agent':'Mozilla/5.0'}
    if kind is not None:
        C.require(kind in FILTERS,'Unsupported filter probe')
        headers['X-Fantasy-Filter']=json.dumps({'transactions':{'filterType':{'value':[kind]}}})
    try:
        with request.build_opener(C.NoRedirect()).open(request.Request(url,headers=headers),timeout=12) as res: payload=json.load(res)
    except error.HTTPError as e: raise C.CheckError(f'HTTP {e.code}') from None
    except Exception: raise C.CheckError('network/JSON failure') from None
    C.require(isinstance(payload,dict) and str(payload.get('id'))==str(C.LEAGUE) and str(payload.get('seasonId'))==str(C.SEASON),'Wrong league/season')
    return payload

def settings_coverage(payload):
    settings=obj(payload.get('settings')); acq=obj(settings.get('acquisitionSettings')); draft=obj(settings.get('draftSettings'))
    allowed=('waiverRule','waiverPeriod','waiverOrder','waiverSystem','waiverType','waiverDays','waiverProcessDays','waiverProcessHour','isUsingAcquisitionBudget','acquisitionBudget','faabBudget','acquisitionLimit','acquisitionLimitPerMatchup','matchupAcquisitionLimit','acquisitionType','isWaiverOrderReset','waiverOrderReset')
    def safe(v):
        import re
        if type(v) is bool or num(v): return v
        if isinstance(v,str) and re.fullmatch(r'[A-Z][A-Z_0-9]{0,40}',v): return v
        if isinstance(v,list) and all(type(x) is int and 0<=x<=7 for x in v): return v
        return 'present_non_scalar_or_unrecognized'
    return {'acquisition_settings':{k:safe(acq[k]) for k in allowed if k in acq},
            'draft_settings':{k:safe(draft[k]) for k in ('type','keeperCount','keeperCountFuture','keeperOrderType') if k in draft},
            'current_priority_fields':sum(any(num(t.get(k)) for k in ('waiverRank','waiverPriority','waiverOrder')) for t in arr(payload.get('teams')) if isinstance(t,dict)),
            'current_budget_fields':sum(any(num(t.get(k)) for k in ('waiverBudget','acquisitionBudget','remainingAcquisitionBudget')) for t in arr(payload.get('teams')) if isinstance(t,dict)),
            'note':'Current settings and priority do not prove historical values.'}

def collect_txn(payload,ledger):
    for t in arr(payload.get('transactions')):
        if not isinstance(t,dict): continue
        key=t.get('id',t.get('transactionId'))
        if not isinstance(key,(str,int)) or isinstance(key,bool): continue
        # Keep multiple distinct versions internally. Deduplicate identical rows; do not log them.
        k=str(key); v=ledger.setdefault(k,[])
        if t not in v: v.append(t)

def ownership_audit(rosters,ledger,ids,draft):
    # Snapshot change corroboration only: a matching executed ADD/DROP/TRADE in an
    # adjacent scoring period is evidence, not proof of exact ownership at kickoff.
    exact=set(); conflicts=0; unmapped=0; executed=0
    draft_owners=collections.defaultdict(set)
    for p in arr(obj(draft.get('draftDetail')).get('picks')):
        if isinstance(p,dict) and valid_id(p.get('playerId')) and p.get('teamId') in ids: draft_owners[ids[p['teamId']]].add(p['playerId'])
    for versions in ledger.values():
        ex=[t for t in versions if t.get('status')=='EXECUTED']
        if not ex: continue
        def signature(t):
            return (t.get('scoringPeriodId'),tuple(sorted((str(i.get('type')),str(i.get('playerId')),str(i.get('fromTeamId')),str(i.get('toTeamId'))) for i in arr(t.get('items')) if isinstance(i,dict) and i.get('type') in ACTIONS)))
        if len({signature(t) for t in ex})!=1: conflicts+=1;continue
        t=ex[0]; executed+=1; w=t.get('scoringPeriodId')
        if type(w) is not int: continue
        for i in arr(t.get('items')):
            if not isinstance(i,dict) or not valid_id(i.get('playerId')) or i.get('type') not in ACTIONS: continue
            player=i['playerId']; a,b=ids.get(i.get('fromTeamId')),ids.get(i.get('toTeamId')); k=i['type']
            if not a and not b: unmapped+=1;continue
            if a and a!=b and k in ('DROP','TRADE'): exact.add((w,a,player,'drop'))
            if b and a!=b and k in ('ADD','TRADE'): exact.add((w,b,player,'add'))
    # Include W0 draft snapshot only if every team and player is unambiguous.
    ds=draft_summary(draft,ids)
    if ds and ds['rows']==ds['valid_player']==ds['unique_players']==ds['team_mapped'] and len(draft_owners)==len(ids) and sum(map(len,draft_owners.values()))==len(set().union(*draft_owners.values())):
        rosters={0:dict(draft_owners),**rosters}
    total=collections.Counter()
    for w in sorted(rosters):
        prior=rosters.get(w-1); now=rosters[w]
        if prior is None or set(prior)!=set(ids.values()) or set(now)!=set(ids.values()):continue
        c=collections.Counter()
        for team in now:
            for kind,players in [('add',now[team]-prior[team]),('drop',prior[team]-now[team])]:
                for player in players:
                    c[kind+'_observed']+=1
                    if (w,team,player,kind) in exact:c[kind+'_same_period']+=1
                    if any((v,team,player,kind) in exact for v in (w-1,w,w+1)):c[kind+'_near_period']+=1
        total.update(c);emit('OWNERSHIP_WEEK',{'from_week':w-1,'to_week':w,**dict(c)})
    emit('OWNERSHIP_TOTAL',{'executed_unique_nonconflicting':executed,'conflicting_executed_versions':conflicts,'unmapped_movement_items':unmapped,**dict(total),'note':'Near-period match is corroboration only. Unmatched changes are gaps, not manager mistakes.'})

def audit():
    spec=importlib.util.spec_from_file_location('collector',ROOT/'scripts/espn-collector.py'); C=importlib.util.module_from_spec(spec);spec.loader.exec_module(C)
    base=json.loads((ROOT/'data/season-2026.json').read_text()); C.require(base['season']==C.SEASON,'Canonical season mismatch')
    payload=C.fetch(['mSettings','mTeam','mDraftDetail','mMatchupScore']); ids=C.map_teams(base,payload['teams']); done=base['completedWeek']; current=obj(payload.get('status')).get('currentMatchupPeriod')
    C.require(type(done) is int and 0<=done<=base['regularSeasonWeeks'],'Invalid finalized week')
    C.require(type(current) is int and 1<=current<=25,'Current matchup week unavailable')
    emit('AUDIT',{'version':'1B','season':C.SEASON,'finalized_through':done,'current_matchup_period':current,'mapped_teams':len(ids),'mode':'aggregate_read_only'})
    settings=obj(payload.get('settings')); rs=obj(settings.get('rosterSettings')); sl=obj(rs.get('lineupSlotCounts')); slots={int(k):v for k,v in sl.items() if str(k).isdigit() and type(v) is int and v>0 and int(k) not in (20,21)}
    C.require(sum(slots.values())==C.STARTER_SLOTS,'Starting slot configuration differs from verified league rules')
    emit('RULE_COVERAGE',{'starting_slots':slots,'bench_slots':sl.get('20',sl.get(20)),'ir_slots':sl.get('21',sl.get(21)),**settings_coverage(payload)})
    emit('DRAFT',draft_summary(payload,ids))
    total=collections.Counter(); roster_sets={}; residuals=[]
    boolean_keys=('roster_unique','slot_valid','starter_eligibility_valid','starters_scored','score_match','official_match','pool_total_match','entry_total_match')
    for w in range(1,done+1):
        try:
            p=C.fetch(['mTeam','mRoster','mMatchupScore','mBoxscore','mScoreboard'],w); games=C.matchup_map(p,ids,w); known=next(x for x in base['weeks'] if x['week']==w); rows=[]; ownership=collections.Counter(); by_team={}
            for g in known['games']:
                match=games.get(frozenset((g['a'],g['b'])))
                if not match: continue
                _,pair=match
                for side,target in (('a','scoreA'),('b','scoreB')):
                    tid=g[side]; q=roster_summary(pair[tid],w,g[target],slots)
                    if q is not None:
                        owned=q.pop('ids'); ownership.update(owned); by_team[tid]=owned; rows.append(q)
            c={'week':w,'matchups':len(games),'team_rosters':len(rows),'players_multiple_teams':sum(n>1 for n in ownership.values())}
            for k in set().union(*(q.keys() for q in rows)) if rows else []:
                if k=='residual':continue
                c[('teams_'+k) if k in boolean_keys else k]=sum(q[k] for q in rows)
            residual=[q['residual'] for q in rows if q['residual'] is not None];residuals.extend(residual)
            total.update({k:v for k,v in c.items() if k!='week'});
            if len(by_team)==len(ids) and not c['players_multiple_teams'] and c.get('teams_roster_unique')==len(ids) and not c.get('malformed_entries',0):roster_sets[w]=by_team
            emit('WEEK_ROSTER',{**c,'max_absolute_score_gap':round(max(residual),3) if residual else None,'scoped_scores_note':'No missing score imputed.'})
        except C.CheckError: emit('WEEK_ROSTER',{'week':w,'status':'unavailable_or_validation_failed'})
    emit('ROSTER_TOTAL',{**dict(total),'max_absolute_score_gap':round(max(residuals),3) if residuals else None,'expected_team_rosters':12*done,'expected_starting_slots':12*done*sum(slots.values()),'note':'Projection/injury timestamps are field presence only; no decision-time provenance established.'})
    emit('ROSTER_TRANSITIONS',{'adjacent_full_week_pairs':sum(w-1 in roster_sets and w in roster_sets for w in range(2,done+1)),'note':'Snapshot ownership is not kickoff-level ownership.'})
    seen={'unfiltered':set(),**{k:set() for k in FILTERS}}; availability=collections.Counter(); ledger={}; per_query=collections.Counter(); observed_types=collections.Counter(); upper=min(current,base['regularSeasonWeeks'])
    # Probe individual documented transaction types. Scope all requests to a scoring period.
    # If a filter errors on two periods, stop trying it; retain unfiltered data.
    failures=collections.Counter()
    for w in range(0,upper+1):
        for kind in (None,*FILTERS):
            label=kind or 'unfiltered'
            if kind and failures[kind]>=2 and not availability[kind]: continue
            try:
                p=transaction_fetch(C,w,kind); q=txn_summary(p,seen[label]); availability[label]+=int(q is not None)
                if q is not None:
                    collect_txn(p,ledger);per_query[label]+=q['counts'].get('rows',0)
                    if kind: q['matches_requested_type']=q['types'].get(kind,0);q['other_type_rows']=q['counts'].get('rows',0)-q['matches_requested_type']
                emit('WEEK_TRANSACTIONS',{'week':w,'query':label,'result':q})
            except C.CheckError as e:
                failures[label]+=1
                # Error only from transaction_fetch, never the server body or credentials.
                code=str(e);emit('WEEK_TRANSACTIONS',{'week':w,'query':label,'status':code if code.startswith('HTTP ') and code[5:].isdigit() else 'unavailable_or_validation_failed'})
    for versions in ledger.values():
        kinds={t.get('type') for t in versions}; status={t.get('status') for t in versions}
        for kind in KINDS:
            if kind in kinds: observed_types[kind]+=1
        if 'WAIVER_ERROR' in kinds:observed_types['WAIVER_ERROR_FAILED_STATUS']+=int(bool(status&{'FAILED','REJECTED','INVALID'}))
    emit('TRANSACTION_TOTAL',{'list_present_by_query':dict(availability),'errors_by_query':dict(failures),'raw_rows_by_query':dict(per_query),'unique_ids_by_query':{k:len(v) for k,v in seen.items()},'unique_union':len(ledger),'unique_ids_with_type':dict(observed_types),'additional_ids_from_filters':len(set(ledger)-seen['unfiltered']),'note':'No proof of complete history, failed claim visibility or historical priority. Counts are league-wide only.'})
    ownership_audit(roster_sets,ledger,ids,payload)
    emit('VALIDATION_GATE',{'all_team_scores_reconciled':total.get('teams_score_match')==12*done,'all_official_scores_reconciled':total.get('teams_official_match')==12*done,'all_team_rosters_present':total.get('team_rosters')==12*done,'decision_time_provenance_verified':False,'historical_waiver_priority_verified':False,'note':'Do not grade managers until missing data and provenance are addressed.'})
    print('AUDIT COMPLETE: No raw data, private claims, player names/IDs, owners or credentials logged; no files written.',flush=True)

def self_test():
    def entry(i,slot,actual,proj): return {'playerId':i,'lineupSlotId':slot,'playerPoolEntry':{'player':{'eligibleSlots':[slot],'stats':[{'scoringPeriodId':1,'statSourceId':0,'statSplitTypeId':1,'appliedTotal':actual},{'scoringPeriodId':1,'statSourceId':1,'statSplitTypeId':1,'appliedTotal':proj}]}}}
    e=entry(1,0,10,12); b=entry(2,20,19,9); side={'rosterForCurrentScoringPeriod':{'entries':[e,b]}}
    q=roster_summary(side,1,10,{0:1}); assert q['score_match'] and q['bench_actual']==1 and q['projected']==2 and q['eligible']==2
    assert not roster_summary(side,2,10,{0:1})['score_match']; assert stat(e,2,0) is None; assert roster_summary({},1,10,{0:1}) is None
    assert not roster_summary(side,1,19,{0:1})['score_match']; assert not roster_summary(side,1,10,{2:1})['slot_valid']
    d=draft_summary({'draftDetail':{'picks':[{'playerId':1,'teamId':1,'roundId':1,'overallPickNumber':1}]}},{1:'a'});assert d['valid_player']==d['team_mapped']==d['overall_pick']==1
    seen=set(); payload={'transactions':[{'id':'PRIVATE-ID','type':'WAIVER_ERROR','status':'FAILED','errorMessage':'PRIVATE','items':[{'type':'ADD','playerId':123,'toTeamId':1}]}]}; a=txn_summary(payload,seen); assert a['counts']['new_unique_ids']==1 and a['counts']['failure_metadata']==1 and a['actions']['ADD']==1; assert txn_summary(payload,seen)['counts'].get('new_unique_ids',0)==0; assert 'PRIVATE' not in json.dumps(a) and '123' not in json.dumps(a); assert txn_summary({},seen) is None; assert txn_summary({'transactions':[]},seen)['counts']=={}
    # Negative D/ST ID, empty placeholder, IR separation, and scoped actuals.
    defense=entry(-16001,16,8,5); defense['playerPoolEntry']['player']['eligibleSlots']=[16,20]
    ir=entry(3,21,40,30); empty={'playerId':0,'lineupSlotId':2}
    side={'totalPoints':18,'rosterForCurrentScoringPeriod':{'entries':[e,defense,b,ir,empty]}}
    q=roster_summary(side,1,18,{0:1,16:1,2:1})
    assert q['score_match'] and q['official_match'] and q['negative_starters']==1 and q['negative_dst_eligible']==1
    assert q['bench']==1 and q['ir']==1 and q['empty_starting_slots']==1 and q['empty_placeholders']==1
    assert q['projection_timestamp_field']==0 and q['starter_eligibility_valid']
    assert not roster_summary(side,1,58,{0:1,16:1,2:1})['score_match']
    d=draft_summary({'draftDetail':{'picks':[{'playerId':-16001,'teamId':1,'roundId':1,'overallPickNumber':1}]}},{1:'a'}); assert d['valid_player']==d['negative_ids']==1
    missing=entry(5,0,None,10); missing['playerPoolEntry']['appliedStatTotal']=0
    q=roster_summary({'rosterForCurrentScoringPeriod':{'entries':[missing]}},1,0,{0:1})
    assert not q['score_match'] and q['pool_total_match'] and q['missing_actual_with_pool_total']==1
    import contextlib, io
    ledger={}; movement={'id':'SECRET_ID','status':'EXECUTED','type':'WAIVER','scoringPeriodId':2,'items':[{'type':'ADD','playerId':-16001,'toTeamId':1,'fromTeamId':0}]}
    collect_txn({'transactions':[movement,movement]},ledger); assert len(ledger)==1 and len(ledger['SECRET_ID'])==1
    capture=io.StringIO()
    with contextlib.redirect_stdout(capture): ownership_audit({1:{'a':set()},2:{'a':{-16001}}},ledger,{1:'a'}, {})
    out=capture.getvalue(); assert '"add_same_period":1' in out and 'SECRET_ID' not in out and '-16001' not in out
    print('PASS: Phase 1B negative D/ST IDs, empty slots, bench/IR separation, scoped scoring, official reconciliation, missing-score safeguards, draft coverage, transaction deduplication, ownership corroboration and aggregate privacy.')

if __name__=='__main__':
    if sys.argv[1:]==['--self-test']: self_test()
    elif not sys.argv[1:]:
        try: audit()
        except Exception: sys.exit('FAIL: Audit initialization or unexpected schema/network error; no raw response printed.')
    else: sys.exit('Usage: front-office-audit.py [--self-test]')
