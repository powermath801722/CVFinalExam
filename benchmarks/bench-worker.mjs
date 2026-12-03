// MicroScope Research Lab — Chromium benchmark of the real worker path (js/worker-client.js → workers/vision.worker.js →
// js/vision/pipeline.js on the vendored OpenCV.js 4.12.0 Wasm build). Owner: Forge.
// Run:  node benchmarks/bench-worker.mjs [--runs 5] [--sizes 512,1024,2048,4096] [--no-heavy]
// Data: SYNTHETIC images, the same generator and seed as benchmarks/bench.mjs (so Node and Chromium analyse identical pixels).
// Measures, per case: round trip = client.analyze() promise (ImageBitmap copy + transfer + OffscreenCanvas decode in the worker +
// pipeline + result transfer), worker-side pipeline total and per-stage timings (result.timings), Wasm heap and the sbrk
// high-water mark (HEAPU32[DYNAMICTOP_PTR>>2], DYNAMICTOP_PTR = 1754704 in this build; read only by this benchmark).
// Median of N runs after 1 warm-up run per case. Heavy cases (UI-legal worst runtime) run once and are compared with the watchdog.
// Output: table on stdout + benchmarks/results/worker-bench.json.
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
