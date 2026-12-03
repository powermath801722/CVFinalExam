// labels.js — label image <-> RGBA / PNG codec (ESM). Owner: Ledger. Contract: docs/architecture.md §4.
//
// Encoding (24-bit, lossless via PNG): R = id & 255, G = (id >> 8) & 255, B = (id >> 16) & 255, A = 255.
// Background id 0 → (0,0,0,255). Ids must be integers in [0, 16777215].
//
// Decoding ('auto' mode): if every opaque pixel has R = G = B the image is treated as a grey/binary mask and the
// grey value (1..255) is returned as the id (0 = background); the caller may re-label it into instances
// (e.g. validation.binaryToInstances). Otherwise the 24-bit encoding above is decoded. Pixels with A = 0 are
// background. Ambiguity: a label image in our encoding whose ids are ALL multiples of 65793 (0x010101) would look
// grey; pass { mode: 'rgb24' } to force decoding of our own files.

export const MAX_LABEL_ID = 0xFFFFFF;

function checkDims(len, width, height, per) {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width <= 0 || height <= 0) {
    throw new RangeError(`labels: invalid size ${width}x${height}`);
  }
  if (len !== width * height * per) {
    throw new RangeError(`labels: buffer length ${len} != ${width}x${height}x${per}`);
  }
}

export function labelsToRGBA(labels, width, height) {
  checkDims(labels.length, width, height, 1);
  const n = width * height;
  const out = new Uint8ClampedArray(n * 4);
  for (let i = 0, j = 0; i < n; i++, j += 4) {
    const id = labels[i];
    if (!(id >= 0 && id <= MAX_LABEL_ID) || id !== Math.floor(id)) {
      throw new RangeError(`labels: id ${id} at index ${i} outside 0..${MAX_LABEL_ID}`);
    }
    out[j] = id & 255; out[j + 1] = (id >> 8) & 255; out[j + 2] = (id >> 16) & 255; out[j + 3] = 255;
  }
  return out;
}

// True when every opaque pixel has R = G = B.
export function isGreyRGBA(rgba) {
  for (let j = 0; j < rgba.length; j += 4) {
    if (rgba[j + 3] === 0) continue;
    if (rgba[j] !== rgba[j + 1] || rgba[j] !== rgba[j + 2]) return false;
  }
  return true;
}

// mode: 'auto' (default) | 'rgb24' | 'grey'. Returns Int32Array of ids.
export function rgbaToLabels(rgba, width, height, { mode = 'auto' } = {}) {
  checkDims(rgba.length, width, height, 4);
  const grey = mode === 'grey' || (mode === 'auto' && isGreyRGBA(rgba));
  const n = width * height;
  const out = new Int32Array(n);
  for (let i = 0, j = 0; i < n; i++, j += 4) {
    if (rgba[j + 3] === 0) continue;
    out[i] = grey ? rgba[j] : (rgba[j] | (rgba[j + 1] << 8) | (rgba[j + 2] << 16));
  }
  return out;
}

// Mode actually used by rgbaToLabels for this buffer.
export function detectLabelMode(rgba) {
  return isGreyRGBA(rgba) ? 'grey' : 'rgb24';
}

function makeCanvas(width, height) {
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(width, height);
  if (typeof document !== 'undefined') {
    const c = document.createElement('canvas'); c.width = width; c.height = height; return c;
  }
  throw new Error('labels: no canvas available (browser only)');
}

function canvasToPng(canvas) {
  if (typeof canvas.convertToBlob === 'function') return canvas.convertToBlob({ type: 'image/png' });
  return new Promise((res, rej) => canvas.toBlob(b => (b ? res(b) : rej(new Error('labels: PNG encoding failed'))), 'image/png'));
}

export async function labelsToPngBlob(labels, width, height) {
  const rgba = labelsToRGBA(labels, width, height);
  const canvas = makeCanvas(width, height);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.putImageData(new ImageData(rgba, width, height), 0, 0);
  return canvasToPng(canvas);
}

// Returns { labels: Int32Array, width, height, mode: 'rgb24'|'grey', ids?: number[] (grey mode: unique non-zero values) }.
export async function pngBlobToLabels(blob, { mode = 'auto' } = {}) {
  const bmp = await createImageBitmap(blob, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
  let rgba, width, height;
  try {
    width = bmp.width; height = bmp.height;
    const canvas = makeCanvas(width, height);
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(bmp, 0, 0);
    rgba = ctx.getImageData(0, 0, width, height).data;
  } finally {
    if (typeof bmp.close === 'function') bmp.close();
  }
  const used = mode === 'auto' ? detectLabelMode(rgba) : mode;
  const labels = rgbaToLabels(rgba, width, height, { mode: used });
  const result = { labels, width, height, mode: used };
  if (used === 'grey') {
    const seen = new Uint8Array(256);
    for (let i = 0; i < labels.length; i++) seen[labels[i]] = 1;
    result.ids = [];
    for (let v = 1; v < 256; v++) if (seen[v]) result.ids.push(v);
  }
  return result;
}

// Nearest-neighbour resampling of a label image (never interpolates ids). Pixel-centre mapping.
export function resampleLabelsNearest(labels, w, h, nw, nh) {
  checkDims(labels.length, w, h, 1);
  if (!Number.isInteger(nw) || !Number.isInteger(nh) || nw <= 0 || nh <= 0) {
    throw new RangeError(`labels: invalid target size ${nw}x${nh}`);
  }
  const out = new Int32Array(nw * nh);
  const xs = new Int32Array(nw);
  for (let x = 0; x < nw; x++) xs[x] = Math.min(w - 1, Math.floor(((x + 0.5) * w) / nw));
  for (let y = 0; y < nh; y++) {
    const sy = Math.min(h - 1, Math.floor(((y + 0.5) * h) / nh));
    const row = sy * w, o = y * nw;
    for (let x = 0; x < nw; x++) out[o + x] = labels[row + xs[x]];
  }
  return out;
}
