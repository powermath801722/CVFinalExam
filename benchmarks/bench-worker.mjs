// MicroScope Research Lab — Chromium benchmark of the real worker path (js/worker-client.js → workers/vision.worker.js →
// js/vision/pipeline.js on the vendored OpenCV.js 4.12.0 Wasm build). Owner: Forge.
// Run:  node benchmarks/bench-worker.mjs [--runs 5] [--sizes 512,1024,2048,4096] [--no-heavy]
// Data: SYNTHETIC images, the same generator and seed as benchmarks/bench.mjs (so Node and Chromium analyse identical pixels).
// Measures, per case: round trip = client.analyze() promise (ImageBitmap copy + transfer + OffscreenCanvas decode in the worker +
// pipeline + result transfer), worker-side pipeline total and per-stage timings (result.timings), Wasm heap and the sbrk
// high-water mark (HEAPU32[DYNAMICTOP_PTR>>2], DYNAMICTOP_PTR = 1754704 in this build; read only by this benchmark).
// Median of N runs after 1 warm-up run per case. Heavy cases (UI-legal worst runtime) run once and are compared with the watchdog.
// Output: table on stdout + benchmarks/results/worker-bench.json.
//
// node benchmarks/bench-worker.mjs --startup [--runs 5]   (masterclass slide 5: "copies + startup cost time")
//   Serves the repo with tools/serve.mjs + the netlify.toml header rules (vendor immutable, app max-age=0) and measures
//   VisionClient.info.startup for fresh workers in three delivery modes of vendor/opencv-4.12.0/opencv.js:
//     cold      new browser context per run (empty HTTP cache, no service worker) → network (loopback)
//     http-warm persistent profile after one load (disk HTTP cache; immutable vendor file, no revalidation)
//     private   incognito-like context after one load (in-memory HTTP cache)
//     sw        page controlled by /sw.js (Cache API, cache first; the server is not asked for opencv.js)
//   then per-job copy/transfer costs (result.transfer) for analyze() and edges() at 512/1024/2048 (ImageBitmap, transfer:false).
//   Output: tables on stdout + benchmarks/results/startup-bench.json.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { start, newPage, ROOT } from '../tests/adversarial/probe-worker-lib.mjs';

const args = process.argv.slice(2);
const arg = (k, d) => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : d; };
const RUNS = +arg('runs', 5);
const SIZES = String(arg('sizes', '512,1024,2048,4096')).split(',').map(Number);
const HEAVY = !args.includes('--no-heavy');

const SYNTH = `(n, seed = 42) => {
  const mulberry32 = (a) => () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const rnd = mulberry32(seed); const g = new Float32Array(n * n);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) g[y * n + x] = 20 + 30 * (x / n) + 10 * (y / n);
  const step = 50;
  for (let gy = step / 2; gy < n; gy += step) for (let gx = step / 2; gx < n; gx += step) {
    if (rnd() < 0.15) continue;
    const cx = gx + (rnd() - 0.5) * 16, cy = gy + (rnd() - 0.5) * 16, r = 8 + rnd() * 8, amp = 120 + rnd() * 80;
    const x0 = Math.max(0, Math.floor(cx - r - 2)), x1 = Math.min(n - 1, Math.ceil(cx + r + 2));
    const y0 = Math.max(0, Math.floor(cy - r - 2)), y1 = Math.min(n - 1, Math.ceil(cy + r + 2));
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) { const d = Math.hypot(x - cx, y - cy); const w = Math.min(1, Math.max(0, r + 1 - d)); if (w > 0) g[y * n + x] += amp * w; }
  }
  const data = new Uint8ClampedArray(n * n * 4);
  for (let i = 0; i < n * n; i++) { const v = g[i] + (rnd() + rnd() + rnd() - 1.5) * 8; data[4 * i] = data[4 * i + 1] = data[4 * i + 2] = v; data[4 * i + 3] = 255; }
  return new ImageData(data, n, n);
}`;

