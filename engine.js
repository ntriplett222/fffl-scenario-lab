/* Dependency-free shared browser/Node calculation engine. */
(function(root){'use strict';
const fail=m=>{throw Error(m)}, num=x=>typeof x==='number'&&Number.isFinite(x), copy=x=>JSON.parse(JSON.stringify(x));
function validate(d){
 if(!d||d.schemaVersion!==1||!Number.isInteger(d.season)||!Number.isInteger(d.completedWeek)||!Number.isInteger(d.regularSeasonWeeks)||d.completedWeek<1||d.completedWeek>d.regularSeasonWeeks)fail('Invalid season metadata/schema version');
 if(!d.rules||d.rules.playoffTeams!==7||d.rules.divisionChampionSeeds!==2||d.rules.byeSeeds!==1||d.rules.recordTiebreaker!=='pointsFor'||d.rules.gameTieRule!=='halfWin')fail('Unsupported league rules');
 if(!Array.isArray(d.teams)||d.teams.length!==12||d.teams.some(t=>!t||!/^[-a-z0-9]+$/.test(t.id)||typeof t.name!=='string'||!t.name.trim()||typeof t.division!=='string'))fail('Expected twelve valid teams');
 const ids=d.teams.map(t=>t.id),set=new Set(ids), divs=[...new Set(d.teams.map(t=>t.division))]; if(set.size!==12||divs.length!==2||divs.some(x=>d.teams.filter(t=>t.division===x).length!==6))fail('Duplicate team IDs or invalid divisions');
 if(!Array.isArray(d.weeks)||d.weeks.length!==d.regularSeasonWeeks)fail('Missing schedule weeks');
 d.weeks.forEach((w,i)=>{if(w.week!==i+1||!Array.isArray(w.games)||w.games.length!==6)fail('Invalid week '+(i+1));let seen=new Set();w.games.forEach(g=>{if(!set.has(g.a)||!set.has(g.b)||g.a===g.b||seen.has(g.a)||seen.has(g.b))fail('Duplicate/unknown matchup in week '+w.week);seen.add(g.a);seen.add(g.b);if(w.week<=d.completedWeek){if(!num(g.scoreA)||!num(g.scoreB))fail('Missing finalized score W'+w.week)}else if(g.scoreA!=null||g.scoreB!=null)fail('Future games cannot contain actual scores')})});
 const s=standings(d);if(!d.standingsCheck||Object.keys(d.standingsCheck).length!==12)fail('Missing independent standings check');
 s.forEach(t=>{const x=d.standingsCheck[t.id];if(!x||['wins','losses','ties','pf','pa'].some(k=>!num(x[k])||Math.abs(x[k]-t[k])>0.00001))fail('Standings mismatch: '+t.name);if(x.espnPlayoffPct!=null&&(!num(x.espnPlayoffPct)||x.espnPlayoffPct<0||x.espnPlayoffPct>100))fail('Invalid ESPN odds')});
 if(d.projections!=null){let p=d.projections;if(p.week!==d.completedWeek+1||!p.teams||Object.keys(p.teams).length!==12)fail('Projections must cover next week and all teams');ids.forEach(id=>{let x=p.teams[id];if(!x||!num(x.starter)||!num(x.adjusted)||x.starter<0||x.adjusted<0||typeof x.note!=='string')fail('Invalid projection: '+id)})}
 if(d.projectionWeeks!=null){let ps=d.projectionWeeks;if(typeof ps!=='object'||Array.isArray(ps))fail('Invalid weekly projections');for(const [k,p] of Object.entries(ps)){let w=Number(k);if(!Number.isInteger(w)||String(w)!==k||w<=d.completedWeek||w>d.regularSeasonWeeks||!p||p.week!==w||!p.teams||Object.keys(p.teams).length!==12)fail('Invalid weekly projection W'+k);ids.forEach(id=>{let x=p.teams[id];if(!x||!num(x.starter)||!num(x.adjusted)||x.starter<0||x.adjusted<0||typeof x.note!=='string')fail('Invalid weekly projection: '+id)})}}
 if(d.liveModel!=null){const l=d.liveModel;if(l.week!==d.completedWeek+1||l.week>d.regularSeasonWeeks||!l.teams||Object.keys(l.teams).length!==12)fail('Invalid live model week/coverage');for(const id of ids){const t=l.teams[id];if(!t||!['pregame','live','locked','unavailable'].includes(t.state))fail('Invalid live state: '+id);if(t.state==='live'&&(!num(t.score)||!num(t.projected)||!num(t.remainingFraction)||t.remainingFraction<=0||t.remainingFraction>1))fail('Invalid live forecast: '+id);if(t.state==='locked'&&!num(t.score))fail('Missing locked score: '+id)}}
 return d;
}
function standings(d){const s=d.teams.map(t=>({...t,wins:0,losses:0,ties:0,pf:0,pa:0,history:[]})),map=Object.fromEntries(s.map(t=>[t.id,t]));for(const w of d.weeks.slice(0,d.completedWeek))for(const g of w.games){let a=map[g.a],b=map[g.b];add(a,b,g.scoreA,g.scoreB);a.history.push(g.scoreA);b.history.push(g.scoreB)}return s}
function add(a,b,x,y){a.pf+=x;b.pf+=y;a.pa+=y;b.pa+=x;if(x>y){a.wins++;b.losses++}else if(y>x){b.wins++;a.losses++}else{a.ties++;b.ties++}}
const wt=t=>t.wins+t.ties/2;
function order(a,b){return wt(b)-wt(a)||b.pf-a.pf||a.id.localeCompare(b.id)}
function seeds(s){let sorted=s.slice().sort(order), champs=[...new Set(sorted.map(t=>t.division))].map(div=>sorted.find(t=>t.division===div)).sort(order);return champs.concat(sorted.filter(t=>!champs.includes(t))).map((t,i)=>({...t,seed:i+1}))}
// CFP v2: original infographic methodology (all four metrics min-max normalized).
const halfWin=(a,b)=>a>b?1:a===b?.5:0;
function scoreCFP(s,w){
 const keys=['allPlay','sorRate','scoringRate','winRate'];
 const ranges=Object.fromEntries(keys.map(k=>[k,[Math.min(...s.map(t=>t[k])),Math.max(...s.map(t=>t[k]))]]));
 for(const t of s){const norm=k=>{const [lo,hi]=ranges[k];return hi===lo?.5:(t[k]-lo)/(hi-lo)};t.power=.4*norm('allPlay')+.3*norm('sorRate')+.2*norm('scoringRate')+.1*norm('winRate')}
 return s.sort((a,b)=>b.power-a.power||order(a,b)).map((t,i)=>({...t,rank:i+1}));
}
function cfps(d){
 const s=standings(d),m=Object.fromEntries(s.map(t=>[t.id,t])),n=s.length,w=d.completedWeek;
 for(const t of s){t.ap=0;t.expected=0}
 for(let i=0;i<w;i++){
  for(const t of s)for(const u of s)if(t.id!==u.id)t.ap+=halfWin(t.history[i],u.history[i]);
  for(const g of d.weeks[i].games)for(const [id,opp] of [[g.a,g.b],[g.b,g.a]]){
   const target=m[opp].history[i];m[id].expected+=s.filter(u=>u.id!==id&&u.id!==opp).reduce((z,u)=>z+halfWin(u.history[i],target),0)/(n-2);
  }
 }
 for(const t of s){t.allPlay=t.ap/(w*(n-1));t.sor=wt(t)-t.expected;t.sorRate=t.sor/w;t.scoringRate=t.pf/w;t.winRate=wt(t)/w}
 return scoreCFP(s,w);
}
// Exact expected metrics under the current independent empirical score distributions.
// Equivalent to averaging infinitely many draws; no playoff seed rules enter this calculation.
function projectedCFP(d){
 const s=cfps(d),m=Object.fromEntries(s.map(t=>[t.id,t])),n=s.length,w=d.regularSeasonWeeks;
 if(d.completedWeek===w)return s;
 for(const t of s){t.expectedWins=wt(t);t.expectedPF=t.pf}
 for(const week of d.weeks.slice(d.completedWeek)){
  const samples=Object.fromEntries(s.map(t=>[t.id,scoreSamples(d,t,week.week)]));
  const probs={};for(const t of s){t.expectedPF+=mean(samples[t.id]);probs[t.id]={};for(const u of s){if(t.id===u.id)continue;let z=0;for(const a of samples[t.id])for(const b of samples[u.id])z+=halfWin(a,b);probs[t.id][u.id]=z/(samples[t.id].length*samples[u.id].length);t.ap+=probs[t.id][u.id]}}
  for(const g of week.games)for(const [id,opp] of [[g.a,g.b],[g.b,g.a]]){m[id].expectedWins+=probs[id][opp];m[id].expected+=s.filter(u=>u.id!==id&&u.id!==opp).reduce((z,u)=>z+probs[u.id][opp],0)/(n-2)}
 }
 for(const t of s){t.allPlay=t.ap/(w*(n-1));t.sor=t.expectedWins-t.expected;t.sorRate=t.sor/w;t.scoringRate=t.expectedPF/w;t.winRate=t.expectedWins/w}
 return scoreCFP(s,w);
}
function mean(a){return a.reduce((x,y)=>x+y,0)/a.length}
function liveState(d,t,w){return d.liveModel?.week===w?d.liveModel.teams[t.id]:null}
function center(d,t,w){let h=mean(t.history),p=d.projectionWeeks?.[String(w)]??d.projections,l=liveState(d,t,w);if(l?.state==='locked')return l.score;if(l?.state==='live'){const starter=p?.week===w?p.teams[t.id].starter:h;return l.projected+.5*l.remainingFraction*(h-starter)}if(p&&p.week===w)return .5*h+.5*p.teams[t.id].adjusted;return h}
function scoreSamples(d,t,w){const l=liveState(d,t,w),h=mean(t.history),c=center(d,t,w);if(l?.state==='locked')return t.history.map(()=>l.score);if(l?.state==='live')return t.history.map(x=>c+(x-h)*Math.sqrt(l.remainingFraction));return t.history.map(x=>x+(c-h))}
function future(d){return d.weeks.slice(d.completedWeek).flatMap(w=>w.games.map(g=>({...g,week:w.week,key:w.week+':'+g.a+':'+g.b})))}
function deterministic(d,overrides={}){let s=standings(d),m=Object.fromEntries(s.map(t=>[t.id,t]));for(let g of future(d)){let a=m[g.a],b=m[g.b],x=center(d,a,g.week),y=center(d,b,g.week),o=overrides[g.key]||{};if(num(o.a)&&num(o.b)){x=o.a;y=o.b}else if(o.winner===g.a&&x<=y){x=y+.5}else if(o.winner===g.b&&y<=x){y=x+.5}add(a,b,x,y)}return seeds(s)}
function rng(seed){let a=seed>>>0;return()=>{a=(a+0x6D2B79F5)|0;let t=Math.imul(a^a>>>15,1|a);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296}}
// The seed used when the caller gives none. Published polls use it: scripts/espn-publish.mjs passes no seed.
function defaultSeed(completedWeek){return 20261202+completedWeek}
// One standard error, in percentage points, of a chance p (0-100) counted over n simulated runs; null without runs.
function standardError(p,n){return n>0?100*Math.sqrt(p/100*(1-p/100)/n):null}
function forecast(d,overrides={},runs=20000,seed){const used=seed??defaultSeed(d.completedWeek);let base=standings(d),gs=future(d),r=rng(used),n=base.length,ix=Object.fromEntries(base.map((t,i)=>[t.id,i])),dist=base.map(()=>Array(12).fill(0)), rec=base.map(()=>({})),cond=gs.map(()=>[0,1].map(()=>({n:0,play:Array(n).fill(0),top4:Array(n).fill(0),bye:Array(n).fill(0),seedSum:Array(n).fill(0)})));let m=gs.map(g=>{let a=ix[g.a],b=ix[g.b];return {a,b,key:g.key,week:g.week,sa:scoreSamples(d,base[a],g.week),sb:scoreSamples(d,base[b],g.week)}});
 for(let k=0;k<runs;k++){let s=base.map(t=>({...t})),out=[];for(let g of m){let a=s[g.a],b=s[g.b],o=overrides[g.key]||{},x,y;const draw=()=>[g.sa[Math.floor(r()*g.sa.length)],g.sb[Math.floor(r()*g.sb.length)]];if(num(o.a)&&num(o.b)){x=o.a;y=o.b}else { [x,y]=draw();if(o.winner){let good=()=>o.winner===a.id?x>y:y>x;let j=0;while(!good()&&j++<100){[x,y]=draw()}if(!good()){if(o.winner===a.id)x=y+.5;else y=x+.5}}}add(a,b,x,y);out.push(x===y?-1:x>y?0:1)}let rank=seeds(s);for(let i=0;i<n;i++){let t=rank[i],j=ix[t.id];dist[j][i]++;let key=t.wins+'-'+t.losses+(t.ties?'-'+t.ties:'');rec[j][key]=(rec[j][key]||0)+1}for(let h=0;h<gs.length;h++){if(out[h]<0)continue;let c=cond[h][out[h]];c.n++;for(let i=0;i<n;i++){let j=ix[rank[i].id];c.play[j]+=i<7;c.top4[j]+=i<4;c.bye[j]+=i===0;c.seedSum[j]+=i+1}}}
 const pct=x=>100*x/runs;let teams=base.map((t,i)=>{let a=dist[i], mode=a.indexOf(Math.max(...a))+1, rr=Object.entries(rec[i]).sort((a,b)=>b[1]-a[1])[0];return {...t,play:pct(a.slice(0,7).reduce((x,y)=>x+y,0)),top4:pct(a.slice(0,4).reduce((x,y)=>x+y,0)),bye:pct(a[0]),likelySeed:mode,modeRecord:rr[0],modeRecordPct:pct(rr[1]),distribution:a.map(pct),best:a.findIndex(x=>x>0)+1,worst:a.findLastIndex(x=>x>0)+1}});let games=gs.map((g,i)=>({...g,pA:100*cond[i][0].n/runs,pB:100*cond[i][1].n/runs,conditional:cond[i].map(c=>({n:c.n,teams:Object.fromEntries(base.map((t,j)=>[t.id,{play:c.n?100*c.play[j]/c.n:null,top4:c.n?100*c.top4[j]/c.n:null,bye:c.n?100*c.bye[j]/c.n:null,meanSeed:c.n?c.seedSum[j]/c.n:null}]))}))}));return {runs,seed:used,precision:2*standardError(50,runs),teams,games,projected:deterministic(d,overrides)}}
// Card 45: one matchup of a week, played out starter by starter from the object in data/lineups-2026.json.
// It is separate from forecast(): it works from player projections, not from each team's past scores.
// A side is 0 (team A, the first one asked for) or 1 (team B). A player is {side, index into sim.lineups[side]}. Chances are percentages (0-100).
// A player's spread is the standard deviation of his points as a share of his projection, one value per position.
// The fallbacks are rounded from the 2026 season and are used for a position with fewer than MIN_PLAYER_WEEKS finished player-weeks.
const FALLBACK_SPREAD={QB:.50,RB:.60,WR:.70,TE:.70,K:.50,'D/ST':.80}, MIN_PLAYER_WEEKS=30;
function positionSpreads(lineups,{excludeWeek}={}){
 const sums=Object.fromEntries(Object.keys(FALLBACK_SPREAD).map(p=>[p,{n:0,error:0,size:0}]));
 for(const [week,w] of Object.entries(lineups?.weeks??{})){
  if(w.phase!=='final'||week===String(excludeWeek))continue;
  for(const team of Object.values(w.teams))for(const p of team.lineup){
   const s=sums[p.position];if(!s||!(p.projection>0)||!num(p.points))continue;
   s.n++;s.error+=(p.points-p.projection)**2;s.size+=p.projection**2;
  }
 }
 return Object.fromEntries(Object.entries(sums).map(([position,s])=>{const enough=s.n>=MIN_PLAYER_WEEKS;return [position,{spread:enough?Math.sqrt(s.error/s.size):FALLBACK_SPREAD[position],playerWeeks:s.n,source:enough?'calculated':'fallback'}]}));
}
// The default seed: fixed for a week and a pair of teams, whichever is named first.
function matchupSeed(week,a,b){let h=0x811c9dc5;for(const c of week+':'+[a,b].sort().join(':'))h=Math.imul(h^c.charCodeAt(0),0x01000193);return h>>>0}
// Gamma draw with shape k and scale 1 (Marsaglia and Tsang).
function gammaDraw(r,k){
 if(k<1)return gammaDraw(r,k+1)*Math.pow(r()||1e-9,1/k);
 const d=k-1/3,c=1/Math.sqrt(9*d);
 for(;;){
  let x,v;
  do{let u=0;while(!u)u=r();x=Math.sqrt(-2*Math.log(u))*Math.cos(2*Math.PI*r());v=1+c*x}while(v<=0);
  v=v*v*v;const u=r();
  if(u<1-.0331*x**4||Math.log(u)<.5*x*x+d*(1-v+Math.log(v)))return d*v;
 }
}
// Scores are added up in whole tenths of a point, so no total drifts.
const tenths=v=>Math.round(v*10);
// Win chance of each side from counts of runs; a tie is half a win to each.
const shares=(winsA,winsB,runs)=>{const ties=runs-winsA-winsB;return [50*(2*winsA+ties)/runs,50*(2*winsB+ties)/runs]};
// Any two different teams of a week. options: runs, seed, lineup ('set' as set on ESPN, or 'best' by projection).
// points[side] holds every run's player points, run by run: points[side][run*lineups[side].length+index].
function simulateMatchup(lineups,week,a,b,{runs=10000,seed,lineup='set'}={}){
 const w=lineups?.weeks?.[String(week)];
 if(!w)fail('Unknown week: '+week);
 for(const id of [a,b])if(!Object.hasOwn(w.teams,id))fail('Unknown team in week '+week+': '+id);
 if(a===b)fail('A matchup needs two different teams: '+a);
 if(lineup!=='set'&&lineup!=='best')fail('Unknown lineup choice: '+lineup);
 if(!Number.isInteger(runs)||runs<1)fail('Runs must be a positive whole number');
 const used=seed??matchupSeed(week,a,b),r=rng(used),spreads=positionSpreads(lineups,{excludeWeek:week});
 // Draws are made in one fixed team order, so that swapping A and B mirrors the result exactly.
 const flipped=b<a,drawn=(flipped?[b,a]:[a,b]).map(id=>w.teams[id][lineup==='set'?'lineup':'best'].map(p=>{
  const empty=p.name==null;
  if(!empty&&p.projection>0&&!spreads[p.position])fail('Unknown position: '+p.position);
  return {...p,empty,noProjection:!empty&&p.projection==null};
 }));
 const points=drawn.map(l=>new Float64Array(runs*l.length)),sums=drawn.map(()=>new Int32Array(runs));
 for(let run=0;run<runs;run++)for(let s=0;s<2;s++)for(let i=0;i<drawn[s].length;i++){
  const p=drawn[s][i];if(p.empty||!(p.projection>0))continue;
  const cv=spreads[p.position].spread,x=tenths(cv>0?p.projection*cv*cv*gammaDraw(r,1/(cv*cv)):p.projection);
  points[s][run*drawn[s].length+i]=x/10;sums[s][run]+=x;
 }
 const side=flipped?[1,0]:[0,1],totals=side.map(s=>Float64Array.from(sums[s],x=>x/10));
 const margins=new Float64Array(runs),wins=[0,0];
 for(let run=0;run<runs;run++){const m=sums[side[0]][run]-sums[side[1]][run];margins[run]=m/10;if(m>0)wins[0]++;else if(m<0)wins[1]++}
 // Run numbers from team B's biggest win to team A's biggest win.
 const runOrder=Int32Array.from({length:runs},(_,i)=>i).sort((x,y)=>(sums[0][x]-sums[1][x])-(sums[0][y]-sums[1][y])||x-y);
 if(flipped)runOrder.reverse();
 const teams=side.map(s=>drawn[s]),winShare=shares(wins[0],wins[1],runs);
 return {week:Number(week),ids:[a,b],seed:used,runs,lineup,flipped,spreads,lineups:teams,
  projected:teams.map(l=>Math.round(l.reduce((z,p)=>z+(p.projection??0),0)*100)/100),
  points:side.map(s=>points[s]),totals,margins,winShare,standardError:standardError(winShare[side[0]],runs),runOrder};
}
// The typical run of a list of runs in margin order: a middle result with both teams near their usual score. Of the runs within 1% of all
// runs on either side of the list's median run (at least that run), with the same winner as it, the one whose two totals are closest to
// the two teams' median totals over the list (smallest sum of squared differences; then the lowest run number).
// The same run is picked when A and B are swapped.
const median=x=>{const s=Float64Array.from(x).sort();return (s[(s.length-1)>>1]+s[s.length>>1])/2};
function middleRun(sim,list){
 const mid=sim.flipped?list.length-1-(list.length>>1):list.length>>1,reach=Math.floor(sim.runs/100),winner=Math.sign(sim.margins[list[mid]]);
 const usual=sim.totals.map(t=>median(Array.from(list,i=>tenths(t[i]))));
 let best=list[mid],least=Infinity;
 for(let k=Math.max(0,mid-reach);k<=Math.min(list.length-1,mid+reach);k++){
  const i=list[k];if(Math.sign(sim.margins[i])!==winner)continue;
  const off=(tenths(sim.totals[0][i])-usual[0])**2+(tenths(sim.totals[1][i])-usual[1])**2;
  if(off<least||(off===least&&i<best)){best=i;least=off}
 }
 return best;
}
// Each run choice returns {run, kind, count}: the run number, what was picked and how many runs it was picked from.
function typicalRun(sim){return {run:middleRun(sim,sim.runOrder),kind:'typical',count:sim.runs}}
// The typical run among those the less likely side wins; the typical run (kind 'typical') if there are none or the chances are level.
function underdogRun(sim){
 const [a,b]=sim.winShare;if(a===b)return typicalRun(sim);
 const side=a<b?0:1,list=sim.runOrder.filter(i=>side===0?sim.margins[i]>0:sim.margins[i]<0);
 return list.length?{run:middleRun(sim,list),kind:'underdog',side,count:list.length}:typicalRun(sim);
}
function randomRun(sim,seedOrRng){
 if(typeof seedOrRng!=='function'&&!num(seedOrRng))fail('A random run needs a seed or a random generator');
 const r=typeof seedOrRng==='function'?seedOrRng:rng(seedOrRng);
 return {run:Math.floor(r()*sim.runs),kind:'random',count:sim.runs};
}
function checkRun(sim,run){if(!Number.isInteger(run)||run<0||run>=sim.runs)fail('Unknown run: '+run)}
// The run by kickoff time, earliest first: [{kickoff, noGame, players:[{side, index, points}], totals:[a,b], score:[a,b]}].
// totals are the slot's own points, score the running score after it. Players alternate between the sides, smallest projection first.
// Players without a kickoff time come last, in one slot with noGame true.
function runSlots(sim,run){
 checkRun(sim,run);
 const slots=new Map(),first=sim.flipped?1:0;
 sim.lineups.forEach((l,side)=>l.forEach((p,index)=>{
  const t=Date.parse(p.kickoff),key=Number.isFinite(t)?t:Infinity;
  if(!slots.has(key))slots.set(key,{kickoff:key===Infinity?null:p.kickoff,sides:[[],[]]});
  slots.get(key).sides[side].push({side,index,points:sim.points[side][run*l.length+index],projection:p.projection??0});
 }));
 const score=[0,0];
 return [...slots].sort((x,y)=>x[0]-y[0]).map(([key,g])=>{
  g.sides.forEach(l=>l.sort((x,y)=>x.projection-y.projection||x.index-y.index));
  const players=[];
  for(let i=0;i<Math.max(g.sides[0].length,g.sides[1].length);i++)for(const s of [first,1-first])if(g.sides[s][i]){const {side,index,points}=g.sides[s][i];players.push({side,index,points})}
  const totals=g.sides.map(l=>l.reduce((z,p)=>z+tenths(p.points),0));
  score[0]+=totals[0];score[1]+=totals[1];
  return {kickoff:g.kickoff,noGame:key===Infinity,players,totals:totals.map(x=>x/10),score:score.map(x=>x/10)};
 });
}
// What the side behind still needs once the leader's players to come have scored their projections: {target, need}, in points.
// target is the leader's score plus those projections, to the tenth; need is what puts the trailing score a tenth above it (at least .1).
function toPass(trailing,leading,projections){
 const target=Math.round((100*leading+projections.reduce((z,p)=>z+Math.round(100*p),0))/10);
 return {target:target/10,need:Math.max(1,target-tenths(trailing)+1)/10};
}
// Win chance [a,b] once the listed players of a run have finished: their points are fixed, everyone else's come from the simulated runs.
function liveWinShare(sim,run,finished){
 checkRun(sim,run);
 const done=sim.lineups.map(l=>l.map(()=>false));
 for(const {side,index} of finished){if(done[side]?.[index]===undefined)fail('Unknown player: side '+side+', index '+index);done[side][index]=true}
 const fixed=done.map((d,s)=>d.reduce((z,x,i)=>x?z+tenths(sim.points[s][run*d.length+i]):z,0));
 const open=done.map(d=>d.flatMap((x,i)=>x?[]:[i]));
 let winsA=0,winsB=0;
 for(let k=0;k<sim.runs;k++){
  let a=fixed[0],b=fixed[1];
  for(const i of open[0])a+=tenths(sim.points[0][k*done[0].length+i]);
  for(const i of open[1])b+=tenths(sim.points[1][k*done[1].length+i]);
  if(a>b)winsA++;else if(b>a)winsB++;
 }
 return shares(winsA,winsB,sim.runs);
}
// The run one player at a time, in the order of runSlots(): [{slot, side, index, points, score, winShare, leadChange, needs}].
// score and winShare are after the play; leadChange: the other side now leads than the last one that did.
// needs: on the last play that can score, the points its side still needs to win, when it is not ahead; otherwise null.
function runTimeline(sim,run){
 const plays=runSlots(sim,run).flatMap((s,slot)=>s.players.map(p=>({slot,...p})));
 const last=plays.findLastIndex(p=>sim.lineups[p.side][p.index].projection>0),score=[0,0],finished=[];
 let leader=0;
 return plays.map((p,n)=>{
  const behind=score[1-p.side]-score[p.side],needs=n===last&&behind>=0?(behind+1)/10:null;
  score[p.side]+=tenths(p.points);finished.push(p);
  const lead=Math.sign(score[0]-score[1]),leadChange=lead!==0&&leader!==0&&lead!==leader;
  if(lead)leader=lead;
  return {...p,score:score.map(x=>x/10),winShare:liveWinShare(sim,run,finished),leadChange,needs};
 });
}
root.FFFL={validate,standings,seeds,cfps,projectedCFP,forecast,deterministic,future,center,scoreSamples,copy,rng,standardError,defaultSeed,positionSpreads,simulateMatchup,matchupSeed,typicalRun,underdogRun,randomRun,runSlots,liveWinShare,runTimeline,toPass};
})(typeof globalThis!=='undefined'?globalThis:this);
