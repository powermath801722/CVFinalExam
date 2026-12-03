// labels.js — label image <-> RGBA / PNG codec (ESM). Owner: Ledger. Contract: docs/architecture.md §4.
//
// Encoding (24-bit, lossless via PNG): R = id & 255, G = (id >> 8) & 255, B = (id >> 16) & 255, A = 255.
// Background id 0 → (0,0,0,255). Ids must be integers in [0, 16777215].
//
// Decoding (see the PNG decoding section below for every colour type / bit depth). 'auto' mode, 8-bit RGB(A): if every opaque pixel has R = G = B the image is treated as a grey/binary mask and the
// grey value (1..255) is returned as the id (0 = background); the caller may re-label it into instances
// (e.g. validation.binaryToInstances). Otherwise the 24-bit encoding above is decoded. Pixels with A = 0 are
// background. Ambiguity: a label image in our encoding whose ids are ALL multiples of 65793 (0x010101) would look
// grey; pass { mode: 'rgb24' } to force decoding of our own files.

export const MAX_LABEL_ID = 0xFFFFFF;
export const MAX_PNG_PIXELS = 2 ** 27; // 134 Mpx: larger label images are refused (encode and decode) before any allocation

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
  if (Number.isInteger(width) && Number.isInteger(height) && width * height > MAX_PNG_PIXELS) {
    throw new RangeError(`labels: ${width}x${height} exceeds the ${MAX_PNG_PIXELS}-pixel limit`);
  }
  const rgba = labelsToRGBA(labels, width, height);
  const canvas = makeCanvas(width, height);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.putImageData(new ImageData(rgba, width, height), 0, 0);
  return canvasToPng(canvas);
}

// ---------------------------------------------------------------------------------------------------------------
// PNG decoding (no canvas, no createImageBitmap). The browser decoders convert 16-bit to 8-bit, expand palettes to RGB
// and premultiply alpha, which silently corrupts label ids; so the file is parsed here (IHDR first) and the raw
// samples are mapped to ids explicitly. Inflate uses DecompressionStream('deflate') (zlib wrapper) — available in
// Chromium, Firefox, Safari and Node 22, so this decoder is also unit-tested in Node.
//
// Mapping of PNG colour type / bit depth to label ids (docs/16 §PNG import):
//   grey (0), 8/16-bit        id = sample (0..255 / 0..65535)                       mode 'grey'
//   grey (0), 1/2/4-bit       id = sample scaled to 8 bit per the PNG spec (0/1 -> 0/255)   mode 'grey'
//   indexed (3), any depth    id = palette INDEX (what Fiji/ImageJ indexed label images mean); palette colours ignored  mode 'grey'
//   grey+alpha (4), 8/16-bit  id = grey sample; alpha 0 -> background; alpha 1..max-1 -> UnsupportedPngError
//   RGB (2), 8-bit            'auto': grey mask if R=G=B everywhere, else 24-bit encoding                mode 'grey'|'rgb24'
//   RGBA (6), 8-bit           same, A=0 -> background; alpha 1..254 -> UnsupportedPngError (premultiplication would corrupt ids)
//   RGB / RGBA 16-bit         UnsupportedPngError
// tRNS and colour-management chunks (gAMA/iCCP/sRGB/cHRM) are ignored: the stored sample value is the id.
// Errors: InvalidPngError (corrupt / not a PNG), UnsupportedPngError (valid PNG that cannot be mapped to ids safely).


function pngErr(name, msg) { const e = new Error(`labels: ${msg}`); e.name = name; return e; }
const invalidPng = m => pngErr('InvalidPngError', m);
const unsupportedPng = m => pngErr('UnsupportedPngError', m);

