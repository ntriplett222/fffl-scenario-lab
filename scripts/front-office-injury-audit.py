#!/usr/bin/env python3
"""Phase 7A: read-only public NFL source coverage and fantasy starter correlation.
No injury grades, no raw source records, no secrets on public requests.
"""
import collections as co
import csv
import gzip
import io
import json
import re
import sys
import unicodedata
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from urllib import request, parse, error

ROOT = Path(__file__).resolve().parents[1]
RELEASE = 'https://github.com/nflverse/nflverse-data/releases/download/'
ESPN = 'https://site.api.espn.com/apis/site/v2/sports/football/nfl/'
MAX_BYTES = 100 * 1024 * 1024
MAX_UNCOMPRESSED = 350 * 1024 * 1024
MAX_ESPN_GAMES = 48
C = co.Counter

def emit(label, payload):
    print(label + ' ' + json.dumps(payload, sort_keys=True, allow_nan=False), flush=True)

def fetch(url, cap=MAX_BYTES):
    # Fresh unauthenticated request; never import cookies or reuse fantasy API headers.
    if not url.startswith((RELEASE, ESPN, 'https://raw.githubusercontent.com/nflverse/nfldata/')):
        raise ValueError('unapproved public URL')
    req = request.Request(url, headers={'User-Agent':'FFFL-Injury-Discovery/1.0','Accept':'*/*'})
    with request.urlopen(req, timeout=30) as resp:
        if parse.urlparse(resp.geturl()).scheme != 'https':
            raise ValueError('non-HTTPS redirect')
        raw=resp.read(cap+1)
    if len(raw)>cap: raise ValueError('download size cap')
    return raw

def csv_rows(url):
    raw=fetch(url)
    if raw[:2]==b'\x1f\x8b':
        with gzip.GzipFile(fileobj=io.BytesIO(raw)) as f: raw=f.read(MAX_UNCOMPRESSED+1)
    if len(raw)>MAX_UNCOMPRESSED: raise ValueError('expanded size cap')
    reader=csv.DictReader(io.TextIOWrapper(io.BytesIO(raw),encoding='utf-8-sig',errors='strict',newline=''))
    if not reader.fieldnames: raise ValueError('missing CSV header')
    return set(reader.fieldnames), reader

def integer(v):
    s=str(v or '').strip()
    return int(s) if re.fullmatch(r'-?\d+',s) else None

def clean(v):
    return str(v or '').strip() if str(v or '').strip().lower() not in ('na','nan','null','none') else ''

def norm(s):
    return re.sub(r'[^a-z0-9]', '', unicodedata.normalize('NFKD',str(s or '')).lower())

def team(s):
    s=clean(s).upper()
    return {'JAC':'JAX','WSH':'WAS','LA':'LAR','LAV':'LV','SD':'LAC','STL':'LAR','OAK':'LV','ARZ':'ARI','BLT':'BAL','CLV':'CLE','HST':'HOU'}.get(s,s)

def in_scope(row,season,done,regular_key=None):
    if integer(row.get('season'))!=season or not 1<= (integer(row.get('week')) or 0)<=done: return False
    return not regular_key or str(row.get(regular_key,'')).upper() in ('REG','REGULAR','2')

def names_for(row):
    full=clean(row.get('full_name') or row.get('player_name') or row.get('football_name') or row.get('display_name'))
    first=clean(row.get('first_name')); last=clean(row.get('last_name'))
    if not full and first and last: full=first+' '+last
    if full and not first: first=full.split()[0]
    if full and not last: last=' '.join(full.split()[1:])
    names={full,clean(row.get('short_name'))}
    if first and last: names.add(first[0]+'.'+last)
    return {norm(x) for x in names if len(norm(x))>=4}

