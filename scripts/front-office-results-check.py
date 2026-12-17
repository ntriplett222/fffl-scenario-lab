"""Results check: re-derive result, hindsight flags, summary and assessment counts from the public Front Office payload."""
import json, math, sys

EPS = 1e-9
CLOSE = 10

class Malformed(Exception): pass

def finite(v): return type(v) in (int, float) and math.isfinite(v)

def derive(actual, opp, opt):
    """(result, reversible, toTie, tieToWin) for one week; hindsight flags are false without a finite optimum."""
    res = 'W' if actual > opp + EPS else 'T' if abs(actual - opp) <= EPS else 'L'
    if not finite(opt): return res, False, False, False
    return res, res == 'L' and opt > opp + EPS, res == 'L' and abs(opt - opp) <= EPS, res == 'T' and opt > opp + EPS

def show(d, key, default):
    """Stored value as JSON text; a missing key shows the default it counts as."""
    return json.dumps(d[key]) if key in d else json.dumps(default) + ' (missing)'

def same(stored, derived):
    if type(derived) is bool: return stored is derived
    return type(stored) in (int, float) and stored == derived

def need(cond, msg):
    if not cond: raise Malformed(msg)

def check_team(t, d):
    """Return (mismatches as (sort key, text), team-weeks checked) for one team."""
    need(isinstance(d, dict) and isinstance(d.get('weeks'), list), f'{t}: weeks missing or not a list')
    need(isinstance(d.get('summary'), dict), f'{t}: summary missing or not an object')
    out, rows = [], []
    for i, w in enumerate(d['weeks']):
        need(isinstance(w, dict) and type(w.get('week')) is int, f'{t}: weeks[{i}] needs an integer week')
        need(finite(w.get('actual')) and finite(w.get('opponentPoints')), f'{t} W{w["week"]}: actual/opponentPoints must be finite numbers')
        need(w.get('optimalPoints') is None or finite(w['optimalPoints']), f'{t} W{w["week"]}: optimalPoints must be a number or null')
        a, o, opt = w['actual'], w['opponentPoints'], w.get('optimalPoints')
        res, rev, tie, t2w = derive(a, o, opt)
        ctx = f'{res} {float(a)}-{float(o)}, optimum {float(opt) if finite(opt) else "none"}'
        for n, (field, derived, default) in enumerate([('result', res, None), ('hindsightReversibleLoss', rev, False), ('hindsightTieInsteadOfLoss', tie, False), ('hindsightTieToWin', t2w, False)]):
            stored = w.get(field, default)
            if not (stored == derived and type(stored) is type(derived)):
                out.append(((t, 0, w['week'], n), f'MISMATCH {t} W{w["week"]} {field}: stored {show(w, field, default)}, derived {json.dumps(derived) if type(derived) is bool else derived} ({ctx})'))
        rows.append((w, a - o, rev, tie, t2w, finite(opt), res))
    cov = [r for r in rows if r[5]]
    s = d['summary']
    exp = [('wins', sum(r[6] == 'W' for r in rows), None), ('losses', sum(r[6] == 'L' for r in rows), None), ('ties', sum(r[6] == 'T' for r in rows), None),
           ('hindsightReversibleLosses', sum(r[2] for r in cov), None), ('hindsightTieInsteadOfLoss', sum(r[3] for r in cov), None), ('hindsightTieToWins', sum(r[4] for r in cov), 0)]
    for n, (field, derived, default) in enumerate(exp):
        if not same(s.get(field, default), derived): out.append(((t, 1, 0, n), f'MISMATCH {t} summary {field}: stored {show(s, field, default)}, derived {derived}'))
    a = d.get('assessment')
    if a is not None:
        need(isinstance(a, dict), f'{t}: assessment is not an object')
        close = [r for r in cov if abs(r[0]['actual'] - r[0]['opponentPoints']) <= CLOSE]
        exp = [('criticalGames', len(close), None), ('criticalReversibleLosses', sum(r[2] for r in close), None), ('criticalTieToWins', sum(r[4] for r in close), 0)]
        for n, (field, derived, default) in enumerate(exp):
            if not same(a.get(field, default), derived): out.append(((t, 2, 0, n), f'MISMATCH {t} assessment {field}: stored {show(a, field, default)}, derived {derived}'))
    return out, len(rows)

