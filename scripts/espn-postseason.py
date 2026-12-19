#!/usr/bin/env python3
"""Collect the post-season bracket, each team's current-week roster and a best-lineup check by ESPN projection.
No AI, no raw responses, cookies or player names logged. Modes: <out file> | --install <file> | --validate <file> | --self-test."""
import copy
import importlib.util
import itertools
import json
import random
import re
import sys
import tempfile
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
def load(name, file):
    spec = importlib.util.spec_from_file_location(name, ROOT/'scripts'/file)
    mod = importlib.util.module_from_spec(spec); spec.loader.exec_module(mod); return mod
L = load('live', 'espn-live-preview.py')
C = L.C  # espn-collector, the same module (and CheckError class) the live preview uses
A = load('analytics', 'front-office-analytics.py')
BASE_FILE = ROOT/'data/season-2026.json'
DATA = ROOT/'data/postseason-2026.json'
FIXTURE = ROOT/'scripts/fixtures/postseason/postseason-2026.json'
CREDIT = 'Data: ESPN Fantasy Football'
TIERS = ('WINNERS_BRACKET', 'WINNERS_CONSOLATION_LADDER', 'LOSERS_CONSOLATION_LADDER', 'OTHER')
POS = {1:'QB', 2:'RB', 3:'WR', 4:'TE', 5:'K', 16:'D/ST'}
PID = {v:k for k, v in POS.items()}
SLOT = {0:'QB', 2:'RB', 4:'WR', 6:'TE', 16:'D/ST', 17:'K', 23:'FLEX', 20:'BENCH', 21:'IR'}
SID = {v:k for k, v in SLOT.items()}
ELIGIBLE = {'QB':(0,), 'RB':(2, 23), 'WR':(4, 23), 'TE':(6, 23), 'K':(17,), 'D/ST':(16,)}
ORDER = (0, 2, 4, 6, 23, 16, 17)  # lineup order: QB, RB, WR, TE, FLEX, D/ST, K
STARTERS = tuple(SLOT[s] for s in ORDER)
RANK = {SLOT[s]:i for i, s in enumerate(ORDER)}; RANK.update(BENCH=7, IR=8)
STATUS_KEEP = ('QUESTIONABLE', 'DOUBTFUL', 'OUT', 'INJURY_RESERVE', 'SUSPENSION')
STATUSES = ('ACTIVE',) + STATUS_KEEP + ('OTHER',)
EXCLUDED = ('OUT', 'INJURY_RESERVE', 'SUSPENSION')
PHASES = ('pre', 'in', 'final', 'bye', 'unknown')
FLAGS = ('MUST_CHANGE', 'DOUBTFUL', 'QUESTIONABLE', 'BYE', 'EMPTY', 'NO_PROJECTION')
TOTAL_SLOTS = sum(A.SLOTS.values())
num = C.numeric
def rnd(x): return round(x, 2) + 0.0
def dumps(doc): return json.dumps(doc, allow_nan=False)+'\n'


# ---------------------------------------------------------------- collection
def tier_of(raw):
    if raw in TIERS[:3]: return raw, None
    return 'OTHER', raw if isinstance(raw, str) and re.fullmatch(r'[A-Z_]{1,50}', raw) else None

def game_points(side):
    for k in ('totalPoints', 'totalPointsLive'):
        if num(side.get(k)): return rnd(side[k])
    return None

def bracket_of(payload, ids, last):
    weeks = {}
    for g in payload.get('schedule', []):
        w = g.get('matchupPeriodId')
        if type(w) is not int or w <= last or g.get('playoffTierType') == 'NONE': continue
        h, a = g.get('home') or {}, g.get('away') or {}
        tier, raw = tier_of(g.get('playoffTierType'))
        weeks.setdefault(w, []).append({'tier':tier, 'tierRaw':raw, 'home':ids.get(h.get('teamId')), 'away':ids.get(a.get('teamId')),
            'homePoints':game_points(h), 'awayPoints':game_points(a), 'winner':g['winner'] if g.get('winner') in ('HOME', 'AWAY', 'TIE') else None})
    for games in weeks.values(): games.sort(key=lambda x:(TIERS.index(x['tier']), x['home'] or '', x['away'] or ''))
    return [{'week':w, 'games':weeks[w]} for w in sorted(weeks)]

def status_of(player):
    s = player.get('injuryStatus')
    if s is None or s in ('ACTIVE', 'NORMAL'): return 'ACTIVE'
    return s if s in STATUS_KEEP else 'OTHER'

def roster_rows(side, week, tid, abbr, valid, states):
    C.occupied_starters(side, week, tid)  # shape, capacity and duplicate checks
    rows = []
    for e in side['rosterForCurrentScoringPeriod']['entries']:
        pool = e.get('playerPoolEntry') or {}; player = pool.get('player') or {}
        pid = e.get('playerId', pool.get('id', player.get('id')))
        if type(pid) is int and pid == 0 and not player and not pool.get('stats'): continue  # empty placeholder
        slot = SLOT.get(e['lineupSlotId']); pos = POS.get(player.get('defaultPositionId')); name = player.get('fullName')
        C.require(slot is not None, f'W{week}: {tid}: unknown lineup slot')
        C.require(pos is not None, f'W{week}: {tid}: unknown player position')
        C.require(isinstance(name, str) and name.strip(), f'W{week}: {tid}: player name missing')
        pro = player.get('proTeamId')
        game = (states[pro][0] if states[pro][0] in ('pre', 'in', 'final') else 'unknown') if pro in states else 'bye' if pro in valid else 'unknown'
        ab = abbr.get(pro) if pro in valid else None
        proj = C.player_projection(e, week); pts = L.explicit_actual(e, week)[0]
        rows.append({'name':name.strip(), 'position':pos, 'nflTeam':ab if isinstance(ab, str) and re.fullmatch(r'[A-Za-z]{1,5}', ab) else None,
            'slot':slot, 'projection':rnd(proj) if num(proj) else None, 'points':rnd(pts) if num(pts) else None,
            'status':status_of(player), 'game':game, 'locked':game in ('in', 'final')})
    rows.sort(key=lambda r:(RANK[r['slot']], r['name']))
    return rows

def val(r): return 0. if r['game'] == 'bye' or not num(r['projection']) else r['projection']

