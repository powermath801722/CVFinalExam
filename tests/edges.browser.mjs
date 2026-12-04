// Browser test of MSRLPipeline.edgeDetect in Playwright Chromium (Iris; Edge Lab, D22, docs/architecture.md §7.1).
// Run: node tests/edges.browser.mjs
//
// Question answered (docs/13 "Edge Lab"): do the vendored OpenCV.js 4.12.0 cv.imread / cv.imshow work with an
// OffscreenCanvas inside a dedicated Web Worker, and does edgeDetect run the five named calls there?
//   W1  raw cv.imread(OffscreenCanvas) in a worker (no shims)            → records the error (expected: ReferenceError)
//   W2  raw cv.imshow(OffscreenCanvas, mat) in a worker (no shims)       → records the error (expected: ReferenceError)
//   W3  edgeDetect(cv, OffscreenCanvas, {outCanvas: OffscreenCanvas})   → io = cv.imread / cv.imshow, no fallback notes
//   W4  canvas path edges == {data,width,height} path edges; out canvas pixels == edges; shims removed; 0 live Mats
//   W5  out canvas → transferToImageBitmap() works (the worker's preview)
//   M1  main thread: imread/imshow with HTMLCanvasElement; edgeDetect with an OffscreenCanvas output on the main thread
// The worker script is served from memory under /workers/ (so it gets the worker CSP, like the app's worker); nothing is
// written into the app tree. Test images are SYNTHETIC (a white rectangle drawn with integer fillRect on black).
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const PAGE_CSP = "default-src 'self'; script-src 'self'; worker-src 'self'; img-src 'self' blob: data:; style-src 'self'; object-src 'none'; base-uri 'self'";
const WORKER_CSP = "default-src 'self'; script-src 'self' 'wasm-unsafe-eval' 'unsafe-eval'";
const MAIN_CV_CSP = "default-src 'self'; script-src 'self' 'wasm-unsafe-eval' 'unsafe-eval'";   // M1 page loads OpenCV on the main thread
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8' };

// Shared readiness helper (the 4.12.0 Module is a thenable: never resolve a Promise with it; delete `then` afterwards).
const READY = `
function cvReady() {
  return new Promise(function (resolve, reject) {
    var m = self.cv;
    function done(mod) { if (mod && typeof mod.then === 'function') { try { delete mod.then; } catch (_) { mod.then = undefined; } } self.cv = mod; resolve(); }
    if (m instanceof Promise) { m.then(function (mod) { done(mod); }, reject); return; }
    if (m && m.Mat) { done(m); return; }
    if (m && typeof m.then === 'function') { m.then(function () { done(m); }); return; }
    m.onRuntimeInitialized = function () { done(m); };
  });
}
function drawRect(c, x0, y0, w, h) { var g = c.getContext('2d'); g.fillStyle = '#000'; g.fillRect(0, 0, c.width, c.height); g.fillStyle = '#fff'; g.fillRect(x0, y0, w, h); return g; }
function countingCv(real) {
  var tracked = [];
  function reg(v) { if (v && typeof v === 'object' && typeof v.isDeleted === 'function' && tracked.indexOf(v) < 0) tracked.push(v); return v; }
  var proxy = new Proxy(real, { get: function (o, k) { var v = o[k]; if (typeof v !== 'function') return v;
    if (k === 'Mat' || k === 'MatVector' || k === 'CLAHE') return new Proxy(v, { construct: function (T, a) { return reg(new (Function.prototype.bind.apply(T, [null].concat(a)))()); } });
    if (/^[A-Z]/.test(k)) return v; return function () { return reg(v.apply(o, arguments)); }; } });
  return { cv: proxy, live: function () { return tracked.filter(function (m) { return !m.isDeleted(); }).length; }, n: function () { return tracked.length; } };
}
function errInfo(e) { return e instanceof Error ? (e.name + ': ' + e.message) : ('non-Error ' + typeof e + ' ' + String(e)); }
`;

