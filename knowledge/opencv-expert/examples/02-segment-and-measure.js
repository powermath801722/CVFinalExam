// Example 02 — Otsu vs adaptive segmentation, connected components with stats, contour measurements.
const loadOpenCV = require('../../_shared/load-opencv.cjs');
(async () => {
  const cv = await loadOpenCV();
  const W = 200, g = new cv.Mat(W, W, cv.CV_8UC1, new cv.Scalar(30));
  const truth = [[50, 50, 12], [140, 60, 18], [90, 150, 25]];
  for (const [x, y, r] of truth) cv.circle(g, new cv.Point(x, y), r, new cv.Scalar(180), -1);
  const bin = new cv.Mat(), labels = new cv.Mat(), stats = new cv.Mat(), cents = new cv.Mat();
  const contours = new cv.MatVector(), hier = new cv.Mat();
  try {
    const T = cv.threshold(g, bin, 0, 255, cv.THRESH_BINARY | cv.THRESH_OTSU);
    const n = cv.connectedComponentsWithStats(bin, labels, stats, cents, 8, cv.CV_32S);
    console.log('Otsu T =', T, 'objects =', n - 1);
    cv.findContours(bin, contours, hier, cv.RETR_EXTERNAL, cv.CHAIN_APPROX_NONE);
    for (let i = 0; i < contours.size(); i++) {
      const c = contours.get(i);
      const A = cv.contourArea(c), P = cv.arcLength(c, true), circ = 4 * Math.PI * A / (P * P);
      console.log(`contour ${i}: area=${A.toFixed(0)} perimeter=${P.toFixed(1)} circularity=${circ.toFixed(3)}`);
      c.delete();
    }
    for (let i = 1; i < n; i++) console.log(`label ${i}: pixel area=${stats.intAt(i, cv.CC_STAT_AREA)}`);
    console.log('true areas πr²:', truth.map(([, , r]) => (Math.PI * r * r).toFixed(0)).join(', '));
  } finally { [g, bin, labels, stats, cents, contours, hier].forEach(m => m.delete()); }
})();
