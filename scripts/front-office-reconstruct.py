#!/usr/bin/env python3
"""Front Office Phase 2. Normalize private ESPN records in memory/runner temp.
Only aggregate coverage goes to stdout. Never commit or upload these datasets.
"""
import collections as co
import datetime as dt
import importlib.util
import json
import os
from pathlib import Path
import sys
import tempfile

ROOT=Path(__file__).resolve().parents[1]
def load(name):
    spec=importlib.util.spec_from_file_location(name, ROOT/'scripts'/f'{name}.py')
    mod=importlib.util.module_from_spec(spec); spec.loader.exec_module(mod); return mod

def require(ok, code):
    if not ok: raise ValueError(code)
def obj(x): return x if isinstance(x,dict) else {}
def arr(x): return x if isinstance(x,list) else []
def num(x):
    import math
    return type(x) in (int,float) and math.isfinite(x)
def pid_ok(x): return type(x) is int and x!=0
def n(x): return x if num(x) else None
def same(a,b): return num(a) and num(b) and abs(a-b)<.01
def emit(label, data): print(label+' '+json.dumps(data,sort_keys=True,allow_nan=False),flush=True)
def utc(): return dt.datetime.now(dt.timezone.utc).isoformat()

def normalize_draft(payload,ids):
    picks=obj(payload.get('draftDetail')).get('picks')
    require(isinstance(picks,list) and picks,'draft unavailable')
    rows=[]
    for p in picks:
        require(isinstance(p,dict) and pid_ok(p.get('playerId')) and p.get('teamId') in ids,'invalid draft row')
        require(type(p.get('overallPickNumber')) is int and p['overallPickNumber']>0 and type(p.get('roundId')) is int,'draft position unavailable')
        k=p.get('keeper',p.get('isKeeper')); k=k if type(k) is bool else None
        rows.append(dict(playerId=p['playerId'],team=ids[p['teamId']],pick=p['overallPickNumber'],round=p['roundId'],keeper=k))
    require(len({p['playerId'] for p in rows})==len(rows) and len({p['pick'] for p in rows})==len(rows),'duplicate draft rows')
    require({p['team'] for p in rows}==set(ids.values()),'missing draft team')
    return sorted(rows,key=lambda p:p['pick'])

def normalize_roster(side,w,team,target,slots,A):
    raw=obj(side.get('rosterForCurrentScoringPeriod')).get('entries')
    require(isinstance(raw,list) and same(side.get('totalPoints'),target),'official score/roster mismatch')
    roster=[]; stats=[]; seen=set(); counts=co.Counter()
    for e in raw:
        require(isinstance(e,dict),'invalid roster entry')
        p=A.pid(e)
        if type(p) is int and p==0: continue
        require(pid_ok(p) and p not in seen,'invalid or duplicate player'); seen.add(p)
        slot=e.get('lineupSlotId'); require(type(slot) is int and (slot in slots or slot in (20,21)),'unknown slot')
        pool=obj(e.get('playerPoolEntry')); player=obj(pool.get('player')); elig=arr(player.get('eligibleSlots'))
        require(elig and all(type(s) is int for s in elig),'missing eligibility')
        kind='starter' if slot in slots else 'bench' if slot==20 else 'ir'
        if kind=='starter':
            counts[slot]+=1; require(counts[slot]<=slots[slot] and slot in elig,'invalid starter eligibility')
        name=player.get('fullName'); name=name.strip()[:160] if isinstance(name,str) and name.strip() else None
        roster.append(dict(playerId=p,playerName=name,slot=slot,role=kind,eligibleSlots=sorted(set(elig))))
        # A projection returned now is NOT a verified pregame snapshot.
        stats.append(dict(week=w,team=team,playerId=p,actual=n(A.stat(e,w,0)),actualSource='weekly_stat' if num(A.stat(e,w,0)) else 'missing',poolCandidate=n(pool.get('appliedStatTotal')),projection=n(A.stat(e,w,1)),projectionDecisionTimeVerified=False))
    starters=[s for r,s in zip(roster,stats) if r['role']=='starter']
    scoped=all(num(s['actual']) for s in starters) and same(sum(s['actual'] for s in starters),target)
    if all(num(s['actual']) for s in starters): require(scoped,'scoped lineup score mismatch')
    pool_complete=all(num(s['poolCandidate']) for s in starters)
    pool_match=pool_complete and same(sum(s['poolCandidate'] for s in starters),target)
    # Require agreement on every known starter, not just aggregate score cancellation.
    overlap=[s for s in starters if num(s['actual'])]
    agreement=bool(overlap) and all(same(s['actual'],s['poolCandidate']) for s in overlap)
    # Candidate values remain candidates even when team-level evidence is strong.
    candidate_supported=pool_match and agreement
    return dict(week=w,team=team,officialPoints=target,entries=roster,scopedReconciled=scoped,poolReconciled=pool_match,poolKnownStarterAgreement=agreement,poolCandidateSupported=candidate_supported),stats

