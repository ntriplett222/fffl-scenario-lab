#!/usr/bin/env python3
"""Read-only ESPN collector preflight. No raw responses or credentials logged."""
import json, math, os, re, sys
from pathlib import Path
from urllib import request, parse, error

ROOT = Path(__file__).resolve().parents[1]
LEAGUE, SEASON = 682055034, 2026
STARTER_SLOTS = 9  # Verified FFFL lineup capacity, not a minimum occupancy.
class CheckError(Exception): pass
class NoRedirect(request.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs): return None

def require(ok, message):
    if not ok: raise CheckError(message)

def numeric(x): return type(x) in (float, int) and math.isfinite(x)
def norm(x): return re.sub(r'[^a-z0-9]', '', str(x or '').lower())
def equal(a,b): return numeric(a) and numeric(b) and abs(a-b)<0.001

def fetch(views, week=None):
    swid, s2 = os.environ.get('ESPN_SWID'), os.environ.get('ESPN_S2')
    require(swid and s2, 'Required secrets unavailable')
    args = [('view', v) for v in views]
    if week is not None: args.extend([('scoringPeriodId',week),('matchupPeriodId',week)])
    url = f'https://lm-api-reads.fantasy.espn.com/apis/v3/games/ffl/seasons/{SEASON}/segments/0/leagues/{LEAGUE}?'+parse.urlencode(args)
    req = request.Request(url, headers={'Cookie':f'SWID={swid}; espn_s2={s2}','Accept':'application/json','User-Agent':'Mozilla/5.0'})
    try:
        with request.build_opener(NoRedirect()).open(req, timeout=30) as res:
            obj = json.load(res)
    except error.HTTPError as e: raise CheckError(f'ESPN HTTP {e.code}') from None
    except Exception: raise CheckError('ESPN network/JSON failure') from None
    require(isinstance(obj,dict) and str(obj.get('id'))==str(LEAGUE) and str(obj.get('seasonId'))==str(SEASON),'Wrong league or season')
    return obj

def map_teams(base, espn):
    require(len(espn)==len(base['teams'])==12,'Expected 12 teams')
    mapping={}
    for t in espn:
        candidates={norm(t.get('name')), norm(' '.join([str(t.get('location') or ''),str(t.get('nickname') or '')]))}-{''}
        matches=[x['id'] for x in base['teams'] if norm(x['name']) in candidates]
        require(len(matches)==1 and isinstance(t.get('id'),int),'Team name mapping failed or ambiguous; inspect names locally')
        require(t['id'] not in mapping and matches[0] not in mapping.values(),'Duplicate team mapping')
        mapping[t['id']]=matches[0]
    return mapping

def matchup_map(payload, ids, week):
    result={}
    for g in payload.get('schedule',[]):
        if g.get('matchupPeriodId')!=week: continue
        h,a=g.get('home') or {},g.get('away') or {}
        if h.get('teamId') not in ids or a.get('teamId') not in ids: continue
        pair={ids[h['teamId']]:h,ids[a['teamId']]:a}
        key=frozenset(pair)
        require(len(key)==2 and key not in result,'Duplicate/invalid matchup')
        result[key]=(g,pair)
    return result

def verify_schedule(base,payload,ids):
    count=0
    for w in base['weeks']:
        week=w['week']; games=matchup_map(payload,ids,week)
        require(len(games)==6,f'W{week}: expected six matchups, got {len(games)}')
        for g in w['games']:
            key=frozenset([g['a'],g['b']]); require(key in games,f'W{week}: schedule mismatch')
            if week<=base['completedWeek']:
                raw,pair=games[key]
                require(raw.get('winner') in ('HOME','AWAY','TIE'),f'W{week}: ESPN did not mark a historical game final')
                require(equal(g['scoreA'],pair[g['a']].get('totalPoints')) and equal(g['scoreB'],pair[g['b']].get('totalPoints')),f'W{week}: finalized score mismatch for {g["a"]}/{g["b"]}')
                count+=1
    return count

def check_standings(base,payload,ids):
    fields={'wins':'wins','losses':'losses','ties':'ties','pf':'pointsFor','pa':'pointsAgainst'}
    mismatches=[]
    for team in payload['teams']:
        tid=ids[team['id']]; actual=team.get('record',{}).get('overall',{}); known=base['standingsCheck'][tid]
        for k,v in fields.items():
            if not equal(actual.get(v),known[k]): mismatches.append(tid+':'+k)
    return mismatches

def player_projection(entry, week):
    pool=entry.get('playerPoolEntry') or {}; player=pool.get('player') or {}
    stats=player.get('stats') or pool.get('stats') or []
    vals=[s['appliedTotal'] for s in stats if s.get('statSourceId')==1 and s.get('statSplitTypeId')==1 and s.get('scoringPeriodId')==week and numeric(s.get('appliedTotal'))]
    return vals[0] if vals and all(equal(v,vals[0]) for v in vals) else None

