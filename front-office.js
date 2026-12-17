'use strict';
(() => {
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const FF=()=>globalThis.FFFL_FORMAT; const wt=v=>FF()?FF().pct(v):`${v}%`; const num=(v,d=1)=>Number.isFinite(v)?(FF()&&d>0?FF().score(v,d):v.toFixed(d)):'—', signed=(v,d=1)=>Number.isFinite(v)?(FF()?FF().signed(v,d):(v>0?'+':'')+v.toFixed(d)):'—', pct=v=>Number.isFinite(v)?(FF()?FF().pct(v):num(v,2)+'%'):'—', record=s=>`${s.wins}–${s.losses}${s.ties?'–'+s.ties:''}`;
const signClass=v=>{const t=signed(v),k=!Number.isFinite(v)?0:FF()?(t.charAt(0)==='+'?1:t.charAt(0)==='−'?-1:0):v>0?1:v<0?-1:0;return k?`<span class="${k>0?'fo-pos':'fo-neg'}">${t}</span>`:t;};
const resultCell=r=>['W','L','T'].includes(r)?`<span class="fo-res-${r.toLowerCase()}">${r}</span>`:esc(r);
const shareBar=v=>`<span class="fo-track fo-sharebar" aria-hidden="true" style="display:inline-block;width:64px;vertical-align:middle;margin-right:8px"><i style="width:${Number.isFinite(v)?Math.max(0,Math.min(100,v*100)):0}%"></i></span>`;
const srcNames={draft:'Draft',keeper:'Keeper',waiver:'Waivers',free_agent:'Free agency',trade:'Trade',unknown:'Unverified source'};
const source=k=>srcNames[k]||'Unknown';let current=null,request=0,sort='lineupEfficiencyPct',sortAsc=false,week=0,moveFilter='all',draftSort='pick';
const discOpen={},discAttr=k=>`data-fo-disc="${k}"${discOpen[k]?' open':''}`;
const section=(title,body,sub='',disc='')=>{let n=0;body=body.replace(/(class="fo-scroll"[^>]*aria-label=")"/g,(m,a)=>a+esc(title)+(n++?' ('+n+')':'')+'"');const inner=`${sub?`<p class="fo-note">${esc(sub)}</p>`:''}${body}`;return disc?`<section class="panel fo-panel fo-disclosure"><details ${discAttr(disc)}><summary><h2>${esc(title)}</h2></summary>${inner}</details></section>`:`<section class="panel fo-panel"><h2>${esc(title)}</h2>${inner}</section>`;};
const table=(headers,rows,empty='No qualifying records.',label='',cc=[])=>rows.length?`<div class="fo-scroll" tabindex="0" role="region" aria-label="${esc(label)}"><table class="fo-table"><thead><tr>${headers.map((h,i)=>`<th scope="col"${cc[i]?` class="${cc[i]}"`:''}>${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows.map(r=>'<tr>'+r.map((c,i)=>`<td${cc[i]?` class="${cc[i]}"`:''}>${c}</td>`).join('')+'</tr>').join('')}</tbody></table></div>`:`<p class="fo-note">${esc(empty)}</p>`;
const kpi=(v,l,sub='')=>`<div class="fo-kpi"><strong>${esc(v)}</strong><span>${esc(l)}</span>${sub?`<small>${esc(sub)}</small>`:''}</div>`;
const grid=(...items)=>`<div class="fo-kpis">${items.join('')}</div>`;
const opts=(list,selected)=>list.map(([v,l])=>`<option value="${esc(v)}" ${String(v)===String(selected)?'selected':''}>${esc(l)}</option>`).join('');
const select=(id,label,list,selected)=>`<label class="fo-control">${esc(label)} <select id="${id}">${opts(list,selected)}</select></label>`;
const teamButton=(id,names)=>`<button class="fo-team" data-fo-team="${esc(id)}">${esc(names[id]||id)}</button>`;
const note='Grades summarize observed outcomes. Hindsight uses weekly roster snapshots and excludes IR; exact kickoff availability, historical projections and failed waiver claims are unverified. Provisional zero scores are identified.';
function validate(p,d){if(!p||p.schemaVersion!==1||p.season!==d.season||!Number.isInteger(p.completedWeek)||p.completedWeek<1||p.completedWeek>d.regularSeasonWeeks||!p.teams||Object.keys(p.teams).length!==d.teams.length||!d.teams.every(t=>{const x=p.teams[t.id];return x&&x.summary&&Array.isArray(x.weeks)&&x.weeks.length===p.completedWeek&&['draft','stints','departures','trades'].every(k=>Array.isArray(x[k]));}))throw Error('Invalid Front Office snapshot');return p;}
const ranks=(p,key,asc=false)=>Object.entries(p.teams).map(([id,x])=>({id,v:x.summary[key]})).filter(x=>Number.isFinite(x.v)).sort((a,b)=>asc?a.v-b.v:b.v-a.v);
const rank=(p,id,key,asc=false)=>{const l=ranks(p,key,asc),x=l.find(z=>z.id===id);return x?1+l.filter(z=>asc?z.v<x.v:z.v>x.v).length:null;};
function breakdown(s){const total=s.points;return Object.entries(s.pointsBySource).map(([k,v])=>`<div class="fo-source"><span>${esc(source(k))}</span><div class="fo-track"><i style="width:${Math.max(0,Math.min(100,100*v/(total||1)))}%"></i></div><strong>${num(v)} pts</strong></div>`).join('');}
function awards(p,names){const definitions=[['Draft Day Genius','Highest cumulative original draft contribution above round peers','draftRoundPeerMeanDelta',false,v=>signed(v)+' pts'],['Wizard of Waivers','Most starter points from verified waiver stints',s=>s.pointsBySource.waiver,false,v=>num(v)+' pts'],['Free Agency Specialist','Most starter points from verified free-agent stints',s=>s.pointsBySource.free_agent,false,v=>num(v)+' pts'],['Sunday Surgeon','Highest hindsight lineup efficiency','lineupEfficiencyPct',false,pct],['Golden Horseshoe','Most wins above all-play expectation','scheduleLuckWins',false,v=>signed(v,2)+' wins'],['Murphy’s Manager','Fewest wins relative to all-play expectation','scheduleLuckWins',true,v=>signed(v,2)+' wins'],['Benchwarmer Bandit','Most recoverable hindsight points','recoverablePoints',false,v=>num(v)+' pts'],['Biggest Hindsight Opportunity','Most losses reversible versus actual opponent scores','hindsightReversibleLosses',false,v=>num(v,0)+' losses'],['Keeper of Kings','Highest observed keeper starter points',s=>s.keepers?s.pointsBySource.keeper:null,false,v=>num(v)+' pts'],['Roster Revolving Door','Most observed non-trade roster departures','observedDepartures',false,v=>num(v,0)+' departures']];if(Object.values(p.teams).every(x=>x.assessment)){definitions.push(['Diamond Miner','Best cumulative round-peer contribution from non-keeper rounds 9+',null,false,v=>signed(v)+' pts'],['The One That Got Away','Largest observed paired production gap over four completed weeks',null,false,v=>signed(v)+' pts'],['Clutch Commander','Highest close-game hindsight efficiency (at least three close games)',null,false,pct],['Bargain Hunter','Waiver + free-agent starter points per observed acquisition stint (minimum five)',null,false,v=>num(v)+' pts']);}if(Object.values(p.teams).some(x=>x.trades?.some(z=>Number.isFinite(z.observedProductionGap)&&z.observedProductionGap>0)))definitions.push(['Trade Master','Largest positive observed four-week trade production gap',s=>null,false,v=>signed(v)+' pts']);const awardCat={'Draft Day Genius':'Draft','Diamond Miner':'Draft','Keeper of Kings':'Keepers','Wizard of Waivers':'Waivers & free agency','Free Agency Specialist':'Waivers & free agency','Bargain Hunter':'Waivers & free agency','Sunday Surgeon':'Lineups','Benchwarmer Bandit':'Lineups','Biggest Hindsight Opportunity':'Lineups','Clutch Commander':'Close games','Golden Horseshoe':'Schedule luck','Murphy’s Manager':'Schedule luck','Roster Revolving Door':'Roster moves','The One That Got Away':'Roster moves','Trade Master':'Trades'};const extraKeys={'Diamond Miner':'lateRoundDelta','The One That Got Away':'largestFullWindowDropGap','Clutch Commander':'criticalEfficiency','Bargain Hunter':'acquisitionPointsPerStint'};return `<div class="fo-awards">${definitions.map(([title,desc,key,asc,fmt],i)=>{let a=Object.entries(p.teams).map(([id,x])=>({id,v:title==='Trade Master'?Math.max(-Infinity,...x.trades.filter(z=>Number.isFinite(z.observedProductionGap)&&z.observedProductionGap>0&&z.throughWeek-z.fromWeek===3).map(z=>z.observedProductionGap)):key===null?(title==='Clutch Commander'&&x.assessment.criticalGames<3?null:x.assessment[extraKeys[title]]):typeof key==='function'?key(x.summary):x.summary[key]})).filter(x=>Number.isFinite(x.v)).sort((a,b)=>asc?a.v-b.v:b.v-a.v);if(!a.length)return '';let leaders=a.filter(x=>x.v===a[0].v);return `<article class="fo-award"><div class="fo-award-no">${esc(awardCat[title]||'Award')}</div><h3>${esc(title)}</h3><div class="fo-award-value">${esc(fmt(a[0].v))}</div><div>${leaders.map(x=>teamButton(x.id,names)).join(' · ')}</div><p>${esc(desc)}${leaders.length>1?' · Shared lead':''}</p></article>`}).join('')}</div>`;}
const gradeNames={draft:'Draft',keeper:'Keepers',acquisitions:'Waivers & free agency',departures:'Player releases',trades:'Trades',lineups:'Lineups',closeGames:'Close-game lineups',roster:'Roster readiness'};
const reportWeights={management:60,season:25,recent:15};
const recentWindow=4;
const gradeThresholds=[[97,'A+'],[93,'A'],[90,'A−'],[87,'B+'],[83,'B'],[80,'B−'],[77,'C+'],[73,'C'],[70,'C−'],[67,'D+'],[63,'D'],[60,'D−'],[0,'F']];
const resultBasis='50 + 50 × (60% all-play win share + 40% actual win share).';

function derivedGrade(score,basis){
  const rounded=Number.isFinite(score)?Number(score.toFixed(2)):null;
  return {score:rounded,letter:rounded===null?null:gradeThresholds.find(([floor])=>rounded>=floor)?.[1],basis};
}

function resultGrade(weeks){
  if(!weeks.length||!weeks.every(w=>[w.actual,w.opponentPoints,w.allPlayExpectedWin].every(Number.isFinite)&&w.allPlayExpectedWin>=0&&w.allPlayExpectedWin<=1))return null;
  const totals={wins:0,ties:0,losses:0,allPlay:0,points:0};
  for(const w of weeks){
    totals[w.actual>w.opponentPoints?'wins':w.actual<w.opponentPoints?'losses':'ties']++;
    totals.allPlay+=w.allPlayExpectedWin;
    totals.points+=w.actual;
  }
  const allPlay=totals.allPlay/weeks.length;
  const winShare=(totals.wins+.5*totals.ties)/weeks.length;
  const score=50+50*(.6*allPlay+.4*winShare);
  return {grade:derivedGrade(score,resultBasis),score,record:record(totals),allPlay,pointsPerGame:totals.points/weeks.length};
}

function reportProfile(x){
  const management=x.reportCard?.overall;
  const season=resultGrade(x.weeks);
  const last=x.weeks.slice(-recentWindow);
  const recent=resultGrade(last);
  const latest=last.at(-1);
  const latestResult=latest?Math.sign(latest.actual-latest.opponentPoints):null;
  let streak=0;
  for(let i=x.weeks.length-1;i>=0;i--){
    const w=x.weeks[i];
    if(Math.sign(w.actual-w.opponentPoints)!==latestResult)break;
    streak++;
  }
  const score=Number.isFinite(management?.score)&&season&&recent
    ?(reportWeights.management*management.score+reportWeights.season*season.score+reportWeights.recent*recent.score)/100
    :null;
  return {management,season,recent,last,latest,streak:latestResult===null?'—':(latestResult>0?'W':latestResult<0?'L':'T')+streak,
    overall:derivedGrade(score,'60% roster management, 25% season results, 15% recent form.')};
}

function injuryProfile(x){
  const exitCoverage=Boolean(x.lineupGrading);
  const exits=x.weeks.filter(w=>w.verifiedExit);
  const comparable=exits.filter(w=>[w.actual,w.optimalPoints,w.verifiedExit.optimalPoints].every(Number.isFinite));
  const availabilityCoverage=Array.isArray(x.draftAbsences)&&x.draft.every(p=>Array.isArray(p.availability?.missed));
  const picks=x.draft.flatMap(p=>{
    const misses=p.availability?.missed||[];
    return misses.length?[{pick:p,held:misses.filter(m=>m.held),after:misses.filter(m=>!m.held)}]:[];
  });
  const held=sum(picks,p=>p.held.length);
  const positions=availabilityCoverage?x.draftAbsences.flatMap(row=>{
    const unavailable=picks.filter(p=>p.pick.position===row.position&&p.held.some(m=>m.week===row.week));
    return unavailable.length?[{...row,unavailable}]:[];
  }):[];
  return {exitCoverage,exits,comparable,availabilityCoverage,picks,held,positions,
    starters:sum(exits,w=>w.verifiedExit.starters.length),
    removed:comparable.length?sum(comparable,w=>w.optimalPoints-w.verifiedExit.optimalPoints):null,
    remaining:comparable.length?sum(comparable,w=>w.verifiedExit.optimalPoints-w.actual):null};
}

const sum=(rows,select)=>rows.reduce((total,row)=>total+select(row),0);

function gradeMark(g, digits=1){if(!g||!Number.isFinite(g.score))return '<span class="fo-grade fo-grade-na" title="Insufficient evidence or not applicable">N/A</span>';return `<span class="fo-grade fo-grade-${esc(g.letter.charAt(0))}" title="${esc(g.basis)}${g.provisional?' · Partial window, excluded from composite':''}">${esc(g.letter)} <small>${num(g.score,FF()?1:digits)}</small>${g.provisional?' *':''}</span>`;}
function gradeComparison(grade, original, rank){
  const mark=gradeMark(grade, original ? 2 : 1);
  if(!original) return mark;
  const ranked=Number.isInteger(rank) && Number.isInteger(original.rank);
  const rankChanged=ranked && rank!==original.rank;
  const place=ranked ? `<small>Rank #${rank}</small>` : '';
  const comparable=Number.isFinite(original.score) && Number.isFinite(grade?.score);
  const scoreChanged=comparable && (num(grade.score,FF()?1:2)!==num(original.score,FF()?1:2) || grade.letter!==original.letter);
  const priorScore=scoreChanged ? `Grade ${esc(original.letter)} · ${num(original.score,FF()?1:2)}` : '';
  const priorRank=rankChanged ? `Rank #${original.rank}` : '';
  const context=scoreChanged || rankChanged ? `<details class="fo-baseline"><summary>${scoreChanged?'Injury adjustment':'Rank change'}</summary><small>Before injury adjustment<br>${[priorScore,priorRank].filter(Boolean).join(' · ')}</small></details>` : '';
  return `<div class="fo-grade-pair">${mark}${place}${context}</div>`;
}
function gradeLeague(p,names){
  const rows=Object.entries(p.teams).filter(([,x])=>x.reportCard)
    .map(([id,x])=>({id,x,profile:reportProfile(x),injury:injuryProfile(x)}))
    .sort((a,b)=>(b.profile.overall.score??-1)-(a.profile.overall.score??-1));
  const keys=Object.keys(rows[0]?.x.reportCard.categories||{});
  const graded=rows.some(({x})=>x.lineupGrading);
  return section('League manager report cards',table(
    ['Team','Overall outcome grade','Roster management grade','Season results','Recent form','Management evidence weight','Draft/keeper games missed while held','Locked-exit gap removed',
      ...keys.map(k=>k==='lineups'&&graded?'Injury-adjusted lineups':gradeNames[k]||k)],
    rows.map(({id,x,profile,injury})=>[teamButton(id,names),gradeMark(profile.overall,2),gradeMark(profile.management,2),
      gradeMark(profile.season?.grade,2),gradeMark(profile.recent?.grade,2),wt(x.reportCard.coveredWeight),
      injury.availabilityCoverage?String(injury.held):'—',Number.isFinite(injury.removed)?num(injury.removed)+' pts':'—',
      ...keys.map(k=>gradeComparison(x.reportCard.categories[k],k==='lineups'&&x.lineupGrading?.originalLineup))])),
    'The overall grade combines roster management, season results and recent form. Management evidence weight shows the share of the management categories that could be scored.');
}
const ordinal=n=>n+(n%100>=11&&n%100<=13?'th':({1:'st',2:'nd',3:'rd'}[n%10]||'th'));
function weekRank(p,w){
  const scores=Object.values(p.teams).map(t=>(t.weeks||[]).find(z=>z.week===w.week)?.actual);
  if(!scores.length||!scores.every(Number.isFinite))return '';
  const place=1+scores.filter(s=>s>w.actual).length,tied=scores.filter(s=>s===w.actual).length>1?'tied for ':'';
  if(place===1)return tied+'highest score of the week';
  if(!scores.some(s=>s<w.actual))return tied+'lowest score of the week';
  return `${tied}${ordinal(place)}-highest of ${scores.length} scores this week`;
}
function gradeCard(x,profile,p,id,names){
  const c=x.reportCard, review=x.lineupGrading;
  if(!c) return '';
  const context=(r,label)=>r?`${esc(label)} · ${esc(r.record)} · ${pct(r.allPlay*100)} all-play · ${num(r.pointsPerGame)} pts/game`:'—';
  const components=table(['Overall grade component','Grade','Weight','Results and evidence'],[
    ['Roster management grade',gradeComparison(profile.management,review?.originalOverall),wt(reportWeights.management),`${wt(c.coveredWeight)} of management category weight available.`],
    ['Season results',gradeMark(profile.season?.grade,2),wt(reportWeights.season),context(profile.season,`Weeks 1–${profile.latest?.week??'—'}`)],
    ['Recent form',gradeMark(profile.recent?.grade,2),wt(reportWeights.recent),context(profile.recent,`Weeks ${profile.last[0]?.week??'—'}–${profile.latest?.week??'—'}`)]
  ],undefined,'Overall grade components');
  const latest=profile.latest;
  const best=latest?.verifiedExit?.optimalPoints??latest?.optimalPoints;
  const stillShort=Number.isFinite(best)&&best<latest?.opponentPoints;
  const outcome=latest&&Number.isFinite(latest.actual)&&Number.isFinite(latest.opponentPoints)?`${latest.actual>latest.opponentPoints?'<span class="ds-win">Won</span>':latest.actual<latest.opponentPoints?'<span class="ds-loss">Lost</span>':'<span class="ds-tie">Tied</span>'} ${num(latest.actual)}–${num(latest.opponentPoints)} to`:'Result unavailable vs';
  const rankText=latest?weekRank(p,latest):'';
  const latestDetail=latest?`<p><strong>Week ${latest.week}</strong> · ${outcome} ${esc(names[latest.opponent]||latest.opponent)}${rankText?' · '+rankText:''} (${pct(latest.allPlayExpectedWin*100)} all-play)${Number.isFinite(best)?` · Best legal lineup ${num(best)} pts (${num(best-latest.actual)} pts of hindsight upside)`:''}.${stillShort?` That lineup still falls ${num(latest.opponentPoints-best)} points short.`:''} <button type="button" class="fo-team" data-fo-week="${latest.week}">Review lineup ›</button></p>`:'';
  return section('Manager report card',`<div class="fo-grade-head"><div><span>Overall outcome grade</span>${gradeMark(profile.overall,2)}</div><div><span>Season record</span><strong>${esc(profile.season?.record??'—')}</strong></div><div><span>Current streak</span><strong>${esc(profile.streak)}</strong></div></div>`+
    components+latestDetail+
    '<h3>Roster management breakdown</h3>'+
    table(['Category','Outcome grade','Base weight'],Object.entries(c.categories).map(([k,g])=>{const cat=k==='lineups'&&review?'Injury-adjusted lineups':gradeNames[k]||k;return [
      `${esc(cat)} <details class="fo-basis"><summary aria-label="${esc('How the '+cat+' grade is calculated')}">?</summary><div class="fo-basis-text">${esc(g.basis)}</div></details>`,gradeComparison(g,k==='lineups'&&review?.originalLineup,review?.lineupRank),wt(g.weight)];}),undefined,'Roster management breakdown'),
    'The results grades weight performance against the league at 60% and actual record at 40%. Recent form uses up to four weeks and also contributes to season results.');
}

function injuryCard(x){
  const injury=injuryProfile(x), coverage=x.lineupGrading?.coverage;
  const pts=value=>Number.isFinite(value)?num(value)+' pts':'—';
  const gap=(a,b)=>Number.isFinite(a)&&Number.isFinite(b)?pts(a-b):'—';
  const exitRows=injury.exits.map(w=>[
    `<button type="button" class="fo-team" data-fo-week="${w.week}">Week ${w.week}</button>`,
    w.verifiedExit.starters.map(injurySource).join(', '),
    pts(w.actual),pts(w.optimalPoints),pts(w.verifiedExit.optimalPoints),
    gap(w.optimalPoints,w.verifiedExit.optimalPoints),gap(w.verifiedExit.optimalPoints,w.actual),
    Number.isFinite(w.verifiedExit.optimalPoints)?(w.provisionalActiveScores?'Provisional active scores':'Comparable'):'Comparison unavailable'
  ]);
  const heldByPlayer=injury.picks.slice().sort((a,b)=>b.held.length-a.held.length||a.pick.pick-b.pick.pick);
  const weeksAndEvidence=entries=>entries.length?entries.map(m=>`W${m.week} (${esc(m.evidence)})`).join(', '):'—';
  const positionRows=injury.positions.map(row=>[
    `W${row.week}`,esc(row.position),row.unavailable.map(p=>esc(p.pick.name)).join(', '),
    row.starters.length?row.starters.map(s=>`${esc(s.name)} · ${pts(s.points)}${s.provisional?' (provisional)':''}`).join('<br>'):'—'
  ]);
  return section('Injury impact',grid(
    kpi(injury.exitCoverage?String(injury.starters):'—','Verified in-game exits',`${injury.comparable.length} comparable team-weeks`),
    kpi(pts(injury.removed),'Locked-exit gap removed','Unrestricted best score minus lock-aware best score'),
    kpi(pts(injury.remaining),'Remaining bench gap','Lock-aware best score minus actual, in those same weeks'),
    kpi(injury.availabilityCoverage?String(injury.held):'—','Draft/keeper games missed while held','Verified medical absences during original ownership')
  )+
    (coverage?`<p class="fo-note">${coverage.reviewed} team-weeks with sourced injury reviews · ${coverage.open} with open cases.</p>`:'')+
    `<details class="fo-injury-detail"><summary>Verified exits by week</summary>${table(
      ['Week','Verified starter exits','Actual','Unrestricted best','Lock-aware best','Gap removed','Remaining gap','Evidence'],
      exitRows,injury.exitCoverage?'No verified locked exits in the published review.':'Locked-exit review is unavailable in this snapshot.','Verified exits by week'
    )}<p class="fo-note">The gap removed measures how much of the hindsight bench gap disappears when injured starters stay locked. Healthy-player production is unobserved.</p></details>`+
    `<details class="fo-injury-detail"><summary>Missed games and position coverage</summary>${table(
      ['Player','Position','Games missed while held','Verified weeks while held','Games missed after departure','Observed points per original-stint start'],
      injury.availabilityCoverage?heldByPlayer.map(({pick,held,after})=>[
        esc(pick.name),esc(pick.position||'—'),String(held.length),weeksAndEvidence(held),String(after.length),
        pick.originalStintStarts>=3&&Number.isFinite(pick.originalStintPoints)
          ?`${num(pick.originalStintPoints/pick.originalStintStarts)} pts (${pick.originalStintStarts} starts)`:'—'
      ]):[],injury.availabilityCoverage?'No verified missed games for drafted players or keepers.':'Draft availability is unavailable in this snapshot.','Missed games by player'
    )}${table(['Week','Position','Unavailable while held','Actual same-position starters'],
      positionRows,'No documented position-weeks with a player held and medically unavailable.','Position coverage while held'
    )}<p class="fo-note">A player missing one week counts as one player-game. Simultaneous absences stay visible together. Starter points describe the actual lineup that week. Points per start are a production reference for players with at least three starts.</p></details>`,
    'Verified absences and lineup constraints show where injuries limited your options. The point comparisons use observed weekly roster scores.');
}
function injurySource(starter){
  const label=esc(starter.name);
  const timing=starter.quarter?` (injury recorded in Q${esc(starter.quarter)}${starter.clock?' at '+esc(starter.clock):''})`:'';
  if(!/^https:\/\//i.test(starter.source||'')) return label+timing;
  return `<a href="${esc(starter.source)}" target="_blank" rel="noopener noreferrer">${label}</a>${timing}`;
}
function weeklyGrade(row,review){
  const exit=row.verifiedExit;
  if(!review) return `<p>Weekly outcome grade ${gradeMark(row.outcomeGrade)}</p>`;
  if(!exit) return `<h3>Weekly lineup grade</h3>${gradeMark(row.outcomeGrade,2)}<p class="fo-note">This week uses the unrestricted lineup benchmark.</p>`;
  const lead=`<h3>Weekly lineup grade</h3>${gradeComparison(row.outcomeGrade,exit.originalGrade)}<p>Verified starter exit${exit.starters.length===1?'':'s'} · ${exit.starters.map(injurySource).join(', ')}</p>`;
  if(!Number.isFinite(exit.optimalPoints)) return lead+'<p>The locked-lineup comparison was unavailable. This week uses its original grading basis.</p>';
  return lead+`<p>Keeping the injured starter${exit.starters.length===1?'':'s'} in the original slot${exit.starters.length===1?'':'s'} gives a best legal score of <strong>${num(exit.optimalPoints)}</strong>.
    The actual lineup scored <strong>${num(row.actual)}</strong>, leaving <strong>${num(exit.optimalPoints-row.actual)} points</strong> available from the other slots.</p>`;
}
const weeksText = list => list.map(w=>'W'+w).join(', ');
const proofLink = (url, label) => typeof url==='string' && url.startsWith('https://')
  ? `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(label)}</a>` : esc(label);
const rosterProof='https://github.com/nflverse/nflverse-data/releases/tag/weekly_rosters';
const outProof='https://github.com/nflverse/nflverse-data/releases/tag/injuries';
function pickEvidence(p,ref,team){
  const a=p.availability;
  if(!a) return '';
  const title=[a.leagueRank&&p.position?`FFFL ${p.position}${a.leagueRank}`:'',a.marketRank&&p.position?`ESPN ${p.position}${a.marketRank}`:'',
    a.missed.length?`${a.missed.length} verified missed game${a.missed.length===1?'':'s'}`:''].filter(Boolean).join(' · ');
  const facts=[];
  if(a.marketRank) facts.push(`${proofLink(ref.source,'ESPN PPR preseason board')} (${esc(ref.date)}) ranked ${esc(p.name)} ${esc(p.position)}${a.marketRank}.`);
  if(a.preseasonNote) facts.push(`${proofLink(a.preseasonNote.url,a.preseasonNote.date)} · ${esc(a.preseasonNote.text)}`);
  if(a.seasonNote) facts.push(proofLink(a.seasonNote.url,a.seasonNote.text));
  if(a.missed.length){
    for(const held of [true,false]){
      const missed=a.missed.filter(m=>m.held===held);
      if(missed.length) facts.push(`${held?'During original ownership':'Continuing absence after departure'} · ${missed.map(m=>'W'+m.week+' '+proofLink(m.evidence==='Out'?outProof:rosterProof,m.evidence)).join(', ')}.`);
    }
  }
  if(a.missed.length && p.position==='QB'){
    const depth=team.draft.filter(other=>other.pick!==p.pick&&other.position==='QB'&&other.originalStintStarts>0);
    for(const other of depth) facts.push(`Also drafted at QB · ${esc(other.name)}, ${other.originalStintStarts} starts and ${num(other.originalStintPoints)} points during original ownership.`);
  }
  if(a.byes.length) facts.push('NFL bye · '+weeksText(a.byes)+'.');
  if(a.benchPlayed.length) facts.push('Played in the NFL while outside the fantasy starting lineup · '+weeksText(a.benchPlayed)+'.');
  if(a.unverified.length) facts.push('Availability unverified · '+weeksText(a.unverified)+'.');
  if(Number.isFinite(p.roundPeerDelta)) facts.push(`This pick returned ${num(Math.abs(p.roundPeerDelta),FF()?1:2)} starter points ${p.roundPeerDelta>=0?'above':'below'} the same-round non-keeper average used for the team draft grade.`);
  facts.push(`${p.originalStintStarts} fantasy starts produced ${num(p.originalStintPoints)} points during original ownership.`);
  return `<details><summary>${esc(title||'Pick evidence')}</summary><ul>${facts.map(f=>'<li>'+f+'</li>').join('')}</ul></details>`;
}
function draftSeasonReview(x){
  if(!x.draftAbsences) return '';
  const affected=x.draft.filter(p=>p.availability?.missed.length).sort((a,b)=>b.availability.missed.length-a.availability.missed.length||a.pick-b.pick);
  if(!affected.length) return section('Draft availability','<p>The available records identify no verified missed games tied to this draft class through the current week.</p>');
  const top=affected[0], a=top.availability;
  const held=a.missed.filter(w=>w.held).length;
  const peers=x.draft.filter(p=>p.position===top.position&&p!==top&&p.originalStintStarts>0).sort((a,b)=>b.originalStintPoints-a.originalStintPoints);
  const qb=affected.filter(p=>p.position==='QB').sort((a,b)=>a.pick-b.pick)[0];
  const cover=qb&&x.draft.filter(p=>p.position==='QB'&&p!==qb&&p.originalStintStarts>0).sort((a,b)=>b.originalStintPoints-a.originalStintPoints)[0];
  const qbReview=qb&&cover?`<p><strong>Drafted QB depth</strong> · ${esc(qb.name)} was selected at pick ${qb.pick}${qb.availability.marketRank?' (preseason ESPN QB'+qb.availability.marketRank+')':''} and missed ${qb.availability.missed.length} verified games. ${esc(cover.name)} was drafted at pick ${cover.pick} and supplied ${num(cover.originalStintPoints)} points in ${cover.originalStintStarts} starts across the season.</p>`:'';
  const otherCases=affected.slice(1).map(p=>esc(p.name)+' ('+p.availability.missed.length+')');
  const room=x.draftAbsences.filter(r=>r.entireDraftedRoom);
  const depth=peers.length&&top.position!=='QB'?` Fellow drafted ${esc(top.position)} ${esc(peers[0].name)} contributed ${num(peers[0].originalStintPoints)} points in ${peers[0].originalStintStarts} starts across the season.`:'';
  return section('Draft availability',`<p><strong>${esc(top.name)}</strong> missed ${a.missed.length} verified NFL games. ${held} fell during original ownership and ${a.missed.length-held} continued after departure.${depth}</p>
    ${otherCases.length?`<p>Other drafted players with verified missed games · ${otherCases.join(', ')}.</p>`:''}
    ${qbReview}
    ${room.length?`<p>Every player originally drafted at the position was unavailable together in ${room.map(r=>'W'+r.week+' ('+esc(r.position)+')').join(', ')}.</p>`:''}
    <button data-view="fodraft">Draft & keepers ›</button>`,'Consider availability and the production from drafted depth when reviewing draft strategy.');
}
function positionCoverage(x){
  if(!x.draftAbsences) return '';
  return section('Who started during drafted-player absences',table(['Week','Position','Verified unavailable','Actual fantasy starters and points'],
    x.draftAbsences.map(r=>['W'+r.week,esc(r.position),'<div class="fo-fit">'+esc(r.missing.join(', '))+(r.entireDraftedRoom?' · Entire drafted group':'')+'</div>',
      r.starters.map(p=>esc(p.name)+' · '+esc(source(p.source))+' · '+num(p.points)+(p.provisional?'*':'')+' pts').join('<br>')||'No identified starter']),undefined,'',['','','fo-col-unavail','fo-col-fill']),
    'Each row counts the position once for the week. Starters include eligible FLEX starters at their identified position. * Provisional score. Historical waiver availability is unverified.');
}

function seasonReview(x){const r=x.seasonReview,c=x.reportCard,a=x.assessment,s=x.summary;if(!r||!c)return '';const names=gradeNames;const action={draft:'Compare the original pick and its preseason expectation with the return, verified missed games and production from drafted depth before changing your draft strategy.',keeper:'Review keeper production alongside the actual keeper cost before next draft.',acquisitions:'Target upgrades at positions where your roster lacks a strong alternative. Review marginal upgrade and essential coverage weeks rather than transaction volume.',departures:'Review the largest paired four-week production gaps before repeating similar releases.',trades:'Compare the observed four-week return and later production; do not extrapolate a single trade.',lineups:'Review reversible losses and optimal substitutions. Check pregame availability and projections before treating a hindsight gap as a mistake.',roster:'Review positions without backup coverage. Preserve FLEX flexibility without treating a backup K or D/ST as mandatory.'};const item=(k,adv)=>`<div class="fo-swap"><div><strong>${esc(names[k]||k)}</strong><p class="fo-note">${esc(adv?action[k]||'Review the supporting evidence.':c.categories[k].basis)}</p></div>${gradeMark(c.categories[k],k==='lineups'&&x.lineupGrading?2:1)}</div>`;const picks=x.draft.filter(z=>Number.isFinite(z.positionPeerDelta)).sort((u,v)=>v.positionPeerDelta-u.positionPeerDelta);const drops=x.departures.filter(z=>z.throughWeek-z.firstAbsentWeek===3&&Number.isFinite(z.observedProductionGap)&&z.observedProductionGap>0).sort((u,v)=>v.observedProductionGap-u.observedProductionGap);const weeks=x.weeks.filter(z=>z.hindsightReversibleLoss||z.hindsightTieToWin).sort((u,v)=>(v.recoverable??0)-(u.recoverable??0));return section('Personalized season review',grid(kpi(record(s),'Actual record'),kpi(num(s.allPlayExpectedWins,2),'All-play expected wins'),kpi(signed(s.scheduleLuckWins,2),'Schedule luck'))+`<div class="fo-two"><div><h3>Measured strengths</h3>${r.strengths.map(k=>item(k,false)).join('')||'<p class="fo-note">No scored category reached 80.</p>'}</div><div><h3>Review priorities for next season</h3>${r.priorities.map(k=>item(k,true)).join('')||'<p class="fo-note">No scored category below 80. Continue reviewing individual decisions.</p>'}</div></div><h3>Specific evidence to investigate</h3>${table(['Evidence','Result'],[...(picks.length?[[esc('Best positional draft result: '+picks[0].name),signed(picks[0].positionPeerDelta)+' pts'],[esc('Lowest positional draft result: '+picks.at(-1).name),signed(picks.at(-1).positionPeerDelta)+' pts']]:[]),...(drops.length?[[esc('Largest paired release gap: '+drops[0].name),signed(drops[0].observedProductionGap)+' pts']]:[]),...(weeks.length?[[`<button data-fo-week="${weeks[0].week}">Review Week ${weeks[0].week} ›</button>`,num(weeks[0].recoverable)+' unrestricted hindsight pts']]:[]),['Marginal upgrade points',num(a.acquisitionUpgradePoints)],['Essential coverage player-weeks',num(a.acquisitionCoverageWeeks,0)],['Unscored categories',esc(r.unscored.map(k=>names[k]||k).join(', ')||'None')]])}<p class="fo-note">Matchup luck is separate. Weekly lineup reviews show any verified exit used in grading. Historical waiver priority, unsuccessful claims and pre-kickoff availability remain unverified. Recommendations are investigations, not causal verdicts.</p>`,'Individual results and review priorities through the current finalized week.');}
function render(){if(!current)return;const {v,p,d,id,names}=current, root=document.getElementById(v), x=p.teams[id],s=x.summary;const C=globalThis.FFFL_FRONT_OFFICE.compact,header=C?`<p class="fo-hero">${esc((v==='foleague'||v==='foawards'?'All '+d.teams.length+' teams':names[id])+' · through Week '+p.completedWeek+(C.formatDay?' · updated '+C.formatDay(p.generatedAt):''))}</p>`:`<div class="fo-banner"><div><div class="fo-eyebrow">FRONT OFFICE · THROUGH WEEK ${p.completedWeek}</div><h1>${esc(v==='foawards'?'League awards':v==='foleague'?'Management leaderboards':names[id])}</h1><p>${esc(v==='foawards'?'The season’s leaders, updated with the data.':v==='foleague'?'Compare measurable management outcomes across all 12 teams.':'Roster management outcomes, evidence and opportunities.')}</p></div><div class="fo-stamp">${esc(new Date(p.generatedAt).toLocaleString())}</div></div>`;
let body='';
if(v==='frontoffice'){body=gradeCard(x,reportProfile(x),p,id,names)+injuryCard(x)+seasonReview(x)+draftSeasonReview(x)+grid(kpi(record(s),'Actual record'),kpi(pct(s.lineupEfficiencyPct),'Hindsight lineup efficiency',`Rank #${rank(p,id,'lineupEfficiencyPct')??'—'}`),kpi(signed(s.draftRoundPeerMeanDelta)+' pts','Draft value vs. round peers',`Rank #${rank(p,id,'draftRoundPeerMeanDelta')??'—'}`),kpi(signed(s.scheduleLuckWins,2),'Schedule luck','Actual minus expected wins'))+`<div class="fo-two">${section('Where your points came from',`<div class="fo-total">${num(s.points)} pts</div>${breakdown(s)}`,'Starter scoring by observed ownership source; unknown stays unassigned.')}${section('Season opportunities',grid(kpi(num(s.recoverablePoints),'Recoverable points'),kpi(String(s.hindsightReversibleLosses),'Hindsight-reversible losses',s.hindsightTieToWins>0?`+${s.hindsightTieToWins} tie that flips to a win`:''),kpi(pct(s.acquisitionUtilizationPct),'Acquisition stints used'),kpi(String(s.departuresStartedElsewhere),'Departures started elsewhere')),'Explore the detailed views before assigning blame.')}</div>`+section('Investigate your season',`<div class="fo-links">${[['fodraft','Draft & keepers'],['fomoves','Roster moves'],['folineups','Lineups'],['foluck','Schedule luck'],['foleague','Leaderboard'],['foopportunity','Skill & opportunity'],['foawards','League awards']].map(([a,b])=>`<button data-view="${a}">${b} ›</button>`).join('')}</div>`,'Outcome percentiles summarize observed results. Weekly lineup grades show the benchmark used for verified starter exits.','investigate');}
if(v==='frontoffice'&&x.assessment){const a=x.assessment;body+=section('Manager outcome profile',grid(kpi(num(a.outcomeIndex),'Outcome index','Relative draft + lineup outcomes, not skill'),kpi(num(a.draftOutcomePercentile),'Draft outcome percentile'),kpi(num(a.lineupOutcomePercentile),'Lineup outcome percentile'),kpi(signed(a.positionDraftMeanDelta),'Position-adjusted draft value',`${a.positionDraftCompared}/${a.nonKeeperPicks} picks comparable`))+`<button data-view="foopportunity">Skill & opportunity ›</button>`,'No causal grade is assigned to missing waiver or decision-time data.','profile');}
if(v==='foleague'){const fields=[['lineupEfficiencyPct','Lineup efficiency'],['draftRoundPeerMeanDelta','Draft value vs. round peers'],['recoverablePoints','Recoverable points'],['hindsightReversibleLosses','Reversible losses'],['scheduleLuckWins','Schedule luck'],['acquisitionUtilizationPct','Acquisition utilization'],['points','Points scored']],K={lineupEfficiencyPct:'Lineup efficiency',draftRoundPeerMeanDelta:'Draft value vs. round peers',recoverablePoints:'Recoverable',hindsightReversibleLosses:'Reversible losses',scheduleLuckWins:'Schedule luck'},keyCol=(a,q)=>{const at=['Rank','Team','Record','Lineup efficiency','Draft value vs. round peers','Waiver + FA points','Recoverable','Reversible losses','Schedule luck'].indexOf(K[sort]);if(sort==='acquisitionUtilizationPct')a.splice(2,0,q?pct(q.acquisitionUtilizationPct):'Acquisition utilization');else if(sort==='points')a.splice(2,0,q?num(q.points):'Points scored');else if(at>2)a.splice(2,0,a.splice(at,1)[0]);return a};let l=ranks(p,sort,sortAsc);body=section('League comparison',`<div class="fo-controls">${select('foSort','Rank by',fields,sort)}${select('foDirection','Direction',[['desc','Highest first'],['asc','Lowest first']],sortAsc?'asc':'desc')}</div>${table(keyCol(['Rank','Team','Record','Lineup efficiency','Draft value vs. round peers','Waiver + FA points','Recoverable','Reversible losses','Schedule luck']),l.map(({id},i)=>{let q=p.teams[id].summary;return keyCol([String(rank(p,id,sort,sortAsc)),teamButton(id,names),record(q),pct(q.lineupEfficiencyPct),signed(q.draftRoundPeerMeanDelta),num(q.pointsBySource.waiver+q.pointsBySource.free_agent),num(q.recoverablePoints),String(q.hindsightReversibleLosses),signed(q.scheduleLuckWins,2)],q)}))}`,'Ranks are individual outcome measures.')+(Object.values(p.teams).some(z=>z.reportCard)?gradeLeague(p,names):'');}
if(v==='fodraft'){let l=[...x.draft].sort((a,b)=>draftSort==='points'?b.originalStintPoints-a.originalStintPoints:draftSort==='delta'?(b.roundPeerDelta??-Infinity)-(a.roundPeerDelta??-Infinity):a.pick-b.pick);body=grid(kpi(String(s.draftPicks),'Selections'),kpi(String(s.keepers),'Keepers'),kpi(num(s.pointsBySource.draft),'Draft points'),kpi(num(s.pointsBySource.keeper),'Keeper points'))+section('Draft and keeper report',select('foDraftSort','Sort by',[['pick','Pick order'],['points','Starter points'],['delta','Draft value vs. round peers']],draftSort)+table(['Pick','Round','Player','Type','Starts','Weeks held','Starter pts','Draft value vs. round peers','Position','Position peers','Position-adjusted draft value','Draft return',...(p.draftReference?['Draft and availability context']:[])],l.map(z=>[String(z.pick),String(z.round),esc(z.name),z.keeper===true?'Keeper':z.keeper===false?'Draft':'Unknown',String(z.originalStintStarts),String(z.originalStintWeeks),num(z.originalStintPoints),signClass(z.roundPeerDelta),esc(z.position||'—'),String(z.positionPeerCount??'—'),signed(z.positionPeerDelta),gradeMark(z.outcomeGrade,2),...(p.draftReference?[pickEvidence(z,p.draftReference,x)]:[])])),'Original ownership stint only. Round peers exclude keepers. Position-adjusted value compares the same position within two rounds; at least three peers required.');if(p.draftReference){body+=section('Draft evidence coverage',`<p>FFFL position order includes keepers. Verified missed games require medical Out, injured-reserve, or reserve/PUP evidence. A bench appearance, bye, or zero alone cannot establish a missed game. The ${proofLink(p.draftReference.source,'ESPN PPR board')} is a preseason reference dated ${esc(p.draftReference.date||'unknown')}. ${p.draftReference.leagueDraftDate?'ESPN lists the league draft on '+esc(p.draftReference.leagueDraftDate)+'.':'The exact league draft date is unverified.'} ${p.draftReference.leagueDraftDate && p.draftReference.date>p.draftReference.leagueDraftDate?'This board was published after the league draft.':''} A missing market rank or risk note means coverage is unavailable. D/ST picks have team-level draft context only.</p>`)+positionCoverage(x);}}
if(v==='fomoves'){const depHead=['Player released / transferred','Window','Evidence','Other-team starter pts','Replacement','Replacement starter pts','Observed gap','Outcome grade'],depRow=z=>[esc(z.name),`W${z.firstAbsentWeek}–${z.throughWeek}`,esc(z.evidence.replaceAll('_',' ')),num(z.otherTeamStarterPoints),esc(z.replacement||'Unverified'),num(z.replacementStarterPoints),signed(z.observedProductionGap),gradeMark(z.outcomeGrade)],zeroGap=z=>Number.isFinite(z.observedProductionGap)&&Math.abs(z.observedProductionGap)<0.05,deps=[...x.departures].sort((a,b)=>(b.observedProductionGap??-Infinity)-(a.observedProductionGap??-Infinity)),zeros=deps.filter(zeroGap);const moves=x.stints.filter(z=>moveFilter==='all'?['waiver','free_agent','trade','unknown'].includes(z.source):z.source===moveFilter);body=grid(kpi(num(s.pointsBySource.waiver),'Waiver starter points'),kpi(num(s.pointsBySource.free_agent),'Free-agent starter points'),kpi(pct(s.acquisitionUtilizationPct),'Acquisition utilization'),kpi(String(s.acquisitionStintsNeverStarted),'Acquisition stints never started'))+section('Acquisition utilization',select('foMoveFilter','Source',[['all','All acquisitions / unknown'],['waiver','Waiver'],['free_agent','Free agent'],['trade','Trade'],['unknown','Unknown']],moveFilter)+table(['Player','Source','Weeks observed','Starts','Starter pts','Bench pts','Marginal upgrade points','Positive upgrade player-weeks','Essential coverage player-weeks','Outcome grade'],moves.sort((a,b)=>b.starterPoints-a.starterPoints).map(z=>[esc(z.name),esc(source(z.source)),`${z.firstObservedWeek}–${z.lastObservedWeek}`,String(z.starts),num(z.starterPoints),num(z.benchPoints),num(z.upgradePoints),num(z.upgradeWeeks,0),num(z.essentialCoverageWeeks,0),z.source==='trade'?'See trades':gradeMark(z.outcomeGrade)])),'A reserve or short-term stash may be useful without starting. Marginal upgrade points compare the best legal snapshot lineup with and without that player. No positive measured upgrade is N/A, not F.')+section('Departures and replacement comparisons',table(depHead,deps.filter(z=>!zeroGap(z)).map(depRow),zeros.length?'No departures with a non-zero or unpaired gap.':undefined)+(zeros.length?`<details class="fo-zero-gap" ${discAttr('zerogap')}><summary>Departures with no observed gap (${zeros.length})</summary>${table(depHead,zeros.map(depRow),undefined,'Departures with no observed gap')}</details>`:''),'Observed production over up to four finalized weeks, not points you necessarily would have scored. A missing pairing is not zero. * Partial-window grades do not count toward the overall grade.')+section('Trades',table(['Received','Surrendered','Window','Received pts','Surrendered pts','Net points','Evidence','Outcome grade'],x.trades.map(z=>[esc(z.received.join(', ')),esc(z.surrendered.join(', ')),`W${z.fromWeek}–${z.throughWeek}`,num(z.receivedStarterPoints),num(z.surrenderedStarterPoints),signed(z.observedProductionGap),esc(z.evidenceSource==='espn_activity_user_confirmed_and_rosters'?'ESPN activity + roster confirmation':'Executed record'),gradeMark(z.outcomeGrade)]),'No trade comparisons meet the current evidence standard.'),'One processed exchange is one trade. Both teams are evaluated over the same finalized four-week window (or shorter if the season is incomplete; * excluded from overall grade).');}
if(v==='folineups'){let chosen=x.weeks.find(z=>z.week===week)||x.weeks.find(z=>z.week===p.completedWeek)||x.weeks.at(-1);const swaps=(list)=>list.length?list.map(z=>`<div class="fo-swap"><span>${esc(z.name)}${z.provisional?' *':''}</span><b>${num(z.points)}</b></div>`).join(''):'<p class="fo-note">No player changes identified.</p>';body=grid(kpi(pct(s.lineupEfficiencyPct),'Hindsight efficiency'),kpi(num(s.recoverablePoints),'Recoverable points'),kpi(String(s.hindsightReversibleLosses),'Reversible losses',s.hindsightTieToWins>0?`+${s.hindsightTieToWins} tie that flips to a win`:''),kpi(`${s.lineupsCovered}/${p.completedWeek}`,'Weeks covered'))+section('Weekly review',select('foWeek','Week',x.weeks.map(z=>[z.week,`Week ${z.week} · ${z.result} vs ${names[z.opponent]||z.opponent}`]),chosen.week)+grid(kpi(num(chosen.actual),'Actual score'),kpi(num(chosen.optimalPoints),'Unrestricted optimum'),kpi(num(chosen.opponentPoints),'Opponent score'),kpi(num(chosen.recoverable),'Unrestricted gap'))+`${weeklyGrade(chosen,x.lineupGrading)}<p>Unrestricted comparison · ${chosen.hindsightReversibleLoss?'Hindsight-reversible loss':chosen.hindsightTieToWin?'Hindsight tie that flips to a win':chosen.hindsightTieInsteadOfLoss?'Could have tied in hindsight':'No hindsight win conversion identified'} · ${chosen.provisionalActiveScores||0} provisional active scores</p><div class="fo-two"><div><h3>Added in unrestricted lineup</h3>${swaps(chosen.swapIn)}</div><div><h3>Removed in unrestricted lineup</h3>${swaps(chosen.swapOut)}</div></div>`,'Substitution sets are from a legal optimizer, not a one-to-one positional recommendation. * Provisional zero.')+section('Season lineup log',table(['Week','Opponent','Result','Actual','Unrestricted optimum','Unrestricted gap','Flips to a win?','Weekly lineup grade'],x.weeks.map(z=>[`<button data-fo-week="${z.week}" class="fo-team">W${z.week}</button>`,esc(names[z.opponent]||z.opponent),['W','L','T'].includes(z.result)?`<span class="ds-${z.result==='W'?'win':z.result==='L'?'loss':'tie'}">${z.result}</span>`:esc(z.result),num(z.actual),num(z.optimalPoints),num(z.recoverable),z.hindsightReversibleLoss?'Yes':z.hindsightTieToWin?'Yes (from a tie)':z.hindsightTieInsteadOfLoss?'Tie only':'—',gradeComparison(z.outcomeGrade,z.verifiedExit?.originalGrade)])));}
if(v==='foluck'){body=grid(kpi(record(s),'Actual record'),kpi(num(s.allPlayExpectedWins,2),'All-play expected wins'),kpi(signed(s.scheduleLuckWins,2),'Schedule luck'),kpi(num(s.pointsAgainst),'Opponent points'))+section('Weekly schedule outcomes',table(['Week','Opponent','Actual','Against','Result','All-play win share'],x.weeks.map(z=>[String(z.week),esc(names[z.opponent]||z.opponent),num(z.actual),num(z.opponentPoints),resultCell(z.result),shareBar(z.allPlayExpectedWin)+pct(z.allPlayExpectedWin*100)])),'Expected wins sum weekly fractions of other teams beaten (ties count half). This is matchup luck, not injury or waiver luck.');}
if(v==='foopportunity'){const a=x.assessment;if(!a){body=section('Skill & opportunity','<p>Run the Front Office refresh to generate Phase 5 metrics.</p>');}else{const pts=Object.entries(p.teams).filter(([id,z])=>Number.isFinite(z.assessment?.outcomeIndex)&&Number.isFinite(z.summary.scheduleLuckWins));const maxLuck=Math.max(1,...pts.map(([id,z])=>Math.abs(z.summary.scheduleLuckWins)))*1.2;const X=v=>52+v*5.8,Y=v=>150-v/maxLuck*110;const at=pts.map(([tid,z])=>({tid,x:X(z.assessment.outcomeIndex),y:Y(z.summary.scheduleLuckWins),oi:z.assessment.outcomeIndex,sl:z.summary.scheduleLuckWins})),ties=(k,f)=>{const m=f(...at.map(q=>q[k]));return at.filter(q=>q[k]===m).map(q=>q.tid);},want=[...new Set([id,...ties('oi',Math.max),...ties('oi',Math.min),...ties('sl',Math.max),...ties('sl',Math.min)])],boxes=[],labels={};const clash=(b,o)=>b.x0<o.x1&&o.x0<b.x1&&b.y0<o.y1&&o.y0<b.y1,fits=b=>b.x0>=0&&b.x1<=690&&b.y0>=0&&b.y1<=310&&!boxes.some(o=>clash(b,o));for(const tid of want){const q=at.find(r=>r.tid===tid);if(!q)continue;const w=6.6*tid.length,y=q.y-7,R={x0:q.x+8,x1:q.x+8+w,y0:y-10,y1:y+2},L={x0:q.x-8-w,x1:q.x-8,y0:y-10,y1:y+2};if(fits(R)){boxes.push(R);labels[tid]=`<text x="${q.x+8}" y="${y}">${esc(tid.toUpperCase())}</text>`;}else if(fits(L)){boxes.push(L);labels[tid]=`<text x="${q.x-8}" y="${y}" text-anchor="end">${esc(tid.toUpperCase())}</text>`;}}
const dots=pts.map(([tid,z])=>`<g><circle cx="${X(z.assessment.outcomeIndex)}" cy="${Y(z.summary.scheduleLuckWins)}" r="${id===tid?7:5}" class="${id===tid?'focused':'dot'}"><title>${esc(names[tid])}: ${num(z.assessment.outcomeIndex)} outcome index, ${signed(z.summary.scheduleLuckWins,2)} schedule wins</title></circle>${labels[tid]||''}</g>`).join('');body=section('Outcome vs. schedule luck',`<div class="fo-plotrow"><svg class="fo-luckplot" viewBox="0 0 690 310" role="img" aria-label="Draft and lineup outcome index versus schedule luck"><line class="axis" x1="52" y1="30" x2="52" y2="270"/><line class="axis" x1="52" y1="270" x2="632" y2="270"/><line class="gridline" x1="52" y1="150" x2="632" y2="150"/><line class="gridline" x1="342" y1="30" x2="342" y2="270"/><text x="52" y="18">Favorable schedule (+ wins)</text><text x="52" y="290">0</text><text x="330" y="290">50</text><text x="612" y="290">100</text><text x="220" y="307">Draft + lineup outcome index →</text><text x="8" y="154">0</text><text x="3" y="40">+${num(maxLuck,1)}</text><text x="3" y="266">−${num(maxLuck,1)}</text>${dots}</svg>`+table(['Team','Outcome index','Schedule luck'],pts.sort((a,b)=>b[1].assessment.outcomeIndex-a[1].assessment.outcomeIndex).map(([tid,z])=>[teamButton(tid,names),num(z.assessment.outcomeIndex),signed(z.summary.scheduleLuckWins,2)]))+'</div>','Relative outcome score, not a skill grade. Schedule luck remains separate.')+section('Roster depth',table(['Position','Mean eligible active','Weeks without backup','Weeks below base slots'],a.depth.map(z=>[esc(z.position),num(z.meanEligibleActive),String(z.weeksWithoutBackup),String(z.weeksBelowBaseSlots)])),'Active snapshots exclude IR. Counts can overlap across eligible positions; not a FLEX assignment or injury availability estimate.')+section('Close games',grid(kpi(String(a.criticalGames),'Critical games'),kpi(pct(a.criticalEfficiency),'Close-game efficiency'),kpi(String(a.criticalReversibleLosses),'Reversible losses',a.criticalTieToWins>0?`+${a.criticalTieToWins} tie that flips to a win`:''),kpi(num(a.meanOptimalPoints),'Mean optimal points')),'Close games are actual margins of ten points or less; this is descriptive hindsight, not pregame leverage.')+(x.reportCard?.categories.roster?section('Roster readiness',grid(kpi(pct(a.readinessPct),'Roster readiness'),kpi(String(a.readinessCovered??'—'),'Covered stress tests'),kpi(String(a.readinessChecks??'—'),'Roster stress tests')),'Legal lineup coverage after removing one offensive starter at a time. No requirement for a backup kicker or D/ST; no injury or kickoff claim.')+section('Acquisition upgrade evidence',grid(kpi(num(a.acquisitionUpgradePoints),'Marginal upgrade points'),kpi(String(a.acquisitionUpgradeWeeks??'—'),'Positive upgrade player-weeks'),kpi(String(a.acquisitionCoverageWeeks??'—'),'Essential coverage player-weeks')),'Same-snapshot legal alternatives, not net transaction points or verified waiver access. Individual marginal values can overlap and must not be added to official scoring. Close games receive 1.5× weight within the lineup category.'):x.reportCard?.categories.closeGames?section('Close-game outcome grade',gradeMark(x.reportCard.categories.closeGames),'At least three close games; included separately from other weeks in the v1 overall grade.'):'')+section('Waiver opportunity evidence',grid(kpi(String(a.otherTeamWaiverAcquisitions),'Other-team waiver acquisitions'),kpi(String(a.priorSnapshotUnownedWaiverAcquisitions),'Unowned in prior snapshot'))+'<p class="fo-note fo-unknown">Unknown: historical waiver priority and failed waiver claims (not returned by ESPN).</p><div class="fo-evidence"><p>Players absent from the prior league roster snapshot may have been available, but that does not establish availability when waivers processed or your priority. No penalty is assigned for an unverified missed claim.</p><p>Current waiver settings are known; historical queue order and unsuccessful submissions were not recovered. Historical projections also lack verified pregame timestamps.</p></div>','Opportunity evidence only — not an opportunity conversion grade.');}}
if(v==='foawards')body=section('Season award race',awards(p,names),'Current leaders, not final awards. Ties share the lead. All awards reflect measured outcomes.');
root.innerHTML=header+(p.completedWeek!==d.completedWeek?`<p class="fo-warning">Front Office covers finalized Week ${p.completedWeek}; selected league snapshot covers Week ${d.completedWeek}. Metrics are not combined.</p>`:'')+body+`<p class="fo-note fo-disclaimer">${esc(note)}</p>`;
const seen={};root.querySelectorAll('.fo-scroll').forEach(e=>{const k=e.getAttribute('aria-label');seen[k]=(seen[k]||0)+1;if(seen[k]>1)e.setAttribute('aria-label',k+' ('+seen[k]+')')});
root.querySelectorAll('tr,.fo-award').forEach(e=>e.classList.toggle('focused',[...e.querySelectorAll('[data-fo-team]')].some(b=>b.dataset.foTeam===id)));root.querySelectorAll('.fo-award .fo-team[data-fo-team]').forEach(b=>b.classList.toggle('ds-team-focus',b.dataset.foTeam===id));
}
async function open(v,d,id,preview){const root=document.getElementById(v);if(!root)return;const ticket=++request;current=null;if(preview){root.innerHTML=section('Front Office','<p>Not available for imported previews. Return to the published snapshot.</p>');return;}root.innerHTML=section('Front Office','<p role="status">Loading validated management analytics…</p>');try{const foLoader=globalThis.FFFL_LOAD_FRONT_OFFICE;let foRaw;if(typeof foLoader==='function')foRaw=await foLoader();else{const resp=await fetch('data/front-office.json',{cache:'no-cache'});if(!resp.ok)throw Error('Not published');foRaw=await resp.json()}const p=validate(foRaw,d);if(ticket!==request)return;const names=Object.fromEntries(d.teams.map(t=>[t.id,t.name]));if(p.completedWeek>d.completedWeek){root.innerHTML=section('Front Office','<p>Front Office is available for the latest published snapshot. Historical archive analytics are not yet supported.</p>');return;}current={v,d,p,id,names};render();}catch(e){if(ticket===request)root.innerHTML=section('Front Office','<p>Management analytics have not been published yet, or the snapshot could not be loaded. Run the Front Office update workflow and refresh.</p>');}}
document.addEventListener('toggle',e=>{const k=e.target?.dataset?.foDisc;if(k)discOpen[k]=Boolean(e.target.open);},true);
document.addEventListener('change',e=>{if(!current)return;switch(e.target.id){case 'foSort':sort=e.target.value;break;case 'foDirection':sortAsc=e.target.value==='asc';break;case 'foWeek':week=+e.target.value;break;case 'foMoveFilter':moveFilter=e.target.value;break;case 'foDraftSort':draftSort=e.target.value;break;default:return;}render();});
document.addEventListener('click',e=>{const b=e.target.closest('[data-fo-team],[data-fo-week]');if(!b)return;if(b.dataset.foWeek&&!current)return;if(b.dataset.foWeek){week=+b.dataset.foWeek;if(current.v!=='folineups'){document.querySelector('#subnav [data-view=folineups]')?.click();return;}render();document.getElementById('foWeek')?.focus();return;}const sel=document.getElementById('globalTeam');if(sel){sel.value=b.dataset.foTeam;sel.dispatchEvent(new Event('change',{bubbles:true}));(document.querySelector('#subnav [data-view="frontoffice"]')||document.querySelector('#tabs [data-view="frontoffice"]'))?.click();}});
let overviewRequest=0;const overviewCache=new WeakMap();
async function overviewGrades(v,d,id,preview){const ticket=++overviewRequest;if(preview||!['home','team','standings'].includes(v))return;try{if(!overviewCache.has(d))overviewCache.set(d,(typeof globalThis.FFFL_LOAD_FRONT_OFFICE==='function'?globalThis.FFFL_LOAD_FRONT_OFFICE():fetch('data/front-office.json',{cache:'no-cache'}).then(r=>{if(!r.ok)throw Error('Not available');return r.json()})).then(p=>validate(p,d)));const p=await overviewCache.get(d);if(ticket!==overviewRequest||p.completedWeek!==d.completedWeek||!p.teams[id]?.reportCard)return;const root=document.getElementById(v);if(!root||root.classList.contains('hidden'))return;root.querySelectorAll('[data-fo-overview-grade]').forEach(e=>e.remove());const wrap=document.createElement('div');wrap.dataset.foOverviewGrade='true';const names=Object.fromEntries(d.teams.map(t=>[t.id,t.name]));if(v==='standings'){wrap.innerHTML=gradeLeague(p,names);root.append(wrap);}else{wrap.className='fo-overview-grade';wrap.innerHTML=`<div><span>Overall outcome grade</span> ${gradeMark(reportProfile(p.teams[id]).overall,2)} <small>${wt(p.teams[id].reportCard.coveredWeight)} management evidence</small></div><button type="button" data-view="frontoffice">Report card ›</button>`;(v==='home'?root.querySelector('.portal-feature')||root:root).append(wrap);}}catch{overviewCache.delete(d);}}
globalThis.FFFL_FRONT_OFFICE={open,overviewGrades};
})();
