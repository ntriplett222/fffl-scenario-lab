#!/usr/bin/env python3
"""FFFL Phase 7D. Read-only injury impact scenarios for finalized regular-season weeks."""
from collections import Counter, defaultdict
import importlib.util
import json
from pathlib import Path
from statistics import median
import sys
from urllib.parse import urlsplit

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent


def module(name):
    spec = importlib.util.spec_from_file_location(name, HERE / (name + '.py'))
    result = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(result)
    return result


C = module('front-office-injury-completeness')
F = module('front-office-analytics')
R = module('front-office-reconstruct')
A, D = C.A, C.D
TERMINAL = {'out', 'returned_then_out'}
# Reviewed final game-day availability, scoped to a specific NFL game and player.
REVIEWED_ABSENCES = {
    ('2026_12_NE_LAC', 'drakemaye'): ('inactive_list',
        'https://www.patriots.com/news/week-12-inactives-patriots-at-chargers'),
    ('2026_12_NE_LAC', 'ajbrown'): ('injured_reserve',
        'https://www.patriots.com/news/patriots-make-a-series-of-roster-moves-x2318'),
}


class AuditError(Exception):
    """Safe diagnostic authored here, with no ESPN response data."""


def check(condition, message):
    if not condition:
        raise AuditError(message)


def unique(values):
    return next(iter(values)) if len(values) == 1 else None


def reviews_for(season, completed):
    path = HERE / f'injury-reviews-{season}.json'
    records = json.loads(path.read_text()) if path.exists() else []
    reviews = {}
    for item in records:
        year, week, away, home = item['game'].split('_')
        check(int(year) == season and D.game_page(item['game'], season, int(week)),
              'invalid reviewed game')
        if int(week) > completed:
            continue
        check(item['status'] in TERMINAL | {'returned', 'unresolved', 'usage'}, 'invalid reviewed status')
        url = urlsplit(item['source'])
        if item['clock'] is not None:
            check(C.B.clock_key(item['quarter'], item['clock']) and
                  D.official_pdf(item['source'].split('#')[0]) and url.fragment.startswith('page=') and
                  url.fragment[5:].isdigit(), 'invalid timed gamebook citation')
        else:
            check(url.scheme == 'https' and url.netloc in {'www.nfl.com', 'www.si.com', 'www.chicagobears.com'}
                  and (item['status'] == 'usage' or item['quarter'] in (1, 2, 3, 4)),
                  'invalid supplemental report')
        key = item['game'], A.norm(item['player'])
        check(key not in reviews, 'duplicate review')
        reviews[key] = item
    return reviews


class Football:
    """Unique weekly player, team, game and usage joins from the same 7C.1 downloads."""

    def __init__(self, tables, season, completed):
        reverse = {gsis: pid for pid, gsis in A.identity_index(tables['players']).items()}
        self.schedule = defaultdict(set)
        self.teams = defaultdict(set)
        self.snaps = defaultdict(set)
        self.designations = defaultdict(set)
        self.roster_codes = defaultdict(set)
        self.played = set()
        self.medical_reports = defaultdict(set)
        pfr = defaultdict(set)
        for row in tables['schedules']:
            if (not A.in_scope(row, season, completed, 'game_type') or
                    not A.clean(row.get('home_score')) or not A.clean(row.get('away_score'))):
                continue
            for side in ('away_team', 'home_team'):
                self.schedule[int(row['week']), A.team(row[side])].add(row['game_id'])
        for row in tables['weekly_rosters']:
            if not A.in_scope(row, season, completed):
                continue
            pid = A.integer(row.get('espn_id'))
            cross = reverse.get(A.clean(row.get('gsis_id')))
            if pid and cross and pid != cross:
                continue
            pid = pid or cross
            team = A.team(row.get('team'))
            if pid and team:
                self.roster_codes[int(row['week']), pid, team].add((row.get('status'), row.get('status_description_abbr')))
                self.teams[int(row['week']), pid].add(team)
                if A.clean(row.get('pfr_id')):
                    pfr[A.clean(row['pfr_id'])].add(pid)
        for row in tables['snap_counts']:
            if not A.in_scope(row, season, completed, 'game_type' if 'game_type' in row else None):
                continue
            pid = unique(pfr[A.clean(row.get('pfr_player_id') or row.get('pfr_id'))])
            week, n = int(row['week']), A.integer(row['offense_snaps'])
            team = unique(self.teams[week, pid])
            if not team or n is None or n < 0:
                continue
            gid = unique(self.schedule[week, team])
            if not gid or (A.clean(row.get('game_id')) and row['game_id'] != gid):
                continue
            if A.clean(row.get('team')) and A.team(row['team']) != team:
                continue
            self.snaps[week, pid].add(n)
            if any((A.integer(row.get(field)) or 0) > 0 for field in ('offense_snaps','defense_snaps','st_snaps')):
                self.played.add((week, pid))
        for row in tables['injuries']:
            if A.in_scope(row, season, completed, 'game_type' if 'game_type' in row else None):
                pid = reverse.get(A.clean(row.get('gsis_id')))
                status = A.clean(row.get('report_status')).lower()
                if pid and status:
                    reason = A.clean(row.get('report_primary_injury')).lower()
                    out_medical = status == 'out' and bool(reason) and not any(
                        token in reason for token in ('not injury', 'personal', 'resting', 'suspension'))
                    self.medical_reports[int(row['week']), pid, A.team(row.get('team'))].add(out_medical)
                    self.designations[int(row['week']), pid].add(status)

    def game(self, week, pid):
        return unique(self.schedule[week, unique(self.teams[week, pid])])