def normalize_transactions(ledger,ids):
    rows=[]; conflicts=0; unmapped=0; executed=0; ignored=0
    for versions in ledger.values():
        ex=[t for t in versions if t.get('status')=='EXECUTED']
        if not ex: continue
        executed+=1
        def signature(t):
            moves=tuple(sorted((str(i.get('type')),str(i.get('playerId')),str(i.get('fromTeamId')),str(i.get('toTeamId'))) for i in arr(t.get('items')) if isinstance(i,dict) and i.get('type') in ('ADD','DROP','TRADE')))
            return t.get('scoringPeriodId'),t.get('type'),moves
        if len({signature(t) for t in ex})!=1: conflicts+=1;continue
        t=ex[0]; week=t.get('scoringPeriodId'); kind=t.get('type'); moves=[]
        for i in arr(t.get('items')):
            if not isinstance(i,dict) or i.get('type') not in ('ADD','DROP','TRADE'):continue
            p=i.get('playerId'); a=ids.get(i.get('fromTeamId')); b=ids.get(i.get('toTeamId')); action=i['type']
            if not pid_ok(p) or type(week) is not int or (action in ('DROP','TRADE') and not a) or (action in ('ADD','TRADE') and not b) or a==b:
                unmapped+=1;continue
            moves.append(dict(playerId=p,action=action,fromTeam=a,toTeam=b))
        if not moves: ignored+=1;continue
        times={k:t[k] for k in ('executionDate','processDate','proposedDate','date') if num(t.get(k))}
        rows.append(dict(period=week,kind=kind if kind in ('FREEAGENT','WAIVER','TRADE_ACCEPT','TRADE_ACCEPTED','ADD','DROP','TRADE') else 'OTHER',timestamps=times,moves=moves))
    # No original transaction IDs, claim data or member information is retained.
    rows.sort(key=lambda r:(r['period'],r['timestamps'].get('processDate',r['timestamps'].get('executionDate',0)),json.dumps(r,sort_keys=True)))
    for i,r in enumerate(rows,1):r['eventId']=i
    return rows,dict(executedIds=executed,conflictingIds=conflicts,unmappedMovementItems=unmapped,executedWithoutUsableMovement=ignored)

def reconcile_confirmed_trade(draft,rosters,transactions,season,done):
    """One user-confirmed ESPN processed trade, checked against both adjacent rosters.
    Do not count acceptance as a second trade. This is supplemental evidence, not an API record.
    """
    if season!=2026 or done<7:return transactions,0
    teams={r['team'] for r in rosters}
    if not {'chuba','meg'}<=teams:return transactions,0
    snapshots={(r['week'],r['team']):r['entries'] for r in rosters}
    def identity(name,a,b):
        before=snapshots.get((6,a),[]);after=snapshots.get((7,b),[])
        old={e['playerId'] for e in before if e.get('playerName')==name};new={e['playerId'] for e in after if e.get('playerName')==name}
        require(len(old)==1 and old==new,'confirmed trade identity mismatch')
        player=next(iter(old))
        require(not any(e['playerId']==player for e in snapshots.get((6,b),[])+snapshots.get((7,a),[])),'confirmed trade ownership mismatch')
        return player
    brown=identity('A.J. Brown','chuba','meg');hubbard=identity('Chuba Hubbard','meg','chuba')
    require(brown!=hubbard,'confirmed trade identity collision')
    directions={brown:('chuba','meg'),hubbard:('meg','chuba')}
    kept=[]
    for ev in transactions:
        moves=[]
        for m in ev['moves']:
            pair=directions.get(m['playerId']);w=ev['period'];a,b=m['fromTeam'],m['toTeam']
            if pair and (w==7 or (w==6 and m['action']=='TRADE')):
                src,dst=pair
                # Remove only matching legs of the confirmed exchange (including separate add/drop representations).
                if (m['action']=='TRADE' and (a,b)==pair) or (w==7 and m['action']=='DROP' and a==src and b in (None,dst)) or (w==7 and m['action']=='ADD' and b==dst and a in (None,src)):
                    continue
                if w==7 and (a in pair or b in pair):raise ValueError('conflicting movement around confirmed trade')
            moves.append(m)
        if moves:kept.append(dict(ev,moves=moves))
    event_id=max((e['eventId'] for e in transactions),default=0)+1
    kept.append(dict(eventId=event_id,period=7,kind='TRADE',timestamps={},evidenceSource='espn_activity_user_confirmed_and_rosters',moves=[dict(playerId=p,action='TRADE',fromTeam=a,toTeam=b) for p,(a,b) in directions.items()]))
    return sorted(kept,key=lambda e:(e['period'],e['eventId'])),1

