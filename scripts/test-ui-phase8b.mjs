// FFFL-UI8b host test: UI handoff Phase 8, part b (visual rules in the hybrid: designs 1 to 4), checked in the stylesheet text and the JS source text.
//   1 solid gold (design 1): the only selectors with a solid gold-family background are the main action and the three listed non-buttons; Home renders
//     'button primary' exactly once (the hero; FFFL-UI10b removed the no-data card's primary link); the selected states use the gold tint, gold text and gold border;
//   2 column headers (design 2): one rule for every thead th, with exactly the six declarations; no other rule of the block sets case, spacing or size on a th;
//   3 team names (design 3): .ds-team, the focus look, the underline on hover and keyboard focus, the Front Office rules, the JS hooks and the focus calls;
//   4 results (design 4): .ds-win, .ds-loss, .ds-tie, If WIN and If LOSS, the muted tie, winner and loser rules, the streak hook;
//   5 the FFFL-UI8b block: one heading, after the Front Office block, with no .tx-, .tabbar or .sheet selector and none of the older task tags (colour literals are the 8a test's: this file reads the resolved stylesheet).
//   Correction round (attempt 2): D1 pinned Team header size below 900px, D2 the Managers card title (h3.ds-team) weight.
// The stylesheet is read once, through the token resolver, so every var(--ds-...) is its value. This test has no browser: computed styles are the operator's (N5, N6).
// Run from app/:  node scripts/test-ui-phase8b.mjs
// Node built-ins only (plus ./css-tokens.mjs). One PASS line per check; exit code 1 on any failure.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { resolveTokens } from './css-tokens.mjs';

const app = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = f => fs.readFileSync(path.join(app, f), 'utf8');
const sha256 = s => crypto.createHash('sha256').update(s, 'utf8').digest('hex');
const count = (s, sub) => s.split(sub).length - 1;
// check() prints only the first line of a failure message, so messages are one line and carry the actual value: show() is JSON on one line, cut at n characters.
const show = (v, n = 400) => { const s = String(JSON.stringify(v)); return s.length > n ? s.slice(0, n) + '...' : s; };
const eq = (actual, expected, what) => assert.equal(actual, expected, what + ': got ' + show(actual) + ', expected ' + show(expected));
const same = (actual, expected, what) => assert.deepEqual(actual, expected, what + ': got ' + show(actual) + ', expected ' + show(expected));

let failed = 0, passed = 0;
function check(name, fn) {
  try { fn(); passed++; console.log('PASS ' + name); }
  catch (e) { failed++; console.log('FAIL ' + name + ': ' + (e && e.message ? e.message.split('\n')[0] : e)); }
}

const css = resolveTokens(read('hybrid-preview.css'));
const HEAD_8B = '/* ===== FFFL-UI8b · visual rules ===== */';
const HEAD_7C = '/* ===== FFFL-UI7c · Front Office';

