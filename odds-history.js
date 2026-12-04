/* Shared poll-history schema and append-only writer; browser + Node. */
(function(root){'use strict';
const RUNS=20000,assert=(x,m)=>{if(!x)throw Error(m)};
function empty(base){return {schemaVersion:1,season:base.season,runs:RUNS,teamIds:base.teams.map(t=>t.id),polls:[]}}
function validate(h,base){
 assert(h&&h.schemaVersion===1&&h.season===base.season&&h.runs===RUNS,'Invalid odds history metadata');
 assert(JSON.stringify(h.teamIds)===JSON.stringify(base.teams.map(t=>t.id))&&Array.isArray(h.polls),'Invalid odds history teams');
 let last=0,week=0;
 for(const row of h.polls){
  assert(Array.isArray(row)&&row.length===5,'Invalid odds poll');const [at,w,kind,model,counts]=row;
  assert(Number.isSafeInteger(at)&&at>last&&at<=Date.now()+300000,'Invalid/non-increasing poll timestamp');
  assert(Number.isInteger(w)&&w>=week&&w>=1&&w<=base.regularSeasonWeeks,'Invalid poll week');
  assert(['poll','recovered','final'].includes(kind)&&['pregame-v2','live-v1','finalized'].includes(model),'Invalid forecast source');
  assert(Array.isArray(counts)&&counts.length===h.teamIds.length&&counts.every(x=>Number.isInteger(x)&&x>=0&&x<=RUNS)&&counts.reduce((a,b)=>a+b,0)===RUNS*7,'Invalid playoff probabilities');
  assert(kind==='final'?w===base.regularSeasonWeeks&&model==='finalized'&&counts.every(x=>x===0||x===RUNS):w<base.regularSeasonWeeks&&['pregame-v2','live-v1'].includes(model),'Invalid finalization state');
  last=at;week=w;
 }
 return h;
}
function append(h,base,forecast,at,kind='poll',model='pregame-v2'){
 validate(h,base);assert(forecast.runs===RUNS,'Incorrect simulation count');
 const counts=h.teamIds.map(id=>{const t=forecast.teams.find(x=>x.id===id);assert(t&&Number.isFinite(t.play),'Missing team forecast');return Math.round(t.play*RUNS/100)});
 const row=[typeof at==='number'?at:Date.parse(at),base.completedWeek,kind,kind==='final'?'finalized':model,counts];
 const prev=h.polls.at(-1);if(prev&&row[0]===prev[0]){assert(JSON.stringify(row.slice(1,2).concat(row.slice(3)))===JSON.stringify(prev.slice(1,2).concat(prev.slice(3))),'Conflicting poll at same timestamp');return false}
 h.polls.push(row);try{validate(h,base)}catch(e){h.polls.pop();throw e}return true;
}
root.FFFL_ODDS={RUNS,empty,validate,append};})(globalThis);