def occupied_starters(side, week, tid='team'):
    """A valid roster may omit empty positions. Missing roster data is not empty."""
    label=f'W{week}: {tid}'
    roster=side.get('rosterForCurrentScoringPeriod')
    require(isinstance(roster,dict) and isinstance(roster.get('entries'),list),f'{label}: roster entries unavailable')
    starters=[]; seen=set()
    for entry in roster['entries']:
        require(isinstance(entry,dict) and type(entry.get('lineupSlotId')) is int,f'{label}: malformed roster entry')
        if entry['lineupSlotId'] in (20,21): continue  # Bench and IR are never starters.
        pool=entry.get('playerPoolEntry') or {}; player=pool.get('player') or {}
        # Support explicitly empty placeholder rows as well as omitted empty slots.
        pid=entry.get('playerId',pool.get('id',player.get('id')))
        if type(pid) is int and pid==0 and not player and not pool.get('stats'):
            continue
        if type(pid) is int and pid>0:
            require(pid not in seen,f'{label}: duplicate starter'); seen.add(pid)
        starters.append(entry)
    require(len(starters)<=STARTER_SLOTS,f'{label}: more than {STARTER_SLOTS} occupied starter slots')
    if not starters:
        require(all(not numeric(side.get(k)) or equal(side[k],0) for k in ('totalPointsLive','totalProjectedPointsLive')),f'{label}: empty roster contradicts ESPN team totals')
    return starters

def inspect_week(base,payload,ids,week):
    games=matchup_map(payload,ids,week)
    expected=next(w for w in base['weeks'] if w['week']==week)
    require(len(games)==6 and all(frozenset([g['a'],g['b']]) in games for g in expected['games']),f'W{week}: requested-week matchups unavailable')
    rows=[]
    for _,pair in games.values():
        for tid,side in pair.items():
            starters=occupied_starters(side,week,tid)
            vals=[player_projection(e,week) for e in starters]
            covered=sum(v is not None for v in vals)
            rows.append((tid,len(starters),covered,sum(vals) if covered==len(vals) else None, numeric(side.get('totalPointsLive')),numeric(side.get('totalProjectedPointsLive'))))
    return sorted(rows)

def main():
    base=json.loads((ROOT/'data/season-2026.json').read_text())
    require(base['season']==SEASON,'Canonical season mismatch')
    payload=fetch(['mSettings','mTeam','mStandings','mMatchup','mMatchupScore','mRoster'])
    ids=map_teams(base,payload['teams']); print('PASS: 12 unique team mappings')
    for espn_id,tid in sorted(ids.items()): print(f'  {tid}: ESPN team {espn_id}')
    count=verify_schedule(base,payload,ids)
    print(f'PASS: {count} finalized games ({count*2} scores) match; full regular-season schedule verified')
    current=payload.get('status',{}).get('currentMatchupPeriod'); print('ESPN current matchup period:',current if isinstance(current,int) else 'unavailable')
    diffs=check_standings(base,payload,ids)
    if diffs: print('REVIEW: Standings differ from canonical baseline:',', '.join(diffs))
    else: print('PASS: All 12 standings match canonical W'+str(base['completedWeek']))
    schedule=payload.get('settings',{}).get('scheduleSettings',{})
    for k in ('matchupPeriodCount','playoffTeamCount','playoffMatchupPeriodLength','playoffSeedingRule','playoffSeedingRuleBy'):
        v=schedule.get(k)
        if type(v) is int or isinstance(v,str) and re.fullmatch(r'[A-Z_]{1,50}',v): print(f'Setting {k}: {v}')
    odds=sum(numeric(t.get('playoffPercentage')) for t in payload['teams'])
    print(f'ESPN playoffPercentage field: {odds}/12 teams (units not yet verified)')
    for week in range(base['completedWeek']+1,base['regularSeasonWeeks']+1):
        print(f'\nW{week} field coverage (diagnostic only; no scores published):')
        try:
            p=fetch(['mTeam','mRoster','mMatchupScore','mBoxscore','mScoreboard'],week)
            rows=inspect_week(base,p,ids,week)
            for tid,slots,covered,total,live,proj in rows:
                print(f'  {tid}: starters {slots}/{STARTER_SLOTS}, empty {STARTER_SLOTS-slots}, projections {covered}/{slots}; current score field {live}; live projected field {proj}')
            print(f'W{week}: {sum(n==c for _,n,c,*_ in rows)}/12 teams with full starter projection coverage')
        except CheckError as e:
            print(f'REVIEW W{week}: {e}')
    print('\nDry run complete. No files changed. No raw response or player details logged.')
    if diffs: raise CheckError('Standings need reconciliation before publication')

if __name__=='__main__':
    try: main()
    except CheckError as e: sys.exit('FAIL: '+str(e))
    except Exception: sys.exit('FAIL: Unexpected response/schema or local file error; no raw response logged.')
