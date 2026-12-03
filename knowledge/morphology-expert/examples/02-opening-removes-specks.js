// Example 02 — opening with an elliptical SE removes 1–2 px specks but keeps nuclei; closing bridges a 2 px gap.
const load = require('../../_shared/load-opencv.cjs');
(async () => {
  const cv = await load();
  const m = new cv.Mat(100, 100, cv.CV_8UC1, new cv.Scalar(0)), o = new cv.Mat(), c = new cv.Mat();
  const k = cv.getStructuringElement(cv.MORPH_ELLIPSE, new cv.Size(5, 5));
  try {
    cv.circle(m, new cv.Point(30, 30), 10, new cv.Scalar(255), -1);
    for (const [x, y] of [[70, 20], [80, 80], [10, 90]]) m.ucharPtr(y, x)[0] = 255;      // specks
    cv.rectangle(m, new cv.Point(50, 50), new cv.Point(60, 60), new cv.Scalar(255), -1);
    cv.rectangle(m, new cv.Point(63, 50), new cv.Point(73, 60), new cv.Scalar(255), -1);  // 2-px gap
    const cc = x => { const l = new cv.Mat(); const n = cv.connectedComponents(x, l) - 1; l.delete(); return n; };
    cv.morphologyEx(m, o, cv.MORPH_OPEN, k); cv.morphologyEx(m, c, cv.MORPH_CLOSE, k);
    console.log('components: original', cc(m), '| after opening', cc(o), '| after closing', cc(c));
  } finally { [m, o, c, k].forEach(x => x.delete()); }
})();
