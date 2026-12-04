import '../engine.js';import '../espn-overlay.js';import '../odds-history.js';
import {readFileSync,writeFileSync,existsSync,appendFileSync} from 'node:fs';
const E=globalThis.FFFL,O=globalThis.FFFL_ESPN,H=globalThis.FFFL_ODDS,root=new URL('../',import.meta.url),read=p=>JSON.parse(readFileSync(p,'utf8'));
const base=E.validate(read(new URL('data/season-2026.json',root))),dest=new URL('data/espn-current.json',root),historyPath=new URL('data/odds-history.json',root);
const history=existsSync(historyPath)?H.validate(read(historyPath),base):H.empty(base);
let next=null,candidate,at,kind,changed=false;
if(process.argv[2]==='--final'){
 if(base.completedWeek!==base.regularSeasonWeeks)throw Error('Regular season not finalized');
 candidate=base;at=new Date().toISOString();kind='final';
 if(history.polls.at(-1)?.[2]==='final'){console.log('PASS: final odds already recorded');process.exit(0)}
}else{
 const raw=read(process.argv[2]);if(['5','30','60'].includes(process.env.POLL_MINUTES))raw.pollMinutes=Number(process.env.POLL_MINUTES);else if(existsSync(dest)){const prior=read(dest);if([5,30,60].includes(prior.pollMinutes))raw.pollMinutes=prior.pollMinutes;}next=O.sanitize(base,raw);candidate=O.apply(base,next);at=next.collectedAt;kind='poll';
 const old=existsSync(dest)?read(dest):null,signature=x=>JSON.stringify([x.baselineKey,x.projectionWeeks,x.liveDiagnostic,x.liveModel,x.pollMinutes]);
 changed=!old||signature(old)!==signature(next);
}
if(JSON.stringify(E.cfps(base))!==JSON.stringify(E.cfps(candidate)))throw Error('Finalized CFP changed');
const f=E.forecast(candidate,{},H.RUNS);for(const [k,total] of [['play',700],['bye',100]])if(Math.abs(f.teams.reduce((s,t)=>s+t[k],0)-total)>1e-6)throw Error('Forecast invariant failed');
const model=O.model(candidate);const added=H.append(history,base,f,at,kind,model);
if(added){writeFileSync(historyPath,JSON.stringify(history)+'\n');if(next)writeFileSync(dest,JSON.stringify(next,null,2)+'\n');console.log('PASS: recorded poll '+history.polls.length+'; '+(kind==='final'?'final playoff field':changed?'forecast inputs changed':'forecast inputs unchanged; observation retained'))}else console.log('PASS: duplicate poll timestamp ignored');
let report=['# ESPN publication forecast',`Collected: ${at}`,`Finalized through W${base.completedWeek}; ${kind==='final'?'finalized playoff field':model}.`, `Recorded observations: ${history.polls.length}.`, '| Team | Playoff % | Likely seed | Bye % |','|---|---:|---:|---:|',...f.teams.slice().sort((a,b)=>a.likelySeed-b.likelySeed).map(t=>`| ${t.name} | ${t.play.toFixed(1)} | ${t.likelySeed} | ${t.bye.toFixed(1)} |`)].join('\n')+'\n';if(process.env.GITHUB_STEP_SUMMARY)appendFileSync(process.env.GITHUB_STEP_SUMMARY,report);
