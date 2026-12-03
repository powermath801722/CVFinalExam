// Example 03 (α=0.75; with α=0.6 the two peaks stay connected through the neck → 1 marker, a documented failure mode) — split two touching discs with distance transform + marker-controlled watershed.
const loadOpenCV = require('../../_shared/load-opencv.cjs');
(async () => {
  const cv = await loadOpenCV();
  const bin = new cv.Mat(120, 160, cv.CV_8UC1, new cv.Scalar(0));
  cv.circle(bin, new cv.Point(60, 60), 30, new cv.Scalar(255), -1);
  cv.circle(bin, new cv.Point(105, 60), 30, new cv.Scalar(255), -1);
  const ms = [];
  const t = m => (ms.push(m), m);
  try {
    const cc = t(new cv.Mat()); console.log('connected components (excl. bg):', cv.connectedComponents(bin, cc) - 1);
    const dist = t(new cv.Mat()); cv.distanceTransform(bin, dist, cv.DIST_L2, 5);
    const mm = cv.minMaxLoc(dist);
    const fg32 = t(new cv.Mat()); cv.threshold(dist, fg32, 0.75 * mm.maxVal, 255, cv.THRESH_BINARY);
    const fg = t(new cv.Mat()); fg32.convertTo(fg, cv.CV_8U);
    const markers = t(new cv.Mat()); const nm = cv.connectedComponents(fg, markers);
    const bg = t(new cv.Mat()); const k = t(cv.Mat.ones(3, 3, cv.CV_8U)); cv.dilate(bin, bg, k, new cv.Point(-1, -1), 3);
    const unknown = t(new cv.Mat()); cv.subtract(bg, fg, unknown);
    for (let i = 0; i < markers.rows * markers.cols; i++) { markers.data32S[i] += 1; if (unknown.data[i]) markers.data32S[i] = 0; }
    const rgb = t(new cv.Mat()); cv.cvtColor(bin, rgb, cv.COLOR_GRAY2RGB);
    cv.watershed(rgb, markers);
    const ids = new Set(); for (const v of markers.data32S) if (v > 1) ids.add(v);
    console.log('markers:', nm - 1, '→ watershed objects:', ids.size);
  } finally { ms.forEach(m => m.delete()); bin.delete(); }
})();
