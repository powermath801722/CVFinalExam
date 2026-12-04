// Lumen: Canny threshold/blur sweep on samples/synthetic (SYNTHETIC) with the vendored OpenCV.js 4.12.0.
// Pipeline identical to D22: GRAY -> GaussianBlur(k, sigma 0 = auto) -> Canny(low, high, aperture 3, L2gradient).
// Metrics: edgeFraction = edge px / all px; boundary precision P2 = share of edge px within 2 px of a ground-truth
// boundary; boundary recall R2 = share of GT boundary px within 2 px of an edge px; F2 = harmonic mean.
const fs = require('fs'), zlib = require('zlib'), path = require('path');
const ROOT = require('node:path').resolve(__dirname, '../..'), DIR = ROOT + '/samples/synthetic/';
const loadOpenCV = require(ROOT + '/knowledge/_shared/load-opencv.cjs');

function decodePng(buf) {
  let off = 8, w = 0, h = 0, ctype = 0; const idat = [];
  while (off < buf.length) {
    const len = buf.readUInt32BE(off), type = buf.toString('ascii', off + 4, off + 8), d = buf.subarray(off + 8, off + 8 + len);
    if (type === 'IHDR') { w = d.readUInt32BE(0); h = d.readUInt32BE(4); if (d[8] !== 8 || d[12] !== 0) throw Error('unsupported'); ctype = d[9]; }
    if (type === 'IDAT') idat.push(d);
    off += 12 + len;
  }
  const ch = { 0: 1, 2: 3, 4: 2, 6: 4 }[ctype], raw = zlib.inflateSync(Buffer.concat(idat)), stride = w * ch, out = new Uint8Array(h * stride);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)], src = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    for (let x = 0; x < stride; x++) {
      const a = x >= ch ? out[y * stride + x - ch] : 0, b = y ? out[(y - 1) * stride + x] : 0, c = x >= ch && y ? out[(y - 1) * stride + x - ch] : 0;
      let v = src[x];
      if (f === 1) v += a; else if (f === 2) v += b; else if (f === 3) v += (a + b) >> 1;
      else if (f === 4) { const q = a + b - c, pa = Math.abs(q - a), pb = Math.abs(q - b), pc = Math.abs(q - c); v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
      out[y * stride + x] = v & 255;
    }
  }
  return { w, h, ch, data: out };
}
function labelsOf(png) { const n = png.w * png.h, L = new Int32Array(n); for (let i = 0; i < n; i++) { const s = i * png.ch; L[i] = png.data[s] + 256 * png.data[s + 1] + 65536 * png.data[s + 2]; } return L; }
function boundary(L, w, h) { // pixel of an object whose 4-neighbour has a different label (incl. background)
  const B = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * w + x, l = L[i]; if (!l) continue;
    if ((x > 0 && L[i - 1] !== l) || (x < w - 1 && L[i + 1] !== l) || (y > 0 && L[i - w] !== l) || (y < h - 1 && L[i + w] !== l)) B[i] = 1; }
  return B;
}
function distTo(cv, mask, w, h) { // L2 distance of every pixel to the nearest mask pixel
  const m = new cv.Mat(h, w, cv.CV_8UC1), d = new cv.Mat();
  try { for (let i = 0; i < w * h; i++) m.data[i] = mask[i] ? 0 : 255; cv.distanceTransform(m, d, cv.DIST_L2, 5); return Float32Array.from(d.data32F); }
  finally { m.delete(); d.delete(); }
}
function canny(cv, gray, w, h, k, low, high, l2 = false) {
  const src = cv.matFromArray(h, w, cv.CV_8UC1, gray), bl = new cv.Mat(), e = new cv.Mat();
  try {
    if (k > 1) cv.GaussianBlur(src, bl, new cv.Size(k, k), 0, 0, cv.BORDER_DEFAULT); else src.copyTo(bl);
    const t0 = process.hrtime.bigint(); cv.Canny(bl, e, low, high, 3, l2); const ms = Number(process.hrtime.bigint() - t0) / 1e6;
    return { edges: Uint8Array.from(e.data), ms };
  } finally { src.delete(); bl.delete(); e.delete(); }
}
function score(E, dB, dE, B) {
  let ne = 0, tp = 0, nb = 0, hit = 0;
  for (let i = 0; i < E.length; i++) { if (E[i]) { ne++; if (dB[i] <= 2) tp++; } if (B[i]) { nb++; if (dE[i] <= 2) hit++; } }
  const P = ne ? tp / ne : 0, R = nb ? hit / nb : 0;
  return { ef: ne / E.length, P, R, F: P + R ? 2 * P * R / (P + R) : 0 };
}

(async () => {
  const cv = await loadOpenCV();
  console.log('OpenCV', cv.getBuildInformation().match(/General configuration for OpenCV ([^\s]+)/)?.[1], 'node', process.version);
  const manifest = JSON.parse(fs.readFileSync(ROOT + '/samples/MANIFEST.json', 'utf8'));
  const entries = (manifest.images || manifest.entries || manifest);
  const conds = ['baseline', 'sparse', 'dense', 'touching', 'noisy', 'very-noisy', 'blurred', 'uneven-illumination', 'brightfield-like', 'jpeg-artifact'];
  const LH = [[10, 30], [25, 50], [25, 75], [50, 100], [50, 150], [75, 150], [100, 200], [100, 300], [150, 300]];
  const KS = [1, 3, 5, 7, 9];
  const rows = [];
  for (const c of conds) {
    let gray, w = 512, h = 512;
    if (c === 'jpeg-artifact') gray = new Uint8Array(fs.readFileSync(__dirname + '/jpeg-artifact_s1.gray'));
    else { const p = decodePng(fs.readFileSync(DIR + c + '_s1.png')); if (p.ch !== 1) throw Error('not gray'); gray = p.data; w = p.w; h = p.h; }
    const L = labelsOf(decodePng(fs.readFileSync(DIR + c + '_s1_labels.png'))), B = boundary(L, w, h), dB = distTo(cv, B, w, h);
    for (const k of KS) for (const [lo, hi] of LH) {
      const { edges, ms } = canny(cv, gray, w, h, k, lo, hi);
      const dE = distTo(cv, edges, w, h), s = score(edges, dB, dE, B);
      rows.push({ c, k, lo, hi, ...s, ms });
    }
  }
  fs.writeFileSync(__dirname + '/sweep.json', JSON.stringify(rows));
  // L2gradient check at the recommended defaults
  console.log('rows', rows.length);
})();
