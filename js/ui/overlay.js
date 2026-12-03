// js/ui/overlay.js — label-image rendering: outlines with halo, selection, label colouring, preview.
// Colours come from Sable's data palette (--cat-1..7, with --cat-k-halo); ink (--cat-8) is never used on images.
import { cssVar } from './dom.js';

const hexToRGB = hex => { const m = /^#?([0-9a-f]{6})$/i.exec(String(hex).trim()); const n = m ? parseInt(m[1], 16) : 0; return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
export function palette() {
  const out = [];
  for (let k = 1; k <= 7; k++) out.push({ rgb: hexToRGB(cssVar(`--cat-${k}`, '#0072b2')), halo: hexToRGB(cssVar(`--cat-${k}-halo`, '#ffffff')) });
  return out;
}
const pack = ([r, g, b], a = 255) => ((a << 24) | (b << 16) | (g << 8) | r) >>> 0; // little-endian RGBA

/** Boundary pixels: label > 0 with a 4-neighbour of a different label. Returns Uint8Array. */
export function boundary(labels, w, h) {
  const b = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x, l = labels[i];
    if (!l) continue;
    if ((x > 0 && labels[i - 1] !== l) || (x < w - 1 && labels[i + 1] !== l) || (y > 0 && labels[i - w] !== l) || (y < h - 1 && labels[i + w] !== l)
      || x === 0 || y === 0 || x === w - 1 || y === h - 1) b[i] = 1;
  }
  return b;
}

/** Outlines (1 px, class colour with 1 px dark/light halo). The selected object gets a dashed outline and a ≤ 35 % fill. */
export function drawOutlines(canvas, labels, w, h, { selectedId = 0, pal = palette(), cache } = {}) {
  canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(w, h);
  const px = new Uint32Array(img.data.buffer);
  const bd = (cache && cache.boundary) || boundary(labels, w, h);
  if (cache) cache.boundary = bd;
  // halo first (non-boundary 4-neighbours of boundary pixels), then the stroke
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x;
    if (!bd[i]) continue;
    const c = pal[(labels[i] - 1) % 7];
    const halo = pack(c.halo, 200);
    if (x > 0 && !bd[i - 1] && !px[i - 1]) px[i - 1] = halo;
    if (x < w - 1 && !bd[i + 1] && !px[i + 1]) px[i + 1] = halo;
    if (y > 0 && !bd[i - w] && !px[i - w]) px[i - w] = halo;
    if (y < h - 1 && !bd[i + w] && !px[i + w]) px[i + w] = halo;
  }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x;
    if (!bd[i]) continue;
    const l = labels[i], c = pal[(l - 1) % 7];
    if (l === selectedId) px[i] = ((x + y) % 4 < 2) ? pack(c.rgb) : pack(c.halo);
    else px[i] = pack(c.rgb);
  }
  if (selectedId) {
    for (let i = 0; i < labels.length; i++) if (labels[i] === selectedId && !bd[i]) px[i] = pack(pal[(selectedId - 1) % 7].rgb, 89); // 35 %
  }
  ctx.putImageData(img, 0, 0);
}

/** Filled label image (colour by id modulo the 7-colour palette; ids are not colour-unique, outlines + table carry identity). */
export function drawLabelFill(canvas, labels, w, h, pal = palette()) {
  canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(w, h);
  const px = new Uint32Array(img.data.buffer);
  for (let i = 0; i < labels.length; i++) if (labels[i] > 0) px[i] = pack(pal[(labels[i] - 1) % 7].rgb, 255);
  ctx.putImageData(img, 0, 0);
}

/** RGBA preview (result.processed) onto a canvas. */
export function drawRGBA(canvas, rgba, w, h) {
  canvas.width = w; canvas.height = h;
  canvas.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(rgba), w, h), 0, 0);
}

/** Render a small overlay thumbnail (compare view): original scaled to `size`, outlines drawn on top at analysis resolution. */
export function composeThumb(baseCanvas, labels, w, h, size = 240) {
  const k = Math.min(size / w, size / h, 1);
  const tw = Math.max(1, Math.round(w * k)), th = Math.max(1, Math.round(h * k));
  const out = document.createElement('canvas'); out.width = tw; out.height = th;
  const ctx = out.getContext('2d');
  ctx.drawImage(baseCanvas, 0, 0, tw, th);
  const ov = document.createElement('canvas');
  drawOutlines(ov, labels, w, h);
  ctx.drawImage(ov, 0, 0, tw, th);
  return out;
}

/** Nice scale-bar length (µm) ≤ maxUm: 1, 2, 5 × 10^n. */
export function niceLength(maxUm) {
  if (!(maxUm > 0)) return 0;
  const p = 10 ** Math.floor(Math.log10(maxUm));
  for (const m of [5, 2, 1]) if (m * p <= maxUm) return m * p;
  return p;
}
