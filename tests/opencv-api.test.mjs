// tests/opencv-api.test.mjs — API facts of the VENDORED OpenCV.js build (Iris). Run: node --test tests/opencv-api.test.mjs
//
// Every API claim in docs/13-opencvjs-reference.md ("Build used", "Availability table", "Additional build facts", "Edge Lab")
// is asserted here against vendor/opencv-4.12.0/opencv.js loaded in Node, plus MSRLPipeline.OPENCV_FUNCTIONS_USED (the list
// the app shows for masterclass slide 6). Facts that need a real browser worker are marked BROWSER-ONLY and are asserted in
// tests/edges.browser.mjs; facts covered by another unit test name that test. All images here are SYNTHETIC.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const loadOpenCV = require('../knowledge/_shared/load-opencv.cjs');
const P = require('../js/vision/pipeline.js');

let cv;
before(async () => { cv = await loadOpenCV(); });

const codeOnly = file => readFileSync(path.join(ROOT, file), 'utf8')
  .replace(/\/\*[\s\S]*?\*\//g, '').split('\n').map(l => l.replace(/\/\/.*$/, '')).join('\n');
function withMats(fn) { const t = P.scope(); try { return fn(t); } finally { t.free(); } }

// ------------------------------------------------------------------ build
test('build: OpenCV 4.12.0 from getBuildInformation; cv.VERSION undefined; SINGLE_FILE, no pthreads, module list', () => {
  assert.equal(cv.VERSION, undefined, 'docs/13: cv.VERSION is undefined → read the version from getBuildInformation()');
  const b = cv.getBuildInformation();
  assert.match(b, /Version control:\s*4\.12\.0/);
  assert.match(b, /SINGLE_FILE=1/); assert.match(b, /USE_PTHREADS=0/);
  assert.match(b, /To be built:\s*calib3d core dnn features2d flann imgproc js objdetect photo video\s*$/m);
  assert.match(b, /Parallel framework:\s*none/);
  assert.equal(statSync(path.join(ROOT, 'vendor/opencv-4.12.0/opencv.js')).size, 10872779, 'docs/13: 10,872,779 bytes');
});

// ------------------------------------------------------------------ availability table
test('availability table: present functions/constructors are functions; absent ones are undefined', () => {
  const present = ['imread', 'imshow', 'matFromImageData', 'matFromArray', 'MatVector', 'cvtColor', 'split', 'merge',
    'GaussianBlur', 'medianBlur', 'blur', 'bilateralFilter', 'equalizeHist', 'CLAHE', 'threshold', 'adaptiveThreshold',
    'morphologyEx', 'getStructuringElement', 'erode', 'dilate', 'connectedComponents', 'connectedComponentsWithStats',
    'findContours', 'drawContours', 'contourArea', 'arcLength', 'boundingRect', 'minAreaRect', 'fitEllipse', 'convexHull',
    'approxPolyDP', 'moments', 'HuMoments', 'distanceTransform', 'watershed', 'Laplacian', 'Sobel', 'Canny', 'meanStdDev',
    'minMaxLoc', 'calcHist', 'normalize', 'countNonZero', 'integral', 'floodFill', 'exceptionFromPtr'];
  for (const f of present) assert.equal(typeof cv[f], 'function', `cv.${f} present`);
  const absent = ['createCLAHE', 'extractChannel', 'connectedComponentsWithAlgorithm', 'fastNlMeansDenoising', 'getGaussianKernel'];
  for (const f of absent) assert.equal(cv[f], undefined, `cv.${f} absent`);
  assert.equal(cv.THRESH_OTSU, 8); assert.equal(cv.DIST_L2, 2);
});

test('CLAHE: constructor + apply + delete (no createCLAHE)', () => {
  withMats(t => {
    const src = t(new cv.Mat(32, 32, cv.CV_8UC1)); for (let i = 0; i < 1024; i++) src.data[i] = (i * 37) & 63;
    const dst = t(new cv.Mat()), c = t(new cv.CLAHE(2.0, new cv.Size(8, 8)));
    c.apply(src, dst);
    assert.equal(dst.rows, 32); assert.equal(dst.type(), cv.CV_8UC1);
  });
});

test('signature facts: threshold returns T, moments plain object, distanceTransform 32F, watershed 8UC3+32SC1, bilateral rejects 4 channels', () => {
  withMats(t => {
    const g = t(new cv.Mat(40, 40, cv.CV_8UC1, new cv.Scalar(20)));
    for (let y = 10; y < 30; y++) for (let x = 10; x < 30; x++) g.data[y * 40 + x] = 200;
    const b = t(new cv.Mat());
    const T = cv.threshold(g, b, 0, 255, cv.THRESH_BINARY + cv.THRESH_OTSU);
    assert.equal(typeof T, 'number'); assert.ok(T >= 20 && T < 200, `Otsu T ${T}`);
    const m = cv.moments(b, true);
    assert.equal(Object.getPrototypeOf(m), Object.prototype, 'moments returns a plain object'); assert.equal(m.m00, 400); assert.ok('mu20' in m);
    const d = t(new cv.Mat()); cv.distanceTransform(b, d, cv.DIST_L2, 5); assert.equal(d.type(), cv.CV_32F);
    const n = cv.connectedComponentsWithStats(b, t(new cv.Mat()), t(new cv.Mat()), t(new cv.Mat()), 8, cv.CV_32S);
    assert.equal(n, 2, 'count includes background 0');
    const rgb = t(new cv.Mat()); cv.cvtColor(g, rgb, cv.COLOR_GRAY2RGB);
    const mk = t(new cv.Mat(40, 40, cv.CV_32SC1, new cv.Scalar(0))); mk.data32S[0] = 1; mk.data32S[20 * 40 + 20] = 2;
    cv.watershed(rgb, mk);
    assert.ok(mk.data32S.includes(-1), 'watershed writes −1 on boundaries');
    const rgba = t(new cv.Mat(8, 8, cv.CV_8UC4, new cv.Scalar(1, 2, 3, 255)));
    assert.throws(() => cv.bilateralFilter(rgba, t(new cv.Mat()), 5, 25, 5));
    cv.bilateralFilter(g, t(new cv.Mat()), 5, 25, 5);   // 8UC1 accepted
  });
});

// ------------------------------------------------------------------ additional build facts
test('floodFill accepts an empty mask; erode/dilate work in place', () => {
  withMats(t => {
    const img = t(new cv.Mat(10, 10, cv.CV_8UC1, new cv.Scalar(0)));
    cv.floodFill(img, t(new cv.Mat()), new cv.Point(0, 0), new cv.Scalar(255));
    assert.equal(cv.countNonZero(img), 100);
    const m = t(new cv.Mat(9, 9, cv.CV_8UC1, new cv.Scalar(0))); m.data[4 * 9 + 4] = 255;
    const k = t(cv.getStructuringElement(cv.MORPH_RECT, new cv.Size(3, 3)));
    cv.dilate(m, m, k); assert.equal(cv.countNonZero(m), 9, 'in-place dilate');
    cv.erode(m, m, k); assert.equal(cv.countNonZero(m), 1, 'in-place erode');
  });
});

test('mat.clone() shares pixels (same pointer); copyTo is deep', () => {
  withMats(t => {
    const a = t(new cv.Mat(4, 4, cv.CV_8UC1, new cv.Scalar(7)));
    const c = a.clone();   // embind ClassHandle.clone: a second, ref-counted JS handle to the SAME cv::Mat
    assert.equal(c.data.byteOffset, a.data.byteOffset, 'clone: same data pointer');
    c.data[0] = 99; assert.equal(a.data[0], 99, 'write through clone visible in source');
    const d = t(new cv.Mat()); a.copyTo(d);
    assert.notEqual(d.data.byteOffset, a.data.byteOffset, 'copyTo: new pointer');
    d.data[1] = 55; assert.equal(a.data[1], 7, 'source unchanged');
    c.delete();   // ref-counted: deleting the clone handle leaves `a` alive
    assert.equal(a.isDeleted(), false);
  });
});

test('exceptions are numbers (Emscripten pointers); decodeCvException reads the message without exceptionFromPtr', () => {
  withMats(t => {
    const a = t(new cv.Mat(4, 4, cv.CV_8UC1));
    let err;
    try { cv.GaussianBlur(a, t(new cv.Mat()), new cv.Size(4, 4), 0); } catch (e) { err = e; }   // even ksize → cv::Exception
    assert.equal(typeof err, 'number', 'thrown value is a number');
    assert.match(P.decodeCvException(cv, err), /^OpenCV\(4\.12\.0\)/);
    // exceptionFromPtr exists but is never called by the app (crashes Chromium on garbage pointers, D15)
    assert.equal(typeof cv.exceptionFromPtr, 'function');
    assert.doesNotMatch(codeOnly('js/vision/pipeline.js') + codeOnly('workers/vision.worker.js'), /exceptionFromPtr\s*\(/);
  });
});

test('heap growth detaches earlier typed-array views (covered in depth by tests/vision.test.mjs "forced Wasm heap growth")', () => {
  withMats(t => {
    const a = t(new cv.Mat(8, 8, cv.CV_8UC1)); const view = a.data; assert.equal(view.length, 64);
    const hog = t(new cv.Mat(Math.ceil(cv.HEAPU8.length / 4096) + 1, 4096, cv.CV_8UC1));   // forces growth
    assert.ok(hog.rows > 0);
    assert.equal(view.length, 0, 'old view detached after growth'); assert.equal(a.data.length, 64, 'fresh view works');
  });
});

// ------------------------------------------------------------------ Edge Lab facts
test('GaussianBlur σ = 0 uses fixed kernel tables for k = 3, 5, 7 (docs/22 §Edge detection 1)', () => {
  const tables = { 3: [1, 2, 1].map(v => v / 4), 5: [1, 4, 6, 4, 1].map(v => v / 16), 7: [2, 7, 14, 18, 14, 7, 2].map(v => v / 64),
    9: [4, 13, 30, 51, 60, 51, 30, 13, 4].map(v => v / 256) };
  const formula = k => 0.3 * ((k - 1) * 0.5 - 1) + 0.8;
  const gauss = (k, s) => { const w = []; for (let i = 0; i < k; i++) w.push(Math.exp(-((i - (k - 1) / 2) ** 2) / (2 * s * s))); const z = w.reduce((a, b) => a + b); return w.map(v => v / z); };
  withMats(t => {
    const imp = t(new cv.Mat(1, 41, cv.CV_32F, new cv.Scalar(0))); imp.data32F[20] = 1;
    const out = t(new cv.Mat());
    const kernel = k => { cv.GaussianBlur(imp, out, new cv.Size(k, 1), 0, 0, cv.BORDER_CONSTANT); const c = (k - 1) / 2; return Array.from(out.data32F.slice(20 - c, 21 + c)); };
    for (const [k, tab] of Object.entries(tables)) kernel(+k).forEach((v, i) => assert.ok(Math.abs(v - tab[i]) < 1e-6, `k=${k} w${i} ${v} vs table ${tab[i]}`));
    kernel(11).forEach((v, i) => assert.ok(Math.abs(v - gauss(11, formula(11))[i]) < 1e-6, 'k=11 follows the formula'));
    // 8-bit consequence on a pseudo-random 256² image: σ = 0 vs explicit formula σ
    const r = t(new cv.Mat(256, 256, cv.CV_8UC1)); let s = 7;
    for (let i = 0; i < 65536; i++) { s = (Math.imul(s, 1103515245) + 12345) >>> 0; r.data[i] = s >>> 24; }
    const a = t(new cv.Mat()), b = t(new cv.Mat());
    const maxDiff = k => { cv.GaussianBlur(r, a, new cv.Size(k, k), 0, 0, cv.BORDER_DEFAULT); cv.GaussianBlur(r, b, new cv.Size(k, k), formula(k), formula(k), cv.BORDER_DEFAULT);
      let m = 0; for (let i = 0; i < 65536; i++) m = Math.max(m, Math.abs(a.data[i] - b.data[i])); return m; };
    assert.deepEqual([3, 5, 7, 9].map(maxDiff), [6, 4, 3, 0], 'max |Δ| grey levels (docs/22 table)');
  });
});

test('Canny: threshold order irrelevant; GaussianBlur 1×1 identity (details: tests/edges.test.mjs)', () => {
  withMats(t => {
    const g = t(new cv.Mat(32, 32, cv.CV_8UC1)); for (let i = 0; i < 1024; i++) g.data[i] = (i * 2654435761 >>> 0) % 256;
    const e1 = t(new cv.Mat()), e2 = t(new cv.Mat()), b = t(new cv.Mat());
    cv.Canny(g, e1, 50, 150, 3, false); cv.Canny(g, e2, 150, 50, 3, false);
    assert.deepEqual(Array.from(e1.data), Array.from(e2.data));
    cv.GaussianBlur(g, b, new cv.Size(1, 1), 3, 3, cv.BORDER_DEFAULT);
    assert.deepEqual(Array.from(b.data), Array.from(g.data));
  });
});

test('imread / imshow need DOM classes: ReferenceError without them (Node). BROWSER-ONLY worker fact → tests/edges.browser.mjs W1/W2', () => {
  // In Node, as in a dedicated worker, HTMLImageElement / HTMLCanvasElement are undefined, so the type checks themselves throw.
  // The real worker + OffscreenCanvas behaviour (and that edgeDetect's scoped shims make both calls work) is asserted in
  // Chromium by tests/edges.browser.mjs (W1, W2, W3); this is the Node analogue of the same code path.
  assert.equal(typeof globalThis.HTMLImageElement, 'undefined');
  const fakeCanvas = { width: 2, height: 2, getContext: () => null };
  assert.throws(() => cv.imread(fakeCanvas), e => e instanceof ReferenceError && /HTMLImageElement/.test(e.message));
  withMats(t => assert.throws(() => cv.imshow(fakeCanvas, t(new cv.Mat(2, 2, cv.CV_8UC1))), e => e instanceof ReferenceError && /HTMLCanvasElement/.test(e.message)));
  const src = readFileSync(path.join(ROOT, 'vendor/opencv-4.12.0/opencv.js'), 'utf8');
  assert.ok(src.includes('img instanceof HTMLCanvasElement||img instanceof OffscreenCanvas'), 'imread accepts OffscreenCanvas in principle');
  assert.ok(src.includes('if(!(canvas instanceof HTMLCanvasElement)){throw new Error("Please input the valid canvas element or id.")}'), 'imshow accepts HTMLCanvasElement only');
});

// ------------------------------------------------------------------ OPENCV_FUNCTIONS_USED (slide 6)
test('OPENCV_FUNCTIONS_USED: sorted, unique, frozen, and every entry exists in this build', () => {
  const L = P.OPENCV_FUNCTIONS_USED;
  assert.ok(Object.isFrozen(L)); assert.ok(L.length >= 40);
  assert.deepEqual([...L].sort(), [...L], 'sorted'); assert.equal(new Set(L).size, L.length, 'unique');
  for (const f of L) assert.equal(typeof cv[f], 'function', `cv.${f} exists in the vendored build`);
  for (const f of ['watershed', 'exceptionFromPtr', 'createCLAHE']) assert.ok(!L.includes(f), `${f} is not called by the app`);
});

test('OPENCV_FUNCTIONS_USED is complete and not stale (static scan of pipeline.js + vision.worker.js, comments excluded)', () => {
  const code = codeOnly('js/vision/pipeline.js') + '\n' + codeOnly('workers/vision.worker.js');
  const called = new Set([...code.matchAll(/\bcv\.([A-Za-z_][A-Za-z0-9_]*)/g)].map(m => m[1]).filter(k => typeof cv[k] === 'function'));
  const L = new Set(P.OPENCV_FUNCTIONS_USED);
  assert.deepEqual([...called].filter(k => !L.has(k)).sort(), [], 'called in code but missing from the list');
  assert.deepEqual([...L].filter(k => !called.has(k)).sort(), [], 'listed but never referenced in code');
});

test('OPENCV_FUNCTIONS_USED covers every cv function touched while running all pipelines, QC and edgeDetect (dynamic Proxy)', () => {
  const seen = new Set();
  const spy = new Proxy(cv, { get(o, k) { const v = o[k]; if (typeof v === 'function' && typeof k === 'string') seen.add(k); return v; } });
  const W = 160, H = 120, d = new Uint8ClampedArray(W * H * 4);
  for (let i = 0; i < W * H; i++) { const x = i % W, y = (i / W) | 0, v = ((x % 40) - 20) ** 2 + ((y % 40) - 20) ** 2 < 150 ? 200 : 30; d.set([v, v - 10, v + 10, 255], i * 4); }
  const img = { data: d, width: W, height: H };
  const variants = [
    ...P.METHODS.pipelines.map(p => ({ threshold: { method: p.threshold }, instance: { method: p.instance } })),
    { channel: 'red', invert: true, background: { method: 'gaussianDivide', radius: 15 }, denoise: { method: 'median', ksize: 5 }, clahe: { enabled: true } },
    { channel: 'max', denoise: { method: 'bilateral' }, morphology: { closeRadius: 2, removeBorder: true }, maxSide: 100 },
  ];
  for (const v of variants) { P.analyze(spy, img, v); P.qualityMetrics(spy, img, v); }
  P.edgeDetect(spy, img, { maxSide: 100 });
  // canvas path with worker-like globals (fake OffscreenCanvas) so cv.imread / cv.imshow are exercised
  class FakeOC { constructor(w, h) { this.width = w; this.height = h; this.px = new Uint8ClampedArray(w * h * 4); const c = this;
    this.ctx = { getImageData: (x, y, w2, h2) => ({ data: new Uint8ClampedArray(c.px), width: w2, height: h2 }), putImageData: () => {}, clearRect: () => {} }; }
    getContext() { return this.ctx; } }
  globalThis.OffscreenCanvas = FakeOC; globalThis.ImageData = class { constructor(a, w, h) { this.data = a; this.width = w; this.height = h; } };
  try {
    const c = new FakeOC(W, H); c.px.set(d);
    const r = P.edgeDetect(spy, c, { outCanvas: new FakeOC(1, 1) });
    assert.deepEqual(r.io, { read: 'cv.imread', show: 'cv.imshow' });
  } finally { delete globalThis.OffscreenCanvas; delete globalThis.ImageData; }
  const L = new Set(P.OPENCV_FUNCTIONS_USED);
  assert.deepEqual([...seen].filter(k => !L.has(k)).sort(), [], 'touched at run time but not listed');
  assert.ok(seen.size >= 35, `coverage of the list at run time: ${seen.size}/${L.size}`);
});
