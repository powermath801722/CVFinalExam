// Browser test of workers/vision.worker.js + js/worker-client.js in Playwright Chromium. Owner: Forge.
// Run: node tests/worker.browser.mjs            (uses the real js/vision/pipeline.js)
//      node tests/worker.browser.mjs --stub     (only if pipeline.js is absent: serves a tiny in-memory stub — NOT a real pass)
// Serves the repo with node:http and the CSP of decision D2: pages get a strict `script-src 'self'`; responses under /workers/
// get `script-src 'self' 'wasm-unsafe-eval' 'unsafe-eval'`. Test images are SYNTHETIC (canvas-drawn discs).
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const USE_STUB = process.argv.includes('--stub');

const PAGE_CSP = "default-src 'self'; script-src 'self'; worker-src 'self'; img-src 'self' blob: data:; style-src 'self'; object-src 'none'; base-uri 'self'";
const WORKER_CSP = "default-src 'self'; script-src 'self' 'wasm-unsafe-eval' 'unsafe-eval'";
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.json': 'application/json', '.png': 'image/png', '.css': 'text/css', '.wasm': 'application/wasm' };

// Virtual test files (served from memory so nothing is written into the app tree).
const VIRTUAL = {
  '/__test/index.html': ['text/html; charset=utf-8', '<!doctype html><meta charset="utf-8"><title>worker test</title><script type="module" src="/__test/harness.js"></script><p>worker test</p>'],
  '/__test/harness.js': ['text/javascript; charset=utf-8', `
import { VisionClient, preflight } from '/js/worker-client.js';
// count Worker constructions (coalesced-recovery check)
const W0 = window.Worker; window.__w = { created: 0 }; window.Worker = class extends W0 { constructor(...a) { super(...a); window.__w.created++; } };
function makeImage(n, seed = 1) {
  const c = new OffscreenCanvas(n, n); const g = c.getContext('2d');
  g.fillStyle = 'rgb(25,25,25)'; g.fillRect(0, 0, n, n);
  let s = seed >>> 0; const rnd = () => ((s = (Math.imul(s, 1103515245) + 12345) >>> 0) / 4294967296); // exact 32-bit LCG
  g.fillStyle = 'rgb(210,210,210)';
  const step = 48;
  for (let y = step / 2; y < n; y += step) for (let x = step / 2; x < n; x += step) {
    if (rnd() < 0.2) continue;
    g.beginPath(); g.arc(x + (rnd() - 0.5) * 12, y + (rnd() - 0.5) * 12, 8 + rnd() * 7, 0, Math.PI * 2); g.fill();
  }
  return g.getImageData(0, 0, n, n);
}
function rawWorker(url) {
  const w = new Worker(url); let n = 0; const waiters = new Map();
  w.onmessage = (ev) => { const m = ev.data; if (m.type === 'progress') return; const r = waiters.get(m.id); if (r) { waiters.delete(m.id); r(m); } };
  return { w, call(msg, transfer = []) { const id = ++n; return new Promise((r) => { waiters.set(id, r); w.postMessage({ id, ...msg }, transfer); }); } };
}
window.T = { VisionClient, preflight, makeImage, rawWorker };
window.__harnessReady = true;
`],
};
const STUB_PIPELINE = `(function (root) { // TEST-ONLY STUB (served from memory by tests/worker.browser.mjs --stub)
  function analyze(cv, img, config, onProgress) {
    var t = {}; var t0 = Date.now(); var src = cv.matFromImageData(img), g = new cv.Mat(), b = new cv.Mat(), l = new cv.Mat();
    try {
      cv.cvtColor(src, g, cv.COLOR_RGBA2GRAY); onProgress && onProgress('gray', 20);
      for (var k = 0; k < (config.slow || 0); k++) cv.GaussianBlur(g, b, new cv.Size(31, 31), 9);
      var thr = cv.threshold(g, b, 0, 255, cv.THRESH_BINARY | cv.THRESH_OTSU); onProgress && onProgress('threshold', 60);
      var n = cv.connectedComponents(b, l, 8, cv.CV_32S) - 1; onProgress && onProgress('label', 100);
      t.total = Date.now() - t0;
      var proc = new Uint8ClampedArray(img.width * img.height * 4);
      return { width: img.width, height: img.height, scale: 1, labels: new Int32Array(l.data32S), count: n, threshold: thr, objects: [], qc: {}, processed: proc, timings: t, opencv: '4.12.0', pipelineVersion: 'stub' };
    } finally { src.delete(); g.delete(); b.delete(); l.delete(); }
  }
  root.MSRLPipeline = { VERSION: 'stub', DEFAULT_CONFIG: {}, analyze: analyze, qualityMetrics: function () { return { warnings: [] }; } };
})(self);`;

