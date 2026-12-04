#!/usr/bin/env python3
"""Phase 7B: private, evidence-preserving injury reconstruction; no grading/publication."""
import collections as co
import datetime as dt
import importlib.util
import json
import math
import os
from pathlib import Path
import re
import sys
import tempfile
from concurrent.futures import ThreadPoolExecutor
from urllib import parse, error

ROOT = Path(__file__).resolve().parents[1]
def load(name):
    spec=importlib.util.spec_from_file_location(name,ROOT/'scripts'/f'{name}.py')
    m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m);return m
A=load('front-office-injury-audit')
C=co.Counter
# Explicit return-status subject. Do not equate 'questionable' with an exit.
STATUS=re.compile(r"(?P<subject>[A-Za-z][A-Za-z .\-'’]{2,65}?)\s+(?P<status>(?:(?:is|was)\s+)?(?:out for (?:the )?(?:rest of the )?game|ruled out(?: for (?:the )?game)?|will not return|won't return|questionable to return|doubtful to return|returned to (?:the )?game|returns to (?:the )?game))\b",re.I)
NEG=re.compile(r'\b(?:not ruled out|not out for|not questionable|not doubtful|has not returned|did not return|no injury|pre[- ]?game|before kickoff)\b',re.I)
# These are observed ball-involvement fields, NOT all participation or snaps.
BALL_FIELDS=('passer_player_id','rusher_player_id','receiver_player_id','kicker_player_id','punter_player_id','returner_player_id')

def need(ok,msg):
    if not ok:raise ValueError(msg)
def safe_reason(e):return 'HTTP_'+str(e.code) if isinstance(e,error.HTTPError) else type(e).__name__
def finite(x):return type(x) in (int,float) and math.isfinite(x)
def clock_key(q,clock):
    if not A.quarter_after_kickoff(q,clock):return None
    q=A.integer(q);m,s=map(int,str(clock).split(':'));return (q,-(m*60+s))
def status_subjects(text,aliases):
    if NEG.search(text):return []
    out=[]
    for m in STATUS.finditer(text):
        words=m['subject'].split();ids=set()
        for i in range(len(words)):
            a=A.norm(' '.join(words[i:]))
            if a in aliases:ids=aliases[a];break
        if len(ids)!=1:continue
        status=m['status'].lower()
        kind='returned' if re.search(r'\breturn(?:ed|s) to',status) else 'questionable' if 'questionable' in status else 'doubtful' if 'doubtful' in status else 'out'
        out.append((next(iter(ids)),kind))
    return out

def evidence(source,q,clock,kind,ref):
    return dict(source=source,quarter=A.integer(q),clock=str(clock),kind=kind,playRef=str(ref or '')[:100])

def scan_text(source,gid,q,clock,text,ref,aliases,fantasy,w,events,cnt):
    if not clock_key(q,clock):
        if A.MENTION.search(text) or STATUS.search(text):cnt['unverified_timing_rows']+=1
        return
    if A.MENTION.search(text):
        cnt['injury_mentions']+=1;ids=A.match_subject(text,aliases)
        if len(ids)!=1:cnt['unresolved_injury_mentions']+=1
        else:
            pid=next(iter(ids));cnt['resolved_injury_mentions']+=1
            if (w,pid) in fantasy:events[gid,pid].append(evidence(source,q,clock,'injury',ref))
    for pid,kind in status_subjects(text,aliases):
        if (w,pid) in fantasy:events[gid,pid].append(evidence(source,q,clock,kind,ref))


