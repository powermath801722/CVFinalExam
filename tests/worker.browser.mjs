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
import { VisionClient } from '/js/worker-client.js';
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
window.T = { VisionClient, makeImage };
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
    const c = new T.VisionClient({ url: '/workers/vision.worker.js', timeoutMs: 30, onState: (s) => states.push(s) });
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

  // 7. heap stability over 10 jobs
  const r7 = await page.evaluate(async () => {
    const img = T.makeImage(1024, 11); const heaps = [];
    for (let i = 0; i < 2; i++) await client.analyze(img, {});    // warm-up
    for (let i = 0; i < 10; i++) { await client.analyze(img, {}); heaps.push((await client.memory()).heap); }
    return heaps;
  });
  check('heap stable across 10 jobs (1024², after 2 warm-ups)', r7.every((h) => h === r7[0]), `heap MB ${r7.map((h) => (h / 2 ** 20).toFixed(0)).join(',')}`);
} catch (e) {
  check('test harness', false, e && e.stack || String(e));
} finally {
  const cspIssues = consoleLines.filter((l) => /Content Security Policy|EvalError|Refused/.test(l));
  if (cspIssues.length) console.log('CSP-related console lines:\n  ' + cspIssues.join('\n  '));
  if (results.some((r) => !r.ok)) console.log('console:\n  ' + consoleLines.slice(-30).join('\n  '));
  await browser.close();
  server.close();
}

function dedupe(a) { return a.filter((s, i) => s !== a[i - 1]).join('→'); }
const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} checks passed${pipelineExists ? '' : ' (STUB pipeline — protocol smoke test only)'}`);
process.exit(failed ? 1 : 0);