# Only explicit subject-before-injury phrases. Never infer the injured person from
# a rusher, passer, tackler or generic participant ID on the same play.
SUBJECT=re.compile(r'(?P<subject>[A-Za-z][A-Za-z .\-\'’]{2,65}?)\s+(?:(?:was|is|gets|got)\s+injured(?:\s+(?:during|on)\s+the\s+play)?|(?:suffered|sustained)\s+(?:an?\s+)?(?:[A-Za-z-]+\s+){0,3}injury)\b',re.I)
MENTION=re.compile(r'\binjur(?:y|ies|ed)\b',re.I)
NEGATIVE=re.compile(r'\b(?:pre[- ]?game|warm[- ]?ups?|before (?:the game|kickoff)|prior to kickoff|not injured|injury timeout)\b',re.I)

def match_subject(text,aliases):
    if not MENTION.search(text or '') or NEGATIVE.search(text): return set()
    out=set()
    for m in SUBJECT.finditer(text):
        # Subject may follow play text; try suffixes, prefer longest exact alias.
        words=m.group('subject').split()
        for i in range(len(words)):
            a=norm(' '.join(words[i:]))
            if a in aliases:
                if len(aliases[a])==1: out.update(aliases[a])
                break
    return out

def quarter_after_kickoff(q,clock):
    # 15:00 Q1 could be a pre-snap note; don't claim it establishes after kickoff.
    q=integer(q); m=re.fullmatch(r'(\d{1,2}):(\d{2})',str(clock or ''))
    if not q or q<1 or q>8 or not m: return False
    minute,second=map(int,m.groups())
    return 0<=minute<=15 and 0<=second<60 and minute*60+second<=900 and (q>1 or minute*60+second<900)

def identity_index(rows):
    forward=co.defaultdict(set); reverse=co.defaultdict(set)
    for row in rows:
        p=integer(row.get('espn_id')); g=clean(row.get('gsis_id'))
        if p and p>0 and g: forward[p].add(g);reverse[g].add(p)
    return {p:next(iter(g)) for p,g in forward.items() if len(g)==1 and len(reverse[next(iter(g))])==1}

def game_aliases(roster_rows,game):
    out=co.defaultdict(set)
    for r in roster_rows:
        if team(r.get('team')) not in (game['home'],game['away']):continue
        p=r['_espn']
        for a in names_for(r):
            out[a].add(p)
            out[norm(team(r.get('team')))+a].add(p)
    return out

def read_pbp(rows,season,done,games,rosters):
    counts=C();covered=set(); events=set(); relevant=set(); alias_cache={}; candidates=set()
    for row in rows:
        if not in_scope(row,season,done,'season_type'):continue
        gid=clean(row.get('game_id')); game=games.get(gid)
        counts['rows']+=1
        if not game or integer(row.get('week'))!=game['week']:
            counts['unmatched_game_rows']+=1;continue
        covered.add(gid);desc=clean(row.get('desc'))
        if not MENTION.search(desc):continue
        counts['injury_mention_rows']+=1
        q=integer(row.get('qtr'));clock=row.get('time')
        if not quarter_after_kickoff(q,clock):counts['timing_unverified']+=1;continue
        if gid not in alias_cache:alias_cache[gid]=game_aliases(rosters.get(game['week'],[]),game)
        ids=match_subject(desc,alias_cache[gid])
        if len(ids)!=1:counts['identity_unresolved_rows']+=1;continue
        pid=next(iter(ids)); counts['explicit_unique_subject_rows']+=1
        events.add((gid,pid)); candidates.add(gid)
    return dict(counts),covered,events,candidates

def plays_from_summary(payload):
    # Drives can repeat in current and previous; dedup by play ID (or text/clock tuple).
    drives=payload.get('drives') or {}; seen=set()
    streams=[payload.get('plays',[])]
    if isinstance(drives,dict):
        prev=drives.get('previous') or []; cur=drives.get('current')
        streams.extend(d.get('plays',[]) for d in prev if isinstance(d,dict))
        if isinstance(cur,dict):streams.append(cur.get('plays',[]))
    for stream in streams:
        if not isinstance(stream,list):continue
        for p in stream:
            if not isinstance(p,dict):continue
            q=(p.get('period') or {}).get('number') if isinstance(p.get('period'),dict) else p.get('period')
            clk=(p.get('clock') or {}).get('displayValue') if isinstance(p.get('clock'),dict) else p.get('clock')
            text=clean(p.get('text') or p.get('shortText'))
            key=str(p.get('id') or (q,clk,text))
            if key in seen:continue
            seen.add(key);yield q,clk,text

