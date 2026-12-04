#!/usr/bin/env python3
"""Phase 7E. Compare published and verified-exit lineup benchmarks in memory."""
import argparse
from collections import Counter, defaultdict
from copy import deepcopy
import importlib.util
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location('fffl_grades', ROOT / 'scripts/front-office-grades.py')
G = importlib.util.module_from_spec(spec)
spec.loader.exec_module(G)
EVENT = 'INJURY_IMPACT_ROW'
LINEUP = 'LOCKED_LINEUP_COMPARISON'
REPORT = 'INJURY_IMPACT_REPORT'
ADJUSTED_METHOD = 'observed_outcomes_v2_verified_exits'
OPEN = {'conflicting', 'unresolved', 'unreviewed', 'screen_only'}


class PreviewError(ValueError):
    pass


def require(ok, message):
    if not ok:
        raise PreviewError(message)


def near(a, b):
    return G.finite(a) and G.finite(b) and abs(a - b) <= .00001


def read_audit(lines):
    data = {EVENT: [], LINEUP: [], REPORT: []}
    for line in lines:
        tag, _, raw = line.rstrip('\n').partition(' ')
        if tag in data:
            data[tag].append(json.loads(raw))
    require(len(data[REPORT]) == 1, 'expected one completed injury audit')
    return data


def canonical_weeks(base, public):
    teams = {t['id']: t['name'] for t in base['teams']}
    require(len(teams) == len(base['teams']) and set(teams) == set(public['teams']), 'team set mismatch')
    done = base['completedWeek']
    schedule = {}
    for record in base['weeks']:
        w = record['week']
        if not 1 <= w <= done:
            continue
        for g in record['games']:
            for side, other in [('a', 'b'), ('b', 'a')]:
                t, opponent = g[side], g[other]
                require(t in teams and opponent in teams and t != opponent and (t, w) not in schedule,
                        'invalid finalized matchup')
                schedule[t, w] = (opponent, g['score'+side.upper()], g['score'+other.upper()])
    weeks = {}
    for t, d in public['teams'].items():
        for row in d['weeks']:
            key = (t, row['week'])
            require(key not in weeks and key in schedule, 'duplicate or out-of-scope public team-week')
            opponent, points, against = schedule[key]
            require(row['opponent'] == opponent and near(row['actual'], points) and near(row['opponentPoints'], against),
                    'public week disagrees with finalized scores')
            weeks[key] = row
    grid = {(t, w) for t in teams for w in range(1, done + 1)}
    require(set(weeks) == set(schedule) == grid, 'incomplete finalized schedule or public grade grid')
    return teams, weeks


def assemble_evidence(data, weeks, public):
    report = data[REPORT][0]
    require(report['knownCasesPassed'] is True and report['gradeChanges'] == 0 and report['nflGames'] > 0,
            'injury audit failed its prerequisites')
    require((report['season'], report['throughWeek']) == (public['season'], public['completedWeek']),
            'injury audit and public report have different season boundaries')
    events = defaultdict(list)
    fixed = defaultdict(set)
    seen = set()
    for e in data[EVENT]:
        key = (e['team'], e['week'])
        identity = key + (e['game'], e['player'])
        require(key in weeks and identity not in seen, 'invalid or duplicate injury review')
        seen.add(identity)
        events[key].append(e)
        if e['locked']:
            require(e['status'] in {'out', 'returned_then_out'} and e['source'] and e['player'] not in fixed[key],
                    'invalid locked-exit evidence')
            fixed[key].add(e['player'])
    require(Counter(e['status'] for e in data[EVENT]) == report['statusCounts'], 'review counts disagree')
    comparisons = {}
    for row in data[LINEUP]:
        key = (row['team'], row['week'])
        require(key in weeks and key in fixed and key not in comparisons, 'unexpected comparison team-week')
        require(len(row['fixedStarters']) == len(fixed[key]) and set(row['fixedStarters']) == fixed[key],
                'fixed starters disagree with the injury reviews')
        w = weeks[key]
        require(near(row['actual'], w['actual']), 'injury comparison used a different actual score')
        u, c = row['unrestricted'], row['constrained']
        if c is None:
            require(u is None and row.get('reason'), 'incomplete comparison lacks an explanation')
        else:
            require(near(u, w['optimalPoints']) and G.finite(c) and w['actual'] <= c + .00001 and c <= u + .00001,
                    'incompatible published or constrained optimal lineup')
            require(near(u-c, row['hindsightGapRemoved']) and near(c-w['actual'], row['remainingGap']),
                    'locked lineup gaps do not reconcile')
            require(row['provisionalActiveScores'] == w['provisionalActiveScores'], 'weekly score provenance differs')
        comparisons[key] = row
    require(set(comparisons) == set(fixed) and len(comparisons) == report['lineupComparisons'],
            'incomplete set of locked-starter comparisons')
    return events, comparisons


