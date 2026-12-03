// Unit tests for js/vision/pipeline.js (Iris). Run: node --test tests/vision.test.mjs
// All images are SYNTHETIC (discs rendered in JS, deterministic noise from a seeded PRNG).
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
/** Discs [cx, cy, r] at intensity fg on background bg, optional Gaussian-ish noise (sum of uniforms) of SD ≈ noise. */
function makeImage(W, H, discs, { bg = 20, fg = 200, noise = 0, seed = 1 } = {}) {
  const rnd = mulberry32(seed), d = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let v = bg;
    for (const [cx, cy, r] of discs) if ((x - cx) ** 2 + (y - cy) ** 2 <= r * r) { v = fg; break; }
    if (noise) v += noise * ((rnd() + rnd() + rnd() + rnd() - 2) * Math.sqrt(3));
    const j = (y * W + x) * 4; d[j] = d[j + 1] = d[j + 2] = v; d[j + 3] = 255;
  }
  return { data: d, width: W, height: H };
}
function grid(nx, ny, spacing, r0, offset = spacing / 2) {
  const discs = [];
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) discs.push([offset + i * spacing, offset + j * spacing, r0 + ((i + j) % 4) * 2]);
  return discs;
}
function assertContiguous(res) {
  const seen = new Uint8Array(res.count + 1);
  for (const v of res.labels) { assert.ok(v >= 0 && v <= res.count, 'label in range'); seen[v] = 1; }
  for (let i = 1; i <= res.count; i++) assert.equal(seen[i], 1, `label ${i} present`);
  assert.equal(res.objects.length, res.count);
  res.objects.forEach((o, i) => assert.equal(o.id, i + 1));
}
const pixelArea = (W, H, [cx, cy, r]) => { let n = 0; for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if ((x - cx) ** 2 + (y - cy) ** 2 <= r * r) n++; return n; };
const plain = { background: { method: 'none' }, denoise: { method: 'none' }, morphology: { openRadius: 0 } };

// ------------------------------------------------------------------ Wasm heap growth (regression, found by Forge)
// Growing the Wasm heap detaches every existing typed-array view (length 0; writes silently dropped). Views taken before
// a later Mat allocation therefore went stale: a fresh 128 MB instance returned count 0 on the first 2048² run.

/** Run a script in a fresh Node process (fresh OpenCV instance, 128 MB heap); returns the last stdout line parsed as JSON. */
async function runFresh(body) {
  const { spawnSync } = await import('node:child_process');
  const { fileURLToPath } = await import('node:url');
  const root = fileURLToPath(new URL('..', import.meta.url));
  const script = `const load = require('./knowledge/_shared/load-opencv.cjs'); const P = require('./js/vision/pipeline.js');
    load().then(cv => { ${body} }).catch(e => { console.error(e); process.exit(3); });`;
  const r = spawnSync(process.execPath, ['-e', script], { cwd: root, encoding: 'utf8', timeout: 300000 });
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(r.stdout.trim().split('\n').pop());
}

// Forced growth: the first time the hooked function returns, allocate (and keep) a Mat larger than the whole heap, so the
// heap MUST grow while the pipeline holds views. Hooks: distanceTransform and cvtColor(GRAY2RGB) are inside
// watershedStage; medianBlur(…,3) is the QC noise estimate (default denoise is gaussian). Measured on the pre-fix code
// (commit 04285ec): count 16 → 0 for both watershed hooks, QC noiseSigma 2.965 → 756.1 for the medianBlur hook.
test('forced Wasm heap growth inside watershedStage / computeQC does not corrupt results (synthetic, subprocess)', async () => {
  for (const fn of ['distanceTransform', 'cvtColor', 'medianBlur']) {
    const o = await runFresh(`
      const W = 256, d = new Uint8ClampedArray(W * W * 4);
      for (let i = 0; i < W * W; i++) { const x = i % W, y = (i / W) | 0, n = ((i * 2654435761) >>> 0) % 9 - 4;
        const v = (((x % 64) - 32) ** 2 + ((y % 64) - 32) ** 2 <= 144 ? 200 : 20) + n; d.set([v, v, v, 255], i * 4); }
      const img = { data: d, width: W, height: W }, fn = ${JSON.stringify(fn)};
      const ref = P.analyze(cv, img, {});
      let hog = null;
      const px = new Proxy(cv, { get(o, k) { if (k !== fn) return o[k]; return (...a) => { const r = o[k](...a);
        if (!hog && (fn !== 'cvtColor' || a[2] === o.COLOR_GRAY2RGB)) hog = new o.Mat(Math.ceil(o.HEAPU8.length / 4096) + 1, 4096, o.CV_8UC1);
        return r; }; } });
      const h0 = cv.HEAPU8.length, r = P.analyze(px, img, {}), h1 = cv.HEAPU8.length; if (hog) hog.delete();
      console.log(JSON.stringify({ hooked: !!hog, h0, h1, ref: ref.count, got: r.count,
        labelsEqual: ref.labels.every((v, i) => v === r.labels[i]), qcEqual: JSON.stringify(ref.qc) === JSON.stringify(r.qc),
        noiseRef: ref.qc.noiseSigma, noiseGot: r.qc.noiseSigma }));`);
    console.log(`# forced growth after ${fn}: ` + JSON.stringify(o));
    assert.ok(o.hooked && o.h1 > o.h0, fn + ': heap grew');
    assert.equal(o.ref, 16); assert.equal(o.got, 16, fn);
    assert.ok(o.labelsEqual, fn + ' labels'); assert.ok(o.qcEqual, fn + ' qc');
  }
});

