import '../engine.js';import '../espn-overlay.js';
import {readFileSync,writeFileSync,existsSync,appendFileSync} from 'node:fs';
const E=globalThis.FFFL,O=globalThis.FFFL_ESPN, root=new URL('../',import.meta.url), read=p=>JSON.parse(readFileSync(p,'utf8'));
const base=E.validate(read(new URL('data/season-2026.json',root))), raw=read(process.argv[2]), next=O.sanitize(base,raw), candidate=O.apply(base,next);
if(JSON.stringify(E.cfps(base))!==JSON.stringify(E.cfps(candidate)))throw Error('Finalized CFP changed');
const f=E.forecast(candidate,{},20000);for(const [k,total] of [['play',700],['bye',100]])if(Math.abs(f.teams.reduce((s,t)=>s+t[k],0)-total)>1e-6)throw Error('Forecast invariant failed');
const dest=new URL('data/espn-current.json',root), old=existsSync(dest)?read(dest):null, signature=x=>JSON.stringify([x.baselineKey,x.projectionWeeks,x.liveDiagnostic]);
if(!old||signature(old)!==signature(next)||Date.parse(next.collectedAt)-Date.parse(old.collectedAt)>=3*3600000){writeFileSync(dest,JSON.stringify(next,null,2)+'\n');console.log('PASS: sanitized forecast snapshot updated');}else console.log('PASS: no meaningful changes; last published check is less than 3 hours old');
let report=['# ESPN publication forecast',`Collected: ${next.collectedAt}`,`Finalized through W${base.completedWeek}; pre-game forecast only.`, '| Team | Playoff % | Likely seed | Bye % |','|---|---:|---:|---:|',...f.teams.slice().sort((a,b)=>a.likelySeed-b.likelySeed).map(t=>`| ${t.name} | ${t.play.toFixed(1)} | ${t.likelySeed} | ${t.bye.toFixed(1)} |`)].join('\n')+'\n';if(process.env.GITHUB_STEP_SUMMARY)appendFileSync(process.env.GITHUB_STEP_SUMMARY,report);
