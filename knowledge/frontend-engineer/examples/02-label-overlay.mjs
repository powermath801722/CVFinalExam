// Example 02 — label buffer → RGBA overlay (Juno). Int32 labels (0 = background) → colour by integer hash; either boundary
// pixels only (outline mode, default) or a translucent fill with opaque boundaries. Output is a Uint8ClampedArray suitable for
// `new ImageData(rgba, width)` (non-premultiplied RGBA, row-major) — see [D] https://developer.mozilla.org/en-US/docs/Web/API/ImageData
// Pure function: runs in a worker, on the main thread, or in Node.  Test: node --test knowledge/frontend-engineer/examples/02-label-overlay.test.mjs

/** 32-bit integer finaliser (MurmurHash3 fmix32) — spreads consecutive labels to unrelated colours, deterministically. */
export function hash32(x) {
  x = x | 0; x ^= x >>> 16; x = Math.imul(x, 0x85ebca6b); x ^= x >>> 13; x = Math.imul(x, 0xc2b2ae35); x ^= x >>> 16; return x >>> 0;
}
/** HSL → RGB (h in [0,360), s,l in [0,1]). */
function hsl(h, s, l) {
  const k = (n) => (n + h / 30) % 12, a = s * Math.min(l, 1 - l);
  const f = (n) => Math.round(255 * (l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1))));
  return [f(0), f(8), f(4)];
}
/** Stable colour for a label: hue from the hash, fixed saturation/lightness so every label is equally visible. */
export function labelColor(label) { const hsh = hash32(label); return hsl(hsh % 360, 0.85, 0.55 + ((hsh >>> 9) % 3) * 0.08); }

/**
 * @param {Int32Array} labels  length w*h
 * @param {number} w @param {number} h
 * @param {{mode?: 'outline'|'fill', fillAlpha?: number, edgeIsBoundary?: boolean}} [opt]
 * @returns {Uint8ClampedArray} RGBA, length w*h*4. Background and non-boundary pixels (outline mode) are fully transparent.
 */
export function labelsToRGBA(labels, w, h, { mode = 'outline', fillAlpha = 0.35, edgeIsBoundary = true } = {}) {
  if (labels.length !== w * h) throw new RangeError(`labels.length ${labels.length} != ${w}*${h}`);
  const out = new Uint8ClampedArray(w * h * 4);
  const cache = new Map();                                  // label → [r,g,b]; avoids hashing every pixel
  const fillA = Math.round(255 * fillAlpha);
  for (let y = 0, i = 0; y < h; y++) {
    for (let x = 0; x < w; x++, i++) {
      const L = labels[i];
      if (L === 0) continue;
      // 4-neighbour boundary test: a pixel is boundary if any 4-neighbour has a different label (or lies outside the image)
      const differs = (nx, ny) => (nx < 0 || ny < 0 || nx >= w || ny >= h) ? edgeIsBoundary : labels[ny * w + nx] !== L;
      const boundary = differs(x - 1, y) || differs(x + 1, y) || differs(x, y - 1) || differs(x, y + 1);
      if (!boundary && mode === 'outline') continue;
      let c = cache.get(L); if (!c) { c = labelColor(L); cache.set(L, c); }
      const o = i * 4; out[o] = c[0]; out[o + 1] = c[1]; out[o + 2] = c[2]; out[o + 3] = boundary ? 255 : fillA;
    }
  }
  return out;
}