test('fresh OpenCV instance (128 MB heap): first 2048² default run equals the second and finds objects (subprocess)', async () => {
  const o = await runFresh(`
    const W = 2048, d = new Uint8ClampedArray(W * W * 4);
    for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) { const j = (y * W + x) * 4;
      const v = ((x % 70) - 35) ** 2 + ((y % 70) - 35) ** 2 <= 144 ? 200 : 20; d[j] = d[j + 1] = d[j + 2] = v; d[j + 3] = 255; }
    const h0 = cv.HEAPU8.length, img = { data: d, width: W, height: W };
    const a = P.analyze(cv, img, {}), h1 = cv.HEAPU8.length, b = P.analyze(cv, img, {});
    let same = true; for (let i = 0; same && i < a.labels.length; i++) same = a.labels[i] === b.labels[i];
    console.log(JSON.stringify({ h0, h1, a: a.count, b: b.count, same }));`);
  console.log('# fresh-instance 2048²: ' + JSON.stringify(o));
  assert.equal(o.h0, 134217728, 'starts at 128 MB');
  assert.ok(o.h1 > o.h0, 'heap grew during the first run (the condition that triggered the bug)');
  assert.equal(o.a, 29 * 29);   // 29×29 discs fully inside 2048² (70 px period, r = 12)
  assert.equal(o.b, o.a); assert.ok(o.same);
});

// ------------------------------------------------------------------ API surface
test('exports match the contract', () => {
  assert.equal(P.VERSION, '1.0.0');
  assert.deepEqual([...P.METHODS.threshold], ['global', 'otsu', 'triangle', 'adaptiveMean', 'adaptiveGaussian']);
  assert.deepEqual([...P.METHODS.instance], ['cc', 'watershed']);
  assert.equal(P.METHODS.pipelines.length, 10);
  assert.deepEqual(P.normalizeConfig({}), JSON.parse(JSON.stringify(P.DEFAULT_CONFIG)));
});

test('all 10 pipelines run and return a contract-shaped result (synthetic)', () => {
  const W = 320, H = 240, discs = grid(5, 4, 60, 12, 40);
  const img = makeImage(W, H, discs, { noise: 6, seed: 7 });
  for (const p of P.METHODS.pipelines) {
    const res = P.analyze(cv, img, { threshold: { method: p.threshold }, instance: { method: p.instance } });
    assert.equal(res.width, W); assert.equal(res.height, H); assert.equal(res.scale, 1);
    assert.ok(res.labels instanceof Int32Array && res.labels.length === W * H);
    assert.ok(res.processed instanceof Uint8ClampedArray && res.processed.length === W * H * 4);
    assert.equal(res.opencv, '4.12.0'); assert.equal(res.pipelineVersion, '1.0.0');
    assert.ok(res.count > 0, p.id + ' finds objects');
    assertContiguous(res);
    if (['global', 'otsu', 'triangle'].includes(p.threshold)) assert.equal(typeof res.threshold, 'number');
    else assert.equal(res.threshold, null);
    for (const k of ['meanIntensity', 'medianIntensity', 'rmsContrast', 'michelson', 'pctSaturated', 'pctZero', 'dynamicRange',
      'laplacianVar', 'tenengrad', 'noiseSigma', 'backgroundCV', 'foregroundFraction', 'cnr', 'warnings']) assert.ok(k in res.qc, 'qc.' + k);
    const o = res.objects[0];
    for (const k of ['id', 'area', 'perimeter', 'eqDiameter', 'circularity', 'aspectRatio', 'eccentricity', 'solidity', 'extent',
      'cx', 'cy', 'orientation', 'bbox', 'meanIntensity', 'integratedIntensity', 'touchesBorder', 'small']) assert.ok(k in o, 'object.' + k);
    assert.ok(res.timings.total > 0);
  }
});

