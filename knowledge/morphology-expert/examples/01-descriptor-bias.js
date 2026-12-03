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
      // App convention (js/vision/pipeline.js): pixel-centre moments of the pixel SET + 1/12 per axis (unit-square pixels).
      let n = 0, sx = 0, sy = 0, sxx = 0, syy = 0, sxy = 0;
      for (let y = 0; y < m.rows; y++) for (let x = 0; x < m.cols; x++) if (m.data[y * m.cols + x]) { n++; sx += x; sy += y; sxx += x * x; syy += y * y; sxy += x * y; }
      const cx = sx / n, cy = sy / n, p20 = sxx / n - cx * cx + 1 / 12, p02 = syy / n - cy * cy + 1 / 12, p11 = sxy / n - cx * cy;
      const ps = Math.sqrt(((p20 - p02) / 2) ** 2 + p11 * p11), q1 = (p20 + p02) / 2 + ps, q2 = (p20 + p02) / 2 - ps;
      return { A, P, circ: 4 * Math.PI * A / P ** 2, ar: Math.sqrt(l1 / l2), arPix: Math.sqrt(q1 / q2) };
    } finally { m.delete(); cs.delete(); h.delete(); }
  };
  console.log('r    area_err%  perim_err%  circularity');
  for (const r of [3, 5, 10, 20, 50]) {
    const o = measure(m => cv.circle(m, new cv.Point(150, 150), r, new cv.Scalar(255), -1));
    console.log(String(r).padEnd(4), ((o.A / (Math.PI * r * r) - 1) * 100).toFixed(1).padStart(8), ((o.P / (2 * Math.PI * r) - 1) * 100).toFixed(1).padStart(10), o.circ.toFixed(3).padStart(11));
  }
  const e = measure(m => cv.ellipse(m, new cv.Point(150, 150), new cv.Size(60, 30), 30, 0, 360, new cv.Scalar(255), -1));
  // Two conventions, two "truths": the contour polygon runs through boundary-pixel CENTRES (semi-axes ≈ 60 × 30 → 2.000);
  // the rendered pixel SET covers whole pixels (effective semi-axes ≈ 60.5 × 30.5 → 1.984). The app reports the latter.
  console.log('ellipse 60x30 @30°: AR contour-polygon moments', e.ar.toFixed(3), '(ref 60/30 = 2.000)');
  console.log('ellipse 60x30 @30°: AR pixel moments + 1/12 (app)', e.arPix.toFixed(3), '(ref 60.5/30.5 = 1.984)');
})();