def trade_self_test():
    def e(p,name):return {'playerId':p,'playerName':name}
    roster=[{'week':w,'team':t,'entries':[e(p,n)]} for w,t,p,n in [(6,'chuba',1,'A.J. Brown'),(6,'meg',2,'Chuba Hubbard'),(7,'chuba',2,'Chuba Hubbard'),(7,'meg',1,'A.J. Brown')]]
    tx=[dict(eventId=1,period=6,kind='TRADE',moves=[dict(playerId=1,action='TRADE',fromTeam='chuba',toTeam='meg')]),dict(eventId=2,period=7,kind='TRADE',moves=[dict(playerId=2,action='TRADE',fromTeam='meg',toTeam='chuba')]),dict(eventId=3,period=12,kind='FREEAGENT',moves=[dict(playerId=1,action='DROP',fromTeam='meg',toTeam=None)])]
    repaired,n=reconcile_confirmed_trade([],roster,tx,2026,12)
    assert n==1 and len(repaired)==2 and len(repaired[0]['moves'])==2 and repaired[1]['eventId']==3
    assert reconcile_confirmed_trade([],roster,tx,2027,12)==(tx,0)
    own=ownership([],roster,repaired)
    assert len(own)==4 and all(c['evidence']=='same_period' for c in own)
    print('PASS: confirmed trade reciprocal roster evidence, duplicate acceptance and processing, later drop preserved')

def ownership(draft,rosters,transactions):
    snapshots=co.defaultdict(dict)
    for p in draft: snapshots[0].setdefault(p['team'],set()).add(p['playerId'])
    for r in rosters:snapshots[r['week']][r['team']]={e['playerId'] for e in r['entries']}
    evidence=co.defaultdict(list)
    for t in transactions:
        for m in t['moves']:
            if m['action'] in ('DROP','TRADE') and m['fromTeam']:evidence[(t['period'],m['fromTeam'],m['playerId'],'drop')].append(t['eventId'])
            if m['action'] in ('ADD','TRADE') and m['toTeam']:evidence[(t['period'],m['toTeam'],m['playerId'],'add')].append(t['eventId'])
    changes=[]
    for w in sorted(snapshots):
        if w-1 not in snapshots:continue
        prev,now=snapshots[w-1],snapshots[w]
        for team in sorted(now.keys() & prev.keys()):
            for action,players in [('add',now[team]-prev[team]),('drop',prev[team]-now[team])]:
                for player in sorted(players):
                    exact=evidence[(w,team,player,action)]; nearby=sorted(set(evidence[(w-1,team,player,action)]+evidence[(w+1,team,player,action)]))
                    changes.append(dict(fromWeek=w-1,toWeek=w,team=team,playerId=player,action=action,evidence='same_period' if exact else 'adjacent_period' if nearby else 'snapshot_only',eventIds=sorted(set(exact or nearby))))
    return changes