def read_summary(payload,game,roster_rows):
    # Require the same final game identity, not just matching week or name.
    h=payload.get('header') or {}; comps=h.get('competitions') or []
    if str(h.get('id',''))!=str(game['espn']) or not comps or not (comps[0].get('status',{}).get('type',{}).get('completed') is True):
        raise ValueError('summary game identity/finality unverified')
    aliases=game_aliases(roster_rows,game); counts=C();events=set()
    # Cross-check the game teams when ESPN supplies abbreviations.
    actual={team((c.get('team') or {}).get('abbreviation')) for c in comps[0].get('competitors',[]) if isinstance(c,dict)}
    if actual!={game['home'],game['away']}:raise ValueError('summary teams mismatch')
    for q,clk,desc in plays_from_summary(payload):
        counts['plays']+=1
        if not MENTION.search(desc):continue
        counts['injury_mention_rows']+=1
        if not quarter_after_kickoff(q,clk):counts['timing_unverified']+=1;continue
        ids=match_subject(desc,aliases)
        if len(ids)!=1:counts['identity_unresolved_rows']+=1;continue
        counts['explicit_unique_subject_rows']+=1;events.add(next(iter(ids)))
    if not counts['plays']:raise ValueError('empty summary plays')
    return dict(counts),events

def correlation(events,games,fantasy):
    c=C(); matched=set()
    for gid,p in events:
        g=games[gid];w=g['week'];c['unique_nfl_player_games']+=1
        if (w,p) in fantasy:
            role=fantasy[w,p];c['fantasy_'+role+'_candidates']+=1
            if role=='starter':matched.add((w,p))
    return dict(c),matched