const PNG_SIG = [137, 80, 78, 71, 13, 10, 26, 10];
const CHANNELS = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };
const VALID_DEPTHS = { 0: [1, 2, 4, 8, 16], 2: [8, 16], 3: [1, 2, 4, 8], 4: [8, 16], 6: [8, 16] };
const ADAM7 = [[0, 0, 8, 8], [4, 0, 8, 8], [0, 4, 4, 8], [2, 0, 4, 4], [0, 2, 2, 4], [1, 0, 2, 2], [0, 1, 1, 2]]; // x0,y0,dx,dy

let crcTable = null;
function crc32(bytes, start, end) {
  if (!crcTable) {
    crcTable = new Uint32Array(256);
    for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; crcTable[n] = c >>> 0; }
  }
  let c = 0xFFFFFFFF;
  for (let i = start; i < end; i++) c = crcTable[(c ^ bytes[i]) & 255] ^ (c >>> 8);
  return (c ^ 0xFFFFFFFF) >>> 0;
}

// Parses the chunk structure; validates signature, IHDR (first), CRCs, PLTE. Returns { header, palette, idat[] }.
export function parsePng(bytes) {
  if (!(bytes instanceof Uint8Array)) throw new TypeError('labels: parsePng expects a Uint8Array');
  if (bytes.length < 8 || PNG_SIG.some((b, i) => bytes[i] !== b)) throw invalidPng('not a PNG (bad signature)');
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let pos = 8, header = null, palette = null, ended = false;
  const idat = [];
  while (pos + 12 <= bytes.length) {
    const len = dv.getUint32(pos);
    const type = String.fromCharCode(bytes[pos + 4], bytes[pos + 5], bytes[pos + 6], bytes[pos + 7]);
    const dataStart = pos + 8, dataEnd = dataStart + len;
    if (dataEnd + 4 > bytes.length) throw invalidPng(`truncated ${type} chunk`);
    if (crc32(bytes, pos + 4, dataEnd) !== dv.getUint32(dataEnd)) throw invalidPng(`CRC mismatch in ${type} chunk`);
    if (!header && type !== 'IHDR') throw invalidPng('IHDR must be the first chunk');
    if (type === 'IHDR') {
      if (header || len !== 13) throw invalidPng('bad IHDR');
      header = {
        width: dv.getUint32(dataStart), height: dv.getUint32(dataStart + 4),
        bitDepth: bytes[dataStart + 8], colorType: bytes[dataStart + 9],
        compression: bytes[dataStart + 10], filter: bytes[dataStart + 11], interlace: bytes[dataStart + 12],
      };
      const h = header;
      if (!(h.colorType in VALID_DEPTHS) || !VALID_DEPTHS[h.colorType].includes(h.bitDepth)) {
        throw invalidPng(`invalid colour type ${h.colorType} / bit depth ${h.bitDepth}`);
      }
      if (h.compression !== 0 || h.filter !== 0 || h.interlace > 1) throw invalidPng('unknown compression/filter/interlace method');
      if (h.width < 1 || h.height < 1 || h.width * h.height > MAX_PNG_PIXELS) {
        throw unsupportedPng(`image ${h.width}x${h.height} outside 1..${MAX_PNG_PIXELS} pixels`);
      }
    } else if (type === 'PLTE') {
      if (len === 0 || len % 3 !== 0 || len > 768) throw invalidPng('bad PLTE length');
      palette = len / 3;
    } else if (type === 'IDAT') {
      idat.push(bytes.subarray(dataStart, dataEnd));
    } else if (type === 'IEND') { ended = true; break; }
    pos = dataEnd + 4;
  }
  if (!header) throw invalidPng('missing IHDR');
  if (!idat.length) throw invalidPng('missing IDAT');
  if (!ended) throw invalidPng('missing IEND (truncated file)');
  if (header.colorType === 3) {
    if (!palette) throw invalidPng('indexed PNG without PLTE');
    if (palette > (1 << header.bitDepth)) throw invalidPng('palette larger than bit depth allows');
  }
  return { header, palette, idat };
}

