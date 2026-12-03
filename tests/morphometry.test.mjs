// Morphometry unit tests (Euler). Run: node --test tests/morphometry.test.mjs
// Every image here is SYNTHETIC: shapes of known geometry rendered in JS or with cv.circle / cv.ellipse / cv.rectangle.
// Each pinned number comes from Euler's review probes (OpenCV.js 4.12.0 vendored, Node). Its derivation is in
// docs/22-mathematical-reference.md §"Morphometry: measured grid biases". The tests check the analytic value where one
// exists, and otherwise PIN the measured grid bias so that a change in definition or convention shows up as a failure.
// D9 (majorAxis/minorAxis) and D10 (pixel-based solidity) are docs/decision-log.md decisions, implemented by Iris
// in js/vision/pipeline.js (D10 hull rasterised with fillConvexPoly; the pinned solidity values depend on that).
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const loadOpenCV = require('../knowledge/_shared/load-opencv.cjs');
const P = require('../js/vision/pipeline.js');

let cv;
before(async () => { cv = await loadOpenCV(); });

// Measurement-only config: no preprocessing, global threshold 127, no morphology, no size filter, connected components.
const PLAIN = Object.freeze({
  background: { method: 'none' }, denoise: { method: 'none' }, threshold: { method: 'global', value: 127 },
  morphology: { openRadius: 0, closeRadius: 0, fillHoles: false, minArea: 0, removeBorder: false },
  instance: { method: 'cc' },
});
const cfg = (over = {}) => ({
  ...PLAIN, ...over,
  morphology: { ...PLAIN.morphology, ...(over.morphology || {}) },
  threshold: { ...PLAIN.threshold, ...(over.threshold || {}) },
});
const run = (img, over) => P.analyze(cv, img, cfg(over));
const one = (img, over) => { const r = run(img, over); assert.equal(r.count, 1, 'exactly one object'); return r.objects[0]; };

/** Image from a predicate fn(x, y) -> grey value. */
function fromFn(W, H, fn) {
  const d = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const v = fn(x, y), i = 4 * (y * W + x); d[i] = d[i + 1] = d[i + 2] = v; d[i + 3] = 255; }
  return { data: d, width: W, height: H };
}
/** Image drawn with OpenCV primitives onto an 8UC1 canvas (the Mat is deleted in finally). */
function fromCv(W, H, draw) {
  const m = new cv.Mat(H, W, cv.CV_8UC1, new cv.Scalar(0));
  try {
    draw(m);
    const d = new Uint8ClampedArray(W * H * 4);
    for (let i = 0; i < W * H; i++) { d[4 * i] = d[4 * i + 1] = d[4 * i + 2] = m.data[i]; d[4 * i + 3] = 255; }
    return { data: d, width: W, height: H };
  } finally { m.delete(); }
}
/** Gauss-digitised disc: pixel (x,y) is inside iff (x−cx)² + (y−cy)² ≤ r² (pixel centres at integer coordinates). */
const gaussDisc = (S, cx, cy, r, v = 255) => fromFn(S, S, (x, y) => ((x - cx) ** 2 + (y - cy) ** 2 <= r * r ? v : 0));
const close = (actual, expected, tol, msg) => assert.ok(Math.abs(actual - expected) <= tol, `${msg}: ${actual} vs ${expected} ± ${tol}`);
const WHITE = () => new cv.Scalar(255);

// ------------------------------------------------------------------ area, perimeter, circularity: discs
test('disc perimeter: 8-connected centre-contour bias +4.95% measured at r = 5, 10, 20, 50 (synthetic)', () => {
  for (const r of [5, 10, 20, 50]) {
    const S = 2 * r + 21, o = one(fromCv(S, S, m => cv.circle(m, new cv.Point(S >> 1, S >> 1), r, WHITE(), -1)));
    close(o.perimeter / (2 * Math.PI * r) - 1, 0.0495, 0.001, `perimeter bias r=${r}`);
  }
});

test('disc area: pixel count within 2% of πr² for r ≥ 10; eqDiameter = √(4A/π) (synthetic)', () => {
  for (const r of [10, 15, 20, 40]) {
    const S = 2 * r + 20, o = one(gaussDisc(S, S / 2, S / 2, r));
    close(o.area / (Math.PI * r * r), 1, 0.02, `area r=${r}`);
    close(o.eqDiameter, Math.sqrt(4 * o.area / Math.PI), 1e-9, 'eqDiameter formula');
  }
  // r = 8 is outside the ±2% band (measured −2.0%): the tolerance holds only from r = 10.
  close(one(gaussDisc(36, 18, 18, 8)).area / (Math.PI * 64), 0.9798, 0.0005, 'area r=8 (pinned)');
});

