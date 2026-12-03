// Probe: is the "heap length stable" leak criterion (benchmarks/bench.mjs, tests/worker.browser.mjs check 7) able to see a leak?
// Injects a deliberate 20 x 512 KiB = 10 MiB native leak per "job" into a live worker and checks HEAPU8.length. Run: node tests/adversarial/probe-worker-leakblind.mjs
import { start, newPage } from './probe-worker-lib.mjs';
const env = await start(); const { page } = await newPage(env);
await page.evaluate(async () => { const c = new T.VisionClient({ url: '/workers/vision.worker.js' }); await c.init(); window.__c = c; for (let i = 0; i < 3; i++) await c.analyze(T.makeImage(1024, 3), {}); });
const wk = page.workers().at(-1);
console.log(await wk.evaluate(() => { const before = cv.HEAPU8.length; const leaked = []; for (let i = 0; i < 20; i++) leaked.push(cv._malloc(512 * 1024)); return { heapBeforeMB: before / 2 ** 20, heapAfterMB: cv.HEAPU8.length / 2 ** 20, leakedMB: 10, heapLengthChanged: cv.HEAPU8.length !== before }; }));
await env.close();