def validate(bundle,teams,done):
    draft,rosters,stats,tx,changes=(bundle[k] for k in ('draft','rosters','performance','transactions','ownership'))
    require(len(rosters)==len(teams)*done,'incomplete roster history')
    require({(r['week'],r['team']) for r in rosters}=={(w,t) for w in range(1,done+1) for t in teams},'duplicate or missing team-week')
    keys=[(r['week'],r['team'],e['playerId']) for r in rosters for e in r['entries']]
    statkeys=[(s['week'],s['team'],s['playerId']) for s in stats]
    require(len(keys)==len(set(keys))==len(statkeys)==len(set(statkeys)) and set(keys)==set(statkeys),'performance join mismatch')
    require(len({(w,p) for w,t,p in keys})==len(keys),'player on multiple teams in one snapshot')
    require(all(s['actualSource']=='weekly_stat' if num(s['actual']) else s['actualSource']=='missing' for s in stats),'actual provenance mismatch')
    require(all(not s['projectionDecisionTimeVerified'] for s in stats),'unsupported projection provenance')
    require(all(r['scopedReconciled'] or r['poolReconciled'] for r in rosters),'unreconciled lineup')
    events={t['eventId'] for t in tx};require(len(events)==len(tx) and all(set(c['eventIds'])<=events for c in changes),'ownership evidence join mismatch')
    by={(s['week'],s['team'],s['playerId']):s for s in stats}; coverage=co.Counter(); roles=co.Counter()
    for r in rosters:
        coverage['scopedLineups']+=r['scopedReconciled'];coverage['poolLineups']+=r['poolReconciled'];coverage['poolKnownAgreementLineups']+=r['poolKnownStarterAgreement'];coverage['poolCandidateSupportedLineups']+=r['poolCandidateSupported']
        bench_complete=True
        for e in r['entries']:
            s=by[r['week'],r['team'],e['playerId']];role=e['role'];roles[role]+=1
            coverage[role+'Actual']+=num(s['actual']);coverage[role+'Projection']+=num(s['projection'])
            coverage[role+'MissingWithPoolCandidate']+=s['actual'] is None and num(s['poolCandidate'])
            coverage[role+'MissingWithNonzeroPoolCandidate']+=s['actual'] is None and num(s['poolCandidate']) and s['poolCandidate']!=0
            coverage['playerNamePresent']+=bool(e.get('playerName'))
            if num(s['actual']) and num(s['poolCandidate']):coverage[role+'PoolCompared']+=1;coverage[role+'PoolAgrees']+=same(s['actual'],s['poolCandidate'])
            if role=='bench' and s['actual'] is None:bench_complete=False
        coverage['completeStarterBenchLineups']+=r['scopedReconciled'] and bench_complete
    return dict(draftPicks=len(draft),teamWeeks=len(rosters),playerWeeks=len(stats),movementEvents=len(tx),movementItems=sum(len(t['moves']) for t in tx),ownershipChanges=len(changes),ownershipEvidence=dict(co.Counter(c['evidence'] for c in changes)),roles=dict(roles),scoreCoverage=dict(coverage),keeperFlagsKnown=sum(p['keeper'] is not None for p in draft),keeperTrue=sum(p['keeper'] is True for p in draft),decisionTimeVerified=False,failedClaimVisibilityVerified=False)

