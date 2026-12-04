#!/usr/bin/env python3
"""Phase 7C.1: improved injury screening and independent coverage checks.
Read-only; no grades. Low snaps and article hits are review leads, not injuries.
"""
import collections as co
import importlib.util
import json
import re
import sys
import statistics
import threading
from pathlib import Path
from urllib import parse
from unittest.mock import patch

ROOT=Path(__file__).resolve().parents[1]
def load(name):
    spec=importlib.util.spec_from_file_location(name,ROOT/'scripts'/f'{name}.py')
    mod=importlib.util.module_from_spec(spec);spec.loader.exec_module(mod);return mod
D=load('front-office-injury-classify');B=D.B;A=B.A
OLD_MATCH=A.match_subject
OLD_ALIASES=A.game_aliases
OLD_EXIT=D.exit_subjects
C=co.Counter
TEAM_CODES=set(D.TEAMS)|{'JAC','WSH','LA','LAV','ARZ','BLT','CLV','HST'}
PREFIX=re.compile(r'\b('+'|'.join(sorted(TEAM_CODES))+r')\s*[-–]\s*(?:#?\d{1,2}\s*[-–]\s*)?',re.I)
JERSEY=re.compile(r'(?<![\w.])#?\d{1,2}[-–](?=[A-Z][.A-Za-z])')
# Normalize only recognizable team-number prefixes; never strip arbitrary numbers from names.
def normalize_text(text):
    return JERSEY.sub('',PREFIX.sub(lambda m:A.team(m[1])+'-',str(text or '')))

# Resolve an entire list of explicit subjects, not all players mentioned on a play.
NAME=r"[A-Za-z][A-Za-z.\-'’]+(?:\s+[A-Za-z][A-Za-z.\-'’]+){0,5}"
JOIN=r'\s*(?:,\s*(?:and\s+)?|\band\b\s+|&\s*)'
GROUP=re.compile(r'(?P<group>'+NAME+r'(?:'+JOIN+NAME+r')+)\s+(?:(?:both|all)\s+)?(?:(?:were|are|was|is|got|gets)\s+(?:both\s+)?injured|(?:both\s+)?(?:suffered|sustained)\s+(?:an?\s+)?(?:[A-Za-z-]+\s+){0,3}injur(?:y|ies)|injured on (?:the )?same play)\b',re.I)
SINGLE=re.compile(r'(?P<subject>'+NAME+r')\s+(?:\([^()\n]{1,48}\)\s+)?(?:(?:was|is|got|gets|were|are)\s+injured|(?:suffered|sustained)\s+(?:an?\s+)?(?:[A-Za-z-]+\s+){0,3}injur(?:y|ies)|(?:left|exited)\s+(?:the\s+)?game\s+(?:with|due to)\s+(?:an?\s+)?(?:[A-Za-z-]+\s+){0,3}injury)\b',re.I)
PREFIX_INJ=re.compile(r'\binjury(?:\s+update)?\s*:\s*(?P<subject>'+NAME+r')\s+(?:\([^()\n]{1,48}\)\s*)?(?:is\s+|was\s+)?(?:injured|questionable to return|doubtful to return|out of (?:the )?game|will not return)\b',re.I)
BAD=re.compile(r'\b(?:pre[- ]?game|warm[- ]?ups?|before (?:the game|kickoff)|prior to kickoff|not injured|no injury|previous game|last week|last game|may be injured|could be injured|if injured|injury scare)\b',re.I)
SPLIT=re.compile(r'(?<=[.!?])\s+(?=[A-Z][a-z]+\s)|[;\n]')
def resolve(s,aliases,suffix=True):
    words=s.strip().split()
    for i in range(len(words) if suffix else min(1,len(words))):
        k=A.norm(' '.join(words[i:]))
        if k in aliases:return set(aliases[k]) if len(aliases[k])==1 else set()
    return set()