def check_lineup(rows, slots=A.SLOTS):
    """Best lineup by ESPN projection from unlocked, available players; locked starters keep their slot."""
    rem = dict(slots); total = sum(slots.values())
    cur = [i for i, r in enumerate(rows) if r['slot'] in STARTERS]
    locked = [i for i in cur if rows[i]['locked']]
    curset = {i for i in cur if not rows[i]['locked']}
    for i in locked:
        s = SID[rows[i]['slot']]; C.require(rem.get(s, 0) > 0, 'Lineup slot overfilled'); rem[s] -= 1
    live = {s:n for s, n in rem.items() if n > 0}; need = sum(live.values())
    cands = [i for i, r in enumerate(rows) if r['slot'] in STARTERS+('BENCH',) and not r['locked'] and r['status'] not in EXCLUDED]
    def solve(dummies):
        ents = [{'playerId':i, 'role':'starter' if i in curset else 'bench', 'eligibleSlots':ELIGIBLE[rows[i]['position']]} for i in cands]
        vals = {i:val(rows[i]) + (1e-6 if i in curset else 0.) + (1000. if dummies else 0.) for i in cands}  # tie-break toward the current lineup; real players beat empties
        for k in range(dummies): ents.append({'playerId':-1-k, 'role':'bench', 'eligibleSlots':tuple(live)}); vals[-1-k] = 0.
        return A.optimal(ents, vals, live)
    res = solve(0) or solve(need)
    picks = [(SLOT[a['slot']], a['playerId']) for a in res['assignment']] + [(rows[i]['slot'], i) for i in locked]
    best = sorted(((s, i) for s, i in picks if i >= 0), key=lambda t:(RANK[t[0]], -val(rows[t[1]]), rows[t[1]]['name']))
    empty = sorted((s for s, i in picks if i < 0), key=RANK.get)
    inb = {i for _, i in best}; bslot = {i:s for s, i in best}
    outs = sorted((i for i in curset if i not in inb), key=lambda i:(RANK[rows[i]['slot']], rows[i]['name']))
    moves = []
    for s, i in ((s, i) for s, i in best if i not in cur):
        o = next((o for o in outs if SID[s] in ELIGIBLE[rows[o]['position']]), outs[0] if outs else None)
        if o is not None: outs.remove(o)
        moves.append({'slot':s, 'in':rows[i]['name'], 'out':rows[o]['name'] if o is not None else None})
    moves += [{'slot':rows[o]['slot'], 'in':None, 'out':rows[o]['name']} for o in outs]
    flags = []
    for i in sorted(set(cur) | inb):
        r = rows[i]; slot = r['slot'] if i in cur else bslot[i]; free = not r['locked']; got = []
        if free and i in curset and r['status'] in EXCLUDED: got.append('MUST_CHANGE')
        if free and r['status'] in ('DOUBTFUL', 'QUESTIONABLE'): got.append(r['status'])
        if r['game'] == 'bye': got.append('BYE')
        if not num(r['projection']) and r['game'] != 'bye': got.append('NO_PROJECTION')
        flags += [{'name':r['name'], 'slot':slot, 'flag':f, 'inBest':i in inb} for f in got]
    for s in ORDER:
        flags += [{'name':None, 'slot':SLOT[s], 'flag':'EMPTY', 'inBest':False} for _ in range(slots.get(s, 0) - sum(rows[i]['slot'] == SLOT[s] for i in cur))]
    flags.sort(key=lambda f:(FLAGS.index(f['flag']), RANK[f['slot']], f['name'] or ''))
    # An unlocked starter who is OUT, on IR or suspended will not play, so he counts 0 in the current total.
    curp, bestp = rnd(sum(0. if i in curset and rows[i]['status'] in EXCLUDED else val(rows[i]) for i in cur)), rnd(sum(val(rows[i]) for i in inb))
    return {'currentProjected':curp, 'bestProjected':bestp, 'gain':rnd(bestp-curp),
        'best':[{'slot':s, 'name':rows[i]['name'], 'projection':rows[i]['projection'], 'locked':rows[i]['locked']} for s, i in best],
        'moves':moves, 'flags':flags, 'emptyInBest':empty}

def side_total(side, key):
    return rnd(side[key]) if num(side.get(key)) else None

def week_lineups(base, ids, week, fetch, public):
    p = fetch(['mTeam', 'mRoster', 'mMatchupScore', 'mBoxscore', 'mScoreboard'], week)
    season = base['season']
    board = public('scoreboard', {'dates':season, 'seasontype':2, 'week':week, 'limit':100}); teams = public('teams', {'limit':100})
    valid, states = L.nfl_states(board, teams, week, season)
    abbr = {int(x['team']['id']):x['team'].get('abbreviation') for x in teams['sports'][0]['leagues'][0]['teams']}
    out = {}; seen = set()
    for g in p.get('schedule', []):
        if g.get('matchupPeriodId') != week or g.get('playoffTierType') == 'NONE': continue
        mine = [(ids[s['teamId']], s) for s in (g.get('home') or {}, g.get('away') or {}) if s.get('teamId') in ids]
        for n, (tid, side) in enumerate(mine):
            C.require(tid not in seen, f'W{week}: {tid} appears in more than one matchup')
            seen.add(tid)
            if len(mine) == 1 and 'rosterForCurrentScoringPeriod' not in side: continue  # a bye without roster data has no lineup
            opp, other = mine[1-n] if len(mine) == 2 else (None, {})
            rows = roster_rows(side, week, tid, abbr, valid, states)
            out[tid] = {'week':week, 'opponent':opp, 'points':side_total(side, 'totalPointsLive'), 'opponentPoints':side_total(other, 'totalPointsLive'),
                'projected':side_total(side, 'totalProjectedPointsLive'), 'opponentProjected':side_total(other, 'totalProjectedPointsLive'),
                'roster':rows, 'check':check_lineup(rows)}
    C.require(out, f'W{week}: no team lineups in the post-season matchups')
    return {t['id']:out[t['id']] for t in base['teams'] if t['id'] in out}

def build(base, fetch=C.fetch, public=L.public_json, now=None, info=None):
    last = base['regularSeasonWeeks']
    C.require(base['season'] == C.SEASON, 'Canonical season mismatch')
    C.require(base['completedWeek'] >= last, 'Regular season in progress')
    payload = fetch(['mSettings', 'mTeam', 'mMatchup', 'mMatchupScore'])
    ids = C.map_teams(base, payload['teams']); C.verify_schedule(base, payload, ids)
    seeds = {}; records = []
    for t in payload['teams']:
        s = t.get('playoffSeed'); seeds[ids[t['id']]] = s if type(s) is int and s > 0 else None
        rec = (t.get('record') or {}).get('overall') or {}
        if all(type(rec.get(k)) is int for k in ('wins', 'losses', 'ties')): records.append(rec['wins']+rec['losses']+rec['ties'])
    current = payload.get('status', {}).get('currentMatchupPeriod')
    C.require(type(current) is int, 'ESPN current week unavailable')
    bracket = bracket_of(payload, ids, last); games = [g for w in bracket for g in w['games']]
    # Final: every two-sided game is decided and the last week has no one-sided or undecided slot (earlier byes don't block it).
    final = bool(games) and all(g['winner'] for g in games if g['home'] and g['away']) and all(g['home'] and g['away'] for g in bracket[-1]['games'])
    week = current if not final and current in {w['week'] for w in bracket} else None
    lineups = week_lineups(base, ids, week, fetch, public) if week is not None else {}
    C.require(fetch(['mTeam']).get('status', {}).get('currentMatchupPeriod') == current, 'ESPN changed during collection')
    stamp = now if isinstance(now, str) else (now or datetime.now(timezone.utc)).replace(microsecond=0).isoformat()
    doc = {'schemaVersion':1, 'season':base['season'], 'collectedAt':stamp, 'currentWeek':week, 'final':final, 'credit':CREDIT,
        'teams':{t['id']:{'name':t['name'], 'seed':seeds[t['id']]} for t in base['teams']}, 'bracket':bracket, 'lineups':lineups}
    validate(doc, base)
    if info is not None: info['records'] = records
    return doc

def summary(doc, info):
    count = {t:0 for t in TIERS}
    for w in doc['bracket']:
        for g in w['games']: count[g['tier']] += 1
    tiers = ', '.join(f'{t}={n}' for t, n in count.items() if n) or 'none'
    rec = info.get('records') or []
    head = f'W{doc["currentWeek"]} collected' if doc['currentWeek'] is not None else 'final bracket collected' if doc['final'] else 'bracket collected (no current week)'
    return f'PASS: post-season {head}; tiers {tiers}; lineups {len(doc["lineups"])}/12; ESPN records count '+(f'{min(rec)}-{max(rec)}' if rec else 'n/a')+' games'