class League:
    def __init__(self, bundle):
        self.rosters = {(r['week'], r['team']): r for r in bundle['rosters']}
        self.entries = {}
        self.by_name = defaultdict(list)
        self.exact = {}
        self.scores, _, _ = F.resolve_scores(bundle)
        for (week, team), roster in self.rosters.items():
            for e in roster['entries']:
                pid = e['playerId']
                self.entries[week, team, pid] = e
                self.by_name[week, team, A.norm(e['playerName'])].append(e)
        for stat in bundle['performance']:
            if F.num(stat['actual']):
                key = stat['week'], stat['playerId']
                check(key not in self.exact, 'multiple fantasy owners for one player-week')
                self.exact[key] = stat['actual']


def assemble(ledger, leads, reviews, league, football, lock_ok):
    """Source records annotate only a uniquely matched live starter/game."""
    events = {}
    used = set()
    for event in ledger:
        if event['fantasyRole'] != 'starter':
            continue
        key = event['gameId'], A.norm(event['playerName'])
        check(key not in events, 'ambiguous starter identity')
        events[key] = (event['week'], event['fantasyTeam'], event['playerId'],
                       event['firstInjuryQuarter'], event['firstInjuryClock'], event)
    for lead in leads:
        key = lead['gameId'], A.norm(lead['player'])
        if key in events:
            continue
        match = unique(league.by_name[lead['week'], lead['team'], key[1]])
        check(match and match['role'] == 'starter', 'unmatched low-snap starter')
        events[key] = (lead['week'], lead['team'], match['playerId'], None, None, None)
    result = []
    for key, (week, team, pid, q, clock, event) in sorted(events.items()):
        gid, name = key
        entry = league.entries[week, team, pid]
        check(entry['role'] == 'starter' and football.game(week, pid) == gid, 'starter/game identity changed')
        review = reviews.get(key)
        status = 'unreviewed' if event else 'screen_only'
        source = None
        if review:
            used.add(key)
            source = review['source']
            if review['clock'] is not None:
                check(event and (q, clock) == (review['quarter'], review['clock']),
                      'reviewed injury play or clock changed')
            elif q and review['quarter'] and q != review['quarter']:
                raise AuditError('report and live injury quarter conflict')
            q = q or review['quarter']
            status = review['status']
            if event:
                returned = event['returnStatus'] in ('reported_return', 'observed_later_ball_involvement')
                if (event['returnStatus'] == 'conflicting_return_evidence' or
                    (status == 'out' and returned) or
                    (status == 'returned' and event['returnStatus'] == 'reported_out_after_injury') or
                    status == 'usage'):
                    status = 'conflicting'
        result.append(dict(week=week, team=team, pid=pid, player=entry['playerName'], slot=entry['slot'],
                           game=gid, quarter=q, clock=clock, status=status, source=source,
                           sourceType='timed_play' if event else 'screen_lead',
                           snaps=unique(football.snaps[week, pid]), actual=league.exact.get((week, pid)),
                           reportedDesignations=sorted(football.designations[week, pid] &
                               {'out', 'questionable', 'doubtful', 'probable'}),
                           decisionTimeRiskVerified=False,
                           locked=bool(lock_ok and status in TERMINAL and q)))
    check(used == set(reviews), 'a previously reviewed starter or screening lead was not recovered')
    return result


