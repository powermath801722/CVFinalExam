// Example 03 — WCAG 2.2 contrast checker for the tokens in 01-tokens.css (Sable). Parses the light and dark token blocks,
// checks every text/background pair (≥ 4.5:1) and non-text UI pair (≥ 3:1), including text on the translucent glass panel
// composited over the worst-case backdrops (pure black and pure white). Exit code 1 on any FAIL → usable as a CI gate.
// Formula: [D] WCAG 2.2 relative luminance / contrast ratio https://www.w3.org/TR/WCAG22/#dfn-relative-luminance
// Compositing: [D] simple source-over, https://www.w3.org/TR/compositing-1/ (sRGB-encoded values, as browsers blend by default)
// Run: node knowledge/ui-designer-apple-liquid-glass/examples/03-contrast-check.mjs
import { readFileSync } from 'node:fs';

export const hexToRgb = (h) => { const m = /^#([0-9a-f]{6})$/i.exec(h.trim()); if (!m) throw new Error('bad hex ' + h);
  const n = parseInt(m[1], 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
const lin = (c8) => { const c = c8 / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
export const luminance = ([r, g, b]) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
export const contrast = (a, b) => { const [l1, l2] = [luminance(a), luminance(b)].sort((x, y) => y - x); return (l1 + 0.05) / (l2 + 0.05); };
export const composite = (tint, alpha, backdrop) => tint.map((t, i) => Math.round(alpha * t + (1 - alpha) * backdrop[i]));

function parseBlock(css, name) {
  const m = new RegExp(`/\\* @tokens-${name} \\*/([\\s\\S]*?)/\\* @end \\*/`).exec(css);
  if (!m) throw new Error('missing block ' + name);
  const t = {}; for (const [, k, v] of m[1].matchAll(/--([\w-]+):\s*([^;]+);/g)) t[k] = v.trim(); return t;
}

const TEXT_PAIRS = [ // [foreground, background] — normal-size text, 4.5:1
  ['text', 'bg'], ['text', 'surface'], ['text', 'surface-elevated'],
  ['text-secondary', 'bg'], ['text-secondary', 'surface'], ['text-secondary', 'surface-elevated'],
  ['accent', 'bg'], ['accent', 'surface'], ['on-accent', 'accent'], ['on-danger', 'danger'],
  ['danger', 'surface'], ['success', 'surface'], ['warning', 'surface'], ['danger', 'bg'], ['success', 'bg'], ['warning', 'bg'],
];
const NONTEXT_PAIRS = [ // SC 1.4.11, 3:1
  ['border-strong', 'surface'], ['border-strong', 'bg'], ['focus-ring', 'bg'], ['focus-ring', 'surface'],
];
const GLASS_TEXT = ['text', 'text-secondary', 'accent'];

export function check(tokens, theme) {
  const rows = []; const rgb = (k) => hexToRgb(tokens[k]);
  for (const [f, b] of TEXT_PAIRS) rows.push({ theme, pair: `${f} on ${b}`, ratio: contrast(rgb(f), rgb(b)), min: 4.5 });
  for (const [f, b] of NONTEXT_PAIRS) rows.push({ theme, pair: `${f} vs ${b} (non-text)`, ratio: contrast(rgb(f), rgb(b)), min: 3 });
  const a = parseFloat(tokens['glass-alpha']);
  for (const [bdName, bd] of [['black', [0, 0, 0]], ['white', [255, 255, 255]]]) {
    const glass = composite(rgb('glass-tint'), a, bd);
    for (const f of GLASS_TEXT) rows.push({ theme, pair: `${f} on glass(α=${a}) over ${bdName}`, ratio: contrast(rgb(f), glass), min: 4.5 });
  }
  return rows;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  // sanity anchors from the spec's definition: black/white = 21, identical = 1, #767676 on white ≈ 4.54
  console.log('anchors:', contrast([0, 0, 0], [255, 255, 255]).toFixed(2), contrast([9, 9, 9], [9, 9, 9]).toFixed(2),
    contrast(hexToRgb('#767676'), [255, 255, 255]).toFixed(2));
  const css = readFileSync(new URL('./01-tokens.css', import.meta.url), 'utf8');
  const light = parseBlock(css, 'light');
  const dark = { ...light, ...parseBlock(css, 'dark') };          // dark overrides light
  const rows = [...check(light, 'light'), ...check(dark, 'dark')];
  let fails = 0;
  for (const r of rows) { const ok = r.ratio >= r.min; if (!ok) fails++;
    console.log(`${ok ? 'PASS' : 'FAIL'}  ${r.theme.padEnd(5)} ${r.pair.padEnd(42)} ${r.ratio.toFixed(2).padStart(5)}:1 (min ${r.min})`); }
  // smallest glass alpha (0.01 steps) at which all glass text pairs pass over both extreme backdrops
  for (const [name, t] of [['light', light], ['dark', dark]]) {
    let a = 0; const ok = (al) => GLASS_TEXT.every(f => [[0, 0, 0], [255, 255, 255]].every(bd =>
      contrast(hexToRgb(t[f]), composite(hexToRgb(t['glass-tint']), al, bd)) >= 4.5));
    while (a <= 1 && !ok(a)) a = Math.round((a + 0.01) * 100) / 100;
    console.log(`min glass alpha for ${name}: ${a} (token: ${t['glass-alpha']})`);
  }
  console.log(`${rows.length - fails}/${rows.length} pairs pass`);
  process.exitCode = fails ? 1 : 0;
}
// Verified: ran with node v22.23.5 on 2026-12-03.
//   First run: 51/52 PASS — FAIL light border-strong vs bg (non-text) 2.99:1 with #8e8e93 → token changed to #7c7c80 (3.82:1).
//   Glass alpha search showed light minimum 0.82 (accent on glass over black 4.55:1) → token raised to 0.84 for margin.
//   Final run: anchors 21.00 / 1.00 / 4.54 (#767676 on white); "min glass alpha for light: 0.82 (token: 0.84)",
//   "min glass alpha for dark: 0.85 (token: 0.86)", "52/52 pairs pass", exit code 0.