def audit(bundle,season,done):
    fantasy={};roles=C(); duplicates=0
    for r in bundle['rosters']:
        for e in r['entries']:
            role=e['role'];p=e['playerId'];roles[role]+=1
            if p<0:roles[role+'_dst']+=1;continue
            k=(r['week'],p)
            if k in fantasy:duplicates+=1
            fantasy[k]=role
    if duplicates:raise ValueError('nonunique fantasy player-week')
    emit('FANTASY_COVERAGE',dict(completedWeek=done,roles=dict(roles),individualPlayerWeeks=len(fantasy),uniquePlayerIds=len({p for w,p in fantasy}),starterAtKickoffVerified=False))
    sources={}; data={}
    def source(name,urls,required,handler):
        for url in urls:
            try:
                columns,rows=csv_rows(url)
                if not set(required)<=columns:raise ValueError('schema mismatch')
                result,report=handler(rows,columns)
                data[name]=result;sources[name]={'status':'ok',**report};emit('SOURCE',{'source':name,**sources[name]});return
            except (OSError,ValueError,UnicodeError,csv.Error,KeyError,TypeError) as e:
                why='HTTP_'+str(e.code) if isinstance(e,error.HTTPError) else type(e).__name__
        sources[name]={'status':'unavailable_or_invalid','reason':why};emit('SOURCE',{'source':name,**sources[name]})
    def players(rows,cols):
        ids=identity_index(rows); matched={(w,p) for w,p in fantasy if p in ids}
        return ids,dict(uniqueMappings=len(ids),fantasyPlayerWeeksMatched=len(matched),fantasyStartersMatched=sum(fantasy[k]=='starter' for k in matched))
    source('players',[RELEASE+'players/players.csv'],['espn_id','gsis_id'],players)
    mapping=data.get('players',{});reverse={g:p for p,g in mapping.items()}
    def schedule(rows,cols):
        games={};weeks=C()
        for row in rows:
            if not in_scope(row,season,done,'game_type'):continue
            if not clean(row.get('home_score')) or not clean(row.get('away_score')):continue
            gid=clean(row.get('game_id'));w=integer(row['week']);eid=integer(row.get('espn'))
            if not gid or gid in games:raise ValueError('invalid game key')
            games[gid]=dict(week=w,home=team(row['home_team']),away=team(row['away_team']),espn=eid);weeks[w]+=1
        if not games:raise ValueError('no completed games')
        return games,dict(games=len(games),weeks=dict(weeks),espnGameIds=sum(bool(g['espn']) for g in games.values()),kickoffFieldsPresent={'gameday','gametime'}<=cols)
    source('schedule',[RELEASE+'schedules/games.csv','https://raw.githubusercontent.com/nflverse/nfldata/master/data/games.csv'],['season','week','game_type','game_id','home_team','away_team','home_score','away_score'],schedule)
    games=data.get('schedule',{}); game_team_week=co.defaultdict(set)
    for gid,g in games.items():
        for tm in (g['home'],g['away']):game_team_week[g['week'],tm].add(gid)
    def weekly_rosters(rows,cols):
        out=co.defaultdict(list);seen=co.defaultdict(set);cnt=C()
        for row in rows:
            if not in_scope(row,season,done):continue
            w=integer(row['week']);p=integer(row.get('espn_id'));g=clean(row.get('gsis_id'));cross=reverse.get(g)
            if p and cross and p!=cross:cnt['conflicting_ids']+=1;continue
            p=p or cross
            if not p or p<1:continue
            tm=team(row.get('team'));row['_espn']=p;out[w].append(row);seen[w,p].add(tm);cnt['rows_with_identity']+=1
        matched=set(seen)&set(fantasy); in_game={k for k in matched if len(seen[k])==1 and len(game_team_week[k[0],next(iter(seen[k]))])==1}
        cnt.update(dict(fantasyPlayerWeeksMatched=len(matched),fantasyStarterWeeksMatched=sum(fantasy[k]=='starter' for k in matched),fantasyStarterWeeksMappedToGame=sum(fantasy[k]=='starter' for k in in_game),weeks=len(out)))
        # Remove ambiguous cross-team identities from alias lookup.
        return {w:[r for r in rs if len(seen[w,r['_espn']])==1] for w,rs in out.items()},dict(cnt)
    source('weekly_rosters',[RELEASE+f'weekly_rosters/roster_weekly_{season}.csv'],['season','week','team','gsis_id'],weekly_rosters)
    rosters=data.get('weekly_rosters',{})
    def injury_reports(rows,cols):
        cnt=C();seen=set();status=C();timestamps=0
        for row in rows:
            if not in_scope(row,season,done,'game_type' if 'game_type' in cols else None):continue
            cnt['rows']+=1;p=reverse.get(clean(row.get('gsis_id')));w=integer(row['week'])
            if (w,p) not in fantasy:continue
            seen.add((w,p));cnt['matched_rows']+=1;timestamps+=bool(clean(row.get('date_modified')))
            s=clean(row.get('report_status')).lower();status[s if s in ('out','doubtful','questionable','probable') else 'other_or_missing']+=1
        return None,dict(cnt,uniqueFantasyPlayerWeeks=len(seen),starterWeeks=sum(fantasy[k]=='starter' for k in seen),statusRows=dict(status),timestampFieldPresent=timestamps,decisionTimeVerified=False)
    source('injury_reports',[RELEASE+f'injuries/injuries_{season}.csv'],['season','week','gsis_id','report_status'],injury_reports)
    def pbp(rows,cols):
        counts,covered,events,candidates=read_pbp(rows,season,done,games,rosters)
        if not counts.get('rows'):raise ValueError('no regular season plays')
        corr,_=correlation(events,games,fantasy)
        return (covered,events,candidates),dict(**counts,matchedGames=len(covered),scheduledGames=len(games),**corr)
    source('play_by_play',[RELEASE+f'pbp/play_by_play_{season}.csv.gz',RELEASE+f'pbp/play_by_play_{season}.csv'],['season','week','season_type','game_id','qtr','time','desc'],pbp)
    def snaps(rows,cols):
        cnt=C();seen=set();pfr=co.defaultdict(set)
        # Weekly roster may have pfr_id; accept unique joins only.
        for rs in rosters.values():
            for r in rs:
                if clean(r.get('pfr_id')):pfr[clean(r['pfr_id'])].add(r['_espn'])
        for row in rows:
            if not in_scope(row,season,done,'game_type' if 'game_type' in cols else None):continue
            cnt['rows']+=1;ids=pfr.get(clean(row.get('pfr_player_id') or row.get('pfr_id')),set());w=integer(row['week'])
            if len(ids)==1 and (w,next(iter(ids))) in fantasy:seen.add((w,next(iter(ids))))
        return None,dict(cnt,matchedFantasyPlayerWeeks=len(seen),matchedStarterWeeks=sum(fantasy[k]=='starter' for k in seen),offensiveSnapFieldPresent='offense_snaps' in cols,injuryTimingVerified=False)
    source('snap_counts',[RELEASE+f'snap_counts/snap_counts_{season}.csv'],['season','week','offense_snaps'],snaps)
    scoreboard_ids=set();scoreboard_errors=C();scoreboard_weeks=C();scoreboard_missing=C()
    for w in range(1,done+1):
        try:
            payload=json.loads(fetch(ESPN+'scoreboard?'+parse.urlencode({'dates':season,'seasontype':2,'week':w,'limit':100}),10*1024*1024))
            if not isinstance(payload.get('events'),list):raise ValueError('scoreboard schema')
            if integer((payload.get('season') or {}).get('year'))!=season or integer((payload.get('week') or {}).get('number'))!=w or integer((payload.get('season') or {}).get('type'))!=2:raise ValueError('scoreboard scope unverified')
            weekids={integer(e.get('id')) for e in payload['events'] if isinstance(e,dict) and (e.get('status') or {}).get('type',{}).get('completed') is True and integer(e.get('id'))}
            scoreboard_ids.update(weekids);scoreboard_weeks[w]=len(weekids)
            expected={g['espn'] for g in games.values() if g['week']==w and g['espn']}
            scoreboard_missing[w]=len(expected-weekids)
        except (OSError,ValueError,KeyError,TypeError,AttributeError) as e:
            scoreboard_errors['HTTP_'+str(e.code) if isinstance(e,error.HTTPError) else type(e).__name__]+=1
    emit('ESPN_SCOREBOARD',dict(weeksReturned=len(scoreboard_weeks),games=len(scoreboard_ids),gamesByWeek=dict(scoreboard_weeks),scheduleIdsAbsentByWeek=dict(scoreboard_missing),failures=dict(scoreboard_errors)))
    covered,pbp_events,candidates=data.get('play_by_play',(set(),set(),set()))
    # Test an ESPN sample across weeks plus games with matched fantasy injury candidates.
    eligible={gid for gid,g in games.items() if g['espn']};target=[]
    for w in range(1,done+1):target.extend(sorted(gid for gid in eligible if games[gid]['week']==w)[:2])
    prioritized=sorted(gid for gid,p in pbp_events if (games[gid]['week'],p) in fantasy and fantasy[games[gid]['week'],p]=='starter' and gid in eligible)
    target=list(dict.fromkeys(target+prioritized+sorted(candidates&eligible)))[:MAX_ESPN_GAMES]
    def check(gid):
        try:
            g=games[gid];payload=json.loads(fetch(ESPN+'summary?'+parse.urlencode({'event':g['espn']}),20*1024*1024))
            counts,events=read_summary(payload,g,rosters.get(g['week'],[]));return gid,counts,events,None
        except (OSError,ValueError,KeyError,TypeError,AttributeError) as e:return gid,{},set(),'HTTP_'+str(e.code) if isinstance(e,error.HTTPError) else type(e).__name__
    ec=C();errors=C();es_events=set();successful=set()
    with ThreadPoolExecutor(max_workers=3) as pool:
        for gid,counts,events,err in pool.map(check,target):
            if err:errors[err]+=1;continue
            successful.add(gid);ec.update(counts);es_events.update((gid,p) for p in events)
    corr,es_starters=correlation(es_events,games,fantasy);both=pbp_events&es_events;bothcorr,bothstarters=correlation(both,games,fantasy)
    _,pbpstarters=correlation(pbp_events,games,fantasy)
    emit('ESPN_SAMPLE',dict(requested=len(target),successful=len(successful),eligibleGames=len(eligible),failures=dict(errors),**dict(ec),**corr,**{'overlappingPlayerGameCandidates':len(both),'overlappingFantasyStarterCandidates':len(bothstarters)}))
    emit('INJURY_DISCOVERY_REPORT',dict(season=season,completedWeek=done,sources={k:v['status'] for k,v in sources.items()},nflGames=len(games),espnScoreboardGames=len(scoreboard_ids),espnScoreboardWeeks=len(scoreboard_weeks),pbpGames=len(covered),espnSampleGames=len(successful),pbpStarterCandidates=len(pbpstarters),espnStarterCandidates=len(es_starters),unionStarterCandidates=len(pbpstarters|es_starters),overlapStarterCandidates=len(bothstarters),officialGamebookVerified=False,exactKickoffStarterStatusVerified=False,injuryReturnVerified=False,sourceIndependenceVerified=False,gradingEnabled=False,notes=['Explicit text subject and elapsed game clock are screening evidence, not confirmed injury severity or exit.','Both feeds may share upstream play descriptions; overlap is not independent verification.','Missing injury mentions are unknown, not healthy games.','D/ST excluded from individual injury classification.','Fantasy weekly starters are not exact lock-time snapshots.','No player names, team-level injuries, raw text or credentials emitted.']))
    print('PASS: read-only source discovery complete; inspect coverage and failures before historical grading.',flush=True)

