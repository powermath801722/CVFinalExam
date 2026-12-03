// Example 01 — load, preprocess (gray → top-hat → Gaussian → CLAHE), with a scope tracker so every Mat is freed.
// Run: node knowledge/opencv-expert/examples/01-load-preprocess-cleanup.js
const loadOpenCV = require('../../_shared/load-opencv.cjs');
function scope() { const xs = []; const t = m => (xs.push(m), m); t.free = () => { while (xs.length) { try { xs.pop().delete(); } catch {} } }; return t; }
(async () => {
  const cv = await loadOpenCV();
  const preprocess = (rgba) => {
    const t = scope();
    try {
      const gray = t(new cv.Mat()); cv.cvtColor(rgba, gray, cv.COLOR_RGBA2GRAY);
      const k = t(cv.getStructuringElement(cv.MORPH_ELLIPSE, new cv.Size(41, 41)));
      const top = t(new cv.Mat()); cv.morphologyEx(gray, top, cv.MORPH_TOPHAT, k);
      const blur = t(new cv.Mat()); cv.GaussianBlur(top, blur, new cv.Size(5, 5), 1.0);
      const clahe = t(new cv.CLAHE(2.0, new cv.Size(8, 8)));
      const out = new cv.Mat(); clahe.apply(blur, out);          // caller owns `out`
      return out;
    } finally { t.free(); }
  };
  // synthetic image: bright discs on a sloped background
  const W = 256, img = new cv.Mat(W, W, cv.CV_8UC4);
  for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) { const v = 20 + x / 4; img.ucharPtr(y, x).set([v, v, v, 255]); }
  for (const [cx, cy] of [[60, 60], [180, 90], [120, 190]]) cv.circle(img, new cv.Point(cx, cy), 15, new cv.Scalar(200, 200, 200, 255), -1);
  const heap0 = cv.HEAPU8.length;
  for (let i = 0; i < 30; i++) preprocess(img).delete();
  const out = preprocess(img);
  console.log('output', out.rows + 'x' + out.cols, 'type', out.type() === cv.CV_8UC1 ? '8UC1' : out.type());
  console.log('heap growth over 30 runs (bytes):', cv.HEAPU8.length - heap0);
  out.delete(); img.delete();
})();