def reconstruct(bundle,season,done,lock_settings=None):
    fantasy={};roles=C();sources={};data={}
    for r in bundle['rosters']:
        for e in r['entries']:
            p=e['playerId'];roles[e['role']]+=1
            if p<=0:continue
            k=r['week'],p;need(k not in fantasy,'duplicate fantasy ownership')
            fantasy[k]=dict(team=r['team'],role=e['role'],slot=e['slot'],name=e.get('playerName'))
    scores={(s['week'],s['team'],s['playerId']):s for s in bundle['performance']}
    def source(name,urls,required,handler):
        reason='not attempted'
        for u in urls:
            try:
                cols,rows=A.csv_rows(u);need(set(required)<=cols,'missing columns')
                value,report=handler(rows,cols);data[name]=value;sources[name]=dict(status='ok',**report);A.emit('SOURCE',dict(source=name,**sources[name]));return
            except (OSError,ValueError,KeyError,TypeError,AttributeError,UnicodeError,A.csv.Error) as exc:reason=safe_reason(exc)
        sources[name]=dict(status='unavailable_or_invalid',reason=reason);A.emit('SOURCE',dict(source=name,**sources[name]))
    def players(rows,cols):
        ids=A.identity_index(rows);return ids,dict(mappedFantasyPlayerWeeks=sum(p in ids for w,p in fantasy))
    source('players',[A.RELEASE+'players/players.csv'],['espn_id','gsis_id'],players)
    mapping=data.get('players',{});rev={g:p for p,g in mapping.items()}
    def schedule(rows,cols):
        games={};seen=set()
        for r in rows:
            if not A.in_scope(r,season,done,'game_type') or not A.clean(r.get('home_score')) or not A.clean(r.get('away_score')):continue
            gid=A.clean(r.get('game_id'));eid=A.integer(r.get('espn'));w=A.integer(r['week'])
            need(gid and gid not in games and (not eid or eid not in seen),'duplicate game')
            if eid:seen.add(eid)
            games[gid]=dict(week=w,home=A.team(r['home_team']),away=A.team(r['away_team']),espn=eid,scheduledDate=A.clean(r.get('gameday')),scheduledTimeET=A.clean(r.get('gametime')))
        need(games,'no games');return games,dict(games=len(games),weeks=len({g['week'] for g in games.values()}))
    source('schedule',[A.RELEASE+'schedules/games.csv','https://raw.githubusercontent.com/nflverse/nfldata/master/data/games.csv'],['season','week','game_type','game_id','home_team','away_team','home_score','away_score'],schedule)
    games=data.get('schedule',{});by_team=co.defaultdict(set)
    for gid,g in games.items():
        for team in (g['home'],g['away']):by_team[g['week'],team].add(gid)
    def rosters(rows,cols):
        out=co.defaultdict(list);seen=co.defaultdict(set)
        for r in rows:
            if not A.in_scope(r,season,done):continue
            w=A.integer(r['week']);p=A.integer(r.get('espn_id'));cross=rev.get(A.clean(r.get('gsis_id')))
            if p and cross and p!=cross:continue
            p=p or cross
            if not p or p<=0:continue
            r['_espn']=p;out[w].append(r);seen[w,p].add(A.team(r.get('team')))
        usable={w:[r for r in rs if len(seen[w,r['_espn']])==1] for w,rs in out.items()}
        return usable,dict(fantasyPlayerWeeksMatched=len(set(seen)&set(fantasy)),weeks=len(out))
    source('weekly_rosters',[A.RELEASE+f'weekly_rosters/roster_weekly_{season}.csv'],['season','week','team','gsis_id'],rosters)
    rr=data.get('weekly_rosters',{});aliases={gid:A.game_aliases(rr.get(g['week'],[]),g) for gid,g in games.items()};player_game={};pfr=co.defaultdict(set)
    for w,rs in rr.items():
        for r in rs:
            p=r['_espn'];gs=by_team[w,A.team(r.get('team'))]
            if len(gs)==1:player_game[w,p]=next(iter(gs))
            if A.clean(r.get('pfr_id')):pfr[A.clean(r['pfr_id'])].add(p)
    def reports(rows,cols):
        out=co.defaultdict(set); timestamps=0
        for r in rows:
            if not A.in_scope(r,season,done,'game_type' if 'game_type' in cols else None):continue
            p=rev.get(A.clean(r.get('gsis_id')));w=A.integer(r['week'])
            if (w,p) not in fantasy:continue
            s=A.clean(r.get('report_status')).lower();s=s if s in ('out','questionable','doubtful','probable') else 'other_or_missing'
            out[w,p].add(s);timestamps+=bool(A.clean(r.get('date_modified')))
        return out,dict(matchedPlayerWeeks=len(out),timestampFieldsPresent=timestamps,decisionTimeVerified=False)
    source('injury_reports',[A.RELEASE+f'injuries/injuries_{season}.csv'],['season','week','gsis_id','report_status'],reports)
    def snaps(rows,cols):
        out=co.defaultdict(set)
        for r in rows:
            if not A.in_scope(r,season,done,'game_type' if 'game_type' in cols else None):continue
            ids=pfr.get(A.clean(r.get('pfr_player_id') or r.get('pfr_id')),set());w=A.integer(r['week'])
            if len(ids)!=1:continue
            p=next(iter(ids));n=A.integer(r.get('offense_snaps'))
            if (w,p) in fantasy and n is not None and n>=0:out[w,p].add(n)
        return {k:next(iter(v)) for k,v in out.items() if len(v)==1},dict(matchedPlayerWeeks=len(out),ambiguousRows=sum(len(v)>1 for v in out.values()))
    source('snap_counts',[A.RELEASE+f'snap_counts/snap_counts_{season}.csv'],['season','week','offense_snaps'],snaps)
    injury_events=co.defaultdict(list);ball=co.defaultdict(list);pbp_covered=set()
    def pbp(rows,cols):
        ev=co.defaultdict(list);part=co.defaultdict(list);covered=set();cnt=C()
        for r in rows:
            if not A.in_scope(r,season,done,'season_type'):continue
            gid=A.clean(r.get('game_id'));g=games.get(gid)
            if not g or A.integer(r.get('week'))!=g['week']:continue
            covered.add(gid);cnt['plays']+=1;q=r.get('qtr');clock=r.get('time');desc=A.clean(r.get('desc'));ref=r.get('play_id')
            scan_text('nflverse',gid,q,clock,desc,ref,aliases[gid],fantasy,g['week'],ev,cnt)
            if not clock_key(q,clock) or A.clean(r.get('play_type')).lower() in ('no_play',''):continue
            for field in BALL_FIELDS:
                pid=rev.get(A.clean(r.get(field)))
                if (g['week'],pid) in fantasy and player_game.get((g['week'],pid))==gid:
                    part[gid,pid].append(evidence('nflverse',q,clock,'ball_involvement',ref))
        need(covered,'no matching plays');return (ev,part,covered),dict(**cnt,matchedGames=len(covered),ballFieldsPresent=sum(f in cols for f in BALL_FIELDS))
    source('play_by_play',[A.RELEASE+f'pbp/play_by_play_{season}.csv.gz',A.RELEASE+f'pbp/play_by_play_{season}.csv'],['season','week','season_type','game_id','qtr','time','desc'],pbp)
    if 'play_by_play' in data:injury_events,ball,pbp_covered=data['play_by_play']
    # Independent scoreboard scope check; full summary scan, not the 7A sample.
    score_ids=set();score_weeks=set();score_errors=C()
    for w in range(1,done+1):
        try:
            p=json.loads(A.fetch(A.ESPN+'scoreboard?'+parse.urlencode(dict(dates=season,seasontype=2,week=w,limit=100)),10*1024*1024))
            need(A.integer((p.get('season') or {}).get('year'))==season and A.integer((p.get('season') or {}).get('type'))==2 and A.integer((p.get('week') or {}).get('number'))==w and isinstance(p.get('events'),list),'scoreboard scope')
            score_ids.update(A.integer(x.get('id')) for x in p['events'] if (x.get('status') or {}).get('type',{}).get('completed') is True and A.integer(x.get('id')));score_weeks.add(w)
        except (OSError,ValueError,KeyError,TypeError,AttributeError) as exc:score_errors[safe_reason(exc)]+=1
    targets=sorted(gid for gid,g in games.items() if g['espn']);es_errors=C();es_counts=C();successful=set()
    def summary(gid):
        g=games[gid]
        try:
            p=json.loads(A.fetch(A.ESPN+'summary?'+parse.urlencode(dict(event=g['espn'])),20*1024*1024))
            # Reuse tested identity, finality and team validation from 7A.
            A.read_summary(p,g,rr.get(g['week'],[]));ev=co.defaultdict(list);cnt=C()
            # 7A play iterator deduplicates plays; references for ESPN are clock-based here.
            for q,clock,desc in A.plays_from_summary(p):
                cnt['plays']+=1;scan_text('espn',gid,q,clock,desc,'',aliases[gid],fantasy,g['week'],ev,cnt)
            return gid,ev,cnt,None
        except (OSError,ValueError,KeyError,TypeError,AttributeError) as exc:return gid,{},C(),safe_reason(exc)
    with ThreadPoolExecutor(max_workers=3) as pool:
        for gid,ev,cnt,err in pool.map(summary,targets):
            if err:es_errors[err]+=1;continue
            successful.add(gid);es_counts.update(cnt)
            for k,values in ev.items():injury_events[k].extend(values)
    A.emit('ESPN_FULL_COVERAGE',dict(requested=len(targets),successful=len(successful),scoreboardWeeks=len(score_weeks),scoreboardGames=len(score_ids),scheduleIdsMissing=len({g['espn'] for g in games.values() if g['espn']}-score_ids),scoreboardFailures=dict(score_errors),summaryFailures=dict(es_errors),**dict(es_counts)))
    ledger=[];report_counts=C();pregame=data.get('injury_reports',{});snap=data.get('snap_counts',{})
    for (gid,pid),items in sorted(injury_events.items()):
        g=games[gid];w=g['week'];f=fantasy.get((w,pid))
        if not f or player_game.get((w,pid))!=gid:
            report_counts['unverifiedGameIdentity']+=1;continue
        # Dedup same source/event kind/clock, while retaining distinct later evidence.
        unique={(e['source'],e['quarter'],e['clock'],e['kind']):e for e in items}
        items=sorted(unique.values(),key=lambda e:(clock_key(e['quarter'],e['clock']),e['source'],e['kind']))
        injury=[e for e in items if e['kind']=='injury']
        if not injury:report_counts['statusOnlyPlayerGames']+=1;continue
        first=clock_key(injury[0]['quarter'],injury[0]['clock']);latest_injury=max(clock_key(e['quarter'],e['clock']) for e in injury)
        later_status=[e for e in items if e['kind']!='injury' and clock_key(e['quarter'],e['clock'])>latest_injury]
        later_ball=[e for e in ball.get((gid,pid),[]) if clock_key(e['quarter'],e['clock'])>latest_injury]
        out_times=[clock_key(e['quarter'],e['clock']) for e in later_status if e['kind']=='out'];return_times=[clock_key(e['quarter'],e['clock']) for e in later_status if e['kind']=='returned']
        after_out=bool(out_times) and any(t>=min(out_times) for t in return_times+[clock_key(e['quarter'],e['clock']) for e in later_ball])
        status='conflicting_return_evidence' if after_out else 'reported_out_after_injury' if out_times else 'observed_later_ball_involvement' if later_ball else 'reported_return' if return_times else 'return_unknown'
        # Later reported out plus zero snap records is only a subsequent absence candidate, not proof of cause.
        follow=[]
        for ww in range(w+1,done+1):
            if (ww,pid) not in fantasy:continue
            if 'out' in pregame.get((ww,pid),set()) and player_game.get((ww,pid)):
                follow.append(dict(week=ww,team=fantasy[ww,pid]['team'],role=fantasy[ww,pid]['role'],offenseSnaps=snap.get((ww,pid)),classification='reported_out_later_week_cause_unverified'))
        stat=scores.get((w,f['team'],pid),{});actual=stat.get('actual')
        ledger.append(dict(gameId=gid,espnGameId=g['espn'],week=w,scheduledDate=g['scheduledDate'],scheduledTimeET=g['scheduledTimeET'],playerId=pid,playerName=f['name'],fantasyTeam=f['team'],fantasyRole=f['role'],slot=f['slot'],firstInjuryQuarter=injury[0]['quarter'],firstInjuryClock=injury[0]['clock'],evidence=items,injurySources=sorted({e['source'] for e in injury}),returnStatus=status,laterBallInvolvementCount=len(later_ball),firstLaterBallInvolvement=min(later_ball,key=lambda e:clock_key(e['quarter'],e['clock'])) if later_ball else None,offenseSnaps=snap.get((w,pid)),historicalReportStatuses=sorted(pregame.get((w,pid),set())),actualPoints=actual if finite(actual) else None,actualSource=stat.get('actualSource','missing'),laterReportedOut=follow,lockedStarterCandidate=f['role']=='starter',exactKickoffStarterVerified=False,officialGamebookVerified=False,gradingEligible=False))
    # Uniqueness, evidence and role checks: never convert source failure into no injuries.
    need(len({(x['gameId'],x['playerId']) for x in ledger})==len(ledger),'duplicate player-game')
    for x in ledger:
        need(x['fantasyRole']==fantasy[x['week'],x['playerId']]['role'] and x['lockedStarterCandidate']==(x['fantasyRole']=='starter'),'role mismatch')
        need(x['evidence'] and not x['gradingEligible'] and clock_key(x['firstInjuryQuarter'],x['firstInjuryClock']),'invalid injury candidate')
    starter=[x for x in ledger if x['lockedStarterCandidate']]
    report=dict(season=season,completedWeek=done,observedAt=dt.datetime.now(dt.timezone.utc).isoformat(),sourceStatus={k:v['status'] for k,v in sources.items()},fantasyIndividualPlayerWeeks=len(fantasy),fantasyStarterWeeks=sum(x['role']=='starter' for x in fantasy.values()),starterWeeksMappedToGame=sum(x['role']=='starter' and k in player_game for k,x in fantasy.items()),nflGames=len(games),pbpGames=len(pbp_covered),espnSummaryGames=len(successful),espnScoreboardWeeks=len(score_weeks),allGameSourcesCovered=bool(games) and set(games)==pbp_covered==successful and len(score_weeks)==done and len(score_ids)==len(games) and {g['espn'] for g in games.values()}==score_ids,ledgerEvents=len(ledger),roleCounts=dict(C(x['fantasyRole'] for x in ledger)),starterCandidates=len(starter),starterBothFeeds=sum(len(x['injurySources'])==2 for x in starter),starterReturnStatus=dict(C(x['returnStatus'] for x in starter)),starterSnapCountsAvailable=sum(x['offenseSnaps'] is not None for x in starter),starterActualScoresAvailable=sum(x['actualPoints'] is not None for x in starter),starterLaterReportedOutCandidates=sum(bool(x['laterReportedOut']) for x in starter),screeningExclusions=dict(report_counts),lockSettingsFields=lock_settings or [],exactKickoffStarterVerified=False,officialGamebookVerified=False,gradingEnabled=False,notes=['Only explicit injury subjects with elapsed game clocks; no proof of severity from mention alone.','Ball involvement is positive evidence of later participation, not complete snap participation. No later ball involvement does not establish an exit.','Final weekly starter status is not a lock-time snapshot. Historical reports have unverified decision-time provenance.','Source overlap does not imply independent corroboration. Missing events are unknown, not injury-free.','Ledger is temporary; no individual records published.'])
    return ledger,report