def compact(grade):
    return {'score': grade['score'], 'letter': grade['letter']}


def rank(teams, field, period):
    ordered = sorted((r for r in teams if G.finite(r[field][period]['score'])),
                     key=lambda r: -r[field][period]['score'])
    previous = None
    for index, row in enumerate(ordered, 1):
        grade = row[field][period]
        if grade['score'] != previous:
            place = index
        grade['rank'] = place
        previous = grade['score']


def original_snapshot(public):
    if public.get('gradingMethod') != ADJUSTED_METHOD:
        return public
    original = deepcopy(public)
    G.apply(original)  # Stored optimalPoints always represent unrestricted legal lineups.
    for team, row in original['teams'].items():
        prior = row.pop('lineupGrading')
        card = row['reportCard']
        for original_grade, restored in ((prior['originalLineup'], card['categories']['lineups']),
                                         (prior['originalOverall'], card['overall'])):
            require(compact(original_grade) == compact(restored), 'original season grade differs from raw inputs')
        for week in row['weeks']:
            if 'verifiedExit' in week:
                evidence = week.pop('verifiedExit')
                require(compact(week['outcomeGrade']) == evidence['originalGrade'], 'original weekly grade mismatch')
    return original


def evaluate_grades(public, base, data):
    require(public['gradingMethod'] == 'observed_outcomes_v2', 'unexpected public grading method')
    require((public['season'],public['completedWeek']) == (base['season'],base['completedWeek']),
            'Front Office snapshot and season file differ')
    teams, weeks = canonical_weeks(base, public)
    events, compared = assemble_evidence(data, weeks, public)
    # Use the production engine twice. It mutates its input, so work on independent copies.
    baseline = G.apply(deepcopy(public))
    trial = deepcopy(public)
    for t, d in trial['teams'].items():
        for w in d['weeks']:
            comparison = compared.get((t,w['week']))
            if comparison and comparison['constrained'] is not None:
                w['optimalPoints'] = comparison['constrained']
    G.apply(trial)
    G.validate(baseline)
    G.validate(trial)
    details = []
    season_rows = []
    for t, name in teams.items():
        source = public['teams'][t]
        old, new = baseline['teams'][t]['reportCard'], trial['teams'][t]['reportCard']
        require(old == source['reportCard'], 'published report card could not be reproduced')
        require(old['coveredWeight'] == new['coveredWeight'] and all(
            cat == new['categories'][k] for k,cat in old['categories'].items() if k != 'lineups'),
            'a non-lineup grade or covered weight changed')
        coverage = Counter()
        weighted_gap = 0.0
        for w in trial['teams'][t]['weeks']:
            wk = w['week']
            orig = weeks[t, wk]
            current = G.efficiency([orig], 'weekly baseline')
            require(compact(current) == compact(orig['outcomeGrade']), 'published weekly grade mismatch')
            rows = events[t, wk]
            coverage['graded'] += current['score'] is not None
            coverage['reviewed'] += any(e['source'] for e in rows)
            coverage['open'] += any(e['status'] in OPEN for e in rows)
            coverage['provisional'] += bool(orig['provisionalActiveScores'])
            pair = compared.get((t, wk))
            if pair is None:
                continue
            coverage['verifiedExit'] += 1
            factor = 1.5 if abs(orig['actual'] - orig['opponentPoints']) <= 10 else 1.0
            usable = pair['constrained'] is not None
            gap = pair['hindsightGapRemoved'] if usable else None
            if usable:
                coverage['usable'] += 1
                coverage['changedBenchmark'] += gap > .00001
                weighted_gap += gap * factor
            details.append(dict(id=t, team=name, week=wk, players=sorted(pair['fixedStarters']),
                                actual=orig['actual'], currentOptimal=orig['optimalPoints'],
                                previewOptimal=pair['constrained'], current=compact(current),
                                adjusted=compact(w['outcomeGrade']) if usable else None,
                                gap=gap, weight=factor, provisional=orig['provisionalActiveScores'],
                                reason=pair.get('reason')))
        lineup = {'current':compact(old['categories']['lineups']), 'adjusted':compact(new['categories']['lineups'])}
        overall = {'current':compact(old['overall']), 'adjusted':compact(new['overall'])}
        season_rows.append(dict(id=t,team=name,lineup=lineup,overall=overall,
                             coveredCategoryWeight=old['coveredWeight'], weightedGap=round(weighted_gap,3),
                             coverage={k:coverage[k] for k in ('graded','reviewed','open','provisional','verifiedExit','usable','changedBenchmark')}))
    for field in ('lineup','overall'):
        for period in ('current','adjusted'):
            rank(season_rows, field, period)
    result = dict(season=public['season'], throughWeek=public['completedWeek'], nflGames=data[REPORT][0]['nflGames'],
                teams=sorted(season_rows,key=lambda r:(r['lineup']['adjusted'].get('rank',999), r['team'])),
                weeks=sorted(details,key=lambda r:(r['week'],r['team'])))
    return result, trial


