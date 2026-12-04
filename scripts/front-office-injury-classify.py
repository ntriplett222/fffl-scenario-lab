#!/usr/bin/env python3
"""Phase 7C: rule-supported locked starter screening, exit evidence and review links.
Read-only. Never publish raw fantasy records or NFL gamebook contents; no grading.
"""
import collections as co
import concurrent.futures as cf
import datetime as dt
import html.parser
import importlib.util
import json
import math
import re
import sys
import unicodedata
from pathlib import Path
from urllib import request, parse, error

ROOT=Path(__file__).resolve().parents[1]
def load(name):
    spec=importlib.util.spec_from_file_location(name,ROOT/'scripts'/f'{name}.py')
    m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m);return m
B=load('front-office-injury-reconstruct');A=B.A
C=co.Counter
ORIGINAL_STATUS=B.status_subjects
LOCK_DOC='https://support.espn.com/hc/en-us/articles/360055424451-Lineup-and-Roster-Lock-Times'
ENUM_DOC='https://github.com/pseudo-r/Public-ESPN-Fantasy-API/blob/main/docs/settings.md'
LOCK_MODES={'INDIVIDUAL_GAME':'individual_scheduled_game','SCORING_PERIOD':'first_game_of_scoring_period'}
TEAMS=dict(ARI='cardinals',ATL='falcons',BAL='ravens',BUF='bills',CAR='panthers',CHI='bears',CIN='bengals',CLE='browns',DAL='cowboys',DEN='broncos',DET='lions',GB='packers',HOU='texans',IND='colts',JAX='jaguars',KC='chiefs',LAC='chargers',LAR='rams',LV='raiders',MIA='dolphins',MIN='vikings',NE='patriots',NO='saints',NYG='giants',NYJ='jets',PHI='eagles',PIT='steelers',SEA='seahawks',SF='49ers',TB='buccaneers',TEN='titans',WAS='commanders')
SLOTS={0:'QB',2:'RB',4:'WR',6:'TE',16:'D/ST',17:'K',23:'FLEX'}
# Additional explicit, positive exit phrases; no generic "out", no inference from zero touches.
EXIT=re.compile(r"(?P<subject>[A-Za-z][A-Za-z .\-'’]{2,65}?)\s*(?:\([^()\n]{1,48}\))?\s+(?:(?:has been|is|was)\s+)?(?:ruled out for (?:the )?(?:remainder|rest) of (?:the )?game|out (?:for|of) (?:the )?(?:(?:remainder|rest) of (?:the )?)?game|will not return(?: to (?:the )?game)?|won't return(?: to (?:the )?game)?)\b",re.I)
NEG=re.compile(r'\b(?:not|never|might|may|could|if|before|pregame|pre-game|warmup|warm-up|previous game|last week|last game)\b',re.I)
# Avoid passing negative/conditional text through the additional recognizer. The original
# recognizer is used only on sentences without these qualifiers (except "will not return").
def exit_subjects(text,aliases):
    out=set()
    # Periods in abbreviated player names are not sentence separators.
    for part in re.split(r'(?<=[.!?])\s+(?=[A-Z][a-z]+\s)|[;\n]',text or ''):
        guarded=re.sub(r"\bwill not return\b|\bwon't return\b",'explicit exit',part,flags=re.I)
        if NEG.search(guarded):continue
        out.update(ORIGINAL_STATUS(part,aliases))
        for m in EXIT.finditer(part):
            words=m['subject'].split()
            for i in range(len(words)):
                k=A.norm(' '.join(words[i:]))
                if k in aliases:
                    if len(aliases[k])==1:out.add((next(iter(aliases[k])),'out'))
                    break
    return sorted(out)

def obj(x):return x if isinstance(x,dict) else {}
def finite(x):return type(x) in (int,float) and math.isfinite(x)
def need(ok,msg):
    if not ok:raise ValueError(msg)
def safe_name(x):
    # Only public player display names; no control chars, URLs, member information or raw text.
    if not isinstance(x,str) or not 2<=len(x)<=100:return None
    if not all(c.isalpha() or c.isdigit() or c in " .-'’" for c in x):return None
    return x

