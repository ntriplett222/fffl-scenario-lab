import '../engine.js';
import {readFileSync,appendFileSync} from 'node:fs';
const E=globalThis.FFFL, base=E.validate(JSON.parse(readFileSync(new URL('../data/season-2026.json',import.meta.url),'utf8')));
const p=JSON.parse(readFileSync(process.argv[2],'utf8'));
if(p.completedWeek!==base.completedWeek)throw Error('Preview is for a different baseline');
const candidate=E.copy(base); candidate.projectionWeeks=p.projectionWeeks; E.validate(candidate);
const old=E.forecast(base,{},20000), next=E.forecast(candidate,{},20000);
const cfp=E.cfps(base), current=E.cfps(candidate);
if(JSON.stringify(cfp)!==JSON.stringify(current))throw Error('Finalized CFP rankings changed');
for(const f of [old,next])for(const [field,target] of [['play',700],['bye',100]])if(Math.abs(f.teams.reduce((a,t)=>a+t[field],0)-target)>1e-6)throw Error('Probability invariant failed');
const oldMap=Object.fromEntries(old.teams.map(t=>[t.id,t]));
const cols=Object.keys(p.projectionWeeks).map(Number).sort((a,b)=>a-b), fmt=n=>n.toFixed(1), signed=n=>(n>0?'+':'')+fmt(n);
const rows=next.teams.slice().sort((a,b)=>b.play-a.play||a.likelySeed-b.likelySeed);
let md=['# ESPN projection forecast — preview only',`Collected: ${p.collectedAt}`,`Finalized through W${base.completedWeek}. 20,000 simulations per forecast; 50% historical mean / 50% ESPN starter projections for each available future week.`,`No lineup substitutions estimated. Live scores are diagnostic only: this is not an in-game conditional forecast. ESPN comparison odds are not refreshed.`, '',`| Team | ${cols.map(w=>'W'+w+' starter').join(' | ')} | Old playoff % | New playoff % | Change (pp) | Likely seed | Bye % |`, `|---|${cols.map(()=> '---:|').join('')}---:|---:|---:|---:|---:|`];
for(const t of rows){const prev=oldMap[t.id];md.push(`| ${t.name} | ${cols.map(w=>fmt(p.projectionWeeks[w].teams[t.id].starter)).join(' | ')} | ${fmt(prev.play)} | ${fmt(t.play)} | ${signed(t.play-prev.play)} | ${t.likelySeed} | ${fmt(t.bye)} |`)}
md.push('','## Current-week score fields (diagnostic only)','| Team | Live score | Live projected field |','|---|---:|---:|');
for(const t of rows){const l=p.liveDiagnostic[t.id]||{};md.push(`| ${t.name} | ${Number.isFinite(l.score)?fmt(l.score):'—'} | ${Number.isFinite(l.projected)?fmt(l.projected):'—'} |`)}
md.push('','PASS: Existing finalized CFP rankings unchanged; probability totals validated. No repository data files modified.');
const report=md.join('\n')+'\n'; console.log(report); if(process.env.GITHUB_STEP_SUMMARY)appendFileSync(process.env.GITHUB_STEP_SUMMARY,report);
