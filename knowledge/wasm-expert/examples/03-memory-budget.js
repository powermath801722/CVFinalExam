// Example 03 — measure Wasm heap needed by a realistic pipeline at several image sizes, and prove zero growth on repeat.
// Note: at 4096² the discs (r = n/40 ≈ 102 px, spaced ~97 px) overlap into one blob — the object count is irrelevant here; the heap numbers are the point.
const load = require('../../_shared/load-opencv.cjs');
(async () => {
  const cv = await load();
  const run = (n) => {
    const ms = []; const t = m => (ms.push(m), m);
    try {
      const rgba = t(new cv.Mat(n, n, cv.CV_8UC4, new cv.Scalar(40, 40, 40, 255)));
      for (let k = 0; k < 30; k++) cv.circle(rgba, new cv.Point((k * 97) % n, (k * 61) % n), n / 40, new cv.Scalar(200, 200, 200, 255), -1);
      const g = t(new cv.Mat()); cv.cvtColor(rgba, g, cv.COLOR_RGBA2GRAY);
      const b = t(new cv.Mat()); cv.threshold(g, b, 0, 255, cv.THRESH_BINARY | cv.THRESH_OTSU);
      const d = t(new cv.Mat()); cv.distanceTransform(b, d, cv.DIST_L2, 5);
      const l = t(new cv.Mat()); const s = t(new cv.Mat()); const c = t(new cv.Mat());
      return cv.connectedComponentsWithStats(b, l, s, c, 8, cv.CV_32S) - 1;
    } finally { ms.forEach(m => m.delete()); }
  };
  for (const n of [512, 1024, 2048, 4096]) {
    const t0 = Date.now(); const objs = run(n); const ms = Date.now() - t0;
    const h1 = cv.HEAPU8.length; for (let i = 0; i < 3; i++) run(n); const h2 = cv.HEAPU8.length;
    console.log(`${n}²: ${objs} objects, ${ms} ms, heap ${(h1 / 2 ** 20).toFixed(0)} MB, growth on 3 repeats ${(h2 - h1) / 2 ** 20} MB`);
  }
})();