def lock_report(settings):
    r=obj(settings.get('rosterSettings'));a=obj(settings.get('acquisitionSettings'))
    def mode(v):return v if isinstance(v,str) and v in LOCK_MODES else 'unrecognized_or_missing'
    lineup=mode(r.get('lineupLocktimeType'));roster=mode(r.get('rosterLocktimeType'));tx=a.get('transactionLockingEnabled')
    return dict(lineupLocktimeType=lineup,rosterLocktimeType=roster,transactionLockingEnabled=tx if type(tx) is bool else None,normalManagerLockRule=LOCK_MODES.get(lineup,'unknown'),lockRuleRecognized=lineup in LOCK_MODES,leagueManagerOverridePossible=True,exactHistoricalKickoffSnapshotVerified=False,leagueManagerOverrideHistoryVerified=False,ruleDocumentation=LOCK_DOC,enumDocumentation=ENUM_DOC)

def game_page(gid,season,week):
    m=re.fullmatch(r'(\d{4})_(\d{1,2})_([A-Z]{2,3})_([A-Z]{2,3})',gid or '')
    if not m:return None
    sy,w,away,home=m.groups();away=A.team(away);home=A.team(home)
    if int(sy)!=season or int(w)!=week or away not in TEAMS or home not in TEAMS or home==away:return None
    return f'https://www.nfl.com/games/{TEAMS[away]}-at-{TEAMS[home]}-{season}-reg-{week}?tab=recap'

def official_pdf(url):
    try:
        u=parse.urlparse(url)
        return u.scheme=='https' and u.netloc=='static.www.nfl.com' and not u.query and not u.fragment and bool(re.fullmatch(r'/image/upload/(?:v\d+/)?gamecenter/[a-fA-F0-9-]{20,60}\.pdf',u.path))
    except (ValueError,TypeError):return False
class BookLinks(html.parser.HTMLParser):
    def __init__(self):super().__init__(convert_charrefs=True);self.active=None;self.links=set()
    def handle_starttag(self,tag,attrs):
        if tag=='a':self.active=[dict(attrs).get('href',''),[]]
    def handle_data(self,data):
        if self.active is not None:self.active[1].append(data)
    def handle_endtag(self,tag):
        if tag=='a' and self.active is not None:
            href,parts=self.active;label=' '.join(' '.join(parts).lower().split())
            if 'download game book' in label and official_pdf(href):self.links.add(href)
            self.active=None
class OfficialRedirect(request.HTTPRedirectHandler):
    def redirect_request(self,req,fp,code,msg,headers,newurl):
        u=parse.urlparse(newurl)
        if u.scheme!='https' or u.netloc!='www.nfl.com' or not u.path.startswith('/games/'):
            raise ValueError('unexpected official page redirect')
        return super().redirect_request(req,fp,code,msg,headers,newurl)

def find_book(page):
    if not page:return dict(gameCenterUrl=None,gamebookUrl=None,gamebookLinkStatus='invalid_game_key',gamebookEvidenceVerified=False)
    result=dict(gameCenterUrl=page,gamebookUrl=None,gamebookLinkStatus='unavailable',gamebookEvidenceVerified=False)
    try:
        # No authenticated headers/cookies. Read official game-center HTML only, not PDF content.
        op=request.build_opener(OfficialRedirect());req=request.Request(page,headers={'User-Agent':'FFFL-Injury-Review/1.0','Accept':'text/html'})
        with op.open(req,timeout=15) as resp:
            u=parse.urlparse(resp.geturl());orig=parse.urlparse(page)
            need(u.scheme=='https' and u.netloc=='www.nfl.com' and u.path.rstrip('/')==orig.path.rstrip('/'),'game page mismatch')
            data=resp.read(8*1024*1024+1)
        need(len(data)<=8*1024*1024,'HTML cap');p=BookLinks();p.feed(data.decode('utf-8',errors='replace'))
        if len(p.links)==1:result.update(gamebookUrl=next(iter(p.links)),gamebookLinkStatus='official_labeled_link_found')
        else:result['gamebookLinkStatus']='ambiguous_links' if p.links else 'no_labeled_link_found'
    except (OSError,ValueError,TypeError,AttributeError) as e:result['gamebookLinkStatus']='HTTP_'+str(e.code) if isinstance(e,error.HTTPError) else type(e).__name__
    return result

def matchups(base):
    out={};done=base['completedWeek']
    for w in base['weeks']:
        if not 1<=w['week']<=done:continue
        for g in w['games']:
            need(finite(g['scoreA']) and finite(g['scoreB']),'nonfinal canonical score')
            for side,opp in (('a','b'),('b','a')):
                k=w['week'],g[side];need(k not in out,'duplicate matchup');out[k]=(g['score'+side.upper()],g['score'+opp.upper()])
    return out