def check(payload):
    """Return (sorted mismatch lines, team count, team-week count)."""
    need(isinstance(payload, dict) and isinstance(payload.get('teams'), dict), 'payload needs a teams object')
    out, weeks = [], 0
    for t, d in payload['teams'].items():
        o, n = check_team(t, d); out += o; weeks += n
    return [m for _, m in sorted(out, key=lambda x: x[0])], len(payload['teams']), weeks

def report(payload):
    lines, teams, weeks = check(payload)
    return lines + [f'RESULT: FAIL ({len(lines)} mismatches)' if lines else f'RESULT: PASS ({teams} teams, {weeks} team-weeks checked)'], bool(lines)

def self_test():
    def wk(week, a, o, opt, res, rev=False, tie=False, t2w=None):
        w = dict(week=week, actual=a, opponentPoints=o, optimalPoints=opt, result=res, hindsightReversibleLoss=rev, hindsightTieInsteadOfLoss=tie)
        if t2w is not None: w['hindsightTieToWin'] = t2w
        return w
    def team(weeks, wins, losses, ties, rev, tie, t2w, cg, crl, ctw, summary_extra=None):
        s = dict(wins=wins, losses=losses, ties=ties, hindsightReversibleLosses=rev, hindsightTieInsteadOfLoss=tie)
        if t2w is not None: s['hindsightTieToWins'] = t2w
        a = dict(criticalGames=cg, criticalReversibleLosses=crl)
        if ctw is not None: a['criticalTieToWins'] = ctw
        s.update(summary_extra or {})
        return dict(weeks=weeks, summary=s, assessment=a)
    def run(**teams): return report(dict(teams=teams))
    def msgs(lines): return [x for x in lines if x.startswith('MISMATCH')]
    # derive: L week with optimum above, equal to and below the opponent; T week with equal optimum; null optimum
    assert derive(90, 100, 105) == ('L', True, False, False) and derive(90, 100, 100) == ('L', False, True, False) and derive(90, 100, 99) == ('L', False, False, False)
    assert derive(104, 104, 133) == ('T', False, False, True) and derive(104, 104, 104.0) == ('T', False, False, False)
    assert derive(104, 104, None) == ('T', False, False, False) and derive(90, 100, None) == ('L', False, False, False) and derive(110, 100, 150) == ('W', False, False, False)
    assert derive(100 + 1e-10, 100, 200)[0] == 'T' and derive(100 + 1e-8, 100, 0)[0] == 'W'
    # a correct payload with W, L (three kinds) and T weeks passes
    good = team([wk(1, 110, 100, 120, 'W'), wk(2, 90, 100, 105, 'L', rev=True), wk(3, 100, 100, 100, 'T', t2w=False), wk(4, 95, 100, 100, 'L', tie=True), wk(5, 80, 100, 90, 'L')], 1, 3, 1, 1, 1, 0, 4, 1, 0)
    lines, bad = run(a=good)
    assert not bad and lines == ['RESULT: PASS (1 teams, 5 team-weeks checked)'], lines
    # tie with a better optimum and no tieToWin field: week flag, summary count and close-game count are reported
    old = team([wk(14, 104.0, 104.0, 133.0, 'T')], 0, 0, 1, 0, 0, None, 1, 0, None)
    lines, bad = run(dak=old)
    assert bad and lines == ['MISMATCH dak W14 hindsightTieToWin: stored false (missing), derived true (T 104.0-104.0, optimum 133.0)',
        'MISMATCH dak summary hindsightTieToWins: stored 0 (missing), derived 1', 'MISMATCH dak assessment criticalTieToWins: stored 0 (missing), derived 1', 'RESULT: FAIL (3 mismatches)'], lines
    # same week with the flag true and counts 1 passes
    lines, bad = run(dak=team([wk(14, 104.0, 104.0, 133.0, 'T', t2w=True)], 0, 0, 1, 0, 0, 1, 1, 0, 1))
    assert not bad and lines[-1].startswith('RESULT: PASS'), lines
    # tie with optimum equal to the opponent: flag false, and a stored true is reported
    assert not run(dak=team([wk(14, 104.0, 104.0, 104.0, 'T', t2w=False)], 0, 0, 1, 0, 0, 0, 1, 0, 0))[1]
    lines, bad = run(dak=team([wk(14, 104.0, 104.0, 104.0, 'T', t2w=True)], 0, 0, 1, 0, 0, 0, 1, 0, 0))
    assert bad and len(msgs(lines)) == 1 and 'W14 hindsightTieToWin: stored true, derived false' in lines[0], lines
    # null optimum: all flags false, week excluded from covered counts
    assert not run(dak=team([wk(14, 104.0, 104.0, None, 'T', t2w=False), wk(15, 90, 100, None, 'L')], 0, 1, 1, 0, 0, 0, 0, 0, 0))[1]
    lines, bad = run(dak=team([wk(15, 90, 100, None, 'L', rev=True)], 0, 1, 0, 0, 0, 0, 0, 0, 0))
    assert bad and 'W15 hindsightReversibleLoss: stored true, derived false (L 90.0-100.0, optimum none)' in lines[0], lines
    # wrong stored result; wrong summary win count; teams and weeks sort in order
    lines, bad = run(b=team([wk(2, 90, 100, 90, 'W')], 0, 1, 0, 0, 0, 0, 1, 0, 0), a=team([wk(3, 90, 100, 90, 'L'), wk(1, 110, 100, 90, 'L')], 2, 1, 0, 0, 0, 0, 2, 0, 0))
    assert [x.split(':')[0] for x in msgs(lines)] == ['MISMATCH a W1 result', 'MISMATCH a summary wins', 'MISMATCH b W2 result'], lines
    assert msgs(lines)[0].startswith('MISMATCH a W1 result: stored "L", derived W') and msgs(lines)[1].startswith('MISMATCH a summary wins: stored 2, derived 1')
    assert msgs(lines)[-1].startswith('MISMATCH b W2 result: stored "W", derived L') and lines[-1] == f'RESULT: FAIL ({len(msgs(lines))} mismatches)', lines
    lines, bad = run(a=team([wk(1, 110, 100, 120, 'W')], 2, 0, 0, 0, 0, 0, 1, 0, 0))
    assert bad and lines[0] == 'MISMATCH a summary wins: stored 2, derived 1' and len(msgs(lines)) == 1, lines
    # close game: exactly 10.0 apart counts, 10.1 apart does not
    assert not run(a=team([wk(1, 110.0, 100.0, 120.0, 'W')], 1, 0, 0, 0, 0, 0, 1, 0, 0))[1]
    assert not run(a=team([wk(1, 110.1, 100.0, 120.0, 'W')], 1, 0, 0, 0, 0, 0, 0, 0, 0))[1]
    lines, bad = run(a=team([wk(1, 110.1, 100.0, 120.0, 'W')], 1, 0, 0, 0, 0, 0, 1, 0, 0))
    assert bad and lines[0] == 'MISMATCH a assessment criticalGames: stored 1, derived 0', lines
    # malformed payloads raise, absent assessment is allowed
    for p in ({}, {'teams': []}, {'teams': {'a': {'weeks': {}, 'summary': {}}}}, {'teams': {'a': {'weeks': [{'week': 1, 'actual': 'x', 'opponentPoints': 1}], 'summary': {}}}}):
        try: report(p); assert False, p
        except Malformed: pass
    noa = team([wk(1, 110, 100, 120, 'W')], 1, 0, 0, 0, 0, 0, 0, 0, 0); del noa['assessment']
    assert not run(a=noa)[1]
    print('PASS: derive result and flags (reversible, tie, tie-to-win, null optimum, EPS), good payload, missing tieToWin field/count/close-game reported, wrong result and summary reported, close margin 10.0 vs 10.1, malformed payloads')

def main(argv):
    if argv == ['--self-test']: return self_test() or 0
    if len(argv) != 1 or argv[0].startswith('--'):
        print('usage: front-office-results-check.py <front-office.json> | --self-test', file=sys.stderr); return 2
    try:
        with open(argv[0], encoding='utf-8') as f: payload = json.load(f)
        lines, failed = report(payload)
    except (OSError, ValueError, Malformed) as e:
        print(f'error: {argv[0]}: {e}', file=sys.stderr); return 2
    print('\n'.join(lines))
    return 1 if failed else 0

if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