test('disc circularity series (integer centre) ≈ 0.91 plateau, NOT 1 (synthetic)', () => {
  const pinned = { 5: 0.936, 10: 0.916, 20: 0.908, 40: 0.908 };
  for (const [r, c] of Object.entries(pinned)) {
    const S = 2 * r + 20, o = one(gaussDisc(S, S / 2, S / 2, +r));
    close(o.circularity, c, 0.002, `circularity r=${r}`);
  }
});

test('disc circularity depends on sub-pixel phase; exceeds 1 for non-small discs at half-pixel centre (synthetic)', () => {
  const pinned = { 5: 1.025, 8: 1.020, 10: 0.961, 20: 0.937 };
  for (const [r, c] of Object.entries(pinned)) {
    const S = 2 * r + 20, o = one(gaussDisc(S, S / 2 + 0.5, S / 2 + 0.5, +r));
    close(o.circularity, c, 0.002, `half-pixel circularity r=${r}`);
  }
  const o5 = one(gaussDisc(30, 15.5, 15.5, 5));
  assert.ok(o5.circularity > 1 && o5.small === false, 'circularity > 1 on an object not flagged small');
});

// ------------------------------------------------------------------ squares
test('axis-aligned squares: circularity inflated at small n (true π/4 = 0.785); 1-px object → null (synthetic)', () => {
  const pinned = { 10: 0.970, 20: 0.870, 50: 0.818, 100: 0.801 };
  for (const [n, c] of Object.entries(pinned)) {
    const N = +n, S = N + 20;
    const o = one(fromCv(S, S, m => cv.rectangle(m, new cv.Point(10, 10), new cv.Point(9 + N, 9 + N), WHITE(), -1)));
    assert.equal(o.area, N * N);
    close(o.perimeter, 4 * (N - 1), 1e-9, `perimeter = 4(n−1) through pixel centres, n=${N}`);
    close(o.circularity, c, 0.002, `square circularity n=${N}`);
    assert.equal(o.extent, 1); assert.equal(o.aspectRatio, 1);
  }
  // Ranking inversion: a 10-px square reads rounder than an r = 5 disc.
  const sq = one(fromCv(30, 30, m => cv.rectangle(m, new cv.Point(10, 10), new cv.Point(19, 19), WHITE(), -1)));
  const disc = one(gaussDisc(30, 15, 15, 5));
  assert.ok(sq.circularity > disc.circularity, 'square n=10 > disc r=5 (documented bias)');
  const px = one(fromFn(20, 20, (x, y) => (x === 5 && y === 5 ? 255 : 0)));
  assert.equal(px.perimeter, 0); assert.equal(px.circularity, null);
  assert.equal(px.aspectRatio, 1); assert.equal(px.eccentricity, 0); assert.equal(px.small, true);
});

// ------------------------------------------------------------------ rings / holes
test('ring R=30, r=15: fillHoles false vs true — area, outer-only perimeter, circularity (synthetic)', () => {
  const img = fromCv(100, 100, m => { cv.circle(m, new cv.Point(50, 50), 30, WHITE(), -1); cv.circle(m, new cv.Point(50, 50), 15, new cv.Scalar(0), -1); });
  const open = one(img, { morphology: { fillHoles: false } });
  const filled = one(img, { morphology: { fillHoles: true } });
  assert.equal(open.area, 2112); assert.equal(filled.area, 2821);
  close(open.perimeter / (2 * Math.PI * 30), 1.0495, 0.001, 'outer-only perimeter (holes add nothing)');
  assert.equal(open.perimeter, filled.perimeter);
  close(open.circularity, 0.678, 0.002, 'ring circularity');
  close(filled.circularity, 0.906, 0.002, 'filled circularity');
});

