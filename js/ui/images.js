// js/ui/images.js — image import (sniffing, SHA-256 duplicate check), decoding to canvas, thumbnails.
// Stored blobs are only ever decoded with createImageBitmap — never opened through an object URL (Probe note).
import * as db from '../db.js';
import { sha256Hex } from '../provenance.js';
import { h } from './dom.js';

export const MAX_PIXELS = 64e6;       // refuse > 64 Mpx from the PNG/JPEG header before decoding (headerSize); the decoded size is re-checked afterwards
export const MAX_FILE_BYTES = 128 * 1024 * 1024;

const namedErr = (name, message, extra) => Object.assign(new Error(message), { name }, extra || {});

/** Identify a file from its magic bytes (the claimed MIME type is never trusted). */
export function sniffImage(b) {
  const u = b instanceof Uint8Array ? b : new Uint8Array(b);
  const eq = (sig, off = 0) => sig.every((v, i) => u[off + i] === v);
  if (eq([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) {
    return { kind: 'png', bitDepth: u[24], colorType: u[25], mime: 'image/png' };
  }
  if (eq([0xff, 0xd8, 0xff])) return { kind: 'jpeg', bitDepth: 8, mime: 'image/jpeg' };
  if (eq([0x49, 0x49, 0x2a, 0x00]) || eq([0x4d, 0x4d, 0x00, 0x2a]) || eq([0x49, 0x49, 0x2b, 0x00])) return { kind: 'tiff' };
  if (eq([0x47, 0x49, 0x46, 0x38])) return { kind: 'gif' };
  if (eq([0x52, 0x49, 0x46, 0x46]) && eq([0x57, 0x45, 0x42, 0x50], 8)) return { kind: 'webp' };
  if (eq([0x42, 0x4d])) return { kind: 'bmp' };
  return { kind: 'unknown' };
}

/** Width/height from the file header (PNG IHDR, JPEG SOFn) without decoding; null when not found. */
export function headerSize(u, kind) {
  if (kind === 'png') return u.length >= 24 ? { width: ((u[16] << 24) | (u[17] << 16) | (u[18] << 8) | u[19]) >>> 0, height: ((u[20] << 24) | (u[21] << 16) | (u[22] << 8) | u[23]) >>> 0 } : null;
  if (kind === 'jpeg') {
    let i = 2;
    while (i + 9 < u.length) {
      if (u[i] !== 0xff) { i++; continue; }
      const m = u[i + 1];
      if (m === 0xff) { i++; continue; }
      if (m === 0xd8 || m === 0x01 || (m >= 0xd0 && m <= 0xd7)) { i += 2; continue; }
      const len = (u[i + 2] << 8) | u[i + 3];
      if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return { height: (u[i + 5] << 8) | u[i + 6], width: (u[i + 7] << 8) | u[i + 8] };
      i += 2 + len;
    }
  }
  return null;
}

/** Validate + decode a File for import. Returns { blob, width, height, sha256 }. Throws DecodeError / UnsupportedImageError. */
export async function prepareImageFile(file) {
  if (file.size > MAX_FILE_BYTES) throw namedErr('UnsupportedImageError', 'file is larger than 128 MB', { what: 'files larger than 128 MB are' });
  const bytes = new Uint8Array(await file.arrayBuffer());
  const s = sniffImage(bytes);
  if (s.kind === 'tiff') throw namedErr('UnsupportedImageError', 'TIFF', { what: 'TIFF files are' });
  if (s.kind === 'png' && s.bitDepth === 16) throw namedErr('UnsupportedImageError', '16-bit', { what: '16-bit images are' });
  if (s.kind === 'gif' || s.kind === 'webp' || s.kind === 'bmp') { const nm = { gif: 'GIF', webp: 'WebP', bmp: 'BMP' }[s.kind]; throw namedErr('UnsupportedImageError', nm, { what: `${nm} files are` }); }
  if (s.kind !== 'png' && s.kind !== 'jpeg') throw namedErr('DecodeError', 'not a PNG or JPEG file');
  const dims = headerSize(bytes, s.kind);   // refuse oversize images from the header, BEFORE any decoding
  if (dims && dims.width * dims.height > MAX_PIXELS) throw namedErr('UnsupportedImageError', 'too large', { what: `images above ${MAX_PIXELS / 1e6} megapixels are` });
  const blob = new Blob([bytes], { type: s.mime }); // sniffed type, not the claimed one
  let bmp;
  try { bmp = await createImageBitmap(blob, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' }); } catch { throw namedErr('DecodeError', 'decode failed'); }
  const { width, height } = bmp; bmp.close();
  if (width * height > MAX_PIXELS) throw namedErr('UnsupportedImageError', 'too large', { what: `images above ${MAX_PIXELS / 1e6} megapixels are` });
  return { blob, width, height, sha256: await sha256Hex(blob) };
}

/** Import files into a project. onItem(name, status) is called as each file progresses. */
export async function importFiles(files, projectId, metadata, onItem = () => {}) {
  const existing = await db.listImages(projectId);
  const bySha = new Map(existing.map(i => [i.sha256, i.name]));
  const out = { imported: [], skipped: [], failed: [] };
  for (const file of files) {
    const name = file.name || 'image';
    onItem(name, 'Hashing…');
    try {
      const prep = await prepareImageFile(file);
      if (bySha.has(prep.sha256)) { out.skipped.push(name); onItem(name, `Skipped: duplicate of “${bySha.get(prep.sha256)}” (same SHA-256)`); continue; }
      const rec = await db.addImage({ projectId, blob: prep.blob, name, width: prep.width, height: prep.height, metadata });
      bySha.set(rec.sha256, rec.name);
      out.imported.push(rec); onItem(name, 'Imported');
    } catch (e) {
      out.failed.push({ name, error: e });
      const reason = e && e.name === 'UnsupportedImageError' ? `${e.what || 'this format is'} not supported in this version. 8-bit PNG or JPEG only — convert it first, then import it again.`
        : e && e.name === 'DecodeError' ? 'could not be read as an 8-bit PNG or JPEG image.' : String(e && e.message || e);
      onItem(name, `Not imported: ${reason}`);
    }
  }
  return out;
}

/** Decode a stored original into a canvas (original resolution). */
export async function blobToCanvas(blob) {
  const bmp = await createImageBitmap(blob, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
  const c = document.createElement('canvas');
  c.width = bmp.width; c.height = bmp.height;
  c.getContext('2d').drawImage(bmp, 0, 0);
  const out = { canvas: c, width: bmp.width, height: bmp.height };
  bmp.close();
  return out;
}

/** Small thumbnail canvas for lists. Falls back to an empty box if the blob cannot be decoded. */
export async function thumbCanvas(blob, alt, size = 128) {
  const c = h('canvas', { class: 'thumb', role: 'img', 'aria-label': alt, width: size, height: size });
  try {
    const bmp = await createImageBitmap(blob);
    const k = Math.min(size / bmp.width, size / bmp.height);
    const w = Math.max(1, Math.round(bmp.width * k)), hh = Math.max(1, Math.round(bmp.height * k));
    c.width = w; c.height = hh;
    c.getContext('2d').drawImage(bmp, 0, 0, w, hh);
    bmp.close();
  } catch { /* leave blank */ }
  return c;
}

/** ImageData of a stored original at its natural size (for QC / reference sizes). */
export async function blobSize(blob) {
  const bmp = await createImageBitmap(blob);
  const r = { width: bmp.width, height: bmp.height }; bmp.close(); return r;
}
