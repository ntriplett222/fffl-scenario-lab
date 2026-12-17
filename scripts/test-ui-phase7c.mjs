// FFFL-UI7c host test: UI handoff Phase 7, part c. Front Office designs 1-6 first; designs 7-13 in the section at the end of this file:
//   7 "Flips to a win?" header, Yes / Tie only / — values and the help alias; 8 W/L/T colour classes; 9 all-play bars; 10 scatter labels (focus, extremes, left placement, omission, every dot keeps its title);
//   11 plot row (markup and CSS); 12 "Unknown" as a note; 13 award category eyebrows.
//   1 Report card: "Investigate your season" and "Manager outcome profile" are closed disclosures with the h2 inside the summary, everything inside kept; their open state is kept across re-renders (memory only);
//   2 Roster management breakdown: no "Grade basis" column, a "?" disclosure (accessible name "How the <Category> grade is calculated") on each Category cell holding the data's basis text;
//   3 Week line: "Week N · Won|Lost|Tied A–B to <opponent> · <rank phrase> (<all-play>% all-play) · ...", the rank phrase left out when a score is not finite;
//   4 Draft and keeper report: "Draft value vs. round peers" is teal (fo-pos) above zero, red (fo-neg) below zero, neutral at zero or missing;
//   5 "Who started during drafted-player absences": the "Verified unavailable" column takes the width its text needs (at most 16rem), the starters column the rest (markup and CSS);
//   6 "Departures and replacement comparisons": rows whose gap shows as 0.0 (|gap| < 0.05) sit in a closed "Departures with no observed gap (N)" disclosure under the table; rows with no gap stay in the main table.
// The real front-office.js runs in a node:vm context on stand-in document / fetch objects and the pinned scripts/fixtures/week-13/front-office.json (plus crafted copies of it); the markup it writes is read back as text.
// hybrid-preview.css is read as text. Run from app/:  node scripts/test-ui-phase7c.mjs
// Node built-ins only. One PASS line per check; exit code 1 on any failure. What needs a browser (computed colours, the measured width of the "Verified unavailable" column, the disclosure keyboard behaviour) is left to the operator.
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { resolveTokens } from './css-tokens.mjs';

const app = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = f => fs.readFileSync(path.join(app, f), 'utf8');

let failed = 0, passed = 0;
function check(name, fn) {
  try { fn(); passed++; console.log('PASS ' + name); }
  catch (e) { failed++; console.log('FAIL ' + name + ': ' + (e && e.message ? e.message.split('\n')[0] : e)); }
}

// ---------------------------------------------------------------- sources and data
const foSrc = read('front-office.js'), css = resolveTokens(read('hybrid-preview.css'));
const SEASON = JSON.parse(read('scripts/fixtures/week-13/season-2026.json')), P0 = JSON.parse(read('scripts/fixtures/week-13/front-office.json'));
const D = { season: SEASON.season, teams: SEASON.teams, regularSeasonWeeks: SEASON.regularSeasonWeeks, completedWeek: SEASON.completedWeek };
const NAMES = Object.fromEntries(D.teams.map(t => [t.id, t.name]));
const IDS = D.teams.map(t => t.id);
const TEAM = 'chuba', FOCUS = ['chuba', 'wod', 'nix'];
const clone = x => JSON.parse(JSON.stringify(x));

// ---------------------------------------------------------------- helpers written here, independent of front-office.js
const esc = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
const n1 = v => Number.isFinite(v) ? v.toFixed(1) : '—';
const sg = v => Number.isFinite(v) ? (v > 0 ? '+' : '') + v.toFixed(1) : '—';
const live = h => { assert.equal(typeof h, 'string'); assert.ok(!h.includes('could not be loaded'), 'the view fell back to the error page (the render threw)'); return h; };
const sectionOf = (html, title) => {
  live(html);
  const i = html.indexOf('<h2>' + esc(title) + '</h2>');
  assert.ok(i >= 0, 'section ' + title);
  const a = html.lastIndexOf('<section', i), b = html.indexOf('</section>', i);
  assert.ok(a >= 0 && b > i, 'section bounds ' + title);
  return html.slice(a, b + '</section>'.length);
};
const regionOf = (html, label) => {
  live(html);
  const i = html.indexOf('aria-label="' + label + '"');
  assert.ok(i >= 0, 'region ' + label);
  const a = html.lastIndexOf('<div class="fo-scroll"', i), b = html.indexOf('</table></div>', i);
  assert.ok(a >= 0 && b > i, 'region bounds ' + label);
  return html.slice(a, b + '</table></div>'.length);
};
const cellsOf = tr => tr.split('</td>').slice(0, -1).map(c => c.replace(/^<td[^>]*>/, ''));
const rawRows = h => [...h.matchAll(/<tr>([\s\S]*?)<\/tr>/g)].map(m => m[1]).filter(r => r.includes('<td'));
const rowsOf = h => rawRows(h).map(cellsOf);
const headsOf = h => [...h.matchAll(/<th scope="col"([^>]*)>([^<]*)<\/th>/g)].map(m => ({ attrs: m[1], text: m[2] }));

// ---------------------------------------------------------------- the real front-office.js in a vm context
function mkEnv() {
  const listeners = [], els = {}, texts = new Map();
  const el = id => els[id] || (els[id] = { id, innerHTML: '', classList: { toggle() {} }, querySelectorAll: () => [] });
  const document = { getElementById: el, addEventListener: (type, fn, capture) => listeners.push({ type, fn, capture }), querySelector: () => null };
  let body = '';
  const context = vm.createContext({ document, fetch: async () => ({ ok: true, json: async () => JSON.parse(body) }) });
  vm.runInContext(foSrc, context, { filename: 'front-office.js' });
  context.FFFL_FRONT_OFFICE.compact = {};
  return {
    listeners,
    html: id => el(id).innerHTML,
    fire: (type, ev) => { for (const l of listeners) if (l.type === type) l.fn(ev); },
    async show(view, id, p, dd = D) {
      if (!texts.has(p)) texts.set(p, JSON.stringify(p));
      body = texts.get(p);
      await context.FFFL_FRONT_OFFICE.open(view, dd, id, false);
      return el(view).innerHTML;
    }
  };
}

// ---------------------------------------------------------------- renders made before the checks (the checks are synchronous)
const envA = mkEnv();
const FO = {};
for (const id of IDS) FO[id] = await envA.show('frontoffice', id, P0);          // Report card, every team, pinned data
const envD = mkEnv();
const FD = {};
for (const id of FOCUS) FD[id] = await envD.show('fodraft', id, P0);            // Draft & keepers, focus teams
const envM = mkEnv();
const FM = {};
for (const id of IDS) FM[id] = await envM.show('fomoves', id, P0);              // Roster moves, every team

// ---------------------------------------------------------------- loading
check('loading: the real front-office.js runs in the vm, listens for change, click and toggle (toggle in the capture phase: it does not bubble), and the pinned data renders every view', () => {
  const types = envA.listeners.map(l => l.type).sort();
  assert.deepEqual(types, ['change', 'click', 'toggle']);
  assert.equal(envA.listeners.find(l => l.type === 'toggle').capture, true);
  assert.equal(P0.completedWeek, 13); assert.equal(D.completedWeek, 13);
  assert.equal(P0.teams[TEAM].weeks.at(-1).week, 13);
  assert.equal(IDS.length, 12);
  for (const id of IDS) { live(FO[id]); live(FM[id]); }
  for (const id of FOCUS) live(FD[id]);
  assert.ok(FO[TEAM].includes('<section class="panel fo-panel"><h2>Where your points came from</h2>'), 'a section without a disclosure keeps its old markup');
  assert.ok(FO[TEAM].includes('<th scope="col">Overall grade component</th>'), 'a table without column classes keeps its old header markup');
});
check('no localStorage / sessionStorage in front-office.js (the open state is an in-memory variable)', () => {
  assert.ok(!/localStorage|sessionStorage/.test(foSrc));
});

// ---------------------------------------------------------------- 1 disclosures
const LINKS = [['fodraft', 'Draft & keepers'], ['fomoves', 'Roster moves'], ['folineups', 'Lineups'], ['foluck', 'Schedule luck'], ['foleague', 'Leaderboard'], ['foopportunity', 'Skill & opportunity'], ['foawards', 'League awards']];
const DISC_OPEN = '<section class="panel fo-panel fo-disclosure"><details data-fo-disc="';
check('1 Investigate your season: a closed details whose summary holds the h2; the note and all 7 view buttons are inside, unchanged (3 focus teams)', () => {
  for (const id of FOCUS) {
    const want = DISC_OPEN + 'investigate"><summary><h2>Investigate your season</h2></summary><p class="fo-note">Outcome percentiles summarize observed results. Weekly lineup grades show the benchmark used for verified starter exits.</p><div class="fo-links">'
      + LINKS.map(([a, b]) => `<button data-view="${a}">${b} ›</button>`).join('') + '</div></details></section>';
    assert.equal(sectionOf(FO[id], 'Investigate your season'), want, id);
    assert.equal((FO[id].match(/<h2>Investigate your season<\/h2>/g) || []).length, 1, 'one heading');
    assert.ok(FO[id].includes('<details data-fo-disc="investigate"><summary>'), 'closed: no open attribute');
  }
});
check('1 Manager outcome profile: a closed details whose summary holds the h2; the note, the 4 KPIs (values from the data) and the Skill & opportunity button are inside (3 focus teams)', () => {
  const kp = (v, l, sub) => `<div class="fo-kpi"><strong>${esc(v)}</strong><span>${esc(l)}</span>${sub ? `<small>${esc(sub)}</small>` : ''}</div>`;
  for (const id of FOCUS) {
    const a = P0.teams[id].assessment;
    assert.ok(a, 'the data has an assessment for ' + id);
    const want = DISC_OPEN + 'profile"><summary><h2>Manager outcome profile</h2></summary><p class="fo-note">No causal grade is assigned to missing waiver or decision-time data.</p><div class="fo-kpis">'
      + kp(n1(a.outcomeIndex), 'Outcome index', 'Relative draft + lineup outcomes, not skill')
      + kp(n1(a.draftOutcomePercentile), 'Draft outcome percentile')
      + kp(n1(a.lineupOutcomePercentile), 'Lineup outcome percentile')
      + kp(sg(a.positionDraftMeanDelta), 'Position-adjusted draft value', `${a.positionDraftCompared}/${a.nonKeeperPicks} picks comparable`)
      + '</div><button data-view="foopportunity">Skill & opportunity ›</button></details></section>';
    assert.equal(sectionOf(FO[id], 'Manager outcome profile'), want, id);
    assert.ok(FO[id].includes('<details data-fo-disc="profile"><summary>'), 'closed');
  }
});

