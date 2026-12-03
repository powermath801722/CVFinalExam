// Example 02 — SYNTHETIC validation: Otsu+connected components vs Otsu+DT-watershed on touching discs with exact ground truth.
import { createRequire } from 'node:module'; import { evaluate } from './metrics.mjs';
const cv = await createRequire(import.meta.url)('../../_shared/load-opencv.cjs')();
const W = 256, ref = new Int32Array(W * W), img = new cv.Mat(W, W, cv.CV_8UC1, new cv.Scalar(20));
let id = 0; const r = 11;
for (let gy = 0; gy < 5; gy++) for (let gx = 0; gx < 5; gx++) {           // pairs of touching discs (centres 2r-2 apart)
  for (const dx of [0, 2 * r - 2]) { id++; const cx = 25 + gx * 50 + dx - r, cy = 25 + gy * 50;
    for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) if ((x - cx) ** 2 + (y - cy) ** 2 <= r * r && !ref[y * W + x]) { ref[y * W + x] = id; img.data[y * W + x] = 180; } }
}
const keep = []; const t = m => (keep.push(m), m);
const bin = t(new cv.Mat()); cv.threshold(img, bin, 0, 255, cv.THRESH_BINARY | cv.THRESH_OTSU);
const cc = t(new cv.Mat()); cv.connectedComponents(bin, cc, 8, cv.CV_32S);
const predCC = Int32Array.from(cc.data32S);
const dist = t(new cv.Mat()); cv.distanceTransform(bin, dist, cv.DIST_L2, 5);
const fg = t(new cv.Mat()); cv.threshold(dist, fg, 0.7 * cv.minMaxLoc(dist).maxVal, 255, cv.THRESH_BINARY); const fg8 = t(new cv.Mat()); fg.convertTo(fg8, cv.CV_8U);
const markers = t(new cv.Mat()); cv.connectedComponents(fg8, markers, 8, cv.CV_32S);
for (let i = 0; i < W * W; i++) { markers.data32S[i] = bin.data[i] ? (markers.data32S[i] ? markers.data32S[i] + 1 : 0) : 1; }
const rgb = t(new cv.Mat()); cv.cvtColor(bin, rgb, cv.COLOR_GRAY2RGB); cv.watershed(rgb, markers);
const predWS = Int32Array.from(markers.data32S, (v, i) => (v > 1 && bin.data[i] ? v : 0));
const f = o => `count ${o.countPred}/${o.countRef}  pixelDice ${o.dice.toFixed(3)}  objF1 ${o.objF1.toFixed(3)}  DSB ${o.dsb.toFixed(3)}  merges ${o.merges} splits ${o.splits}`;
console.log('SYNTHETIC 25 touching pairs (50 nuclei)');
console.log('Otsu + CC          :', f(evaluate(predCC, ref)));
console.log('Otsu + DT-watershed:', f(evaluate(predWS, ref)));
keep.forEach(m => m.delete()); img.delete();