// ---------------------------------------------------------------- a small rule parser (comments stripped, @media blocks walked, comma lists split)
const stripComments = s => s.replace(/\/\*[\s\S]*?\*\//g, '');
const norm = s => String(s).replace(/\s+/g, ' ').trim();
const compact = v => String(v).replace(/\s+/g, '').toLowerCase();

function splitTop(s, sep) {   // split at sep, outside (), [] and quotes
  const out = [];
  let depth = 0, quote = '', cur = '';
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quote) {
      cur += c;
      if (c === '\\') { i++; cur += s[i] || ''; }
      else if (c === quote) quote = '';
      continue;
    }
    if (c === '"' || c === "'") { quote = c; cur += c; continue; }
    if (c === '(' || c === '[') depth++;
    else if (c === ')' || c === ']') depth--;
    if (c === sep && depth <= 0) { out.push(cur); cur = ''; continue; }
    cur += c;
  }
  out.push(cur);
  return out;
}
function parseDecls(body) {
  const out = [];
  for (const part of splitTop(body, ';')) {
    const k = part.indexOf(':');
    if (k < 0) continue;
    const prop = part.slice(0, k).trim().toLowerCase();
    let value = part.slice(k + 1).trim(), important = false;
    const m = /\s*!\s*important\s*$/i.exec(value);
    if (m) { important = true; value = value.slice(0, m.index).trim(); }
    if (prop) out.push({ prop, value, important });
  }
  return out;
}
function parseRules(text) {
  const src = stripComments(text);
  const out = [];
  const walk = (from, to, media) => {
    let pos = from;
    while (pos < to) {
      const open = src.indexOf('{', pos);
      if (open < 0 || open >= to) break;
      let depth = 1, j = open + 1;
      while (j < to && depth > 0) { if (src[j] === '{') depth++; else if (src[j] === '}') depth--; j++; }
      const innerEnd = depth === 0 ? j - 1 : j;
      const prelude = src.slice(pos, open).split(';').pop().trim();
      if (prelude.startsWith('@')) { if (/^@(?:media|supports|layer)\b/i.test(prelude)) walk(open + 1, innerEnd, norm(prelude)); }
      else out.push({ selectors: splitTop(prelude, ',').map(norm).filter(Boolean), body: src.slice(open + 1, innerEnd), media });
      pos = j;
    }
  };
  walk(0, src.length, '');
  return out.map(r => Object.assign({}, r, { decls: parseDecls(r.body) }));
}

const rules = parseRules(css);
const blockAt = css.indexOf(HEAD_8B);
const block = blockAt >= 0 ? css.slice(blockAt) : '';
const blockRules = parseRules(block);

const hasSel = (r, sel) => r.selectors.includes(norm(sel));
// the last declaration of prop among the rules that carry the selector (an exact selector of a comma list), or null
function last(list, sel, prop) {
  let found = null;
  for (const r of list) if (hasSel(r, sel)) for (const d of r.decls) if (d.prop === prop) found = d;
  return found;
}
const val = d => d ? compact(d.value) + (d.important ? '!important' : '') : null;
const prop = (sel, p, list = rules) => val(last(list, sel, p));
const lineWith = (src, text) => src.split('\n').filter(l => l.includes(text));