def quantile(values, fraction):
    sorted_values = sorted(values)
    pos = fraction * (len(sorted_values) - 1)
    start = int(pos)
    end = min(start + 1, len(sorted_values) - 1)
    return sorted_values[start] + (pos - start) * (sorted_values[end] - sorted_values[start])


def impact(e, league, football, excluded):
    """Comparable workload is a proxy for health. Use only earlier exact-score weeks."""
    w, pid = e['week'], e['pid']
    team = unique(football.teams[w, pid])
    prior = []
    for past in range(max(1, w - 8), w):
        n = unique(football.snaps[past, pid])
        score = league.exact.get((past, pid))
        if (team and unique(football.teams[past, pid]) == team and football.game(past, pid)
                and n and F.num(score) and (past, pid) not in excluded
                and not football.designations[past, pid] & {'probable', 'questionable', 'doubtful', 'out'}):
            prior.append((past, n, score))
    typical = median(s[1] for s in prior) if prior else None
    sample = [s for s in prior if s[1] >= .70 * typical][-5:]
    result = dict(baselineWeeks=[s[0] for s in sample], usualSnaps=None, usualPoints=None,
                  snapShortfall=None, missedPoints=None)
    if len(sample) >= 3:
        result['usualSnaps'] = median(s[1] for s in sample)
        result['usualPoints'] = median(s[2] for s in sample)
        if e['snaps'] is not None:
            result['snapShortfall'] = max(0, result['usualSnaps'] - e['snaps'])
    if not e['locked'] or e['status'] != 'out':
        return dict(result, modelStatus='no_single_verified_terminal_exit')
    if (len(sample) < 3 or e['snaps'] is None or not F.num(e['actual'])
            or e['quarter'] not in (1, 2, 3, 4)):
        return dict(result, modelStatus='insufficient_comparable_data')
    q, clk = e['quarter'], e['clock']
    if clk:
        minutes, seconds = map(int, clk.split(':'))
        remaining = [(900 * (4 - q) + 60 * minutes + seconds) / 3600] * 3
    else:
        remaining = [(4 - q + offset) / 4 for offset in (0, .5, 1)]
    result['regulationRemainingPctRange'] = [round(100 * remaining[i], 1) for i in (0, 2)]
    # Bound missing workload by remaining regulation time. Quarter-only reports use
    # both boundaries. These are sensitivity scenarios, not confidence intervals.
    scenarios = [[], [], []]
    for _, snaps, points in sample:
        values = [min(max(0, snaps - e['snaps']), snaps * frac) * points / snaps for frac in remaining]
        for column, value in zip(scenarios, (min(values), values[1], max(values))):
            column.append(value)
    result['missedPoints'] = [round(quantile(col, p), 2) for col, p in zip(scenarios, (.25, .5, .75))]
    return dict(result, modelStatus='workload_scenario')