test('counts are exact on well-separated discs for all 10 pipelines (synthetic, noise SD≈6)', () => {
  const discs = grid(6, 5, 64, 10);   // 30 discs, r = 10..16, gaps ≥ 32 px
  const img = makeImage(384, 320, discs, { noise: 6, seed: 3 });
  const got = {};
  for (const p of P.METHODS.pipelines) got[p.id] = P.analyze(cv, img, { threshold: { method: p.threshold }, instance: { method: p.instance } }).count;
  for (const [id, n] of Object.entries(got)) assert.equal(n, 30, `${id}: ${JSON.stringify(got)}`);
});

test('DT watershed splits touching pairs that connected components merge (synthetic)', () => {
  // r = 20 pairs with centre distance 40 (tangent) and 38 (5% overlap); default α = 0.4.
  const pairs = d => { const discs = []; for (let k = 0; k < 4; k++) { const cy = 40 + k * 70; discs.push([50, cy, 20], [50 + d, cy, 20]); } return discs; };
  const cfg = { ...plain, morphology: { openRadius: 1 } };
  const area = r => r.objects.reduce((s, o) => s + o.area, 0);
  for (const d of [40, 38]) {
    const img = makeImage(160, 300, pairs(d), { noise: 3 });
    const cc = P.analyze(cv, img, { ...cfg, instance: { method: 'cc' } });
    const ws = P.analyze(cv, img, { ...cfg, instance: { method: 'watershed' } });
    assert.equal(cc.count, 4, 'cc d=' + d);
    assert.equal(ws.count, 8, 'watershed d=' + d);
    assert.equal(area(ws), area(cc));   // watershed is constrained to the mask: no area lost to dams
  }
  // α sensitivity (documented failure mode, docs/06): at d = 36 the neck distance (≈8.7) exceeds 0.4·max D (=8),
  // so α = 0.4 yields one marker per pair; α = 0.6 separates them.
  const img36 = makeImage(160, 300, pairs(36), { noise: 3 });
  assert.equal(P.analyze(cv, img36, { ...cfg, instance: { alpha: 0.4 } }).count, 4);
  assert.equal(P.analyze(cv, img36, { ...cfg, instance: { alpha: 0.6 } }).count, 8);
});

test('single disc morphometry: area within 2% of πr², circularity/solidity/eccentricity plausible (synthetic)', () => {
  const W = 120, H = 120, disc = [60, 60, 20];
  const res = P.analyze(cv, makeImage(W, H, [disc]), { ...plain, threshold: { method: 'global', value: 110 } });
  assert.equal(res.count, 1);
  const o = res.objects[0];
  assert.equal(o.area, pixelArea(W, H, disc));
  assert.ok(Math.abs(o.area - Math.PI * 400) / (Math.PI * 400) < 0.02, 'area ' + o.area);
  assert.ok(Math.abs(o.cx - 60) < 1e-9 && Math.abs(o.cy - 60) < 1e-9);
  assert.ok(o.eccentricity < 0.1 && o.aspectRatio < 1.01);
  assert.ok(o.solidity > 0.95 && o.solidity <= 1);
  assert.ok(o.circularity > 0.85 && o.circularity < 1.05, 'circularity ' + o.circularity);
  assert.equal(o.meanIntensity, 200);
  assert.equal(o.integratedIntensity, 200 * o.area);
  assert.equal(o.touchesBorder, false); assert.equal(o.small, false);
});