def preview(public, base, data):
    result, _ = evaluate_grades(original_snapshot(public), base, data)
    if public.get('gradingMethod') == ADJUSTED_METHOD:
        result['publicIsAdjusted'] = True
    return result


def publish_grades(public, base, data):
    """Use the tested trial as the report card. Keep unrestricted lineup facts for existing views."""
    baseline = original_snapshot(public)
    result, adjusted = evaluate_grades(baseline, base, data)
    cases = {(r['id'], r['week']): r for r in result['weeks']}
    evidence = {(e['team'], e['week'], e['player']): e for e in data[EVENT] if e['locked']}
    for season in result['teams']:
        team = season['id']
        row = adjusted['teams'][team]
        row['lineupGrading'] = dict(originalLineup=season['lineup']['current'],
            originalOverall=season['overall']['current'], lineupRank=season['lineup']['adjusted'].get('rank'),
            overallRank=season['overall']['adjusted'].get('rank'), coverage=season['coverage'])
        row['reportCard']['categories']['lineups']['basis'] = (
            'Actual points divided by legal lineup points with verified exits locked in their starting slots. '
            'Games decided by 10 points or fewer count 1.5×.')
        for week in row['weeks']:
            wk = week['week']
            case = cases.get((team, wk))
            if case is None:
                continue
            week['optimalPoints'] = case['currentOptimal']
            starters = []
            for name in case['players']:
                event = evidence[team, wk, name]
                starters.append(dict(name=name, source=event['source'], quarter=event.get('quarter'), clock=event.get('clock')))
            week['verifiedExit'] = dict(starters=starters, optimalPoints=case['previewOptimal'],
                                       originalGrade=case['current'])
            if case['previewOptimal'] is not None:
                week['outcomeGrade']['basis'] = 'Actual points divided by the best legal score with verified exits locked.'
    adjusted['gradingMethod'] = ADJUSTED_METHOD
    G.validate(adjusted)
    return adjusted


def cell(value):
    return str(value).replace('|', r'\|').replace('\n', ' ')


def grade_text(g):
    return f"{g['score']:.2f} {g['letter']}" if g and g['score'] is not None else 'Unscored'


def pair(g):
    return f"{grade_text(g['current'])} → {grade_text(g['adjusted'])}"


def table(headers, rows):
    lines = ['| '+' | '.join(headers)+' |', '| '+' | '.join(['---']*len(headers))+' |']
    lines.extend('| '+' | '.join(cell(v) for v in row)+' |' for row in rows)
    return '\n'.join(lines)


def changed(g, field):
    return g['current'][field] != g['adjusted'][field]