def enhanced_match(text,aliases):
    text=normalize_text(text);out=set()
    for part in SPLIT.split(text):
        if BAD.search(part):continue
        # Group predicate must apply to every explicit member. If one cannot be
        # identified, retain independently identifiable members; never infer a tackler.
        groups=list(GROUP.finditer(part))
        for m in groups:
            members=re.split(JOIN,re.sub(r'\s+(?:both|all)$','',m['group'],flags=re.I));found=set()
            for i,member in enumerate(members):found.update(resolve(member,aliases,suffix=i==0))
            out.update(found)
        # A group is processed as a group, not reinterpreted as a single trailing name.
        remaining=part
        for m in reversed(groups):remaining=remaining[:m.start()]+';'+remaining[m.end():]
        out.update(OLD_MATCH(remaining,aliases))
        for m in SINGLE.finditer(remaining):out.update(resolve(m['subject'],aliases))
        # Generic status updates are not treated as fresh injury onset; only explicit injured.
        for m in PREFIX_INJ.finditer(remaining):
            if re.search(r'\binjured\b',m[0],re.I):out.update(resolve(m['subject'],aliases))
    return out

def enhanced_aliases(rows,game):
    result=OLD_ALIASES(rows,game)
    for r in rows:
        tm=A.team(r.get('team'));p=r.get('_espn')
        if tm not in (game['home'],game['away']) or not p:continue
        # Explicit team aliases preserve disambiguation; no surname-only matching.
        for alias in A.names_for(r):
            for raw in TEAM_CODES:
                if A.team(raw)==tm:result[A.norm(raw)+alias].add(p)
    return result

UPDATE_STATUS=re.compile(r"\binjury\s+update\s*:\s*(?P<subject>"+NAME+r")\s+(?P<status>return is questionable|return is doubtful|has returned to (?:the )?game|is out of (?:the )?game)\b",re.I)
def enhanced_exit(text,aliases):
    text=normalize_text(text);out=set(OLD_EXIT(text,aliases))
    for clause in SPLIT.split(text):
        if BAD.search(clause) or re.search(r'\b(?:not|may|might|could|if)\b',clause,re.I):continue
        for m in UPDATE_STATUS.finditer(clause):
            ids=resolve(m['subject'],aliases);status=m['status'].lower()
            kind='questionable' if 'questionable' in status else 'doubtful' if 'doubtful' in status else 'returned' if 'returned' in status else 'out'
            out.update((p,kind) for p in ids)
    return sorted(out)

def enhanced_scan(source,gid,q,clock,text,ref,aliases,fantasy,w,events,cnt):
    original=text
    text=normalize_text(text)
    if not B.clock_key(q,clock):
        if A.MENTION.search(text) or B.STATUS.search(text):cnt['unverified_timing_rows']+=1
        return
    if A.MENTION.search(text):
        cnt['injury_mentions']+=1
        old=OLD_MATCH(original,aliases);ids=enhanced_match(text,aliases)
        if len(old)==1:cnt['legacy_resolved_rows']+=1
        if ids:
            cnt['resolved_injury_mentions']+=1;cnt['resolved_subjects']+=len(ids)
            if len(ids)>1:cnt['multi_subject_rows']+=1
            cnt['newly_resolved_subjects']+=len(ids-(old if len(old)==1 else set()))
            for pid in ids:
                if (w,pid) in fantasy:events[gid,pid].append(B.evidence(source,q,clock,'injury',ref))
        else:cnt['unresolved_injury_mentions']+=1
    for pid,kind in enhanced_exit(text,aliases):
        if (w,pid) in fantasy:events[gid,pid].append(B.evidence(source,q,clock,kind,ref))

# Capture only the public fields needed for an additional screening pass.
class Capture:
    def __init__(self):
        self.tables={};self.articles={};self.lock=threading.Lock();self.csv=B.A.csv_rows;self.fetch=B.A.fetch
    def rows(self,url):
        cols,rows=self.csv(url)
        name=next((n for n in ('players','schedules','weekly_rosters','snap_counts','injuries') if '/'+n+'/' in url),None)
        if '/data/games.csv' in url:name='schedules'
        if not name:return cols,rows
        bucket=[];self.tables[name]=bucket
        def generate():
            for r in rows:bucket.append(dict(r));yield r
        return cols,generate()
    def get(self,url,cap=A.MAX_BYTES):
        raw=self.fetch(url,cap)
        if url.startswith(A.ESPN+'summary?'):
            try:
                payload=json.loads(raw);eid=A.integer((payload.get('header') or {}).get('id'))
                query=A.integer(parse.parse_qs(parse.urlparse(url).query).get('event',[None])[0]);comps=(payload.get('header') or {}).get('competitions') or []
                if eid and eid==query and comps and comps[0].get('status',{}).get('type',{}).get('completed') is True:
                    articles=payload.get('articles') or [];articles=articles if isinstance(articles,list) else []
                    if isinstance(payload.get('article'),dict):articles=articles+[payload['article']]
                    clean=[{k:x.get(k) for k in ('headline','description','published','lastModified','links')} for x in articles if isinstance(x,dict)]
                    with self.lock:self.articles[eid]=clean
            except (ValueError,TypeError,AttributeError,KeyError):pass
        return raw

