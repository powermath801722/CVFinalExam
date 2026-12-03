// Probe: is the "heap length stable" leak criterion (benchmarks/bench.mjs, tests/worker.browser.mjs check 7) able to see a leak?
// Injects a deliberate 20 x 512 KiB = 10 MiB native leak per "job" into a live worker and checks HEAPU8.length. Run: node tests/adversarial/probe-worker-leakblind.mjs
import { start, newPage } from './probe-worker-lib.mjs';
const env = await start(); const { page } = await newPage(env);
await page.evaluate(async () => { const c = new T.VisionClient({ url: '/workers/vision.worker.js' }); await c.init(); window.__c = c; for (let i = 0; i < 3; i++) await c.analyze(T.makeImage(1024, 3), {}); });
const wk = page.workers().at(-1);
console.log(await wk.evaluate(() => { const before = cv.HEAPU8.length; const leaked = []; for (let i = 0; i < 20; i++) leaked.push(cv._malloc(512 * 1024)); return { heapBeforeMB: before / 2 ** 20, heapAfterMB: cv.HEAPU8.length / 2 ** 20, leakedMB: 10, heapLengthChanged: cv.HEAPU8.length !== before }; }));
await env.close();

// Part 2 (retest after Forge row 55): Mat accounting must SEE a deliberate leak. Same Proxy as tests/worker.browser.mjs COUNTING_CV, plus an
// injected fault: every 7th cv.Mat constructed gets a no-op delete() (a leaked Mat). Control run (no fault) must report live 0.
const COUNTING = `(() => { const real = self.cv; const tracked = []; const seen = new Set(); let n = 0;
  const reg = (v) => { if (v && typeof v === 'object' && typeof v.isDeleted === 'function' && !seen.has(v)) { seen.add(v); tracked.push(v);
    for (const m of ['clone', 'get']) if (typeof v[m] === 'function') { const f = v[m].bind(v); v[m] = (...a) => reg(f(...a)); } } return v; };
  self.cv = new Proxy(real, { get(o, k) { const v = o[k]; if (typeof v !== 'function') return v;
    if (k === 'Mat' || k === 'MatVector' || k === 'CLAHE') return new Proxy(v, { construct: (T, a) => { const m = reg(new T(...a)); if (self.__INJECT && k === 'Mat' && (++n % 7) === 0) m.delete = () => {}; return m; } });
    if (/^[A-Z]/.test(k)) return v; return (...a) => reg(v.apply(o, a)); } });
  self.__acct = { tracked, live: () => tracked.filter((m) => !m.isDeleted()).length }; })()`;
for (const inject of [false, true]) {
  const env2 = await start(); const { page: p2 } = await newPage(env2);
  await p2.evaluate(async () => { const c = new T.VisionClient({ url: '/workers/vision.worker.js' }); await c.init(); window.__c = c; });
  const w2 = p2.workers().at(-1);
  await w2.evaluate(`self.__INJECT = ${inject}`); await w2.evaluate(COUNTING);
  await p2.evaluate(async () => { for (let i = 0; i < 3; i++) { await __c.analyze(T.makeImage(512, 3), {}); await __c.qc(T.makeImage(512, 3), {}); } });
  const a = await w2.evaluate(() => ({ tracked: self.__acct.tracked.length, live: self.__acct.live(), heapMB: cv.HEAPU8.length / 2 ** 20 }));
  console.log(`LEAKBLIND part2 inject=${inject}:`, JSON.stringify(a), inject ? (a.live > 0 ? 'CAUGHT by Mat accounting' : 'MISSED') : (a.live === 0 ? 'control clean' : 'CONTROL DIRTY'));
  await env2.close();
}
