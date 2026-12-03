// M9 reference implementation (docs/algorithm-decisions.md §8 d, decision D17) + conformance check. Lumen.
// Usage (cwd = scratch dir prepared with gen_nu.py + decode_nu.py):  node <repo>/tests/adversarial/lumen/nu/m9_conformance.mjs
//   1. verifies m9Reference() reproduces the nu2.mjs measurement (falloff grid, 135 SYNTHETIC tuning images, seeds 21–23);
//   2. if P.qualityMetrics returns `nonUniformity`, compares it with the reference and with the acceptance criteria.
import {createRequire} from 'module'; const require=createRequire(import.meta.url);
const fs=require('fs'); const P=require('../../../../js/vision/pipeline.js');
const cv=await require('../../../../knowledge/_shared/load-opencv.cjs')();

/** Reference M9. gray: cv.Mat 8UC1, objects BRIGHT. Returns {nonUniformity, nonUniformityF, tiles}. Caller owns gray. */
export function m9Reference(cv, gray, radius) {
  const W = gray.cols, H = gray.rows, T = [], t = m => (T.push(m), m);
  try {
    const k = t(cv.getStructuringElement(cv.MORPH_ELLIPSE, new cv.Size(2 * radius + 1, 2 * radius + 1)));
    const op = t(new cv.Mat()); cv.morphologyEx(gray, op, cv.MORPH_OPEN, k);              // step 1: opening
    const th = t(new cv.Mat()); cv.subtract(gray, op, th);                                 //         top-hat (saturating)
    const sm = t(new cv.Mat()); cv.GaussianBlur(th, sm, new cv.Size(0, 0), 1, 1, cv.BORDER_REFLECT);   // step 2
    const bin = t(new cv.Mat()); cv.threshold(sm, bin, 0, 255, cv.THRESH_BINARY | cv.THRESH_OTSU);
    const td = Uint8Array.from(th.data), bd = Uint8Array.from(bin.data);                  // copy out (heap growth)
    const G = 8, pts = [];
    for (let ty = 0; ty < G; ty++) for (let tx = 0; tx < G; tx++) {                        // step 3: tiles
      const x0 = Math.floor(tx * W / G), x1 = Math.floor((tx + 1) * W / G), y0 = Math.floor(ty * H / G), y1 = Math.floor((ty + 1) * H / G);
      const v = [];
      for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { const p = y * W + x; if (bd[p]) v.push(td[p]); }
      if (v.length >= 30) { v.sort((a, b) => a - b); pts.push([2 * (tx + 0.5) / G - 1, 2 * (ty + 0.5) / G - 1, v[Math.floor(0.9 * (v.length - 1))]]); }
    }
    const out = { nonUniformity: null, nonUniformityF: null, tiles: pts.length };
    if (pts.length < 16) return out;                                                       // step 4
    const feat = (u, w) => [1, u, w, u * u, u * w, w * w];
    const A = Array.from({ length: 6 }, () => new Array(6).fill(0)), b = new Array(6).fill(0);
    for (const [u, w, y] of pts) { const f = feat(u, w); for (let i = 0; i < 6; i++) { b[i] += f[i] * y; for (let j = 0; j < 6; j++) A[i][j] += f[i] * f[j]; } }
    for (let i = 0; i < 6; i++) {                                                          // Gaussian elimination, partial pivoting
      let m = i; for (let r = i + 1; r < 6; r++) if (Math.abs(A[r][i]) > Math.abs(A[m][i])) m = r;
      [A[i], A[m]] = [A[m], A[i]]; [b[i], b[m]] = [b[m], b[i]];
      if (Math.abs(A[i][i]) < 1e-12) return out;
      for (let r = i + 1; r < 6; r++) { const f = A[r][i] / A[i][i]; for (let c = i; c < 6; c++) A[r][c] -= f * A[i][c]; b[r] -= f * b[i]; }
    }
    const c = new Array(6).fill(0);
    for (let i = 5; i >= 0; i--) { let s = b[i]; for (let j = i + 1; j < 6; j++) s -= A[i][j] * c[j]; c[i] = s / A[i][i]; }
    const fit = (u, w) => feat(u, w).reduce((s, f, k) => s + c[k] * f, 0);
    const n = pts.length, ym = pts.reduce((s, p) => s + p[2], 0) / n;                      // step 5: F statistic
    let ssT = 0, ssR = 0; for (const [u, w, y] of pts) { ssT += (y - ym) ** 2; ssR += (y - fit(u, w)) ** 2; }
    let mn = Infinity, mx = -Infinity;                                                     // step 6: NU on 33×33 grid
    for (let i = 0; i <= 32; i++) for (let j = 0; j <= 32; j++) { const s = fit(-1 + i / 16, -1 + j / 16); if (s < mn) mn = s; if (s > mx) mx = s; }
    if (!(mx > 0) || !(ssR > 0)) return out;
    out.nonUniformity = 1 - Math.max(mn, 0) / mx;
    out.nonUniformityF = ((ssT - ssR) / 5) / (ssR / Math.max(1, n - 6));
    return out;
  } finally { T.forEach(m => m.delete()); }
}

