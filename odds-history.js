/* Shared poll-history schema and append-only writer; browser + Node. */
(function(root){'use strict';
const RUNS=20000,assert=(x,m)=>{if(!x)throw Error(m)};
function empty(base){return {schemaVersion:1,season:base.season,runs:RUNS,teamIds:base.teams.map(t=>t.id),polls:[]}}
function validate(h,base){
 assert(h&&h.schemaVersion===1&&h.season===base.season&&h.runs===RUNS,'Invalid odds history metadata');
 assert(JSON.stringify(h.teamIds)===JSON.stringify(base.teams.map(t=>t.id))&&Array.isArray(h.polls),'Invalid odds history teams');
 let last=0,week=0;
 for(const row of h.polls){
  assert(Array.isArray(row)&&(row.length===5||row.length===6),'Invalid odds poll');const [at,w,kind,model,counts]=row;
  assert(Number.isSafeInteger(at)&&at>last&&at<=Date.now()+300000,'Invalid/non-increasing poll timestamp');
  assert(Number.isInteger(w)&&w>=week&&w>=1&&w<=base.regularSeasonWeeks,'Invalid poll week');
  assert(['poll','recovered','final'].includes(kind)&&['pregame-v2','live-v1','finalized'].includes(model),'Invalid forecast source');
  assert(Array.isArray(counts)&&counts.length===h.teamIds.length&&counts.every(x=>Number.isInteger(x)&&x>=0&&x<=RUNS)&&counts.reduce((a,b)=>a+b,0)===RUNS*7,'Invalid playoff probabilities');
  assert(kind==='final'?w===base.regularSeasonWeeks&&model==='finalized'&&counts.every(x=>x===0||x===RUNS):w<base.regularSeasonWeeks&&['pregame-v2','live-v1'].includes(model),'Invalid finalization state');
  if(row.length===6){
   const m=row[5],n=h.teamIds.length;
   assert(Array.isArray(m)&&m.length===n&&m.every(a=>Array.isArray(a)&&a.length===n&&a.every(x=>Number.isInteger(x)&&x>=0&&x<=RUNS)&&a.reduce((x,y)=>x+y,0)===RUNS),'Invalid seed distribution rows');
   for(let j=0;j<n;j++)assert(m.reduce((sum,a)=>sum+a[j],0)===RUNS,'Invalid seed distribution column');
   for(let i=0;i<n;i++){assert(m[i].slice(0,7).reduce((a,b)=>a+b,0)===counts[i],'Seed distribution disagrees with playoff counts');if(kind==='final')assert(m[i].every(x=>x===0||x===RUNS),'Invalid final seed distribution');}
  }
  last=at;week=w;
 }
 return h;
}
function append(h,base,forecast,at,kind='poll',model='pregame-v2'){
 validate(h,base);assert(forecast.runs===RUNS,'Incorrect simulation count');
 const counts=h.teamIds.map(id=>{const t=forecast.teams.find(x=>x.id===id);assert(t&&Number.isFinite(t.play),'Missing team forecast');return Math.round(t.play*RUNS/100)});
 const matrix=h.teamIds.map(id=>{const t=forecast.teams.find(x=>x.id===id);assert(Array.isArray(t.distribution)&&t.distribution.length===h.teamIds.length&&t.distribution.every(Number.isFinite),'Missing seed distribution');return t.distribution.map(x=>Math.round(x*RUNS/100))});
 const row=[typeof at==='number'?at:Date.parse(at),base.completedWeek,kind,kind==='final'?'finalized':model,counts,matrix];
 const prev=h.polls.at(-1);if(prev&&row[0]===prev[0]){assert(JSON.stringify(row.slice(1,2).concat(row.slice(3,prev.length)))===JSON.stringify(prev.slice(1,2).concat(prev.slice(3))),'Conflicting poll at same timestamp');return false}
 h.polls.push(row);try{validate(h,base)}catch(e){h.polls.pop();throw e}return true;
}
// Find the field with the greatest expected number of correct individual seed picks.
// A mask identifies teams already placed. At seed 2 it also identifies seed 1's division.
function projectedSeeds(teams, counts){
 if(!counts) return null;
 const order=teams.map((team,i)=>i).sort((a,b)=>teams[a].id.localeCompare(teams[b].id,'en'));
 const full=(1<<teams.length)-1;
 const scores=new Float64Array(full+1).fill(NaN), next=new Int16Array(full+1).fill(-1);
 scores[full]=0;
 function best(mask,slot){
   if(!Number.isNaN(scores[mask])) return scores[mask];
   let score=-Infinity;
   for(const i of order){
     const bit=1<<i, count=counts[i][slot];
     if((mask&bit) || !count) continue;
     if(slot===1 && teams[Math.log2(mask)].division===teams[i].division) continue;
     const candidate=count+best(mask|bit,slot+1);
     if(candidate>score){score=candidate;next[mask]=i;}
   }
   scores[mask]=score;
   return score;
 }
 if(!Number.isFinite(best(0,0))) return null;
 const result=Array(teams.length);
 let mask=0;
 for(let seed=1;seed<=teams.length;seed++){
   const i=next[mask];
   result[i]=seed;
   mask|=1<<i;
 }
 return result;
}
// Legacy observations intentionally return null for metrics that were not recorded.
function value(row,i,metric='play'){
 const m=row?.[5]?.[i],pct=n=>100*n/RUNS,sum=a=>a.reduce((x,y)=>x+y,0);
 if(!row)return null;
 if(metric==='play')return pct(row[4][i]);
 if(metric==='out')return 100-pct(row[4][i]);
 if(!m)return null;
 if(metric==='bye')return pct(m[0]);
 if(metric==='division')return pct(sum(m.slice(0,2)));
 if(metric==='top4')return pct(sum(m.slice(0,4)));
 if(metric==='expected')return m.reduce((a,n,j)=>a+n*(j+1),0)/RUNS;
 if(metric==='likely')return m.indexOf(Math.max(...m))+1;
 if(/^seed(?:[1-9]|1[012])$/.test(metric))return pct(m[Number(metric.slice(4))-1]);
 return null;
}
root.FFFL_ODDS={RUNS,empty,validate,append,value,projectedSeeds};})(globalThis);
