import '../engine.js';import '../odds-history.js';
import {readFileSync,existsSync} from 'node:fs';
const E=globalThis.FFFL,H=globalThis.FFFL_ODDS,root=new URL('../',import.meta.url),read=p=>JSON.parse(readFileSync(new URL(p,root),'utf8'));
const base=E.validate(read('data/season-2026.json'));
const path=new URL('data/odds-history.json',root);
if(existsSync(path)){const h=H.validate(read('data/odds-history.json'),base);if(h.polls.at(-1)?.[1]>base.completedWeek)throw Error('History ahead of canonical results');console.log('PASS: '+h.polls.length+' valid odds observations')}else console.log('PASS: history initializes on first successful poll');