// Inflate into a buffer of exactly `expected` bytes (refuses to grow beyond it: no decompression bombs).
async function inflateExact(chunks, expected) {
  if (typeof DecompressionStream === 'undefined') throw unsupportedPng('this browser has no DecompressionStream; cannot decode PNG');
  const ds = new DecompressionStream('deflate');
  const writer = ds.writable.getWriter();
  const writing = (async () => {
    try { for (const c of chunks) await writer.write(c); await writer.close(); } catch { /* surfaced by the reader */ }
  })();
  const reader = ds.readable.getReader();
  const out = new Uint8Array(expected);
  let pos = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (pos + value.length > expected) throw invalidPng('image data longer than IHDR implies');
      out.set(value, pos); pos += value.length;
    }
  } catch (e) {
    try { await reader.cancel(); } catch { /* already errored */ }
    await writing;
    throw e && e.name === 'InvalidPngError' ? e : invalidPng(`corrupt image data (${e && e.message})`);
  }
  await writing;
  if (pos !== expected) throw invalidPng(`image data shorter than IHDR implies (${pos} < ${expected} bytes)`);
  return out;
}

function paeth(a, b, c) {
  const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
  return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
}

// Returns samples (Uint8Array for depth <= 8, Uint16Array for 16) laid out [(y*w + x) * channels + c].
async function decodeSamples(h, idat) {
  const channels = CHANNELS[h.colorType], bits = channels * h.bitDepth;
  const bppBytes = Math.max(1, Math.ceil(bits / 8));
  const passes = (h.interlace ? ADAM7 : [[0, 0, 1, 1]]).map(([x0, y0, dx, dy]) => ({
    x0, y0, dx, dy, pw: Math.ceil((h.width - x0) / dx), ph: Math.ceil((h.height - y0) / dy),
  }));
  let expected = 0;
  for (const p of passes) if (p.pw > 0 && p.ph > 0) expected += p.ph * (1 + Math.ceil(p.pw * bits / 8));
  const raw = await inflateExact(idat, expected);
  const S = h.bitDepth === 16 ? new Uint16Array(h.width * h.height * channels) : new Uint8Array(h.width * h.height * channels);
  const mask = (1 << h.bitDepth) - 1;
  const zero = new Uint8Array(Math.ceil(h.width * bits / 8));
  let off = 0;
  for (const p of passes) {
    if (p.pw <= 0 || p.ph <= 0) continue;
    const rowBytes = Math.ceil(p.pw * bits / 8);
    let prev = zero;
    for (let y = 0; y < p.ph; y++) {
      const ft = raw[off++];
      const row = raw.subarray(off, off + rowBytes);
      off += rowBytes;
      switch (ft) {
        case 0: break;
        case 1: for (let i = bppBytes; i < rowBytes; i++) row[i] = (row[i] + row[i - bppBytes]) & 255; break;
        case 2: for (let i = 0; i < rowBytes; i++) row[i] = (row[i] + prev[i]) & 255; break;
        case 3: for (let i = 0; i < rowBytes; i++) row[i] = (row[i] + (((i >= bppBytes ? row[i - bppBytes] : 0) + prev[i]) >> 1)) & 255; break;
        case 4: for (let i = 0; i < rowBytes; i++) {
          row[i] = (row[i] + paeth(i >= bppBytes ? row[i - bppBytes] : 0, prev[i], i >= bppBytes ? prev[i - bppBytes] : 0)) & 255;
        } break;
        default: throw invalidPng(`unknown filter type ${ft}`);
      }
      const outY = p.y0 + y * p.dy;
      for (let i = 0; i < p.pw; i++) {
        const base = (outY * h.width + p.x0 + i * p.dx) * channels;
        for (let c = 0; c < channels; c++) {
          const si = i * channels + c;
          let v;
          if (h.bitDepth === 8) v = row[si];
          else if (h.bitDepth === 16) v = (row[2 * si] << 8) | row[2 * si + 1];
          else { const bp = si * h.bitDepth; v = (row[bp >> 3] >> (8 - h.bitDepth - (bp & 7))) & mask; }
          S[base + c] = v;
        }
      }
      prev = row;
    }
  }
  return S;
}

