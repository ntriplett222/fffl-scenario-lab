#!/usr/bin/env python3
"""Read-only forecast input builder; only sanitized team totals leave memory."""
import importlib.util
import json
import sys
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location('collector', ROOT/'scripts/espn-collector.py')
C = importlib.util.module_from_spec(spec)
spec.loader.exec_module(C)


def build(base, fetch=C.fetch):
    C.require(base['season']==C.SEASON, 'Season mismatch')
    payload=fetch(['mSettings','mTeam','mStandings','mMatchup','mMatchupScore','mRoster'])
    ids=C.map_teams(base,payload['teams'])
    C.verify_schedule(base,payload,ids)
    diffs=C.check_standings(base,payload,ids)
    C.require(not diffs, 'Standings changed; weekly finalization must be reconciled before preview')
    current=payload.get('status',{}).get('currentMatchupPeriod')
    C.require(current==base['completedWeek']+1, 'Current week changed; finalize the previous week first')
    rules=payload.get('settings',{}).get('scheduleSettings',{})
    C.require(rules.get('matchupPeriodCount')==base['regularSeasonWeeks'] and rules.get('playoffTeamCount')==7 and rules.get('playoffSeedingRule')=='TOTAL_POINTS_SCORED', 'ESPN league settings changed or unavailable')
    weeks={}; live={}
    for week in range(current,base['regularSeasonWeeks']+1):
        p=fetch(['mTeam','mRoster','mMatchupScore','mBoxscore','mScoreboard'],week)
        rows=C.inspect_week(base,p,ids,week)
        C.require(len(rows)==12 and len({r[0] for r in rows})==12, f'W{week}: incomplete team coverage')
        teams={}
        for tid,slots,covered,total,has_live,has_proj in rows:
            C.require(0<=slots<=C.STARTER_SLOTS and covered==slots and C.numeric(total) and total>=0, f'W{week}: missing projection data for occupied starters on {tid} ({covered}/{slots})')
            if slots<C.STARTER_SLOTS:
                print(f'W{week} {tid}: {slots}/{C.STARTER_SLOTS} occupied starter slots; {C.STARTER_SLOTS-slots} empty; starter projection {total:.1f}')
            teams[tid]={'starter':round(total,4),'adjusted':round(total,4),'note':'ESPN current starters; no estimated substitutions'}
        weeks[str(week)]={'week':week,'teams':teams}
        if week==current:
            for raw,pair in C.matchup_map(p,ids,week).values():
                for tid,side in pair.items():
                    score=side.get('totalPointsLive'); proj=side.get('totalProjectedPointsLive')
                    live[tid]={'score':score if C.numeric(score) else None,'projected':proj if C.numeric(proj) else None}
    # Detect a week rollover during collection, and avoid mixing incompatible snapshots.
    end=fetch(['mTeam','mStandings'])
    C.require(end.get('status',{}).get('currentMatchupPeriod')==current and not C.check_standings(base,end,ids),'Standings changed during collection; retry after reconciliation')
    return {'collectedAt':datetime.now(timezone.utc).isoformat(),'completedWeek':base['completedWeek'],'projectionWeeks':weeks,'liveDiagnostic':live}


def main():
    C.require(len(sys.argv)==2,'Expected temporary output path')
    base=json.loads((ROOT/'data/season-2026.json').read_text())
    out=Path(sys.argv[1]).resolve()
    C.require(ROOT not in out.parents and out!=ROOT,'Output must be outside repository')
    preview=build(base)
    out.write_text(json.dumps(preview,allow_nan=False)+'\n')
    print('PASS: ESPN projections collected for '+', '.join('W'+k for k in preview['projectionWeeks']))
    print('PASS: historical results, standings, schedule and league settings remain consistent')

if __name__=='__main__':
    try: main()
    except C.CheckError as e: sys.exit('FAIL: '+str(e))
    except Exception: sys.exit('FAIL: Unexpected response/schema or local file error; no raw response logged.')