def lineup(roster, scores, frozen, slot_counts):
    active = [e for e in roster['entries'] if e['role'] in ('starter', 'bench')]
    values = {e['playerId']: scores[e['playerId']][0] for e in active}
    withheld = dict(actual=roster['officialPoints'], unrestricted=None, constrained=None, efficiency=None)
    starters = [e for e in active if e['role'] == 'starter']
    if (not all(F.num(v) for v in values.values()) or
            Counter(e['slot'] for e in starters) != slot_counts or
            not F.near(sum(values[e['playerId']] for e in starters), roster['officialPoints'])):
        return dict(withheld, reason='incomplete_lineup_or_scores')
    full = F.optimal(active, values, slot_counts)
    left = slot_counts.copy()
    locked_points = 0
    check(frozen <= {e['playerId'] for e in starters}, 'frozen player outside starting lineup')
    for e in starters:
        if e['playerId'] in frozen:
            left[e['slot']] -= 1
            locked_points += values[e['playerId']]
    best = F.optimal([e for e in active if e['playerId'] not in frozen], values, left)
    check(full and best, 'legal lineup missing')
    constrained = round(best['points'] + locked_points, 3)
    actual = roster['officialPoints']
    check(actual <= constrained + .01 and constrained <= full['points'] + .01, 'lineup bounds failed')
    return dict(actual=actual, unrestricted=full['points'], constrained=constrained,
                hindsightGapRemoved=round(full['points'] - constrained, 3),
                remainingGap=round(constrained - actual, 3),
                efficiency=round(100 * actual / constrained, 2) if constrained > 0 else None,
                provisionalActiveScores=sum(scores[e['playerId']][1] == 'pool_zero_provisional' for e in active))


def replacements(e, league, football, completed):
    """Follow the same fantasy owner through subsequent scheduled games and byes."""
    if not e['locked']:
        return [], 'not_applicable'
    w, team, pid, slot = e['week'], e['team'], e['pid'], e['slot']
    original = league.rosters[w, team]['entries']
    initial_starters = {p['playerId'] for p in original if p['role'] == 'starter'}
    same_slot = {p['playerId'] for p in original if p['role'] == 'starter' and p['slot'] == slot}
    nfl_team = unique(football.teams[w, pid])
    records = []
    for following in range(w + 1, completed + 1):
        entry = league.entries.get((following, team, pid))
        if not entry:
            return records, 'ownership_ended'
        teams = football.teams[following, pid]
        if not nfl_team or (teams and teams != {nfl_team}):
            return records, 'nfl_team_unresolved_or_changed'
        scheduled = football.schedule[following, nfl_team]
        if not scheduled:  # A team bye can have no weekly NFL player-roster row.
            continue
        if len(scheduled) != 1:
            return records, 'ambiguous_game'
        proof = REVIEWED_ABSENCES.get((unique(scheduled), A.norm(e['player'])))
        if not teams and not proof:
            return records, 'nfl_team_unresolved_or_changed'
        if proof and A.norm(entry['playerName']) != A.norm(e['player']):
            return records, 'player_identity_conflict'
        if len(football.snaps[following, pid]) > 1:
            return records, 'conflicting_snap_evidence'
        snap = unique(football.snaps[following, pid])
        if snap is not None and snap > 0:
            if proof:
                return records, 'official_absence_conflicts_with_snaps'
            return records, 'offensive_participation_resumed'
        reported_out = football.designations[following, pid] == {'out'}
        if not reported_out and not proof:
            return records, 'subsequent_absence_unverified'
        row = dict(injuryWeek=w, week=following, team=team, player=e['player'],
                   reportedOut=reported_out, offensiveSnaps=snap, causeVerified=False,
                   absenceEvidence=proof[0] if proof else 'out_designation',
                   absenceSource=proof[1] if proof else None, _injuredId=pid, _slot=slot)
        current = league.rosters[following, team]['entries']
        occupants = [p for p in current if p['role'] == 'starter' and p['slot'] == slot]
        current_ids = {p['playerId'] for p in occupants}
        new = current_ids - same_slot
        row['slotOccupants'] = [p['playerName'] for p in occupants]
        if pid in current_ids:
            row['assignment'] = 'injured_player_still_started'
        elif len(new) == 1 and same_slot - current_ids == {pid}:
            alternate = next(p for p in occupants if p['playerId'] in new)
            aid = alternate['playerId']
            score, provenance = league.scores[following, team, aid]
            # A rearranged incumbent is a slot occupant, not an identified new starter.
            row.update(assignment='slot_rearrangement' if aid in initial_starters else 'unique_new_starter_in_slot',
                       occupant=alternate['playerName'], actualPoints=score, scoreSource=provenance,
                       _occupantId=aid)
            if aid not in initial_starters and F.num(score):
                if F.num(e.get('usualPoints')):
                    row['pointsAboveInjuredPlayerUsual'] = round(score - e['usualPoints'], 2)
                eligible = [league.scores[following, team, p['playerId']] for p in current
                            if p['role'] == 'bench' and p['playerId'] != pid and slot in p['eligibleSlots']]
                if eligible and all(F.num(value) for value, _ in eligible):
                    best = max(value for value, _ in eligible)
                    row.update(bestEligibleBenchPoints=best, pointsAboveBestBench=round(score-best, 2),
                               benchIncludesProvisionalZero=any(s == 'pool_zero_provisional' for _, s in eligible))
        else:
            row['assignment'] = 'ambiguous_slot_changes'
        records.append(row)
    return records, 'through_last_final_week'