def screen(bundle,ledger,cap,season,done):
    """Independent low-snap screening + event-linked news hints; no fake game clocks."""
    fantasy={(r['week'],e['playerId']):dict(team=r['team'],name=e.get('playerName'),role=e['role'],slot=e['slot']) for r in bundle['rosters'] for e in r['entries'] if e['playerId']>0}
    mapping=A.identity_index(cap.tables.get('players',[]));rev={g:p for p,g in mapping.items()}
    games={};bytw=co.defaultdict(set)
    for r in cap.tables.get('schedules',[]):
        if not A.in_scope(r,season,done,'game_type') or not A.clean(r.get('home_score')) or not A.clean(r.get('away_score')):continue
        w=A.integer(r['week']);gid=A.clean(r.get('game_id'));g=dict(week=w,home=A.team(r['home_team']),away=A.team(r['away_team']),espn=A.integer(r.get('espn')),date=A.clean(r.get('gameday')));games[gid]=g
        for tm in (g['home'],g['away']):bytw[w,tm].add(gid)
    pfr=co.defaultdict(set);playergames=co.defaultdict(set);rosters=co.defaultdict(list)
    for r in cap.tables.get('weekly_rosters',[]):
        if not A.in_scope(r,season,done):continue
        w=A.integer(r['week']);pid=A.integer(r.get('espn_id'));cross=rev.get(A.clean(r.get('gsis_id')))
        if pid and cross and pid!=cross:continue
        pid=pid or cross
        if not pid:continue
        rosters[w].append(dict(r,_espn=pid));playergames[w,pid].update(bytw[w,A.team(r.get('team'))]);pfrid=A.clean(r.get('pfr_id'))
        if pfrid:pfr[pfrid].add(pid)
    snaps=co.defaultdict(set)
    for r in cap.tables.get('snap_counts',[]):
        if not A.in_scope(r,season,done,'game_type' if 'game_type' in r else None):continue
        ids=pfr.get(A.clean(r.get('pfr_player_id') or r.get('pfr_id')),set());n=A.integer(r.get('offense_snaps'));w=A.integer(r.get('week'))
        if len(ids)==1 and n is not None and n>=0:snaps[w,next(iter(ids))].add(n)
    known={(x['week'],x['playerId']) for x in ledger};out=[];stats=C()
    for (w,p),f in sorted(fantasy.items()):
        if f['role']!='starter' or f['slot'] not in (0,2,4,6,23):continue
        stats['offensiveStarters']+=1;gs=playergames[w,p];ns=snaps[w,p]
        if len(gs)!=1 or len(ns)!=1:continue
        stats['snapAndGameCovered']+=1;gid=next(iter(gs));g=games[gid];n=next(iter(ns))
        prior=[next(iter(snaps[ww,p])) for ww in range(1,w) if len(snaps[ww,p])==1 and next(iter(snaps[ww,p]))>0]
        baseline=statistics.median(prior[-5:]) if len(prior)>=3 else None
        low=baseline is not None and n<=15 and n<=.35*baseline
        # Article metadata from matching game; explicit full-name subject, injury and
        # in-game timing words. Never assign exact clock or classify from headline alone.
        alias={A.norm(f['name']):{p}} if f.get('name') else {};news=False
        for art in cap.articles.get(g['espn'],[]):
            text=' '.join(str(art.get(k) or '') for k in ('headline','description'))
            date=str(art.get('published') or '')[:10]
            if date!=g['date']:continue
            for clause in SPLIT.split(text):
                if p in enhanced_match(clause,alias) and re.search(r'\b(?:first|second|third|fourth) quarter\b|\b(?:opening|first) (?:drive|series)\b|\bsame play\b|\bduring (?:the )?game\b',clause,re.I):news=True
        if low or news:
            out.append(dict(week=w,team=f['team'],player=f['name'],gameId=gid,offenseSnaps=n,priorPositiveSnapMedian=baseline,lowSnapReview=low,eventArticleReview=news,alreadyInPlayLedger=(w,p) in known,gradeEligible=False))
            stats['lowSnapLeads']+=low;stats['articleLeads']+=news;stats['newReviewLeads']+=(w,p) not in known
    stats['gameSummariesWithArticles']=sum(bool(x) for x in cap.articles.values())
    return out,dict(stats)