def roundtrip(ledger,report,root):
    with tempfile.TemporaryDirectory(prefix='fffl-injury-7b-',dir=root) as tmp:
        p=Path(tmp)/'injury-ledger.json';p.write_text(json.dumps(dict(schemaVersion=1,report=report,events=ledger),allow_nan=False),encoding='utf-8');p.chmod(0o600)
        need(json.loads(p.read_text())['events']==ledger,'ledger roundtrip');size=p.stat().st_size
    need(not Path(tmp).exists(),'temporary cleanup');return size


def self_test():
    from unittest.mock import patch
    from contextlib import redirect_stdout
    import io
    aliases={'alexjones':{3},'ajones':{3},'jsmith':{1,2}}
    assert status_subjects('Alex Jones will not return.',aliases)==[(3,'out')]
    assert status_subjects('Alex Jones returned to the game.',aliases)==[(3,'returned')]
    assert not status_subjects('J. Smith is out for the game.',aliases)
    assert not status_subjects('Alex Jones not ruled out.',aliases)
    assert clock_key(2,'5:00')>clock_key(1,'0:00') and clock_key(1,'15:00') is None
    # Exercise complete collection path with synthetic final game, deduped dual-source event and later involvement.
    def rows(x):
        return set(x[0]),iter(x)
    base=dict(season='2026',week='1');play=dict(base,season_type='REG',game_id='g',qtr='2',time='5:00',desc='Alex Jones was injured during the play.',play_id='1',play_type='run',rusher_player_id='p3')
    datasets={'players/players.csv':[dict(espn_id='3',gsis_id='p3')], 'schedules/games.csv':[dict(base,game_type='REG',game_id='g',home_team='KC',away_team='BUF',espn='123',home_score='10',away_score='7')], 'weekly_rosters/roster_weekly_2026.csv':[dict(base,team='KC',gsis_id='p3',espn_id='3',full_name='Alex Jones',pfr_id='j')], 'injuries/injuries_2026.csv':[dict(base,gsis_id='p3',report_status='Questionable')], 'snap_counts/snap_counts_2026.csv':[dict(base,pfr_player_id='j',offense_snaps='10')], 'pbp/play_by_play_2026.csv.gz':[play,dict(play,play_id='2',time='4:00',desc='Alex Jones rushes for 4 yards.'),dict(play,play_id='3',time='3:00',desc='Alex Jones will not return.',play_type='no_play',rusher_player_id='')]}
    def fake_csv(url):
        for suffix,v in datasets.items():
            if url.endswith(suffix):return rows(v)
        raise OSError('fixture missing')
    p={'id':'1','period':{'number':2},'clock':{'displayValue':'5:00'},'text':play['desc']}
    summary={'header':{'id':'123','competitions':[{'status':{'type':{'completed':True}},'competitors':[{'team':{'abbreviation':'KC'}},{'team':{'abbreviation':'BUF'}}]}]},'drives':{'previous':[{'plays':[p,p]}]}}
    def fake_fetch(url,cap=0):
        if 'summary?' in url:return json.dumps(summary).encode()
        return json.dumps({'season':{'year':2026,'type':2},'week':{'number':1},'events':[{'id':'123','status':{'type':{'completed':True}}}]}).encode()
    bundle={'rosters':[dict(week=1,team='a',entries=[dict(playerId=3,playerName='Alex Jones',role='starter',slot=2),dict(playerId=-1,role='starter',slot=16)])],'performance':[dict(week=1,team='a',playerId=3,actual=2,actualSource='weekly_stat')]}
    out=io.StringIO()
    with patch.object(A,'csv_rows',fake_csv),patch.object(A,'fetch',fake_fetch),redirect_stdout(out):ledger,report=reconstruct(bundle,2026,1)
    assert len(ledger)==1 and report['starterBothFeeds']==1 and report['allGameSourcesCovered']
    x=ledger[0];assert x['returnStatus']=='reported_out_after_injury' and x['laterBallInvolvementCount']==1 and x['lockedStarterCandidate'] and not x['gradingEligible']
    assert len(x['evidence'])==3 and 'Alex Jones' not in out.getvalue() and roundtrip(ledger,report,None)>0
    # Later involvement AFTER out must not be labeled a confirmed exit.
    datasets['pbp/play_by_play_2026.csv.gz'].append(dict(play,play_id='4',time='2:00',desc='Alex Jones rushes for 2 yards.'))
    with patch.object(A,'csv_rows',fake_csv),patch.object(A,'fetch',fake_fetch),redirect_stdout(out):ledger,report=reconstruct(bundle,2026,1)
    assert ledger[0]['returnStatus']=='conflicting_return_evidence'
    with patch.object(A,'csv_rows',side_effect=OSError('private detail')),patch.object(A,'fetch',side_effect=OSError('private detail')),redirect_stdout(out):ledger,report=reconstruct(bundle,2026,1)
    assert not report['allGameSourcesCovered'] and not report['gradingEnabled'] and not ledger and 'private detail' not in out.getvalue()
    print('PASS: full synthetic source reconstruction, game identity, dual-feed deduplication, later involvement and exit conflicts, missing-source safeguards, private ledger roundtrip and cleanup.')