def replacement_starts(follow, league):
    """Count one observed start per team, week and player across overlapping injuries."""
    groups = defaultdict(list)
    for row in follow:
        if '_occupantId' in row:
            groups[row['team'], row['week'], row['_occupantId']].append(row)
    starts = []
    for (team, week, pid), links in sorted(groups.items()):
        first = links[0]
        slot = first['_slot']
        check(all(r['_slot'] == slot for r in links), 'one player assigned to multiple actual slots')
        pts, provenance = league.scores[week, team, pid]
        shared = len(links) > 1
        kind = 'shared_replacement_start' if shared else first['assignment']
        row = dict(team=team, week=week, slot=slot, occupant=first['occupant'], actualPoints=pts,
                   scoreSource=provenance, assignment=kind,
                   linkedInjuries=[dict(player=r['player'], injuryWeek=r['injuryWeek']) for r in links])
        if any(r['assignment'] == 'unique_new_starter_in_slot' for r in links):
            absent = {r['_injuredId'] for r in links}
            bench = [league.scores[week, team, p['playerId']] for p in league.rosters[week, team]['entries']
                     if p['role'] == 'bench' and slot in p['eligibleSlots'] and p['playerId'] not in absent]
            if F.num(pts) and bench and all(F.num(value) for value, _ in bench):
                best = max(value for value, _ in bench)
                row.update(bestEligibleBenchPoints=best, pointsAboveBestBench=round(pts-best, 2),
                           benchIncludesProvisionalZero=any(s == 'pool_zero_provisional' for _, s in bench))
        if shared:
            for link in links:
                link['assignment'] = kind
                for field in ('actualPoints','scoreSource','pointsAboveInjuredPlayerUsual','pointsAboveBestBench',
                              'bestEligibleBenchPoints','benchIncludesProvisionalZero'):
                    link.pop(field, None)
        starts.append(row)
    return starts


def matchup(week, game, events):
    sides = [[e for e in events.get((week, game[k]), []) if e['status'] != 'usage'] for k in ('a', 'b')]
    if not any(sides):
        return None
    modeled = [[e['missedPoints'] for e in side if e['missedPoints'] is not None] for side in sides]
    row = dict(week=week, teamA=game['a'], teamB=game['b'], actualMarginA=round(game['scoreA']-game['scoreB'], 2),
               modeledPlayers=[[e['player'] for e in side if e['missedPoints'] is not None] for side in sides],
               unmodeledPlayers=[[e['player'] for e in side if e['missedPoints'] is None] for side in sides],
               marginScenariosA=None)
    if any(modeled):
        a, b = modeled
        bands = [round(row['actualMarginA'] + sum(x[i] for x in a) - sum(x[2-i] for x in b), 2) for i in range(3)]
        row['marginScenariosA'] = bands
        actual = row['actualMarginA']
        sign = lambda value: (value > 0) - (value < 0)
        row['modeledResultDiffersInAnyScenario'] = any(sign(m) != sign(actual) for m in bands)
    return row


def verified_lineups(bundle, football, ledger, leads, reviews, settings):
    league = League(bundle)
    lock = D.lock_report(settings)
    lock_ok = lock['lineupLocktimeType'] == 'INDIVIDUAL_GAME'
    slots = Counter({int(k): n for k, n in settings['rosterSettings']['lineupSlotCounts'].items()
                     if int(k) not in (20, 21) and n > 0})
    events = assemble(ledger, leads, reviews, league, football, lock_ok)
    groups = defaultdict(list)
    for event in events:
        groups[event['week'], event['team']].append(event)
    lineups = []
    for (w, team), values in sorted(groups.items()):
        fixed = [e for e in values if e['locked']]
        if not fixed:
            continue
        r = league.rosters[w, team]
        scores = {p['playerId']: league.scores[w, team, p['playerId']] for p in r['entries']}
        calc = lineup(r, scores, {e['pid'] for e in fixed}, slots)
        if F.num(calc['unrestricted']) and calc['unrestricted'] > 0:
            calc['unrestrictedEfficiency'] = round(100 * calc['actual'] / calc['unrestricted'], 2)
        lineups.append(dict(week=w, team=team, fixedStarters=[e['player'] for e in fixed], **calc))
    return league, events, groups, lineups