const HEAVY_T = { background: { method: 'tophat', radius: 250 }, denoise: { method: 'bilateral', sigma: 1, ksize: 21 }, clahe: { enabled: true, clipLimit: 2, tiles: 8 }, threshold: { method: 'adaptiveGaussian', blockSize: 255, C: -5 }, instance: { method: 'watershed' } };
const HEAVY_G = { ...HEAVY_T, background: { method: 'gaussianDivide', radius: 250 } };

const cases = SIZES.map((n) => ({ n, label: `${n}² default`, config: {}, runs: RUNS }));
if (SIZES.includes(4096)) cases.push({ n: 4096, label: '4096² maxSide=4096', config: { maxSide: 4096 }, runs: RUNS });
if (HEAVY) {
  cases.push({ n: 4096, label: '4096² heavy top-hat', config: { ...HEAVY_T, maxSide: 4096 }, runs: 1, heavy: true });
  cases.push({ n: 3447, label: '3447² heavy gaussianDivide', config: { ...HEAVY_G, maxSide: 4096 }, runs: 1, heavy: true });
}

const median = (a) => { const s = [...a].sort((x, y) => x - y); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
if (args.includes('--startup')) { process.exitCode = await startupBench(); process.exit(); }
const env0 = await start();
const { page } = await newPage(env0, { instrument: false });
const worker = () => page.workers().at(-1);
const env = { chromium: env0.browser.version(), platform: `${os.platform()} ${os.release()} ${os.arch()}`, cpu: os.cpus()[0]?.model, cores: os.cpus().length,
  totalMemGB: +(os.totalmem() / 2 ** 30).toFixed(1), date: new Date().toISOString() };
const rows = [];
try {
  for (const c of cases) {
    // fresh worker per case so the heap / high-water numbers belong to this case only
    const info = await page.evaluate(async () => { if (window.cl) window.cl.dispose(); window.cl = new T.VisionClient({ url: '/workers/vision.worker.js', timeoutMs: 600000 }); return cl.init(); });
    env.opencv = info.opencv; env.pipelineVersion = info.pipelineVersion;
    const r = await page.evaluate(async ([synthSrc, n, cfg, runs]) => {
      const synth = (0, eval)(synthSrc); const bmp = await createImageBitmap(synth(n)); // eslint-disable-line no-eval
      const out = { rt: [], wk: [], stages: {}, counts: [] };
      const one = async () => { const t0 = performance.now(); const res = await cl.analyze(bmp, cfg); return { rt: performance.now() - t0, res }; };
      const w = await one(); out.warm = { rt: w.rt, count: w.res.count, aw: w.res.width, ah: w.res.height };
      for (let i = 0; i < runs; i++) {
        const { rt, res } = await one(); out.rt.push(rt); out.wk.push(res.timings.total); out.counts.push(res.count);
        for (const [k, v] of Object.entries(res.timings)) (out.stages[k] ||= []).push(v);
      }
      // watchdog the DEFAULT client would apply (floor 60 s, 10 s per analysis megapixel); this benchmark itself uses a 600 s floor
      out.timeoutMs = new T.VisionClient({ url: '/workers/vision.worker.js' })._jobTimeout({ analysis: { analysisPixels: w.res.width * w.res.height } });
      out.heap = (await cl.memory()).heap; bmp.close(); return out;
    }, [SYNTH, c.n, c.config, c.runs]);
    const peak = await worker().evaluate(() => self.cv.HEAPU32[1754704 >> 2]).catch(() => null);
    const row = { case: c.label, size: c.n, analysisSize: `${r.warm.aw}x${r.warm.ah}`, config: c.config, runs: c.runs, count: r.counts.at(-1), warmupCount: r.warm.count,
      consistent: r.counts.every((x) => x === r.warm.count), warmupRoundTripMs: +r.warm.rt.toFixed(1),
      roundTripMsMedian: +median(r.rt).toFixed(1), roundTripMsRuns: r.rt.map((x) => +x.toFixed(1)), workerTotalMsMedian: +median(r.wk).toFixed(1),
      overheadMsMedian: +(median(r.rt) - median(r.wk)).toFixed(1),
      stagesMsMedian: Object.fromEntries(Object.entries(r.stages).map(([k, v]) => [k, +median(v).toFixed(1)])),
      heapMiB: r.heap / 2 ** 20, peakSbrkMiB: peak == null ? null : +(peak / 2 ** 20).toFixed(1), defaultWatchdogMs: Math.round(r.timeoutMs), slowestRunVsWatchdog: +(Math.max(r.warm.rt, ...r.rt) / r.timeoutMs).toFixed(3), heavy: !!c.heavy };
    rows.push(row);
    console.log(`${row.case.padEnd(28)} analysed ${row.analysisSize.padEnd(10)} count ${String(row.count).padStart(5)}  round trip ${String(row.roundTripMsMedian).padStart(8)} ms  worker ${String(row.workerTotalMsMedian).padStart(8)} ms  overhead ${String(row.overheadMsMedian).padStart(6)} ms  heap ${row.heapMiB} MiB  peak ${row.peakSbrkMiB} MiB  default watchdog ${row.defaultWatchdogMs} ms (slowest run ${row.slowestRunVsWatchdog}×)${row.consistent ? '' : '  INCONSISTENT'}`);
  }
  await page.evaluate(() => window.cl && window.cl.dispose());
} finally { await env0.close(); }
const stageNames = [...new Set(rows.flatMap((r) => Object.keys(r.stagesMsMedian)))];
console.log('\nPer-stage median ms (worker side):');
console.log(['case'.padEnd(28), ...stageNames.map((s) => s.slice(0, 10).padStart(10))].join(' '));
for (const r of rows) console.log([r.case.padEnd(28), ...stageNames.map((s) => String(r.stagesMsMedian[s] ?? '-').padStart(10))].join(' '));
const out = { note: 'SYNTHETIC images (benchmarks/bench.mjs generator, seed 42); Chromium worker via js/worker-client.js; ImageBitmap source copied per job (transfer:false).',
  command: 'node benchmarks/bench-worker.mjs ' + args.join(' '), env, rows };
fs.mkdirSync(path.join(ROOT, 'benchmarks/results'), { recursive: true });
fs.writeFileSync(path.join(ROOT, 'benchmarks/results/worker-bench.json'), JSON.stringify(out, null, 2) + '\n');
console.log('wrote benchmarks/results/worker-bench.json');
process.exitCode = rows.every((r) => r.consistent) ? 0 : 1;

// ------------------------------------------------------------------------------------------------ --startup (slide 5)
async function startupBench() {
  const { createServer, parseHeaderRules } = await import('../tools/serve.mjs');
  const { chromium } = (await import('node:module')).createRequire(import.meta.url)('playwright');
  const rules = parseHeaderRules(fs.readFileSync(path.join(ROOT, 'netlify.toml'), 'utf8'));
  const srv = createServer(ROOT, rules);
  const handler = srv.listeners('request')[0];
  srv.removeAllListeners('request');
  const hits = { opencv: 0 };
  const PAGE_CSP = rules.find((r) => r.for === '/*.html').values['Content-Security-Policy'];
  const H = `import { VisionClient } from '/js/worker-client.js';
${'window.synth = ' + SYNTH + ';'}
window.VisionClient = VisionClient; window.__ready = true;`;
  srv.on('request', (req, res) => {
    const p = new URL(req.url, 'http://x').pathname;
    if (p === '/vendor/opencv-4.12.0/opencv.js') hits.opencv++;
    if (p === '/__bench/index.html' || p === '/__bench/h.js') {
      const html = p.endsWith('.html');
      res.writeHead(200, { 'content-type': html ? 'text/html; charset=utf-8' : 'text/javascript; charset=utf-8', 'cache-control': 'no-store', 'content-security-policy': PAGE_CSP, 'x-content-type-options': 'nosniff' });
      return res.end(html ? '<!doctype html><meta charset="utf-8"><title>bench</title><script type="module" src="/__bench/h.js"></script>' : H);
    }
    handler(req, res);
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${srv.address().port}`;
  const browser = await chromium.launch();
  const envS = { chromium: browser.version(), platform: `${os.platform()} ${os.release()} ${os.arch()}`, cpu: os.cpus()[0]?.model, cores: os.cpus().length,
    totalMemGB: +(os.totalmem() / 2 ** 30).toFixed(1), date: new Date().toISOString(), opencvBytes: fs.statSync(path.join(ROOT, 'vendor/opencv-4.12.0/opencv.js')).size };
  const open = async (ctx) => { const pg = await ctx.newPage(); pg.setDefaultTimeout(240000); await pg.goto(base + '/__bench/index.html'); await pg.waitForFunction(() => window.__ready === true); return pg; };
  const startOnce = (pg) => pg.evaluate(async () => { const c = new VisionClient({ url: '/workers/vision.worker.js' }); const i = await c.init(); c.dispose(); return i.startup; });
  const KEYS = ['workerBootMs', 'scriptFetchMs', 'scriptEvalMs', 'wasmCompileInitMs', 'fetchCompileInitMs', 'firstReadyMs', 'clientInitMs'];
  const modes = [];
  const summarise = (mode, runs, served) => {
    const row = { mode, runs: runs.length, opencvRequestsToServer: served, fromServiceWorker: [...new Set(runs.map((r) => r.opencvFromServiceWorker))], transferSize: [...new Set(runs.map((r) => r.opencvTransferSize))] };
    for (const k of KEYS) row[k] = +median(runs.map((r) => r[k])).toFixed(1);
    row.raw = runs; modes.push(row);
    console.log(`${mode.padEnd(10)} n=${runs.length}  ` + KEYS.map((k) => `${k.replace(/Ms$/, '')} ${row[k]}`).join('  ') + `  | opencv.js requests to server ${served}, transferSize ${row.transferSize.join('/')}, via SW ${row.fromServiceWorker.join('/')}`);
  };
  try {
    console.log(`Startup (median of ${RUNS} fresh workers; ms on the worker clock = since worker creation; clientInit = main thread new Worker → ready)`);
    // cold: one new context per run
    let runs = [], h0 = hits.opencv;
    for (let i = 0; i < RUNS; i++) { const ctx = await browser.newContext({ serviceWorkers: 'block' }); const pg = await open(ctx); runs.push(await startOnce(pg)); await ctx.close(); }
    summarise('cold', runs, hits.opencv - h0);
    // warm HTTP cache: a PERSISTENT profile (disk cache, like a normal browser profile), a priming load, then RUNS fresh
    // workers. Measured: an incognito-like newContext() re-downloaded the 10.9 MB file on every worker (5/5 requests).
    const prof = fs.mkdtempSync(path.join(os.tmpdir(), 'msrl-bench-profile-'));
    const ctxW = await chromium.launchPersistentContext(prof, { serviceWorkers: 'block' });
    try {
      const pgW = await open(ctxW); await startOnce(pgW);
      runs = []; h0 = hits.opencv; for (let i = 0; i < RUNS; i++) runs.push(await startOnce(pgW));
      summarise('http-warm', runs, hits.opencv - h0);
    } finally { await ctxW.close(); fs.rmSync(prof, { recursive: true, force: true }); }
    // incognito-like context for comparison (what an automated test or a private window does)
    const ctxI = await browser.newContext({ serviceWorkers: 'block' }); const pgI = await open(ctxI); await startOnce(pgI);
    runs = []; h0 = hits.opencv; for (let i = 0; i < RUNS; i++) runs.push(await startOnce(pgI));
    summarise('private', runs, hits.opencv - h0);
    await ctxI.close();
    // service worker: register, wait for control, then RUNS fresh workers (no priming worker needed: install precached opencv.js)
    const ctxS = await browser.newContext(); const pgS = await open(ctxS);
    await pgS.evaluate(async () => { await navigator.serviceWorker.register('/sw.js', { scope: '/', updateViaCache: 'none' }); await navigator.serviceWorker.ready;
      if (!navigator.serviceWorker.controller) await new Promise((r) => navigator.serviceWorker.addEventListener('controllerchange', r, { once: true })); });
    runs = []; h0 = hits.opencv; for (let i = 0; i < RUNS; i++) runs.push(await startOnce(pgS));
    summarise('sw', runs, hits.opencv - h0);

    // per-job copy/transfer costs (same SW-controlled page; worker warm)
    console.log(`\nPer-job copy/transfer (median of ${RUNS} after 1 warm-up; SYNTHETIC images; ImageBitmap source, transfer:false)`);
    const jobs = await pgS.evaluate(async ([runsN]) => {
      const med = (a) => { const s = [...a].sort((x, y) => x - y); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
      const c = new VisionClient({ url: '/workers/vision.worker.js', timeoutMs: 600000 }); await c.init();
      const out = [];
      for (const n of [512, 1024, 2048]) {
        const bmp = await createImageBitmap(synth(n));
        for (const kind of ['analyze', 'edges']) {
          const run = async () => { const r = kind === 'analyze' ? await c.analyze(bmp, {}) : await c.edges(bmp, {}); if (r.preview) r.preview.close();
            return { ...r.transfer, computeMs: r.timings.total, outBytes: kind === 'analyze' ? r.labels.byteLength + r.processed.byteLength : r.edges.byteLength, objects: r.objects ? r.objects.length : null }; };
          await run(); const rs = []; for (let i = 0; i < runsN; i++) rs.push(await run());
          const row = { kind, size: n, inBytes: n * n * 4, outBytes: rs[0].outBytes, objects: rs[0].objects };
          for (const k of ['prepareMs', 'postCallMs', 'toWorkerMs', 'decodeMs', 'toMainMs', 'transferMs', 'computeMs', 'roundTripMs']) row[k] = +med(rs.map((r) => r[k])).toFixed(2);
          out.push(row);
        }
        bmp.close();
      }
      c.dispose(); return out;
    }, [RUNS]);
    console.log(['job'.padEnd(14), 'prepare', 'postCall', 'toWorker', 'decode', 'toMain', 'transfer', 'compute', 'roundTrip', 'objects'].map((x, i) => i ? x.padStart(9) : x).join(' '));
    for (const j of jobs) console.log([`${j.kind} ${j.size}²`.padEnd(14), j.prepareMs, j.postCallMs, j.toWorkerMs, j.decodeMs, j.toMainMs, j.transferMs, j.computeMs, j.roundTripMs, j.objects ?? '-'].map((x, i) => i ? String(x).padStart(9) : x).join(' '));
    await ctxS.close();
    const out = { note: 'Startup: fresh worker per run, delivery of vendor/opencv-4.12.0/opencv.js by mode (loopback network — real networks add download time for ' + envS.opencvBytes + ' bytes). Copy costs: SYNTHETIC images (benchmarks/bench.mjs generator, seed 42).',
      command: 'node benchmarks/bench-worker.mjs ' + args.join(' '), env: envS, startup: modes, jobs };
    fs.mkdirSync(path.join(ROOT, 'benchmarks/results'), { recursive: true });
    fs.writeFileSync(path.join(ROOT, 'benchmarks/results/startup-bench.json'), JSON.stringify(out, null, 2) + '\n');
    console.log('wrote benchmarks/results/startup-bench.json');
    return modes.find((m) => m.mode === 'sw').opencvRequestsToServer === 0 ? 0 : 1;
  } finally { await browser.close(); srv.close(); }
}