def classify(ledger,source_report,base,bundle,settings,lookup=find_book):
    lock=lock_report(settings);season=base['season'];done=base['completedWeek'];games=matchups(base)
    roster={}
    for r in bundle['rosters']:
        for e in r['entries']:
            k=(r['week'],r['team'],e['playerId']);need(k not in roster,'duplicate roster key');roster[k]=e
    starters=[x for x in ledger if x['fantasyRole']=='starter'];pages={x['gameId']:game_page(x['gameId'],season,x['week']) for x in starters}
    with cf.ThreadPoolExecutor(max_workers=3) as pool:
        links=dict(zip(pages,pool.map(lookup,pages.values())))
    rows=[];seen=set()
    for x in sorted(starters,key=lambda x:(x['week'],x['fantasyTeam'],x['playerName'] or '')):
        w=x['week'];tid=x['fantasyTeam'];p=x['playerId'];gid=x['gameId'];key=(gid,p)
        need(key not in seen,'duplicate injury');seen.add(key)
        e=roster.get((w,tid,p));need(e and e['role']=='starter' and e['slot']==x['slot'] and x['lockedStarterCandidate'] is True,'starter mismatch')
        need((w,tid) in games and 1<=w<=done,'matchup missing')
        actual,opp=games[w,tid];inj=[z for z in x['evidence'] if z['kind']=='injury' and B.clock_key(z['quarter'],z['clock'])]
        need(inj,'missing injury timing');first=min(B.clock_key(z['quarter'],z['clock']) for z in inj)
        first_src=sorted({z['source'] for z in inj if B.clock_key(z['quarter'],z['clock'])==first});all_src=sorted({z['source'] for z in inj})
        need(set(all_src)<= {'espn','nflverse'},'unexpected injury source')
        need(first==B.clock_key(x['firstInjuryQuarter'],x['firstInjuryClock']),'injury clock mismatch')
        clock_ok=bool(first_src);rule_supported=lock['lockRuleRecognized'] and clock_ok
        # An exact kickoff roster history and LM override history are not available. Never call
        # this snapshot verification. Single-feed and shared-clock dual-feed both remain candidates.
        lock_class='rule_supported_historical_starter' if rule_supported else 'lock_rule_unverified'
        status=x['returnStatus'];need(status in ('reported_out_after_injury','conflicting_return_evidence','observed_later_ball_involvement','reported_return','return_unknown'),'unknown return class')
        latest=max(B.clock_key(z['quarter'],z['clock']) for z in inj)
        exits=[z for z in x['evidence'] if z['kind']=='out' and B.clock_key(z['quarter'],z['clock']) and B.clock_key(z['quarter'],z['clock'])>latest]
        out=min(exits,key=lambda z:B.clock_key(z['quarter'],z['clock'])) if exits else None
        # Same-game exit is reported, not a proven medical causal connection or confirmed snap cessation.
        exit_class='explicit_exit_report' if status=='reported_out_after_injury' and out else 'conflicting_exit_evidence' if status=='conflicting_return_evidence' else 'later_participation_observed' if status in ('reported_return','observed_later_ball_involvement') else 'exit_unknown'
        q=x['firstInjuryQuarter'];m,s=map(int,x['firstInjuryClock'].split(':'));elapsed=(q-1)*900+900-m*60-s if 1<=q<=4 else None
        player_name=safe_name(x['playerName']);need(player_name and player_name==safe_name(e.get('playerName')),'public player display name unavailable')
        # Only allow canonical app team keys; no ESPN fantasy IDs or member metadata.
        need(isinstance(tid,str) and re.fullmatch(r'[a-zA-Z0-9_-]{1,40}',tid),'invalid team alias')
        row=dict(week=w,team=tid,player=player_name,slot=SLOTS.get(x['slot'],'Other'),gameId=gid,espnGameId=x['espnGameId'],injuryQuarter=q,injuryClock=x['firstInjuryClock'],regulationElapsedSeconds=elapsed,injurySources=all_src,earliestClockSources=first_src,dualFeedClockAgreement=len(first_src)==2,lockClassification=lock_class,exactKickoffStarterVerified=False,managerOverrideHistoryVerified=False,returnClassification=exit_class,exitQuarter=out['quarter'] if out else None,exitClock=out['clock'] if out else None,exitSources=sorted({z['source'] for z in exits}),laterBallInvolvementCount=x['laterBallInvolvementCount'],offenseSnaps=x['offenseSnaps'],actualPlayerPoints=x['actualPoints'],actualTeamPoints=actual,opponentPoints=opp,matchupMargin=round(actual-opp,3),matchupResult='W' if actual>opp else 'L' if actual<opp else 'T',historicalReportStatuses=x['historicalReportStatuses'],pregameRiskVerified=False,subsequentOutWeekCandidates=len(x['laterReportedOut']),**links[gid],gradeEligible=False,estimatedLostPoints=None)
        need(not row['gradeEligible'] and not row['exactKickoffStarterVerified'] and not row['gamebookEvidenceVerified'],'premature grade')
        rows.append(row)
    need(len(rows)==source_report['starterCandidates'],'starter count mismatch')
    team_ids=sorted({r['team'] for r in bundle['rosters']});team_counts={tid:dict(candidates=0,ruleSupported=0,explicitExitReports=0,participationObserved=0,unknownExit=0,conflictingExit=0,lossMatchups=0,gamebookLinks=0) for tid in team_ids}
    for x in rows:
        c=team_counts[x['team']];c['candidates']+=1;c['ruleSupported']+=x['lockClassification']=='rule_supported_historical_starter';c['explicitExitReports']+=x['returnClassification']=='explicit_exit_report';c['participationObserved']+=x['returnClassification']=='later_participation_observed';c['unknownExit']+=x['returnClassification']=='exit_unknown';c['conflictingExit']+=x['returnClassification']=='conflicting_exit_evidence';c['lossMatchups']+=x['matchupResult']=='L';c['gamebookLinks']+=bool(x['gamebookUrl'])
    report=dict(season=season,completedWeek=done,lock=lock,sourceCoverageComplete=source_report['allGameSourcesCovered'],starterCandidates=len(rows),benchCandidates=source_report['roleCounts'].get('bench',0),returnClassifications=dict(C(x['returnClassification'] for x in rows)),ruleSupportedHistoricalStarters=sum(x['lockClassification']=='rule_supported_historical_starter' for x in rows),dualFeedEarliestClockAgreement=sum(x['dualFeedClockAgreement'] for x in rows),gameCenterReviewGames=len(pages),officialBookLinksFound=sum(bool(v['gamebookUrl']) for v in links.values()),officialBookLinkStatuses=dict(C(v['gamebookLinkStatus'] for v in links.values())),officialGamebookEvidenceVerified=0,gradeEligible=0,gradingEnabled=False,teamCounts=team_counts,limitations=['Historical finalized starters plus recognized ESPN rule support an inference, not exact kickoff snapshots. League-manager overrides are possible and not verified.','Dual-feed clock agreement is not independent source corroboration.','No later ball involvement is not evidence of an exit. An explicit exit report is not confirmed lost snaps.','NFL gamebooks are linked for authorized/manual review; PDF contents are not collected or republished.','An injury in a fantasy loss does not establish a lost win. No injury points, grades or luck rankings calculated.','Counts are detected candidates, not proof of injury-free weeks.'])
    return rows,report

