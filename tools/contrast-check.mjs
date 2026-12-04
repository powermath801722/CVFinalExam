// tools/contrast-check.mjs — WCAG 2.2 contrast gate for the design tokens in css/app.css (Sable).
// Extended from knowledge/ui-designer-apple-liquid-glass/examples/03-contrast-check.mjs.
// Parses the @tokens-light, @tokens-dark (prefers-color-scheme) and @tokens-dark-attr ([data-theme="dark"]) blocks,
// asserts the two dark blocks are identical, then checks in BOTH themes:
//   * text pairs ≥ 4.5:1 (SC 1.4.3), non-text UI pairs ≥ 3:1 (SC 1.4.11),
//   * text and focus ring on translucent glass (sidebar/toolbar) and on the image HUD, composited over the worst-case
//     backdrops pure black and pure white,
//   * data palette: every --cat-k vs its --cat-k-halo ≥ 3:1 (image overlays), chart mark outline vs chart background ≥ 3:1;
//     fill-vs-background ratios of --cat-k are printed as INFO (a mark is identified by outline + shape, not by fill contrast).
// Exit code 1 on any FAIL → usable as a CI gate.
// Formula: [D] WCAG 2.2 relative luminance / contrast ratio https://www.w3.org/TR/WCAG22/#dfn-relative-luminance
// Compositing: [D] simple source-over in sRGB-encoded values https://www.w3.org/TR/compositing-1/
// Run: node tools/contrast-check.mjs [path/to/app.css]
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const hexToRgb = (h) => { const m = /^#([0-9a-f]{6})$/i.exec(String(h).trim()); if (!m) throw new Error('bad hex ' + h);
  const n = parseInt(m[1], 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
const lin = (c8) => { const c = c8 / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
export const luminance = ([r, g, b]) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
export const contrast = (a, b) => { const [l1, l2] = [luminance(a), luminance(b)].sort((x, y) => y - x); return (l1 + 0.05) / (l2 + 0.05); };
export const composite = (tint, alpha, backdrop) => tint.map((t, i) => Math.round(alpha * t + (1 - alpha) * backdrop[i]));

export function parseBlock(css, name) {
  const m = new RegExp(`/\\* @tokens-${name} \\*/([\\s\\S]*?)/\\* @end \\*/`).exec(css);
  if (!m) throw new Error('missing token block @tokens-' + name);
  const body = m[1].replace(/\/\*[\s\S]*?\*\//g, '');            // strip comments inside the block
  const t = {}; for (const [, k, v] of body.matchAll(/--([\w-]+):\s*([^;]+);/g)) t[k] = v.trim(); return t;
}
/** Resolve a token to #rrggbb (follows var(--x) references within the same theme); literal '#rrggbb' passes through. */
function resolve(tokens, key, seen = new Set()) {
  if (key.startsWith('#')) return key;
  if (seen.has(key)) throw new Error('cyclic var ' + key); seen.add(key);
  const v = tokens[key]; if (v == null) throw new Error('unknown token --' + key);
  const ref = /^var\(--([\w-]+)\)$/.exec(v); return ref ? resolve(tokens, ref[1], seen) : v;
}

const TONE_BGS = ['accent-bg', 'success-bg', 'warning-bg', 'danger-bg', 'neutral-bg'];
// [foreground, background, where it is used] — normal-size text, 4.5:1
export const TEXT_PAIRS = [
  ...['bg', 'surface', 'surface-elevated', 'fill', 'fill-subtle', ...TONE_BGS].map(b => ['text', b, 'body / labels / pill label / callout body']),
  ...['bg', 'surface', 'surface-elevated', 'fill', 'fill-subtle', ...TONE_BGS].map(b => ['text-secondary', b, 'secondary text / pill detail / badge--px / th']),
  ['accent', 'bg', 'links'], ['accent', 'surface', 'links, ghost btn'], ['accent', 'surface-elevated', 'tabs in dialogs'],
  ['accent', 'fill', 'ghost btn hover'], ['accent', 'accent-bg', 'nav current, badge--info, info pill icon'],
  ['on-accent', 'accent', 'primary btn, pressed tool'], ['on-accent', 'accent-hover', 'primary btn hover'],
  ['on-danger', 'danger', 'destructive btn'], ['on-danger', 'danger-hover', 'destructive btn hover'],
  ['danger', 'bg', 'field error'], ['danger', 'surface', 'field error'], ['danger', 'surface-elevated', 'dialog'], ['danger', 'danger-bg', 'error pill/badge/callout'],
  ['success', 'bg', ''], ['success', 'surface', ''], ['success', 'success-bg', 'done pill, badge--calibrated'],
  ['warning', 'bg', ''], ['warning', 'surface', ''], ['warning', 'warning-bg', 'warning pill, badge--synthetic'],
  ['neutral', 'neutral-bg', 'cancelled pill'],
  ['on-canvas', 'canvas-backdrop', 'text on empty image stage'],
  ['text-secondary', 'accent-bg', '.nav__sub inside the current nav link'], ['accent', 'accent-bg', '.subnav__link[aria-current=page]'],
  ['text-secondary', 'bg', '.breadcrumb list, separator and links on the page background'], ['text', 'bg', '.breadcrumb [aria-current]'],
  ['chart-text', 'chart-bg', 'tick labels'], ['text', 'chart-bg', 'axis titles, labels'],
  // masterclass additions (css section 20): Edge Lab pipeline strip, compare, "How this page computes", connectivity status
  ['text', 'fill-subtle', '.pipe__name / .how__role / .how__metric-value'], ['text-secondary', 'fill-subtle', '.pipe__time idle / .how__desc / .how__metric-label'],
  ['accent', 'accent-bg', '.pipe__step.is-active .pipe__time, .how__chip--js'], ['text-secondary', 'accent-bg', '.exp-item.is-selected meta'],
  ['text-secondary', 'danger-bg', '.pipe__step.is-error .pipe__desc'], ['danger', 'danger-bg', '.pipe__step.is-error .pipe__time'],
  ['success', 'fill-subtle', '.pipe__step.is-done .pipe__time glyph'], ['success', 'success-bg', '.how__chip--wasm'], ['warning', 'warning-bg', '.how__chip--idb, offline pill'],
  ['on-accent', 'accent', '.pipe__num'], ['text-secondary', 'surface', '.edge-scale__hint, .exp-item__meta, .how__note, .exp-empty'],
  ['text', 'surface', '.edge-scale__ends, .exp-compare__label'], ['text', 'accent-bg', '.exp-item.is-selected title, .update pill label'],
  ['accent', 'surface-elevated', '.update-banner__icon'], ['text', 'surface-elevated', '.update-banner__text'],
];
// SC 1.4.11 — 3:1
export const NONTEXT_PAIRS = [
  ['border-strong', 'surface', 'input/btn border'], ['border-strong', 'bg', 'input/btn border'],
  ['border-strong', 'surface-elevated', 'dialog inputs'], ['border-strong', 'fill', 'selected segment border on track'],
  ['focus-ring', 'bg', 'focus'], ['focus-ring', 'surface', 'focus'], ['focus-ring', 'surface-elevated', 'focus'],
  ['toggle-off', 'surface', 'switch off track'], ['toggle-on', 'surface', 'switch on track'],
  ['toggle-off', 'bg', 'switch off track'], ['toggle-on', 'bg', 'switch on track'],
  ['toggle-knob', 'toggle-off', 'switch knob'], ['toggle-knob', 'toggle-on', 'switch knob'],
  ['accent', 'fill', 'progress value on track / pressed tool in group'],
  ['chart-axis', 'chart-bg', 'axes, ticks'], ['chart-bar', 'chart-bg', 'histogram bars'],
  ['chart-mark-outline', 'chart-bg', 'point/bar outlines'], ['border-strong', 'chart-bg', 'muted bars'],
  ['border-strong', 'fill-subtle', 'masterclass: compare/metric tile edge'], ['accent', 'surface', '.pipe__step.is-active border, .edge-scale start, .update-banner border'],
  ['warning', 'surface', '.edge-scale end'], ['danger', 'danger-bg', '.pipe__step.is-error border'],
  ['surface', 'accent', '.edge-scale__marker ring vs bar start'], ['surface', 'warning', '.edge-scale__marker ring vs bar end'],
  ['text', 'surface', '.edge-scale__marker vs its ring'], ['accent', 'accent-bg', '.exp-item.is-selected inset bar'],
  ['success', 'fill-subtle', '.how__layer--wasm top border'], ['warning', 'fill-subtle', '.how__layer--idb top border'], ['accent', 'fill-subtle', '.how__layer--js top border'],
  ...TONE_BGS.map((b, i) => [['accent', 'success', 'warning', 'danger', 'neutral'][i], b, 'pill border/icon']),
];
const GLASS_TEXT = ['text', 'text-secondary', 'accent'];            // sidebar / toolbar text
const HUD_TEXT = ['hud-text', 'hud-text-secondary'];                // viewer HUD / tags
const BACKDROPS = [['black', [0, 0, 0]], ['white', [255, 255, 255]]];

export function check(tokens, theme) {
  const rows = []; const rgb = (k) => hexToRgb(resolve(tokens, k));
  const add = (pair, ratio, min, use = '') => rows.push({ theme, pair, ratio, min, use });
  for (const [f, b, use] of TEXT_PAIRS) add(`${f} on ${b}`, contrast(rgb(f), rgb(b)), 4.5, use);
  for (const [f, b, use] of NONTEXT_PAIRS) add(`${f} vs ${b}`, contrast(rgb(f), rgb(b)), 3, use);
  const ga = parseFloat(tokens['glass-alpha']), ha = parseFloat(tokens['hud-alpha']);
  for (const [bdName, bd] of BACKDROPS) {
    const glass = composite(rgb('glass-tint'), ga, bd);
    for (const f of GLASS_TEXT) add(`${f} on glass(a=${ga}) over ${bdName}`, contrast(rgb(f), glass), 4.5, 'sidebar/toolbar');
    add(`focus-ring vs glass(a=${ga}) over ${bdName}`, contrast(rgb('focus-ring'), glass), 3, 'focus in toolbar');
    add(`border-strong vs glass(a=${ga}) over ${bdName}`, contrast(rgb('border-strong'), glass), 3, 'controls in toolbar');
    const hud = composite(rgb('hud-tint'), ha, bd);
    for (const f of HUD_TEXT) add(`${f} on hud(a=${ha}) over ${bdName}`, contrast(rgb(f), hud), 4.5, 'viewer HUD');
    add(`hud-accent vs hud(a=${ha}) over ${bdName}`, contrast(rgb('hud-accent'), hud), 3, 'HUD focus / pressed');
  }
  add('#000000 on hud-accent', contrast([0, 0, 0], rgb('hud-accent')), 4.5, 'HUD pressed btn text');
  for (let k = 1; k <= 8; k++) add(`cat-${k} vs cat-${k}-halo`, contrast(rgb(`cat-${k}`), rgb(`cat-${k}-halo`)), 3, 'overlay stroke vs halo');
  return rows;
}

export function minAlpha(tokens, tintKey, fgKeys) {
  const rgb = (k) => hexToRgb(resolve(tokens, k));
  const ok = (al) => fgKeys.every(f => BACKDROPS.every(([, bd]) => contrast(rgb(f), composite(rgb(tintKey), al, bd)) >= 4.5));
  let a = 0; while (a <= 1 && !ok(a)) a = Math.round((a + 0.01) * 100) / 100; return a;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const cssPath = process.argv[2] ?? fileURLToPath(new URL('../css/app.css', import.meta.url));
  console.log('anchors:', contrast([0, 0, 0], [255, 255, 255]).toFixed(2), contrast([9, 9, 9], [9, 9, 9]).toFixed(2),
    contrast(hexToRgb('#767676'), [255, 255, 255]).toFixed(2), '(expect 21.00 1.00 4.54)');
  const css = readFileSync(cssPath, 'utf8');
  const light = parseBlock(css, 'light');
  const darkMq = parseBlock(css, 'dark'), darkAttr = parseBlock(css, 'dark-attr');
  let fails = 0;
  // 1) the [data-theme="dark"] override must equal the prefers-color-scheme block
  const keys = new Set([...Object.keys(darkMq), ...Object.keys(darkAttr)]);
  const diff = [...keys].filter(k => darkMq[k] !== darkAttr[k]);
  console.log(`${diff.length ? 'FAIL' : 'PASS'}  dark blocks identical (@tokens-dark vs @tokens-dark-attr, ${keys.size} tokens)${diff.length ? ' differ: ' + diff.join(', ') : ''}`);
  if (diff.length) fails++;
  const dark = { ...light, ...darkMq };                               // dark overrides light
  const rows = [...check(light, 'light'), ...check(dark, 'dark')];
  for (const r of rows) { const ok = r.ratio >= r.min; if (!ok) fails++;
    console.log(`${ok ? 'PASS' : 'FAIL'}  ${r.theme.padEnd(5)} ${r.pair.padEnd(46)} ${r.ratio.toFixed(2).padStart(5)}:1 (min ${r.min})${r.use ? '  ' + r.use : ''}`); }
  for (const [name, t] of [['light', light], ['dark', dark]]) {
    console.log(`min glass alpha ${name}: ${minAlpha(t, 'glass-tint', GLASS_TEXT)} (token ${t['glass-alpha']}); ` +
      `min hud alpha: ${minAlpha(t, 'hud-tint', HUD_TEXT)} (token ${t['hud-alpha']})`);
    const bg = hexToRgb(resolve(t, 'chart-bg'));
    console.log(`INFO  ${name} cat fill vs chart-bg: ` + [1, 2, 3, 4, 5, 6, 7, 8].map(k =>
      `cat-${k} ${contrast(hexToRgb(resolve(t, `cat-${k}`)), bg).toFixed(2)}`).join(' | ') + '  (outline carries the 3:1 boundary)');
  }
  console.log(`${rows.length + 1 - fails}/${rows.length + 1} checks pass`);
  process.exitCode = fails ? 1 : 0;
}
