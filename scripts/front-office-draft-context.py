"""Add sourced draft context to a graded public snapshot. All grading inputs are read only."""
from collections import Counter, defaultdict
from datetime import datetime, timezone
import json
from pathlib import Path

SLOTS = {0:'QB', 2:'RB', 4:'WR', 6:'TE', 17:'K'}
MEDICAL = {'IR', 'Reserve/PUP', 'Out'}


def draft_date(settings):
    timestamp = settings.get('draftSettings', {}).get('date')
    if type(timestamp) in (int, float) and 0 < timestamp < 4000000000000:
        return datetime.fromtimestamp(timestamp / 1000, timezone.utc).date().isoformat()
    return None


def availability(ball, week, pid, previous):
    teams = ball.teams[week, pid]
    club = next(iter(teams)) if len(teams) == 1 else None
    # Weekly NFL rosters may omit the player on a bye. Require the same club
    # on the following observed week before assigning a missing row to it.
    if not teams and previous and ball.teams[week + 1, pid] == {previous} and not ball.schedule[week, previous]:
        return 'Bye', previous
    if not club:
        return 'Unverified', None
    games = ball.schedule[week, club]
    if not games:
        return 'Bye', club
    if len(games) != 1:
        return 'Unverified', club
    if (week, pid) in ball.played:
        return 'Played', club
    codes = ball.roster_codes[week, pid, club]
    if codes == {('RES','R04')}:
        return 'Reserve/PUP', club
    if codes and codes <= {('RES','R01'),('RES','R48')}:
        return 'IR', club
    if ball.medical_reports[week, pid, club] == {True}:
        return 'Out', club
    return 'Unverified', club


def pick_context(row, pid, team, done, ball, roster, ownership, ref, date, league_rank, exits, scoring_games):
    months = ref.get('preseasonNotes', {}).get(row['name'], [])
    notes = [n for n in months if not date or n['date'] <= date]
    ctx = dict(leagueRank=league_rank, marketRank=ref.get('ranks', {}).get(row['name']),
               preseasonNote=notes[-1] if notes else None, missed=[], byes=[], benchPlayed=[], unverified=[])
    if row['position'] == 'D/ST' or pid < 0:
        return ctx
    carry = False
    previous = None
    for w in range(1, done + 1):
        assignment = ownership.get((w, team, pid))
        held = assignment is not None and assignment[1] == (team, pid, 0, None)
        if not held and not carry:
            break
        status, club = availability(ball, w, pid, previous)
        if status in MEDICAL and (w,pid) in scoring_games:
            status = 'Unverified'
        if not held and (assignment or club != previous):
            break
        if status in MEDICAL:
            ctx['missed'].append(dict(week=w, evidence=status, held=held))
            carry = True
        elif status == 'Bye':
            ctx['byes'].append(w)
        else:
            if not held:
                break
            if status == 'Played' and roster[w, team, pid]['role'] in ('bench','ir'):
                ctx['benchPlayed'].append(w)
            if status == 'Unverified':
                ctx['unverified'].append(w)
            carry = (w, row['name']) in exits
        previous = club
    update = ref.get('seasonNotes', {}).get(row['name'])
    if update and update['week'] <= done and ctx['missed']:
        ctx['seasonNote'] = update
    return ctx


def apply(public, bundle, ball, settings, analytics):
    path = Path(__file__).with_name(f"draft-reference-{public['season']}.json")
    ref = json.loads(path.read_text()) if path.exists() else {}
    date = draft_date(settings)
    ids = {(p['team'],p['pick']):p['playerId'] for p in bundle['draft']}
    ownership, _ = analytics.attribution(bundle)
    scores, _, _ = analytics.resolve_scores(bundle)
    roster = {(r['week'],r['team'],e['playerId']):e for r in bundle['rosters'] for e in r['entries']}
    starters = defaultdict(list)
    for (week,team,pid),entry in roster.items():
        if entry['role'] != 'starter':
            continue
        positions = {SLOTS[s] for s in entry['eligibleSlots'] if s in SLOTS}
        pos = SLOTS.get(entry['slot']) or (next(iter(positions)) if len(positions)==1 else None)
        if pos:
            points, origin = scores[week,team,pid]
            starters[team,week,pos].append(dict(name=entry['playerName'], source=ownership[week,team,pid][0],
                points=points, provisional=origin=='pool_zero_provisional'))
    scoring_games = {(w,pid) for (w,_,pid),(val,origin) in scores.items() if val is not None and val != 0 and origin=='weekly_stat'}
    counts = Counter()
    league_ranks = {}
    picks = sorted((p['pick'],p['position']) for t in public['teams'].values() for p in t['draft'])
    for pick, pos in picks:
        counts[pos] += 1
        league_ranks[pick] = counts[pos] if pos else None
    for team, detail in public['teams'].items():
        exits = {(w['week'],s['name']) for w in detail['weeks'] for s in w.get('verifiedExit',{}).get('starters',[])}
        groups = defaultdict(list)
        rooms = Counter(p['position'] for p in detail['draft'])
        for pick in detail['draft']:
            pid = ids[team,pick['pick']]
            ctx = pick_context(pick,pid,team,public['completedWeek'],ball,roster,ownership,ref,date,
                               league_ranks[pick['pick']],exits,scoring_games)
            pick['availability'] = ctx
            for miss in ctx['missed']:
                if pick['position']:
                    groups[miss['week'],pick['position']].append((pick['name'],miss['held']))
        detail['draftAbsences'] = [
            dict(week=w, position=pos, missing=[name for name,_ in players],
                 entireDraftedRoom=len(players)>=2 and len(players)==rooms[pos],
                 starters=starters[team,w,pos])
            for (w,pos),players in sorted(groups.items())]
    public['draftReference'] = dict(date=ref.get('boardDate'), source=ref.get('source'), leagueDraftDate=date)
    validate(public)
    return public


def validate(public):
    """Check the published explanations against the actual graded snapshot before replacing it."""
    for team in public['teams'].values():
        picks = team['draft']
        for pick in picks:
            ctx = pick['availability']
            missed = {m['week'] for m in ctx['missed']}
            assert len(missed) == len(ctx['missed'])
            assert missed.isdisjoint(ctx['byes'] + ctx['benchPlayed'] + ctx['unverified'])
            assert all(1 <= w <= public['completedWeek'] for w in missed)
            assert sum(m['held'] for m in ctx['missed']) <= pick['originalStintWeeks']
        rooms = team['draftAbsences']
        assert len({(r['week'],r['position']) for r in rooms}) == len(rooms)
        for r in rooms:
            names = {p['name'] for p in picks if p['position']==r['position'] and
                     any(m['week']==r['week'] for m in p['availability']['missed'])}
            assert names == set(r['missing'])
    if public['season']==2026 and public['completedWeek']>=12:
        picks = {p['name']:p for p in public['teams']['wod']['draft']}
        hurts = picks['Jalen Hurts']['availability']
        actual = [(r['week'],r['held']) for r in hurts['missed'] if r['week']<=12]
        assert actual == [(6,True),(7,False),(8,False),(9,False),(11,False),(12,False)]
        assert hurts['marketRank']==6 and 10 in hurts['byes']
        assert picks['Trevor Lawrence']['availability']['marketRank']==11
