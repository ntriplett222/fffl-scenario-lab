"""Offline Phase 7D regression tests, invoked with --self-test."""
from collections import Counter
from types import SimpleNamespace


def run(m):
    def entry(pid, name, slot, eligible=None):
        return dict(playerId=pid, playerName=name, role='bench' if slot == 20 else 'ir' if slot == 21 else 'starter',
                    slot=slot, eligibleSlots=eligible or [slot])

    maye = entry(1, 'Drake Maye', 0)
    stroud = entry(2, 'C.J. Stroud', 20, [0])
    starters = [maye, entry(3, 'Actual RB', 2), entry(4, 'Actual FLEX', 23, [2, 23])]
    roster = dict(week=10, team='got', officialPoints=60, entries=starters + [
        stroud, entry(5, 'Alternate RB', 20, [2, 23]), entry(6, 'IR QB', 21, [0])])
    numbers = {1: 2, 2: 27, 3: 28, 4: 30, 5: 30, 6: 100}
    scored = {p:(v,'weekly_stat') for p,v in numbers.items()}
    slots = Counter({0:1, 2:1, 23:1})
    calc = m.lineup(roster, scored, {1}, slots)
    assert (calc['actual'], calc['unrestricted'], calc['constrained'], calc['efficiency']) == (60,87,62,96.77)
    assert m.lineup(roster, scored, {1,3}, slots)['constrained'] == 60
    assert m.lineup(roster, scored, set(), slots)['constrained'] == 87
    assert m.lineup(roster, scored | {5:(None,'missing')}, {1}, slots)['constrained'] is None
    assert m.lineup(dict(roster, officialPoints=61), scored, {1}, slots)['constrained'] is None

    # One player, two ID systems, full workload, a bye, and a later out report.
    tables = dict(players=[dict(espn_id='1', gsis_id='g1')], weekly_rosters=[], schedules=[], snap_counts=[], injuries=[])
    for w in range(1,14):
        tables['weekly_rosters'].append(dict(season='2026',week=str(w),team='NE',espn_id='1',gsis_id='g1',pfr_id='p1'))
        if w != 11:
            gid = f'2026_{w:02}_NE_DET'
            tables['schedules'].append(dict(season='2026',week=str(w),game_type='REG',game_id=gid,
                                             away_team='NE',home_team='DET',home_score='10',away_score='13'))
            if w != 12:
                tables['snap_counts'].append(dict(season='2026',week=str(w),game_type='REG',game_id=gid,
                                                  team='NE',pfr_player_id='p1',offense_snaps='10' if w==10 else '60'))
    for w in (4,12):
        tables['injuries'].append(dict(season='2026',week=str(w),gsis_id='g1',report_status='Out'))
    ball = m.Football(tables,2026,13)
    history = {(w,1):20 for w in range(1,10)} | {(10,1):2,(13,1):200}
    e = dict(pid=1, player='Drake Maye',week=10,team='got',slot=0,locked=True,status='out',
             actual=2,snaps=10,quarter=1,clock='9:43')
    league = SimpleNamespace(exact=history)
    out = m.impact(e,league,ball,{(8,1)})
    assert out['baselineWeeks']==[3,5,6,7,9] and out['missedPoints']==[16.67,16.67,16.67]
    assert m.impact(dict(e,week=2),league,ball,set())['missedPoints'] is None
    assert m.impact(dict(e,status='returned_then_out'),league,ball,set())['missedPoints'] is None
    assert m.impact(dict(e,locked=False),league,ball,set())['missedPoints'] is None
    assert m.impact(dict(e,clock=None,quarter=4),league,ball,set())['missedPoints']==[0.,2.5,5.]
    assert m.impact(dict(e,clock='0:00',quarter=4),league,ball,set())['missedPoints']==[0.,0.,0.]

    def performance(w, team, values):
        return [dict(week=w,team=team,playerId=i,actual=v,poolCandidate=v) for i,v in values.items()]

    # Fixture includes a same-team frozen starter, a future bye, an observed replacement,
    # a better eligible bench QB, an IR QB, and an opponent with its own modeled injury.
    def roster_row(w, entries, total):
        return dict(week=w,team='got',entries=entries,officialPoints=total,
                    poolCandidateSupported=True,poolReconciled=True,poolKnownStarterAgreement=True)
    next_entries = [entry(1,'Drake Maye',21,[0]),entry(2,'C.J. Stroud',0),
                    entry(7,'Bench QB',20,[0]),entry(6,'IR QB',21,[0])]
    rs = [roster] + [roster_row(w,next_entries,18) for w in (11,12,13)]
    b = dict(rosters=rs,performance=performance(10,'got',numbers)+[
        p for w in (11,12,13) for p in performance(w,'got',{1:0,2:18,7:23,6:90})])
    league=m.League(b)
    follow,end=m.replacements(dict(e,usualPoints=20),league,ball,13)
    assert len(follow)==1 and end=='offensive_participation_resumed'
    assert (follow[0]['week'],follow[0]['occupant'],follow[0]['pointsAboveBestBench'])==(12,'C.J. Stroud',-5)
    assert follow[0]['pointsAboveInjuredPlayerUsual']==-2 and follow[0]['offensiveSnaps'] is None
    # Actual 7D failures: no weekly player row on a bye, and one start linked twice.
    ball.teams[11,1].clear()
    follow,end=m.replacements(e,league,ball,13)
    assert [r['week'] for r in follow]==[12] and end=='offensive_participation_resumed'
    ball.teams[12,1].clear()
    assert m.replacements(e,league,ball,13)==([], 'nfl_team_unresolved_or_changed')
    ball.schedule[12,'NE']={'2026_12_NE_LAC'}
    ball.designations[12,1].clear()
    follow,end=m.replacements(e,league,ball,13)
    assert len(follow)==1 and follow[0]['absenceEvidence']=='inactive_list' and not follow[0]['reportedOut']
    first=follow[0].copy()
    overlap=dict(first, _injuredId=77, player='Second absent starter', injuryWeek=9)
    starts=m.replacement_starts([first,overlap],league)
    assert len(starts)==1 and len(starts[0]['linkedInjuries'])==2 and starts[0]['actualPoints']==18
    assert starts[0]['pointsAboveBestBench']==-5 and starts[0]['assignment']=='shared_replacement_start'
    assert all('actualPoints' not in link for link in [first,overlap])
    ball.snaps[12,1]={4}
    assert m.replacements(e,league,ball,13)==([], 'official_absence_conflicts_with_snaps')
    ball.snaps[12,1].clear()
    ball.teams[12,1]={'NE','DET'}
    assert m.replacements(e,league,ball,13)==([], 'nfl_team_unresolved_or_changed')
    ball.teams[12,1]={'NE'}
    ball.schedule[12,'NE']={'2026_12_NE_DET'}
    ball.designations[12,1]={'out'}
    ball.snaps[12,1]={0,12}
    # Ambiguous snap totals must not justify a replacement.
    follow,end=m.replacements(e,league,ball,13)
    assert not follow and end=='conflicting_snap_evidence'
    ball.snaps[12,1].clear()
    # Two RB positions changed between snapshots. Neither replacement can be
    # assigned uniquely to the injured player.
    original=league.rosters[10,'got']
    next_roster=league.rosters[12,'got']
    league.rosters[10,'got']=dict(original, entries=[entry(1,'Injured RB',2),entry(8,'Other RB',2)])
    league.rosters[12,'got']=dict(next_roster, entries=[entry(1,'Injured RB',21,[2]), entry(9,'RB A',2),entry(10,'RB B',2)])
    ambiguous,_=m.replacements(dict(e,slot=2), league, ball, 12)
    assert ambiguous[0]['assignment']=='ambiguous_slot_changes' and 'actualPoints' not in ambiguous[0]
    league.rosters[10,'got'],league.rosters[12,'got']=original,next_roster
    g=dict(a='got',b='other',scoreA=60,scoreB=65)
    groups={(10,'got'):[dict(e,missedPoints=[5,10,14])],(10,'other'):[dict(e,player='Other QB',missedPoints=[2,5,8])]}
    assert m.matchup(10,g,groups)['marginScenariosA']==[-8,0,7]
    assert m.matchup(10,g,{(10,'got'):[dict(e,missedPoints=None)]})['marginScenariosA'] is None

    def event():
        return dict(fantasyRole='starter',gameId='2026_10_NE_DET',playerName='Drake Maye',playerId=1,
                    week=10,fantasyTeam='got',firstInjuryQuarter=1,firstInjuryClock='9:43',returnStatus='return_unknown')
    key=('2026_10_NE_DET','drakemaye')
    review={key:m.reviews_for(2026,10)[key]}
    settings=dict(rosterSettings=dict(lineupLocktimeType='INDIVIDUAL_GAME',lineupSlotCounts={str(k):v for k,v in slots.items()}))
    base=dict(completedWeek=13,weeks=[dict(week=10,games=[g])])
    ev,li,ga,rep,starts=m.evaluate(b,ball,base,[event()],[],review,settings)
    assert ev[0]['status']=='out' and li[0]['efficiency']==96.77 and len(ga)==1 and len(rep)==1
    assert len(starts)==1 and all(not k.startswith('_') for r in rep+starts for k in r)
    conflict=m.assemble([dict(event(),returnStatus='reported_return')],[],review,league,ball,True)
    assert conflict[0]['status']=='conflicting' and not conflict[0]['locked']
    lead=dict(gameId=key[0],player=e['player'],week=10,team='got')
    article={key:dict(review[key],clock=None)}
    assert m.assemble([], [lead], article, league, ball, True)[0]['clock'] is None
    assert m.assemble([], [lead], {}, league, ball, True)[0]['status']=='screen_only'
    assert m.assemble([], [lead], {key:dict(article[key],status='usage')}, league, ball, True)[0]['locked'] is False
    assert not m.assemble([event()],[],review,league,ball,False)[0]['locked']
    for records,leads,reviews in [([],[],review),([dict(event(),firstInjuryClock='8:00')],[],review)]:
        try:
            m.assemble(records,leads,reviews,league,ball,True)
        except m.AuditError:
            pass
        else:
            raise AssertionError('stale source match accepted')
    print('PASS: scope, source joins, conflicts, multiple locks, opportunity, both-team scenarios, byes and replacement attribution.')


if __name__ == '__main__':
    import importlib.util
    from pathlib import Path

    spec = importlib.util.spec_from_file_location('injury_impact', Path(__file__).with_name('front-office-injury-impact.py'))
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    run(module)