// Mat accounting (same idea as countingCv in tests/vision.test.mjs): wraps self.cv so every embind object the pipeline
// receives is tracked; live() = tracked objects not yet deleted. Evaluated inside the worker by Playwright.
const COUNTING_CV = `(() => {
  const real = self.cv; const tracked = []; const seen = new Set();
  const reg = (v) => { if (v && typeof v === 'object' && typeof v.isDeleted === 'function' && !seen.has(v)) { seen.add(v); tracked.push(v);
    for (const m of ['clone', 'get']) if (typeof v[m] === 'function') { const f = v[m].bind(v); v[m] = (...a) => reg(f(...a)); } } return v; };
  self.cv = new Proxy(real, { get(o, k) { const v = o[k]; if (typeof v !== 'function') return v;
    if (k === 'Mat' || k === 'MatVector' || k === 'CLAHE') return new Proxy(v, { construct: (T, a) => reg(new T(...a)) });
    if (/^[A-Z]/.test(k)) return v; return (...a) => reg(v.apply(o, a)); } });
  self.__acct = { tracked, live: () => tracked.filter((m) => !m.isDeleted()).length };
})()`;
const pipelineExists = fs.existsSync(path.join(ROOT, 'js/vision/pipeline.js'));
if (!pipelineExists && !USE_STUB) { console.error('FAIL: js/vision/pipeline.js not found (use --stub for a protocol-only smoke test)'); process.exit(2); }
if (USE_STUB && pipelineExists) console.warn('note: --stub ignored because js/vision/pipeline.js exists');

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  const p = decodeURIComponent(url.pathname);
  const headers = { 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-store' };
  headers['Content-Security-Policy'] = p.startsWith('/workers/') ? WORKER_CSP : PAGE_CSP;
  if (VIRTUAL[p]) { res.writeHead(200, { ...headers, 'Content-Type': VIRTUAL[p][0] }); return res.end(VIRTUAL[p][1]); }
  if (p === '/js/vision/pipeline.js' && !pipelineExists && USE_STUB) { res.writeHead(200, { ...headers, 'Content-Type': MIME['.js'] }); return res.end(STUB_PIPELINE); }
  const file = path.join(ROOT, path.normalize(p).replace(/^([/\\])+/, ''));
  if (!file.startsWith(ROOT + path.sep)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, buf) => {
    if (err) { res.writeHead(404, headers); return res.end('not found'); }
    res.writeHead(200, { ...headers, 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
    res.end(buf);
  });
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;

const results = [];
const check = (name, ok, detail) => { results.push({ name, ok: !!ok }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`); };

const browser = await chromium.launch();
const page = await browser.newPage();
const consoleLines = [];
page.on('console', (m) => consoleLines.push(`[${m.type()}] ${m.text()}`));
page.on('pageerror', (e) => consoleLines.push(`[pageerror] ${e.message}`));
page.setDefaultTimeout(180000);

try {
  await page.goto(`${base}/__test/index.html`);
  await page.waitForFunction(() => window.__harnessReady === true);
  console.log(`Chromium ${browser.version()} — pipeline: ${pipelineExists ? 'js/vision/pipeline.js' : 'TEST STUB'} — images SYNTHETIC`);

  // 1. init
  const r1 = await page.evaluate(async () => {
    const states = [];
    window.client = new T.VisionClient({ url: '/workers/vision.worker.js', onState: (s, d) => states.push(s) });
    window.clientStates = states;
    const t0 = performance.now();
    const info = await client.init();
    return { info, ms: performance.now() - t0, states: [...new Set(states)] };
  });
  check('init → ready with OpenCV 4.12.0', r1.info.opencv === '4.12.0' && r1.states.includes('loading') && r1.states.at(-1) === 'ready',
    `opencv ${r1.info.opencv}, pipeline ${r1.info.pipelineVersion}, heap ${(r1.info.heap / 2 ** 20).toFixed(0)} MB, ${r1.ms.toFixed(0)} ms, states ${r1.states.join('→')}`);

  // 2. analyze + progress
  const r2 = await page.evaluate(async () => {
    const img = T.makeImage(1024, 3); const progress = [];
    const t0 = performance.now();
    const res = await client.analyze(img, {}, { onProgress: (p) => progress.push(p) });
    return { ms: performance.now() - t0, count: res.count, labelsOk: res.labels instanceof Int32Array && res.labels.length === res.width * res.height,
      processedOk: res.processed instanceof Uint8ClampedArray && res.processed.length === res.width * res.height * 4,
      objects: res.objects?.length, progress: progress.map((p) => `${p.stage}:${p.pct}`), state: client.state, timings: res.timings };
  });
  check('analyze 1024² synthetic → count > 0, labels/processed typed arrays', r2.count > 0 && r2.labelsOk && r2.processedOk && r2.state === 'ready',
    `count ${r2.count}, objects ${r2.objects}, ${r2.ms.toFixed(0)} ms round trip`);
  check('progress events received', r2.progress.length > 0, r2.progress.join(' '));

  // 3. invalid config → error propagated, worker still usable
  const r3 = await page.evaluate(async () => {
    let err = null;
    try { await client.analyze(T.makeImage(256), { threshold: { method: 'no-such-method' } }); } catch (e) { err = { message: e.message, stage: e.stage, reason: e.reason }; }
    let bad = null;
    try { await client.analyze({ data: new Uint8ClampedArray(10), width: 5, height: 5 }, {}); } catch (e) { bad = { message: e.message, stage: e.stage }; }
    const ok = await client.analyze(T.makeImage(256), {});
    return { err, bad, count: ok.count, state: client.state };
  });
  check('invalid config → rejection with message+stage; next job works', r3.err && r3.err.reason === 'worker' && r3.count > 0 && r3.state === 'ready', JSON.stringify(r3.err));
  check('malformed imageData → rejection at stage decode', r3.bad && r3.bad.stage === 'decode', JSON.stringify(r3.bad));

  // 4. cancel during a big job
  const r4 = await page.evaluate(async () => {
    const states = []; const c = client; const prev = c.onState; c.onState = (s, d) => { states.push(s); prev(s, d); };
    const big = T.makeImage(4096, 5);
    let firstProgress; const seen = new Promise((r) => (firstProgress = r));
    const t0 = performance.now();
    const job = c.analyze(big, { maxSide: 4096 }, { onProgress: () => firstProgress() });
    const queued = c.analyze(T.makeImage(256), {});      // queued behind the big job; cancel rejects it too
    await Promise.race([seen, new Promise((r) => setTimeout(r, 1500))]);
    const tCancel = performance.now();
    c.cancel();
    const outcome = await job.then(() => 'resolved', (e) => e.message);
    const queuedOutcome = await queued.then(() => 'resolved', (e) => e.message);
    const cancelLatency = performance.now() - tCancel;
    const next = await c.analyze(T.makeImage(512, 9), {});
    c.onState = prev;
    return { outcome, queuedOutcome, cancelLatency, sinceStart: tCancel - t0, nextCount: next.count, states, state: c.state };
  });
  const seq4 = r4.states.join('→');
  check("cancel during 4096² job → rejected 'cancelled', next job works",
    r4.outcome === 'cancelled' && r4.queuedOutcome === 'cancelled' && r4.nextCount > 0 && /cancelled→recovering.*ready/.test(seq4) && r4.state === 'ready',
    `cancelled after ${r4.sinceStart.toFixed(0)} ms, reject latency ${r4.cancelLatency.toFixed(1)} ms, next count ${r4.nextCount}, states ${dedupe(r4.states)}`);

  // 5. watchdog
  const r5 = await page.evaluate(async () => {
    const states = [];
    const c = new T.VisionClient({ url: '/workers/vision.worker.js', timeoutMs: 30, timeoutPerMegapixelMs: 0, onState: (s) => states.push(s) });
    await c.init();
    let msg = null;
    try { await c.analyze(T.makeImage(2048, 2), {}); } catch (e) { msg = e.message; }
    await new Promise((r) => { const t = setInterval(() => { if (c.state === 'ready') { clearInterval(t); r(); } }, 20); });
    c.timeoutMs = 60000;
    const ok = await c.analyze(T.makeImage(512), {});
    c.dispose();
    return { msg, states, count: ok.count };
  });
  check('watchdog (30 ms) → timeout rejection, recovering → ready, next job works',
    r5.msg === 'timeout: worker restarted' && /processing→recovering.*ready/.test(r5.states.join('→')) && r5.count > 0,
    `${r5.msg}; states ${dedupe(r5.states)}`);

  // 6. main-thread responsiveness during 2048² analysis
  const r6 = await page.evaluate(async () => {
    const img = T.makeImage(2048, 4);
    await client.analyze(T.makeImage(256), {});           // ensure warm
    let maxGap = 0, frames = 0, last = performance.now(), running = true;
    const tick = (t) => { maxGap = Math.max(maxGap, t - last); last = t; frames++; if (running) requestAnimationFrame(tick); };
    await new Promise((r) => requestAnimationFrame((t) => { last = t; requestAnimationFrame(tick); r(); }));
    const t0 = performance.now();
    const res = await client.analyze(img, {});
    const ms = performance.now() - t0;
    await new Promise((r) => requestAnimationFrame(() => r()));
    running = false;
    return { maxGap, frames, ms, count: res.count };
  });
  check('main-thread max rAF gap during 2048² analysis < 100 ms', r6.maxGap < 100 && r6.frames > 2,
    `max gap ${r6.maxGap.toFixed(1)} ms over ${r6.frames} frames, analysis ${r6.ms.toFixed(0)} ms, count ${r6.count}`);

  // 6b. determinism across Wasm heap growth: fresh worker (128 MB heap), the same 2048² image twice → identical counts
  const r6b = await page.evaluate(async () => {
    const c = new T.VisionClient({ url: '/workers/vision.worker.js' });
    const before = (await c.init()).heap;
    const img = T.makeImage(2048, 4);
    const a = await c.analyze(img, {}); const hA = (await c.memory()).heap;
    const b = await c.analyze(img, {});
    c.dispose();
    return { before, hA, a: a.count, b: b.count };
  });
  check('same 2048² image twice on a fresh worker → identical count > 0 (heap growth must not change results)', r6b.a === r6b.b && r6b.a > 0,
    `first ${r6b.a}, second ${r6b.b}, heap ${(r6b.before / 2 ** 20).toFixed(0)} → ${(r6b.hA / 2 ** 20).toFixed(0)} MB during first job`);

  // 7. N7 leak check by Mat accounting inside the worker (Proxy over self.cv counts live embind objects); heap = info only
  const wk7 = await newWorkerOf(page, () => page.evaluate(async () => { window.c7 = new T.VisionClient({ url: '/workers/vision.worker.js' }); await c7.init(); }));
  await wk7.evaluate(COUNTING_CV);
  const r7 = await page.evaluate(async () => {
    const img = T.makeImage(1024, 11); const heaps = [];
    for (let i = 0; i < 2; i++) await c7.analyze(img, {});
    for (let i = 0; i < 10; i++) { await c7.analyze(img, {}); await c7.qc(img, {}); heaps.push((await c7.memory()).heap); }
    return heaps;
  });
  const acct = await wk7.evaluate(() => ({ tracked: self.__acct.tracked.length, live: self.__acct.live() }));
  await page.evaluate(() => c7.dispose());
  check('no leaked OpenCV objects after 12 analyze + 10 qc jobs (Mat accounting in worker)', acct.tracked > 100 && acct.live === 0,
    `tracked ${acct.tracked} objects, live ${acct.live}; heap MB (info) ${r7.map((h) => (h / 2 ** 20).toFixed(0)).join(',')}`);

  // ---------------- Masterclass (D21/D22, architecture §7.2): edges RPC, startup and copy/transfer costs ----------------
  const re = await page.evaluate(async () => {
    const c = new T.VisionClient({ url: '/workers/vision.worker.js' }); const info = await c.init();
    const img = T.makeImage(640, 7); const bmp = await createImageBitmap(img); const progress = [];
    const r = await c.edges(bmp, { low: 50, high: 150, blurKsize: 5 }, { onProgress: (p) => progress.push(p.stage) });
    const pv = r.preview; const pc = new OffscreenCanvas(pv.width, pv.height); pc.getContext('2d').drawImage(pv, 0, 0);
    const px = pc.getContext('2d').getImageData(0, 0, pv.width, pv.height).data; let same = 0;
    for (let i = 0; i < r.edges.length; i++) if (px[4 * i] === r.edges[i]) same++;
    const nonBinary = r.edges.some((v) => v !== 0 && v !== 255);
    const bmpStillUsable = bmp.width === 640;   // transfer:false → the caller's bitmap was copied, not detached
    pv.close();
    const big = T.makeImage(3000, 2); const down = await c.edges(big, { maxSide: 1024 });
    let tooLarge = null; try { const n = 14000; await c.edges({ data: new Uint8ClampedArray(n * n * 4), width: n, height: n }, {}); } catch (e) { tooLarge = { reason: e.reason, stage: e.stage }; }
    const memCost = c.lastJob; await c.memory(); const memJob = c.lastJob;
    const out = { info, w: r.width, h: r.height, len: r.edges.length, frac: r.edgeFraction, io: r.io, previewVia: r.previewVia, previewW: pv.width,
      same, nonBinary, progress, bmpStillUsable, timings: r.timings, transfer: r.transfer, transferMs: r.transferMs,
      down: { w: down.width, h: down.height, scale: down.scale, notes: down.notes }, tooLarge, memJob, memCost, state: c.state };
    c.dispose(); return out;
  });
  const su = re.info.startup || {};
  check('E1 edges() via worker: cv.imread(OffscreenCanvas) → cv.imshow(OffscreenCanvas) → preview ImageBitmap == edges buffer',
    re.w === 640 && re.len === 640 * 640 && re.io.read === 'cv.imread' && re.io.show === 'cv.imshow' && re.previewVia === 'cv.imshow' && re.same === re.len && !re.nonBinary && re.frac > 0 && re.frac < 1 && re.bmpStillUsable && re.state === 'ready',
    `edgeFraction ${re.frac.toFixed(4)}, io ${JSON.stringify(re.io)}, preview px equal ${re.same}/${re.len}, steps ms ${JSON.stringify(re.timings)}`);
  check('E2 edges progress stages read→cvtColor→blur→canny→show', ['read', 'cvtColor', 'blur', 'canny', 'show'].every((s) => re.progress.includes(s)), re.progress.join(' '));
  check('E3 edges maxSide 1024 downsamples 3000² (scale reported); edges pre-flight refuses 14000² with too-large',
    re.down.w === 1024 && Math.abs(re.down.scale - 3000 / 1024) < 1e-9 && re.tooLarge && re.tooLarge.reason === 'too-large' && re.tooLarge.stage === 'preflight',
    `${re.down.w}×${re.down.h} scale ${re.down.scale.toFixed(4)}; ${JSON.stringify(re.tooLarge)}`);
  check('S1 info.startup has scriptFetchMs, wasmCompileInitMs, firstReadyMs (worker clock) and clientInitMs; firstReady ≥ fetch+compile',
    ['scriptFetchMs', 'scriptEvalMs', 'wasmCompileInitMs', 'fetchCompileInitMs', 'firstReadyMs', 'clientInitMs'].every((k) => Number.isFinite(su[k]) && su[k] >= 0) && su.firstReadyMs >= su.fetchCompileInitMs && su.fetchCompileInitMs >= su.wasmCompileInitMs,
    JSON.stringify(Object.fromEntries(Object.entries(su).map(([k, v]) => [k, typeof v === 'number' ? +v.toFixed(1) : v]))));
  const tr = re.transfer || {};
  check('S2 per-job copy/transfer: result.transferMs = toWorkerMs + toMainMs (both ≥ 0, ≤ round trip); lastJob for memory()',
    Number.isFinite(re.transferMs) && tr.toWorkerMs >= 0 && tr.toMainMs >= 0 && Math.abs(re.transferMs - tr.toWorkerMs - tr.toMainMs) < 1e-9 && re.transferMs <= tr.roundTripMs && re.memJob && re.memJob.type === 'memory' && Number.isFinite(re.memJob.transferMs),
    `edges 640²: ${JSON.stringify(Object.fromEntries(Object.entries(tr).map(([k, v]) => [k, typeof v === 'number' ? +v.toFixed(2) : v])))}; memory(): transferMs ${re.memJob && re.memJob.transferMs && re.memJob.transferMs.toFixed(2)}`);

  // E4 edges: Mat accounting (0 live after 10 jobs) and fatal → restart → next edges job OK
  const wkE = await newWorkerOf(page, () => page.evaluate(async () => { window.ce = new T.VisionClient({ url: '/workers/vision.worker.js' }); await ce.init(); }));
  await wkE.evaluate(COUNTING_CV);
  await page.evaluate(async () => { const img = T.makeImage(512, 4); for (let i = 0; i < 10; i++) { const r = await ce.edges(img, { low: 20 + i * 10, high: 120 + i * 10 }); r.preview.close(); } });
  const acctE = await wkE.evaluate(() => ({ tracked: self.__acct.tracked.length, live: self.__acct.live() }));
  check('E4 no leaked OpenCV objects after 10 edges jobs (Mat accounting in worker)', acctE.tracked >= 40 && acctE.live === 0, `tracked ${acctE.tracked}, live ${acctE.live}`);
  await wkE.evaluate(() => { self.MSRLPipeline.edgeDetect = () => { throw 120; }; });
  const rfE = await page.evaluate(async () => {
    const made = __w.created; let e1 = null; try { await ce.edges(T.makeImage(256), {}); } catch (e) { e1 = { reason: e.reason, code: e.code, message: e.message }; }
    const next = await ce.edges(T.makeImage(256, 2), {}); next.preview.close(); const out = { e1, frac: next.edgeFraction, spawned: __w.created - made, state: ce.state }; ce.dispose(); return out;
  });
  check("E5 edges fatal (undecodable numeric throw) → reason 'fatal', worker respawned once, next edges job OK",
    rfE.e1 && rfE.e1.reason === 'fatal' && rfE.spawned === 1 && rfE.frac > 0 && rfE.state === 'ready', `${rfE.e1 && rfE.e1.message} | spawned ${rfE.spawned}`);

  // E6 edges cancel mid-job and watchdog (same semantics as analyze)
  const rcE = await page.evaluate(async () => {
    const c = new T.VisionClient({ url: '/workers/vision.worker.js' }); await c.init();
    const job = c.edges(T.makeImage(4096, 3), { maxSide: 4096, blurKsize: 31 }); await T.sleep ? T.sleep(150) : new Promise((r) => setTimeout(r, 150));
    c.cancel(); const outcome = await job.then(() => 'resolved', (e) => e.message);
    const next = await c.edges(T.makeImage(256), {}); next.preview.close();
    const w = new T.VisionClient({ url: '/workers/vision.worker.js', timeoutMs: 5, timeoutPerMegapixelMs: 0 }); await w.init();
    let wd = null; try { await w.edges(T.makeImage(4096, 3), { maxSide: 4096, blurKsize: 31 }); } catch (e) { wd = e.reason; }
    c.dispose(); w.dispose(); return { outcome, nextOk: next.edgeFraction > 0, wd };
  });
  check("E6 edges cancel → 'cancelled', next edges job OK; watchdog → reason 'timeout'", rcE.outcome === 'cancelled' && rcE.nextOk && rcE.wd === 'timeout', JSON.stringify(rcE));

  // E7 step thumbnails (architecture §7, row 116): result.steps = {imread, cvtColor, blur, canny} → {data RGBA, width, height},
  // longer side ≤ 160, buffers transferred (the worker's posted copies are detached afterwards). Optional: absent → result still works.
  const wkS = await newWorkerOf(page, () => page.evaluate(async () => { window.cs = new T.VisionClient({ url: '/workers/vision.worker.js' }); await cs.init(); }));
  await wkS.evaluate(() => {
    self.__posted = [];
    const post = self.postMessage.bind(self);
    self.postMessage = (m, t) => { if (m && m.type === 'result' && m.result && m.result.steps) self.__posted.push(Object.values(m.result.steps).map((s) => s.data)); return post(m, t); };
  });
  const rs = await page.evaluate(async () => {
    const r = await cs.edges(T.makeImage(640, 5), {}); r.preview.close();
    const steps = r.steps ? Object.fromEntries(Object.entries(r.steps).map(([k, s]) => [k, { w: s.width, h: s.height, rgba: s.data instanceof Uint8ClampedArray, len: s.data.length, own: s.data.byteOffset === 0 && s.data.byteLength === s.data.buffer.byteLength, reduce: s.reduce }])) : null;
    const wide = await cs.edges(T.makeImage(900, 6), { maxSide: 900 }); wide.preview.close();
    return { steps, wideSteps: wide.steps ? Object.values(wide.steps).map((s) => [s.width, s.height]) : null };
  });
  const detached = await wkS.evaluate(() => self.__posted.flat().map((d) => d.byteLength));
  if (!rs.steps) {
    console.log("INFO  E7 step thumbnails: PENDING — this pipeline's edgeDetect returns no `steps` (Iris's change has not landed); not counted");
  } else {
    const names = ['imread', 'cvtColor', 'blur', 'canny'];
    const ok = names.every((k) => { const s = rs.steps[k]; return s && s.rgba && s.own && Math.max(s.w, s.h) <= 160 && s.w >= 1 && s.h >= 1 && s.len === s.w * s.h * 4 && s.w === s.h && (k === 'canny' ? s.reduce === 'max' : s.reduce === 'area'); });
    check('E7 result.steps {imread,cvtColor,blur,canny}: RGBA, w·h·4 bytes, longer side ≤ 160, square input → square thumbs; reduce forwarded (area / canny max); worker buffers detached (transferred)',
      ok && detached.length >= 4 && detached.every((b) => b === 0) && rs.wideSteps && rs.wideSteps.every(([w, h]) => Math.max(w, h) <= 160),
      `${JSON.stringify(rs.steps)}; worker-side byteLength after post: ${detached.join(',')}`);
  }
  await wkS.evaluate(() => { const f = self.MSRLPipeline.edgeDetect; self.MSRLPipeline.edgeDetect = (...a) => { const r = f(...a); delete r.steps; return r; }; });
  const rNo = await page.evaluate(async () => { const r = await cs.edges(T.makeImage(256, 3), {}); r.preview.close(); const out = { has: 'steps' in r, frac: r.edgeFraction, len: r.edges.length }; cs.dispose(); return out; });
  check('E8 edges result without steps (optional) still works: no steps key, edges + preview delivered', !rNo.has && rNo.frac > 0 && rNo.len === 256 * 256, JSON.stringify(rNo));

  // A1 verified OpenCV.js API (slide 6, audit N11): MSRLPipeline.OPENCV_FUNCTIONS_USED checked against the loaded build at init
  const ra = await page.evaluate(async () => { const c = new T.VisionClient({ url: '/workers/vision.worker.js' }); const inf = await c.init(); c.dispose(); return { api: inf.api }; });
  const wkA = await newWorkerOf(page, () => page.evaluate(async () => { window.ca = new T.VisionClient({ url: '/workers/vision.worker.js' }); await ca.init(); }));
  const listLen = await wkA.evaluate(() => { const l = self.MSRLPipeline.OPENCV_FUNCTIONS_USED; return Array.isArray(l) ? new Set(l.map((n) => String(n).replace(/^cv\./, ''))).size : null; });
  const neg = await wkA.evaluate(() => apiCheck({ OPENCV_FUNCTIONS_USED: ['cv.imread', 'Canny', 'Mat', 'COLOR_RGBA2GRAY', 'createCLAHE', 'noSuchFunction', 'imread'] }));
  check('A2 API check can fail: absent names (createCLAHE, noSuchFunction) reported missing; function/class/constant classified; duplicates counted once',
    Array.isArray(neg.checked) && neg.checked.length === 6 && neg.missing.join() === 'createCLAHE,noSuchFunction' && neg.kinds.imread === 'function' && neg.kinds.Canny === 'function' && neg.kinds.Mat === 'class' && neg.kinds.COLOR_RGBA2GRAY === 'constant',
    JSON.stringify({ checked: neg.checked, missing: neg.missing, kinds: neg.kinds }));
  await page.evaluate(() => ca.dispose());
  if (listLen === null) {
    console.log('INFO  A1 verified OpenCV.js API: PENDING — js/vision/pipeline.js does not export OPENCV_FUNCTIONS_USED yet; not counted. info.api = ' + JSON.stringify(ra.api));
  } else {
    const a = ra.api || {};
    check('A1 info.api {checked, available, missing} name arrays: every name in OPENCV_FUNCTIONS_USED present in the loaded 4.12.0 build (missing empty, checked.length = list length)',
      a.listProvided === true && Array.isArray(a.checked) && a.checked.length === listLen && listLen > 0 && Array.isArray(a.missing) && a.missing.length === 0 && Array.isArray(a.available) && a.available.length === a.checked.length && a.opencv === '4.12.0',
      `checked ${(a.checked || []).length}/${listLen}, missing [${(a.missing || []).join(', ')}], available: ${(a.available || []).join(', ')}`);
  }

  // ---------------- D15 / Probe regression tests ----------------
  // R1 (B2) worker source never calls cv.exceptionFromPtr
  const src = fs.readFileSync(path.join(ROOT, 'workers/vision.worker.js'), 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
  check('B2 worker never calls cv.exceptionFromPtr', !/exceptionFromPtr/.test(src));

  // R2 (B1) raw worker: undecodable numeric throw → fatal:true, exceptionFromPtr untouched, module poisoned for later requests
  const wkR = await newWorkerOf(page, () => page.evaluate(async () => { window.rw = T.rawWorker('/workers/vision.worker.js'); await rw.call({ type: 'init' }); }));
  await wkR.evaluate(() => { self.__efp = 0; self.cv.exceptionFromPtr = () => { self.__efp++; return { msg: 'OpenCV(x)' }; }; self.MSRLPipeline.analyze = () => { throw 120; }; });
  const rr = await page.evaluate(async () => {
    const img = T.makeImage(128); const a = await rw.call({ type: 'analyze', imageData: { data: img.data, width: 128, height: 128 }, config: {} });
    const b = await rw.call({ type: 'qc', imageData: { data: img.data, width: 128, height: 128 }, config: {} });
    const m = await rw.call({ type: 'memory' });
    return { a, b, m };
  });
  const efp = await wkR.evaluate(() => self.__efp);
  await page.evaluate(() => rw.w.terminate());
  check('B1 undecodable numeric throw → error fatal:true; later requests fatal (poisoned); exceptionFromPtr not called',
    rr.a.type === 'error' && rr.a.fatal === true && rr.b.type === 'error' && rr.b.fatal === true && rr.m.result && rr.m.result.poisoned === true && efp === 0,
    `first: "${rr.a.message}" [${rr.a.code}/${rr.a.stage}]; next qc: "${String(rr.b.message).slice(0, 90)}…" [${rr.b.code}]; efp calls ${efp}`);

  // R3 (B1) client: fatal → reason 'fatal', restart, next job succeeds (numeric throw and RuntimeError 'null function')
  for (const [label, inject] of [['numeric 120', 'throw 120;'], ['RuntimeError null function', "throw new WebAssembly.RuntimeError('null function or function signature mismatch');"]]) {
    const wkF = await newWorkerOf(page, () => page.evaluate(async () => {
      window.cf = new T.VisionClient({ url: '/workers/vision.worker.js' }); window.cfStates = []; cf.onState = (s) => { if (cfStates.at(-1) !== s) cfStates.push(s); };
      await cf.init(); window.cfCreated = __w.created; }));
    await wkF.evaluate(`self.MSRLPipeline.analyze = () => { ${inject} };`);
    const rf = await page.evaluate(async () => {
      let e1 = null; try { await cf.analyze(T.makeImage(256), {}); } catch (e) { e1 = { message: e.message, reason: e.reason, code: e.code, stage: e.stage }; }
      const next = await cf.analyze(T.makeImage(256, 2), {});
      const out = { e1, next: next.count, states: cfStates.join('→'), spawned: __w.created - cfCreated, state: cf.state }; cf.dispose(); return out;
    });
    check(`B1 client fatal (${label}) → reject reason 'fatal', worker restarted, next job OK`,
      rf.e1 && rf.e1.reason === 'fatal' && rf.next > 0 && rf.spawned === 1 && /error→recovering→ready/.test(rf.states) && !/error→ready→processing→error/.test(rf.states),
      `${rf.e1 && rf.e1.message} | states ${rf.states} | spawned ${rf.spawned} | next count ${rf.next}`);
  }

  // R4 (B2) pre-flight refusals: client (no worker message) and worker (raw, before any Wasm call)
  const rp = await page.evaluate(async () => {
    const out = {}; const c = new T.VisionClient({ url: '/workers/vision.worker.js' }); await c.init(); const made = __w.created;
    try { const n = 14000; await c.analyze({ data: new Uint8ClampedArray(n * n * 4), width: n, height: n }, {}); out.big = 'resolved'; }
    catch (e) { out.big = { reason: e.reason, code: e.code, stage: e.stage, message: e.message }; }
    try { await c.analyze({ data: new Uint8Array(4), width: 1.5, height: 1 }, {}); } catch (e) { out.badDims = e.message; }
    try { await c.analyze({ data: [1, 2, 3, 4], width: 1, height: 1 }, {}); } catch (e) { out.badType = e.message; }
    out.rgba = (() => { try { T.preflight(14500, 14500, 2048); return 'allowed'; } catch (e) { return e.message; } })();
    out.footprint = (() => { try { T.preflight(13000, 13000, 2048); return 'allowed'; } catch (e) { return e.message; } })();
    out.next = (await c.analyze(T.makeImage(256), {})).count; out.spawned = __w.created - made; out.heap = c.info.heap; c.dispose();
    const rw2 = T.rawWorker('/workers/vision.worker.js'); await rw2.call({ type: 'init' });
    const n = 14000; const buf = new Uint8Array(n * n * 4);
    out.worker = await rw2.call({ type: 'analyze', imageData: { data: buf, width: n, height: n }, config: {} }, [buf.buffer]);
    out.workerNext = (await rw2.call({ type: 'memory' })).type; rw2.w.terminate();
    return out;
  });
  check('B2 client pre-flight refuses 14000² plain RGBA (748 MiB; est. 1190 MB) with reason too-large; no respawn; next job OK',
    rp.big && rp.big.reason === 'too-large' && rp.big.stage === 'preflight' && rp.next > 0 && rp.spawned === 0, rp.big && rp.big.message);
  check('B2 RGBA rule refuses 14500² (802 MiB > 768 MiB)', /limit 768 MiB/.test(rp.rgba), rp.rgba);
  check('B2 footprint rule refuses 13000² (8+845+201 MB est.)', /Estimated Wasm memory/.test(rp.footprint), rp.footprint);
  check('B2 worker pre-flight refuses 14000² before Wasm (code too-large, not fatal)', rp.worker.type === 'error' && rp.worker.code === 'too-large' && !rp.worker.fatal && rp.workerNext === 'result',
    `${rp.worker.message} [${rp.worker.stage}]`);
  check('N4 plain-object validation (safe-integer dims, typed data)', /safe integers/.test(rp.badDims) && /Uint8ClampedArray or Uint8Array/.test(rp.badType), `${rp.badDims} | ${rp.badType}`);

  // R5 N1 snapshot at enqueue; N2 coalesced restarts; N6 heap on error; N8 scaled watchdog
  const rn = await page.evaluate(async () => {
    const out = {}; const c = new T.VisionClient({ url: '/workers/vision.worker.js' }); await c.init();
    const img = T.makeImage(256, 5); const expected = (await c.analyze(img, {})).count;
    const slow = c.analyze(T.makeImage(1024, 1), {});
    const plain = { data: new Uint8ClampedArray(img.data), width: 256, height: 256 }; const qp = c.analyze(plain, {}); plain.data.fill(0);
    const id2 = new ImageData(new Uint8ClampedArray(img.data), 256, 256); const qi = c.analyze(id2, {}); id2.data.fill(0);
    const b = await createImageBitmap(img); const qb = c.analyze(b, {}); b.close();
    await slow; out.snap = [(await qp).count, (await qi).count, (await qb).count]; out.expected = expected;
    const made = __w.created; for (let i = 0; i < 40; i++) c.restart(); c.cancel(); c.cancel();
    while (c.state !== 'ready') await new Promise((r) => setTimeout(r, 10));
    await new Promise((r) => setTimeout(r, 200)); out.spawned = __w.created - made;
    c.info.heap = -1; try { await c.analyze(T.makeImage(64), { threshold: { method: 'nope' } }); } catch (_) {} out.heapAfterError = c.info.heap;
    out.timeout4096 = c._jobTimeout({ analysis: T.preflight(4096, 4096, 4096) }); out.timeout512 = c._jobTimeout({ analysis: T.preflight(512, 512, 2048) });
    c.dispose(); return out;
  });
  check('N1 source snapshotted at enqueue (caller zeroes/closes after call)', rn.snap.every((x) => x === rn.expected), `counts ${rn.snap.join(',')} expected ${rn.expected}`);
  check('N2 42 synchronous restart/cancel calls spawn exactly one worker', rn.spawned === 1, `spawned ${rn.spawned}`);
  check('N6 info.heap updated by error replies', rn.heapAfterError > 0, `heap ${rn.heapAfterError}`);
  check('N8 watchdog scales with pixels (10 s/MP, floor 60 s)', rn.timeout512 === 60000 && Math.round(rn.timeout4096) === 167772, `512²: ${rn.timeout512} ms, 4096² full: ${Math.round(rn.timeout4096)} ms`);

  // ---------------- D15 amendment 2 (K8): recalibrated footprint — boundaries and real runs in Chromium ----------------
  // Largest accepted squares per (maxSide, background) class, from est = 8 MiB + 5·W·H + (48 | 70 gaussianDivide)·w·h ≤ 900 MB.
  const BOUNDS = [[4096, 'tophat', 4154], [4096, 'gaussianDivide', 3447], [2048, 'tophat', 11749], [2048, 'gaussianDivide', 10936], [1024, 'tophat', 12971], [1024, 'gaussianDivide', 12792]];
  const rb = await page.evaluate((B) => B.map(([ms, bg, n]) => {
    const cfg = { background: { method: bg } }; const ok = (k) => { try { T.preflight(k, k, ms, cfg); return true; } catch (e) { return e.reason === 'too-large' ? false : e.message; } };
    return { ms, bg, n, acceptN: ok(n), refuseN1: ok(n + 1) === false };
  }), BOUNDS);
  check('K8 pre-flight boundaries: largest accepted square per maxSide × background class, next size refused',
    rb.every((r) => r.acceptN === true && r.refuseN1), rb.map((r) => `${r.ms}/${r.bg}: ${r.n}² ${r.acceptN === true ? 'ok' : 'REFUSED'}, ${r.n + 1}² ${r.refuseN1 ? 'refused' : 'ACCEPTED'}`).join('; '));
  const rc = await page.evaluate(() => {
    const t = (w, h, ms, cfg) => { try { return Math.round(T.preflight(w, h, ms, cfg).estimatedBytes / 1e6) + ' MB ok'; } catch (e) { return 'refused'; } };
    return { d4096: t(4096, 4096, 4096), g4096: t(4096, 4096, 4096, { background: { method: 'gaussianDivide' } }), o8192at4096: t(8192, 8192, 4096), o8192at2048: t(8192, 8192, 2048) };
  });
  check('K8 4096² full-res default accepted; 4096² gaussianDivide and 8192²→4096 refused (measured peaks: OOM at 1015 MiB / 1015.6 MiB); 8192²→2048 accepted',
    /ok$/.test(rc.d4096) && rc.g4096 === 'refused' && rc.o8192at4096 === 'refused' && /ok$/.test(rc.o8192at2048), JSON.stringify(rc));

  // Real runs at the boundary with memory-worst configs (invert + closeRadius 1 + CLAHE + adaptive blockSize 255 + watershed;
  // gaussianDivide or top-hat; Iris N5). Pathological 1-px-object content (K16) is out of scope here: it exceeds the estimate by
  // design and is covered only by the hard headroom (docs/performance-report.md §5.3).
  // Peak = sbrk high-water read inside the worker: HEAPU32[DYNAMICTOP_PTR>>2], DYNAMICTOP_PTR = 1754704 in the vendored
  // opencv.js 4.12.0 build (dlmalloc never trims here, so the value after a job on a fresh worker is the job's peak).
  const MEMWORST = (bg) => ({ invert: true, background: { method: bg, radius: 25 }, denoise: { method: 'median', ksize: 5 }, clahe: { enabled: true, clipLimit: 2, tiles: 8 }, threshold: { method: 'adaptiveGaussian', blockSize: 255, C: -5 }, morphology: { openRadius: 1, closeRadius: 1, fillHoles: true, minArea: 20 }, instance: { method: 'watershed' } });
  for (const [ms, bg, n] of BOUNDS.slice(0, 5)) {
    const wkM = await newWorkerOf(page, () => page.evaluate(async () => { window.cm = new T.VisionClient({ url: '/workers/vision.worker.js', timeoutMs: 300000 }); await cm.init(); }));
    const ptrOk = await wkM.evaluate(() => { const v = self.cv.HEAPU32[1754704 >> 2]; return v > 0 && v <= self.cv.HEAPU8.length; });
    const rm = await page.evaluate(async ([ms, n, cfg]) => {
      const data = new Uint8ClampedArray(n * n * 4);
      for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const i = 4 * (y * n + x); const v = (((x >> 5) + (y >> 5)) & 1) ? 200 : 60; data[i] = data[i + 1] = data[i + 2] = v; data[i + 3] = 255; }
      const est = T.preflight(n, n, ms, cfg).estimatedBytes; const t0 = performance.now(); let res, err = null;
      try { res = await cm.analyze({ data, width: n, height: n }, { ...cfg, maxSide: ms }, { transfer: true }); } catch (e) { err = `${e.reason}/${e.stage}: ${e.message}`; }
      const s = (performance.now() - t0) / 1000; const heap = (await cm.memory()).heap;
      const follow = (await cm.analyze(T.makeImage(256, 2), {})).count;
      return { est, s, err, count: res && res.count, aw: res && res.width, heap, follow };
    }, [ms, n, MEMWORST(bg)]);
    const peak = await wkM.evaluate(() => self.cv.HEAPU32[1754704 >> 2]);
    await page.evaluate(() => cm.dispose());
    const MiB = (b) => (b / 2 ** 20).toFixed(1);
    check(`K8 Chromium: ${n}² ${bg} memory-worst @maxSide ${ms} (largest accepted) completes; peak ≤ estimate ≤ 858 MiB < 1024 MiB`,
      ptrOk && !rm.err && rm.count > 0 && peak <= rm.est && peak < 1024 * 2 ** 20 && rm.follow > 0,
      rm.err || `count ${rm.count} (analysed ${rm.aw}²), ${rm.s.toFixed(1)} s, peak ${MiB(peak)} MiB, est ${MiB(rm.est)} MiB, heap ${MiB(rm.heap)} MiB, follow-up count ${rm.follow}`);
  }
} catch (e) {
  check('test harness', false, e && e.stack || String(e));
} finally {
  const cspIssues = consoleLines.filter((l) => /Content Security Policy|EvalError|Refused/.test(l));
  if (cspIssues.length) console.log('CSP-related console lines:\n  ' + cspIssues.join('\n  '));
  if (results.some((r) => !r.ok)) console.log('console:\n  ' + consoleLines.slice(-30).join('\n  '));
  await browser.close();
  server.close();
}

async function newWorkerOf(page, start) {
  const before = new Set(page.workers());
  await start();
  for (let i = 0; i < 200; i++) { const w = page.workers().find((x) => !before.has(x)); if (w) return w; await new Promise((r) => setTimeout(r, 10)); }
  throw new Error('new worker not found');
}
function dedupe(a) { return a.filter((s, i) => s !== a[i - 1]).join('→'); }
const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} checks passed${pipelineExists ? '' : ' (STUB pipeline — protocol smoke test only)'}`);
process.exit(failed ? 1 : 0);
