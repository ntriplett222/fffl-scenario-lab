#!/usr/bin/env python3
"""Collect a projected starting lineup for all 12 teams in every week (set or assumed per slot), by ESPN projection (FFFL-PO1).
Reuses espn-postseason.py (PS1) unchanged. No AI, no raw responses, cookies or player names logged.
Modes: <out file> | --install <file> | --validate <file> | --self-test."""
import copy
import importlib.util
import json
import re
import sys
import tempfile
from collections import Counter
from datetime import datetime, timedelta, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
def load(name, file):
    spec = importlib.util.spec_from_file_location(name, ROOT/'scripts'/file)
    mod = importlib.util.module_from_spec(spec); spec.loader.exec_module(mod); return mod
PS = load('postseason', 'espn-postseason.py')
L, C, A = PS.L, PS.C, PS.A
DATA = ROOT/'data/lineups-2026.json'
FIXTURE = ROOT/'scripts/fixtures/lineups/lineups-2026.json'
VIEWS = ['mTeam', 'mRoster', 'mMatchupScore', 'mBoxscore', 'mScoreboard']
CAP = [(PS.SLOT[s], A.SLOTS[s]) for s in PS.ORDER]  # QB 1, RB 2, WR 2, TE 1, FLEX 1, D/ST 1, K 1
SLOT_LIST = [n for n, k in CAP for _ in range(k)]
REASON = {'OUT':'OUT', 'INJURY_RESERVE':'IR', 'SUSPENSION':'SUSPENSION'}
REASONS = ('EMPTY', 'BYE', 'OUT', 'IR', 'SUSPENSION')
PFIELDS = ('espnId', 'name', 'position', 'nflTeam', 'kickoff', 'projection', 'points', 'status', 'locked')
LINE_KEYS = ('slot', 'mark', 'reason') + PFIELDS
BEST_KEYS = ('slot',) + PFIELDS
TEAM_KEYS = ('opponent', 'lineup', 'best', 'bench', 'projectedSet', 'projectedBest')
STAMP = r'\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ'
num, rnd, dumps = PS.num, PS.rnd, PS.dumps