const WORKER_JS = `importScripts('/vendor/opencv-4.12.0/opencv.js', '/js/vision/pipeline.js');
${READY}
self.onmessage = async function () {
  var out = {};
  try {
    await cvReady();
    var cv = self.cv, P = self.MSRLPipeline;
    out.env = { HTMLCanvasElement: typeof HTMLCanvasElement, HTMLImageElement: typeof HTMLImageElement, OffscreenCanvas: typeof OffscreenCanvas, ImageData: typeof ImageData, pipelineVersion: P.VERSION };
    var W = 96, H = 80, inC = new OffscreenCanvas(W, H); drawRect(inC, 30, 20, 30, 30);
    // W1 raw imread, no shims
    try { var m = cv.imread(inC); out.rawImread = 'OK ' + m.cols + 'x' + m.rows; m.delete(); } catch (e) { out.rawImread = errInfo(e); }
    // W2 raw imshow, no shims
    var tmp = new cv.Mat(4, 4, cv.CV_8UC1);
    try { cv.imshow(new OffscreenCanvas(1, 1), tmp); out.rawImshow = 'OK'; } catch (e) { out.rawImshow = errInfo(e); } finally { tmp.delete(); }
    // W3 / W4 edgeDetect, canvas in + canvas out, with Mat accounting
    var acct = countingCv(cv), outC = new OffscreenCanvas(1, 1);
    var r = P.edgeDetect(acct.cv, inC, { outCanvas: outC, blurKsize: 1 });
    out.io = r.io; out.notes = r.notes; out.edgeCount = r.edgeCount; out.timings = r.timings; out.tracked = acct.n(); out.live = acct.live();
    out.globalsAfter = { HTMLCanvasElement: typeof HTMLCanvasElement, HTMLImageElement: typeof HTMLImageElement };
    var id = inC.getContext('2d').getImageData(0, 0, W, H);
    var ref = P.edgeDetect(cv, { data: id.data, width: W, height: H }, { blurKsize: 1 });
    var same = ref.edges.length === r.edges.length; for (var i = 0; same && i < r.edges.length; i++) same = ref.edges[i] === r.edges[i];
    out.sameAsImageDataPath = same;
    var od = outC.getContext('2d').getImageData(0, 0, outC.width, outC.height).data, shown = outC.width === W && outC.height === H;
    for (var p = 0; shown && p < r.edges.length; p++) shown = od[p * 4] === r.edges[p] && od[p * 4 + 1] === r.edges[p] && od[p * 4 + 3] === 255;
    out.outCanvasMatchesEdges = shown;
    // W5 preview bitmap
    var bmp = outC.transferToImageBitmap(); out.bitmap = bmp.width + 'x' + bmp.height; bmp.close();
    // default options, larger synthetic image, timings for the record (single run; not a benchmark)
    var big = new OffscreenCanvas(1024, 768); drawRect(big, 200, 150, 400, 300);
    var rb = P.edgeDetect(cv, big, { outCanvas: new OffscreenCanvas(1, 1) });
    out.big = { io: rb.io, edgeCount: rb.edgeCount, timings: rb.timings };
  } catch (e) { out.fatal = errInfo(e) + (e && e.stage ? ' (stage ' + e.stage + ')' : ''); }
  self.postMessage(out);
};`;

const MAIN_JS = `${READY}
window.runMain = async function () {
  var out = {};
  await cvReady();
  var cv = self.cv, P = self.MSRLPipeline;
  var W = 96, H = 80, c = document.createElement('canvas'); c.width = W; c.height = H; drawRect(c, 30, 20, 30, 30);
  var m = cv.imread(c); out.imreadHTMLCanvas = m.cols + 'x' + m.rows + ' type ' + m.type(); m.delete();
  var o = document.createElement('canvas');
  var r1 = P.edgeDetect(cv, c, { outCanvas: o, blurKsize: 1 }); out.htmlCanvas = { io: r1.io, notes: r1.notes, edgeCount: r1.edgeCount, out: o.width + 'x' + o.height };
  var oc = new OffscreenCanvas(W, H); drawRect(oc, 30, 20, 30, 30);
  var acct = countingCv(cv);
  var r2 = P.edgeDetect(acct.cv, oc, { outCanvas: new OffscreenCanvas(1, 1), blurKsize: 1 }); out.offscreenOnMain = { io: r2.io, notes: r2.notes, edgeCount: r2.edgeCount, live: acct.live() };
  return out;
};
window.__ready = true;`;

const VIRTUAL = {
  '/__edges/index.html': [MIME['.html'], '<!doctype html><meta charset="utf-8"><title>edges worker test</title><p>edges</p>', PAGE_CSP],
  '/workers/__edges-test.worker.js': [MIME['.js'], WORKER_JS, WORKER_CSP],
  '/__edges/main.html': [MIME['.html'], '<!doctype html><meta charset="utf-8"><title>edges main test</title><script src="/vendor/opencv-4.12.0/opencv.js"></script><script src="/js/vision/pipeline.js"></script><script src="/__edges/main.js"></script>', MAIN_CV_CSP],
  '/__edges/main.js': [MIME['.js'], MAIN_JS, MAIN_CV_CSP],
};