def reconstruct(bundle,season,done,capture=None):
    cap = Capture() if capture is None else capture
    with patch.object(A,'csv_rows',cap.rows),patch.object(A,'fetch',cap.get),patch.object(A,'game_aliases',enhanced_aliases),patch.object(B,'scan_text',enhanced_scan),patch.object(B,'status_subjects',OLD_EXIT):
        ledger,report=B.reconstruct(bundle,season,done)
    leads,stats=screen(bundle,ledger,cap,season,done)
    return ledger,report,leads,stats

def regression(ledger,leads,season,done):
    if season!=2026 or done<10:return dict(applicable=False,passed=True)
    match=[x for x in ledger if x['week']==10 and x['fantasyTeam']=='got' and x['fantasyRole']=='starter' and A.norm(x['playerName'])=='drakemaye' and x['gameId']=='2026_10_NE_DET']
    review=[x for x in leads if x['week']==10 and x['team']=='got' and A.norm(x['player'])=='drakemaye' and x['gameId']=='2026_10_NE_DET']
    return dict(applicable=True,passed=len(match)==1,playLedgerRecovered=len(match)==1,screeningLeadFound=bool(review),sourceEvidence=[x['injurySources'] for x in match],reference='https://fantasy-www.nfl.com/news/patriots-drake-maye-ankle-injury-lions',notes='Known independently reported case; reference never inserts an event. Low snaps/news leads alone do not pass regression.')