test('intensity is measured on the unprocessed channel even with invert + CLAHE + top-hat (synthetic)', () => {
  const img = makeImage(160, 160, [[80, 80, 25]], { bg: 200, fg: 60 });   // dark object on bright background
  const res = P.analyze(cv, img, { invert: true, clahe: { enabled: true }, background: { method: 'tophat', radius: 40 } });
  assert.equal(res.count, 1);
  assert.ok(Math.abs(res.objects[0].meanIntensity - 60) < 3, 'mean ' + res.objects[0].meanIntensity);
});

test('maxSide downsampling: scale recorded, objects reported in original pixel units (synthetic)', () => {
  const W = 1000, H = 600, discs = [[200, 200, 40], [600, 300, 60], [850, 450, 50]];
  const res = P.analyze(cv, makeImage(W, H, discs), { ...plain, maxSide: 500 });
  assert.equal(res.width, 500); assert.equal(res.height, 300); assert.equal(res.scale, 2);
  assert.equal(res.count, 3);
  assert.ok(res.qc.warnings.some(w => /reduced resolution/.test(w)));
  res.objects.forEach((o, i) => {
    const [cx, cy, r] = discs[i], A = Math.PI * r * r;
    assert.ok(Math.abs(o.area - A) / A < 0.03, `area ${o.area} vs ${A}`);
    assert.ok(Math.abs(o.cx - cx) < 1 && Math.abs(o.cy - cy) < 1, `centroid ${o.cx},${o.cy}`);
    assert.ok(Math.abs(o.eqDiameter - 2 * r) < 2);
  });
});

test('calibration adds µm fields; absent without calibration (synthetic)', () => {
  const img = makeImage(120, 120, [[60, 60, 20]]);
  const a = P.analyze(cv, img, { ...plain, calibration: { umPerPixel: 0.5 } });
  const o = a.objects[0];
  assert.ok(Math.abs(o.areaUm2 - o.area * 0.25) < 1e-9);
  assert.ok(Math.abs(o.perimeterUm - o.perimeter * 0.5) < 1e-9);
  assert.ok(Math.abs(o.eqDiameterUm - o.eqDiameter * 0.5) < 1e-9);
  const b = P.analyze(cv, img, plain).objects[0];
  assert.equal(b.areaUm2, undefined); assert.equal(b.perimeterUm, undefined); assert.equal(b.eqDiameterUm, undefined);
});

test('normalizeConfig: invalid config throws, out-of-range values are clamped', () => {
  assert.throws(() => P.normalizeConfig({ threshold: { method: 'magic' } }), /threshold.method/);
  assert.throws(() => P.normalizeConfig({ channel: 'alpha' }), /channel/);
  assert.throws(() => P.normalizeConfig({ bogus: 1 }), /unknown config key/);
  assert.throws(() => P.normalizeConfig({ denoise: { sigmaa: 1 } }), /unknown config key/);
  assert.throws(() => P.normalizeConfig({ instance: { alpha: NaN } }), /instance.alpha/);
  assert.throws(() => P.normalizeConfig({ maxSide: '2048' }), /maxSide/);
  assert.throws(() => P.normalizeConfig({ invert: 'yes' }), /invert/);
  assert.throws(() => P.normalizeConfig({ calibration: { umPerPixel: -1 } }), /umPerPixel/);
  assert.throws(() => P.normalizeConfig([]), /object/);
  assert.throws(() => P.normalizeConfig({ bogus: 1 }), e => e.stage === 'config');
  assert.throws(() => P.analyze(cv, makeImage(4, 4, []), { channel: 'x' }), e => e.stage === 'config');
  assert.throws(() => P.analyze(cv, makeImage(10, 10, []), { instance: { method: 'stardist' } }), /instance.method/);
  assert.throws(() => P.analyze(cv, { data: new Uint8ClampedArray(10), width: 5, height: 5 }, {}), /length/);
  const c = P.normalizeConfig({ threshold: { blockSize: 50 }, denoise: { ksize: 4 }, instance: { alpha: 2 }, maxSide: 10 });
  assert.equal(c.threshold.blockSize, 51); assert.equal(c.denoise.ksize, 5); assert.equal(c.instance.alpha, 0.95); assert.equal(c.maxSide, 64);
  // input not mutated, defaults not shared
  const partial = { morphology: { minArea: 5 } };
  const n = P.normalizeConfig(partial); n.morphology.minArea = 99;
  assert.equal(partial.morphology.minArea, 5); assert.equal(P.DEFAULT_CONFIG.morphology.minArea, 20);
});

