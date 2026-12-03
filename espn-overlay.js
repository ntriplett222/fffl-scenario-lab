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
 return {schemaVersion:1,season:d.season,completedWeek:d.completedWeek,baselineKey:key(d),collectedAt:p.collectedAt,projectionWeeks:projections,liveDiagnostic:live};
}
function apply(d,p){assert(p.schemaVersion===1&&p.season===d.season&&p.baselineKey===key(d),'Forecast overlay does not match finalized baseline');const v=sanitize(d,p),y=E.copy(d);y.projectionWeeks=v.projectionWeeks;y.projections=v.projectionWeeks[d.completedWeek+1]??null;y.espnOverlay=v;return E.validate(y);}
root.FFFL_ESPN={key,sanitize,apply};})(globalThis);