def self_test():
    aliases={'drakemaye':{1},'dmaye':{1},'nedmaye':{1},'aidanhutchinson':{2},'ahutchinson':{2},'detahutchinson':{2},'jsmith':{3,4},'alexjones':{5}}
    assert enhanced_match('NE-10-D.Maye and DET-97-A.Hutchinson were injured during the play.',aliases)=={1,2}
    assert enhanced_match('Drake Maye and Aidan Hutchinson both suffered injuries on the same play.',aliases)=={1,2}
    # Two consecutive subject clauses, as seen in the public Week 10 gamebook.
    assert enhanced_match('Sack. DET-A.Hutchinson was injured during the play. NE-D.Maye was injured during the play.',aliases)=={1,2}
    assert enhanced_exit('Injury Update: NE-D.Maye return is Questionable.',aliases)==[(1,'questionable')]
    assert enhanced_exit('Injury Update: NE-D.Maye is Out of the game.',aliases)==[(1,'out')]
    assert enhanced_match('D.Maye was sacked by A.Hutchinson. NE-10-D.Maye was injured during the play.',aliases)=={1}
    assert enhanced_match('Drake Maye was injured during the play. Aidan Hutchinson was injured during the play.',aliases)=={1,2}
    assert not enhanced_match('J.Smith was injured.',aliases)
    assert not enhanced_match('Drake Maye was injured before kickoff.',aliases)
    assert not enhanced_match('Drake Maye was not injured.',aliases)
    assert not enhanced_match('D.Maye was sacked by A.Hutchinson. Injury timeout.',aliases)
    assert enhanced_match('Drake Maye and J.Smith were injured on the play.',aliases)=={1}
    events=co.defaultdict(list);cnt=C();f={(10,1):{},(10,2):{}}
    enhanced_scan('espn','2026_10_NE_DET',1,'9:43','NE-10-D.Maye and DET-97-A.Hutchinson were injured during the play.','p',aliases,f,10,events,cnt)
    assert set(events)=={('2026_10_NE_DET',1),('2026_10_NE_DET',2)} and cnt['multi_subject_rows']==1
    enhanced_scan('espn','g',1,'15:00','D.Maye was injured.','p',aliases,f,10,events,cnt);assert ('g',1) not in events
    assert not regression([],[],2026,12)['passed'] and regression([],[],2026,9)['passed']
    assert regression([dict(week=10,fantasyTeam='got',fantasyRole='starter',playerName='Drake Maye',gameId='2026_10_NE_DET',injurySources=['espn'])],[],2026,12)['passed']
    # Source coverage and low-snap/news lead test, using synthetic rows and article metadata.
    cap=Capture();cap.tables={'players':[dict(espn_id='1',gsis_id='x')], 'schedules':[dict(season='2026',week='10',game_type='REG',game_id='2026_10_NE_DET',home_team='DET',away_team='NE',espn='123',home_score='35',away_score='10',gameday='2026-11-15')], 'weekly_rosters':[dict(season='2026',week=str(w),team='NE',gsis_id='x',espn_id='1',pfr_id='m',full_name='Drake Maye') for w in (7,8,9,10)], 'snap_counts':[dict(season='2026',week=str(w),pfr_player_id='m',offense_snaps=str(n)) for w,n in ((7,60),(8,61),(9,59),(10,10))]}
    cap.articles={123:[dict(headline='Drake Maye suffered an ankle injury on the opening drive.',published='2026-11-15T14:00:00Z')]}
    bundle={'rosters':[dict(week=10,team='got',entries=[dict(playerId=1,playerName='Drake Maye',role='starter',slot=0)])]}
    leads,stats=screen(bundle,[],cap,2026,10)
    assert len(leads)==1 and leads[0]['lowSnapReview'] and leads[0]['eventArticleReview'] and not leads[0]['gradeEligible'] and stats['newReviewLeads']==1
    assert not regression([],leads,2026,10)['passed']
    cap.articles[123][0]['published']='2026-11-14T14:00:00Z';leads,_=screen(bundle,[],cap,2026,10);assert not leads[0]['eventArticleReview']
    # Re-run complete synthetic historical reconstruction using the enhanced scanner.
    with patch.object(B,'scan_text',enhanced_scan),patch.object(A,'game_aliases',enhanced_aliases):B.self_test()
    # No event may be inserted by the regression reference or by low snaps alone.
    print('PASS: multi-subject, jersey prefix, separate clauses, ambiguity, pregame rejection, timing and mandatory Maye regression gate.')

def main():
    R=load('front-office-reconstruct');collector=R.load('espn-collector');audit=R.load('front-office-audit');base=json.loads((ROOT/'data/season-2026.json').read_text());bundle,_=R.reconstruct(collector,audit,base)
    settings=D.obj(collector.fetch(['mSettings']).get('settings'));A.emit('LOCK_RULE_AUDIT',D.lock_report(settings))
    ledger,rep,leads,stats=reconstruct(bundle,base['season'],base['completedWeek']);A.emit('INJURY_RECONSTRUCTION_REPORT',rep)
    rows,report=D.classify(ledger,rep,base,bundle,settings)
    for row in rows:A.emit('LOCKED_IN_REVIEW_ROW',row)
    for row in leads:A.emit('COMPLETENESS_REVIEW_LEAD',row)
    gate=regression(ledger,leads,base['season'],base['completedWeek']);A.emit('MAYE_REGRESSION',gate)
    A.emit('INJURY_COMPLETENESS_REPORT',dict(**stats,classification=report,regressionPassed=gate['passed'],gradingEnabled=False))
    if not rep['allGameSourcesCovered'] or not gate['passed']:sys.exit('FAIL: full coverage or known injury regression not satisfied; investigate before grading.')
    print('PASS: injury completeness screening and known-case regression; no grades or site data changed.')
if __name__=='__main__':
    if sys.argv[1:]==['--self-test']:self_test()
    elif not sys.argv[1:]:
        try:main()
        except Exception as exc:sys.exit('FAIL: injury completeness validation error ('+type(exc).__name__+'); no private details logged.')
    else:sys.exit('Usage: front-office-injury-completeness.py [--self-test]')

