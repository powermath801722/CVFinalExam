// Unit tests for MSRLPipeline.edgeDetect / normalizeEdgeOptions (Iris; Edge Lab, D22, docs/architecture.md §7.1).
// Run: node --test tests/edges.test.mjs
// All images are SYNTHETIC (rectangles / discs rendered in JS, deterministic noise from a seeded PRNG).
// The real-browser check (cv.imread / cv.imshow on OffscreenCanvas inside a Web Worker) is tests/edges.browser.mjs.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const loadOpenCV = require('../knowledge/_shared/load-opencv.cjs');
const P = require('../js/vision/pipeline.js');

let cv;
before(async () => { cv = await loadOpenCV(); });

// ------------------------------------------------------------------ synthetic image helpers
function mulberry32(seed) {
  return () => { seed |= 0; seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
/** Grey image from f(x, y) → value, optional noise of SD ≈ noise (sum of 4 uniforms), as RGBA {data, width, height}. */
function makeImage(W, H, f, { noise = 0, seed = 1 } = {}) {
  const rnd = mulberry32(seed), d = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let v = f(x, y);
    if (noise) v += noise * ((rnd() + rnd() + rnd() + rnd() - 2) * Math.sqrt(3));
    const j = (y * W + x) * 4; d[j] = d[j + 1] = d[j + 2] = v; d[j + 3] = 255;
  }
  return { data: d, width: W, height: H };
}
// White square [x0, x1) × [y0, y1) on black.
const SQ = { W: 96, H: 80, x0: 30, x1: 60, y0: 20, y1: 50 };
const square = (o = {}) => makeImage(SQ.W, SQ.H, (x, y) => (x >= SQ.x0 && x < SQ.x1 && y >= SQ.y0 && y < SQ.y1 ? 255 : 0), o);
const discs = (o = {}) => makeImage(128, 128, (x, y) => ((((x % 64) - 32) ** 2 + ((y % 64) - 32) ** 2) <= 400 ? 200 : 40), o);
const nz = a => a.reduce((s, v) => s + (v ? 1 : 0), 0);

/** Same Mat accounting as tests/vision.test.mjs: every embind object handed to the pipeline must end isDeleted(). */
function countingCv(real) {
  const tracked = [];
  const reg = v => {
    if (v && typeof v === 'object' && typeof v.isDeleted === 'function' && !tracked.includes(v)) {
      tracked.push(v);
      for (const m of ['clone', 'get']) if (typeof v[m] === 'function') { const f = v[m].bind(v); v[m] = (...a) => reg(f(...a)); }
    }
    return v;
  };
  const proxy = new Proxy(real, { get(o, k) {
    const v = o[k];
    if (typeof v !== 'function') return v;
    if (k === 'Mat' || k === 'MatVector' || k === 'CLAHE') return new Proxy(v, { construct: (T, a) => reg(new T(...a)) });
    if (/^[A-Z]/.test(k)) return v;
    return (...a) => reg(v.apply(o, a));
  } });
  return { cv: proxy, tracked, live: () => tracked.filter(m => !m.isDeleted()).length, cleanup: () => tracked.forEach(m => { if (!m.isDeleted()) m.delete(); }) };
}

// ------------------------------------------------------------------ options
test('normalizeEdgeOptions: defaults, clamping, odd kernel, swap, notes, type errors', () => {
  assert.deepEqual(P.normalizeEdgeOptions(), { blurKsize: 5, blurSigma: 0, low: 50, high: 150, L2gradient: false, maxSide: 2048, thumbnails: true });
  assert.deepEqual(P.normalizeEdgeOptions(null), P.normalizeEdgeOptions({}));
  const notes = [];
  const o = P.normalizeEdgeOptions({ blurKsize: 40, blurSigma: -3, low: -10, high: 9999, maxSide: 10 }, notes);
  assert.deepEqual(o, { blurKsize: 31, blurSigma: 0, low: 0, high: 500, L2gradient: false, maxSide: 64, thumbnails: true });
  assert.equal(notes.length, 5, notes.join(' | '));
  assert.equal(P.normalizeEdgeOptions({ blurKsize: 4 }).blurKsize, 5);    // even → next odd
  assert.equal(P.normalizeEdgeOptions({ blurKsize: 0 }).blurKsize, 1);    // clamp to 1 (no blur)
  assert.equal(P.normalizeEdgeOptions({ blurKsize: 30.6 }).blurKsize, 31);
  assert.equal(P.normalizeEdgeOptions({ maxSide: 5000.4 }).maxSide, 4096);
  assert.equal(P.normalizeEdgeOptions({ low: 12.5, high: 37.25 }).low, 12.5);   // thresholds may be fractional
  const sw = []; const s = P.normalizeEdgeOptions({ low: 200, high: 100 }, sw);
  assert.equal(s.low, 100); assert.equal(s.high, 200); assert.match(sw[0], /swapped/);
  assert.deepEqual(P.normalizeEdgeOptions({ low: undefined, high: null }), P.normalizeEdgeOptions());   // missing → default
  for (const bad of [{ low: NaN }, { high: '100' }, { blurKsize: Infinity }, { L2gradient: 1 }, { thumbnails: 'no' }, { foo: 1 }, [], 'x'])
    assert.throws(() => P.normalizeEdgeOptions(bad), e => e.stage === 'config', JSON.stringify(bad));
  assert.ok(Object.isFrozen(P.EDGE_DEFAULTS));
});

test('edgeDetect validates input and outCanvas', () => {
  assert.throws(() => P.edgeDetect(cv, { data: new Uint8ClampedArray(10), width: 2, height: 2 }, {}), e => e.stage === 'input');
  assert.throws(() => P.edgeDetect(cv, null, {}), e => e.stage === 'input');
  assert.throws(() => P.edgeDetect(cv, square(), { outCanvas: {} }), e => e.stage === 'config');
  assert.throws(() => P.edgeDetect(cv, square(), { low: 'a' }), e => e.stage === 'config');
});

// ------------------------------------------------------------------ known inputs
test('white square on black: edges lie on the square boundary; count within expected range (synthetic)', () => {
  const r = P.edgeDetect(cv, square(), { blurKsize: 1 });
  assert.equal(r.width, SQ.W); assert.equal(r.height, SQ.H); assert.equal(r.scale, 1);
  assert.equal(r.edges.length, SQ.W * SQ.H);
  assert.ok(r.edges.every(v => v === 0 || v === 255), 'binary 0/255');
  assert.equal(nz(r.edges), r.edgeCount);
  assert.equal(r.edgeFraction, r.edgeCount / (SQ.W * SQ.H));
  // Every edge pixel is within 1 px (Chebyshev) of the step between the last inside and first outside pixel.
  for (let i = 0; i < r.edges.length; i++) if (r.edges[i]) {
    const x = i % SQ.W, y = (i / SQ.W) | 0;
    const inBand = x >= SQ.x0 - 1 && x <= SQ.x1 && y >= SQ.y0 - 1 && y <= SQ.y1;
    const inCore = x > SQ.x0 && x < SQ.x1 - 1 && y > SQ.y0 && y < SQ.y1 - 1;
    assert.ok(inBand && !inCore, `edge pixel (${x}, ${y}) off the boundary`);
  }
  // Square 30×30: a closed 1-px ring has 4·30 − 4 = 116 pixels; allow ±10 % (corners/NMS tie-breaking).
  const side = SQ.x1 - SQ.x0, ring = 4 * side - 4;
  assert.ok(r.edgeCount >= 0.9 * ring && r.edgeCount <= 1.1 * ring, `edgeCount ${r.edgeCount} vs ring ${ring}`);
  // Each side of the square is detected: every row/column of the square has an edge pixel within 1 px of each side.
  for (let y = SQ.y0 + 2; y < SQ.y1 - 2; y++) {
    const row = x => r.edges[y * SQ.W + x];
    assert.ok(row(SQ.x0 - 1) || row(SQ.x0), `left side at y=${y}`);
    assert.ok(row(SQ.x1 - 1) || row(SQ.x1), `right side at y=${y}`);
  }
  // With the default blur the ring is still found (count within the same range).
  const d = P.edgeDetect(cv, square(), {});
  assert.ok(d.edgeCount >= 0.9 * ring && d.edgeCount <= 1.1 * ring, `default blur edgeCount ${d.edgeCount}`);
});

test('constant image → 0 edges (even with thresholds 0/0)', () => {
  for (const v of [0, 128, 255]) {
    const img = makeImage(64, 48, () => v);
    assert.equal(P.edgeDetect(cv, img, {}).edgeCount, 0);
    const z = P.edgeDetect(cv, img, { low: 0, high: 0, blurKsize: 1 });
    assert.equal(z.edgeCount, 0); assert.equal(z.edgeFraction, 0); assert.equal(nz(z.edges), 0);
  }
});

test('threshold monotonicity: raising low or high never increases the edge count (synthetic graded-contrast discs)', () => {
  // 16 discs (r 12) with contrast 10…145 grey levels on a ramp, noise SD 6, so every threshold range changes the count
  // (measured L1: high 20→500 at low 20 gives 5142 → 438; low 0→100 at high 100 gives 1463 → 1204).
  const img = makeImage(160, 160, (x, y) => {
    const i = ((x / 40) | 0) + 4 * ((y / 40) | 0), inD = ((x % 40) - 20) ** 2 + ((y % 40) - 20) ** 2 <= 144;
    return 50 + x * 0.3 + (inD ? 10 + i * 9 : 0);
  }, { noise: 6, seed: 7 });
  for (const L2gradient of [false, true]) {
    const cnt = (low, high) => P.edgeDetect(cv, img, { low, high, blurKsize: 3, L2gradient }).edgeCount;
    for (const high of [100, 160, 300]) {
      const cs = [0, 10, 25, 50, 75, 100].filter(l => l <= high).map(low => cnt(low, high));
      for (let i = 1; i < cs.length; i++) assert.ok(cs[i] <= cs[i - 1], `L2=${L2gradient} high=${high}: ${cs.join(' → ')}`);
      if (high === 100) assert.ok(cs.at(-1) < cs[0], `low has an effect at high=100: ${cs.join(' → ')}`);   // sensitivity control
    }
    for (const low of [0, 20, 60]) {
      const cs = [20, 40, 80, 160, 320, 500].filter(h => h >= low).map(high => cnt(low, high));
      for (let i = 1; i < cs.length; i++) assert.ok(cs[i] <= cs[i - 1], `L2=${L2gradient} low=${low}: ${cs.join(' → ')}`);
      if (low === 20) assert.ok(cs.at(-1) < cs[0], `high has an effect at low=20: ${cs.join(' → ')}`);   // sensitivity control
    }
  }
});

test('blur reduces noise edges: blurKsize 5 < blurKsize 1 on a noisy image (synthetic)', () => {
  const img = discs({ noise: 20, seed: 3 });
  const raw = P.edgeDetect(cv, img, { blurKsize: 1 }).edgeCount;
  const b5 = P.edgeDetect(cv, img, { blurKsize: 5 }).edgeCount;
  assert.ok(b5 < raw, `blur 5 ${b5} vs no blur ${raw}`);
  assert.ok(b5 < 0.5 * raw, `expected a large reduction: ${b5} vs ${raw}`);
});

test('blurKsize 1 is the identity (edges equal to Canny on the grey image directly) and low>high equals swapped', () => {
  const img = discs({ noise: 8, seed: 5 });
  const r = P.edgeDetect(cv, img, { blurKsize: 1, blurSigma: 7 });
  const t = P.scope();
  try {
    const rgba = t(cv.matFromImageData(img)), g = t(new cv.Mat()), e = t(new cv.Mat());
    cv.cvtColor(rgba, g, cv.COLOR_RGBA2GRAY);
    cv.Canny(g, e, 50, 150, 3, false);
    assert.deepEqual(r.edges, new Uint8Array(e.data));
  } finally { t.free(); }
  const a = P.edgeDetect(cv, img, { low: 150, high: 50 }), b = P.edgeDetect(cv, img, { low: 50, high: 150 });
  assert.deepEqual(a.edges, b.edges); assert.equal(a.opts.low, 50); assert.match(a.notes.join(' '), /swapped/);
});

test('maxSide downscales (INTER_AREA) before the blur; scale and dimensions reported', () => {
  const img = makeImage(300, 200, (x, y) => (x > 100 && x < 220 && y > 50 && y < 150 ? 220 : 30));
  const r = P.edgeDetect(cv, img, { maxSide: 150 });
  assert.equal(r.width, 150); assert.equal(r.height, 100); assert.equal(r.scale, 2);
  assert.equal(r.inputWidth, 300); assert.equal(r.inputHeight, 200);
  assert.equal(r.edges.length, 150 * 100); assert.ok(r.edgeCount > 0);
  assert.match(r.notes.join(' '), /Downscaled 300×200 → 150×100/);
  assert.ok(r.timings.resize >= 0);
  const n = P.edgeDetect(cv, img, {});
  assert.equal(n.scale, 1); assert.equal(n.width, 300);
});

test('result shape: timings per step, progress stages, versions, io path (Node: matFromImageData, no imshow)', () => {
  const calls = [];
  const r = P.edgeDetect(cv, square(), {}, (s, p) => calls.push([s, p]));
  assert.deepEqual(calls.map(c => c[0]), ['read', 'cvtColor', 'blur', 'canny', 'show', 'done']);
  for (let i = 1; i < calls.length; i++) assert.ok(calls[i][1] > calls[i - 1][1]);
  for (const k of ['read', 'cvtColor', 'resize', 'blur', 'canny', 'show', 'thumbnails', 'total']) assert.ok(Number.isFinite(r.timings[k]) && r.timings[k] >= 0, k);
  assert.ok(r.timings.total >= r.timings.canny);
  assert.equal(r.pipelineVersion, '1.2.0'); assert.equal(r.opencv, '4.12.0');
  assert.deepEqual(r.io, { read: 'cv.matFromImageData', show: null });
  assert.deepEqual(Object.keys(r.opts).sort(), ['L2gradient', 'blurKsize', 'blurSigma', 'high', 'low', 'maxSide', 'thumbnails']);
  // a throwing progress callback does not break the job
  assert.equal(P.edgeDetect(cv, square(), {}, () => { throw new Error('ui'); }).edgeCount, r.edgeCount);
});

// ------------------------------------------------------------------ step thumbnails (row 116)
/** Independent reference: INTER_AREA resize of an 8UC1/8UC4 buffer to (w, h), returned as RGBA bytes. */
function refThumb(buf, W, H, ch, w, h) {
  const t = P.scope();
  try {
    const m = t(new cv.Mat(H, W, ch === 1 ? cv.CV_8UC1 : cv.CV_8UC4)); m.data.set(buf);
    const s = t(new cv.Mat()); cv.resize(m, s, new cv.Size(w, h), 0, 0, cv.INTER_AREA);
    const r = t(new cv.Mat()); if (ch === 1) cv.cvtColor(s, r, cv.COLOR_GRAY2RGBA); else s.copyTo(r);
    return new Uint8ClampedArray(r.data);
  } finally { t.free(); }
}
const isGreyRGBA = d => { for (let j = 0; j < d.length; j += 4) if (d[j] !== d[j + 1] || d[j] !== d[j + 2] || d[j + 3] !== 255) return false; return true; };

test('step thumbnails: dimensions (longer side ≤ 160, aspect kept, never upscaled), RGBA, null when thumbnails:false', () => {
  const cases = [[480, 320, {}, [160, 107]], [200, 600, {}, [53, 160]], [96, 80, {}, [96, 80]], [1000, 500, { maxSide: 300 }, [160, 80]]];
  for (const [W, H, o, [tw, th]] of cases) {
    const img = makeImage(W, H, (x, y) => ((x >> 4) + (y >> 4)) % 2 ? 200 : 40, { noise: 4 });
    const r = P.edgeDetect(cv, img, o);
    assert.deepEqual(Object.keys(r.steps), ['imread', 'cvtColor', 'blur', 'canny']);
    for (const [k, st] of Object.entries(r.steps)) {
      assert.ok(st.data instanceof Uint8ClampedArray, k);
      assert.equal(st.width, tw, `${W}×${H} ${k} width`); assert.equal(st.height, th, `${W}×${H} ${k} height`);
      assert.equal(st.data.length, tw * th * 4, k);
      assert.ok(Math.max(st.width, st.height) <= 160);
    }
  }
  const off = P.edgeDetect(cv, square(), { thumbnails: false });
  assert.equal(off.steps, null); assert.equal(off.timings.thumbnails, 0);
  assert.deepEqual(off.edges, P.edgeDetect(cv, square(), {}).edges, 'thumbnails do not change the edges');
});

test('step thumbnails come from the real intermediates: imread = input, gray R=G=B, blur ≠ gray for k>1, canny = downscaled edges', () => {
  // Colour input so the imread thumbnail (RGBA) and the grey one must differ.
  const W = 320, H = 240, rnd = mulberry32(9), d = new Uint8ClampedArray(W * H * 4);
  for (let i = 0; i < W * H; i++) { const x = i % W, y = (i / W) | 0, inD = (x - 160) ** 2 + (y - 120) ** 2 < 70 ** 2;
    d.set([inD ? 220 : 30, (x * 0.5) | 0, inD ? 60 : 180, 255], i * 4);
    for (let c = 0; c < 3; c++) d[i * 4 + c] += (rnd() - 0.5) * 30; }
  const img = { data: d, width: W, height: H };
  const r = P.edgeDetect(cv, img, { blurKsize: 9 });
  const { imread, cvtColor, blur, canny } = r.steps;
  assert.deepEqual(imread.data, refThumb(d, W, H, 4, 160, 120), 'imread thumbnail = INTER_AREA of the RGBA input');
  assert.ok(!isGreyRGBA(imread.data), 'imread thumbnail keeps colour');
  assert.ok(isGreyRGBA(cvtColor.data), 'gray thumbnail has R = G = B, alpha 255');
  const t = P.scope();
  let gray, blurred;
  try {
    const rgba = t(cv.matFromImageData(img)), g = t(new cv.Mat()), b = t(new cv.Mat());
    cv.cvtColor(rgba, g, cv.COLOR_RGBA2GRAY); cv.GaussianBlur(g, b, new cv.Size(9, 9), 0, 0, cv.BORDER_DEFAULT);
    gray = new Uint8Array(g.data); blurred = new Uint8Array(b.data);
  } finally { t.free(); }
  assert.deepEqual(cvtColor.data, refThumb(gray, W, H, 1, 160, 120), 'gray thumbnail = INTER_AREA of the grey Mat');
  assert.deepEqual(blur.data, refThumb(blurred, W, H, 1, 160, 120), 'blur thumbnail = INTER_AREA of the blurred Mat');
  assert.ok(isGreyRGBA(blur.data));
  let diff = 0; for (let j = 0; j < blur.data.length; j += 4) if (blur.data[j] !== cvtColor.data[j]) diff++;
  assert.ok(diff > 0.2 * 160 * 120, `blur thumbnail differs from gray (k = 9): ${diff} px`);
  assert.deepEqual(canny.data, refThumb(r.edges, W, H, 1, 160, 120), 'canny thumbnail = INTER_AREA of the edge map');
  // k = 1 (identity blur): blur thumbnail equals the gray thumbnail exactly
  const r1 = P.edgeDetect(cv, img, { blurKsize: 1 });
  assert.deepEqual(r1.steps.blur.data, r1.steps.cvtColor.data);
  // with a maxSide downscale, cvtColor shows the full-resolution grey, blur/canny the analysed resolution (same thumb size)
  const r2 = P.edgeDetect(cv, img, { maxSide: 100, blurKsize: 1 });
  assert.equal(r2.width, 100); assert.deepEqual([r2.steps.canny.width, r2.steps.canny.height], [100, 75]);
  assert.deepEqual([r2.steps.cvtColor.width, r2.steps.cvtColor.height], [160, 120]);
  assert.deepEqual(r2.steps.canny.data, refThumb(r2.edges, 100, 75, 1, 100, 75), 'no downscale needed: canny thumb = edges');
});

test('Mat accounting with thumbnails: zero live (on, off, downscale, error after the thumbnails)', () => {
  const img = makeImage(400, 300, (x, y) => ((x >> 5) + (y >> 5)) % 2 ? 210 : 30, { noise: 6 });
  for (const v of [{}, { thumbnails: false }, { maxSide: 128 }, { blurKsize: 1 }]) {
    const c = countingCv(cv);
    const r = P.edgeDetect(c.cv, img, v);
    assert.equal(c.live(), 0, 'live objects after ' + JSON.stringify(v));
    // 4 pipeline Mats (src, gray, blurred, edges); at 400×300 thumbnails add 7 (imread: resize; gray/blur/canny: resize +
    // GRAY2RGBA) → the detector really sees the thumbnail Mats.
    if (JSON.stringify(v) === '{}') assert.equal(c.tracked.length, 11, 'tracked with thumbnails');
    if (v.thumbnails === false) assert.equal(c.tracked.length, 4, 'tracked without thumbnails');
    assert.equal(r.steps === null, v.thumbnails === false);
  }
  const f = countingCv(cv);   // fails in the show stage, after all four thumbnails were made
  const outCanvas = { width: 1, height: 1, getContext: () => { throw new Error('ctx boom'); } };
  assert.throws(() => P.edgeDetect(f.cv, img, { outCanvas }), e => e.stage === 'show');
  assert.equal(f.live(), 0, 'live objects after an error');
});

// ------------------------------------------------------------------ canvas paths, simulated in Node
/** Minimal OffscreenCanvas stand-in (2d context with getImageData/putImageData/createImageData/clearRect). */
function fakeCanvasClass() {
  class FakeImageData { constructor(a, w, h) { if (typeof a === 'number') { h = w; w = a; a = new Uint8ClampedArray(w * h * 4); } this.data = a; this.width = w; this.height = h; } }
  class FakeOffscreenCanvas {
    constructor(w, h) { this.width = w; this.height = h; this.pixels = new Uint8ClampedArray(w * h * 4); const c = this;
      this.ctx = {
        getImageData: (x, y, w2, h2) => new FakeImageData(new Uint8ClampedArray(c.pixels), w2, h2),
        putImageData: (id) => { c.pixels = new Uint8ClampedArray(id.data); c.putW = id.width; c.putH = id.height; },
        createImageData: (w2, h2) => new FakeImageData(w2, h2),
        clearRect: () => {},
      }; }
    getContext(type) { return type === '2d' ? this.ctx : null; }
  }
  return { FakeOffscreenCanvas, FakeImageData };
}

test('worker-like globals: cv.imread / cv.imshow accept an OffscreenCanvas via the scoped shims; shims removed afterwards', () => {
  const { FakeOffscreenCanvas, FakeImageData } = fakeCanvasClass();
  const g = globalThis;
  assert.equal(typeof g.HTMLCanvasElement, 'undefined'); assert.equal(typeof g.HTMLImageElement, 'undefined');
  g.OffscreenCanvas = FakeOffscreenCanvas; g.ImageData = FakeImageData;
  try {
    const img = square();
    const inC = new FakeOffscreenCanvas(img.width, img.height); inC.pixels.set(img.data);
    const outC = new FakeOffscreenCanvas(1, 1);
    const c = countingCv(cv);
    const r = P.edgeDetect(c.cv, inC, { outCanvas: outC });
    assert.equal(c.live(), 0, 'live objects after canvas path');
    assert.deepEqual(r.io, { read: 'cv.imread', show: 'cv.imshow' });
    assert.deepEqual(r.notes, []);
    const ref = P.edgeDetect(cv, img, {});
    assert.deepEqual(r.edges, ref.edges, 'canvas path = imageData path');
    assert.equal(outC.putW, img.width); assert.equal(outC.putH, img.height);
    for (let p = 0; p < r.edges.length; p++) {
      const j = p * 4;
      if (outC.pixels[j] !== r.edges[p] || outC.pixels[j + 1] !== r.edges[p] || outC.pixels[j + 3] !== 255) assert.fail(`imshow pixel ${p}`);
    }
    assert.equal(typeof g.HTMLCanvasElement, 'undefined', 'shim removed'); assert.equal(typeof g.HTMLImageElement, 'undefined', 'shim removed');
  } finally { delete g.OffscreenCanvas; delete g.ImageData; }
});

test('fallback: a canvas cv.imread/imshow cannot accept → getImageData + matFromImageData / putImageData (noted)', () => {
  const { FakeOffscreenCanvas } = fakeCanvasClass();   // NOT installed as global OffscreenCanvas → imread/imshow reject it
  const img = square();
  const inC = new FakeOffscreenCanvas(img.width, img.height); inC.pixels.set(img.data);
  const outC = new FakeOffscreenCanvas(1, 1);
  const c = countingCv(cv);
  const r = P.edgeDetect(c.cv, inC, { outCanvas: outC });
  assert.equal(c.live(), 0);
  assert.deepEqual(r.io, { read: 'getImageData+cv.matFromImageData', show: 'putImageData' });
  assert.equal(r.notes.length, 2);
  assert.deepEqual(r.edges, P.edgeDetect(cv, img, {}).edges);
  for (let p = 0; p < r.edges.length; p++) if (outC.pixels[p * 4] !== r.edges[p]) assert.fail(`putImageData pixel ${p}`);
  assert.equal(typeof globalThis.HTMLImageElement, 'undefined', 'shim removed after a failing call');
});

// ------------------------------------------------------------------ Mat accounting
test('Mat accounting: zero live OpenCV objects after edgeDetect (all options, downscale, error paths)', () => {
  const img = discs({ noise: 10 });
  const variants = [{}, { blurKsize: 1 }, { blurKsize: 31, blurSigma: 10 }, { L2gradient: true, low: 0, high: 0 }, { maxSide: 64 }, { low: 300, high: 20 }];
  for (const v of variants) {
    const c = countingCv(cv);
    P.edgeDetect(c.cv, img, v);
    assert.ok(c.tracked.length >= 4, 'proxy saw allocations: ' + c.tracked.length);
    assert.equal(c.live(), 0, 'live objects after ' + JSON.stringify(v));
  }
  for (const [fn, thrown, stage] of [['Canny', 4242, 'canny'], ['GaussianBlur', new Error('injected'), 'blur'], ['countNonZero', 77, 'canny'], ['resize', 5, 'resize']]) {
    const f = countingCv(cv);
    const failing = new Proxy(f.cv, { get: (o, k) => (k === fn ? () => { throw thrown; } : o[k]) });
    assert.throws(() => P.edgeDetect(failing, img, { maxSide: 64 }), e => e instanceof Error && e.stage === stage, fn);
    assert.equal(f.live(), 0, 'live objects after error in ' + fn);
  }
  // positive control: the detector sees a leaked Mat
  const g = countingCv(cv);   // `o` below is the counting proxy, so the injected Mat is tracked
  const leaky = new Proxy(g.cv, { get: (o, k) => (k === 'Canny' ? (...a) => { o.Canny(...a); new o.Mat(4, 4, o.CV_8UC1); } : o[k]) });
  P.edgeDetect(leaky, img, {});
  assert.equal(g.live(), 1, 'detector sensitivity: one injected leaked Mat is counted');
  g.cleanup();
});

test('repeated edgeDetect does not grow the Wasm heap (coarse check; synthetic 512²)', () => {
  const img = makeImage(512, 512, (x, y) => ((x >> 5) + (y >> 5)) % 2 ? 200 : 40, { noise: 5 });
  for (let i = 0; i < 3; i++) P.edgeDetect(cv, img, {});
  const h0 = cv.HEAPU8.length;
  for (let i = 0; i < 20; i++) P.edgeDetect(cv, img, { L2gradient: i % 2 === 0 });
  assert.equal(cv.HEAPU8.length, h0);
});
