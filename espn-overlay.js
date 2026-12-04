/* Shared validation of public, aggregate ESPN forecast overlays. */
(function(root){'use strict';
const E=root.FFFL, assert=(x,m)=>{if(!x)throw Error(m)},num=x=>typeof x==='number'&&Number.isFinite(x),obj=x=>x&&typeof x==='object'&&!Array.isArray(x);
function key(d){return JSON.stringify([d.season,d.completedWeek,d.teams.map(t=>t.id),d.weeks.slice(0,d.completedWeek).map(w=>w.games.map(g=>[g.a,g.b,g.scoreA,g.scoreB]))]);}
function sanitize(d,p){
 assert(obj(p)&&p.completedWeek===d.completedWeek,'Forecast baseline week mismatch');
 assert(typeof p.collectedAt==='string'&&Number.isFinite(Date.parse(p.collectedAt))&&Date.parse(p.collectedAt)<=Date.now()+300000,'Invalid collection timestamp');
 const ids=d.teams.map(t=>t.id), weeks=d.weeks.slice(d.completedWeek).map(w=>w.week), projections={};
 assert(obj(p.projectionWeeks)&&Object.keys(p.projectionWeeks).length===weeks.length,'Incomplete future projections');
 for(const w of weeks){const q=p.projectionWeeks[w];assert(obj(q)&&q.week===w&&obj(q.teams)&&Object.keys(q.teams).length===ids.length,'Invalid week projection');let teams={};for(const id of ids){const t=q.teams[id];assert(obj(t)&&num(t.starter)&&t.starter>=0,'Invalid starter total');teams[id]={starter:t.starter,adjusted:t.starter,note:'ESPN current starters; no estimated substitutions'};}projections[w]={week:w,teams};}
 const live={};assert(obj(p.liveDiagnostic)&&Object.keys(p.liveDiagnostic).length===ids.length,'Incomplete current score coverage');for(const id of ids){const t=p.liveDiagnostic[id];assert(obj(t)&&[t.score,t.projected].every(v=>v===null||num(v)),'Invalid live diagnostic');live[id]={score:t.score,projected:t.projected};}
 const result={schemaVersion:1,season:d.season,completedWeek:d.completedWeek,baselineKey:key(d),collectedAt:p.collectedAt,projectionWeeks:projections,liveDiagnostic:live};
 if(p.pollMinutes!=null){assert([5,30,60].includes(p.pollMinutes),'Invalid poll interval');result.pollMinutes=p.pollMinutes;}
 if(p.liveModel!=null){
  const l=p.liveModel;assert(obj(l)&&l.week===d.completedWeek+1&&obj(l.teams)&&Object.keys(l.teams).length===ids.length,'Invalid live model coverage');const teams={};
  for(const id of ids){const t=l.teams[id];assert(obj(t)&&['pregame','live','locked','unavailable'].includes(t.state),'Invalid live state');assert([t.score,t.projected,t.remainingFraction].every(v=>v===null||num(v)),'Invalid live numeric field');assert(t.remainingFraction===null||(t.remainingFraction>=0&&t.remainingFraction<=1),'Invalid remaining fraction');assert(t.state!=='live'||(num(t.score)&&num(t.projected)&&t.remainingFraction>0),'Missing live score inputs');assert(t.state!=='locked'||(num(t.score)&&t.remainingFraction===0),'Invalid locked score');assert(t.score===live[id].score&&t.projected===live[id].projected,'Live diagnostic mismatch');
   const counts={};for(const k of ['pre','in','final','bye','unknown']){assert(Number.isInteger(t.counts?.[k])&&t.counts[k]>=0,'Invalid starter phase count');counts[k]=t.counts[k];}assert(Number.isInteger(t.starterCount)&&t.starterCount>=0&&t.starterCount<=9&&Object.values(counts).reduce((a,b)=>a+b,0)===t.starterCount,'Invalid starter total');assert(Number.isInteger(t.explicitActualCoverage)&&t.explicitActualCoverage>=0&&t.explicitActualCoverage<=t.starterCount,'Invalid actual coverage');assert(t.state!=='locked'||(!counts.pre&&!counts.in&&!counts.unknown),'Locked unfinished lineup');
   teams[id]={state:t.state,score:t.score,projected:t.projected,remainingFraction:t.remainingFraction,counts,starterCount:t.starterCount,explicitActualCoverage:t.explicitActualCoverage};
  }result.liveModel={week:l.week,teams};
 }return result;
}
function apply(d,p){assert(p.schemaVersion===1&&p.season===d.season&&p.baselineKey===key(d),'Forecast overlay does not match finalized baseline');const v=sanitize(d,p),y=E.copy(d);y.projectionWeeks=v.projectionWeeks;y.projections=v.projectionWeeks[d.completedWeek+1]??null;y.espnOverlay=v;if(v.liveModel)y.liveModel=v.liveModel;else delete y.liveModel;return E.validate(y);}
function model(d){return d.completedWeek===d.regularSeasonWeeks?'finalized':Object.values(d.liveModel?.teams||{}).some(t=>t.state==='live'||t.state==='locked')?'live-v1':'pregame-v2';}
function staleMs(d){return ((d.espnOverlay?.pollMinutes||5)+15)*60000;}
root.FFFL_ESPN={key,sanitize,apply,model,staleMs};})(globalThis);