// ------------------------------------------------------------------ moment ellipse
test('ellipse 60×30 orientation sweep: degrees in (−90, 90], +x toward +y (y down); AR and eccentricity (synthetic)', () => {
  // cv.ellipse with axes (60,30) renders effective semi-axes ≈ 60.5 × 30.5 → AR 1.984, ecc 0.8645.
  const wrap = a => { let w = ((a + 90) % 180 + 180) % 180 - 90; return w === -90 ? 90 : w; };
  for (const th of [0, 30, 45, 60, 89, 90, 120, -30, 135]) {
    const o = one(fromCv(200, 200, m => cv.ellipse(m, new cv.Point(100, 100), new cv.Size(60, 30), th, 0, 360, WHITE(), -1)));
    close(o.orientation, wrap(th), 0.1, `orientation θ=${th}`);
    assert.ok(o.orientation > -90 && o.orientation <= 90, 'range (−90, 90]');
    close(o.aspectRatio, 1.984, 0.008, `AR θ=${th}`);
    close(o.eccentricity, 0.8645, 0.002, `eccentricity θ=${th}`);
    close(o.eccentricity, Math.sqrt(1 - 1 / o.aspectRatio ** 2), 1e-9, 'ecc = √(1 − (b/a)²)');
    close(o.cx, 100, 0.05, 'cx (cv.ellipse raster asymmetry ≤ 0.04 px)'); close(o.cy, 100, 0.05, 'cy');
  }
});

test('1/12 pixel-extent convention: 26-px line has AR exactly 26; discs AR 1, ecc 0 (synthetic)', () => {
  const line = one(fromFn(40, 40, (x, y) => (y === 10 && x >= 5 && x <= 30 ? 255 : 0)));
  close(line.aspectRatio, 26, 1e-9, 'line AR'); assert.equal(line.orientation, 0);
  for (const r of [5, 20]) { const o = one(gaussDisc(2 * r + 20, r + 10, r + 10, r)); close(o.aspectRatio, 1, 1e-9, 'disc AR'); close(o.eccentricity, 0, 1e-6, 'disc ecc'); }
});

test('D9: majorAxis/minorAxis = 4√λ·scale, ratio = aspectRatio, µm variants (synthetic)', () => {
  const e = one(fromCv(200, 200, m => cv.ellipse(m, new cv.Point(100, 100), new cv.Size(60, 30), 30, 0, 360, WHITE(), -1)),
    { calibration: { umPerPixel: 0.5 } });
  assert.equal(typeof e.majorAxis, 'number', 'majorAxis present (D9)');
  assert.equal(typeof e.minorAxis, 'number', 'minorAxis present (D9)');
  close(e.majorAxis, 121, 1.5, 'major ≈ 2·60.5'); close(e.minorAxis, 61, 1.5, 'minor ≈ 2·30.5');
  close(e.majorAxis / e.minorAxis, e.aspectRatio, 1e-9, 'major/minor = AR');
  close(e.majorAxisUm, e.majorAxis * 0.5, 1e-9, 'majorAxisUm'); close(e.minorAxisUm, e.minorAxis * 0.5, 1e-9, 'minorAxisUm');
  const line = one(fromFn(40, 40, (x, y) => (y === 10 && x >= 5 && x <= 30 ? 255 : 0)));
  close(line.majorAxis, 4 * Math.sqrt(676 / 12), 1e-9, 'line major = 4√(L²/12)');
  close(line.minorAxis, 4 * Math.sqrt(1 / 12), 1e-9, 'line minor = 4√(1/12)');
  const d = one(gaussDisc(60, 30, 30, 20));
  close(d.majorAxis, 40, 0.4, 'disc major ≈ 2r'); close(d.minorAxis, 40, 0.4, 'disc minor ≈ 2r');
  const u = one(gaussDisc(60, 30, 30, 20));
  assert.equal(u.majorAxisUm, undefined); assert.equal(u.minorAxisUm, undefined);
  // Downsampled: lengths in original pixels.
  const big = gaussDisc(400, 200, 200, 40, 200);
  const ds = one(big, { maxSide: 200, threshold: { value: 99 } });
  assert.equal(ds.majorAxis !== undefined, true);
  close(ds.majorAxis, 80, 1.5, 'major in original px after ×2 downsampling');
});

// ------------------------------------------------------------------ solidity (D10)
test('D10: solidity = pixel area / rasterised hull pixels — ring, thin L, thick L (synthetic)', () => {
  const ring = one(fromCv(100, 100, m => { cv.circle(m, new cv.Point(50, 50), 30, WHITE(), -1); cv.circle(m, new cv.Point(50, 50), 15, new cv.Scalar(0), -1); }));
  close(ring.solidity, 0.734, 0.005, 'ring solidity (continuum 0.75; polygon/polygon gave 0.980)');
  const L1 = one(fromCv(40, 40, m => { cv.line(m, new cv.Point(5, 30), new cv.Point(30, 30), WHITE(), 1); cv.line(m, new cv.Point(5, 5), new cv.Point(5, 30), WHITE(), 1); }));
  assert.equal(L1.area, 51);
  close(L1.solidity, 0.145, 0.005, '1-px L solidity (polygon/polygon gave 0.0016)');
  const L6 = one(fromCv(40, 40, m => { cv.rectangle(m, new cv.Point(5, 25), new cv.Point(30, 30), WHITE(), -1); cv.rectangle(m, new cv.Point(5, 5), new cv.Point(10, 30), WHITE(), -1); }));
  assert.equal(L6.area, 276);
  close(L6.solidity, 0.592, 0.005, '6-px L solidity (continuum ≈ 0.58)');
});