def main():
    R=load('front-office-reconstruct');collector=R.load('espn-collector');audit=R.load('front-office-audit');base=json.loads((ROOT/'data/season-2026.json').read_text());bundle,rep=R.reconstruct(collector,audit,base)
    # Discover lock-related setting field NAMES only. Do not guess ESPN numeric enum semantics.
    settings=collector.fetch(['mSettings']).get('settings',{});fields=[]
    for k,v in settings.items():
        if isinstance(v,dict):
            fields.extend(k+'.'+key for key in v if isinstance(key,str) and 'lock' in key.lower() and re.fullmatch(r'[A-Za-z0-9_]+',key))
        elif 'lock' in k.lower() and re.fullmatch(r'[A-Za-z0-9_]+',k):fields.append(k)
    ledger,report=reconstruct(bundle,base['season'],base['completedWeek'],sorted(fields));root=os.environ.get('RUNNER_TEMP');need(root and Path(root).is_dir(),'runner temp unavailable')
    size=roundtrip(ledger,report,root);A.emit('INJURY_RECONSTRUCTION_REPORT',report);A.emit('PRIVATE_LEDGER_BYTES',dict(bytes=size,deleted=True));print('PASS: historical injury ledger validated and deleted; no grading or publication performed.')
if __name__=='__main__':
    if sys.argv[1:]==['--self-test']:self_test()
    elif not sys.argv[1:]:
        try:main()
        except Exception:sys.exit('FAIL: injury reconstruction network/schema/validation error; no private details logged.')
    else:sys.exit('Usage: front-office-injury-reconstruct.py [--self-test]')