def reconstruct(C,A,base):
    payload=C.fetch(['mSettings','mTeam','mDraftDetail','mMatchup','mMatchupScore','mStandings']);ids=C.map_teams(base,payload['teams']);done=base['completedWeek'];current=obj(payload.get('status')).get('currentMatchupPeriod')
    require(base['season']==C.SEASON and type(done) is int and 0<done<=base['regularSeasonWeeks'] and type(current) is int and done<=current<=25,'season boundary invalid')
    C.verify_schedule(base,payload,ids)
    sl=obj(obj(obj(payload.get('settings')).get('rosterSettings')).get('lineupSlotCounts'));slots={int(k):v for k,v in sl.items() if str(k).isdigit() and type(v) is int and v>0 and int(k) not in (20,21)}
    require(sum(slots.values())==C.STARTER_SLOTS,'starter settings mismatch')
    draft=normalize_draft(payload,ids);rosters=[];stats=[]
    for w in range(1,done+1):
        p=C.fetch(['mTeam','mRoster','mMatchupScore','mBoxscore','mScoreboard'],w);games=C.matchup_map(p,ids,w);known=next(x for x in base['weeks'] if x['week']==w)
        require(len(games)*2==len(ids),'missing matchup')
        for g in known['games']:
            raw,pair=games[frozenset((g['a'],g['b']))];require(raw.get('winner') in ('HOME','AWAY','TIE'),'nonfinal matchup')
            for side,target in [('a','scoreA'),('b','scoreB')]:
                team=g[side];r,s=normalize_roster(pair[team],w,team,g[target],slots,A);rosters.append(r);stats.extend(s)
    ledger={};queries=co.Counter();failures=co.Counter()
    for w in range(0,min(current,base['regularSeasonWeeks'])+1):
        for kind in (None,*A.FILTERS):
            label=kind or 'unfiltered'
            try:
                p=A.transaction_fetch(C,w,kind)
                require(isinstance(p.get('transactions'),list),'transaction list unavailable');A.collect_txn(p,ledger);queries[label]+=1
            except (C.CheckError,ValueError):failures[label]+=1
    tx,txcoverage=normalize_transactions(ledger,ids);tx,confirmed_trade_count=reconcile_confirmed_trade(draft,rosters,tx,C.SEASON,done);changes=ownership(draft,rosters,tx)
    bundle=dict(draft=draft,rosters=rosters,performance=stats,transactions=tx,ownership=changes)
    report=validate(bundle,set(ids.values()),done)
    report['confirmedTradeCorrections']=confirmed_trade_count
    report['currentPriorityFields']=A.settings_coverage(payload)['current_priority_fields']
    report.update(season=C.SEASON,completedWeek=done,currentWeek=current,observedAt=utc(),transactionQueries=dict(queries),transactionQueryFailures=dict(failures),transactionIds=len(ledger),**txcoverage)
    return bundle,report

def roundtrip(bundle,report,root):
    # Private ephemeral normalized files. No artifacts, caches or commits.
    with tempfile.TemporaryDirectory(prefix='fffl-front-office-',dir=root) as d:
        path=Path(d);sizes={}
        for key,value in bundle.items():
            f=path/(key+'.json');f.write_text(json.dumps(value,allow_nan=False,separators=(',',':')),encoding='utf-8');f.chmod(0o600)
            require(json.loads(f.read_text())==value,'serialization mismatch');sizes[key]=f.stat().st_size
        f=path/'manifest.json';f.write_text(json.dumps(dict(schemaVersion=1,**report),allow_nan=False),encoding='utf-8');f.chmod(0o600)
        require(json.loads(f.read_text())['schemaVersion']==1,'manifest mismatch')
    require(not path.exists(),'temporary directory cleanup failed');return sizes