// ---------------------------------------------------------------- the solid gold family
// From the token block of the stylesheet: every colour whose token name has "gold" except the two tints (a14, a16): --ds-color-gold, -grad-gold, -grad-pale-gold, -line-pale-gold,
// -outline-pale-gold, -stroke-light-gold, -text-pale-gold, -line-gold-a63 and -line-gold-a66 (alpha .63 and .66, not below .5), plus the role variable --gold itself.
const GOLD_HEX = ['#f4cc68', '#f4cd72', '#edbd50', '#ffe7a0', '#ffe29a', '#ffe6a3', '#ffdf9c', '#786c47a0', '#8f7949a8'];
const GOLD_HEX_RE = new RegExp('(?:' + GOLD_HEX.join('|') + ')(?![0-9a-f])', 'i');
const GOLD_RGBA_RE = /rgba?\(\s*244\s*,\s*204\s*,\s*104\s*(?:,\s*(\.?\d+\.?\d*)\s*)?\)/gi;
function goldValue(v) {
  if (/color-mix\(/i.test(v)) return false;   // the tints that mix gold into the panel colour are not solid gold
  if (GOLD_HEX_RE.test(v) || /var\(--gold[a-z0-9-]*\)/i.test(v)) return true;
  for (const m of v.matchAll(GOLD_RGBA_RE)) if (m[1] === undefined || Number(m[1]) >= 0.5) return true;
  return false;
}
const BG_PROP = /^background(?:-color|-image)?$/;
const A14 = 'rgba(244,204,104,.14)';

// ================================================================ the helpers on crafted input
check('the rule parser handles comments, comma lists, @media blocks, !important and parentheses; the gold test sorts crafted values', () => {
  const t = '/* a{color:red} */.a,.b >.c{color:#fff;background:linear-gradient(1deg,#000,#111)}@media (min-width:10px){.d:where(#x, .y){font-weight:700!important;x:url(data:a;b)}}.e{}';
  const rs = parseRules(t);
  same(rs.map(r => r.selectors), [['.a', '.b >.c'], ['.d:where(#x, .y)'], ['.e']], 'selector lists of the crafted text');
  same(rs.map(r => r.media), ['', '@media (min-width:10px)', ''], 'media of each crafted rule');
  same(rs[0].decls, [{ prop: 'color', value: '#fff', important: false }, { prop: 'background', value: 'linear-gradient(1deg,#000,#111)', important: false }], 'declarations of the first crafted rule');
  same(rs[1].decls, [{ prop: 'font-weight', value: '700', important: true }, { prop: 'x', value: 'url(data:a;b)', important: false }], 'declarations of the media rule');
  same(rs[2].decls, [], 'declarations of the empty rule');
  const gold = ['var(--gold)', 'linear-gradient(112deg,#ffe7a0,#edbd50)', '#F4CC68', 'rgba(244,204,104,.6)', 'rgba(244,204,104)'];
  const plain = [A14, 'rgba(244,204,104,.16)', 'color-mix(in srgb,var(--gold) 14%,#000)', 'var(--panel)', '#18333f', 'var(--teal)'];
  same(gold.map(goldValue), gold.map(() => true), 'crafted gold values: goldValue');
  same(plain.map(goldValue), plain.map(() => false), 'crafted non-gold values: goldValue');
  same(splitTop('a(b,c),d[e,f],g', ','), ['a(b,c)', 'd[e,f]', 'g'], 'splitTop on commas inside brackets');
});
check('the stylesheet parses into rules and has the FFFL-UI8b block', () => {
  assert.ok(rules.length > 100,'rules parsed from the stylesheet: ' + rules.length + ' (sha256 of the resolved text ' + sha256(css) + ')');
  assert.ok(blockAt > 0, 'the FFFL-UI8b heading is in the stylesheet: found at ' + blockAt);
  assert.ok(blockRules.length >= 8, 'rules parsed from the FFFL-UI8b block: ' + blockRules.length);
});

// ================================================================ 1 solid gold (design 1)
check('design 1: the only selectors with a solid gold-family background are the main action and the three listed non-buttons', () => {
  const found = [...new Set(rules.filter(r => r.decls.some(d => BG_PROP.test(d.prop) && goldValue(d.value))).flatMap(r => r.selectors))].sort();
  same(found, ['.button.primary', '.pv-bar .pv-seg-b', '.skip', '.team-dot'],
    'selectors with a solid gold background (gold family ' + GOLD_HEX.join(' ') + ', var(--gold), rgba(244,204,104) with alpha .5 or more)');
});
check('design 1: .button.primary keeps the gold gradient; .skip, the chart segment and the team dot keep var(--gold)', () => {
  const g = prop('.button.primary', 'background');
  assert.ok(g && g.includes('#ffe7a0') && g.includes('#edbd50'), '.button.primary background: got ' + show(g));
  for (const s of ['.skip', '.pv-bar .pv-seg-b', '.team-dot']) eq(prop(s, 'background'), 'var(--gold)', s + ' background');
});
check("design 1: Home sets 'button primary' exactly once: the hero (FFFL-UI10b: the no-data card's Open the original app action is gone, its Data & Settings action stays plain)", () => {
  const src = read('hybrid-preview.js');
  eq(count(src, 'button primary'), 1, "occurrences of the text button primary in hybrid-preview.js");
  eq(count(src, "'button primary'"), 1, "occurrences of 'button primary' with its quotes");
  const hero = src.slice(src.indexOf('function hero('), src.indexOf('function later('));
  assert.ok(hero.length > 50 && hero.length < 2000, 'the hero() slice has a sensible length: ' + hero.length);
  eq(count(hero, "'button primary'"), 1, "'button primary' inside hero()");
  eq(lineWith(src, "a('Open the original app'").length, 0, 'lines with the removed no-data link a(Open the original app)');
  const nodata = lineWith(src, "el('h2', 'ribbon', 'Nothing to show yet')");
  eq(nodata.length, 1, 'lines with the no-data card');
  assert.ok(nodata[0].includes("actions(a('Data & Settings', L.data, 'button'))") && !nodata[0].includes('primary'), 'the no-data card keeps one plain Data & Settings action: ' + show(nodata[0].trim()));
});
check("design 1: the Front Office card (Report card), Rooting guide and every linkCard link are plain 'button'", () => {
  const src = read('hybrid-preview.js');
  assert.ok(src.includes("a('Report card', L.office, 'button')"), "the Front Office card link a('Report card', L.office, 'button') is missing");
  assert.ok(src.includes("a('Rooting guide', L.rooting, 'button')"), "the link a('Rooting guide', L.rooting, 'button') is missing");
  const lc = lineWith(src, 'function linkCard(');
  eq(lc.length, 1, 'lines that define linkCard');
  assert.ok(lc[0].includes("a(l[0], l[1], 'button')") && !lc[0].includes('primary'), 'linkCard builds every link with the plain class: ' + show(lc[0].trim()));
  eq(count(src, "'Report card', L.office, 'button primary'"), 0, "Report card links with 'button primary'");
  eq(count(src, "'Rooting guide', L.rooting, 'button primary'"), 0, "Rooting guide links with 'button primary'");
});
check('design 1: the .ribbon card tag is the gold tint (a14) with gold text; no gradient', () => {
  eq(prop('.ribbon', 'background'), A14, '.ribbon background');
  eq(prop('.ribbon', 'color'), 'var(--gold)', '.ribbon colour');
});
check('design 1: Trends range buttons and Follow live, the What-If week switch, watch weeks and #simLocked pressed: a14 tint, gold text, gold border', () => {
  const sels = [':where(#trends-view) .primary', '#ported-page .wi-weekswitch button.active', '#ported-page .wi-watchweeks button.active', '#ported-page #simLocked[aria-pressed=true]'];
  for (const s of sels) {
    eq(prop(s, 'background'), A14, s + ' background');
    eq(prop(s, 'color'), 'var(--gold)', s + ' colour');
    eq(prop(s, 'border-color'), 'var(--gold)', s + ' border-color');
  }
});
check('design 1: .wi-pick.chosen (and its small) is the a14 tint with gold text and gold border; #updates .primary is the plain button look', () => {
  eq(prop('.wi-pick.chosen', 'background'), A14, '.wi-pick.chosen background');
  eq(prop('.wi-pick.chosen', 'color'), 'var(--gold)', '.wi-pick.chosen colour');
  eq(prop('.wi-pick.chosen', 'border-color'), 'var(--gold)', '.wi-pick.chosen border-color');
  eq(prop('.wi-pick.chosen small', 'color'), 'var(--gold)', '.wi-pick.chosen small colour');
  eq(prop('#updates .primary', 'background'), null, '#updates .primary background (none: plain button look)');
  eq(prop('#updates .primary', 'font-weight'), 'inherit', '#updates .primary font-weight');
});

// ================================================================ 2 column headers (design 2)
const THEAD_TH = /(?:^|\s)thead th$/;
const TH_SEL = /(?:^|[\s>+~(,])th(?![\w-])/;
check('design 2: the FFFL-UI8b block holds one rule for every thead th, with exactly font-size 12px, weight 700, no case change, normal spacing, #d9e9ed on #18333f', () => {
  const heads = blockRules.filter(r => r.selectors.length > 0 && r.selectors.every(s => THEAD_TH.test(s)));
  eq(heads.length, 1, 'rules in the block whose selectors are all thead th selectors (' + show(heads.map(r => r.selectors)) + ')');
  const r = heads[0];
  same([...r.selectors].sort(), ['.fo-table thead th', '.simple-table thead th', '.view table thead th'], 'selectors of the column-header rule');
  eq(r.decls.length, 6, 'declarations of the column-header rule: ' + show(r.decls.map(d => d.prop)));
  same(Object.fromEntries(r.decls.map(d => [d.prop, compact(d.value)])),
    { 'font-size': '12px', 'font-weight': '700', 'text-transform': 'none', 'letter-spacing': 'normal', color: '#d9e9ed', background: '#18333f' }, 'declarations of the column-header rule');
  same(r.decls.filter(d => d.important).map(d => d.prop), [], 'declarations with the important flag');
});
check('design 2: no other rule of the block sets text-transform, letter-spacing or font-size on a th', () => {
  const thRules = blockRules.filter(r => r.selectors.some(s => TH_SEL.test(s)));
  const others = thRules.filter(r => !r.selectors.every(s => THEAD_TH.test(s)));
  const bad = others.filter(r => r.decls.some(d => ['text-transform', 'letter-spacing', 'font-size'].includes(d.prop)));
  same(bad.map(r => r.selectors), [], 'other block rules on th that set case, spacing or size (th rules in the block: ' + show(thRules.map(r => r.selectors)) + ')');
});
check('design 2: the pinned header cells (first column, thead) carry the header background #18333f', () => {
  eq(prop('.fo-scroll.tx-can thead .tx-pin', 'background'), '#18333f', '.fo-scroll.tx-can thead .tx-pin background');
  eq(prop('.odds-heat-scroll.tx-can thead .tx-pin', 'background'), '#18333f', '.odds-heat-scroll.tx-can thead .tx-pin background');
  eq(prop('.odds-heat thead th:first-child', 'background'), '#18333f', '.odds-heat thead th:first-child background');
  eq(prop('.tx-can thead .tx-pin', 'background'), 'var(--tx-bg-head,#18333f)', '.tx-can thead .tx-pin background');
});
// A focused text check (no browser): the specificity is counted as [ids, classes and attributes, elements]; pseudo-classes are not counted, and none of the selectors below has one.
const specOf = s => [(s.match(/#[\w-]+/g) || []).length, (s.match(/\.[\w-]+|\[[^\]]*\]/g) || []).length, (s.match(/(?:^|[\s>+~])[a-z][\w-]*/gi) || []).length];
const specCmp = (a, b) => { for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] - b[i]; return 0; };
check('design 2 (D1): below 900px no rule that can match a pinned thead th inside .tx-scroll sets a font size other than 12px: the 13px body rule is out-ranked by a later thead rule with 12px', () => {
  const phone = rules.map((r, i) => Object.assign({ at: i }, r)).filter(r => r.media.includes('max-width:899px'));
  const sized = phone.filter(r => r.decls.some(d => d.prop === 'font-size') && r.selectors.some(s => /\.tx-scroll|\.tx-pin/.test(s)));
  const HEAD_SEL = '.tx-scroll thead .tx-pin-team', BODY_SEL = '.tx-scroll .tx-pin-team';
  assert.ok(sized.length >= 2, 'rules in the max-width:899px queries that set font-size and name .tx-scroll or .tx-pin: got ' + sized.length + ' ' + show(sized.map(r => r.selectors)));
  const heads = sized.filter(r => hasSel(r, HEAD_SEL));
  eq(heads.length, 1, 'phone rules with the selector ' + HEAD_SEL);
  eq(prop(HEAD_SEL, 'font-size', phone), '12px', HEAD_SEL + ' font-size');
  eq(prop(BODY_SEL, 'font-size', phone), '13px', BODY_SEL + ' font-size (the body cells keep the older rule byte for byte)');
  for (const r of sized) for (const s of r.selectors) {
    if (/\bthead\b/.test(s)) { eq(val(last([r], s, 'font-size')), '12px', 'font-size of the thead selector ' + s); continue; }
    const head = heads[0];
    assert.ok(specCmp(specOf(HEAD_SEL), specOf(s)) > 0, 'the thead rule must out-rank ' + s + ': specificity ' + show(specOf(HEAD_SEL)) + ' against ' + show(specOf(s)));
    assert.ok(head.at > r.at, 'the thead rule must come after ' + s + ': rule index ' + head.at + ' against ' + r.at);
  }
});

// ================================================================ 3 team names (design 3)
check('design 3: .ds-team is the text colour, the weight of its context, no case change, no underline at rest', () => {
  eq(prop('.ds-team', 'color'), 'var(--text)', '.ds-team colour');
  eq(prop('.ds-team', 'font-weight'), 'inherit', '.ds-team font-weight');
  eq(prop('.ds-team', 'text-transform'), 'none', '.ds-team text-transform');
  eq(prop('.ds-team', 'text-decoration'), 'none', '.ds-team text-decoration');
});
check('design 3 (D2): the Managers card title (h3.ds-team) keeps the heading weight 700, set after .ds-team in the block, and hybrid-managers.js renders the card title as h3 with the team class', () => {
  eq(prop('h3.ds-team', 'font-weight', blockRules), '700', 'h3.ds-team font-weight in the block');
  const base = blockRules.findIndex(r => hasSel(r, '.ds-team')), h3 = blockRules.findIndex(r => hasSel(r, 'h3.ds-team'));
  assert.ok(base >= 0 && h3 > base, 'h3.ds-team comes after .ds-team in the block: .ds-team at rule ' + base + ', h3.ds-team at rule ' + h3);
  assert.ok(specCmp(specOf('h3.ds-team'), specOf('.ds-team')) > 0, 'h3.ds-team out-ranks .ds-team: ' + show(specOf('h3.ds-team')) + ' against ' + show(specOf('.ds-team')));
  const card = lineWith(read('hybrid-managers.js'), '<article class="mg-card">');
  eq(card.length, 1, 'lines that render the Managers card');
  assert.ok(card[0].includes('<h3 class="${teamClass(r.id)}">${esc(r.name)}</h3>'), 'the card title is an h3 with the team class: ' + show(card[0].trim(), 200));
});
check('design 3: the focus team (.ds-team.ds-team-focus) is teal and weight 700, also on the league and scenario buttons and on a losing result line', () => {
  eq(prop('.ds-team.ds-team-focus', 'color'), 'var(--teal)', '.ds-team.ds-team-focus colour');
  eq(prop('.ds-team.ds-team-focus', 'font-weight'), '700', '.ds-team.ds-team-focus font-weight');
  eq(prop('#ported-page .pv-link.ds-team.ds-team-focus', 'color'), 'var(--teal)', '#ported-page focus button colour');
  eq(prop('#ported-page .pv-link.ds-team.ds-team-focus', 'font-weight'), '700', '#ported-page focus button font-weight');
  eq(prop('#ported-page .pv-games .pv-line.pv-lose .pv-link.ds-team-focus', 'color'), 'var(--teal)', 'focus name on a losing line colour');
  eq(prop('#ported-page .pv-link.ds-team', 'color'), 'var(--text)', '#ported-page .pv-link.ds-team colour');
});
check('design 3: a team link or button underlines on :hover and :focus-visible', () => {
  const sels = ['a.ds-team:hover', 'a.ds-team:focus-visible', 'button.ds-team:hover', 'button.ds-team:focus-visible', '#ported-page .pv-link.ds-team:hover', '#ported-page .pv-link.ds-team:focus-visible'];
  for (const s of sels) eq(prop(s, 'text-decoration'), 'underline', s + ' text-decoration');
});
check('design 3: Front Office team buttons: .fo-team[data-fo-team] is the text colour with the important flag; the focus row and a single-leader award are teal 700; the week buttons are not matched', () => {
  eq(prop('.fo-team[data-fo-team]', 'color'), 'var(--text)!important', '.fo-team[data-fo-team] colour');
  eq(prop('.fo-team[data-fo-team]', 'font-weight'), 'inherit!important', '.fo-team[data-fo-team] font-weight');
  eq(prop('.fo-team[data-fo-team]', 'text-transform'), 'none!important', '.fo-team[data-fo-team] text-transform');
  for (const s of ['tr.focused .fo-team[data-fo-team]', '.fo-award.focused .fo-team[data-fo-team]:only-of-type']) {
    eq(prop(s, 'color'), 'var(--teal)!important', s + ' colour');
    eq(prop(s, 'font-weight'), '700!important', s + ' font-weight');
  }
  const loose = blockRules.flatMap(r => r.selectors).filter(s => s.includes('.fo-team') && !s.includes('[data-fo-team]'));
  same(loose, [], 'selectors of the block that name .fo-team without [data-fo-team]');
});
check('design 3: Seeding row headers are the text colour; the focus row header is teal 700', () => {
  eq(prop('.odds-heat tbody th:first-child', 'color'), 'var(--text)', '.odds-heat tbody th:first-child colour');
  eq(prop('.odds-heat tbody tr.tx-focus th:first-child', 'color'), 'var(--teal)', 'focus row header colour');
  eq(prop('.odds-heat tbody tr.tx-focus th:first-child', 'font-weight'), '700', 'focus row header font-weight');
});
check('design 3: hybrid-league.js link() adds ds-team and mark() toggles ds-team-focus', () => {
  const src = read('hybrid-league.js');
  const link = lineWith(src, 'const link = ');
  eq(link.length, 1, 'lines that define link in hybrid-league.js');
  assert.ok(link[0].includes('class="pv-link ds-team"') && link[0].includes('data-team='), 'link() renders a button with the pv-link and ds-team classes: ' + show(link[0].trim()));
  const at = src.indexOf('function mark(');
  assert.ok(at > 0, 'function mark( is in hybrid-league.js: found at ' + at);
  const mark = src.slice(at, src.indexOf('\n    }\n', at));
  assert.ok(mark.includes("classList.toggle('ds-team-focus'") && mark.includes('button.ds-team[data-team]'), 'mark() toggles ds-team-focus on the team buttons: ' + show(mark.slice(-260)));
});
check('design 3: every hybrid-*.js that renders team names has ds-team and ds-team-focus', () => {
  const files = ['hybrid-preview.js', 'hybrid-league.js', 'hybrid-scenario.js', 'hybrid-managers.js', 'hybrid-impact.js', 'hybrid-data.js'];
  const lacking = files.filter(f => { const s = read(f); return !(s.includes('ds-team') && s.includes('ds-team-focus')); });
  same(lacking, [], 'files without both ds-team and ds-team-focus (of ' + show(files) + ')');
});
check('design 3: hybrid-impact.js and hybrid-data.js return focusChanged; changeTeam in hybrid-preview.js calls both; the mounts pass getFocus', () => {
  for (const f of ['hybrid-impact.js', 'hybrid-data.js']) {
    const s = read(f);
    assert.ok(/return \{[^}]*\bfocusChanged\b[^}]*\}/.test(s), f + ' returns focusChanged: ' + show(lineWith(s, 'return {').map(l => l.trim())));
    assert.ok(/function focusChanged\(id\)/.test(s), f + ' defines function focusChanged(id)');
  }
  const src = read('hybrid-preview.js');
  const at = src.indexOf('function changeTeam(');
  const change = src.slice(at, src.indexOf('function setupTeams('));
  assert.ok(at > 0 && change.length > 50, 'changeTeam is in hybrid-preview.js: found at ' + at + ', length ' + change.length);
  assert.ok(change.includes('impact.focusChanged(id)'), 'changeTeam calls impact.focusChanged(id): ' + show(change.slice(0, 500)));
  assert.ok(change.includes('dataView.focusChanged(id)'), 'changeTeam calls dataView.focusChanged(id): ' + show(change.slice(0, 500)));
  const mountImpact = src.slice(src.indexOf('function mountImpact('), src.indexOf('function dataMessage('));
  const mountData = src.slice(src.indexOf('function mountData('), src.indexOf('function frontMessage('));
  assert.ok(mountImpact.includes('getFocus') && mountData.includes('getFocus'), 'mountImpact and mountData pass getFocus: impact ' + mountImpact.includes('getFocus') + ', data ' + mountData.includes('getFocus'));
});

// ================================================================ 4 results by meaning (design 4)
check('design 4: .ds-win is teal, .ds-loss is red, .ds-tie is muted', () => {
  eq(prop('.ds-win', 'color'), 'var(--teal)', '.ds-win colour');
  eq(prop('.ds-loss', 'color'), 'var(--red)', '.ds-loss colour');
  eq(prop('.ds-tie', 'color'), 'var(--muted)', '.ds-tie colour');
});
check('design 4: If WIN is teal and If LOSS is red (kept); the Managers streak figure carries the same three colours', () => {
  eq(prop('.pv-metric.pv-ifwin b', 'color'), 'var(--teal)', '.pv-metric.pv-ifwin b colour');
  eq(prop('.pv-metric.pv-ifloss b', 'color'), 'var(--red)', '.pv-metric.pv-ifloss b colour');
  eq(prop('.pv-metric b.ds-win', 'color'), 'var(--teal)', '.pv-metric b.ds-win colour');
  eq(prop('.pv-metric b.ds-loss', 'color'), 'var(--red)', '.pv-metric b.ds-loss colour');
  eq(prop('.pv-metric b.ds-tie', 'color'), 'var(--muted)', '.pv-metric b.ds-tie colour');
});
check('design 4: the Front Office T mark is muted', () => {
  eq(prop('.fo-table .fo-res-t', 'color'), 'var(--muted)', '.fo-table .fo-res-t colour');
});
check('design 4: Results lines: the winner is weight 800 (name and score), the loser is muted (name and score)', () => {
  for (const s of ['#ported-page .pv-games .pv-line.pv-win .pv-link', '#ported-page .pv-games .pv-line.pv-win .pv-score']) eq(prop(s, 'font-weight'), '800', s + ' font-weight');
  for (const s of ['#ported-page .pv-games .pv-line.pv-lose .pv-link', '#ported-page .pv-games .pv-line.pv-lose .pv-score']) eq(prop(s, 'color'), 'var(--muted)', s + ' colour');
});
check('design 4: hybrid-managers.js maps a streak that starts with W, L or T to ds-win, ds-loss, ds-tie', () => {
  const src = read('hybrid-managers.js');
  const fn = lineWith(src, 'const streakClass = ');
  eq(fn.length, 1, 'lines that define streakClass');
  for (const [letter, cls] of [['W', 'ds-win'], ['L', 'ds-loss'], ['T', 'ds-tie']]) {
    assert.ok(fn[0].includes("c === '" + letter + "' ? '" + cls + "'"), 'streakClass maps ' + letter + ' to ' + cls + ': ' + show(fn[0].trim()));
  }
  assert.ok(src.includes('streakCell(r.streak)'), 'the Managers table renders the streak through streakCell(r.streak)');
});

// ================================================================ 5 the FFFL-UI8b block
check('the FFFL-UI8b heading appears once, after the FFFL-UI7c heading, and the tag appears nowhere else', () => {
  eq(count(css, HEAD_8B), 1, 'exact FFFL-UI8b headings');
  eq(count(css, 'FFFL-UI8b'), 1, 'occurrences of the text FFFL-UI8b');
  const at7c = css.indexOf(HEAD_7C);
  assert.ok(at7c >= 0 && at7c < blockAt, 'the FFFL-UI7c heading comes before the FFFL-UI8b heading: UI7c at ' + at7c + ', UI8b at ' + blockAt);
  eq(css.endsWith('\n'), true, 'the stylesheet ends with a line break');
});
check('the FFFL-UI8b block has no .tx-, .tabbar or .sheet selector and no older task tag', () => {
  // No colour-literal check here (UI8b correction D3): the stylesheet is read resolved, so a var(--ds-...) colour in the block is already its hex value (the header rule is #d9e9ed on #18333f, which check 10 requires);
  // the 8a coverage checks (test-ui-phase8a.mjs) prove on the raw stylesheet that no colour literal stands outside the token block.
  const names = block.match(/\.(?:tx-|tabbar|sheet)[\w-]*/g) || [];
  same(names, [], 'selectors with .tx-, .tabbar or .sheet in the block');
  const tags = block.match(/FFFL-UI8a|FFFL-04b|FFFL-03c|FFFL-03d|FFFL-UI7b|FFFL-UI7c/g) || [];
  same(tags, [], 'older task tags in the block');
});

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
