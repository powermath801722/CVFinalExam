// Example 02 — colour-blind-safe categorical overlay palette (Sable), based on the Okabe–Ito "Color Universal Design" set.
// Sources: [D] Okabe M, Ito K. Color Universal Design (CUD) — How to make figures and presentations that are friendly to
//   colorblind people. https://jfly.uni-koeln.de/color/ (the palette, "Set of colors that is unambiguous both to colorblinds
//   and non-colorblinds", Fig. 16, is given there as an image; the 8-bit RGB values below are the widely reproduced ones);
//   [E] Wong B. Points of view: Color blindness. Nat Methods 2011;8:441. https://doi.org/10.1038/nmeth.1618 (has a 2023
//   Author Correction: https://www.nature.com/articles/s41592-023-01974-0).
// Contrast: [D] WCAG 2.2 relative luminance https://www.w3.org/TR/WCAG22/#dfn-relative-luminance ; SC 1.4.11 (3:1 non-text).
// Run: node knowledge/ui-designer-apple-liquid-glass/examples/02-overlay-palette.mjs
export const OKABE_ITO = [
  { name: 'black',          rgb: [0, 0, 0] },
  { name: 'orange',         rgb: [230, 159, 0] },
  { name: 'sky blue',       rgb: [86, 180, 233] },
  { name: 'bluish green',   rgb: [0, 158, 115] },
  { name: 'yellow',         rgb: [240, 228, 66] },
  { name: 'blue',           rgb: [0, 114, 178] },
  { name: 'vermillion',     rgb: [213, 94, 0] },
  { name: 'reddish purple', rgb: [204, 121, 167] },
];
const hex = ([r, g, b]) => '#' + [r, g, b].map(v => v.toString(16).padStart(2, '0')).join('');
const lin = (c8) => { const c = c8 / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
const L = ([r, g, b]) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
const ratio = (a, b) => { const [x, y] = [L(a), L(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

// Overlay rules [R]: microscopy backgrounds range from black (fluorescence) to white (brightfield). Black is useless on
// fluorescence images, so the overlay cycle EXCLUDES black. Every outline is drawn over a 1 px halo (black or white, whichever
// contrasts more with that stroke), so stroke and halo always differ by ≥ 3:1 whatever the image underneath. Class identity must never rely on hue
// alone: pair with label IDs and dash patterns (SC 1.4.1; HIG "convey information with more than color alone").
export const OVERLAY = OKABE_ITO.filter(c => c.name !== 'black').map((c) => ({
  ...c, hex: hex(c.rgb),
  halo: ratio(c.rgb, [0, 0, 0]) >= ratio(c.rgb, [255, 255, 255]) ? '#000000' : '#ffffff',
}));
/** Colour for categorical class k (0-based). More than 7 classes → colours repeat, dash pattern disambiguates. */
const DASHES = [[], [6, 3], [2, 2], [8, 3, 2, 3]];               // classes 0–6 solid, 7–13 dashed, 14–20 dotted, …
export const classStyle = (k) => { const c = OVERLAY[k % OVERLAY.length]; return { stroke: c.hex, halo: c.halo, dash: DASHES[Math.floor(k / OVERLAY.length) % DASHES.length] }; };

if (import.meta.url === `file://${process.argv[1]}`) {
  console.log('colour            hex      vs black  vs white  halo');
  for (const c of OVERLAY) console.log(`${c.name.padEnd(16)}  ${c.hex}  ${ratio(c.rgb, [0, 0, 0]).toFixed(2).padStart(6)}  ${ratio(c.rgb, [255, 255, 255]).toFixed(2).padStart(7)}   ${c.halo}`);
  const worst = Math.min(...OVERLAY.map(c => Math.max(ratio(c.rgb, [0, 0, 0]), ratio(c.rgb, [255, 255, 255]))));
  console.log(`min stroke-vs-halo contrast ${worst.toFixed(2)}:1 -> ${worst >= 3 ? 'PASS' : 'FAIL'} (SC 1.4.11 needs 3:1)`);
  console.log('class 0 →', classStyle(0), '| class 8 →', classStyle(8));
}
// Verified: ran with node v22.23.5 on 2026-12-03. Output:
//   orange #e69f00 9.32 vs black / 2.25 vs white, halo #000000 | sky blue #56b4e9 9.10/2.31 #000 | bluish green #009e73 6.14/3.42 #000
//   yellow #f0e442 15.88/1.32 #000 | blue #0072b2 4.05/5.19 #fff | vermillion #d55e00 5.43/3.87 #000 | reddish purple #cc79a7 6.86/3.06 #000
//   min stroke-vs-halo contrast 5.19:1 -> PASS (SC 1.4.11 needs 3:1)
//   class 0 → { stroke: '#e69f00', halo: '#000000', dash: [] } | class 8 → { stroke: '#56b4e9', halo: '#000000', dash: [ 6, 3 ] }
// Observation: 5 of 7 colours are < 3:1 against white (yellow only 1.32:1) — without a halo they vanish on brightfield images.
