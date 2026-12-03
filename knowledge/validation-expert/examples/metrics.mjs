// Example — pixel + object-level metrics with O(N) co-occurrence IoU, merges/splits, DSB AP. Self-tests at the bottom.
export function evaluate(pred, ref) {               // Int32Array label images (0 = background), same length
  const co = new Map(), pa = new Map(), ra = new Map(); let tp = 0, fp = 0, fn = 0;
  for (let i = 0; i < pred.length; i++) {
    const p = pred[i], r = ref[i];
    if (p) pa.set(p, (pa.get(p) || 0) + 1); if (r) ra.set(r, (ra.get(r) || 0) + 1);
    if (p && r) { tp++; const k = p * 1048576 + r; co.set(k, (co.get(k) || 0) + 1); } else if (p) fp++; else if (r) fn++;
  }
  const pairs = [...co].map(([k, inter]) => { const p = Math.floor(k / 1048576), r = k % 1048576; return { p, r, inter, iou: inter / (pa.get(p) + ra.get(r) - inter) }; });
  const ap = t => { const m = pairs.filter(x => x.iou > t); /* strict ">": IoU > 0.5 guarantees one-to-one matching */ const TP = m.length; return { TP, FP: pa.size - TP, FN: ra.size - TP }; };
  const o = ap(0.5);
  let merges = 0, splits = 0;
  const byP = new Map(), byR = new Map();
  for (const x of pairs) { if (x.inter / ra.get(x.r) >= 0.5) byP.set(x.p, (byP.get(x.p) || 0) + 1); if (x.inter / pa.get(x.p) >= 0.5) byR.set(x.r, (byR.get(x.r) || 0) + 1); }
  for (const v of byP.values()) if (v >= 2) merges++; for (const v of byR.values()) if (v >= 2) splits++;
  const taus = [0.5, 0.55, 0.6, 0.65, 0.7, 0.75, 0.8, 0.85, 0.9, 0.95];
  const dsb = taus.reduce((s, t) => { const q = ap(t); return s + q.TP / Math.max(1, q.TP + q.FP + q.FN); }, 0) / taus.length;
  const dice = (tp + fp + fn) ? 2 * tp / (2 * tp + fp + fn) : 1;
  return { dice, iou: (tp + fp + fn) ? tp / (tp + fp + fn) : 1, precision: tp / Math.max(1, tp + fp), recall: tp / Math.max(1, tp + fn),
    objTP: o.TP, objFP: o.FP, objFN: o.FN, objF1: 2 * o.TP / Math.max(1, 2 * o.TP + o.FP + o.FN), dsb, merges, splits, countPred: pa.size, countRef: ra.size };
}
if (import.meta.url === `file://${process.argv[1]}`) {
  const W = 100, disc = (L, cx, cy, r, id) => { for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) if ((x - cx) ** 2 + (y - cy) ** 2 <= r * r) L[y * W + x] = id; };
  const ref = new Int32Array(W * W); disc(ref, 30, 50, 12, 1); disc(ref, 55, 50, 12, 2); disc(ref, 80, 20, 6, 3);
  console.log('identical      ', JSON.stringify(evaluate(ref, ref)));
  const merged = new Int32Array(W * W); disc(merged, 30, 50, 12, 1); disc(merged, 55, 50, 12, 1);   // two refs merged into one prediction, third missed
  console.log('merge + miss   ', JSON.stringify(evaluate(merged, ref)));
  const shifted = new Int32Array(W * W); disc(shifted, 33, 50, 12, 1); disc(shifted, 58, 50, 12, 2); disc(shifted, 80, 20, 6, 3);
  console.log('shifted 3 px   ', JSON.stringify(evaluate(shifted, ref), (k, v) => typeof v === 'number' ? +v.toFixed(3) : v));
}
