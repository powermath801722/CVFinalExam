// Example 01 — measure area / perimeter / circularity / aspect-ratio bias on rendered shapes of known geometry.
const load = require('../../_shared/load-opencv.cjs');
(async () => {
  const cv = await load();
  const measure = (draw) => {
    const m = new cv.Mat(300, 300, cv.CV_8UC1, new cv.Scalar(0)); draw(m);
    const cs = new cv.MatVector(), h = new cv.Mat();
    try {
      cv.findContours(m, cs, h, cv.RETR_EXTERNAL, cv.CHAIN_APPROX_NONE); const c = cs.get(0);
      const A = cv.countNonZero(m), P = cv.arcLength(c, true), mo = cv.moments(c, false);
      const a = mo.mu20 / mo.m00, b = mo.mu11 / mo.m00, d = mo.mu02 / mo.m00, s = Math.sqrt(((a - d) / 2) ** 2 + b * b);
      const l1 = (a + d) / 2 + s, l2 = (a + d) / 2 - s; c.delete();
      return { A, P, circ: 4 * Math.PI * A / P ** 2, ar: Math.sqrt(l1 / l2) };
    } finally { m.delete(); cs.delete(); h.delete(); }
  };
  console.log('r    area_err%  perim_err%  circularity');
  for (const r of [3, 5, 10, 20, 50]) {
    const o = measure(m => cv.circle(m, new cv.Point(150, 150), r, new cv.Scalar(255), -1));
    console.log(String(r).padEnd(4), ((o.A / (Math.PI * r * r) - 1) * 100).toFixed(1).padStart(8), ((o.P / (2 * Math.PI * r) - 1) * 100).toFixed(1).padStart(10), o.circ.toFixed(3).padStart(11));
  }
  const e = measure(m => cv.ellipse(m, new cv.Point(150, 150), new cv.Size(60, 30), 30, 0, 360, new cv.Scalar(255), -1));
  console.log('ellipse 60x30 @30°: aspect ratio', e.ar.toFixed(3), '(true 2.000)');
})();