def self_test():
    games={'g':dict(week=1,home='BUF',away='KC',espn=123)}
    rs={1:[{'team':'BUF','full_name':'John Smith','_espn':1},{'team':'KC','full_name':'Jack Smith','_espn':2},{'team':'KC','full_name':'Alex Jones','_espn':3}]}
    a=game_aliases(rs[1],games['g'])
    assert match_subject('Alex Jones was injured during the play.',a)=={3}
    assert match_subject('KC-A.Jones was injured during the play.',a)=={3}
    assert not match_subject('J.Smith was injured during the play.',a)
    assert not match_subject('Alex Jones injury timeout.',a)
    assert not match_subject('Alex Jones was injured before kickoff.',a)
    assert quarter_after_kickoff(1,'14:59') and not quarter_after_kickoff(1,'15:00') and not quarter_after_kickoff(2,'16:00')
    assert identity_index([{'espn_id':'1','gsis_id':'x'},{'espn_id':'2','gsis_id':'y'},{'espn_id':'3','gsis_id':'y'}])=={1:'x'}
    row={'season':'2026','season_type':'REG','week':'1','game_id':'g','qtr':'2','time':'5:00','desc':'Alex Jones was injured during the play.'}
    c,g,e,k=read_pbp([row,row,dict(row,season='2025'),dict(row,qtr='1',time='15:00')],2026,1,games,rs)
    assert e=={('g',3)} and c['explicit_unique_subject_rows']==2 and c['timing_unverified']==1
    play={'id':'p','period':{'number':2},'clock':{'displayValue':'5:00'},'text':row['desc']}
    payload={'header':{'id':'123','competitions':[{'status':{'type':{'completed':True}},'competitors':[{'team':{'abbreviation':'BUF'}},{'team':{'abbreviation':'KC'}}]}]},'drives':{'previous':[{'plays':[play]}],'current':{'plays':[play]}}}
    c,e=read_summary(payload,games['g'],rs[1]);assert c['plays']==1 and e=={3}
    c,matched=correlation({('g',3)},games,{(1,3):'starter'});assert c['fantasy_starter_candidates']==1 and matched=={(1,3)}
    # Entire discovery flow uses synthetic downloads, not authentication or network.
    from unittest.mock import patch
    from contextlib import redirect_stdout
    def csv_bytes(rows):
        buf=io.StringIO();writer=csv.DictWriter(buf,fieldnames=list(rows[0]));writer.writeheader();writer.writerows(rows);return buf.getvalue().encode()
    sources={
        'players/players.csv':csv_bytes([{'espn_id':3,'gsis_id':'p3'}]),
        'schedules/games.csv':csv_bytes([{'season':2026,'week':1,'game_type':'REG','game_id':'g','home_team':'BUF','away_team':'KC','home_score':20,'away_score':10,'espn':123,'gameday':'2026-09-10','gametime':'20:00'}]),
        'weekly_rosters/roster_weekly_2026.csv':csv_bytes([{'season':2026,'week':1,'team':'KC','gsis_id':'p3','espn_id':3,'full_name':'Alex Jones','pfr_id':'JoneAl00'}]),
        'injuries/injuries_2026.csv':csv_bytes([{'season':2026,'week':1,'gsis_id':'p3','report_status':'Questionable','date_modified':'2026-09-09'}]),
        'pbp/play_by_play_2026.csv.gz':gzip.compress(csv_bytes([row])),
        'snap_counts/snap_counts_2026.csv':csv_bytes([{'season':2026,'week':1,'pfr_player_id':'JoneAl00','offense_snaps':10}]),
        'summary?event=123':json.dumps(payload).encode(),
        'scoreboard?dates=2026&seasontype=2&week=1&limit=100':json.dumps({'season':{'year':2026,'type':2},'week':{'number':1},'events':[{'id':'123','status':{'type':{'completed':True}}}]}).encode()
    }
    def fake_fetch(url,cap=MAX_BYTES):
        for tail,value in sources.items():
            if url.endswith(tail):return value
        raise ValueError('fixture URL unrecognized')
    fixture={'rosters':[{'week':1,'entries':[{'role':'starter','playerId':3},{'role':'starter','playerId':-1}]}]}
    out=io.StringIO()
    with patch.object(sys.modules[__name__],'fetch',fake_fetch),redirect_stdout(out):audit(fixture,2026,1)
    reports=[json.loads(line.split(' ',1)[1]) for line in out.getvalue().splitlines() if line.startswith('INJURY_DISCOVERY_REPORT ')]
    assert len(reports)==1 and reports[0]['unionStarterCandidates']==1 and reports[0]['overlapStarterCandidates']==1 and reports[0]['espnScoreboardWeeks']==1
    assert all(v=='ok' for v in reports[0]['sources'].values()) and not reports[0]['gradingEnabled']
    assert 'Alex Jones' not in out.getvalue() and 'JoneAl00' not in out.getvalue()
    # Failure mode: missing public source must not become a zero-injury claim.
    with patch.object(sys.modules[__name__],'fetch',side_effect=OSError('private error detail')),redirect_stdout(out):audit(fixture,2026,1)
    assert 'private error detail' not in out.getvalue() and 'unavailable_or_invalid' in out.getvalue()
    print('PASS: unique ID joins, ambiguous names rejected, explicit injury subject, post-kickoff clock, game scope, play dedup, fantasy correlation, end-to-end simulated sources and safe source-failure reporting.')

def main():
    # Use the existing authenticated reconstruction, without writing normalized data.
    import importlib.util
    p=ROOT/'scripts/front-office-reconstruct.py';spec=importlib.util.spec_from_file_location('reconstruction',p);R=importlib.util.module_from_spec(spec);spec.loader.exec_module(R)
    base=json.loads((ROOT/'data/season-2026.json').read_text());bundle,report=R.reconstruct(R.load('espn-collector'),R.load('front-office-audit'),base)
    emit('RECONSTRUCTION_COVERAGE',{'season':base['season'],'completedWeek':base['completedWeek'],'teamWeeks':report['teamWeeks'],'playerWeeks':report['playerWeeks']})
    audit(bundle,base['season'],base['completedWeek'])

if __name__=='__main__':
    if sys.argv[1:]==['--self-test']:self_test()
    elif not sys.argv[1:]:
        try:main()
        except Exception:sys.exit('FAIL: injury discovery network/schema/validation error; no private details logged.')
    else:sys.exit('Usage: front-office-injury-audit.py [--self-test]')