def evaluate(bundle, football, base, ledger, leads, reviews, settings):
    league, events, groups, lineups = verified_lineups(bundle, football, ledger, leads, reviews, settings)
    excluded = {(x['week'], x['playerId']) for x in ledger}
    excluded.update((e['week'], e['pid']) for e in events)
    follow = []
    for e in events:
        e.update(impact(e, league, football, excluded))
        rows, end = replacements(e, league, football, base['completedWeek'])
        e['followUpEnd'] = end
        follow.extend(rows)
    matchups = []
    for week in base['weeks']:
        if week['week'] <= base['completedWeek']:
            for game in week['games']:
                row = matchup(week['week'], game, groups)
                if row:
                    matchups.append(row)
    starts = replacement_starts(follow, league)
    for row in follow:
        for key in ('_injuredId', '_occupantId', '_slot'):
            row.pop(key, None)
    return events, lineups, matchups, follow, starts


def regress(events, lineups, season, done):
    if season != 2026:
        return
    by = {(e['week'], e['player']): e for e in events}
    cases = [(8, 'Christian Watson', 'returned'), (8, 'Lamar Jackson', 'out'),
             (10, 'A.J. Brown', 'out'), (10, 'Rachaad White', 'returned'), (10, 'Drake Maye', 'out'),
             (10, 'Brock Bowers', 'returned_then_out'), (5, 'David Montgomery', 'out'),
             (6, 'Cam Skattebo', 'usage'), (8, 'Hunter Henry', 'out'), (12, 'Colston Loveland', 'out')]
    for w, name, status in cases:
        if w <= done:
            row = by.get((w, name))
            check(row and row['status'] == status and row['locked'] == (status in TERMINAL),
                  f'known-case regression failed for {name}, week {w}')
    if done >= 10:
        m = by[10, 'Drake Maye']
        line = next((s for s in lineups if s['week'] == 10 and s['team'] == 'got'), {})
        check((m['team'], m['quarter'], m['clock'], m['snaps'], m['actual']) == ('got', 1, '9:43', 10, 2)
              and all(line.get(k) == v for k, v in dict(actual=60, unrestricted=87, constrained=62,
                      remainingGap=2, efficiency=96.77).items()), 'Game of Throws Week 10 lineup reconciliation failed')


def screening(bundle, base):
    season, done = base['season'], base['completedWeek']
    capture = C.Capture()
    ledger, coverage, leads, _ = C.reconstruct(bundle, season, done, capture=capture)
    check(coverage['allGameSourcesCovered'] and all(v == 'ok' for v in coverage['sourceStatus'].values()),
          'insufficient source coverage')
    check(C.regression(ledger, leads, season, done)['passed'], '7C.1 timed Maye regression failed')
    football = Football(capture.tables, season, done)
    return football, ledger, leads, reviews_for(season, done), coverage


def grading_evidence(bundle, base, settings, screened=None):
    football, ledger, leads, reviews, coverage = screened or screening(bundle, base)
    _, events, _, lineups = verified_lineups(bundle, football, ledger, leads, reviews, settings)
    regress(events, lineups, base['season'], base['completedWeek'])
    keys = ('team', 'week', 'game', 'player', 'status', 'source', 'locked', 'quarter', 'clock')
    return {
        'INJURY_IMPACT_ROW': [{k: event[k] for k in keys} for event in events],
        'LOCKED_LINEUP_COMPARISON': lineups,
        'INJURY_IMPACT_REPORT': [dict(season=base['season'], throughWeek=base['completedWeek'],
            nflGames=coverage['nflGames'], knownCasesPassed=True, gradeChanges=0,
            statusCounts=dict(Counter(e['status'] for e in events)), lineupComparisons=len(lineups))],
    }