# ---------------------------------------------------------------- collection
def stamp_of(now):
    dt = datetime.fromisoformat(now.replace('Z', '+00:00')) if isinstance(now, str) else (now or datetime.now(timezone.utc))
    return dt.astimezone(timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ')

def norm_kick(x):
    """ESPN sends YYYY-MM-DDTHH:MMZ or with seconds; store YYYY-MM-DDTHH:MM:SSZ, null when unreadable."""
    m = re.fullmatch(r'(\d{4}-\d\d-\d\d)T(\d\d):(\d\d)(?::(\d\d)(?:\.\d+)?)?Z', x) if isinstance(x, str) else None
    if not m: return None
    out = f'{m[1]}T{m[2]}:{m[3]}:{m[4] or "00"}Z'
    try: datetime.strptime(out, '%Y-%m-%dT%H:%M:%SZ')
    except ValueError: return None
    return out

def kickoffs(board):
    """NFL team id -> kickoff, from each event's date (or its competition's date). Call after nfl_states checked the shape."""
    out = {}
    for ev in board.get('events', []):
        comp = ev['competitions'][0]; k = norm_kick(ev.get('date') or comp.get('date'))
        for c in comp['competitors']: out[int(c['team']['id'])] = k
    return out

def rows_of(side, w, tid, abbr, valid, states, kick):
    """PS1's roster_rows plus the ESPN player id and the kickoff time (same filter and sort as roster_rows)."""
    rows = PS.roster_rows(side, w, tid, abbr, valid, states); meta = []
    for e in side['rosterForCurrentScoringPeriod']['entries']:
        pool = e.get('playerPoolEntry') or {}; player = pool.get('player') or {}
        pid = e.get('playerId', pool.get('id', player.get('id')))
        if type(pid) is int and pid == 0 and not player and not pool.get('stats'): continue
        slot = PS.SLOT[e['lineupSlotId']]; meta.append((PS.RANK[slot], player['fullName'].strip(), pid, player.get('proTeamId'), slot))
    meta.sort(key=lambda m:(m[0], m[1]))
    C.require(len(meta) == len(rows) and all(m[4] == r['slot'] and m[1] == r['name'] for m, r in zip(meta, rows)), f'W{w}: {tid}: roster rows do not match the roster entries')
    C.require(all(type(m[2]) is int and m[2] != 0 for m in meta) and len({m[2] for m in meta}) == len(meta), f'W{w}: {tid}: player id missing or duplicate')
    for m, r in zip(meta, rows): r.update(eid=m[2], pro=m[3], kick=kick.get(m[3]))
    return rows

def cap_check(rows):
    n = Counter(r['slot'] for r in rows)
    C.require(all(n[name] <= k for name, k in CAP), 'Lineup slot overfilled')

def solve(rows):
    """PS1's best lineup on rows; names are made unique with the ESPN id so each pick maps back to its row. Returns [(slot, row index)]."""
    ur = [dict(r, name=f'{r["name"]}\x00{r["eid"]}') for r in rows]; at = {r['name']:i for i, r in enumerate(ur)}
    return [(b['slot'], at[b['name']]) for b in PS.check_lineup(ur)['best']]

def pl(r):
    if r is None: return dict.fromkeys(PFIELDS)
    return {'espnId':r['eid'], 'name':r['name'], 'position':r['position'], 'nflTeam':r['nflTeam'], 'kickoff':r['kick'], 'projection':r['projection'],
        'points':r['points'], 'status':r['status'], 'locked':r['locked']}
def entry(slot, r, mark, reason): return {'slot':slot, 'mark':mark, 'reason':reason, **pl(r)}
def total(es): return rnd(sum(e['projection'] or 0 for e in es))

def best9(picks, rows):
    out = []
    for name, k in CAP:
        mine = [{'slot':name, **pl(rows[i])} for s, i in picks if s == name]
        out += mine + [{'slot':name, **pl(None)} for _ in range(k-len(mine))]
    return out

def current_team(rows):
    """A week not yet final: set slots stay; an empty, bye, OUT, IR or suspended unlocked starter is assumed and filled by PS1's solver."""
    cap_check(rows)
    st = [i for i, r in enumerate(rows) if r['slot'] in PS.STARTERS]
    keep = [i for i in st if rows[i]['locked'] or (rows[i]['game'] != 'bye' and rows[i]['status'] not in PS.EXCLUDED)]
    gone = [i for i in st if i not in keep]; rest = [i for i in range(len(rows)) if i not in gone]
    view = [dict(rows[i], locked=True) if i in keep else rows[i] for i in rest]
    fills = [(s, rest[j]) for s, j in solve(view) if rest[j] not in keep]
    lineup = []; used = list(keep)
    for name, k in CAP:
        mine = [i for i in keep if rows[i]['slot'] == name]; out = [i for i in gone if rows[i]['slot'] == name]
        pool = [i for s, i in fills if s == name]
        lineup += [entry(name, rows[i], 'set', None) for i in mine]
        for why in [REASON.get(rows[i]['status'], 'BYE') for i in out] + ['EMPTY']*(k-len(mine)-len(out)):
            i = pool.pop(0) if pool else None
            if i is not None: used.append(i)
            lineup.append(entry(name, rows[i] if i is not None else None, 'assumed', why))
    best = best9(solve(rows), rows)
    return {'lineup':lineup, 'best':best, 'bench':[entry(r['slot'], r, None, None) for i, r in enumerate(rows) if i not in used],
        'projectedSet':total(lineup), 'projectedBest':total(best)}

def final_team(rows):
    """A finished week: the actual starters, all set. Best ignores lock and status (ESPN's status is today's, not that week's)."""
    cap_check(rows); lineup = []
    for name, k in CAP:
        mine = [r for r in rows if r['slot'] == name]
        lineup += [entry(name, r, 'set', None) for r in mine] + [entry(name, None, 'set', None) for _ in range(k-len(mine))]
    best = best9(solve([dict(r, locked=False, status='ACTIVE', game=r['game'] if r['game'] == 'bye' else 'pre') for r in rows]), rows)
    return {'lineup':lineup, 'best':best, 'bench':[entry(r['slot'], r, None, None) for r in rows if r['slot'] not in PS.STARTERS],
        'projectedSet':total(lineup), 'projectedBest':total(best)}

def decided(schedule, ids, w):
    games = [g for g in schedule if g.get('matchupPeriodId') == w and (g.get('home') or {}).get('teamId') in ids and (g.get('away') or {}).get('teamId') in ids]
    return bool(games) and all(g.get('winner') in ('HOME', 'AWAY', 'TIE') for g in games)

def week_teams(base, ids, w, final, fetch, public, tp):
    p = fetch(VIEWS, w)
    board = public('scoreboard', {'dates':base['season'], 'seasontype':2, 'week':w, 'limit':100})
    valid, states = L.nfl_states(board, tp, w, base['season']); kick = kickoffs(board)
    abbr = {int(x['team']['id']):x['team'].get('abbreviation') for x in tp['sports'][0]['leagues'][0]['teams']}
    seen = {}
    for g in p.get('schedule', []):
        if g.get('matchupPeriodId') != w: continue
        mine = [(ids[s['teamId']], s) for s in (g.get('home') or {}, g.get('away') or {}) if s.get('teamId') in ids]
        for n, (tid, side) in enumerate(mine):
            C.require(tid not in seen, f'W{w}: {tid} appears in more than one matchup')
            seen[tid] = (mine[1-n][0] if len(mine) == 2 else None, side)
    out = {}
    for t in base['teams']:
        C.require(t['id'] in seen, f'W{w}: {t["id"]} has no matchup entry')
        opp, side = seen[t['id']]
        C.require('rosterForCurrentScoringPeriod' in side, f'W{w}: {t["id"]}: roster unavailable')
        rows = rows_of(side, w, t['id'], abbr, valid, states, kick)
        out[t['id']] = {'opponent':opp, **(final_team if final else current_team)(rows)}
    return out

def build(base, fetch=C.fetch, public=L.public_json, now=None, stored=None, info=None):
    C.require(base['season'] == C.SEASON, 'Canonical season mismatch')
    payload = fetch(['mSettings', 'mTeam', 'mMatchup', 'mMatchupScore'])
    ids = C.map_teams(base, payload['teams']); C.verify_schedule(base, payload, ids)
    cur = payload.get('status', {}).get('currentMatchupPeriod'); sched = payload.get('schedule', [])
    C.require(type(cur) is int and cur >= 1, 'ESPN current week unavailable')
    periods = [g['matchupPeriodId'] for g in sched if type(g.get('matchupPeriodId')) is int]; C.require(periods, 'ESPN schedule unavailable')
    upto = min(cur, max(periods)); done = {}
    for w in range(1, upto+1):
        done[w] = decided(sched, ids, w); C.require(done[w] or w == cur, f'W{w}: ESPN has not decided a week before the current one')
    kept = {int(w):v for w, v in ((stored or {}).get('weeks') or {}).items() if v['phase'] == 'final'}
    C.require(all(w <= upto and done[w] for w in kept), 'A stored final week is not final on ESPN')
    todo = [w for w in range(1, upto+1) if w not in kept]; stamp = stamp_of(now); tp = public('teams', {'limit':100}) if todo else None
    weeks = {str(w):kept[w] if w in kept else {'phase':'final' if done[w] else 'current', 'collectedAt':stamp, 'teams':week_teams(base, ids, w, done[w], fetch, public, tp)}
        for w in range(1, upto+1)}
    C.require(fetch(['mTeam']).get('status', {}).get('currentMatchupPeriod') == cur, 'ESPN changed during collection')
    doc = {'schemaVersion':1, 'season':base['season'], 'collectedAt':stamp, 'credit':PS.CREDIT, 'weeks':weeks}
    validate(doc, base)
    if info is not None: info['fetched'] = len(todo)
    return doc

def summary(doc, info):
    ws = doc['weeks']; fin = sum(v['phase'] == 'final' for v in ws.values()); cur = len(ws) if fin < len(ws) else None
    head = f'final 1-{fin}' if fin else 'final none'
    return f'PASS: lineups weeks 1-{len(ws)} ({head}' + (f', current {cur})' if cur else ')') + f'; fetched {info["fetched"]}; 12 teams each'

def collect(out, fetch=C.fetch, public=L.public_json, now=None, base=None, data=DATA):
    out = Path(out).resolve(); C.require(out != ROOT and ROOT not in out.parents, 'Output must be outside repository')
    base = base or json.loads(PS.BASE_FILE.read_text()); stored = None
    if Path(data).exists(): stored = PS.load_doc(data); validate(stored, base)  # present but invalid: fail, never rebuild silently
    info = {}; doc = build(base, fetch, public, now, stored, info)
    out.parent.mkdir(parents=True, exist_ok=True); out.write_text(dumps(doc))
    return summary(doc, info)


# ------------------------------------------------------- validate and install
def validate(doc, base=None):
    base = base or json.loads(PS.BASE_FILE.read_text()); ids = [t['id'] for t in base['teams']]; ok = C.require
    def keys(o, ks, label): ok(isinstance(o, dict) and set(o) == set(ks), f'{label}: unexpected or missing keys')
    def inn(x, coll): return isinstance(x, str) and x in coll
    def stamp_ok(x):
        if not (isinstance(x, str) and re.fullmatch(STAMP, x)): return False
        try: datetime.strptime(x, '%Y-%m-%dT%H:%M:%SZ'); return True
        except ValueError: return False
    def player(p, label, ks):
        keys(p, ks, label)
        if p['espnId'] is None: ok(all(p[k] is None for k in PFIELDS), label+': empty slot carries player fields'); return False
        ok(type(p['espnId']) is int and p['espnId'] != 0 and isinstance(p['name'], str) and p['name'].strip() == p['name'] != '', label+': espnId or name invalid')
        ok(inn(p['position'], PS.PID) and (p['nflTeam'] is None or (isinstance(p['nflTeam'], str) and re.fullmatch(r'[A-Za-z]{1,5}', p['nflTeam']))), label+': position or nflTeam invalid')
        ok(p['kickoff'] is None or stamp_ok(p['kickoff']), label+': kickoff invalid')
        ok((p['projection'] is None or num(p['projection'])) and (p['points'] is None or num(p['points'])), label+': not a finite number')
        ok(inn(p['status'], PS.STATUSES) and type(p['locked']) is bool, label+': status or locked invalid'); return True
    keys(doc, ('schemaVersion', 'season', 'collectedAt', 'credit', 'weeks'), 'file')
    ok(type(doc['schemaVersion']) is int and doc['schemaVersion'] == 1 and type(doc['season']) is int and doc['season'] == base['season'], 'schemaVersion or season mismatch')
    ok(doc['credit'] == PS.CREDIT and stamp_ok(doc['collectedAt']), 'credit or collectedAt invalid')
    ws = doc['weeks']; n = len(ws) if isinstance(ws, dict) else 0
    ok(n >= 1 and list(ws) == [str(i) for i in range(1, n+1)], 'weeks must be 1..N in order')
    for w, wk in ws.items():
        keys(wk, ('phase', 'collectedAt', 'teams'), 'week '+w)
        ok(wk['phase'] == 'final' or (wk['phase'] == 'current' and w == str(n)), f'week {w}: only the last week may be current')
        ok(stamp_ok(wk['collectedAt']), f'week {w}: collectedAt invalid')
        teams = wk['teams']; ok(isinstance(teams, dict) and list(teams) == ids, f'week {w}: teams must be exactly the 12 app teams')
        final = wk['phase'] == 'final'
        for tid, t in teams.items():
            label = f'W{w} {tid}'; keys(t, TEAM_KEYS, label)
            ok(t['opponent'] is None or (inn(t['opponent'], ids) and t['opponent'] != tid), label+': opponent invalid')
            for k in ('lineup', 'best', 'bench'): ok(isinstance(t[k], list), f'{label}: {k} is not a list')
            ok(len(t['lineup']) == 9 and len(t['best']) == 9, label+': lineup and best must have 9 slots'); seen = set(); counts = Counter()
            for e in t['lineup']:
                has = player(e, label+' lineup', LINE_KEYS); ok(inn(e['slot'], PS.STARTERS), label+': unknown lineup slot')
                if has: ok(PS.SID[e['slot']] in PS.ELIGIBLE[e['position']], label+': player not eligible for the slot'); ok(e['espnId'] not in seen, label+': player twice'); seen.add(e['espnId'])
                if final: ok(e['mark'] == 'set' and e['reason'] is None, label+': a final week holds set slots only')
                elif e['mark'] == 'set': ok(has and e['reason'] is None and not (not e['locked'] and e['status'] in PS.EXCLUDED), label+': set slot invalid')
                else:
                    ok(e['mark'] == 'assumed' and inn(e['reason'], REASONS), label+': mark or reason invalid')
                    ok(not has or (not e['locked'] and e['status'] not in PS.EXCLUDED), label+': assumed player unavailable')
                    if e['reason'] != 'EMPTY': counts[e['reason']] += 1
            ok(Counter(e['slot'] for e in t['lineup']) == Counter(SLOT_LIST), label+': slots must be QB, RB x2, WR x2, TE, FLEX, D/ST, K')
            back = Counter()
            for b in t['bench']:
                ok(player(b, label+' bench', LINE_KEYS) and b['mark'] is None and b['reason'] is None and inn(b['slot'], PS.SID), label+': bench entry invalid')
                ok(b['espnId'] not in seen, label+': player twice'); seen.add(b['espnId'])
                ok(not final or b['slot'] in ('BENCH', 'IR'), label+': a final week keeps only bench and IR players on the bench')
                if b['slot'] in PS.STARTERS: back[REASON.get(b['status'], 'BYE')] += 1
            ok(final or counts == back, label+': assumed reasons do not match the replaced starters')
            got = set()
            for b in t['best']:
                has = player(b, label+' best', BEST_KEYS); ok(inn(b['slot'], PS.STARTERS), label+': unknown best slot')
                if has: ok(PS.SID[b['slot']] in PS.ELIGIBLE[b['position']] and b['espnId'] in seen and b['espnId'] not in got, label+': best player invalid'); got.add(b['espnId'])
            ok(Counter(b['slot'] for b in t['best']) == Counter(SLOT_LIST), label+': best slots invalid')
            ok(all(num(t[k]) for k in ('projectedSet', 'projectedBest')) and t['projectedSet'] == total(t['lineup']) and t['projectedBest'] == total(t['best']), label+': totals do not match')
        ok(all(t['opponent'] is None or teams[t['opponent']]['opponent'] == tid for tid, t in teams.items()), f'week {w}: opponents are not symmetric')

def strip(doc):
    d = {k:v for k, v in doc.items() if k != 'collectedAt'}; d['weeks'] = {w:{k:v for k, v in wk.items() if k != 'collectedAt'} for w, wk in doc['weeks'].items()}
    return dumps(d)

def install(src, target=DATA, base=None):
    doc = PS.load_doc(src); validate(doc, base); target = Path(target)
    if target.exists():
        old = PS.load_doc(target); validate(old, base)
        for w, wk in old['weeks'].items():
            if wk['phase'] == 'final': C.require(w in doc['weeks'] and dumps(doc['weeks'][w]) == dumps(wk), 'A stored final week would change; install refused')
        if strip(old) == strip(doc): return 'unchanged'
    target.parent.mkdir(parents=True, exist_ok=True); target.write_text(dumps(doc))
    return 'installed'


# ------------------------------------------------------------------ self-test
def _base(): return PS._base()
def _ids(base): return {t['id']:i+1 for i, t in enumerate(base['teams'])}

PAST = {'wod':lambda r:r[10].update(proj=14.0),  # a bench RB beats the FLEX: best differs from the set lineup
        'doug':lambda r:r[4].update(inj='OUT'),   # an OUT starter in a finished week (ESPN's status is today's): stays a set starter
        'chuba':lambda r:r.pop(8)}                # no K: an empty set slot

def _roster(ti, tid, w):
    r = [dict(pos=p, slot=s, proj=round(v+0.1*ti+0.01*w, 2), pro=5+(ti*3+k+w) % 24, inj='INJURY_RESERVE' if s == 'IR' else None) for k, (p, s, v) in enumerate(PS.TEMPLATE)]
    PAST.get(tid, lambda r:None)(r); entries = []
    for k, x in enumerate(r):
        act = round(x['proj']*(0.8+0.05*((k+w+ti) % 5)), 2)
        entries.append(PS._entry(1000*(ti+1)+k+1, f'Player {20*ti+k+1}-{x["pos"]}', x['pos'], x['slot'], x['proj'], w, x['pro'], x['inj'], act))
    return {'rosterForCurrentScoringPeriod':{'entries':entries}}

def _kdate(w, k):
    dt = datetime(2026, 9, 10, 20, 20, tzinfo=timezone.utc)+timedelta(days=7*(w-1)+(3 if k else 0), minutes=5*k)
    return dt.strftime('%Y-%m-%dT%H:%MZ' if k % 2 == 0 else '%Y-%m-%dT%H:%M:%SZ')

def _lboard(w):
    if w == 16: b = copy.deepcopy(PS._board(16))
    else:
        ev = [{'competitions':[{'status':{'type':{'state':'post', 'completed':True}}, 'competitors':[{'team':{'id':str(i)}}, {'team':{'id':str(i+1)}}]}]} for i in range(1, 29, 2)]
        b = {'week':{'number':w}, 'season':{'year':2026, 'type':2}, 'events':ev}
    for k, ev in enumerate(b['events']):
        if k % 3 == 2: ev['competitions'][0]['date'] = _kdate(w, k)  # the date sits on the competition for every third game
        else: ev['date'] = _kdate(w, k)
    return b

def _league():
    """PS1's synthetic league (weeks 1-14 regular, 15 decided, 16 current) plus a one-sided W15 entry, rosters for weeks 1-15 and dated boards."""
    base = _base(); P = PS.synth(base); eid = _ids(base); back = {v:k for k, v in eid.items()}; idx = {t['id']:i for i, t in enumerate(base['teams'])}
    P['league']['schedule'].append({'matchupPeriodId':15, 'playoffTierType':'LOSERS_CONSOLATION_LADDER', 'home':{'teamId':eid['got']}, 'winner':'UNDECIDED'})
    weeks = {16:P['weeks'][16]}
    for w in range(1, 16):
        sched = [copy.deepcopy(g) for g in P['league']['schedule'] if g['matchupPeriodId'] == w]
        for g in sched:
            for k in ('home', 'away'):
                if g.get(k, {}).get('teamId') in back: g[k].update(_roster(idx[back[g[k]['teamId']]], back[g[k]['teamId']], w))
        weeks[w] = {'schedule':sched}
    P['weeks'] = weeks; P['boards'] = {w:_lboard(w) for w in range(1, 17)}
    for wk in weeks.values():  # real ESPN D/ST player ids are negative
        for g in wk['schedule']:
            for k in ('home', 'away'):
                for e in g.get(k, {}).get('rosterForCurrentScoringPeriod', {}).get('entries', []):
                    pl_ = e['playerPoolEntry']['player']
                    if pl_['defaultPositionId'] == PS.PID['D/ST']: e['playerId'] = pl_['id'] = -e['playerId']
    return P

def _mock(P, calls=None, pub=None):
    def fetch(views, week=None):
        if calls is not None: calls.append((tuple(views), week))
        return P['weeks'][week] if week is not None else P['league']
    def public(path, args):
        if pub is not None: pub.append((path, args.get('week')))
        return P['boards'][args['week']] if path == 'scoreboard' else P['teams']
    return fetch, public

NOW = PS.NOW
def _build(P, base=None, **kw):
    fetch, public = _mock(P); return build(base or _base(), fetch, public, NOW, **kw)

_CACHE = {}
def _built():
    if 'doc' not in _CACHE: _CACHE['doc'] = _build(_league())
    return copy.deepcopy(_CACHE['doc'])

def _ur(rs): return [dict(r, eid=-(100+i) if r['position'] == 'D/ST' else 100+i, pro=None, kick=None) for i, r in enumerate(rs)]
def _cur(rs): return current_team(_ur(rs))
def _fin(rs): return final_team(_ur(rs))
def _slot(t, slot): return [e for e in t['lineup'] if e['slot'] == slot]
def _lk(t, name, where='lineup'): return [e for e in t[where] if e['name'] == name]
def _nulls(e): return all(e[f] is None for f in PFIELDS)

CASES = []
def case(f): CASES.append(f); return f
def check(cond, msg='assertion failed'):
    if not cond: raise AssertionError(msg)
def raises(fn, *a, **kw):
    try: fn(*a, **kw)
    except C.CheckError: return True
    return False

@case
def _empty_slot():
    'an empty slot is assumed EMPTY and filled from the bench; one that no bench player can fill stays assumed with null player fields'
    t = _cur([r for r in PS._full() if r['name'] not in ('f1', 'k1')]); fx, k = _slot(t, 'FLEX')[0], _slot(t, 'K')[0]
    check(fx['mark'] == 'assumed' and fx['reason'] == 'EMPTY' and fx['name'] == 'bw' and fx['espnId'] is not None, fx)
    check(k['mark'] == 'assumed' and k['reason'] == 'EMPTY' and _nulls(k), k)
    check(len(t['lineup']) == 9 and sorted(b['name'] for b in t['bench']) == ['bq', 'br', 'bt'] and _nulls(t['best'][-1]) and t['best'][-1]['slot'] == 'K')

@case
def _bye():
    'a bye starter is assumed BYE, filled from the bench, and stays on the bench with its ESPN slot'
    rows = PS._full(); PS_t1 = next(r for r in rows if r['name'] == 't1'); PS_t1.update(game='bye', projection=0.0)
    t = _cur(rows); e = _slot(t, 'TE')[0]
    check(e['mark'] == 'assumed' and e['reason'] == 'BYE' and e['name'] == 'bt', e)
    b = _lk(t, 't1', 'bench')[0]; check(b['slot'] == 'TE' and b['mark'] is None and b['reason'] is None and not _lk(t, 't1'))
    check(all(x['mark'] == 'set' for x in t['lineup'] if x['slot'] != 'TE'))

@case
def _unlocked_out():
    'an unlocked OUT starter is assumed OUT (IR and SUSPENSION likewise) and stays on the bench with its ESPN slot'
    rows = PS._full(); next(r for r in rows if r['name'] == 'w2').update(status='OUT'); t = _cur(rows); e = _slot(t, 'WR')
    check([(x['name'], x['mark'], x['reason']) for x in e] == [('w1', 'set', None), ('bw', 'assumed', 'OUT')], e)
    check(_lk(t, 'w2', 'bench')[0]['slot'] == 'WR' and _lk(t, 'w2', 'bench')[0]['status'] == 'OUT')
    rows = PS._full(); next(r for r in rows if r['name'] == 'r2').update(status='INJURY_RESERVE'); next(r for r in rows if r['name'] == 'k1').update(status='SUSPENSION')
    t = _cur(rows); check(sorted(x['reason'] for x in t['lineup'] if x['mark'] == 'assumed') == ['IR', 'SUSPENSION'], t['lineup'])
    check(_nulls(_slot(t, 'K')[0]) and _slot(t, 'RB')[1]['name'] == 'br')

@case
def _locked_out():
    'a locked OUT starter is kept as set; a locked bench player never moves in'
    rows = PS._full(); next(r for r in rows if r['name'] == 'w2').update(status='OUT', game='final', locked=True); next(r for r in rows if r['name'] == 'bw').update(projection=30.0, game='in', locked=True)
    t = _cur(rows); e = _lk(t, 'w2')[0]
    check(e['mark'] == 'set' and e['locked'] is True and e['status'] == 'OUT' and all(x['mark'] == 'set' for x in t['lineup']) and not _lk(t, 'bw'), t['lineup'])

@case
def _questionable():
    'a questionable starter is kept as set (a doubtful one too)'
    rows = PS._full(); next(r for r in rows if r['name'] == 't1').update(status='QUESTIONABLE'); next(r for r in rows if r['name'] == 'w1').update(status='DOUBTFUL')
    t = _cur(rows); check(all(x['mark'] == 'set' and x['reason'] is None for x in t['lineup']) and _lk(t, 't1')[0]['status'] == 'QUESTIONABLE' and _lk(t, 'w1')[0]['status'] == 'DOUBTFUL')

@case
def _flex_fill():
    'a FLEX fill takes the best bench player of any FLEX position, and best never moves a set starter'
    rows = PS._full(); next(r for r in rows if r['name'] == 'f1').update(status='OUT'); t = _cur(rows); e = _slot(t, 'FLEX')[0]
    check((e['name'], e['mark'], e['reason'], e['position']) == ('bw', 'assumed', 'OUT', 'WR') and _lk(t, 'f1', 'bench')[0]['slot'] == 'FLEX', e)
    next(r for r in rows if r['name'] == 'br').update(projection=9.0); e = _slot(_cur(rows), 'FLEX')[0]; check(e['name'] == 'br' and e['position'] == 'RB', e)
    check(_cur(PS._full())['projectedSet'] == 99.5 and _cur(PS._full())['projectedBest'] == 99.5)

@case
def _dst_k():
    'D/ST and K slots are filled from the bench by their own position, and left null when the bench has none'
    rows = PS._full() + [PS._r('bd', 'D/ST', 'BENCH', 4.0), PS._r('bk', 'K', 'BENCH', 5.0)]
    next(r for r in rows if r['name'] == 'd1').update(status='OUT'); next(r for r in rows if r['name'] == 'k1').update(game='bye', projection=0.0)
    t = _cur(rows); d, k = _slot(t, 'D/ST')[0], _slot(t, 'K')[0]
    check((d['name'], d['reason'], k['name'], k['reason']) == ('bd', 'OUT', 'bk', 'BYE'), t['lineup'])
    rows = PS._full(); next(r for r in rows if r['name'] == 'd1').update(status='OUT'); t = _cur(rows); d = _slot(t, 'D/ST')[0]
    check(d['mark'] == 'assumed' and d['reason'] == 'OUT' and _nulls(d) and _slot(t, 'K')[0]['mark'] == 'set')

@case
def _duplicate_names():
    'two players with the same name are told apart by their ESPN id'
    rows = PS._full(); next(r for r in rows if r['name'] == 'w2').update(status='OUT')
    for r in rows:
        if r['name'] in ('bw', 'br'): r['name'] = 'dup'
    t = _cur(rows); e = _slot(t, 'WR')[1]; ids = {x['espnId'] for x in t['lineup']+t['bench'] if x['espnId'] is not None}
    check(e['position'] == 'WR' and e['name'] == 'dup' and len(ids) == 13 and len([x for x in t['bench'] if x['name'] == 'dup']) == 1, e)

@case
def _final_lineup():
    'a finished week keeps the actual starters, all set, with an empty starter slot set and null; best ignores lock and status'
    rows = PS._full(); w2 = next(r for r in rows if r['name'] == 'w2'); w2.update(status='OUT', game='final', locked=True)
    next(r for r in rows if r['name'] == 'bq').update(game='final', locked=True); rows = [r for r in rows if r['name'] != 'k1']
    t = _fin(rows)
    check(all(e['mark'] == 'set' and e['reason'] is None for e in t['lineup']) and _lk(t, 'w2')[0]['status'] == 'OUT' and _nulls(_slot(t, 'K')[0]), t['lineup'])
    check('w2' in [b['name'] for b in t['best']] and _lk(t, 'bq', 'bench')[0]['slot'] == 'BENCH' and sorted(b['slot'] for b in t['bench']) == ['BENCH']*4)
    check(len(t['best']) == 9 and _nulls(t['best'][-1]) and t['projectedSet'] == total(t['lineup']) and t['projectedBest'] == total(t['best']))

@case
def _regular_week():
    'a regular-season week (a NONE-tier week) gives all 12 teams a lineup of 9 set slots, and every finished week is final'
    d = _built(); check(validate(d) is None and list(d['weeks']) == [str(i) for i in range(1, 17)], list(d['weeks']))
    for w in range(1, 15):
        wk = d['weeks'][str(w)]; check(wk['phase'] == 'final' and len(wk['teams']) == 12, w)
        check(all(len(t['lineup']) == 9 and all(e['mark'] == 'set' for e in t['lineup']) for t in wk['teams'].values()), w)
    check(d['weeks']['15']['phase'] == 'final' and d['weeks']['16']['phase'] == 'current' and d['credit'] == PS.CREDIT)
    check(d['weeks']['3']['teams']['wod']['projectedBest'] > d['weeks']['3']['teams']['wod']['projectedSet'], 'wod: bench RB beats the FLEX')
    check(d['weeks']['3']['teams']['chuba']['lineup'][-1]['mark'] == 'set' and _nulls(d['weeks']['3']['teams']['chuba']['lineup'][-1]))

@case
def _bye_week_team():
    'a bye-week team (a one-sided entry) keeps its lineup and has opponent null, in a finished and in the current week'
    d = _built()
    for tid in ('got', 'doug'):
        t = d['weeks']['15']['teams'][tid]; check(t['opponent'] is None and len(t['lineup']) == 9 and len(t['best']) == 9, tid)
    check(d['weeks']['15']['teams']['wod']['opponent'] == 'ench' and d['weeks']['15']['teams']['ench']['opponent'] == 'wod')
    P = _league(); g = next(g for g in P['weeks'][16]['schedule'] if g['matchupPeriodId'] == 16 and g['playoffTierType'] != 'NONE' and g['home'].get('teamId') == _ids(_base())['wod'])
    P['weeks'][16]['schedule'].append({'matchupPeriodId':16, 'playoffTierType':g['playoffTierType'], 'home':g.pop('away'), 'winner':'UNDECIDED'})
    d = _build(P); t = d['weeks']['16']['teams']; check(t['wod']['opponent'] is None and t['doug']['opponent'] is None and len(t['doug']['lineup']) == 9 and validate(d) is None)

@case
def _current_week():
    'the current week marks set and assumed slots per ESPN: unlocked OUT, bye, empty slot, locked starter, questionable, doubtful'
    t = _built()['weeks']['16']['teams']
    a = lambda tid:[(e['slot'], e['reason'], e['name'] is not None) for e in t[tid]['lineup'] if e['mark'] == 'assumed']
    check(a('doug') == [('WR', 'OUT', True)] and a('nix') == [('TE', 'BYE', True)] and a('chuba') == [('K', 'EMPTY', False)] and a('meg') == [('FLEX', 'EMPTY', True)], (a('doug'), a('nix'), a('chuba'), a('meg')))
    check(a('wod') == [] and a('got') == [] and a('dak') == [] and a('oj') == [] and a('hot') == [], 'nothing else is assumed')
    qb = t['wow']['lineup'][0]; check(qb['mark'] == 'set' and qb['locked'] is True and qb['points'] is not None)
    check(_lk(t['doug'], next(e['name'] for e in t['doug']['bench'] if e['status'] == 'OUT'), 'bench')[0]['slot'] == 'WR')
    check({e['status'] for e in t['got']['lineup'] if e['mark'] == 'set'} >= {'DOUBTFUL', 'QUESTIONABLE'} and t['oj']['projectedBest'] > t['oj']['projectedSet'])
    check([e['kickoff'] for e in t['nix']['bench'] if e['slot'] == 'TE'] == [None] and all(e['kickoff'] for e in t['wod']['lineup']), 'kickoff: null on a bye only')

@case
def _espn_ids():
    'every espnId, name and slot in the output matches the ESPN roster entry it came from (12 teams)'
    P = _league(); d = _build(P); ids = _ids(_base()); n = 0
    for g in P['weeks'][16]['schedule']:
        if g['matchupPeriodId'] != 16 or g['playoffTierType'] == 'NONE': continue
        for k in ('home', 'away'):
            tid = next(t for t, i in ids.items() if i == g[k]['teamId']); want = {e['playerId']:e['playerPoolEntry']['player']['fullName'] for e in g[k]['rosterForCurrentScoringPeriod']['entries']}
            t = d['weeks']['16']['teams'][tid]; got = {e['espnId']:e['name'] for e in t['lineup']+t['bench'] if e['espnId'] is not None}
            check(got == want, tid); n += 1
    check(n == 12, n)

@case
def _negative_dst_ids():
    'negative ESPN D/ST ids are accepted by build and validate in every week, while espnId 0, True and "5" are still rejected'
    P = _league(); d = _build(P); n = 0
    for wk in d['weeks'].values():
        for t in wk['teams'].values():
            e = next(x for x in t['lineup'] if x['slot'] == 'D/ST'); b = next(x for x in t['best'] if x['slot'] == 'D/ST')
            check(type(e['espnId']) is int and e['espnId'] < 0 and e['espnId'] == b['espnId'] and e['position'] == 'D/ST', e); n += 1
    check(n == 16*12 and validate(d) is None, n)
    check(_slot(_cur(PS._full()), 'D/ST')[0]['espnId'] < 0, 'the unit helper gives D/ST a negative id')
    for bad in (0, True, '5', 5.0, None):
        for where in ('lineup', 'bench', 'best'):
            d = _build(P); t = d['weeks']['3']['teams']['wod']; e = t[where][0]
            e['espnId'] = bad; check(raises(validate, d), f'{bad!r} accepted in {where}')
    Q = _league(); next(e for e in Q['weeks'][3]['schedule'][0]['home']['rosterForCurrentScoringPeriod']['entries'] if e['lineupSlotId'] == PS.SID['QB']).update(playerId=0)
    check(raises(_build, Q), 'a real player with id 0 is refused')
    R = _league(); es = R['weeks'][3]['schedule'][0]['home']['rosterForCurrentScoringPeriod']['entries']; es[1]['playerId'] = es[0]['playerId']
    check(raises(_build, R), 'a duplicate id is refused')

@case
def _kickoff():
    'kickoff is normalised to YYYY-MM-DDTHH:MM:SSZ from either date form, and is null for a bye, an unknown game or an unreadable date'
    check(norm_kick('2026-09-10T20:20Z') == '2026-09-10T20:20:00Z' and norm_kick('2026-09-10T20:20:05Z') == '2026-09-10T20:20:05Z' and norm_kick('2026-09-10T20:20:05.000Z') == '2026-09-10T20:20:05Z')
    check(all(norm_kick(x) is None for x in ('2026-13-40T20:20Z', '2026-09-10 20:20', '2026-09-10', None, 5, '2026-09-10T20:20+00:00')))
    b = {'events':[{'date':'2026-09-10T20:20Z', 'competitions':[{'competitors':[{'team':{'id':'1'}}, {'team':{'id':'2'}}]}]}, {'competitions':[{'date':'bad', 'competitors':[{'team':{'id':'3'}}, {'team':{'id':'4'}}]}]}]}
    check(kickoffs(b) == {1:'2026-09-10T20:20:00Z', 2:'2026-09-10T20:20:00Z', 3:None, 4:None}, kickoffs(b))
    d = _built(); es = [e for t in d['weeks']['16']['teams'].values() for e in t['lineup']+t['bench'] if e['name']]; bye = PS._abbr(31)
    check(all(re.fullmatch(STAMP, e['kickoff']) for e in es if e['nflTeam'] != bye) and {e['kickoff'] for e in es if e['nflTeam'] == bye} == {None}, 'the bye team has no kickoff')

@case
def _merging():
    'merging keeps stored final weeks byte-identical, never fetches a final week again, refetches the current week and stores a current week that became final as final'
    P = _league(); base = _base(); calls, pub, info1, info2, info3, info4 = [], [], {}, {}, {}, {}; fetch, public = _mock(P, calls, pub)
    d1 = build(base, fetch, public, NOW, None, info1)
    check(info1['fetched'] == 16 and sorted(w for _, w in calls if w is not None) == list(range(1, 17)), 'the first run fetches weeks 1-16'); calls.clear(); pub.clear()
    P['weeks'][3]['schedule'][0]['home']['rosterForCurrentScoringPeriod']['entries'].clear()  # a changed week 3 must not be read again
    d2 = build(base, fetch, public, '2026-12-25T15:00:00Z', d1, info2)
    check(sorted(w for _, w in calls if w is not None) == [16] and info2['fetched'] == 1 and pub == [('teams', None), ('scoreboard', 16)], (calls, pub))
    check(all(d2['weeks'][str(w)] is d1['weeks'][str(w)] and dumps(d2['weeks'][str(w)]) == dumps(d1['weeks'][str(w)]) for w in range(1, 16)), 'stored final weeks changed')
    check(d2['weeks']['16']['collectedAt'] == '2026-12-25T15:00:00Z' and d1['weeks']['16']['collectedAt'] == '2026-12-24T15:00:00Z' and d2['collectedAt'] == '2026-12-25T15:00:00Z' and validate(d2) is None)
    calls.clear(); pub.clear()
    for g in P['league']['schedule']:
        if g['matchupPeriodId'] == 16 and g['playoffTierType'] != 'NONE': g['winner'] = 'HOME'
    d3 = build(base, fetch, public, '2026-12-26T15:00:00Z', d2, info3)
    check(d3['weeks']['16']['phase'] == 'final' and all(v['phase'] == 'final' for v in d3['weeks'].values()) and sorted(w for _, w in calls if w is not None) == [16] and validate(d3) is None)
    check(summary(d3, info3) == 'PASS: lineups weeks 1-16 (final 1-16); fetched 1; 12 teams each' and all(e['mark'] == 'set' for t in d3['weeks']['16']['teams'].values() for e in t['lineup']))
    calls.clear(); d4 = build(base, fetch, public, '2026-12-27T15:00:00Z', d3, info4)
    check(calls == [(('mSettings', 'mTeam', 'mMatchup', 'mMatchupScore'), None), (('mTeam',), None)] and info4['fetched'] == 0 and strip(d4) == strip(d3), calls)

@case
def _stored_file():
    'a stored file that is present but invalid fails the run and is never rebuilt; a valid one is merged; the output stays outside the repository'
    P = _league(); fetch, public = _mock(P)
    with tempfile.TemporaryDirectory() as tmp:
        tmp = Path(tmp); out, data = tmp/'out.json', tmp/'lineups.json'
        data.write_text('not json'); check(raises(collect, out, fetch, public, NOW, None, data) and not out.exists() and data.read_text() == 'not json')
        bad = _built(); del bad['credit']; data.write_text(dumps(bad)); check(raises(collect, out, fetch, public, NOW, None, data) and not out.exists())
        data.unlink(); line = collect(out, fetch, public, NOW, None, data); check(line == 'PASS: lineups weeks 1-16 (final 1-15, current 16); fetched 16; 12 teams each' and validate(PS.load_doc(out)) is None, line)
        data.write_text(out.read_text()); out.unlink(); line = collect(out, fetch, public, NOW, None, data); check(line.endswith('fetched 1; 12 teams each'), line)
    def boom(*a, **k): raise AssertionError('fetch must not run')
    target = ROOT/'data'/'lineups-selftest-must-not-exist.json'
    for p in (target, ROOT, ROOT/'scripts'/'x.json'): check(raises(collect, p, boom, boom, NOW))
    check(not target.exists())

@case
def _install():
    'install writes, reports unchanged when only collectedAt moves, rewrites on a real change, and refuses to change a stored final week'
    d = _built()
    with tempfile.TemporaryDirectory() as tmp:
        tmp = Path(tmp); src, target = tmp/'in.json', tmp/'data'/'lineups.json'
        src.write_text(dumps(d)); check(install(src, target) == 'installed' and target.exists()); before = target.read_text()
        e = copy.deepcopy(d); e['collectedAt'] = '2026-12-25T00:00:00Z'; e['weeks']['16']['collectedAt'] = '2026-12-25T00:00:00Z'; src.write_text(dumps(e))
        check(install(src, target) == 'unchanged' and target.read_text() == before, 'collectedAt must not cause a write')
        e['weeks']['16']['teams']['wod']['bench'][0]['points'] = 1.5; src.write_text(dumps(e))
        check(install(src, target) == 'installed' and '2026-12-25T00:00:00Z' in target.read_text() and install(src, target) == 'unchanged')
        kept = target.read_text(); f = copy.deepcopy(e); f['weeks']['3']['teams']['wod']['bench'][0]['points'] = 1.5; src.write_text(dumps(f))
        check(raises(install, src, target) and target.read_text() == kept, 'a changed final week must be refused')
        g = copy.deepcopy(e); del g['weeks']['16']['teams']['oj']; src.write_text(dumps(g)); check(raises(install, src, target) and target.read_text() == kept)
        src.write_text('not json'); check(raises(install, src, target) and target.read_text() == kept)
        target.write_text('broken'); src.write_text(dumps(e)); check(raises(install, src, target) and target.read_text() == 'broken', 'an invalid stored file is never overwritten')

def _w16(P, home):
    return next(g for g in P['weeks'][16]['schedule'] if g['matchupPeriodId'] == 16 and g['playoffTierType'] != 'NONE' and g['home'].get('teamId') == _ids(_base())[home])

@case
def _failures():
    'a team missing from a week FAILs, a doubled team FAILs, an undecided week before the current one FAILs, and a changed currentMatchupPeriod on the closing re-read FAILs'
    P = _league(); P['weeks'][16]['schedule'].remove(_w16(P, 'wod')); check(raises(_build, P), 'missing team in the current week')
    P = _league(); P['weeks'][5]['schedule'].pop(); check(raises(_build, P), 'missing team in a finished week')
    P = _league(); g = _w16(P, 'wod'); del g['home']['rosterForCurrentScoringPeriod']; check(raises(_build, P), 'team without a roster')
    P = _league(); x = copy.deepcopy(_w16(P, 'got')); del x['away']; P['weeks'][16]['schedule'].append(x); check(raises(_build, P), 'doubled team')
    P = _league(); next(g for g in P['league']['schedule'] if g['matchupPeriodId'] == 15 and 'away' in g)['winner'] = 'UNDECIDED'; check(raises(_build, P), 'undecided week before the current one')
    P = _league(); fetch, public = _mock(P)
    def moving(views, week=None):
        if week is None and list(views) == ['mTeam']: late = copy.deepcopy(P['league']); late['status']['currentMatchupPeriod'] = 17; return late
        return fetch(views, week)
    check(raises(build, _base(), moving, public, NOW), 'mismatch accepted')
    P = _league(); P['league']['status']['currentMatchupPeriod'] = 'x'; check(raises(_build, P), 'bad current week')
    P = _league()
    for g in P['league']['schedule']:
        if g['matchupPeriodId'] == 16 and g['playoffTierType'] != 'NONE': g['winner'] = 'HOME'
    stored = _build(P); check(stored['weeks']['16']['phase'] == 'final' and raises(_build, _league(), stored=stored), 'a stored final week ESPN no longer shows as decided')

@case
def _ps1_consistency():
    'PS1 consistency: on PS1 own synthetic week 16 every team best lineup (slot, name, projection, locked) equals the committed PS1 fixture check.best for 12/12 teams'
    base = _base(); P = PS.synth(base); fetch, public = PS.mock(P); ids = C.map_teams(base, P['league']['teams'])
    ts = week_teams(base, ids, 16, False, fetch, public, public('teams', {})); ref = json.loads((ROOT/'scripts/fixtures/postseason/postseason-2026.json').read_text())['lineups']; n = 0
    for tid, t in ts.items():
        mine = [(b['slot'], b['name'], b['projection'], b['locked']) for b in t['best'] if b['espnId'] is not None]
        check(mine == [(b['slot'], b['name'], b['projection'], b['locked']) for b in ref[tid]['check']['best']], f'{tid} differs from PS1'); n += 1
    check(n == 12 == len(ref), n)

@case
def _validate_rejects():
    'validate rejects an unknown or missing key at every level, a wrong team set, 8 slots, an ineligible slot, espnId twice, NaN, a set unlocked OUT starter in a current week and an assumed slot in a final week'
    check(validate(_built()) is None)
    def at(d, w, tid): return d['weeks'][str(w)]['teams'][tid]
    muts = [lambda d:d.update(extra=1), lambda d:d.pop('credit'), lambda d:d['weeks']['3'].update(extra=1), lambda d:d['weeks']['3'].pop('phase'), lambda d:at(d, 3, 'wod').update(extra=1), lambda d:at(d, 3, 'wod').pop('best'),
        lambda d:at(d, 3, 'wod')['lineup'][0].update(extra=1), lambda d:at(d, 3, 'wod')['lineup'][0].pop('mark'), lambda d:at(d, 3, 'wod')['best'][0].update(extra=1), lambda d:at(d, 3, 'wod')['best'][0].pop('slot'),
        lambda d:at(d, 3, 'wod')['bench'][0].update(extra=1), lambda d:at(d, 3, 'wod')['bench'][0].pop('espnId'),
        lambda d:d['weeks']['16']['teams'].pop('oj'), lambda d:d['weeks']['16']['teams'].update(zzz=at(d, 16, 'oj')), lambda d:d['weeks']['16'].update(teams=dict(reversed(list(d['weeks']['16']['teams'].items())))),
        lambda d:at(d, 3, 'wod')['lineup'].pop(), lambda d:at(d, 3, 'wod')['best'].pop(),
        lambda d:at(d, 3, 'wod')['lineup'][0].update(position='RB'), lambda d:at(d, 3, 'wod')['lineup'][1].update(slot='QB'),
        lambda d:at(d, 3, 'wod')['lineup'][1].update(espnId=at(d, 3, 'wod')['lineup'][0]['espnId']), lambda d:at(d, 3, 'wod')['bench'][0].update(espnId=at(d, 3, 'wod')['lineup'][0]['espnId']),
        lambda d:at(d, 3, 'wod')['best'][1].update(espnId=at(d, 3, 'wod')['best'][0]['espnId']), lambda d:at(d, 3, 'wod')['best'][0].update(espnId=999999),
        lambda d:at(d, 3, 'wod')['lineup'][0].update(projection=float('nan')), lambda d:at(d, 3, 'wod')['lineup'][0].update(projection=float('inf')), lambda d:at(d, 3, 'wod')['lineup'][0].update(points=True),
        lambda d:at(d, 3, 'wod').update(projectedSet=1.0), lambda d:at(d, 3, 'wod').update(projectedBest=at(d, 3, 'wod')['projectedBest']+0.5),
        lambda d:at(d, 16, 'wod')['lineup'][0].update(status='OUT', locked=False),
        lambda d:at(d, 3, 'wod')['lineup'][0].update(mark='assumed', reason='BYE'), lambda d:at(d, 3, 'wod')['bench'][0].update(slot='QB'),
        lambda d:at(d, 16, 'nix')['lineup'][5].update(reason='OUT'), lambda d:at(d, 16, 'nix')['lineup'][5].update(reason='BOGUS'), lambda d:at(d, 16, 'nix')['lineup'][5].update(reason=None),
        lambda d:at(d, 16, 'doug')['lineup'][4].update(locked=True), lambda d:at(d, 16, 'wod')['lineup'][0].update(mark='assumed', reason='BYE'),
        lambda d:at(d, 16, 'chuba')['lineup'][-1].update(name='x'), lambda d:at(d, 16, 'wod')['lineup'][0].update(kickoff='2026-09-10'), lambda d:at(d, 16, 'wod')['lineup'][0].update(status='SORE'),
        lambda d:at(d, 16, 'wod').update(opponent='ench'), lambda d:at(d, 16, 'wod').update(opponent='wod'),
        lambda d:d['weeks'].pop('3'), lambda d:d['weeks']['3'].update(phase='current'), lambda d:d['weeks']['16'].update(phase='draft'), lambda d:d['weeks']['3'].update(collectedAt='2026-12-24'),
        lambda d:d.update(collectedAt='2026-12-24T15:00:00+00:00'), lambda d:d.update(credit='x'), lambda d:d.update(schemaVersion=2), lambda d:d.update(season=2025), lambda d:d.update(weeks={})]
    for k, m in enumerate(muts):
        d = _built(); m(d); check(raises(validate, d), f'mutation {k} accepted')

@case
def _validate_marks():
    'validate accepts the rule in a current week: set with a player, assumed with a reason, and rejects a set slot without a player'
    d = _built(); t = d['weeks']['16']['teams']['chuba']; k = t['lineup'][-1]; check(k['mark'] == 'assumed' and k['reason'] == 'EMPTY' and _nulls(k) and validate(d) is None)
    k.update(mark='set', reason=None); check(raises(validate, d), 'a set slot needs a player in a current week')
    d = _built(); check(_nulls(d['weeks']['3']['teams']['chuba']['lineup'][-1]) and validate(d) is None, 'an empty set slot is allowed in a final week')
    d = _built(); e = d['weeks']['16']['teams']['meg']['lineup']; f = next(x for x in e if x['reason'] == 'EMPTY'); f.update(locked=True); check(raises(validate, d), 'an assumed player must be unlocked')

@case
def _summary_clean():
    'the collector summary line and the written file carry no names, cookies or credentials'
    P = _league(); fetch, public = _mock(P)
    with tempfile.TemporaryDirectory() as tmp:
        out = Path(tmp)/'o.json'; line = collect(out, fetch, public, NOW, None, Path(tmp)/'none.json'); text = out.read_text()
    check(not re.search(r'cookie|swid|espn_s2|\x00', text, re.I), 'credentials or id suffixes in the file')
    check(not re.search(r'cookie|swid|espn_s2|Player', line, re.I) and line.startswith('PASS: lineups weeks 1-16 (final 1-15, current 16); fetched 16; 12 teams each'), line)

@case
def _fixture():
    'the committed fixture equals the build on the synthetic league and passes --validate'
    got = PS.load_doc(FIXTURE); check(got == _built(), 'fixture differs from the build; run runs/FFFL-PO1/make-lineups-fixture.py')
    check(validate(got) is None and got['collectedAt'] == '2026-12-24T15:00:00Z' and FIXTURE.read_text() == dumps(_built()) and not re.search(r'cookie|swid|espn_s2', FIXTURE.read_text(), re.I))

def self_test():
    failed = 0
    for f in CASES:
        try: f(); print('PASS: '+f.__doc__)
        except Exception as e: failed += 1; print(f'FAIL: {f.__doc__}: {type(e).__name__} {str(e)[:200]}')
    print(f'{len(CASES)-failed}/{len(CASES)} self-test cases passed')
    return 1 if failed else 0


def main(argv):
    if argv == ['--self-test']: return self_test()
    if len(argv) == 2 and argv[0] == '--validate': validate(PS.load_doc(argv[1])); print('PASS: schema valid'); return 0
    if len(argv) == 2 and argv[0] == '--install': print('PASS: '+install(argv[1])); return 0
    C.require(len(argv) == 1 and not argv[0].startswith('--'), 'Expected temporary output file, --install, --validate or --self-test')
    print(collect(argv[0])); return 0

if __name__ == '__main__':
    try: sys.exit(main(sys.argv[1:]))
    except C.CheckError as e: sys.exit('FAIL: '+str(e))
    except Exception: sys.exit('FAIL: Unexpected response/schema or local file error; no raw response logged.')