const server = http.createServer((req, res) => {
  const p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  const headers = { 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-store' };
  if (VIRTUAL[p]) { res.writeHead(200, { ...headers, 'Content-Type': VIRTUAL[p][0], 'Content-Security-Policy': VIRTUAL[p][2] }); return res.end(VIRTUAL[p][1]); }
  const file = path.join(ROOT, path.normalize(p).replace(/^([/\\])+/, ''));
  if (!file.startsWith(ROOT + path.sep)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, buf) => {
    if (err) { res.writeHead(404, headers); return res.end('not found'); }
    res.writeHead(200, { ...headers, 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Content-Security-Policy': p.startsWith('/workers/') ? WORKER_CSP : MAIN_CV_CSP });
    res.end(buf);
  });
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;

const results = [];
const check = (name, ok, detail) => { results.push(!!ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`); };
const browser = await chromium.launch();
const page = await browser.newPage();
const logs = [];
page.on('console', (m) => logs.push(`[${m.type()}] ${m.text()}`));
page.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}`));
page.setDefaultTimeout(120000);
try {
  console.log(`Chromium ${browser.version()} — images SYNTHETIC`);
  await page.goto(`${base}/__edges/index.html`);
  const w = await page.evaluate(() => new Promise((resolve) => {
    const wk = new Worker('/workers/__edges-test.worker.js');
    wk.onmessage = (ev) => { resolve(ev.data); wk.terminate(); };
    wk.onerror = (ev) => resolve({ fatal: 'worker error: ' + (ev.message || 'unknown') });
    wk.postMessage('go');
  }));
  console.log('worker result:', JSON.stringify(w));
  check('worker ran without a fatal error', !w.fatal, w.fatal);
  if (!w.fatal) {
    check('W0 worker globals: no HTMLCanvasElement/HTMLImageElement, OffscreenCanvas present', w.env.HTMLCanvasElement === 'undefined' && w.env.HTMLImageElement === 'undefined' && w.env.OffscreenCanvas === 'function', JSON.stringify(w.env));
    check('W1 raw cv.imread(OffscreenCanvas) in a worker throws (fact recorded in docs/13)', /^ReferenceError/.test(w.rawImread), w.rawImread);
    check('W2 raw cv.imshow(OffscreenCanvas) in a worker throws (fact recorded in docs/13)', /^ReferenceError/.test(w.rawImshow), w.rawImshow);
    check('W3 edgeDetect in a worker uses cv.imread and cv.imshow (no fallback)', w.io.read === 'cv.imread' && w.io.show === 'cv.imshow' && w.notes.length === 0, JSON.stringify(w.io) + ' notes ' + JSON.stringify(w.notes));
    check('W4a canvas path edges identical to the {data,width,height} path', w.sameAsImageDataPath === true);
    check('W4b output OffscreenCanvas pixels equal the edge map (cv.imshow drew it)', w.outCanvasMatchesEdges === true);
    check('W4c temporary shims removed after the call', w.globalsAfter.HTMLCanvasElement === 'undefined' && w.globalsAfter.HTMLImageElement === 'undefined');
    check('W4d Mat accounting in the worker: 0 live', w.live === 0 && w.tracked >= 4, `tracked ${w.tracked}, live ${w.live}`);
    check('W4e white 30×30 square → edge count within ±10 % of the 116-px ring', w.edgeCount >= 104 && w.edgeCount <= 128, `edgeCount ${w.edgeCount}`);
    check('W5 out canvas → ImageBitmap preview', w.bitmap === '96x80', w.bitmap);
    check('W6 1024×768 default options via cv.imread/cv.imshow', w.big.io.read === 'cv.imread' && w.big.io.show === 'cv.imshow' && w.big.edgeCount > 0,
      `edgeCount ${w.big.edgeCount}, timings ms ${JSON.stringify(Object.fromEntries(Object.entries(w.big.timings).map(([k, v]) => [k, +v.toFixed(2)])))}`);
  }
  await page.goto(`${base}/__edges/main.html`);
  await page.waitForFunction(() => window.__ready === true);
  const m = await page.evaluate(() => window.runMain());
  console.log('main-thread result:', JSON.stringify(m));
  check('M1a main thread: cv.imread(HTMLCanvasElement) works', /^96x80 type 24$/.test(m.imreadHTMLCanvas), m.imreadHTMLCanvas);
  check('M1b main thread: edgeDetect(HTMLCanvasElement → HTMLCanvasElement) uses cv.imread + cv.imshow', m.htmlCanvas.io.read === 'cv.imread' && m.htmlCanvas.io.show === 'cv.imshow' && m.htmlCanvas.out === '96x80');
  check('M1c main thread: OffscreenCanvas output → cv.imshow rejects it, putImageData fallback (noted), 0 live', m.offscreenOnMain.io.read === 'cv.imread' && m.offscreenOnMain.io.show === 'putImageData' && m.offscreenOnMain.notes.length === 1 && m.offscreenOnMain.live === 0 && m.offscreenOnMain.edgeCount === m.htmlCanvas.edgeCount, JSON.stringify(m.offscreenOnMain));
} catch (e) {
  check('browser test harness', false, e && e.stack ? e.stack : String(e));
} finally {
  await browser.close(); server.close();
}
// Expected noise: Emscripten first tries fetch() on the embedded data: URI of the Wasm, which the CSP (no connect-src data:)
// blocks; it then instantiates from the decoded bytes. Not an edge-pipeline error, so it is filtered here.
const errs = logs.filter((l) => /error/i.test(l) && !/data:application\/octet-stream/.test(l));
if (errs.length) console.log('console:', errs.join('\n'));
const failed = results.filter((x) => !x).length;
console.log(`\n${results.length - failed}/${results.length} edge browser checks passed`);
process.exit(failed ? 1 : 0);
