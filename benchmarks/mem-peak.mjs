// MicroScope Research Lab — peak Wasm memory of ONE pipeline run on a FRESH OpenCV.js module (D15 amendment 2, K8). Owner: Forge.
// Run:  node benchmarks/mem-peak.mjs <config> <W> <H> <maxSide>        e.g. node benchmarks/mem-peak.mjs heavyGdiv 3447 3447 4096
//       IMG=noise|dense|dots|synth (default synth) selects the SYNTHETIC image; prints one JSON line.
// Configs: default tophat250 bilat21 clahe heavyTophat heavyGdiv gdivSmall heavyGdivMedian maxChannel memWorstT memWorstG gdivCc dotsWs.
// memWorstT/G = memory-worst CONFIG (invert + closeRadius 1 + CLAHE + adaptive 255 + watershed; Iris N5: +3 B/px vs without).
// IMG=dots with config dotsWs = K16 pathological CONTENT (isolated 1-px objects on every 2nd row/column, ~N/4 components).
// Metric: sbrk high-water = HEAPU32[DYNAMICTOP_PTR>>2] (DYNAMICTOP_PTR = 1754704 in the vendored opencv.js 4.12.0 build). The build's
// dlmalloc never trims, so the break after the job on a fresh module is the job's peak heap requirement; the heap itself grows in
// steps 128 → 256 → 512 → 1024 MiB (fixed maximum). growthByStageMiB: key s = growth during the stage BEFORE s (onProgress fires
// at the start of s). estMiB = js/worker-client.js estimateFootprint() for the same input.
// Run one case per process: a second run in the same module would reuse freed memory and under-report.
import { createRequire } from 'node:module'; import { performance } from 'node:perf_hooks'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
const require = createRequire(import.meta.url); const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const [cfgName, W, H, maxSide] = [process.argv[2], +process.argv[3], +process.argv[4], +process.argv[5]];
const CFG = {
  default: {},
  tophat250: { background: { method: 'tophat', radius: 250 } },
  bilat21: { denoise: { method: 'bilateral', sigma: 5, ksize: 21 } },
  clahe: { clahe: { enabled: true, clipLimit: 2, tiles: 8 } },
  heavyTophat: { background: { method: 'tophat', radius: 250 }, denoise: { method: 'bilateral', sigma: 5, ksize: 21 }, clahe: { enabled: true, clipLimit: 2, tiles: 8 }, threshold: { method: 'adaptiveGaussian', blockSize: 255, C: -5 }, instance: { method: 'watershed' } },
  heavyGdiv: { background: { method: 'gaussianDivide', radius: 250 }, denoise: { method: 'bilateral', sigma: 5, ksize: 21 }, clahe: { enabled: true, clipLimit: 2, tiles: 8 }, threshold: { method: 'adaptiveGaussian', blockSize: 255, C: -5 }, instance: { method: 'watershed' } },
  gdivSmall: { background: { method: 'gaussianDivide', radius: 25 } },
  heavyGdivMedian: { background: { method: 'gaussianDivide', radius: 250 }, denoise: { method: 'median', ksize: 31 }, clahe: { enabled: true, clipLimit: 40, tiles: 64 }, threshold: { method: 'adaptiveMean', blockSize: 255, C: 0 }, morphology: { openRadius: 50, closeRadius: 50, fillHoles: true, minArea: 0 }, instance: { method: 'watershed' } },
  maxChannel: { channel: 'max', background: { method: 'gaussianDivide', radius: 250 }, denoise: { method: 'bilateral', sigma: 5, ksize: 21 }, clahe: { enabled: true, clipLimit: 2, tiles: 8 }, instance: { method: 'watershed' } },
  memWorstT: { invert: true, background: { method: 'tophat', radius: 25 }, denoise: { method: 'median', ksize: 5 }, clahe: { enabled: true, clipLimit: 2, tiles: 8 }, threshold: { method: 'adaptiveGaussian', blockSize: 255, C: -5 }, morphology: { openRadius: 1, closeRadius: 1, fillHoles: true, minArea: 20 }, instance: { method: 'watershed' } },
  memWorstG: { invert: true, background: { method: 'gaussianDivide', radius: 25 }, denoise: { method: 'median', ksize: 5 }, clahe: { enabled: true, clipLimit: 2, tiles: 8 }, threshold: { method: 'adaptiveGaussian', blockSize: 255, C: -5 }, morphology: { openRadius: 1, closeRadius: 1, fillHoles: true, minArea: 20 }, instance: { method: 'watershed' } },
  dotsWs: { denoise: { method: 'none' }, threshold: { method: 'global', value: 128 }, morphology: { openRadius: 0, closeRadius: 0, fillHoles: false, minArea: 0 }, background: { method: 'none' }, instance: { method: 'watershed' } },
  gdivCc: { background: { method: 'gaussianDivide', radius: 250 }, instance: { method: 'cc' } },
};
let cv = require(ROOT + '/vendor/opencv-4.12.0/opencv.js');
await new Promise((r) => { if (typeof cv.Mat === 'function') r(); else cv.onRuntimeInitialized = r; }); delete cv.then;
const P = require(ROOT + '/js/vision/pipeline.js');
const brk = () => cv.HEAPU32[1754704 >> 2];
function mulberry32(a) { return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
function synth(w, h, seed = 42) { // same generator as benchmarks/bench.mjs, rectangular
  const rnd = mulberry32(seed); const g = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) g[y * w + x] = 20 + 30 * (x / w) + 10 * (y / h);
  const step = 50; for (let gy = 25; gy < h; gy += step) for (let gx = 25; gx < w; gx += step) {
    if (rnd() < 0.15) continue; const cx = gx + (rnd() - 0.5) * 16, cy = gy + (rnd() - 0.5) * 16, r = 8 + rnd() * 8, amp = 120 + rnd() * 80;
    for (let y = Math.max(0, Math.floor(cy - r - 2)); y <= Math.min(h - 1, Math.ceil(cy + r + 2)); y++) for (let x = Math.max(0, Math.floor(cx - r - 2)); x <= Math.min(w - 1, Math.ceil(cx + r + 2)); x++) {
      const d = Math.hypot(x - cx, y - cy); const wt = Math.min(1, Math.max(0, r + 1 - d)); if (wt > 0) g[y * w + x] += amp * wt; } }
  const data = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) { const v = g[i] + (rnd() + rnd() + rnd() - 1.5) * 8; data[4 * i] = data[4 * i + 1] = data[4 * i + 2] = v; data[4 * i + 3] = 255; }
  return { data, width: w, height: h };
}
const KIND = process.env.IMG || 'synth';
function noise(w, h) { const rnd = mulberry32(9); const data = new Uint8ClampedArray(w * h * 4); for (let i = 0; i < w * h; i++) { const v = rnd() * 255; data[4*i] = data[4*i+1] = data[4*i+2] = v; data[4*i+3] = 255; } return { data, width: w, height: h }; }
function dense(w, h) { const rnd = mulberry32(5); const data = new Uint8ClampedArray(w * h * 4); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const v = 128 + 100 * Math.sin(x / 6) * Math.sin(y / 6) + (rnd() - 0.5) * 40; const i = 4 * (y * w + x); data[i] = data[i+1] = data[i+2] = v; data[i+3] = 255; } return { data, width: w, height: h }; }
function dots(w, h) { const data = new Uint8ClampedArray(w * h * 4); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = 4 * (y * w + x); const v = (x % 2 === 0 && y % 2 === 0) ? 255 : 0; data[i] = data[i + 1] = data[i + 2] = v; data[i + 3] = 255; } return { data, width: w, height: h }; }
const img = KIND === 'dots' ? dots(W, H) : KIND === 'noise' ? noise(W, H) : KIND === 'dense' ? dense(W, H) : synth(W, H);
const b0 = brk(); const stages = {}; let prev = b0;
const t0 = performance.now(); let res, err = null;
try { res = P.analyze(cv, img, { ...CFG[cfgName], maxSide }, (s) => { const b = brk(); stages[s] = +((b - prev) / 2 ** 20).toFixed(1); prev = b; }); }
catch (e) { err = String(e && e.message || e).slice(0, 160); }
const ms = performance.now() - t0; const b1 = brk();
const { estimateFootprint } = await import(ROOT + '/js/worker-client.js'); const est = res ? estimateFootprint(W, H, res.width, res.height, { ...CFG[cfgName] }) : null;
console.log(JSON.stringify({ estMiB: est && +(est / 2 ** 20).toFixed(1), img: KIND, cfg: cfgName, W, H, maxSide, aw: res?.width, ah: res?.height, count: res?.count, err, ms: Math.round(ms),
  brk0MiB: +(b0 / 2 ** 20).toFixed(2), peakBrkMiB: +(b1 / 2 ** 20).toFixed(2), heapMiB: cv.HEAPU8.length / 2 ** 20, growthByStageMiB: stages }));