const envMem = mkEnv();
const m0 = await envMem.show('frontoffice', TEAM, P0);
envMem.fire('toggle', { target: { dataset: { foDisc: 'investigate' }, open: true } });
const m1 = await envMem.show('frontoffice', TEAM, P0);
envMem.fire('toggle', { target: { dataset: { foDisc: 'profile' }, open: true } });
envMem.fire('toggle', { target: { dataset: { foDisc: 'investigate' }, open: false } });
envMem.fire('toggle', { target: { dataset: {}, open: true } });     // some other details (a "?" or an Injury adjustment disclosure): ignored
envMem.fire('toggle', { target: { open: true } });                  // no dataset at all: ignored, no throw
envMem.fire('toggle', { target: null });                            // no target: ignored, no throw
const m2 = await envMem.show('frontoffice', TEAM, P0);
const m3 = await envMem.show('frontoffice', 'wod', P0);             // another team, same view, same page load
check('1 open state: closed on the first render; opening Investigate is kept by the next render; later the open Profile and the re-closed Investigate are kept; other toggles and a missing target change nothing', () => {
  assert.ok(m0.includes('<details data-fo-disc="investigate"><summary>') && m0.includes('<details data-fo-disc="profile"><summary>'));
  assert.ok(m1.includes('<details data-fo-disc="investigate" open><summary>'), 'Investigate kept open');
  assert.ok(m1.includes('<details data-fo-disc="profile"><summary>'), 'Profile still closed');
  assert.ok(m2.includes('<details data-fo-disc="investigate"><summary>'), 'Investigate closed again');
  assert.ok(m2.includes('<details data-fo-disc="profile" open><summary>'), 'Profile kept open');
  assert.ok(m3.includes('<details data-fo-disc="profile" open><summary>') && m3.includes('<details data-fo-disc="investigate"><summary>'), 'kept for another team of the same view');
  assert.ok(m2.includes('<button data-view="fodraft">Draft & keepers ›</button>'), 'the buttons are still inside');
});