def collect(out, fetch=C.fetch, public=L.public_json, now=None, base=None):
    out = Path(out).resolve(); C.require(out != ROOT and ROOT not in out.parents, 'Output must be outside repository')
    base = base or json.loads(BASE_FILE.read_text())
    if base['completedWeek'] < base['regularSeasonWeeks']: return 'SKIP: regular season in progress'
    info = {}; doc = build(base, fetch, public, now, info)
    out.parent.mkdir(parents=True, exist_ok=True); out.write_text(dumps(doc))
    return summary(doc, info)


# ------------------------------------------------------- validate and install
def validate(doc, base=None):
    base = base or json.loads(BASE_FILE.read_text())
    ids = [t['id'] for t in base['teams']]; last = base['regularSeasonWeeks']; ok = C.require
    def keys(o, ks, label): ok(isinstance(o, dict) and set(o) == set(ks), f'{label}: unexpected or missing keys')
    def number(x, label, null=False): ok(num(x) or (null and x is None), f'{label}: not a finite number')
    def text(x, label, null=False): ok(isinstance(x, str) and x != '' or (null and x is None), f'{label}: not text')
    def slotname(x, label): ok(x in STARTERS, f'{label}: unknown lineup slot')
    keys(doc, ('schemaVersion', 'season', 'collectedAt', 'currentWeek', 'final', 'credit', 'teams', 'bracket', 'lineups'), 'file')
    ok(type(doc['schemaVersion']) is int and doc['schemaVersion'] == 1 and type(doc['season']) is int and doc['season'] == base['season'], 'schemaVersion or season mismatch')
    ok(doc['credit'] == CREDIT and type(doc['final']) is bool, 'credit or final invalid')
    ok(isinstance(doc['collectedAt'], str) and re.fullmatch(r'\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?\+00:00', doc['collectedAt']), 'collectedAt is not an ISO UTC time')
    try: datetime.fromisoformat(doc['collectedAt'])
    except ValueError: raise C.CheckError('collectedAt is not a valid time') from None
    cw = doc['currentWeek']; ok(cw is None or (type(cw) is int and cw > last), 'currentWeek invalid')
    ok(cw is None or not doc['final'], 'currentWeek set on a final bracket')
    ok(isinstance(doc['teams'], dict) and set(doc['teams']) == set(ids), 'teams must be exactly the 12 app teams')
    for t in base['teams']:
        v = doc['teams'][t['id']]; keys(v, ('name', 'seed'), 'team '+t['id'])
        ok(v['name'] == t['name'] and (v['seed'] is None or (type(v['seed']) is int and v['seed'] > 0)), f'team {t["id"]}: name or seed invalid')
    ok(isinstance(doc['bracket'], list), 'bracket is not a list'); prev = last
    for w in doc['bracket']:
        keys(w, ('week', 'games'), 'bracket week'); ok(type(w['week']) is int and w['week'] > prev and isinstance(w['games'], list), 'bracket weeks must ascend after the regular season'); prev = w['week']
        for g in w['games']:
            keys(g, ('tier', 'tierRaw', 'home', 'away', 'homePoints', 'awayPoints', 'winner'), 'game')
            ok(g['tier'] in TIERS, 'unknown tier')
            ok(g['tierRaw'] is None or (g['tier'] == 'OTHER' and isinstance(g['tierRaw'], str) and re.fullmatch(r'[A-Z_]{1,50}', g['tierRaw'])), 'tierRaw invalid')
            ok(all(g[k] is None or g[k] in ids for k in ('home', 'away')) and (g['home'] is None or g['home'] != g['away']), 'game team invalid')
            number(g['homePoints'], 'homePoints', True); number(g['awayPoints'], 'awayPoints', True)
            ok(g['winner'] in (None, 'HOME', 'AWAY', 'TIE'), 'winner invalid')
    ok(isinstance(doc['lineups'], dict), 'lineups is not an object')
    ok(set(doc['lineups']) <= set(ids) and bool(doc['lineups']) == (cw is not None), 'lineups must be a non-empty subset of the 12 teams, and only with currentWeek')
    if cw is not None: ok(cw in {w['week'] for w in doc['bracket']}, 'currentWeek missing from the bracket')
    for tid, lu in doc['lineups'].items():
        label = 'lineup '+tid
        keys(lu, ('week', 'opponent', 'points', 'opponentPoints', 'projected', 'opponentProjected', 'roster', 'check'), label)
        opp = lu['opponent']
        ok(lu['week'] == cw and type(lu['week']) is int and (opp is None or (opp in ids and opp != tid and (opp not in doc['lineups'] or doc['lineups'][opp]['opponent'] == tid))), label+': week or opponent invalid')
        ok(opp is not None or (lu['opponentPoints'] is None and lu['opponentProjected'] is None), label+': a bye has no opponent figures')
        for k in ('points', 'opponentPoints', 'projected', 'opponentProjected'): number(lu[k], label+' '+k, True)
        ok(isinstance(lu['roster'], list), label+': roster is not a list')
        for r in lu['roster']:
            keys(r, ('name', 'position', 'nflTeam', 'slot', 'projection', 'points', 'status', 'game', 'locked'), label+' player')
            text(r['name'], label+' name'); text(r['nflTeam'], label+' nflTeam', True); number(r['projection'], label+' projection', True); number(r['points'], label+' points', True)
            ok(r['position'] in PID and r['slot'] in SID and r['status'] in STATUSES and r['game'] in PHASES and type(r['locked']) is bool, label+': player field invalid')
        c = lu['check']; keys(c, ('currentProjected', 'bestProjected', 'gain', 'best', 'moves', 'flags', 'emptyInBest'), label+' check')
        for k in ('currentProjected', 'bestProjected', 'gain'): number(c[k], label+' '+k)
        ok(abs(c['gain']-round(c['bestProjected']-c['currentProjected'], 2)) <= 0.01 and c['gain'] >= -0.01, label+': gain does not match totals or is negative')
        ok(all(isinstance(c[k], list) for k in ('best', 'moves', 'flags', 'emptyInBest')), label+': check lists invalid')
        for b in c['best']:
            keys(b, ('slot', 'name', 'projection', 'locked'), label+' best'); slotname(b['slot'], label); text(b['name'], label+' best name'); number(b['projection'], label+' best projection', True); ok(type(b['locked']) is bool, label+': locked invalid')
        for s in c['emptyInBest']: slotname(s, label)
        ok(len(c['best'])+len(c['emptyInBest']) == TOTAL_SLOTS, label+': best lineup must fill 9 slots')
        for m in c['moves']: keys(m, ('slot', 'in', 'out'), label+' move'); slotname(m['slot'], label); text(m['in'], label+' move', True); text(m['out'], label+' move', True)
        for f in c['flags']:
            keys(f, ('name', 'slot', 'flag', 'inBest'), label+' flag'); slotname(f['slot'], label); text(f['name'], label+' flag name', True)
            ok(f['flag'] in FLAGS and type(f['inBest']) is bool, label+': flag invalid')

def load_doc(path):
    def bad(c): raise C.CheckError('File has a non-finite number')
    try: return json.loads(Path(path).read_text(), parse_constant=bad)
    except C.CheckError: raise
    except Exception: raise C.CheckError('File is not readable JSON') from None

def install(src, target=DATA, base=None):
    doc = load_doc(src); validate(doc, base); target = Path(target)
    def core(d): return dumps({k:v for k, v in d.items() if k != 'collectedAt'}) if isinstance(d, dict) else None
    if target.exists():
        try:
            if core(json.loads(target.read_text())) == core(doc): return 'unchanged'
        except ValueError: pass
    target.parent.mkdir(parents=True, exist_ok=True); target.write_text(dumps(doc))
    return 'installed'