test('empty and constant images return count 0 without crashing, for every pipeline', () => {
  const black = makeImage(64, 48, [], { bg: 0 });
  const grey = makeImage(64, 48, [], { bg: 128 });
  for (const img of [black, grey]) for (const p of P.METHODS.pipelines) {
    const r = P.analyze(cv, img, { threshold: { method: p.threshold }, instance: { method: p.instance } });
    assert.equal(r.count, 0, p.id); assert.equal(r.objects.length, 0);
    assert.ok(r.labels.every(v => v === 0));
    assert.ok(r.qc.warnings.some(w => /No objects/.test(w)));
  }
});

test('removeBorder drops border-touching objects; touchesBorder flagged otherwise (synthetic)', () => {
  const img = makeImage(200, 200, [[10, 100, 20], [100, 100, 20]]);
  const keep = P.analyze(cv, img, plain);
  assert.equal(keep.count, 2);
  assert.deepEqual(keep.objects.map(o => o.touchesBorder), [true, false]);
  const drop = P.analyze(cv, img, { ...plain, morphology: { openRadius: 0, removeBorder: true } });
  assert.equal(drop.count, 1); assert.equal(drop.objects[0].touchesBorder, false);
});

test('fillHoles fills ring interiors; minArea removes specks (synthetic)', () => {
  const W = 120, H = 120, d = makeImage(W, H, [[60, 60, 25], [10, 10, 2]]);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if ((x - 60) ** 2 + (y - 60) ** 2 <= 100) { const j = (y * W + x) * 4; d.data[j] = d.data[j + 1] = d.data[j + 2] = 20; }
  const filled = P.analyze(cv, d, { ...plain, threshold: { method: 'global', value: 110 } });
  const open = P.analyze(cv, d, { ...plain, threshold: { method: 'global', value: 110 }, morphology: { openRadius: 0, fillHoles: false } });
  assert.equal(filled.count, 1);   // speck (13 px) < minArea 20
  assert.equal(filled.objects[0].area, pixelArea(W, H, [60, 60, 25]));
  assert.ok(open.objects[0].area < filled.objects[0].area - 250);
});

test('labels are deterministic across runs', () => {
  const img = makeImage(256, 256, grid(4, 4, 64, 12).concat([[100, 30, 14]]), { noise: 8, seed: 11 });
  const a = P.analyze(cv, img, {}), b = P.analyze(cv, img, {});
  assert.equal(a.count, b.count);
  assert.deepEqual(a.labels, b.labels);
  assert.deepEqual(a.objects, b.objects);
  assert.equal(a.threshold, b.threshold);
});

test('qualityMetrics matches analyze().qc on image-level fields; focus decreases with blur (synthetic)', () => {
  const img = makeImage(200, 200, grid(3, 3, 64, 12), { noise: 4, seed: 5 });
  const q = P.qualityMetrics(cv, img, {});
  const a = P.analyze(cv, img, {}).qc;
  for (const k of ['meanIntensity', 'medianIntensity', 'rmsContrast', 'michelson', 'pctSaturated', 'pctZero', 'dynamicRange', 'laplacianVar', 'tenengrad', 'noiseSigma', 'backgroundCV'])
    assert.equal(q[k], a[k], k);
  assert.equal(q.foregroundFraction, null); assert.equal(q.cnr, null);
  assert.ok(a.foregroundFraction > 0 && a.cnr > 3);
  assert.ok(q.noiseSigma > 2 && q.noiseSigma < 6, 'noise ' + q.noiseSigma);
  // blur → lower focus measures
  const t = P.scope();
  try {
    const m = t(cv.matFromImageData(img)), bl = t(new cv.Mat());
    cv.GaussianBlur(m, bl, new cv.Size(0, 0), 2);
    const blurred = { data: new Uint8ClampedArray(bl.data), width: 200, height: 200 };
    const qb = P.qualityMetrics(cv, blurred, {});
    assert.ok(qb.laplacianVar < q.laplacianVar && qb.tenengrad < q.tenengrad);
  } finally { t.free(); }
});