def main():
    base = json.loads((ROOT / 'data/season-2026.json').read_text())
    season, done = base['season'], base['completedWeek']
    collector = R.load('espn-collector')
    bundle, _ = R.reconstruct(collector, R.load('front-office-audit'), base)
    settings = collector.fetch(['mSettings'])['settings']
    football, ledger, leads, reviews, coverage = screening(bundle, base)
    events, lineups, games, follow, starts = evaluate(bundle, football, base, ledger, leads, reviews, settings)
    regress(events, lineups, season, done)
    if season == 2026 and done >= 12:
        pierce = [s for s in starts if (s['team'], s['week'], s['occupant']) == ('dak', 6, 'Dameon Pierce')]
        check(len(pierce) == 1 and pierce[0]['actualPoints'] == 12 and
              {i['player'] for i in pierce[0]['linkedInjuries']} == {'Breece Hall','David Montgomery'},
              'Week 6 shared replacement was not reconciled')
        maye = [r for r in follow if (r['team'], r['player'], r['injuryWeek']) == ('got','Drake Maye',10)]
        check(any(r['week'] == 12 and r['absenceEvidence'] == 'inactive_list' for r in maye)
              and all(r['week'] != 11 for r in maye), 'Maye bye or Week 12 absence was not reconciled')
    A.emit('INJURY_IMPACT_METHOD', dict(
        evidence='Dated manual source reviews matched to one finalized starter and NFL game. Unreviewed cases remain open.',
        lineup='Freeze all reviewed terminal exits in their original slots together. Other active players compete for remaining legal slots under hindsight.',
        baseline='Up to five previous comparable same-NFL-team workloads from the preceding eight weeks. Minimum three. Excludes detected injuries, screened weeks and listed designations.',
        opportunity='For each comparable game, multiply its points per snap by the smaller of the observed snap shortfall and its workload scaled to remaining regulation time.',
        scenarios='25th percentile, median and 75th percentile of these examples. Quarter-only exits also vary the time bound. These are sensitivity scenarios.',
        matchups='Add modeled effects on both sides to actual scores. Unmodeled cases are listed. This is a conditional margin, without a causal win/loss assignment.',
        replacements='Same-owner scheduled games with an out designation or reviewed final absence. REPLACEMENT_START counts once per team, week and occupant. Follow-up links may overlap.',
        gradingEnabled=False))
    for row in events:
        A.emit('INJURY_IMPACT_ROW', {k: v for k, v in row.items() if k != 'pid'})
    for label, rows in [('LOCKED_LINEUP_COMPARISON', lineups), ('MATCHUP_IMPACT_SCENARIO', games),
                        ('REPLACEMENT_FOLLOW_UP', follow), ('REPLACEMENT_START', starts)]:
        for row in rows:
            A.emit(label, row)
    A.emit('INJURY_IMPACT_REPORT', dict(season=season, throughWeek=done, nflGames=coverage['nflGames'],
           statusCounts=dict(Counter(e['status'] for e in events)), modelCoverage=dict(Counter(e['modelStatus'] for e in events)),
           lineupComparisons=len(lineups), matchupScenarios=sum(g['marginScenariosA'] is not None for g in games),
           replacementWeeks=len(follow), injuryWeekLinks=len(follow), distinctNamedStarts=len(starts),
           sharedStarts=sum(s['assignment'] == 'shared_replacement_start' for s in starts),
           followUpEndCounts=dict(Counter(e['followUpEnd'] for e in events if e['locked'])),
           gradeChanges=0, knownCasesPassed=True))
    print('PASS: read-only injury impact and replacement audit.')


if __name__ == '__main__':
    if sys.argv[1:] == ['--self-test']:
        import runpy
        runpy.run_path(str(HERE / 'front-office-injury-impact-test.py'))['run'](sys.modules[__name__])
    elif sys.argv[1:]:
        sys.exit('Usage: front-office-injury-impact.py [--self-test]')
    else:
        try:
            main()
        except AuditError as exc:
            sys.exit(f'FAIL: {exc}')
        except Exception as exc:
            sys.exit(f'FAIL: injury impact audit ({type(exc).__name__}); private source details suppressed.')