# ------------------------------------------------------------------ self-test
def _abbr(i): return chr(65+(i-1)//26)+chr(65+(i-1)%26)

def _entry(pid, name, pos, slot, proj, week, pro, inj=None, actual=None):
    stats = [] if proj is None else [{'statSourceId':1, 'statSplitTypeId':1, 'scoringPeriodId':week, 'appliedTotal':proj}]
    if actual is not None: stats.append({'statSourceId':0, 'statSplitTypeId':1, 'scoringPeriodId':week, 'appliedTotal':actual})
    player = {'id':pid, 'fullName':name, 'defaultPositionId':PID[pos], 'proTeamId':pro, 'stats':stats}
    if inj is not None: player['injuryStatus'] = inj
    return {'playerId':pid, 'lineupSlotId':SID[slot], 'playerPoolEntry':{'player':player}}

TEMPLATE = [('QB', 'QB', 18.5), ('RB', 'RB', 12.4), ('RB', 'RB', 10.1), ('WR', 'WR', 14.2), ('WR', 'WR', 11.3), ('TE', 'TE', 8.6), ('RB', 'FLEX', 9.4),
    ('D/ST', 'D/ST', 7.0), ('K', 'K', 8.0), ('QB', 'BENCH', 12.0), ('RB', 'BENCH', 5.2), ('WR', 'BENCH', 6.1), ('TE', 'BENCH', 3.3), ('WR', 'IR', 0.0)]
# NFL teams 1-2 are final, 3-4 in progress, 5-28 not started, 29-32 on bye (see _board).
CUSTOM = {  # indexes: 0 QB, 1-2 RB, 3-4 WR, 5 TE, 6 FLEX, 7 D/ST, 8 K, 9 bench QB, 10 bench RB, 11 bench WR, 12 bench TE, 13 IR
    'wod':lambda r:r[10].update(proj=14.0),                                         # a bench RB beats the FLEX: moves
    'doug':lambda r:r[4].update(inj='OUT'),                                         # unlocked OUT starter: MUST_CHANGE
    'got':lambda r:(r[3].update(inj='DOUBTFUL'), r[5].update(inj='QUESTIONABLE')),  # Doubtful and Questionable starters
    'wow':lambda r:(r[0].update(pro=1, actual=20.3), r[10].update(proj=14.0, pro=1, actual=15.2)),  # locked starter and locked bench player
    'nix':lambda r:r[5].update(pro=31, proj=0.0),                                   # bye starter
    'chuba':lambda r:r.pop(8),                                                      # empty K slot, no K on the bench
    'meg':lambda r:r.pop(6),                                                        # empty FLEX slot, bench fills it
    'dak':lambda r:r[6].update(pro=3, actual=4.2),                                  # locked FLEX starter (game in progress)
    'hot':lambda r:(r[10].update(inj='INJURY_RESERVE', proj=20.0), r[11].update(inj='SUSPENSION', proj=19.0), r[12].update(inj='OUT', proj=18.0), r[13].update(proj=25.0)),
    'rick':lambda r:r[8].update(proj=None),                                         # starter without a projection
    'oj':lambda r:r[10].update(inj='QUESTIONABLE', proj=15.0),                      # Questionable bench player enters the best lineup
}
PAIRS = {15:[('wod', 'ench'), ('wow', 'nix'), ('doug', None), ('chuba', 'meg'), ('dak', 'hot'), ('rick', 'oj')],  # W15: doug (seed 1) has a bye; got has no entry
         16:[('wod', 'doug'), ('wow', 'ench'), ('got', 'chuba'), ('nix', 'meg'), ('dak', 'rick'), ('hot', 'oj')]}
PAIR_TIERS = {15:['WINNERS_BRACKET']*3+['WINNERS_CONSOLATION_LADDER']*2+['LOSERS_CONSOLATION_LADDER'],
              16:['WINNERS_BRACKET']*2+['WINNERS_CONSOLATION_LADDER']*2+['LOSERS_CONSOLATION_LADDER']*2}

def _side(ti, tid):
    r = [dict(pos=p, slot=s, proj=round(v+0.1*ti, 2), pro=5+(ti*3+k) % 24, inj='INJURY_RESERVE' if s == 'IR' else None, actual=None) for k, (p, s, v) in enumerate(TEMPLATE)]
    CUSTOM.get(tid, lambda r:None)(r)
    entries = []; live = proj = 0.
    for k, x in enumerate(r):
        if x['actual'] is None and x['pro'] in (1, 2, 3, 4): x['actual'] = round((x['proj'] or 0)*(0.9 if x['pro'] < 3 else 0.4), 2)
        entries.append(_entry(1000*(ti+1)+k+1, f'Player {20*ti+k+1}-{x["pos"]}', x['pos'], x['slot'], x['proj'], 16, x['pro'], x['inj'], x['actual']))
        if x['slot'] not in ('BENCH', 'IR'): live += x['actual'] or 0; proj += x['proj'] or 0
    return {'rosterForCurrentScoringPeriod':{'entries':entries}, 'totalPointsLive':round(live, 2), 'totalProjectedPointsLive':round(proj, 2)}

def _board(week):
    events = []
    for i in range(1, 29, 2):
        st = {'type':{'state':'post', 'completed':True}} if i < 3 else {'type':{'state':'in'}, 'period':2, 'clock':450} if i < 5 else {'type':{'state':'pre', 'name':'STATUS_SCHEDULED'}}
        events.append({'competitions':[{'status':st, 'competitors':[{'team':{'id':str(i)}}, {'team':{'id':str(i+1)}}]}]})
    return {'week':{'number':week}, 'season':{'year':2026, 'type':2}, 'events':events}

def synth(base):
    """Synthetic, ESPN-shaped payloads for the fixture and the self-test (fictional players, real app team ids)."""
    idx = {t['id']:i for i, t in enumerate(base['teams'])}; eid = {k:i+1 for k, i in idx.items()}; sched = []
    for w in base['weeks']:
        for g in w['games']:
            x, y = g['scoreA'], g['scoreB']
            sched.append({'matchupPeriodId':w['week'], 'playoffTierType':'NONE', 'home':{'teamId':eid[g['a']], 'totalPoints':x}, 'away':{'teamId':eid[g['b']], 'totalPoints':y}, 'winner':'HOME' if x > y else 'AWAY' if y > x else 'TIE'})
    sides = {t:_side(i, t) for t, i in idx.items()}
    for w in (15, 16):
        for (h, a), tier in zip(PAIRS[w], PAIR_TIERS[w]):
            game = {'matchupPeriodId':w, 'playoffTierType':tier, 'home':{'teamId':eid[h]}}
            if a is None: game['winner'] = 'UNDECIDED'; sched.append(game); continue  # a bye: one-sided entry
            game['away'] = {'teamId':eid[a]}
            if w == 15:
                x, y = [round(80+(idx[t]*37+w*11) % 60+idx[t]*0.25, 2) for t in (h, a)]
                game['home']['totalPoints'] = x; game['away']['totalPoints'] = y; game['winner'] = 'HOME' if x > y else 'AWAY'
            else:
                game['home']['totalPointsLive'] = sides[h]['totalPointsLive']; game['away']['totalPointsLive'] = sides[a]['totalPointsLive']; game['winner'] = 'UNDECIDED'
            sched.append(game)
    seeds = dict(zip(['doug', 'wod', 'wow', 'ench', 'got', 'nix', 'chuba'], range(1, 8))); seeds['oj'] = 0
    teams = []
    for t in base['teams']:
        rec = base['standingsCheck'][t['id']]; row = {'id':eid[t['id']], 'name':t['name'], 'record':{'overall':{'wins':rec['wins'], 'losses':rec['losses'], 'ties':rec['ties'], 'pointsFor':rec['pf'], 'pointsAgainst':rec['pa']}}}
        if t['id'] in seeds: row['playoffSeed'] = seeds[t['id']]
        teams.append(row)
    league = {'teams':teams, 'schedule':sched, 'status':{'currentMatchupPeriod':16}}
    week = copy.deepcopy(league); back = {v:k for k, v in eid.items()}
    for g in week['schedule']:
        if g['matchupPeriodId'] == 16 and g['playoffTierType'] != 'NONE':
            for k in ('home', 'away'): g[k].update(copy.deepcopy(sides[back[g[k]['teamId']]]))
    npro = {'sports':[{'leagues':[{'teams':[{'team':{'id':str(i), 'abbreviation':_abbr(i)}} for i in range(1, 33)]}]}]}
    return {'league':league, 'weeks':{16:week}, 'board':_board(16), 'teams':npro}

def mock(P, calls=None):
    def fetch(views, week=None):
        if calls is not None: calls.append((tuple(views), week))
        return P['weeks'][week] if week is not None else P['league']
    def public(path, args): return P['board'] if path == 'scoreboard' else P['teams']
    return fetch, public

def _base(): return json.loads(BASE_FILE.read_text())
NOW = '2026-12-24T15:00:00+00:00'
def _build(P, base=None, **kw):
    fetch, public = mock(P); return build(base or _base(), fetch, public, NOW, **kw)

def _r(name, pos, slot, proj=5.0, status='ACTIVE', game='pre', locked=None):
    return {'name':name, 'position':pos, 'nflTeam':'AA', 'slot':slot, 'projection':proj, 'points':None, 'status':status, 'game':game, 'locked':game in ('in', 'final') if locked is None else locked}

def _full():
    return [_r('q1', 'QB', 'QB', 18.5), _r('r1', 'RB', 'RB', 12.4), _r('r2', 'RB', 'RB', 10.1), _r('w1', 'WR', 'WR', 14.2), _r('w2', 'WR', 'WR', 11.3), _r('t1', 'TE', 'TE', 8.6),
        _r('f1', 'RB', 'FLEX', 9.4), _r('d1', 'D/ST', 'D/ST', 7.0), _r('k1', 'K', 'K', 8.0),
        _r('bq', 'QB', 'BENCH', 12.0), _r('br', 'RB', 'BENCH', 5.2), _r('bw', 'WR', 'BENCH', 6.1), _r('bt', 'TE', 'BENCH', 3.3)]

def _get(rows, name): return next(r for r in rows if r['name'] == name)
def _names(c): return [b['name'] for b in c['best']]
def _flag(c, name, flag): return [f for f in c['flags'] if f['name'] == name and f['flag'] == flag]

def _brute(rows, slots):
    order = [s for s in ORDER for _ in range(slots.get(s, 0))]; fixed = 0.
    for r in rows:
        if r['slot'] in STARTERS and r['locked']: order.remove(SID[r['slot']]); fixed += r['projection'] or 0
    cands = [r for r in rows if r['slot'] in STARTERS+('BENCH',) and not r['locked'] and r['status'] not in EXCLUDED]
    best = []
    def rec(k, used, total):
        if k == len(order): best.append(total); return
        for j, r in enumerate(cands):
            if j not in used and order[k] in ELIGIBLE[r['position']]: rec(k+1, used | {j}, total+(r['projection'] or 0))
    rec(0, frozenset(), fixed)
    return max(best) if best else None

CASES = []
def case(f): CASES.append(f); return f
def check(cond, msg='assertion failed'):
    if not cond: raise AssertionError(msg)
def raises(fn, *a, **kw):
    try: fn(*a, **kw)
    except C.CheckError: return True
    return False

@case
def _tiers():
    'tiers: three named, an unknown kept as OTHER with its raw enum, a malformed one without it, NONE skipped'
    P = synth(_base()); L16 = P['league']['schedule']
    extra = [{'matchupPeriodId':16, 'playoffTierType':'THIRD_PLACE_GAME', 'home':{'teamId':1}, 'away':{'teamId':2}}, {'matchupPeriodId':16, 'playoffTierType':'bad tier!', 'home':{'teamId':3}, 'away':{'teamId':4}},
        {'matchupPeriodId':16, 'playoffTierType':'NONE', 'home':{'teamId':5}, 'away':{'teamId':6}}]
    L16 += extra
    b = bracket_of(P['league'], {i+1:t['id'] for i, t in enumerate(_base()['teams'])}, 14)
    games = [g for w in b for g in w['games']]
    check([w['week'] for w in b] == [15, 16] and len(games) == 14, 'NONE games must be skipped')
    other = [g for g in games if g['tier'] == 'OTHER']
    check(sorted(str(g['tierRaw']) for g in other) == ['None', 'THIRD_PLACE_GAME'] and {g['tier'] for g in games} == set(TIERS), 'OTHER tiers')
    check(all(g['tierRaw'] is None for g in games if g['tier'] != 'OTHER'))

@case
def _tbd():
    'a to-be-decided game has null teams and null points and keeps the bracket non-final'
    P = synth(_base()); P['league']['schedule'].append({'matchupPeriodId':17, 'playoffTierType':'WINNERS_BRACKET', 'home':{}, 'away':{'teamId':2}, 'winner':'UNDECIDED'})
    d = _build(P); g = d['bracket'][-1]['games'][0]
    check(d['bracket'][-1]['week'] == 17 and g['home'] is None and g['away'] == 'ench' and g['homePoints'] is None and g['winner'] is None)
    check(d['final'] is False and d['currentWeek'] == 16)

@case
def _locks():
    'a locked starter keeps its slot, a locked bench player cannot move in, a locked FLEX starter frees no slot'
    rows = _full(); q = _get(rows, 'q1'); q.update(projection=5.0, game='final', locked=True)
    c = check_lineup(rows); check(c['best'][0] == {'slot':'QB', 'name':'q1', 'projection':5.0, 'locked':True} and 'bq' not in _names(c) and c['moves'] == [] and c['gain'] == 0.0)
    rows = _full(); b = _get(rows, 'br'); b.update(projection=30.0, game='in', locked=True)
    c = check_lineup(rows); check('br' not in _names(c) and c['moves'] == [] and c['gain'] == 0.0)
    rows = _full(); _get(rows, 'f1').update(projection=2.0, game='in', locked=True); _get(rows, 'br').update(projection=11.0)
    c = check_lineup(rows)
    check([b['name'] for b in c['best'] if b['slot'] == 'FLEX'] == ['f1'] and c['best'][6]['locked'] is True, 'locked FLEX')
    check(c['moves'] == [{'slot':'RB', 'in':'br', 'out':'r2'}] and c['gain'] == 0.9 and c['currentProjected'] == 92.1, 'locked flex moves')

@case
def _exclusions():
    'OUT status, IR slot, INJURY_RESERVE status and SUSPENSION are never candidates; the unlocked OUT starter is MUST_CHANGE'
    rows = _full(); _get(rows, 'w2').update(status='OUT'); _get(rows, 'bq').update(status='OUT', projection=40.0)
    rows += [_r('x1', 'RB', 'BENCH', 50.0, 'INJURY_RESERVE'), _r('y1', 'WR', 'BENCH', 40.0, 'SUSPENSION'), _r('z1', 'WR', 'IR', 60.0), _r('o1', 'TE', 'BENCH', 45.0, 'OUT')]
    c = check_lineup(rows)
    check(not {'bq', 'x1', 'y1', 'z1', 'o1', 'w2'} & set(_names(c)), 'excluded player in best')
    check(c['moves'] == [{'slot':'WR', 'in':'bw', 'out':'w2'}], 'moves')
    check(c['currentProjected'] == 88.2 and c['gain'] == 6.1, f'an OUT starter counts 0 in the current total: {c["currentProjected"]} {c["gain"]}')
    check(c['flags'][0] == {'name':'w2', 'slot':'WR', 'flag':'MUST_CHANGE', 'inBest':False} and len(_flag(c, 'w2', 'MUST_CHANGE')) == 1)
    rows = _full(); _get(rows, 'w2').update(status='OUT', game='final', locked=True)
    check(not _flag(check_lineup(rows), 'w2', 'MUST_CHANGE'), 'locked starters are never MUST_CHANGE')

@case
def _doubtful_questionable():
    'DOUBTFUL and QUESTIONABLE players are flagged, in the current lineup and in the best lineup, DOUBTFUL first'
    rows = _full(); _get(rows, 'w1').update(status='DOUBTFUL'); _get(rows, 't1').update(status='QUESTIONABLE'); _get(rows, 'bw').update(status='QUESTIONABLE', projection=13.0)
    c = check_lineup(rows)
    check(c['flags'] == [{'name':'w1', 'slot':'WR', 'flag':'DOUBTFUL', 'inBest':True}, {'name':'t1', 'slot':'TE', 'flag':'QUESTIONABLE', 'inBest':True}, {'name':'bw', 'slot':'FLEX', 'flag':'QUESTIONABLE', 'inBest':True}], c['flags'])
    check(c['moves'] == [{'slot':'FLEX', 'in':'bw', 'out':'f1'}], 'moves')
    rows = _full(); _get(rows, 'bw').update(status='QUESTIONABLE', projection=9.0); _get(rows, 'w2').update(status='DOUBTFUL')
    c = check_lineup(rows); check(_flag(c, 'w2', 'DOUBTFUL')[0]['inBest'] is True and not _flag(c, 'bw', 'QUESTIONABLE'), 'flags only for starters and best players')

@case
def _no_projection():
    'a starter with no projection counts 0 and is flagged NO_PROJECTION'
    rows = _full(); _get(rows, 'k1').update(projection=None); c = check_lineup(rows)
    check(c['currentProjected'] == 91.5 and c['flags'] == [{'name':'k1', 'slot':'K', 'flag':'NO_PROJECTION', 'inBest':True}] and c['moves'] == [], c)
    rows = _full(); _get(rows, 'bw').update(projection=None); check(check_lineup(rows)['flags'] == [])

@case
def _bye():
    'a bye starter counts 0, is flagged BYE and is replaced by the bench player'
    rows = _full(); _get(rows, 't1').update(game='bye', projection=0.0); c = check_lineup(rows)
    check(c['moves'] == [{'slot':'TE', 'in':'bt', 'out':'t1'}] and c['flags'] == [{'name':'t1', 'slot':'TE', 'flag':'BYE', 'inBest':False}] and c['gain'] == 3.3, c)
    rows = _full(); _get(rows, 't1').update(game='bye', projection=9.0); check(check_lineup(rows)['currentProjected'] == 90.9, 'bye value is 0')

@case
def _empty_slot():
    'an empty current starter slot is flagged EMPTY and filled by the best bench player'
    rows = [r for r in _full() if r['name'] != 'f1']; c = check_lineup(rows)
    check(c['moves'] == [{'slot':'FLEX', 'in':'bw', 'out':None}] and c['emptyInBest'] == [] and c['flags'] == [{'name':None, 'slot':'FLEX', 'flag':'EMPTY', 'inBest':False}], c)
    check(c['gain'] == 6.1 and len(c['best']) == 9)

@case
def _no_legal_lineup():
    'with no full legal lineup the best lineup fills what it can and lists emptyInBest'
    rows = [r for r in _full() if r['name'] not in ('k1', 'd1')]; c = check_lineup(rows)
    check(c['emptyInBest'] == ['D/ST', 'K'] and len(c['best']) == 7 and c['moves'] == [] and c['gain'] == 0.0, c)
    rows = _full(); _get(rows, 'k1').update(status='OUT'); c = check_lineup(rows)
    check(c['emptyInBest'] == ['K'] and c['moves'] == [{'slot':'K', 'in':None, 'out':'k1'}] and c['flags'][0]['flag'] == 'MUST_CHANGE', c)
    c = check_lineup([]); check(c['emptyInBest'] == ['QB', 'RB', 'RB', 'WR', 'WR', 'TE', 'FLEX', 'D/ST', 'K'] and c['best'] == [] and c['bestProjected'] == 0.0 and len(c['flags']) == 9)

@case
def _tie_break():
    'equal projections keep the current lineup: gain 0 and no moves'
    rows = _full(); _get(rows, 'br').update(projection=9.4); _get(rows, 'bw').update(projection=9.4); _get(rows, 'bq').update(projection=18.5); _get(rows, 'bt').update(projection=8.6)
    c = check_lineup(rows)
    check(c['gain'] == 0.0 and c['moves'] == [] and set(_names(c)) == {r['name'] for r in rows if r['slot'] in STARTERS} and c['bestProjected'] == c['currentProjected'] == 99.5, c)

@case
def _brute_force():
    'the best lineup equals a brute-force search on 120 small random rosters (small slot dicts passed to optimal)'
    rng = random.Random(16); checked = infeasible = 0
    for n in range(120):
        slots = rng.choice([{0:1, 2:1, 23:1}, {2:2, 4:1, 23:1}, {0:1, 2:1, 4:1, 6:1}, {2:1, 4:1, 6:1, 23:1, 17:1}, {4:2, 23:1}])
        cap = dict(slots); rows = []
        for k in range(rng.randint(4, 9)):
            pos = rng.choice(['QB', 'RB', 'RB', 'WR', 'WR', 'TE', 'K', 'D/ST']); proj = None if rng.random() < 0.1 else round(rng.uniform(0, 25), 1)
            slot = next((SLOT[s] for s in ORDER if cap.get(s, 0) > 0 and s in ELIGIBLE[pos] and rng.random() < 0.8), 'BENCH' if rng.random() < 0.85 else 'IR')
            if slot in SID and SID[slot] in cap and slot != 'BENCH': cap[SID[slot]] -= 1
            status = rng.choice(['ACTIVE']*5+['OUT', 'INJURY_RESERVE', 'SUSPENSION', 'DOUBTFUL', 'QUESTIONABLE'])
            rows.append(_r(f'p{k}', pos, slot, proj, status, rng.choice(['pre']*4+['in', 'final'])))
        want = _brute(rows, slots); c = check_lineup(rows, slots)
        check(len(c['best'])+len(c['emptyInBest']) == sum(slots.values()), 'lineup size')
        if want is None: infeasible += 1; check(c['emptyInBest'], 'infeasible lineups must list empty slots'); continue
        checked += 1; check(not c['emptyInBest'] and abs(c['bestProjected']-want) < 0.011 and c['gain'] >= -0.01, f'trial {n}: {c["bestProjected"]} vs {want}, gain {c["gain"]}')
    check(checked >= 20, f'only {checked} feasible trials ({infeasible} infeasible)')

@case
def _statuses_positions():
    'injury statuses map to ACTIVE/kept/OTHER; an unknown position or slot, or a missing name, fails'
    P = synth(_base()); ent = P['weeks'][16]['schedule']
    sides = [g[k] for g in ent if g['matchupPeriodId'] == 16 and g['playoffTierType'] != 'NONE' for k in ('home', 'away')]
    first = sides[0]['rosterForCurrentScoringPeriod']['entries']
    for e, s in zip(first, ['NORMAL', 'ACTIVE', None, 'PROBABLE', 'DOUBTFUL']):
        if s is None: e['playerPoolEntry']['player'].pop('injuryStatus', None)
        else: e['playerPoolEntry']['player']['injuryStatus'] = s
    d = _build(P); st = [_get(d['lineups']['wod']['roster'], first[i]['playerPoolEntry']['player']['fullName'])['status'] for i in range(5)]
    check(st ==['ACTIVE', 'ACTIVE', 'ACTIVE', 'OTHER', 'DOUBTFUL'], st)
    for mutate in (lambda e:e['playerPoolEntry']['player'].update(defaultPositionId=99), lambda e:e.update(lineupSlotId=22), lambda e:e['playerPoolEntry']['player'].pop('fullName')):
        Q = synth(_base()); g = next(g for g in Q['weeks'][16]['schedule'] if g['matchupPeriodId'] == 16 and g['playoffTierType'] != 'NONE')
        mutate(g['home']['rosterForCurrentScoringPeriod']['entries'][0]); check(raises(_build, Q), 'must FAIL')

@case
def _install():
    'install ignores collectedAt (unchanged), writes on a real change, and writes only to the target it is given'
    P = synth(_base()); doc = _build(P)
    with tempfile.TemporaryDirectory() as tmp:
        tmp = Path(tmp); src, target = tmp/'in.json', tmp/'data'/'postseason.json'
        src.write_text(dumps(doc)); check(install(src, target) == 'installed' and target.exists())
        before = target.read_text(); again = dict(doc, collectedAt='2026-12-24T21:00:00+00:00'); src.write_text(dumps(again))
        check(install(src, target) == 'unchanged' and target.read_text() == before, 'collectedAt must not cause a write')
        moved = copy.deepcopy(again); moved['teams']['wod']['seed'] = 9; src.write_text(dumps(moved))
        check(install(src, target) == 'installed' and json.loads(target.read_text())['teams']['wod']['seed'] == 9 and 'T21:00:00' in target.read_text(), 'a real change must be written')
        check(install(src, target) == 'unchanged')

@case
def _install_rejects():
    'install rejects an invalid file (and non-JSON, and NaN) without writing'
    doc = _build(synth(_base()))
    with tempfile.TemporaryDirectory() as tmp:
        tmp = Path(tmp); src, target = tmp/'in.json', tmp/'out.json'
        bad = copy.deepcopy(doc); del bad['credit']; src.write_text(dumps(bad)); check(raises(install, src, target) and not target.exists())
        src.write_text('not json'); check(raises(install, src, target) and not target.exists())
        src.write_text(dumps(doc).replace('"seed": 1', '"seed": NaN', 1)); check(raises(install, src, target) and not target.exists())
        check(raises(install, tmp/'missing.json', target) and not target.exists())

@case
def _validate_rejects():
    'validate rejects an unknown key and a missing key at every level, and wrong team sets or totals'
    doc = _build(synth(_base())); check(validate(doc) is None)
    paths = [(), ('teams', 'wod'), ('bracket', 0), ('bracket', 0, 'games', 0), ('lineups', 'wod'), ('lineups', 'wod', 'roster', 0), ('lineups', 'wod', 'check'), ('lineups', 'wod', 'check', 'best', 0), ('lineups', 'wod', 'check', 'moves', 0)]
    for p in paths:
        for edit in ('add', 'del'):
            d = copy.deepcopy(doc); o = d
            for k in p: o = o[k]
            if edit == 'add': o['extra'] = 1
            else: del o[next(iter(o))]
            check(raises(validate, d), f'{p} {edit} accepted')
    for mutate in (lambda d:d['teams'].pop('oj'), lambda d:d['lineups'].update(zzz=d['lineups']['wod']), lambda d:d['lineups'].clear(), lambda d:d['lineups']['wod']['check'].update(gain=-0.5), lambda d:d.update(credit='x'), lambda d:d['lineups']['wod']['check'].update(gain=5.0),
                   lambda d:d['lineups']['wod']['check']['best'].pop(), lambda d:d['teams']['wod'].update(name='Other'), lambda d:d.update(collectedAt='2026-12-24'),
                   lambda d:d['lineups']['wod'].update(opponent='ench'), lambda d:d['bracket'][0].update(week=3)):
        d = copy.deepcopy(doc); mutate(d); check(raises(validate, d), 'invalid file accepted')
    d = copy.deepcopy(doc); del d['lineups']['oj']; check(validate(d) is None, 'a team without a lineup is allowed')

@case
def _validate_numbers():
    'validate rejects NaN, infinity and booleans where numbers belong'
    doc = _build(synth(_base()))
    for v in (float('nan'), float('inf'), True):
        d = copy.deepcopy(doc); d['lineups']['wod']['roster'][0]['projection'] = v; check(raises(validate, d), f'{v!r} accepted')

@case
def _output_inside_repo():
    'an output path inside the repository is refused and nothing is written'
    def boom(*a, **k): raise AssertionError('fetch must not run')
    target = ROOT/'data'/'postseason-selftest-must-not-exist.json'
    for p in (target, ROOT, ROOT/'scripts'/'x.json'): check(raises(collect, p, boom, boom, NOW))
    check(not target.exists())

@case
def _skip_before_postseason():
    'completedWeek < regularSeasonWeeks prints SKIP, writes nothing, never fetches'
    def boom(*a, **k): raise AssertionError('fetch must not run')
    base = _base(); base['completedWeek'] = 13
    with tempfile.TemporaryDirectory() as tmp:
        out = Path(tmp)/'o.json'; check(collect(out, boom, boom, NOW, base) == 'SKIP: regular season in progress' and not out.exists())

@case
def _final_bracket():
    'once every game is decided the bracket is final: currentWeek null, lineups empty, no roster fetch'
    P = synth(_base())
    for g in P['league']['schedule']:
        if g['matchupPeriodId'] == 16 and g['playoffTierType'] != 'NONE': g['winner'] = 'HOME'
    calls = []; fetch, public = mock(P, calls); d = build(_base(), fetch, public, NOW)
    check(d['final'] is True and d['currentWeek'] is None and d['lineups'] == {} and not [c for c in calls if c[1] is not None], 'final mode')
    with tempfile.TemporaryDirectory() as tmp:
        out = Path(tmp)/'o.json'; line = collect(out, fetch, public, NOW); check(line.startswith('PASS: post-season final bracket collected; tiers ') and out.exists() and validate(load_doc(out)) is None)
    P['league']['status']['currentMatchupPeriod'] = 20; fetch, public = mock(P); d = build(_base(), fetch, public, NOW)
    check(d['currentWeek'] is None and d['final'] and d['lineups'] == {})
    Q = synth(_base()); Q['league']['status']['currentMatchupPeriod'] = 20; d = _build(Q)
    check(d['currentWeek'] is None and not d['final'] and d['lineups'] == {})

@case
def _end_reread():
    'a changed currentMatchupPeriod on the closing re-read FAILs'
    P = synth(_base()); fetch, public = mock(P)
    def moving(views, week=None):
        if week is None and list(views) == ['mTeam']:
            late = copy.deepcopy(P['league']); late['status']['currentMatchupPeriod'] = 17; return late
        return fetch(views, week)
    check(raises(build, _base(), moving, public, NOW), 'mismatch accepted')

def _w16(payload, home):
    return next(g for g in payload['schedule'] if g['matchupPeriodId'] == 16 and g['playoffTierType'] != 'NONE' and g['home'].get('teamId') == home)

@case
def _one_sided_bye():
    'a one-sided current-week entry (a bye) gets a lineup with a null opponent, and its bracket row keeps one side null'
    P = synth(_base()); del _w16(P['league'], 1)['away']; del _w16(P['weeks'][16], 1)['away']  # wod keeps the entry, doug loses it
    d = _build(P); lu = d['lineups']['wod']
    check(lu['opponent'] is None and lu['opponentPoints'] is None and lu['opponentProjected'] is None and lu['points'] is not None and lu['projected'] is not None and len(lu['roster']) == 14, 'bye lineup')
    row = next(g for g in d['bracket'][-1]['games'] if g['home'] == 'wod'); check(row['away'] is None and row['awayPoints'] is None and row['winner'] is None, 'bracket row')
    check(validate(d) is None and not d['final'] and d['currentWeek'] == 16 and 'doug' not in d['lineups'] and len(d['lineups']) == 11, 'doug has no entry now')
    bye15 = next(g for g in d['bracket'][0]['games'] if g['home'] == 'doug'); check(bye15['away'] is None and bye15['tier'] == 'WINNERS_BRACKET', 'the fixture W15 bye row')

@case
def _team_without_entry():
    'a team with no current-week entry, or a one-sided entry without roster data, has no lineup key'
    P = synth(_base()); P['weeks'][16]['schedule'].remove(_w16(P['weeks'][16], 1))  # wod and doug have no entry
    d = _build(P); check(len(d['lineups']) == 10 and 'wod' not in d['lineups'] and 'doug' not in d['lineups'] and 'ench' in d['lineups'], sorted(d['lineups']))
    Q = synth(_base()); g = _w16(Q['weeks'][16], 1); del g['away']; del g['home']['rosterForCurrentScoringPeriod']
    d = _build(Q); check(len(d['lineups']) == 10 and 'wod' not in d['lineups'], 'a bye without a roster has no lineup')
    R = synth(_base()); R['weeks'][16]['schedule'] = [g for g in R['weeks'][16]['schedule'] if g['matchupPeriodId'] != 16]
    check(raises(_build, R), 'no lineups at all must FAIL')

@case
def _team_twice():
    'a team on two current-week entries FAILs (two-sided and one-sided)'
    Q = synth(_base()); extra = copy.deepcopy(_w16(Q['weeks'][16], 4)); extra['away'] = copy.deepcopy(_w16(Q['weeks'][16], 5)['home']); Q['weeks'][16]['schedule'].append(extra)  # got plays chuba and wow
    check(raises(_build, Q), 'doubled team accepted')
    R = synth(_base()); extra = copy.deepcopy(_w16(R['weeks'][16], 4)); del extra['away']; R['weeks'][16]['schedule'].append(extra)
    check(raises(_build, R), 'doubled one-sided team accepted')

@case
def _final_with_bye():
    'final is true with a W15 one-sided bye when every later two-sided game is decided; a one-sided game in the last week blocks it'
    P = synth(_base()); check(any(g['away'] is None for g in _build(P)['bracket'][0]['games']), 'fixture week 15 has a bye')
    for g in P['league']['schedule']:
        if g['matchupPeriodId'] == 16 and g['playoffTierType'] != 'NONE': g['winner'] = 'HOME'
    d = _build(P); check(d['final'] is True and d['currentWeek'] is None and d['lineups'] == {} and any(g['away'] is None for g in d['bracket'][0]['games']))
    del _w16(P['league'], 1)['away']; d = _build(P)
    check(d['final'] is False and d['currentWeek'] == 16 and len(d['lineups']) == 12, 'a last-week one-sided game must keep the bracket open')

@case
def _seeds_and_nfl():
    'seeds are positive ints or null; NFL abbreviations, bye and game phases come from the NFL payloads'
    d = _build(synth(_base())); seeds = {k:v['seed'] for k, v in d['teams'].items()}
    check(seeds['doug'] == 1 and seeds['chuba'] == 7 and seeds['oj'] is None and seeds['rick'] is None, seeds)
    nix = d['lineups']['nix']['roster']; bye = [r for r in nix if r['game'] == 'bye']
    check(len(bye) == 1 and bye[0]['slot'] == 'TE' and bye[0]['nflTeam'] == _abbr(31) and not bye[0]['locked'])
    wow = d['lineups']['wow']['roster']; check({r['game'] for r in wow} == {'pre', 'final'} and [r['locked'] for r in wow if r['slot'] == 'QB'] == [True])
    dak = d['lineups']['dak']['roster']; check([(r['game'], r['locked']) for r in dak if r['slot'] == 'FLEX'] == [('in', True)])
    check(d['lineups']['wod']['opponent'] == 'doug' and d['lineups']['doug']['opponent'] == 'wod' and d['lineups']['dak']['points'] > 0)

@case
def _fixture():
    'the committed fixture equals build() on the synthetic payloads and passes validate'
    want = _build(synth(_base())); got = load_doc(FIXTURE)
    check(got == want, 'fixture differs from build(); regenerate it'); check(validate(got) is None and got['collectedAt'] == NOW)
    c = got['lineups']
    check(any(l['check']['moves'] for l in c.values()) and any(not l['check']['moves'] and l['check']['gain'] == 0 for l in c.values()), 'moves and no-moves teams')
    check(any(f['flag'] == 'MUST_CHANGE' for l in c.values() for f in l['check']['flags']) and any(r['locked'] for l in c.values() for r in l['roster']))
    check(len(c) == 12 and all(l['check']['gain'] >= 0 for l in c.values()) and c['doug']['check']['gain'] == 6.3 and c['doug']['check']['currentProjected'] == 89.8, 'gain is never negative; doug (OUT starter, counted 0) gains 6.3 (the template 6.1 plus the team offset 0.2)')
    bye = [g for g in got['bracket'][0]['games'] if g['away'] is None]; check(len(bye) == 1 and bye[0]['home'] == 'doug' and got['teams']['doug']['seed'] == 1 and bye[0]['tier'] == 'WINNERS_BRACKET', 'week 15 bye row')
    check(not re.search(r'cookie|swid|espn_s2', json.dumps(got), re.I), 'no credentials in the fixture')

@case
def _summary_line():
    'the summary names the week, the tiers with counts and the range of games in the ESPN records'
    info = {}; d = _build(synth(_base()), info=info)
    check(summary(d, info) == 'PASS: post-season W16 collected; tiers WINNERS_BRACKET=5, WINNERS_CONSOLATION_LADDER=4, LOSERS_CONSOLATION_LADDER=3; lineups 12/12; ESPN records count 14-14 games', summary(d, info))
    check(summary(dict(d, currentWeek=None, final=True), {'records':[12, 14]}).endswith('ESPN records count 12-14 games'))

def self_test():
    failed = 0
    for f in CASES:
        try: f(); print('PASS: '+f.__doc__)
        except Exception as e: failed += 1; print(f'FAIL: {f.__doc__}: {type(e).__name__} {str(e)[:200]}')
    print(f'{len(CASES)-failed}/{len(CASES)} self-test cases passed')
    return 1 if failed else 0


def main(argv):
    if argv == ['--self-test']: return self_test()
    if len(argv) == 2 and argv[0] == '--validate': validate(load_doc(argv[1])); print('PASS: schema valid'); return 0
    if len(argv) == 2 and argv[0] == '--install': print('PASS: '+install(argv[1])); return 0
    C.require(len(argv) == 1 and not argv[0].startswith('--'), 'Expected temporary output file, --install, --validate or --self-test')
    print(collect(argv[0])); return 0

if __name__ == '__main__':
    try: sys.exit(main(sys.argv[1:]))
    except C.CheckError as e: sys.exit('FAIL: '+str(e))
    except Exception: sys.exit('FAIL: Unexpected response/schema or local file error; no raw response logged.')