test('onProgress reports increasing pct ending at done/100; timings per stage', () => {
  const calls = [];
  const r = P.analyze(cv, makeImage(100, 100, [[50, 50, 15]]), {}, (s, p) => calls.push([s, p]));
  assert.equal(calls[0][0], 'decode'); assert.deepEqual(calls.at(-1), ['done', 100]);
  for (let i = 1; i < calls.length; i++) assert.ok(calls[i][1] > calls[i - 1][1]);
  for (const s of ['channel', 'background', 'denoise', 'clahe', 'threshold', 'morphology', 'instance', 'measure', 'qc', 'preview'])
    assert.equal(typeof r.timings[s], 'number', s);
});

/**
 * Precise Mat accounting: a Proxy over `cv` registers every embind object the pipeline receives (constructors of
 * Mat/MatVector/CLAHE, return values of cv functions, Mat.clone(), MatVector.get()). After a call, every registered
 * object must report isDeleted(). Complements the heap test below, which is coarse: measured in this build, the heap
 * length did NOT change with an injected 1 MB/run leak over 20 runs at 1024² (spare capacity), so it only catches large leaks.
 */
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

test('Mat accounting: zero live OpenCV objects after analyze/qualityMetrics for every pipeline and option', () => {
  const img = makeImage(200, 160, grid(3, 2, 64, 12, 40).concat([[120, 60, 14]]), { noise: 5 });
  const variants = [
    ...P.METHODS.pipelines.map(p => ({ threshold: { method: p.threshold }, instance: { method: p.instance } })),
    { channel: 'red', invert: true, background: { method: 'gaussianDivide', radius: 15 }, denoise: { method: 'median', ksize: 5 }, clahe: { enabled: true } },
    { channel: 'max', denoise: { method: 'bilateral' }, morphology: { closeRadius: 2, removeBorder: true }, maxSide: 100, calibration: { umPerPixel: 0.3 } },
    { channel: 'green', background: { method: 'none' }, denoise: { method: 'none' }, morphology: { openRadius: 0, fillHoles: false } },
  ];
  for (const v of variants) {
    const c = countingCv(cv);
    const r = P.analyze(c.cv, img, v);
    assert.ok(c.tracked.length > 10, 'proxy saw allocations');
    assert.equal(c.live(), 0, 'live objects after ' + JSON.stringify(v) + ' (count ' + r.count + ')');
    const q = countingCv(cv); P.qualityMetrics(q.cv, img, v);
    assert.equal(q.live(), 0, 'live objects after qualityMetrics');
  }
  // empty image path
  const e = countingCv(cv); P.analyze(e.cv, makeImage(64, 64, [], { bg: 0 }), {}); assert.equal(e.live(), 0);
  // error path: watershed throws after many allocations
  const f = countingCv(cv);
  const failing = new Proxy(f.cv, { get: (o, k) => (k === 'watershed' ? () => { throw 12345; } : o[k]) });   // numeric, like Emscripten
  assert.throws(() => P.analyze(failing, img, {}), err => err instanceof Error && err.stage === 'instance');
  assert.equal(f.live(), 0, 'live objects after error');
  // positive control: the detector catches a leaked contours.get(i)
  const g = countingCv(cv);
  const leaky = new Proxy(g.cv, { get: (o, k) => (k === 'findContours' ? (...a) => { o.findContours(...a); a[1].get(0); } : o[k]) });
  P.analyze(leaky, img, {});
  assert.ok(g.live() > 0, 'detector sensitivity');
  g.cleanup();
});

test('leak test: Wasm heap unchanged over 20 analyze calls on 1024² after warm-up (synthetic, default config)', () => {
  const img = makeImage(1024, 1024, grid(14, 14, 72, 10, 50), { noise: 6, seed: 9 });
  for (let i = 0; i < 2; i++) P.analyze(cv, img, {});
  const h0 = cv.HEAPU8.length;
  let last;
  for (let i = 0; i < 20; i++) last = P.analyze(cv, img, {});
  const h1 = cv.HEAPU8.length;
  console.log(`# leak test: heap ${h0} -> ${h1} bytes (growth ${h1 - h0}); count=${last.count}; total ${last.timings.total.toFixed(0)} ms/run`);
  assert.equal(h1, h0);
  assert.equal(last.count, 196);
});