// ---------------------------------------------------------------- 2 Grade basis "?"
const GN = { draft: 'Draft', keeper: 'Keepers', acquisitions: 'Waivers & free agency', departures: 'Player releases', trades: 'Trades', lineups: 'Lineups', closeGames: 'Close-game lineups', roster: 'Roster readiness' };
const catName = (k, x) => k === 'lineups' && x.lineupGrading ? 'Injury-adjusted lineups' : GN[k] || k;
const basisCell = (name, basis) => `${esc(name)} <details class="fo-basis"><summary aria-label="${esc('How the ' + name + ' grade is calculated')}">?</summary><div class="fo-basis-text">${esc(basis)}</div></details>`;
check('2 breakdown table: headers Category / Outcome grade / Base weight (no Grade basis); each row has one "?" with the name "How the <Category> grade is calculated" and the data\'s basis text; weights kept (3 focus teams)', () => {
  for (const id of FOCUS) {
    const x = P0.teams[id], reg = regionOf(FO[id], 'Roster management breakdown'), keys = Object.keys(x.reportCard.categories), rows = rowsOf(reg);
    assert.deepEqual(headsOf(reg).map(h => h.text), ['Category', 'Outcome grade', 'Base weight']);
    assert.equal(keys.length, 7);
    assert.equal(rows.length, keys.length);
    rows.forEach((cells, i) => {
      const g = x.reportCard.categories[keys[i]];
      assert.equal(cells.length, 3, 'three cells per row');
      assert.equal(cells[0], basisCell(catName(keys[i], x), g.basis), id + ' ' + keys[i]);
      assert.equal(cells[2], g.weight + '%');
    });
    assert.equal((reg.match(/<details class="fo-basis">/g) || []).length, keys.length, 'one "?" per category');
    assert.equal((reg.match(/<summary aria-label="How the [^"]*grade is calculated">\?<\/summary>/g) || []).length, keys.length);
    assert.ok(!FO[id].includes('>Grade basis<'), 'no Grade basis header anywhere on the page');
  }
  assert.ok(Object.keys(P0.teams[TEAM].reportCard.categories).includes('lineups') && P0.teams[TEAM].lineupGrading, 'the pinned data has a lineup review, so the row is named Injury-adjusted lineups');
  assert.ok(regionOf(FO[TEAM], 'Roster management breakdown').includes('aria-label="How the Injury-adjusted lineups grade is calculated"'));
});
const PB = clone(P0);
const catsB = PB.teams[TEAM].reportCard.categories;
catsB.draft = { ...(catsB.draft || { score: 80, letter: 'B−', weight: 20 }), basis: 'Uses <b>"quotes"</b> & it\'s' };
catsB.acquisitions = catsB.acquisitions || { ...catsB.draft };
delete PB.teams[TEAM].lineupGrading;
const HB = await mkEnv().show('frontoffice', TEAM, PB);
check('2 crafted data: the basis text is escaped in the panel; the accessible name carries the escaped visible category ("Waivers & free agency"); a team without a lineup review shows "Lineups"', () => {
  const reg = regionOf(HB, 'Roster management breakdown'), keys = Object.keys(PB.teams[TEAM].reportCard.categories), rows = rowsOf(reg);
  const di = keys.indexOf('draft'), li = keys.indexOf('lineups'), ai = keys.indexOf('acquisitions');
  assert.ok(di >= 0 && li >= 0 && ai >= 0);
  assert.equal(rows[di][0], basisCell('Draft', 'Uses <b>"quotes"</b> & it\'s'));
  assert.ok(rows[di][0].includes('<div class="fo-basis-text">Uses &lt;b&gt;&quot;quotes&quot;&lt;/b&gt; &amp; it&#39;s</div>'));
  assert.ok(rows[li][0].startsWith('Lineups <details class="fo-basis"><summary aria-label="How the Lineups grade is calculated">?</summary>'));
  assert.ok(rows[ai][0].startsWith('Waivers &amp; free agency <details class="fo-basis"><summary aria-label="How the Waivers &amp; free agency grade is calculated">?</summary>'));
});

// ---------------------------------------------------------------- 3 Week line
const ORD = new Intl.PluralRules('en', { type: 'ordinal' }), SUF = { one: 'st', two: 'nd', few: 'rd', other: 'th' };
const ordinal = n => n + SUF[ORD.select(n)];
const scoresOf = (P, week) => Object.keys(P.teams).map(k => P.teams[k].weeks.find(w => w.week === week)?.actual);
function expectedRank(scores, mine) {
  if (!scores.every(Number.isFinite)) return '';
  const desc = [...scores].sort((a, b) => b - a);
  const place = desc.indexOf(mine) + 1, tied = desc.lastIndexOf(mine) !== desc.indexOf(mine) ? 'tied for ' : '';
  if (place === 1) return tied + 'highest score of the week';
  if (mine === desc[desc.length - 1]) return tied + 'lowest score of the week';
  return `${tied}${ordinal(place)}-highest of ${scores.length} scores this week`;
}
const BUTTON13 = ' <button type="button" class="fo-team" data-fo-week="13">Review lineup ›</button></p>';
function weekLineFor(P, id, names) {
  const w = P.teams[id].weeks.at(-1), best = w.verifiedExit?.optimalPoints ?? w.optimalPoints;
  const word = w.actual > w.opponentPoints ? '<span class="ds-win">Won</span>' : w.actual < w.opponentPoints ? '<span class="ds-loss">Lost</span>' : '<span class="ds-tie">Tied</span>';   // UI8c: the outcome word is classed (unconditional)
  const rank = expectedRank(scoresOf(P, w.week), w.actual);
  const lead = `<p><strong>Week ${w.week}</strong> · ${word} ${n1(w.actual)}–${n1(w.opponentPoints)} to ${esc(names[w.opponent] || w.opponent)}${rank ? ' · ' + rank : ''} (${(w.allPlayExpectedWin * 100).toFixed(2)}% all-play)`;
  const bestText = Number.isFinite(best) ? ` · Best legal lineup ${n1(best)} pts (${n1(best - w.actual)} pts of hindsight upside)` : '';
  const short = Number.isFinite(best) && best < w.opponentPoints ? ` That lineup still falls ${n1(w.opponentPoints - best)} points short.` : '';
  return { lead, full: lead + bestText + '.' + short + ` <button type="button" class="fo-team" data-fo-week="${w.week}">Review lineup ›</button></p>`, rank, word };
}
check('3 Week line, pinned data (all 12 teams): the whole paragraph equals the design rule computed here from data/front-office.json; best-lineup text, short-fall sentence and Review lineup button unchanged', () => {
  for (const id of IDS) {
    const e = weekLineFor(P0, id, NAMES);
    assert.ok(e.rank.length > 0, 'the pinned data has finite scores: a rank phrase for ' + id);
    assert.ok(FO[id].includes(e.full), id + ': ' + e.full);
  }
  assert.ok(!FO[TEAM].includes('<strong>Week 13</strong> · ' + n1(P0.teams[TEAM].weeks.at(-1).actual) + '–'), 'the old "Week N · A–B ·" form is gone');
});

const AP = (P0.teams[TEAM].weeks[12].allPlayExpectedWin * 100).toFixed(2) + '%';
const OPP = P0.teams[TEAM].weeks[12].opponent, OPPN = esc(NAMES[OPP] || OPP);
const lo = n => Array.from({ length: n }, (_, i) => 100 + i);
const mkOthers = (place, n) => [...Array.from({ length: place - 1 }, (_, i) => 160 + i), ...Array.from({ length: n - place }, (_, i) => 100 + i)];
function bigLeague(n) {
  const P = clone(P0), dd = { ...D, teams: D.teams.slice() };
  for (let i = IDS.length; i < n; i++) { P.teams['x' + i] = clone(P0.teams[TEAM]); dd.teams.push({ id: 'x' + i, name: 'Extra ' + i, division: 'X' }); }
  return { P, dd };
}
async function weekCase(c, league) {
  const L = league || { P: clone(P0), dd: D }, P = L.P, w = P.teams[TEAM].weeks[12];
  const others = Object.keys(P.teams).filter(k => k !== TEAM);
  assert.equal(c.others.length, others.length, c.key + ': one score per other team');
  w.actual = c.mine; w.opponentPoints = c.opp;
  others.forEach((k, i) => { P.teams[k].weeks[12].actual = c.others[i]; });
  if (c.mut) c.mut(P);
  return mkEnv().show('frontoffice', TEAM, P, c.dd || L.dd);
}
const otherId = IDS.find(k => k !== TEAM);
const ddEsc = { ...D, teams: D.teams.map(t => t.id === OPP ? { ...t, name: 'Bob & "Co" <1>' } : t) };
const WON = '<span class="ds-win">Won</span>', LOST = '<span class="ds-loss">Lost</span>', TIED = '<span class="ds-tie">Tied</span>';   // UI8c: classed outcome word, raw HTML compared
const CASES = [
  { key: 'win, rank 1', mine: 200, opp: 100, others: lo(11), lead: WON + ' 200.0–100.0 to', rank: 'highest score of the week' },
  { key: 'loss, last rank', mine: 10, opp: 100.5, others: lo(11), lead: LOST + ' 10.0–100.5 to', rank: 'lowest score of the week' },
  { key: 'tie, third', mine: 120, opp: 120, others: [130, 125, 90, 91, 92, 93, 94, 95, 96, 97, 98], lead: TIED + ' 120.0–120.0 to', rank: '3rd-highest of 12 scores this week' },
  { key: 'shared rank', mine: 120, opp: 99.5, others: [130, 125, 120, 90, 91, 92, 93, 94, 95, 96, 97], lead: WON + ' 120.0–99.5 to', rank: 'tied for 3rd-highest of 12 scores this week' },
  { key: 'shared top', mine: 200, opp: 100, others: [200, ...lo(10)], lead: WON + ' 200.0–100.0 to', rank: 'tied for highest score of the week' },
  { key: 'shared bottom', mine: 50, opp: 80, others: [50, ...lo(10)], lead: LOST + ' 50.0–80.0 to', rank: 'tied for lowest score of the week' },
  { key: 'another team has a null score', mine: 200, opp: 100, others: [null, ...lo(10)], lead: WON + ' 200.0–100.0 to', rank: '' },
  { key: 'another team has no week-13 entry', mine: 200, opp: 100, others: lo(11), mut: P => { P.teams[otherId].weeks[12].week = 99; }, lead: WON + ' 200.0–100.0 to', rank: '' },
  { key: 'own score null', mine: null, opp: 100, others: lo(11), lead: 'Result unavailable vs', rank: '' },
  { key: 'opponent id without a team name', mine: 200, opp: 100, others: lo(11), mut: P => { P.teams[TEAM].weeks[12].opponent = 'zzz'; }, lead: WON + ' 200.0–100.0 to', rank: 'highest score of the week', name: 'zzz' },
  { key: 'opponent name is escaped', mine: 200, opp: 100, others: lo(11), dd: ddEsc, lead: WON + ' 200.0–100.0 to', rank: 'highest score of the week', name: 'Bob &amp; &quot;Co&quot; &lt;1&gt;' }
];
const WK = {};
for (const c of CASES) WK[c.key] = await weekCase(c);
const ORDS12 = { 2: '2nd', 3: '3rd', 4: '4th', 5: '5th', 6: '6th', 7: '7th', 8: '8th', 9: '9th', 10: '10th', 11: '11th' };
const ORDS24 = { 11: '11th', 12: '12th', 13: '13th', 21: '21st', 22: '22nd', 23: '23rd' };
const ORD_HTML = {};
for (const p of Object.keys(ORDS12)) ORD_HTML['12:' + p] = await weekCase({ key: '12:' + p, mine: 150, opp: 100, others: mkOthers(+p, 12) });
for (const p of Object.keys(ORDS24)) ORD_HTML['24:' + p] = await weekCase({ key: '24:' + p, mine: 150, opp: 100, others: mkOthers(+p, 24) }, bigLeague(24));
const lineLit = (lead, name, rank) => `<p><strong>Week 13</strong> · ${lead} ${name}${rank ? ' · ' + rank : ''} (${AP} all-play)`;
const paraAt = html => { const i = html.indexOf('<p><strong>Week 13</strong>'); assert.ok(i >= 0, 'the Week line exists'); return html.slice(i, html.indexOf('</p>', i) + 4); };
check('3 Week line, crafted: win with rank 1, loss with last rank, tie, shared rank, shared top, shared bottom - each with its exact text and the unchanged button at the end', () => {
  for (const key of ['win, rank 1', 'loss, last rank', 'tie, third', 'shared rank', 'shared top', 'shared bottom']) {
    const c = CASES.find(z => z.key === key), html = live(WK[key]);
    assert.ok(html.includes(lineLit(c.lead, OPPN, c.rank)), key + ': ' + lineLit(c.lead, OPPN, c.rank));
    assert.ok(paraAt(html).endsWith(BUTTON13), key + ': ends with the Review lineup button');
  }
});
check('3 Week line, non-finite scores: a null score of another team, a missing week entry, or an own null score leave out the rank phrase and its separator; the all-play part follows the score text', () => {
  for (const key of ['another team has a null score', 'another team has no week-13 entry', 'own score null']) {
    const c = CASES.find(z => z.key === key), html = live(WK[key]);
    assert.ok(html.includes(lineLit(c.lead, OPPN, '')), key + ': ' + lineLit(c.lead, OPPN, ''));
    assert.ok(!html.includes('score of the week') && !html.includes('scores this week'), key + ': no rank phrase');
    assert.ok(paraAt(html).endsWith(BUTTON13), key);
  }
});
check('3 Week line, opponent name: names[opponent] when there is one (escaped), the opponent id when there is none', () => {
  for (const key of ['opponent id without a team name', 'opponent name is escaped']) {
    const c = CASES.find(z => z.key === key);
    assert.ok(live(WK[key]).includes(lineLit(c.lead, c.name, c.rank)), key + ': ' + lineLit(c.lead, c.name, c.rank));
  }
});
check('3 Week line, ordinals: 2nd-11th of 12 scores, and 11th, 12th, 13th, 21st, 22nd, 23rd of 24 scores (a league of 24 teams built from the pinned data)', () => {
  for (const p of Object.keys(ORDS12)) assert.ok(live(ORD_HTML['12:' + p]).includes(lineLit(WON + ' 150.0–100.0 to', OPPN, ORDS12[p] + '-highest of 12 scores this week')), '12 teams, place ' + p);
  for (const p of Object.keys(ORDS24)) assert.ok(live(ORD_HTML['24:' + p]).includes(lineLit(WON + ' 150.0–100.0 to', OPPN, ORDS24[p] + '-highest of 24 scores this week')), '24 teams, place ' + p);
  for (const p of Object.keys(ORDS12)) assert.equal(ordinal(+p), ORDS12[p], 'the test\'s own ordinal helper agrees');
  for (const p of Object.keys(ORDS24)) assert.equal(ordinal(+p), ORDS24[p]);
});

// ---------------------------------------------------------------- 4 sign colours
const expSign = v => !Number.isFinite(v) ? '—' : v > 0 ? `<span class="fo-pos">+${v.toFixed(1)}</span>` : v < 0 ? `<span class="fo-neg">${v.toFixed(1)}</span>` : '0.0';
const VALS = [2.5, -3.5, 0, null, 0.04, -0.04, 0.0001, undefined, 12, -0.5];
const PS = clone(P0);
PS.teams[TEAM].draft.forEach((z, i) => { if (i < VALS.length) { if (VALS[i] === undefined) delete z.roundPeerDelta; else z.roundPeerDelta = VALS[i]; } });
const HS = await mkEnv().show('fodraft', TEAM, PS);
function deltaRows(html, x) {
  const reg = regionOf(html, 'Draft and keeper report'), rows = rowsOf(reg), picks = [...x.draft].sort((a, b) => a.pick - b.pick);
  assert.equal(headsOf(reg)[7].text, 'Draft value vs. round peers');
  assert.equal(headsOf(reg)[7].attrs, '');
  assert.equal(rows.length, picks.length);
  return { rows, picks };
}
check('4 Draft value vs. round peers, pinned data: every cell is teal (fo-pos) above zero, red (fo-neg) below zero, plain otherwise; the text is signed() as before (3 focus teams)', () => {
  for (const id of FOCUS) {
    const { rows, picks } = deltaRows(FD[id], P0.teams[id]);
    rows.forEach((cells, i) => { assert.equal(cells[0], String(picks[i].pick)); assert.equal(cells[7], expSign(picks[i].roundPeerDelta), id + ' pick ' + picks[i].pick); });
  }
});
check('4 sign classes, crafted: > 0 (2.5, 0.04, 0.0001, 12) fo-pos; < 0 (-3.5, -0.04, -0.5) fo-neg; 0, null and a missing value neutral with their text (0.0, —, —)', () => {
  const { rows, picks } = deltaRows(HS, PS.teams[TEAM]);
  rows.forEach((cells, i) => { assert.equal(cells[0], String(picks[i].pick)); assert.equal(cells[7], expSign(picks[i].roundPeerDelta), 'pick ' + picks[i].pick); });
  const all = rows.map(c => c[7]);
  assert.equal(all.filter(c => c.startsWith('<span class="fo-pos">')).length, picks.filter(z => z.roundPeerDelta > 0).length);
  assert.equal(all.filter(c => c.startsWith('<span class="fo-neg">')).length, picks.filter(z => z.roundPeerDelta < 0).length);
  assert.ok(picks.filter(z => z.roundPeerDelta > 0).length >= 4 && picks.filter(z => z.roundPeerDelta < 0).length >= 3, 'the crafted data has both signs');
  assert.ok(all.includes('0.0') && all.includes('—'), 'a zero and a missing value stay plain');
  assert.ok(all.includes('<span class="fo-pos">+0.0</span>') && all.includes('<span class="fo-neg">-0.0</span>'), 'a tiny value keeps its sign and colour');
});
check('4 CSS: fo-pos is teal #75dfce and fo-neg is red #ffaba2, in the FFFL-UI7c block', () => {
  const blk = css.slice(css.indexOf('/* ===== FFFL-UI7c'));
  assert.ok(blk.includes('.fo-table .fo-pos{color:#75dfce}'));
  assert.ok(blk.includes('.fo-table .fo-neg{color:#ffaba2}'));
});

// ---------------------------------------------------------------- 5 narrow "Verified unavailable"
const PE = clone(P0);
PE.teams[TEAM].draftAbsences[0] = { ...PE.teams[TEAM].draftAbsences[0], missing: ['Pat <Mahomes>', 'B & C'], entireDraftedRoom: true };
const HE = await mkEnv().show('fodraft', TEAM, PE);
check('5 markup, pinned data: header and cells of the Verified unavailable column carry fo-col-unavail, the starters column fo-col-fill; every cell holds its text in an fo-fit box (3 focus teams)', () => {
  for (const id of FOCUS) {
    const x = P0.teams[id], reg = regionOf(FD[id], 'Who started during drafted-player absences'), hs = headsOf(reg), rows = rawRows(reg).map(r => r.split('</td>').slice(0, -1));
    assert.deepEqual(hs.map(h => h.text), ['Week', 'Position', 'Verified unavailable', 'Actual fantasy starters and points']);
    assert.deepEqual(hs.map(h => h.attrs), ['', '', ' class="fo-col-unavail"', ' class="fo-col-fill"']);
    assert.ok(x.draftAbsences.length > 0);
    assert.equal(rows.length, x.draftAbsences.length);
    rows.forEach((cells, i) => {
      const z = x.draftAbsences[i];
      assert.equal(cells.length, 4);
      assert.equal(cells[0], '<td>W' + z.week);
      assert.equal(cells[2], '<td class="fo-col-unavail"><div class="fo-fit">' + esc(z.missing.join(', ')) + (z.entireDraftedRoom ? ' · Entire drafted group' : '') + '</div>');
      assert.ok(cells[3].startsWith('<td class="fo-col-fill">'));
      for (const s of z.starters) assert.ok(cells[3].includes(esc(s.name)), 'starter ' + s.name);
      if (!z.starters.length) assert.ok(cells[3].endsWith('No identified starter'));
    });
  }
});
check('5 markup, crafted: missing names are escaped, the "Entire drafted group" suffix stays inside the fo-fit box', () => {
  const rows = rawRows(regionOf(HE, 'Who started during drafted-player absences')).map(r => r.split('</td>').slice(0, -1));
  assert.equal(rows[0][2], '<td class="fo-col-unavail"><div class="fo-fit">Pat &lt;Mahomes&gt;, B &amp; C · Entire drafted group</div>');
});
check('5 CSS: the column is 1% wide with no cap of its own, its fo-fit box is as wide as its text but at most 16rem less the 24px cell padding (232px, so the header cell stays under 260px), the starters column takes the rest', () => {
  const blk = css.slice(css.indexOf('/* ===== FFFL-UI7c'));
  assert.ok(blk.includes('.fo-scroll .fo-table th.fo-col-unavail,.fo-scroll .fo-table td.fo-col-unavail{width:1%;min-width:0;max-width:none}'));
  assert.ok(blk.includes('.fo-col-unavail .fo-fit{width:max-content;max-width:calc(16rem - 24px);white-space:normal;overflow-wrap:break-word;line-height:1.35}'));
  assert.ok(blk.includes('.fo-scroll .fo-table th.fo-col-fill,.fo-scroll .fo-table td.fo-col-fill{width:100%;min-width:24ch;max-width:none}'));
  const m = blk.match(/\.fo-fit\{[^}]*max-width:calc\((\d+)rem - (\d+)px\)/);
  assert.ok(m, 'the cap is calc(Nrem - Mpx)');
  assert.ok(+m[1] * 16 - +m[2] + 2 * 12 <= 260, 'cap plus the 12px cell padding on both sides is at most 260px at a 16px root');
  assert.ok(+m[1] * 16 <= 256, 'wraps within 16rem');
});

// ---------------------------------------------------------------- 6 zero-gap departures
const dep = (name, gap) => ({ name, firstAbsentWeek: 5, throughWeek: 8, evidence: 'roster_move', otherTeamStarterPoints: 10, replacement: 'R ' + name, replacementStarterPoints: 8, ...(gap === undefined ? {} : { observedProductionGap: gap }), outcomeGrade: null });
const DEPS = [dep('Ann', 0.04), dep('Bo', -0.04), dep('Cy', 0.05), dep('Di', null), dep('Ed', 3.2), dep('Flo', -1.5), dep('Gus & Co', 0), dep('Hal', -0.05), dep('Ivy', undefined)];
const withDeps = list => { const P = clone(P0); P.teams[TEAM].departures = list; return P; };
const PZ = withDeps(DEPS);
const envZ = mkEnv();
const Z0 = await envZ.show('fomoves', TEAM, PZ);
envZ.fire('toggle', { target: { dataset: { foDisc: 'zerogap' }, open: true } });
envZ.fire('change', { target: { id: 'foMoveFilter', value: 'waiver' } });        // the Source filter re-renders the view
const Z1 = envZ.html('fomoves');
envZ.fire('toggle', { target: { dataset: { foDisc: 'zerogap' }, open: false } });
envZ.fire('change', { target: { id: 'foMoveFilter', value: 'all' } });
const Z2 = envZ.html('fomoves');
const ZONLY = await mkEnv().show('fomoves', TEAM, withDeps([dep('Ann', 0.04), dep('Gus', 0), dep('Bo', -0.049)]));
const ZNONE = await mkEnv().show('fomoves', TEAM, withDeps([dep('Ed', 3.2), dep('Cy', 0.05), dep('Di', null), dep('Hal', -0.05)]));
const ZEMPTY = await mkEnv().show('fomoves', TEAM, withDeps([]));
function depParts(html) {
  const sec = sectionOf(html, 'Departures and replacement comparisons'), d = sec.indexOf('<details class="fo-zero-gap"');
  return { sec, hasZero: d >= 0, mainH: d < 0 ? sec : sec.slice(0, d), zeroH: d < 0 ? '' : sec.slice(d) };
}
const rowKey = c => c[0] + '|' + c[1];
check('6 pinned data, every team: main table = rows with |gap| >= 0.05 or no gap, in the old order (gap descending, missing last); the disclosure = rows with |gap| < 0.05; counts, labels and empty notes right', () => {
  let zeroTotal = 0, missingTotal = 0, allTotal = 0;
  for (const id of IDS) {
    const x = P0.teams[id], idx = x.departures.map((z, i) => ({ z, i }));
    const key = o => Number.isFinite(o.z.observedProductionGap) ? o.z.observedProductionGap : -Infinity;
    idx.sort((a, b) => key(a) === key(b) ? a.i - b.i : key(b) - key(a));
    const isZero = o => Number.isFinite(o.z.observedProductionGap) && Math.abs(o.z.observedProductionGap) < 0.05;
    const wantMain = idx.filter(o => !isZero(o)), wantZero = idx.filter(isZero);
    const wk = o => esc(o.z.name) + '|' + `W${o.z.firstAbsentWeek}–${o.z.throughWeek}`;
    const parts = depParts(FM[id]), mainRows = rowsOf(parts.mainH), zeroRows = rowsOf(parts.zeroH);
    assert.deepEqual(mainRows.map(rowKey), wantMain.map(wk), id + ' main rows');
    assert.deepEqual(zeroRows.map(rowKey), wantZero.map(wk), id + ' zero rows');
    assert.equal(parts.hasZero, wantZero.length > 0, id + ' disclosure only with zero rows');
    if (wantZero.length) {
      assert.ok(parts.zeroH.startsWith('<details class="fo-zero-gap" data-fo-disc="zerogap"><summary>Departures with no observed gap (' + wantZero.length + ')</summary>'), id + ' summary and closed state');
      assert.ok(parts.zeroH.includes('aria-label="Departures with no observed gap"'), id + ' zero region label');
      assert.ok(zeroRows.every(c => /^[+-]?0\.0$/.test(c[6])), id + ' every disclosed gap shows as 0.0');
    }
    if (wantMain.length) assert.ok(parts.mainH.includes('aria-label="Departures and replacement comparisons"'), id + ' main region label');
    else assert.ok(parts.mainH.includes(wantZero.length ? '<p class="fo-note">No departures with a non-zero or unpaired gap.</p>' : '<p class="fo-note">No qualifying records.</p>'), id + ' empty note');
    assert.ok(mainRows.every(c => !/^[+-]?0\.0$/.test(c[6])), id + ' no main row shows 0.0');
    assert.equal(mainRows.filter(c => c[6] === '—').length, wantMain.filter(o => !Number.isFinite(o.z.observedProductionGap)).length, id + ' missing-gap rows stay in the main table');
    zeroTotal += wantZero.length; missingTotal += mainRows.filter(c => c[6] === '—').length; allTotal += x.departures.length;
  }
  assert.equal(allTotal, 140); assert.equal(zeroTotal, 36); assert.equal(missingTotal, 20);   // the data facts in the task card
});
check('6 crafted gaps 0.04, -0.04, 0.05, -0.05, 0, null and a missing property: the disclosure holds Ann (+0.0), Gus (0.0), Bo (-0.0), count 3; Cy (+0.1) and Hal (-0.1) stay; null and missing stay in the main table, last', () => {
  const p = depParts(Z0), mainRows = rowsOf(p.mainH), zeroRows = rowsOf(p.zeroH);
  assert.deepEqual(mainRows.map(c => c[0]), ['Ed', 'Cy', 'Hal', 'Flo', 'Di', 'Ivy']);
  assert.deepEqual(mainRows.map(c => c[6]), ['+3.2', '+0.1', '-0.1', '-1.5', '—', '—']);
  assert.deepEqual(zeroRows.map(c => c[0]), ['Ann', 'Gus &amp; Co', 'Bo']);
  assert.deepEqual(zeroRows.map(c => c[6]), ['+0.0', '0.0', '-0.0']);
  assert.ok(p.zeroH.startsWith('<details class="fo-zero-gap" data-fo-disc="zerogap"><summary>Departures with no observed gap (3)</summary>'), 'summary count and closed by default');
});
check('6 crafted: both region labels, same columns in both tables, the disclosure sits after the main table and inside the same panel', () => {
  const p = depParts(Z0), heads = h => h.match(/<thead>[\s\S]*?<\/thead>/)[0];
  assert.equal((p.sec.match(/aria-label="Departures and replacement comparisons"/g) || []).length, 1);
  assert.equal((p.sec.match(/aria-label="Departures with no observed gap"/g) || []).length, 1);
  assert.ok(p.mainH.indexOf('aria-label="Departures and replacement comparisons"') < p.sec.indexOf('<details class="fo-zero-gap"'));
  assert.equal(heads(p.mainH), heads(p.zeroH), 'same columns');
  assert.deepEqual(headsOf(p.zeroH).map(h => h.text), ['Player released / transferred', 'Window', 'Evidence', 'Other-team starter pts', 'Replacement', 'Replacement starter pts', 'Observed gap', 'Outcome grade']);
  assert.ok(p.sec.includes('Observed production over up to four finalized weeks'), 'the panel note is kept');
});
check('6 crafted: only zero rows give the empty main note and a disclosure of 3; no zero rows give no disclosure and no summary text; no departures at all give the plain empty note', () => {
  const only = depParts(ZONLY);
  assert.ok(only.mainH.includes('<p class="fo-note">No departures with a non-zero or unpaired gap.</p>'));
  assert.ok(!only.mainH.includes('aria-label="Departures and replacement comparisons"'), 'no main table region');
  assert.ok(only.zeroH.includes('<summary>Departures with no observed gap (3)</summary>'));
  assert.deepEqual(rowsOf(only.zeroH).map(c => c[0]), ['Ann', 'Gus', 'Bo']);
  const none = depParts(ZNONE);
  assert.equal(none.hasZero, false);
  assert.ok(!ZNONE.includes('Departures with no observed gap') && !ZNONE.includes('fo-zero-gap'));
  assert.deepEqual(rowsOf(none.mainH).map(c => c[0]), ['Ed', 'Cy', 'Hal', 'Di']);
  const empty = depParts(ZEMPTY);
  assert.equal(empty.hasZero, false);
  assert.ok(empty.mainH.includes('<p class="fo-note">No qualifying records.</p>'));
});
check('6 open state: the disclosure is closed on the first render; opening it is kept when the Source filter re-renders the view (the select shows the new source); closing it is kept too', () => {
  assert.ok(Z0.includes('<details class="fo-zero-gap" data-fo-disc="zerogap"><summary>') && Z0.includes('<option value="all" selected>'));
  assert.ok(Z1.includes('<details class="fo-zero-gap" data-fo-disc="zerogap" open><summary>'), 'kept open');
  assert.ok(Z1.includes('<option value="waiver" selected>'), 'the view was re-rendered with the new filter');
  assert.ok(Z2.includes('<details class="fo-zero-gap" data-fo-disc="zerogap"><summary>') && Z2.includes('<option value="all" selected>'), 'closed again');
});

// ---------------------------------------------------------------- CSS block
check('CSS: one FFFL-UI7c block at the very end of hybrid-preview.css, with the rules of designs 1, 2 and 6 (tokens teal #75dfce, line #34505b)', () => {
  const marker = '/* ===== FFFL-UI7c · Front Office (designs 1–13) ===== */';
  assert.equal(css.split(marker).length, 2, 'exactly one block header');
  const blk = css.slice(css.indexOf(marker));
  assert.ok(!blk.includes('#updates'), 'nothing of an older block follows the header');
  assert.ok(css.indexOf('#updates .pv-notes li{margin:2px 0}') < css.indexOf(marker), 'the older rules come first');
  assert.ok(blk.includes('.fo-disclosure>details>summary{display:flex;align-items:center;gap:.6rem;cursor:pointer;list-style:none}'));
  assert.ok(blk.includes('.fo-disclosure>details>summary h2{margin:0}'));
  assert.ok(blk.includes('.fo-basis>summary{display:inline-flex;align-items:center;justify-content:center;width:22px;height:22px;border:1px solid #34505b;border-radius:50%;color:#75dfce;'));
  assert.ok(blk.includes('.fo-basis-text{display:block;max-width:22rem;margin-top:.4rem;white-space:normal;'));
  assert.ok(blk.includes('.fo-zero-gap>summary{cursor:pointer;padding:4px 0;color:#75dfce;font-weight:650}'));
});

// ====================================================================================================
// STEP 2b: designs 7-13
// ====================================================================================================
const sg2 = v => (v > 0 ? '+' : '') + v.toFixed(2);
const kpiH = (v, l) => `<div class="fo-kpi"><strong>${esc(v)}</strong><span>${esc(l)}</span></div>`;
const BLK = css.slice(css.indexOf('/* ===== FFFL-UI7c'));
function braceBlock(text, head) {      // the text between the braces that follow the first occurrence of head
  const i = text.indexOf(head);
  assert.ok(i >= 0, 'found ' + head);
  const open = text.indexOf('{', i);
  let depth = 0, j = open;
  for (; j < text.length; j++) {
    if (text[j] === '{') depth++;
    else if (text[j] === '}') { depth--; if (depth === 0) break; }
  }
  assert.ok(open > i && depth === 0, 'balanced braces after ' + head);
  return text.slice(open + 1, j);
}
const sliceBetween = (src, a, b) => { const i = src.indexOf(a); assert.ok(i >= 0, 'found ' + a); const j = src.indexOf(b, i + a.length); assert.ok(j > i, 'found ' + b); return src.slice(i, j); };

// ---- renders made before the checks
const envL = mkEnv(), FL = {};
for (const id of IDS) FL[id] = await envL.show('folineups', id, P0);              // Lineups, every team
const envK = mkEnv(), FK = {};
for (const id of IDS) FK[id] = await envK.show('foluck', id, P0);                 // Schedule luck, every team
const envO = mkEnv(), FP = {};
for (const id of IDS) FP[id] = await envO.show('foopportunity', id, P0);          // Skill & opportunity, every team
const FAW = await mkEnv().show('foawards', TEAM, P0);                              // League awards, pinned data
const OPP_IDS = IDS.filter(k => P0.teams[k].assessment);                           // teams that have the Skill & opportunity data

// ---------------------------------------------------------------- 7 "Flips to a win?"
const LOG_HEADS = ['Week', 'Opponent', 'Result', 'Actual', 'Unrestricted optimum', 'Unrestricted gap', 'Flips to a win?', 'Weekly lineup grade'];
const flip = z => z.hindsightReversibleLoss ? 'Yes' : z.hindsightTieToWin ? 'Yes (from a tie)' : z.hindsightTieInsteadOfLoss ? 'Tie only' : '—';   // FFFL-T1: a tie that flips to a win
const PL = clone(P0);
{
  const wl = PL.teams[TEAM].weeks;
  Object.assign(wl[0], { hindsightReversibleLoss: true, hindsightTieInsteadOfLoss: true });
  Object.assign(wl[1], { hindsightReversibleLoss: false, hindsightTieInsteadOfLoss: true });
  Object.assign(wl[2], { hindsightReversibleLoss: false, hindsightTieInsteadOfLoss: false });
  delete wl[3].hindsightReversibleLoss; delete wl[3].hindsightTieInsteadOfLoss;
  Object.assign(wl[4], { hindsightReversibleLoss: true, hindsightTieInsteadOfLoss: false });
  Object.assign(wl[5], { hindsightReversibleLoss: false, hindsightTieInsteadOfLoss: false, hindsightTieToWin: true });   // FFFL-T1: added case, the tie-to-win flag alone
  Object.assign(wl[6], { hindsightReversibleLoss: true, hindsightTieInsteadOfLoss: false, hindsightTieToWin: true });    // FFFL-T1: added case, a loss flag wins over the tie-to-win flag
}
const HL = await mkEnv().show('folineups', TEAM, PL);
check('7 Season lineup log, pinned data (all 12 teams): the column header is "Flips to a win?" (no "Reversible?" header) and every cell is Yes / Tie only / — by the week\'s flags in the data', () => {
  let yes = 0, tie = 0, none = 0, weeks = 0;
  for (const id of IDS) {
    const x = P0.teams[id], reg = regionOf(FL[id], 'Season lineup log'), rows = rowsOf(reg);
    assert.deepEqual(headsOf(reg).map(h => h.text), LOG_HEADS, id);
    assert.ok(!FL[id].includes('>Reversible?<'), id + ': the old header is gone');
    assert.equal(rows.length, x.weeks.length, id + ' rows');
    rows.forEach((cells, i) => {
      assert.equal(cells.length, 8, id + ' cells');
      assert.equal(cells[6], flip(x.weeks[i]), id + ' week ' + x.weeks[i].week);
      if (cells[6] === 'Yes') yes++; else if (cells[6] === 'Tie only') tie++; else none++;
    });
    weeks += x.weeks.length;
  }
  assert.equal(yes + tie + none, weeks);
  assert.equal(yes, IDS.reduce((s, k) => s + P0.teams[k].weeks.filter(z => z.hindsightReversibleLoss).length, 0), 'Yes = the reversible losses in the data');
  assert.ok(yes > 0 && tie > 0 && none > 0, 'the pinned data has all three values');
  assert.ok(!FL[TEAM].includes('<td>Win</td>') && !FL[TEAM].includes('<td>Tie</td>'), 'the old values Win / Tie are gone');
});
check('7 crafted flags: both flags give Yes; tie only gives Tie only; neither or a missing flag gives —; reversible alone gives Yes', () => {
  const rows = rowsOf(regionOf(HL, 'Season lineup log'));
  assert.deepEqual(rows.slice(0, 7).map(c => c[6]), ['Yes', 'Tie only', '—', '—', 'Yes', 'Yes (from a tie)', 'Yes']);   // FFFL-T1: two cases added (weeks 6 and 7), the first five unchanged
  assert.deepEqual(headsOf(regionOf(HL, 'Season lineup log')).map(h => h.text), LOG_HEADS);
});
let LOOKUP = null, lookupErr = null;
try { LOOKUP = vm.runInContext('(function(){' + sliceBetween(read('metric-help.js'), 'const entries=[]', 'let dialog,') + '\nreturn lookup;})()', vm.createContext({}), { filename: 'metric-help.js (lookup)' }); }
catch (e) { lookupErr = e; }
check('7 help: metric-help.js\'s own lookup() resolves "Flips to a win?" and the old "Reversible?" (and "Reversible losses") to the Hindsight-reversible losses entry; the alias is in the source once', () => {
  assert.ok(!lookupErr, 'lookup() could not be built: ' + (lookupErr && lookupErr.message));
  const e = LOOKUP('Flips to a win?');
  assert.ok(e && e.label === 'Hindsight-reversible losses', 'new alias');
  assert.equal(LOOKUP('Reversible?'), e, 'old alias still resolves to the same entry');
  assert.equal(LOOKUP('Reversible losses'), e);
  assert.equal(LOOKUP(' flips  TO a win? '), e, 'normalized like every alias');
  assert.equal(LOOKUP('Flips to a win'), null, 'only the exact header text');
  const src = read('metric-help.js');
  assert.equal(src.split('Flips to a win?').length, 2, 'the alias appears once');
  assert.ok(src.includes("'Reversible losses|Reversible?|Flips to a win?'"), 'the old aliases are kept, the new one is added to the same entry');
});

// ---------------------------------------------------------------- 8 W / L / T and 9 all-play bars
const PK = clone(P0);
{
  const wk = PK.teams[TEAM].weeks;
  const set = (i, result, share) => { wk[i].result = result; if (share === undefined) delete wk[i].allPlayExpectedWin; else wk[i].allPlayExpectedWin = share; };
  set(0, 'W', 0); set(1, 'L', 0.5); set(2, 'T', 1); set(3, 'W', 1.2); set(4, 'L', -0.1); set(5, 'X<', undefined);
}
const HK = await mkEnv().show('foluck', TEAM, PK);
const resHtml = r => r === 'W' ? '<span class="fo-res-w">W</span>' : r === 'L' ? '<span class="fo-res-l">L</span>' : r === 'T' ? '<span class="fo-res-t">T</span>' : esc(r);
const sharePct = v => Number.isFinite(v * 100) ? (v * 100).toFixed(2) + '%' : '—';
const barOf = c => {
  const m = c.match(/^<span class="fo-track fo-sharebar" aria-hidden="true" style="display:inline-block;width:64px;vertical-align:middle;margin-right:8px"><i style="width:([^%"]+)%"><\/i><\/span>(.*)$/);
  assert.ok(m, 'bar cell: ' + c);
  return { w: parseFloat(m[1]), text: m[2] };
};
const SCHED_HEADS = ['Week', 'Opponent', 'Actual', 'Against', 'Result', 'All-play win share'];
check('8 Result, pinned data (all 12 teams): W is wrapped in fo-res-w and L in fo-res-l, the text is unchanged', () => {
  let w = 0, l = 0;
  for (const id of IDS) {
    const x = P0.teams[id], reg = regionOf(FK[id], 'Weekly schedule outcomes'), rows = rowsOf(reg);
    assert.deepEqual(headsOf(reg).map(h => h.text), SCHED_HEADS, id);
    assert.equal(rows.length, x.weeks.length);
    rows.forEach((cells, i) => {
      assert.equal(cells[4], resHtml(x.weeks[i].result), id + ' week ' + x.weeks[i].week);
      assert.equal(cells[4].replace(/<[^>]*>/g, ''), x.weeks[i].result, 'visible text = the data');
      if (x.weeks[i].result === 'W') w++; else if (x.weeks[i].result === 'L') l++;
    });
  }
  assert.ok(w > 0 && l > 0, 'the pinned data has wins and losses');
  assert.equal(w, IDS.reduce((s, k) => s + P0.teams[k].weeks.filter(z => z.result === 'W').length, 0));
});
check('8 crafted: T gets the neutral class fo-res-t, an unexpected value is escaped without a class', () => {
  const rows = rowsOf(regionOf(HK, 'Weekly schedule outcomes'));
  assert.deepEqual(rows.slice(0, 6).map(c => c[4]), ['<span class="fo-res-w">W</span>', '<span class="fo-res-l">L</span>', '<span class="fo-res-t">T</span>', '<span class="fo-res-w">W</span>', '<span class="fo-res-l">L</span>', 'X&lt;']);
});
check('9 bars, pinned data (all 12 teams): each All-play win share cell is an aria-hidden track with a fill of share x 100 percent, before the unchanged percentage text', () => {
  for (const id of IDS) {
    const x = P0.teams[id], rows = rowsOf(regionOf(FK[id], 'Weekly schedule outcomes'));
    rows.forEach((cells, i) => {
      const v = x.weeks[i].allPlayExpectedWin, b = barOf(cells[5]);
      assert.equal(b.text, sharePct(v), id + ' week ' + x.weeks[i].week + ' text unchanged');
      assert.ok(Math.abs(b.w - Math.min(100, Math.max(0, v * 100))) < 1e-9, id + ' week ' + x.weeks[i].week + ' width ' + b.w + ' for share ' + v);
    });
  }
});
check('9 bars, crafted shares 0, 0.5, 1, 1.2, -0.1 and a missing value: fill 0, 50, 100, 100 (clamped), 0 (clamped), 0 percent; the percentage text is unchanged (0.00%, 50.00%, 100.00%, 120.00%, -10.00%, —)', () => {
  const rows = rowsOf(regionOf(HK, 'Weekly schedule outcomes')).slice(0, 6).map(c => barOf(c[5]));
  assert.deepEqual(rows.map(b => b.w), [0, 50, 100, 100, 0, 0]);
  assert.deepEqual(rows.map(b => b.text), ['0.00%', '50.00%', '100.00%', '120.00%', '-10.00%', '—']);
});
check('9 markup (correction N1): the track\'s own inline style makes it a 64px inline-block, so it is a bar in classic.html too (front-office.css and front-office.js only, no hybrid-preview.css); the hybrid CSS no longer needs a rule for it', () => {
  const tm = foSrc.match(/const shareBar=v=>`<span class="fo-track fo-sharebar" aria-hidden="true" style="([^"]*)">/);
  assert.ok(tm, 'the track span carries a style attribute');
  const decl = Object.fromEntries(tm[1].split(';').map(d => d.split(':')));
  assert.equal(decl.display, 'inline-block', 'inline-block from the markup, not from hybrid-preview.css');
  assert.equal(decl.width, '64px');
  assert.equal(decl['vertical-align'], 'middle');
  assert.ok(!/\.fo-sharebar\s*\{/.test(BLK), 'no hybrid-preview.css rule is needed for the track box');
  const fo = read('front-office.css'), classic = read('scripts/fixtures/classic-original.html');   // FFFL-UI10b: the original page's bytes live in the fixture
  assert.ok(fo.includes('.fo-track{height:10px;background:#2b4552;border-radius:4px;overflow:hidden}'), 'the track look is front-office.css');
  assert.ok(fo.includes('.fo-track i{display:block;height:100%;background:#50e5d0;border-radius:4px}'), 'the fill rule is front-office.css');
  assert.ok(classic.includes('front-office.css') && classic.includes('front-office.js') && !classic.includes('hybrid-preview.css'), 'classic.html loads front-office.css and .js but not hybrid-preview.css');
  const cell = rowsOf(regionOf(HK, 'Weekly schedule outcomes'))[1][5];
  assert.ok(cell.startsWith('<span class="fo-track fo-sharebar" aria-hidden="true" style="' + tm[1] + '"><i style="width:50%"></i></span>'), 'the rendered cell has it');
});
check('9 CSS: the track is a fixed 64px inline-block; the fill in px (width percent x 64 / 100) is share x track width within 1px for shares 0, 0.5, 1 and for every share in the pinned data', () => {
  const track = parseFloat(foSrc.match(/fo-sharebar" aria-hidden="true" style="[^"]*?width:(\d+)px/)[1]);
  assert.equal(track, 64);
  for (const [v, px] of [[0, 0], [0.5, 32], [1, 64]]) {
    const row = rowsOf(regionOf(HK, 'Weekly schedule outcomes'))[v === 0 ? 0 : v === 0.5 ? 1 : 2];
    assert.ok(Math.abs(barOf(row[5]).w / 100 * track - px) < 1, 'share ' + v);
  }
  for (const id of IDS) for (const [i, cells] of rowsOf(regionOf(FK[id], 'Weekly schedule outcomes')).entries()) {
    const v = P0.teams[id].weeks[i].allPlayExpectedWin;
    assert.ok(Math.abs(barOf(cells[5]).w / 100 * track - v * track) < 1, id + ' week ' + (i + 1));
  }
  assert.ok(BLK.includes('.fo-table .fo-res-w{color:#75dfce}') && BLK.includes('.fo-table .fo-res-l{color:#ffaba2}') && BLK.includes('.fo-table .fo-res-t{color:var(--muted)}'), 'W teal, L red, T muted (UI8b 4)');
});

// ---------------------------------------------------------------- 10 scatter labels
// expectLabels is written here from the card's rule (the focus team, then the highest and lowest outcome index, then the highest and lowest schedule luck, every team tied at an extreme, deduplicated; right of the dot
// first, then left, else none; box = 6.6 x characters wide, vertical range [labelY-10, labelY+2], inside 0..690 x 0..310, no overlap with a placed box). Teams are taken in the data's key order.
function expectLabels(P, focus) {
  const pts = Object.keys(P.teams)
    .filter(k => Number.isFinite(P.teams[k].assessment?.outcomeIndex) && Number.isFinite(P.teams[k].summary.scheduleLuckWins))
    .map(k => ({ k, oi: P.teams[k].assessment.outcomeIndex, sl: P.teams[k].summary.scheduleLuckWins }));
  const maxLuck = Math.max(1, ...pts.map(p => Math.abs(p.sl))) * 1.2;
  pts.forEach(p => { p.x = 52 + p.oi * 5.8; p.y = 150 - p.sl / maxLuck * 110; });
  const extreme = (key, high) => { const m = pts.reduce((a, p) => high ? Math.max(a, p[key]) : Math.min(a, p[key]), high ? -Infinity : Infinity); return pts.filter(p => p[key] === m).map(p => p.k); };
  const order = [];
  for (const k of [focus, ...extreme('oi', true), ...extreme('oi', false), ...extreme('sl', true), ...extreme('sl', false)]) if (!order.includes(k) && pts.some(p => p.k === k)) order.push(k);
  const placed = [], out = [];
  const hit = (a, b) => a.l < b.r && b.l < a.r && a.t < b.b && b.t < a.b;
  const ok = bx => bx.l >= 0 && bx.r <= 690 && bx.t >= 0 && bx.b <= 310 && !placed.some(o => hit(bx, o));
  for (const k of order) {
    const p = pts.find(z => z.k === k), w = 6.6 * k.length, ly = p.y - 7;
    const right = { l: p.x + 8, r: p.x + 8 + w, t: ly - 10, b: ly + 2 }, left = { l: p.x - 8 - w, r: p.x - 8, t: ly - 10, b: ly + 2 };
    if (ok(right)) { placed.push(right); out.push({ k, x: p.x + 8, y: ly, side: 'right' }); }
    else if (ok(left)) { placed.push(left); out.push({ k, x: p.x - 8, y: ly, side: 'left' }); }
  }
  return { pts, order, out };
}
function parseDots(html) {
  const a = html.indexOf('<svg class="fo-luckplot"'), b = html.indexOf('</svg>', a);
  assert.ok(a >= 0 && b > a, 'the plot is there');
  const svg = html.slice(a, b), out = [];
  for (const m of svg.matchAll(/<g><circle cx="([^"]*)" cy="([^"]*)" r="(\d+)" class="(\w+)"><title>([^<]*)<\/title><\/circle>(?:<text x="([^"]*)" y="([^"]*)"( text-anchor="end")?>([^<]*)<\/text>)?<\/g>/g)) {
    out.push({ cx: +m[1], cy: +m[2], r: +m[3], cls: m[4], title: m[5], label: m[9] === undefined ? null : { x: +m[6], y: +m[7], end: Boolean(m[8]), text: m[9] } });
  }
  assert.equal((svg.match(/<g>/g) || []).length, out.length, 'every <g> of the plot is a dot with a circle, a title and at most one text');
  assert.equal((svg.match(/<circle /g) || []).length, out.length);
  return out;
}
const near = (a, b) => Math.abs(a - b) < 1e-9;
function checkPlot(html, P, focus, wantSides) {      // wantSides: the hand-derived [id, side] list in placing order, or null
  const E = expectLabels(P, focus), dots = parseDots(html);
  assert.equal(dots.length, E.pts.length, 'one dot per plotted team');
  E.pts.forEach((p, i) => {                            // every dot keeps its circle and its full-name title
    const d = dots[i];
    assert.ok(near(d.cx, p.x) && near(d.cy, p.y), p.k + ' circle position');
    assert.equal(d.r, p.k === focus ? 7 : 5, p.k + ' radius');
    assert.equal(d.cls, p.k === focus ? 'focused' : 'dot', p.k + ' class');
    assert.equal(d.title, esc(NAMES[p.k]) + ': ' + n1(p.oi) + ' outcome index, ' + sg2(p.sl) + ' schedule wins', p.k + ' title');
  });
  if (wantSides) assert.deepEqual(E.out.map(o => [o.k, o.side]), wantSides, 'the hand-derived labels and sides');
  const labelled = E.pts.map((p, i) => ({ k: p.k, d: dots[i] })).filter(z => z.d.label);
  assert.deepEqual(labelled.map(z => z.k).sort(), E.out.map(o => o.k).sort(), 'the labelled dots are exactly the rule\'s labels');
  for (const o of E.out) {
    const lab = labelled.find(z => z.k === o.k).d.label;
    assert.equal(lab.text, o.k.toUpperCase(), o.k + ' label text');
    assert.equal(lab.end, o.side === 'left', o.k + ' anchor');
    assert.ok(near(lab.x, o.x) && near(lab.y, o.y), o.k + ' label position');
  }
  const boxes = labelled.map(z => { const l = z.d.label, w = 6.6 * l.text.length; return { k: z.k, l: l.end ? l.x - w : l.x, r: l.end ? l.x : l.x + w, t: l.y - 10, b: l.y + 2 }; });
  boxes.forEach(b => assert.ok(b.l >= 0 && b.r <= 690 && b.t >= 0 && b.b <= 310, b.k + ' box inside the viewBox'));
  boxes.forEach((a, i) => boxes.slice(i + 1).forEach(b => assert.ok(!(a.l < b.r && b.l < a.r && a.t < b.b && b.t < a.b), a.k + ' and ' + b.k + ' boxes overlap')));
  return { E, dots };
}
const mkPlot = rows => {
  assert.deepEqual(Object.keys(rows).sort(), [...IDS].sort(), 'the scenario names every team once');
  const P = clone(P0);
  P.teams = Object.fromEntries(IDS.map(k => [k, P.teams[k]]));     // key order = the league's team order
  for (const k of IDS) {
    const x = P.teams[k];
    x.assessment = { ...(x.assessment || P0.teams[TEAM].assessment), outcomeIndex: rows[k][0] };
    x.summary.scheduleLuckWins = rows[k][1];
  }
  return P;
};
// Hand-derived scenarios. X = 52 + 5.8 x outcome index; Y = 150 - 110 x luck / (1.2 x max(1, largest |luck|)).
const G1 = { wod: [40, 0], ench: [45, 0.5], doug: [50, -0.5], got: [55, 0.8], wow: [60, -0.8], nix: [50, 1], chuba: [90, -0.1], meg: [10, 0.1], dak: [52, 2], hot: [48, -2], rick: [58, 0.3], oj: [42, -0.3] };
const G2 = { wod: [80, 0.6], ench: [80, -0.6], doug: [20, 0.6], got: [20, -0.6], wow: [40, 1.5], nix: [60, 1.5], chuba: [40, -1.5], meg: [60, -1.5], dak: [50, 0], hot: [30, 0.2], rick: [70, -0.2], oj: [50, 0.9] };
const G3 = { nix: [50, 0.2], wow: [51.7, 0.2], got: [50.7, 0.25], meg: [10, -0.5], oj: [30, -0.9], wod: [20, 0.05], ench: [25, 0.15], doug: [35, -0.3], chuba: [40, 0.1], dak: [45, -0.6], hot: [15, -0.1], rick: [48, 0] };
const G4 = { wod: [108, 0], meg: [-5.5, 0.09], dak: [-4.66, 0.1], oj: [60, -0.8], ench: [20, 0.05], doug: [30, -0.2], got: [40, 0.02], wow: [50, -0.1], nix: [70, 0.03], chuba: [80, -0.3], hot: [90, 0.06], rick: [100, -0.05] };
const G5 = { ...G1, hot: [48, null] };
const SCN = [
  { key: 'G1 focus not an extreme; four distinct extremes; all right of the dot', rows: G1, focus: 'nix', sides: [['nix', 'right'], ['chuba', 'right'], ['meg', 'right'], ['dak', 'right'], ['hot', 'right']] },
  { key: 'G2 ties at every extreme, the focus team is also an extreme (deduplicated); ties in the league\'s team order', rows: G2, focus: 'wod', sides: [['wod', 'right'], ['ench', 'right'], ['doug', 'right'], ['got', 'right'], ['wow', 'right'], ['nix', 'right'], ['chuba', 'right'], ['meg', 'right']] },
  { key: 'G3 a right box that overlaps a placed one goes left; a third team whose both boxes overlap gets no label', rows: G3, focus: 'nix', sides: [['nix', 'right'], ['wow', 'left'], ['meg', 'right'], ['oj', 'right']] },
  { key: 'G4 a right box that leaves the viewBox goes left; both boxes unusable (right overlaps, left leaves the viewBox) gives no label', rows: G4, focus: 'wod', sides: [['wod', 'left'], ['meg', 'right'], ['oj', 'right']] },
  { key: 'G5 a team without a finite schedule luck is not plotted (and is no extreme)', rows: G5, focus: 'nix', sides: [['nix', 'right'], ['chuba', 'right'], ['meg', 'right'], ['dak', 'right'], ['wow', 'right']] }
];
const SCH = {};
for (const sc of SCN) { sc.P = mkPlot(sc.rows); SCH[sc.key] = await mkEnv().show('foopportunity', sc.focus, sc.P); }
check('10 pinned data, every team as the focus team: dots keep circle and full-name title; the labelled set, sides and positions equal the rule; no two label boxes overlap and all lie in the viewBox; the focus team is labelled', () => {
  assert.ok(OPP_IDS.length >= 3 && FOCUS.every(k => OPP_IDS.includes(k)), 'the focus teams have the data');
  for (const id of OPP_IDS) {
    const { E } = checkPlot(FP[id], P0, id, null);
    assert.equal(E.order[0], id, 'the focus team is placed first');
    assert.equal(E.out[0].k, id, id + ' is labelled (it is placed first, so only the viewBox could stop it)');
  }
});
check('10 crafted G1: focus, highest and lowest outcome index, highest and lowest schedule luck in this order, all right of the dot; the other 7 dots keep their <g> without text', () => {
  const sc = SCN[0], { dots } = checkPlot(live(SCH[sc.key]), sc.P, sc.focus, sc.sides);
  assert.equal(dots.length, 12);
  assert.equal(dots.filter(d => d.label).length, 5);
  assert.deepEqual(dots.filter(d => d.label).map(d => d.label.text), ['WOD', 'ENCH', 'DOUG', 'GOT', 'WOW', 'NIX', 'CHUBA', 'MEG', 'DAK', 'HOT', 'RICK', 'OJ'].filter(t => ['NIX', 'CHUBA', 'MEG', 'DAK', 'HOT'].includes(t)), 'labels in the league\'s team order of their dots: the id in capitals');
  assert.ok(dots.filter(d => !d.label).every(d => d.cls === 'dot' && d.title.length > 0));
});
check('10 crafted G2: every team tied at an extreme is labelled; the focus team that is also the highest outcome index is labelled once', () => {
  const sc = SCN[1], { dots, E } = checkPlot(live(SCH[sc.key]), sc.P, sc.focus, sc.sides);
  assert.deepEqual(E.order, ['wod', 'ench', 'doug', 'got', 'wow', 'nix', 'chuba', 'meg']);
  assert.equal(dots.filter(d => d.label).length, 8);
  assert.equal((SCH[sc.key].match(/>WOD<\/text>/g) || []).length, 1, 'WOD once');
});
check('10 crafted G3: the right box of WOW overlaps NIX\'s, so WOW goes left of its dot (text-anchor end, x = dot x - 8); GOT\'s right box overlaps and its left box overlaps WOW\'s, so GOT has no label but keeps its circle and title', () => {
  const sc = SCN[2], { E, dots } = checkPlot(live(SCH[sc.key]), sc.P, sc.focus, sc.sides);
  const wow = E.out.find(o => o.k === 'wow'), i = E.pts.findIndex(p => p.k === 'got');
  assert.ok(near(wow.x, 52 + 51.7 * 5.8 - 8) && near(wow.y, 150 - 0.2 / 1.2 * 110 - 7), 'hand-computed anchor x 343.86, y 124.67');
  assert.ok(SCH[sc.key].includes(`<text x="${52 + 51.7 * 5.8 - 8}" y="${150 - 0.2 / 1.2 * 110 - 7}" text-anchor="end">WOW</text>`), 'the left label is written with text-anchor end');
  assert.equal(dots[i].label, null);
  assert.ok(!SCH[sc.key].includes('>GOT</text>'));
  assert.ok(dots[i].title.startsWith(esc(NAMES.got) + ': 50.7 outcome index, +0.25'), 'GOT keeps its title');
  assert.equal(dots.filter(d => d.label).length, 4);
});
check('10 crafted G4: WOD (right box would end at 706 > 690) goes left, anchor end at 670.4; DAK is omitted (right overlaps MEG, left starts below 0); MEG and OJ are labelled', () => {
  const sc = SCN[3], { E, dots } = checkPlot(live(SCH[sc.key]), sc.P, sc.focus, sc.sides);
  const wod = E.out.find(o => o.k === 'wod');
  assert.ok(near(wod.x, 52 + 108 * 5.8 - 8) && Math.abs(wod.x - 670.4) < 1e-6 && near(wod.y, 143));
  assert.equal(dots[E.pts.findIndex(p => p.k === 'dak')].label, null);
  assert.ok(!SCH[sc.key].includes('>DAK</text>'));
  assert.equal(dots.filter(d => d.label).length, 3);
});
check('10 crafted G5: a team with a null schedule luck has no dot, no title and no label, and does not decide the lowest-luck extreme', () => {
  const sc = SCN[4], { dots } = checkPlot(live(SCH[sc.key]), sc.P, sc.focus, sc.sides);
  assert.equal(dots.length, 11);
  assert.ok(!SCH[sc.key].includes(esc(NAMES.hot) + ':') && !SCH[sc.key].includes('>HOT</text>'));
});
check('10 label markup: a label is <text x y>ID</text> (no anchor) on the right and gains text-anchor="end" on the left; the label text is the id in capitals; the old per-team label for all 12 teams is gone', () => {
  const g1 = SCH[SCN[0].key];
  assert.equal((g1.match(/<\/circle><text /g) || []).length, 5, 'only 5 of the 12 dots have a text');
  assert.ok(/<text x="[^"]+" y="[^"]+">NIX<\/text>/.test(g1));
  assert.ok(!/text-anchor="start"/.test(g1));
  assert.ok(!foSrc.includes('${esc(tid.toUpperCase())}</text></g>`).join'), 'the unconditional label template is gone');
});

// ---------------------------------------------------------------- 11 plot row
check('11 markup: the svg and the team table are the two children of one div.fo-plotrow inside the panel; the table keeps its region label and all rows, sorted by outcome index (highest first)', () => {
  assert.ok(OPP_IDS.length >= 3 && FOCUS.every(k => OPP_IDS.includes(k)));
  for (const id of OPP_IDS) {
    const sec = sectionOf(FP[id], 'Outcome vs. schedule luck'), reg = regionOf(FP[id], 'Outcome vs. schedule luck');
    assert.equal((sec.match(/<div class="fo-plotrow">/g) || []).length, 1, id);
    assert.equal((sec.match(/<svg /g) || []).length, 1);
    assert.ok(sec.includes('<div class="fo-plotrow"><svg class="fo-luckplot" viewBox="0 0 690 310" role="img" aria-label="Draft and lineup outcome index versus schedule luck">'), id + ' the row starts with the svg');
    assert.ok(sec.includes('</svg>' + reg + '</div></section>'), id + ' the region follows the svg and closes the row, then the panel ends');
    assert.deepEqual(headsOf(reg).map(h => h.text), ['Team', 'Outcome index', 'Schedule luck']);
    const pts = IDS.filter(k => Number.isFinite(P0.teams[k].assessment?.outcomeIndex) && Number.isFinite(P0.teams[k].summary.scheduleLuckWins));
    const rows = rowsOf(reg);
    assert.equal(rows.length, pts.length);
    assert.deepEqual(rows.map(c => c[1]), pts.map(k => P0.teams[k].assessment.outcomeIndex).sort((a, b) => b - a).map(n1), id + ' sorted by outcome index');
    assert.deepEqual(rows.map(c => c[0].match(/data-fo-team="([^"]*)"/)[1]).sort(), [...pts].sort(), 'the same teams');
  }
});
check('11 CSS: from 1100px a grid of about 60% / 40% (3fr / 2fr), items at the start, the plot\'s cap lifted (max-width none, full width, no auto margin) and the region\'s top margin zero; none of it applies below 1100px', () => {
  const media = braceBlock(BLK, '@media (min-width:1100px)');
  assert.ok(media.includes('.fo-plotrow{display:grid;grid-template-columns:minmax(0,3fr) minmax(0,2fr);'));
  assert.ok(/\.fo-plotrow\{[^}]*align-items:start/.test(media), 'align-items start');
  assert.ok(/\.fo-plotrow\{[^}]*column-gap:16px/.test(media), 'a gap');
  assert.ok(media.includes('.fo-plotrow .fo-luckplot{max-width:none;width:100%;margin:0;grid-column:1;grid-row:2}'), 'the plot: first column, row 2');
  assert.ok(media.includes('.fo-plotrow>.fo-scroll{grid-column:2;grid-row:2;margin-top:0}'), 'the region: second column, row 2, top margin zero');
  assert.ok(media.includes('.fo-plotrow>:not(.fo-luckplot):not(.fo-scroll){grid-column:2;grid-row:1}'), 'the toolbar the table helper adds above the region (the one child that is neither the plot nor the region; correction round 3: no tx- family class name in this block) sits alone in the table column, row 1');
  assert.ok(media.includes('grid-template-rows:auto auto;'), 'two rows: the toolbar row (0px high when the toolbar is hidden) and the content row');
  assert.ok(!media.includes('.fo-plotrow>:not(.fo-luckplot){'), 'the old catch-all (every child but the plot) that left the toolbar and the region in the same row as the plot is gone');
  assert.equal((BLK.match(/\.fo-plotrow/g) || []).length, (media.match(/\.fo-plotrow/g) || []).length, 'every .fo-plotrow rule is inside the min-width:1100px block');
  const fo = read('front-office.css');
  assert.ok(fo.includes('.fo-luckplot{display:block;width:100%;max-width:750px;margin:0 auto;overflow:visible}'), 'the 750px cap (front-office.css:5) is a one-class rule, so .fo-plotrow .fo-luckplot wins by specificity');
  assert.ok(fo.includes('.fo-luckplot {width:100%;max-width:690px;height:auto}'), 'the 690px cap (front-office.css:101) is a one-class rule');
  assert.ok(!fo.includes('fo-plotrow') && !read('scripts/fixtures/classic-original.html').includes('fo-plotrow'), 'the frozen files know nothing of the row');
});
check('11 regression (correction D1): the plot\'s first grid row equals the region\'s row, and the toolbar the table helper inserts before the region has the row above, so with a visible .tx-bar (about 40px) or a hidden one (display:none, no item) the svg top = the region top. Structure only: the browser measurement (N6 P4, tops within 2px at 1440x900) stays with the operator', () => {
  const media = braceBlock(BLK, '@media (min-width:1100px)');
  const rule = sel => {
    const m = media.match(new RegExp('(?:^|\\n)' + sel.replace(/[.()]/g, '\\$&') + '\\{([^}]*)\\}'));
    assert.ok(m, 'rule ' + sel);
    return Object.fromEntries(m[1].split(';').filter(Boolean).map(d => d.split(':')));
  };
  const plot = rule('.fo-plotrow .fo-luckplot'), bar = rule('.fo-plotrow>:not(.fo-luckplot):not(.fo-scroll)'), region = rule('.fo-plotrow>.fo-scroll'), grid = rule('.fo-plotrow');
  for (const r of [plot, bar, region]) assert.ok(/^\d+$/.test(r['grid-row']), 'one explicit row, no span: ' + r['grid-row']);
  assert.equal(plot['grid-row'], region['grid-row'], 'svg first row = region row');
  assert.ok(+bar['grid-row'] < +region['grid-row'], 'the toolbar row is above the region row');
  assert.equal(plot['grid-column'], '1');
  assert.equal(bar['grid-column'], '2');
  assert.equal(region['grid-column'], '2');
  assert.equal((media.match(/grid-row:/g) || []).length, 3, 'no other rule places a row');
  assert.equal(grid['grid-template-rows'].split(' ').length, Math.max(+bar['grid-row'], +region['grid-row'], +plot['grid-row']), 'one explicit track per used row');
  assert.equal(grid['row-gap'], '0', 'no gap between the toolbar row and the content row');
  // the row model: row 1 is as high as the toolbar (0 when hidden), row 2 starts right under it
  for (const barHeight of [0, 40]) {
    const top = r => (+r['grid-row'] === 1 ? 0 : barHeight);
    assert.equal(top(plot), top(region), 'toolbar height ' + barHeight);
    assert.equal(top(bar), 0);
  }
  assert.ok(/^\.tx-bar\[hidden\]\{display:none\}$/m.test(css), 'a hidden toolbar is display:none (hybrid-preview.css), so it takes no grid row height');
});
check('11 regression (correction round 3): no tx- family class is named after the FFFL-04b heading, comments included (replica of test-ui-phase4a.mjs:1047: lastIndexOf(\'.\' + name) < indexOf(\'FFFL-04b\') for each of the eight names), and the FFFL-UI7c block names none of them', () => {
  const i04b = css.indexOf('FFFL-04b');
  assert.ok(i04b > 0 && i04b < css.indexOf('/* ===== FFFL-UI7c'), 'the FFFL-04b heading is before the FFFL-UI7c block');
  for (const c of ['tx-sort', 'tx-bar', 'tx-reset', 'tx-reset-all', 'tx-all-bar', 'tx-sorted', 'tx-long', 'tx-focus']) {
    assert.ok(css.lastIndexOf('.' + c) < i04b, c + ' before the scoped blocks');
    assert.ok(!BLK.includes('.' + c), c + ' is not named in the FFFL-UI7c block');
  }
});

// ---------------------------------------------------------------- 12 "Unknown" as a note
const UNKNOWN_NOTE = '<p class="fo-note fo-unknown">Unknown: historical waiver priority and failed waiver claims (not returned by ESPN).</p>';
check('12 Waiver opportunity evidence: only the two other KPIs remain, the muted note follows the KPI grid, the evidence text is kept; no .fo-kpi strong reads Unknown anywhere in the view (every team)', () => {
  for (const id of OPP_IDS) {
    const a = P0.teams[id].assessment, sec = sectionOf(FP[id], 'Waiver opportunity evidence');
    const grid = '<div class="fo-kpis">' + kpiH(String(a.otherTeamWaiverAcquisitions), 'Other-team waiver acquisitions') + kpiH(String(a.priorSnapshotUnownedWaiverAcquisitions), 'Unowned in prior snapshot') + '</div>';
    assert.ok(sec.includes(grid + UNKNOWN_NOTE + '<div class="fo-evidence"><p>Players absent from the prior league roster snapshot'), id + ' grid, note, evidence in this order');
    assert.ok(sec.includes('No penalty is assigned for an unverified missed claim.</p><p>Current waiver settings are known; historical queue order and unsuccessful submissions were not recovered. Historical projections also lack verified pregame timestamps.</p></div>'));
    assert.equal((sec.match(/class="fo-kpi"/g) || []).length, 2);
    assert.ok(!sec.includes('<span>Historical waiver priority</span>') && !sec.includes('<span>Failed waiver claims</span>'));
    const strongs = [...FP[id].matchAll(/<div class="fo-kpi"><strong>([^<]*)<\/strong>/g)].map(m => m[1]);
    assert.ok(strongs.length > 4, 'the page still has its KPIs');
    assert.ok(!strongs.includes('Unknown'), id + ' no KPI reads Unknown');
    assert.equal((FP[id].match(/class="fo-note fo-unknown"/g) || []).length, 1, 'the note is there once');
  }
  assert.ok(!foSrc.includes("kpi('Unknown'"), 'no Unknown KPI in the source');
});
check('12 CSS: the note is muted (#b5c8d1) with its own margins', () => {
  assert.ok(BLK.includes('.fo-note.fo-unknown{margin:6px 0 10px;color:#b5c8d1}'));
});

// ---------------------------------------------------------------- 13 League awards
const CAT = { 'Draft Day Genius': 'Draft', 'Diamond Miner': 'Draft', 'Keeper of Kings': 'Keepers', 'Wizard of Waivers': 'Waivers & free agency', 'Free Agency Specialist': 'Waivers & free agency', 'Bargain Hunter': 'Waivers & free agency', 'Sunday Surgeon': 'Lineups', 'Benchwarmer Bandit': 'Lineups', 'Biggest Hindsight Opportunity': 'Lineups', 'Clutch Commander': 'Close games', 'Golden Horseshoe': 'Schedule luck', 'Murphy’s Manager': 'Schedule luck', 'Roster Revolving Door': 'Roster moves', 'The One That Got Away': 'Roster moves', 'Trade Master': 'Trades' };
const ALL15 = ['Draft Day Genius', 'Wizard of Waivers', 'Free Agency Specialist', 'Sunday Surgeon', 'Golden Horseshoe', 'Murphy’s Manager', 'Benchwarmer Bandit', 'Biggest Hindsight Opportunity', 'Keeper of Kings', 'Roster Revolving Door', 'Diamond Miner', 'The One That Got Away', 'Clutch Commander', 'Bargain Hunter', 'Trade Master'];
const awardsOf = html => {
  live(html);
  const cards = [...html.matchAll(/<article class="fo-award"><div class="fo-award-no">([^<]*)<\/div><h3>([^<]*)<\/h3>/g)].map(m => ({ no: m[1], title: m[2] }));
  assert.equal(cards.length, (html.match(/<article class="fo-award">/g) || []).length, 'every award card has the eyebrow and the title in this form');
  return cards;
};
const PA = clone(P0);
IDS.forEach((k, i) => {
  const x = PA.teams[k];
  x.assessment = { ...(x.assessment || P0.teams[TEAM].assessment), criticalGames: 5, criticalEfficiency: 70 + i, lateRoundDelta: i, largestFullWindowDropGap: 1 + i, acquisitionPointsPerStint: 2 + i };
  Object.assign(x.summary, { draftRoundPeerMeanDelta: i, lineupEfficiencyPct: 80 + i, scheduleLuckWins: i - 5.5, recoverablePoints: 10 + i, hindsightReversibleLosses: i, keepers: 1, observedDepartures: i });
  x.summary.pointsBySource = { ...x.summary.pointsBySource, waiver: i + 1, free_agent: i + 2, keeper: i + 3 };
  x.trades = k === TEAM ? [{ fromWeek: 2, throughWeek: 5, observedProductionGap: 7.5, received: ['A'], surrendered: ['B'] }] : [];
});
const HAW = await mkEnv().show('foawards', TEAM, PA);
check('13 pinned data: every award card shows its category in the eyebrow (same element and class fo-award-no), no number and no LEAGUE AWARD', () => {
  const cards = awardsOf(FAW);
  assert.ok(cards.length >= 10, 'the pinned data shows at least the ten base awards');
  for (const c of cards) {
    assert.ok(Object.keys(CAT).includes(c.title), 'a known award: ' + c.title);
    assert.equal(c.no, esc(CAT[c.title]), c.title);
    assert.ok(!/^\d/.test(c.no), 'no NN prefix');
  }
  assert.ok(!FAW.includes('LEAGUE AWARD') && !FAW.includes(' / LEAGUE'));
});
check('13 crafted data with all 15 awards: the titles in the code\'s order, each with its category (Draft x2, Keepers, Waivers & free agency x3 escaped, Lineups x3, Close games, Schedule luck x2, Roster moves x2, Trades)', () => {
  const cards = awardsOf(HAW);
  assert.deepEqual(cards.map(c => c.title), ALL15.map(esc));
  assert.deepEqual(cards.map(c => c.no), ALL15.map(t => esc(CAT[t])));
  assert.equal(cards.filter(c => c.no === 'Waivers &amp; free agency').length, 3, 'the ampersand is escaped');
  const count = cat => cards.filter(c => c.no === esc(cat)).length;
  assert.deepEqual(['Draft', 'Keepers', 'Waivers & free agency', 'Lineups', 'Close games', 'Schedule luck', 'Roster moves', 'Trades'].map(count), [2, 1, 3, 3, 1, 2, 2, 1]);
  assert.ok(!HAW.includes('LEAGUE AWARD'));
});
check('13 no LEAGUE AWARD anywhere: not in front-office.js and not in any rendered view (Report card, Draft, Moves, Lineups, Schedule luck, Skill & opportunity, Awards)', () => {
  assert.ok(!foSrc.includes('LEAGUE AWARD'));
  const views = [...Object.values(FO), ...Object.values(FD), ...Object.values(FM), ...Object.values(FL), ...Object.values(FK), ...Object.values(FP), FAW, HAW];
  assert.equal(views.length, 12 + 3 + 12 + 12 + 12 + 12 + 2);
  for (const h of views) assert.ok(!h.includes('LEAGUE AWARD'));
});
check('13 CSS: the eyebrow keeps its element and class (fo-award-no is still the only eyebrow class; this task adds no rule for it)', () => {
  assert.ok(FAW.includes('<div class="fo-award-no">'));
  assert.ok(!BLK.includes('.fo-award-no{'));
});

// ---------------------------------------------------------------- the CSS block now holds designs 7-13
check('CSS: the FFFL-UI7c block holds the rules of designs 8, 11 and 12 (design 9\'s track box is in the markup) and no longer carries the step marker', () => {
  assert.ok(!BLK.includes('step 2b'), 'the 2a marker line is gone');
  assert.equal(css.split('/* ===== FFFL-UI7c · Front Office (designs 1–13) ===== */').length, 2, 'still one block');
  for (const s of ['.fo-table .fo-res-w{', '.fo-table .fo-res-l{', '@media (min-width:1100px){', '.fo-note.fo-unknown{']) assert.ok(BLK.includes(s), s);
  assert.ok(css.endsWith('\n'), 'the file ends with a newline');
});

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