test('D10: solidity of convex shapes ≤ 1, size-dependent for digital discs, 1 for squares (synthetic)', () => {
  const pinned = { 3: 0.829, 5: 0.910, 10: 0.941, 20: 0.969, 50: 0.988 };   // pixel / fillConvexPoly hull pixels (D10 as implemented)
  for (const [r, s] of Object.entries(pinned)) {
    const R = +r, S = 2 * R + 21, o = one(fromCv(S, S, m => cv.circle(m, new cv.Point(R + 10, R + 10), R, WHITE(), -1)));
    assert.ok(o.solidity > 0 && o.solidity <= 1);
    close(o.solidity, s, 0.005, `disc solidity r=${R}`);
  }
  const sq = one(fromCv(40, 40, m => cv.rectangle(m, new cv.Point(10, 10), new cv.Point(29, 29), WHITE(), -1)));
  close(sq.solidity, 1, 1e-9, 'square solidity');
});

// ------------------------------------------------------------------ downsampling and calibration
test('downsampling: scale recorded; area/length/centroid/bbox in ORIGINAL pixels; circularity not resolution-invariant (synthetic)', () => {
  const big = fromFn(600, 400, (x, y) => ((x - 150) ** 2 + (y - 100) ** 2 <= 1600 ? 200 : 0));
  const full = one(big);
  assert.equal(full.area, 5025); close(full.circularity, 0.908, 0.002, 'full-res circularity');
  const pinnedCirc = { 300: 0.951, 200: 0.962, 150: 0.997 };
  for (const [ms, c] of Object.entries(pinnedCirc)) {
    const r = run(big, { maxSide: +ms, threshold: { value: 99 } });
    assert.equal(r.count, 1);
    const o = r.objects[0], s = r.scale;
    assert.equal(s, 600 / +ms, 'scale = original / analysis');
    close(o.area / full.area, 1, 0.015, `area ×${s}`);
    close(o.eqDiameter / full.eqDiameter, 1, 0.01, `eqDiameter ×${s}`);
    assert.ok(o.perimeter <= full.perimeter && o.perimeter >= 0.95 * full.perimeter, `perimeter ×${s}: ${o.perimeter}`);
    close(o.cx, 150, 0.3, `cx ×${s}`); close(o.cy, 100, 0.3, `cy ×${s}`);
    for (const v of o.bbox) close(v / s, Math.round(v / s), 1e-9, 'bbox on the analysis grid × scale');
    close(o.integratedIntensity / full.integratedIntensity, 1, 0.025, `integrated intensity ×${s}`);
    close(o.circularity, c, 0.002, `circularity drift ×${s}`);
    assert.equal(o.small, false);
  }
});

test('calibration: µm² = px² × s², µm = px × s; absent when uncalibrated (synthetic)', () => {
  const img = gaussDisc(100, 50, 50, 20);
  const o = one(img, { calibration: { umPerPixel: 0.25 } });
  close(o.areaUm2, o.area * 0.0625, 1e-9, 'areaUm2');
  close(o.perimeterUm, o.perimeter * 0.25, 1e-9, 'perimeterUm');
  close(o.eqDiameterUm, o.eqDiameter * 0.25, 1e-9, 'eqDiameterUm');
  close(o.eqDiameterUm, Math.sqrt(4 * o.areaUm2 / Math.PI), 1e-9, 'eqDiameterUm consistent with areaUm2');
  const u = one(img);
  assert.equal(u.areaUm2, undefined); assert.equal(u.perimeterUm, undefined); assert.equal(u.eqDiameterUm, undefined);
  // Downsampled + calibrated: µm fields use original-pixel values × s.
  const big = fromFn(600, 400, (x, y) => ((x - 150) ** 2 + (y - 100) ** 2 <= 1600 ? 200 : 0));
  const r = run(big, { maxSide: 300, threshold: { value: 99 }, calibration: { umPerPixel: 0.25 } });
  const d = r.objects[0];
  close(d.areaUm2, d.area * 0.0625, 1e-9, 'downsampled areaUm2');
  close(d.areaUm2, Math.PI * 100, 0.02 * Math.PI * 100, 'disc r = 10 µm → ≈ 314 µm²');
});

