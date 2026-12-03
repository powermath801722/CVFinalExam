// Example 01 — why the worker keeps the UI responsive, measured (Probe).
// Loads a local page in real Chromium (Playwright), runs a 1-second CPU busy loop (a) in a Web Worker and (b) on the main
// thread, and reports the max gap between requestAnimationFrame callbacks (≈ longest frame the user would see frozen) plus
// the Long Tasks the browser recorded. Each mode runs in a fresh page. Busy work is synthetic (a spin loop), not OpenCV.
// Sources: [D] https://playwright.dev/docs/api/class-page (goto, evaluate) ; [D] MDN requestAnimationFrame
// https://developer.mozilla.org/en-US/docs/Web/API/Window/requestAnimationFrame ; [D] MDN PerformanceLongTaskTiming
// https://developer.mozilla.org/en-US/docs/Web/API/PerformanceLongTaskTiming ; [D] MDN Using Web Workers
// https://developer.mozilla.org/en-US/docs/Web/API/Web_Workers_API/Using_web_workers
// Run: node knowledge/qa-engineer/examples/01-worker-vs-main-responsiveness.mjs
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright'); // pre-installed globally in this environment
import http from 'node:http';

const BUSY_MS = 1000;
const WORKER_JS = `onmessage = (e) => { const end = performance.now() + e.data; let x = 0; while (performance.now() < end) x++; postMessage(x); };`;
const PAGE = `<!doctype html><meta charset="utf-8"><title>responsiveness probe</title><body><p id="s">idle</p><script>
function busy(ms) { const end = performance.now() + ms; let x = 0; while (performance.now() < end) x++; return x; }
window.measure = (mode, busyMs) => new Promise((resolve) => {
  const longTasks = [];
  try { new PerformanceObserver((l) => longTasks.push(...l.getEntries().map(e => Math.round(e.duration)))).observe({ type: 'longtask', buffered: false }); } catch {}
  const stamps = []; let running = true, busyDone = false, iterations = 0;
  const frame = (t) => { stamps.push(t); if (running) requestAnimationFrame(frame); };
  requestAnimationFrame(frame);
  setTimeout(() => {                                    // let rAF settle for 300 ms, then start the work
    document.getElementById('s').textContent = 'working (' + mode + ')';
    const t0 = performance.now();
    const finish = (n) => { iterations = n; busyDone = performance.now() - t0;
      setTimeout(() => {                                // keep sampling 300 ms after the work ends, then summarise
        running = false;
        const gaps = stamps.slice(1).map((t, i) => t - stamps[i]);
        const sorted = [...gaps].sort((a, b) => a - b);
        resolve({ mode, frames: stamps.length, maxGapMs: Math.round(Math.max(...gaps)), medianGapMs: +sorted[sorted.length >> 1].toFixed(1),
                  framesOver50ms: gaps.filter(g => g > 50).length, workMs: Math.round(busyDone), iterations, longTasksMs: longTasks });
      }, 300);
    };
    if (mode === 'main') finish(busy(busyMs));
    else { const w = new Worker('/worker.js'); w.onmessage = (e) => { w.terminate(); finish(e.data); }; w.postMessage(busyMs); }
  }, 300);
});
</script>`;

const srv = http.createServer((req, res) => {
  if (req.url === '/worker.js') { res.setHeader('content-type', 'text/javascript'); return res.end(WORKER_JS); }
  res.setHeader('content-type', 'text/html; charset=utf-8'); res.end(PAGE);
}).listen(0);
const url = `http://localhost:${srv.address().port}/`;

const browser = await chromium.launch();
const version = browser.version();
const results = [];
try {
  for (const mode of ['worker', 'main']) {
    const page = await browser.newPage();
    await page.goto(url);
    results.push(await page.evaluate(([m, ms]) => window.measure(m, ms), [mode, BUSY_MS]));
    await page.close();
  }
} finally { await browser.close(); srv.close(); }

console.log(`Chromium ${version} (headless), busy loop ${BUSY_MS} ms`);
for (const r of results)
  console.log(`${r.mode.padEnd(6)} maxGap=${String(r.maxGapMs).padStart(5)} ms  medianGap=${r.medianGapMs} ms  frames=${r.frames}  frames>50ms=${r.framesOver50ms}  work=${r.workMs} ms  longTasks=[${r.longTasksMs.join(', ')}]`);
const [w, m] = results;
const verdict = w.maxGapMs < 100 && m.maxGapMs >= BUSY_MS * 0.9;
console.log(verdict ? `PASS: worker kept frames flowing (max gap ${w.maxGapMs} ms); main-thread work froze rendering for ${m.maxGapMs} ms`
                    : 'UNEXPECTED: check the numbers above (headless timing can vary; re-run before concluding)');
process.exitCode = verdict ? 0 : 1;
// Verified: ran 3× with node v22.23.5 + globally installed Playwright, Chromium 158.0.8127.36 headless, 2026-12-03. Typical output:
//   worker maxGap=   17 ms  medianGap=16.7 ms  frames=96  frames>50ms=0  work=1007 ms  longTasks=[]
//   main   maxGap=  983 ms  medianGap=16.7 ms  frames=38  frames>50ms=1  work=1000 ms  longTasks=[1001]
//   PASS: worker kept frames flowing (max gap 17 ms); main-thread work froze rendering for 983 ms
// (main maxGap was 983, 983 and 1000 ms across the three runs; worker 17 ms each time.) Headless container timing — a
// demonstration of the mechanism, not a benchmark of the app or of user hardware.
