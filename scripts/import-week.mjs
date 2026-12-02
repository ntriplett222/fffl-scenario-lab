import '../engine.js';
import {readFileSync,writeFileSync,existsSync,mkdirSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
const root=fileURLToPath(new URL('../',import.meta.url)), read=p=>JSON.parse(readFileSync(p,'utf8')), write=(p,x)=>writeFileSync(p,JSON.stringify(x,null,2)+'\n'), E=globalThis.FFFL;
const current=path.join(root,'data/season-2026.json'),d=E.validate(read(current)), arg=process.argv[2];
if(!arg){console.error('Usage: node scripts/import-week.mjs <weekly-update.json> [--dry-run]');process.exit(1)}
const x=read(path.resolve(arg));if(x.schemaVersion!==1||x.season!==d.season||x.baseCompletedWeek!==d.completedWeek||x.completedWeek!==d.completedWeek+1||!Array.isArray(x.games)||typeof x.asOf!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(x.asOf))throw Error('Invalid update packet, version, date, or base week');
const y=E.copy(d), w=y.weeks[x.completedWeek-1];if(!w||w.games.length!==x.games.length)throw Error('Incorrect game count');for(let g of w.games){const m=x.games.find(z=>z.a===g.a&&z.b===g.b);if(!m)throw Error('Schedule mismatch');g.scoreA=m.scoreA;g.scoreB=m.scoreB}
Object.assign(y,{completedWeek:x.completedWeek,asOf:x.asOf,standingsCheck:x.standingsCheck,projections:x.projections??null,sourceNotes:[...(d.sourceNotes||[]),...(x.sourceNotes||[])]});E.validate(y);console.log('Validated W'+y.completedWeek+' — 12 records and PF/PA totals match');if(process.argv.includes('--dry-run'))process.exit(0);
const dir=path.join(root,'data/history'),filename=`week-${y.completedWeek}.json`,archive=path.join(dir,filename);mkdirSync(dir,{recursive:true});if(existsSync(archive))throw Error('Archive already exists; refusing to overwrite');const manifest=read(path.join(dir,'index.json'));manifest.unshift({path:filename,label:`After Week ${y.completedWeek} · ${y.asOf}`});write(archive,y);write(current,y);write(path.join(dir,'index.json'),manifest);writeFileSync(path.join(root,'data/embedded.js'),'globalThis.FFFL_EMBEDDED = '+JSON.stringify(y)+';\n');console.log('Updated canonical, history and offline snapshots. Review git diff; commit and push to publish.');