// ------------------------------------------------------------------ morphology operations
test('opening with ellipse SE radius r removes structures ≤ 2r px wide, keeps 2r+1 (synthetic)', () => {
  for (const r of [1, 2, 3]) {
    const widths = Array.from({ length: 2 * r + 2 }, (_, i) => i + 1);
    const img = fromFn(200, 60, (x, y) => {
      let xx = 5; for (const w of widths) { if (x >= xx && x < xx + w && y >= 10 && y < 50) return 255; xx += w + 8; } return 0;
    });
    const res = run(img, { morphology: { openRadius: r } });
    assert.deepEqual(res.objects.map(o => o.bbox[2]), [2 * r + 1, 2 * r + 2], `open r=${r}`);
    const speck = run(fromFn(40, 40, (x, y) => ((x === 10 && y === 10) || (x - 25) ** 2 + (y - 25) ** 2 <= 64 ? 255 : 0)), { morphology: { openRadius: r } });
    assert.equal(speck.count, 1, '1-px speck removed, r=8 disc kept');
    assert.ok(speck.objects[0].area >= 190, 'disc area preserved within ~1%');
  }
});

test('closing radius 2 bridges gaps ≤ 4 px, not 5 (synthetic)', () => {
  for (const [g, n] of [[1, 1], [4, 1], [5, 2]]) {
    const img = fromFn(80, 40, (x, y) => (y >= 10 && y < 30 && ((x >= 5 && x < 30) || (x >= 30 + g && x < 55 + g)) ? 255 : 0));
    assert.equal(run(img, { morphology: { closeRadius: 2 } }).count, n, `gap ${g}`);
  }
});

test('fillHoles fills enclosed background; holes kept when disabled (synthetic)', () => {
  const ring = fromFn(30, 30, (x, y) => ((x >= 5 && x <= 15 && y >= 5 && y <= 15) && !(x >= 7 && x <= 13 && y >= 7 && y <= 13) ? 255 : 0));
  assert.equal(one(ring, { morphology: { fillHoles: true } }).area, 121);
  assert.equal(one(ring, { morphology: { fillHoles: false } }).area, 121 - 49);
});

test('minArea after watershed DELETES a small fragment (pixels not merged into neighbour) (synthetic)', () => {
  // The split sizes depend on the watershed implementation (pipeline 1.0.0 with cv.watershed gave 1177/331; 1.1.0 with the
  // D11 markers and D12 Meyer flood gives 1265/243), so the test derives the fragment size from the minArea = 0 run and
  // pins only the deletion semantics and the mask size.
  const img = fromFn(100, 60, (x, y) => ((x - 30) ** 2 + (y - 30) ** 2 <= 400 || (x - 58) ** 2 + (y - 30) ** 2 <= 81 ? 255 : 0));
  const ws = { instance: { method: 'watershed', alpha: 0.4, smoothSigma: 1 } };
  const nz = a => a.reduce((s, v) => s + (v ? 1 : 0), 0);
  const all = run(img, { ...ws, morphology: { minArea: 0 } });
  assert.equal(all.count, 2, 'two touching discs split into two instances');
  assert.equal(nz(all.labels), 1508, 'union of instances = mask');
  const areas = all.objects.map(o => o.area), small = Math.min(...areas), large = Math.max(...areas);
  assert.equal(small + large, 1508);
  const cut = run(img, { ...ws, morphology: { minArea: small + 1 } });   // component (1508) passes, fragment does not
  assert.deepEqual(cut.objects.map(o => o.area), [large], 'large instance keeps its area (fragment not merged in)');
  assert.equal(nz(cut.labels), 1508 - small, 'fragment pixels left unlabelled');
});

test('border objects: touchesBorder set; removeBorder drops them for cc and watershed (synthetic)', () => {
  const img = gaussDisc(100, 5, 50, 15);
  const o = one(img);
  assert.equal(o.touchesBorder, true); assert.equal(o.bbox[0], 0);
  assert.equal(run(img, { morphology: { removeBorder: true } }).count, 0);
  assert.equal(run(img, { instance: { method: 'watershed', alpha: 0.4, smoothSigma: 1 }, morphology: { removeBorder: true } }).count, 0);
});