def render(result):
    teams, weeks, done = result['teams'], result['weeks'], result['throughWeek']
    nline = sum(changed(t['lineup'],'letter') for t in teams)
    nover = sum(changed(t['overall'],'letter') for t in teams)
    usable = sum(t['coverage']['usable'] for t in teams)
    changed_weeks = sum(t['coverage']['changedBenchmark'] for t in teams)
    blocks = [
        f"# FFFL Front Office • Injury-adjusted grading preview\n\n{result['season']} regular season through Week {done}.",
        f"The preview reconciled {len(teams)} published report cards. Verified-exit comparisons covered {usable} team-weeks. "
        f"The optimal score changed in {changed_weeks}. Season lineup letters changed for {nline} teams and overall letters for {nover}.",
        "## Season report cards",
        table(['Team','Lineup grade, published → preview','Lineup rank','Overall grade, published → preview','Overall rank'], (
            (r['team'],pair(r['lineup']),f"{r['lineup']['current'].get('rank','—')} → {r['lineup']['adjusted'].get('rank','—')}",
             pair(r['overall']),f"{r['overall']['current'].get('rank','—')} → {r['overall']['adjusted'].get('rank','—')}") for r in teams)),
        "The V2 engine divides weighted actual points by weighted optimal points across the season. A final margin of 10 points or less gets 1.5× weight. "
        "For a verified exit with a usable comparison, the preview keeps the starter in the original slot. All other eligible slots are optimized as usual. "
        "The overall grade uses the published category weights and available categories. Ranks use the displayed numeric scores and share places for ties.",
        "## Coverage by team",
        table(['Team','Weeks graded','Weeks with a sourced review','Verified exit weeks','Usable comparisons','Benchmarks changed','Weeks with open cases','Weeks with provisional active scores'], (
            (r['team'],f"{r['coverage']['graded']}/{done}",r['coverage']['reviewed'],r['coverage']['verifiedExit'],r['coverage']['usable'],
             r['coverage']['changedBenchmark'],r['coverage']['open'],r['coverage']['provisional']) for r in teams)),
        "Coverage counts distinct fantasy team-weeks. Columns can overlap. A sourced review can document a return, an exit, a usage explanation or an unresolved case. "
        "Weeks without a verified exit comparison keep their published benchmark. This audit cannot establish that unflagged weeks were injury-free.",
        "## Weekly evidence",
        table(['Week','Team','Locked starter(s)','Actual','Published optimum','Locked optimum','Gap removed','Weight','Weekly grade, published → preview'], (
            (w['week'],w['team'],', '.join(w['players']),w['actual'],w['currentOptimal'] if w['currentOptimal'] is not None else 'Unavailable',
             w['previewOptimal'] if w['previewOptimal'] is not None else 'Unavailable',w['gap'] if w['gap'] is not None else 'Unavailable',
             f"{w['weight']:g}×",grade_text(w['current'])+' → '+(grade_text(w['adjusted']) if w['adjusted'] else 'Comparison unavailable')) for w in weeks)),
        "The gap removed is the difference between the two legal lineup optima. Modeled lost points, hypothetical matchup outcomes and later replacement scores have no role in this calculation."
    ]
    if result.get('publicIsAdjusted'):
        blocks[1] = blocks[1].replace('published report cards', 'original report cards rebuilt from unrestricted lineup scores')
        for index, block in enumerate(blocks):
            blocks[index] = (block.replace('published → preview', 'original → recalculated')
                             .replace('Published optimum', 'Original optimum')
                             .replace('keep their published benchmark', 'use their unrestricted benchmark'))
    return '\n\n'.join(blocks)+'\n'


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('audit_log', type=Path, help='Derived output of the Phase 7D.1 audit')
    args = parser.parse_args()
    public = json.loads((ROOT/'data/front-office.json').read_text())
    base = json.loads((ROOT/'data/season-2026.json').read_text())
    with args.audit_log.open(encoding='utf-8') as audit:
        report = preview(public, base, read_audit(audit))
    print(render(report), end='')


if __name__ == '__main__':
    try:
        main()
    except PreviewError as exc:
        raise SystemExit(f'FAIL: {exc}')