def self_test():
    assert lock_report({'rosterSettings':{'lineupLocktimeType':'INDIVIDUAL_GAME'}})['lockRuleRecognized']
    assert lock_report({'rosterSettings':{'lineupLocktimeType':'SCORING_PERIOD'}})['normalManagerLockRule']=='first_game_of_scoring_period'
    assert not lock_report({'rosterSettings':{'lineupLocktimeType':1}})['lockRuleRecognized']
    aliases={'alexjones':{3},'ajones':{3},'jsmith':{1,2}}
    assert exit_subjects('Alex Jones (ankle) is out for the remainder of the game.',aliases)==[(3,'out')]
    assert exit_subjects('Alex Jones will not return.',aliases)==[(3,'out')]
    assert not exit_subjects('Alex Jones may be ruled out for the rest of the game.',aliases)
    assert not exit_subjects('Alex Jones is not out for the game.',aliases)
    assert not exit_subjects('J. Smith is out for the remainder of the game.',aliases)
    assert game_page('2026_12_SEA_SF',2026,12)=='https://www.nfl.com/games/seahawks-at-49ers-2026-reg-12?tab=recap'
    assert game_page('2026_12_SEA_SF',2026,11) is None
    url='https://static.www.nfl.com/image/upload/v123/gamecenter/abdfd959-4feb-11f1-abca-2c54536568a9.pdf'
    p=BookLinks();p.feed(f'<a href="{url}"><span>Download Game Book</span> (PDF)</a><a href="https://bad.test/file.pdf">Download Game Book</a>');assert p.links=={url}
    assert not official_pdf('https://static.www.nfl.com.evil.test/image/upload/gamecenter/abdfd959-4feb-11f1-abca-2c54536568a9.pdf')
    def fake_lookup(page):return dict(gameCenterUrl=page,gamebookUrl=url,gamebookLinkStatus='official_labeled_link_found',gamebookEvidenceVerified=False)
    base=dict(season=2026,completedWeek=1,weeks=[dict(week=1,games=[dict(a='a',b='b',scoreA=99,scoreB=110)])]);bundle=dict(rosters=[dict(week=1,team='a',entries=[dict(playerId=3,playerName='Alex Jones',role='starter',slot=2)]),dict(week=1,team='b',entries=[])])
    def ev(source,kind='injury',clock='5:00'):return dict(source=source,quarter=2,clock=clock,kind=kind,playRef='1')
    x=dict(gameId='2026_01_BUF_KC',espnGameId=123,week=1,playerId=3,playerName='Alex Jones',fantasyTeam='a',fantasyRole='starter',slot=2,firstInjuryQuarter=2,firstInjuryClock='5:00',evidence=[ev('espn'),ev('nflverse'),ev('espn','out','4:00')],returnStatus='reported_out_after_injury',laterBallInvolvementCount=0,offenseSnaps=12,actualPoints=2,historicalReportStatuses=['questionable'],laterReportedOut=[],lockedStarterCandidate=True)
    report=dict(starterCandidates=1,roleCounts={'starter':1},allGameSourcesCovered=True);settings={'rosterSettings':{'lineupLocktimeType':'INDIVIDUAL_GAME'}}
    rows,r=classify([x],report,base,bundle,settings,fake_lookup);y=rows[0]
    assert y['dualFeedClockAgreement'] and y['matchupMargin']==-11 and y['regulationElapsedSeconds']==1500 and y['returnClassification']=='explicit_exit_report' and r['ruleSupportedHistoricalStarters']==1 and not y['gradeEligible'] and not y['gamebookEvidenceVerified']
    x['returnStatus']='conflicting_return_evidence';rows,r=classify([x],report,base,bundle,{},fake_lookup);assert rows[0]['returnClassification']=='conflicting_exit_evidence' and r['ruleSupportedHistoricalStarters']==0
    x['returnStatus']='return_unknown';x['evidence']=[ev('espn')];rows,r=classify([x],report,base,bundle,settings,fake_lookup);assert rows[0]['returnClassification']=='exit_unknown' and not rows[0]['dualFeedClockAgreement']
    # Source failures do not become healthy injury rates or grade eligibility.
    rows,r=classify([],dict(starterCandidates=0,roleCounts={},allGameSourcesCovered=False),base,bundle,settings,fake_lookup);assert not r['sourceCoverageComplete'] and not r['gradingEnabled'] and not rows
    print('PASS: documented lock enums, ambiguous/negative exit rejection, same-clock evidence, matchup reconciliation, official link allowlist, unknown and conflicting exit safeguards, no grading.')