def self_test():
    trade_self_test()
    A=load('front-office-audit')
    def e(p,slot,a,pool,elig):
        return {'playerId':p,'lineupSlotId':slot,'playerPoolEntry':{'appliedStatTotal':pool,'player':{'eligibleSlots':elig,'stats':([{'scoringPeriodId':1,'statSourceId':0,'statSplitTypeId':1,'appliedTotal':a}] if a is not None else [])+[{'scoringPeriodId':1,'statSourceId':1,'statSplitTypeId':1,'appliedTotal':9}]}}}
    ids={1:'a',2:'b'};d=normalize_draft({'draftDetail':{'picks':[{'playerId':-1,'teamId':1,'overallPickNumber':1,'roundId':1,'keeper':True},{'playerId':2,'teamId':2,'overallPickNumber':2,'roundId':1}]}},ids)
    rs=[];ss=[]
    for t,entries in [('a',[e(-1,16,8,8,[16]),e(3,0,10,10,[0]),e(4,20,None,0,[0,20]),e(5,21,99,99,[0,21])]),('b',[e(2,0,None,10,[0]),e(-2,16,8,8,[16])])]:
        r,s=normalize_roster({'totalPoints':18,'rosterForCurrentScoringPeriod':{'entries':entries}},1,t,18,{0:1,16:1},A);rs.append(r);ss+=s
    assert rs[0]['scopedReconciled'] and not rs[1]['scopedReconciled'] and rs[1]['poolCandidateSupported']
    assert next(s for s in ss if s['playerId']==2)['actual'] is None
    assert rs[0]['entries'][-1]['role']=='ir'
    t={'status':'EXECUTED','type':'WAIVER','scoringPeriodId':1,'items':[{'type':'ADD','playerId':3,'fromTeamId':0,'toTeamId':1}]}
    tx,c=normalize_transactions({'PRIVATE':[t,t],'PENDING':[dict(t,status='PENDING')],'CONFLICT':[t,dict(t,scoringPeriodId=2)]},ids)
    assert len(tx)==1 and c['conflictingIds']==1 and 'PRIVATE' not in json.dumps(tx)
    own=ownership(d,rs,tx);assert any(x['playerId']==3 and x['evidence']=='same_period' for x in own)
    assert any(x['playerId']==4 and x['evidence']=='snapshot_only' for x in own)
    b=dict(draft=d,rosters=rs,performance=ss,transactions=tx,ownership=own);rep=validate(b,{'a','b'},1)
    assert rep['scoreCoverage']['scopedLineups']==1 and rep['scoreCoverage']['completeStarterBenchLineups']==0
    assert len(roundtrip(b,rep,None))==5
    try:validate(dict(b,performance=ss[:-1]),{'a','b'},1)
    except ValueError:pass
    else:raise AssertionError('missing join accepted')
    # Run the complete orchestration against a fixture with the actual collector interface.
    class FakeCollector:
        SEASON=2026; STARTER_SLOTS=2
        class CheckError(Exception):pass
        @staticmethod
        def map_teams(base, teams): return ids
        @staticmethod
        def verify_schedule(base, payload, ids): return 1
        @staticmethod
        def fetch(views,week=None):
            if week is None:return {'teams':[{'id':1,'waiverRank':1},{'id':2,'waiverRank':2}], 'status':{'currentMatchupPeriod':2},'settings':{'rosterSettings':{'lineupSlotCounts':{'0':1,'16':1}}},'draftDetail':{'picks':[{'playerId':-1,'teamId':1,'overallPickNumber':1,'roundId':1},{'playerId':2,'teamId':2,'overallPickNumber':2,'roundId':1}]}}
            return {'week':week}
        @staticmethod
        def matchup_map(payload,ids,week):
            return {frozenset(('a','b')):({'winner':'TIE'},{'a':{'totalPoints':18,'rosterForCurrentScoringPeriod':{'entries':[e(-1,16,8,8,[16]),e(3,0,10,10,[0])]}},'b':{'totalPoints':18,'rosterForCurrentScoringPeriod':{'entries':[e(-2,16,8,8,[16]),e(2,0,10,10,[0])]}}})}
    from unittest.mock import patch
    with patch.object(A,'transaction_fetch',return_value={'transactions':[dict(t,id='FIXTURE-ID')]}):
        bb,rr=reconstruct(FakeCollector,A,{'season':2026,'completedWeek':1,'regularSeasonWeeks':2,'weeks':[{'week':1,'games':[{'a':'a','b':'b','scoreA':18,'scoreB':18}]}]})
    assert rr['teamWeeks']==2 and rr['playerWeeks']==4 and rr['transactionIds']==1 and rr['currentPriorityFields']==2
    assert rr['scoreCoverage']['scopedLineups']==2 and len(roundtrip(bb,rr,None))==5
    print('PASS: normalized draft, D/ST, role and eligibility, score provenance, transaction dedup/conflicts, ownership evidence, joins, full fixture reconstruction and temporary JSON cleanup.')

def main():
    C=load('espn-collector');A=load('front-office-audit');base=json.loads((ROOT/'data/season-2026.json').read_text());bundle,report=reconstruct(C,A,base)
    root=os.environ.get('RUNNER_TEMP');require(root and Path(root).is_dir(),'runner temp unavailable')
    sizes=roundtrip(bundle,report,root);emit('RECONSTRUCTION_REPORT',report);emit('DATASET_BYTES',sizes)
    print('PASS: five normalized datasets validated and temporary files deleted. No source records published.')

if __name__=='__main__':
    if sys.argv[1:]==['--self-test']:self_test()
    elif not sys.argv[1:]:
        try:main()
        except Exception:sys.exit('FAIL: Reconstruction network/schema/validation error; no private details logged.')
    else:sys.exit('Usage: front-office-reconstruct.py [--self-test]')