function samplesToLabels(h, S, paletteSize, mode) {
  const n = h.width * h.height, { colorType: ct, bitDepth: d } = h;
  if (ct === 2 || ct === 6) {
    if (d === 16) throw unsupportedPng('16-bit RGB/RGBA PNG cannot be mapped to label ids; export labels as 16-bit greyscale, indexed or 8-bit RGB(A)');
    let rgba;
    if (ct === 6) {
      for (let j = 3; j < S.length; j += 4) {
        const a = S[j];
        if (a !== 0 && a !== 255) throw unsupportedPng(`RGBA PNG has partial alpha (${a} at pixel ${(j - 3) / 4}); label ids cannot be recovered safely — re-export with alpha 0 or 255 only`);
      }
      rgba = new Uint8ClampedArray(S.buffer, S.byteOffset, S.length);
    } else {
      rgba = new Uint8ClampedArray(n * 4);
      for (let i = 0, j = 0, k = 0; i < n; i++, j += 4, k += 3) { rgba[j] = S[k]; rgba[j + 1] = S[k + 1]; rgba[j + 2] = S[k + 2]; rgba[j + 3] = 255; }
    }
    const used = mode === 'auto' ? detectLabelMode(rgba) : mode;
    return { labels: rgbaToLabels(rgba, h.width, h.height, { mode: used }), mode: used };
  }
  if (mode === 'rgb24') throw new TypeError('labels: mode "rgb24" needs an 8-bit RGB or RGBA PNG');
  const labels = new Int32Array(n);
  if (ct === 0) {
    const mult = d < 8 ? 255 / ((1 << d) - 1) : 1;
    for (let i = 0; i < n; i++) labels[i] = S[i] * mult;
  } else if (ct === 3) {
    for (let i = 0; i < n; i++) {
      if (S[i] >= paletteSize) throw invalidPng(`palette index ${S[i]} >= palette size ${paletteSize}`);
      labels[i] = S[i];
    }
  } else { // 4: grey + alpha
    const maxA = d === 16 ? 65535 : 255;
    for (let i = 0; i < n; i++) {
      const a = S[2 * i + 1];
      if (a === 0) continue;
      if (a !== maxA) throw unsupportedPng(`grey+alpha PNG has partial alpha (${a} at pixel ${i}); label ids cannot be recovered safely`);
      labels[i] = S[2 * i];
    }
  }
  return { labels, mode: 'grey' };
}

// bytes: Uint8Array of a PNG file. Returns { labels: Int32Array, width, height, mode: 'rgb24'|'grey', colorType, bitDepth,
// interlaced, ids?: number[] (grey mode: sorted unique non-zero values) }.
export async function pngBytesToLabels(bytes, { mode = 'auto' } = {}) {
  if (!['auto', 'grey', 'rgb24'].includes(mode)) throw new TypeError(`labels: unknown mode ${mode}`);
  const { header: h, palette, idat } = parsePng(bytes);
  const S = await decodeSamples(h, idat);
  const { labels, mode: used } = samplesToLabels(h, S, palette, mode);
  const result = { labels, width: h.width, height: h.height, mode: used, colorType: h.colorType, bitDepth: h.bitDepth, interlaced: h.interlace === 1 };
  if (used === 'grey') {
    const seen = new Uint8Array(65536);
    for (let i = 0; i < labels.length; i++) seen[labels[i] & 65535] = 1;
    result.ids = [];
    for (let v = 1; v < 65536; v++) if (seen[v]) result.ids.push(v);
  }
  return result;
}

export async function pngBlobToLabels(blob, opts = {}) {
  if (typeof Blob === 'undefined' || !(blob instanceof Blob)) throw new TypeError('labels: pngBlobToLabels expects a Blob');
  return pngBytesToLabels(new Uint8Array(await blob.arrayBuffer()), opts);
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