def main():
    R=load('front-office-reconstruct');collector=R.load('espn-collector');audit=R.load('front-office-audit');base=json.loads((ROOT/'data/season-2026.json').read_text());bundle,rep=R.reconstruct(collector,audit,base)
    settings=obj(collector.fetch(['mSettings']).get('settings'));lock=lock_report(settings);A.emit('LOCK_RULE_AUDIT',lock)
    # Reuse the exact 7B collection and evidence-preserving logic, with expanded exit phrase detection.
    B.status_subjects=exit_subjects
    ledger,source_report=B.reconstruct(bundle,base['season'],base['completedWeek'],['rosterSettings.lineupLocktimeType','rosterSettings.rosterLocktimeType','acquisitionSettings.transactionLockingEnabled'])
    A.emit('INJURY_RECONSTRUCTION_REPORT',source_report)
    rows,report=classify(ledger,source_report,base,bundle,settings)
    # Log only derived, reviewable rows (existing public app team aliases/player names and public NFL events).
    # Raw roster/transaction data, player IDs, raw source text and credentials are not emitted.
    for row in rows:A.emit('LOCKED_IN_REVIEW_ROW',row)
    A.emit('LOCKED_IN_CLASSIFICATION_REPORT',report)
    print('PASS: read-only locked-in candidate review complete; no grades or site data changed.')
if __name__=='__main__':
    if sys.argv[1:]==['--self-test']:self_test()
    elif not sys.argv[1:]:
        try:main()
        except Exception as exc:sys.exit('FAIL: locked-in injury classification validation error ('+type(exc).__name__+'); no private details logged.')
    else:sys.exit('Usage: front-office-injury-classify.py [--self-test]')
