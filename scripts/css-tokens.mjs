// FFFL-UI8a test helper (not published, not loaded by any page): resolveTokens(css) turns hybrid-preview.css back into the stylesheet it
// was before its values became design tokens. It mirrors runs/FFFL-UI8a/tools/resolve.py step by step (same patterns, same order).
//   1. Find the token block at the top of the file: the heading comment line, the :root{...} rule and the line break after it.
//   2. Read each --ds-name:value; of the block (a name defined twice throws) and remove the whole block, nothing else.
//   3. Replace every var(--ds-name) by the value the block gives that name (an undefined name throws); every other var() stays.
//   4. Any text that still has var(--ds- in another form throws.
// A stylesheet without the block (and without var(--ds-...)) comes back unchanged.
// Node built-ins only (this file uses none).

const BLOCK = /\/\* ===== FFFL-UI8a · design tokens ===== \*\/\r?\n:root\{([^}]*)\}\r?\n/;
const DEFINITION = /(--ds-[A-Za-z0-9_-]+)\s*:\s*([^;]*);/g;
const USE = /var\((--ds-[A-Za-z0-9_-]+)\)/g;

export function resolveTokens(css) {
  const tokens = new Map();
  const m = BLOCK.exec(css);
  if (m) {
    for (const d of m[1].matchAll(DEFINITION)) {
      if (tokens.has(d[1])) throw new Error('token defined twice: ' + d[1]);
      tokens.set(d[1], d[2]);
    }
    css = css.slice(0, m.index) + css.slice(m.index + m[0].length);
  }
  css = css.replace(USE, (whole, name) => {
    if (!tokens.has(name)) throw new Error('undefined token: ' + name);
    return tokens.get(name);
  });
  if (css.includes('var(--ds-')) throw new Error('var(--ds-...) in a form that is not var(--ds-name)');
  return css;
}
