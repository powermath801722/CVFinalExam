// Example 02 — why Otsu fails on sparse foreground and Triangle helps (measured on a synthetic image).
const load = require('../../_shared/load-opencv.cjs');
(async () => {
  const cv = await load();
  for (const n of [2, 40]) {
    const g = new cv.Mat(256, 256, cv.CV_8UC1); const rng = (s => () => (s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32)(7);
    for (let i = 0; i < g.data.length; i++) g.data[i] = Math.max(0, Math.min(255, 30 + (rng() + rng() + rng() - 1.5) * 30)); // noisy background
    for (let k = 0; k < n; k++) cv.circle(g, new cv.Point(20 + (k * 53) % 216, 20 + Math.floor(k * 53 / 216) * 30), 8, new cv.Scalar(170), -1);
    const b = new cv.Mat();
    const To = cv.threshold(g, b, 0, 255, cv.THRESH_BINARY | cv.THRESH_OTSU); const fo = cv.countNonZero(b);
    const Tt = cv.threshold(g, b, 0, 255, cv.THRESH_BINARY | cv.THRESH_TRIANGLE); const ft = cv.countNonZero(b);
    console.log(`${n} nuclei: Otsu T=${To} fg px=${fo} | Triangle T=${Tt} fg px=${ft} | true fg px≈${Math.round(n * Math.PI * 64)}`);
    g.delete(); b.delete();
  }
})();