test('leak test (error path): Mats freed when OpenCV throws mid-pipeline', () => {
  const img = makeImage(512, 512, grid(7, 7, 72, 10, 40));
  const failing = new Proxy(cv, { get: (o, k) => (k === 'watershed' ? () => { throw new Error('injected'); } : o[k]) });
  for (let i = 0; i < 2; i++) assert.throws(() => P.analyze(failing, img, {}), /injected/);
  const h0 = cv.HEAPU8.length;
  for (let i = 0; i < 20; i++) {
    try { P.analyze(failing, img, {}); assert.fail('should throw'); } catch (e) { assert.equal(e.message, 'injected'); assert.equal(e.stage, 'instance'); }
  }
  assert.equal(cv.HEAPU8.length, h0);
});

test('cvErrorMessage decodes numeric cv::Exception pointers; non-OpenCV pointers get a generic message', () => {
  let ptr = null;
  const t = P.scope();
  try { const m = t(new cv.Mat(2, 2, cv.CV_8UC1)); cv.cvtColor(m, m, cv.COLOR_BGR2GRAY); } catch (e) { ptr = e; } finally { t.free(); }
  assert.equal(typeof ptr, 'number');
  assert.match(P.cvErrorMessage(cv, ptr), /^OpenCV\(4\.12\.0\).*Bad number of channels/s);
  // heap-decoder fallback alone (as in a build without exceptionFromPtr)
  const noEfp = new Proxy(cv, { get: (o, k) => (k === 'exceptionFromPtr' ? undefined : o[k]) });
  assert.equal(P.decodeCvException(noEfp, ptr), P.decodeCvException(cv, ptr));
  assert.match(P.cvErrorMessage(cv, 8), /exception pointer 8/);
});

test('D10 solidity is pixel-based; D9 major/minor axes from the moment ellipse (synthetic)', () => {
  const cfg = { ...plain, threshold: { method: 'global', value: 127 }, morphology: { openRadius: 0, fillHoles: false, minArea: 0 }, instance: { method: 'cc' } };
  const W = 100, H = 100, ring = makeImage(W, H, [], { bg: 0 });
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const r2 = (x - 50) ** 2 + (y - 50) ** 2; if (r2 <= 900 && r2 > 225) { const j = (y * W + x) * 4; ring.data[j] = ring.data[j + 1] = ring.data[j + 2] = 255; } }
  const so = P.analyze(cv, ring, cfg).objects[0].solidity;
  assert.ok(Math.abs(so - 0.734) < 0.01, 'ring solidity ' + so);   // polygon/polygon gave 0.980 (Euler B1)
  const L = makeImage(40, 40, [], { bg: 0 });
  const set = (x, y) => { const j = (y * 40 + x) * 4; L.data[j] = L.data[j + 1] = L.data[j + 2] = 255; };
  for (let x = 5; x <= 30; x++) set(x, 30); for (let y = 5; y <= 30; y++) set(5, y);
  const sl = P.analyze(cv, L, cfg).objects[0].solidity;
  assert.ok(Math.abs(sl - 0.145) < 0.01, 'L solidity ' + sl);       // polygon/polygon gave 0.0016
  // D9: ellipse with semi-axes 40 × 20 → full axes ≈ 80 × 40
  const E = makeImage(160, 120, [], { bg: 0 });
  for (let y = 0; y < 120; y++) for (let x = 0; x < 160; x++) if (((x - 80) / 40) ** 2 + ((y - 60) / 20) ** 2 <= 1) { const j = (y * 160 + x) * 4; E.data[j] = E.data[j + 1] = E.data[j + 2] = 255; }
  const o = P.analyze(cv, E, { ...cfg, calibration: { umPerPixel: 0.5 } }).objects[0];
  assert.ok(Math.abs(o.majorAxis - 80) < 1.5 && Math.abs(o.minorAxis - 40) < 1.5, `axes ${o.majorAxis} ${o.minorAxis}`);
  assert.ok(Math.abs(o.majorAxis / o.minorAxis - o.aspectRatio) < 1e-9);
  assert.equal(o.majorAxisUm, o.majorAxis * 0.5); assert.equal(o.minorAxisUm, o.minorAxis * 0.5);
  const big = P.analyze(cv, makeImage(1000, 600, [[600, 300, 60]]), { ...plain, maxSide: 500 }).objects[0];
  assert.ok(Math.abs(big.majorAxis - 120) < 2 && Math.abs(big.minorAxis - 120) < 2, 'axes scaled to original px');
});