const meta = JSON.parse(fs.readFileSync('raw/meta.json'));
const rows = [];
for (const [name, e] of Object.entries(meta)) {
  if (!/^f\d\d_[a-z0-9]+$/.test(e.cond || '') || e.cond.endsWith('x')) continue;
  const data = new Uint8ClampedArray(fs.readFileSync(`raw/${name}.rgba`)); const img = { data, width: e.w, height: e.h };
  const rgba = cv.matFromImageData(img), g = new cv.Mat(); cv.cvtColor(rgba, g, cv.COLOR_RGBA2GRAY);
  const ref = m9Reference(cv, g, 25); rgba.delete(); g.delete();
  const q = P.qualityMetrics(cv, img, {});
  rows.push({ name, f: +e.cond.slice(1, 3) / 100, ref, impl: 'nonUniformity' in q ? { nu: q.nonUniformity, F: q.nonUniformityF } : null });
}
if (process.env.M9_DUMP) fs.writeFileSync(process.env.M9_DUMP, JSON.stringify(rows));   // optional per-image dump
const fire = (nu, F) => typeof nu === 'number' && typeof F === 'number' && nu > 0.35 && F > 5;
const report = (label, get) => {
  const by = f => rows.filter(r => r.f === f), cnt = f => by(f).filter(r => { const [a, b] = get(r); return fire(a, b); }).length + '/' + by(f).length;
  console.log(label.padEnd(28), 'rule NU>0.35 & F>5 | f0 (false alarms)', cnt(0), '| f0.15', cnt(0.15), '| f0.3', cnt(0.3), '| f0.45', cnt(0.45), '| f0.6', cnt(0.6));
};
console.log('SYNTHETIC tuning seeds 21-23,', rows.length, 'images; pipeline', P.VERSION);
const mean = (f, k) => { const v = rows.filter(r => r.f === f).map(r => r.ref[k]).filter(x => x != null); return (v.reduce((a, b) => a + b, 0) / v.length).toFixed(3); };
console.log('reference mean NU by falloff:', [0, 0.15, 0.3, 0.45, 0.6].map(f => `f${f}=${mean(f, 'nonUniformity')}`).join(' '), '| min tiles', Math.min(...rows.map(r => r.ref.tiles)));
report('reference (spec)', r => [r.ref.nonUniformity, r.ref.nonUniformityF]);
if (rows.every(r => r.impl)) {
  let dmax = 0, dFmax = 0, nullMismatch = 0;
  for (const r of rows) { if ((r.impl.nu == null) !== (r.ref.nonUniformity == null)) { nullMismatch++; continue; }
    if (r.impl.nu != null) { dmax = Math.max(dmax, Math.abs(r.impl.nu - r.ref.nonUniformity)); dFmax = Math.max(dFmax, Math.abs(r.impl.F - r.ref.nonUniformityF) / Math.max(1, r.ref.nonUniformityF)); } }
  report('pipeline qualityMetrics', r => [r.impl.nu, r.impl.F]);
  console.log('pipeline vs reference: max |ΔNU|', dmax.toFixed(4), '| max rel ΔF', dFmax.toFixed(4), '| null mismatches', nullMismatch);
  const ok = nullMismatch === 0 && dmax <= 0.02;
  console.log(ok ? 'CONFORMANCE: PASS (|ΔNU| ≤ 0.02, no null mismatch)' : 'CONFORMANCE: FAIL');
} else console.log('pipeline qualityMetrics has no nonUniformity field yet → conformance not checked');
