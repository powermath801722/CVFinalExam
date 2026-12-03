// validation.js — Verity. Pure ESM (no DOM, no Node APIs). Contract: docs/architecture.md §5.
// Definitions: docs/09 (pixel + object metrics, merges/splits, boundary F1 @ 2 px), docs/22, docs/23.
// [E] Dice 1945; Jaccard 1912; DSB 2018 score = mean over τ ∈ {0.50,0.55,…,0.95} of TP/(TP+FP+FN) (Caicedo et al. 2019,
//     Nat Methods, doi:10.1038/s41592-019-0612-7); metric choice per Maier-Hein et al. 2024 (doi:10.1038/s41592-023-02151-z).
//
// Conventions (documented, tested in tests/validation.test.mjs):
// * Label images: TypedArray/Array, row-major, value <= 0 = background, any positive integer = instance id (need not be
//   consecutive). countPred/countRef = number of DISTINCT ids present, not the max id.
// * Matching is STRICT: a (pred, ref) pair matches at threshold τ iff IoU > τ. For τ >= 0.5 this guarantees a one-to-one
//   matching. With ">=" a prediction that merges two equal references (IoU exactly 0.5 with each) was counted as two TPs
//   and objFP became -1 (bug found in knowledge/validation-expert/examples/metrics.mjs; regression-tested).
// * merges: predictions that contain >= 50 % of the area of each of >= 2 references.
//   splits: references that contain >= 50 % of the area of each of >= 2 predictions (mirror definition).
// * Empty cases: both empty -> every score = 1 (agreement), counts 0. Exactly one side empty -> scores 0 (zero-division -> 0).
//   `empty` reports which case applied: 'none' | 'both' | 'pred' | 'ref' (side that is empty).
// * boundaryF1 needs the image geometry: pass { width, height } as third argument; otherwise boundaryF1 = null.

export const VERSION = '1.0.0';
export const DSB_THRESHOLDS = Object.freeze([0.5, 0.55, 0.6, 0.65, 0.7, 0.75, 0.8, 0.85, 0.9, 0.95]);
export const BOUNDARY_TOLERANCE = 2;

const safeDiv = (a, b, both0 = 1) => (b === 0 ? (a === 0 ? both0 : 0) : a / b);

/**
 * Compare a predicted with a reference instance label image.
 * @param {ArrayLike<number>} predLabels
 * @param {ArrayLike<number>} refLabels
 * @param {{width?:number, height?:number, tolerance?:number}} [opts]
 */
export function evaluate(predLabels, refLabels, opts = {}) {
  const n = predLabels.length;
  if (n !== refLabels.length) throw new Error(`label images differ in size (${n} vs ${refLabels.length})`);
  const { width, height, tolerance = BOUNDARY_TOLERANCE } = opts;
  if (width != null && height != null && width * height !== n) throw new Error(`width*height (${width}*${height}) != length ${n}`);

  // One pass: pixel confusion counts, per-label areas, and (pred,ref) co-occurrence counts → O(N).
  const pArea = new Map(), rArea = new Map(), co = new Map();   // co: p -> Map(r -> intersection)
  let tp = 0, fp = 0, fn = 0, lastP = 0, lastRow = null;
  for (let i = 0; i < n; i++) {
    const p = predLabels[i] > 0 ? predLabels[i] : 0, r = refLabels[i] > 0 ? refLabels[i] : 0;
    if (p) pArea.set(p, (pArea.get(p) || 0) + 1);
    if (r) rArea.set(r, (rArea.get(r) || 0) + 1);
    if (p && r) {
      tp++;
      if (p !== lastP) { lastP = p; lastRow = co.get(p); if (!lastRow) co.set(p, (lastRow = new Map())); }
      lastRow.set(r, (lastRow.get(r) || 0) + 1);
    } else if (p) fp++; else if (r) fn++;
  }
  const countPred = pArea.size, countRef = rArea.size;

  const pairs = [];
  for (const [p, row] of co) for (const [r, inter] of row) {
    const pa = pArea.get(p), ra = rArea.get(r);
    pairs.push({ p, r, inter, iou: inter / (pa + ra - inter), fracOfRef: inter / ra, fracOfPred: inter / pa });
  }

  const matchAt = t => { let m = 0; for (const x of pairs) if (x.iou > t) m++; return m; };   // strict, see header
  const objTP = matchAt(0.5), objFP = countPred - objTP, objFN = countRef - objTP;
  const matched = pairs.filter(x => x.iou > 0.5).map(({ p, r, iou }) => ({ p, r, iou }))
    .sort((a, b) => a.r - b.r || a.p - b.p);

  let dsb = 0;
  for (const t of DSB_THRESHOLDS) { const m = matchAt(t); dsb += safeDiv(m, countPred + countRef - m); }
  dsb /= DSB_THRESHOLDS.length;

  const refsPerPred = new Map(), predsPerRef = new Map();
  for (const x of pairs) {
    if (x.fracOfRef >= 0.5) refsPerPred.set(x.p, (refsPerPred.get(x.p) || 0) + 1);
    if (x.fracOfPred >= 0.5) predsPerRef.set(x.r, (predsPerRef.get(x.r) || 0) + 1);
  }
  let merges = 0, splits = 0;
  for (const v of refsPerPred.values()) if (v >= 2) merges++;
  for (const v of predsPerRef.values()) if (v >= 2) splits++;

  const objPrecision = safeDiv(objTP, countPred), objRecall = safeDiv(objTP, countRef);
  const predEmpty = tp + fp === 0, refEmpty = tp + fn === 0;
  return {
    dice: safeDiv(2 * tp, 2 * tp + fp + fn), iou: safeDiv(tp, tp + fp + fn),
    precision: predEmpty && refEmpty ? 1 : safeDiv(tp, tp + fp, 0), recall: predEmpty && refEmpty ? 1 : safeDiv(tp, tp + fn, 0),
    objTP, objFP, objFN,
    objPrecision: countPred + countRef === 0 ? 1 : safeDiv(objTP, countPred, 0),
    objRecall: countPred + countRef === 0 ? 1 : safeDiv(objTP, countRef, 0),
    objF1: safeDiv(2 * objTP, 2 * objTP + objFP + objFN),
    dsb, merges, splits, countPred, countRef, countError: countPred - countRef,
    boundaryF1: width != null && height != null ? boundaryF1(predLabels, refLabels, width, height, tolerance) : null,
    matched,
    // extras (not in the §5 contract, additive): raw pixel counts for micro-averaging, empty-case flag
    pixTP: tp, pixFP: fp, pixFN: fn,
    empty: predEmpty && refEmpty ? 'both' : predEmpty ? 'pred' : refEmpty ? 'ref' : 'none',
  };
}

/** Boundary pixels of an instance label image: foreground pixel with a 4-neighbour (inside the image) of a different
 *  label, background included. The image edge itself is not treated as a boundary. Returns Uint8Array mask. */
export function boundaryMask(labels, width, height) {
  const b = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const i = y * width + x, v = labels[i] > 0 ? labels[i] : 0;
    if (!v) continue;
    const nb = (j) => (labels[j] > 0 ? labels[j] : 0) !== v;
    if ((x > 0 && nb(i - 1)) || (x < width - 1 && nb(i + 1)) || (y > 0 && nb(i - width)) || (y < height - 1 && nb(i + width))) b[i] = 1;
  }
  return b;
}

/** Tolerance-based boundary F1: a boundary pixel counts as correct if a boundary pixel of the other image lies within
 *  Euclidean distance <= tol. Not a one-to-one (bipartite) boundary matching. Both empty -> 1; one empty -> 0. */
export function boundaryF1(predLabels, refLabels, width, height, tol = BOUNDARY_TOLERANCE) {
  const bp = boundaryMask(predLabels, width, height), br = boundaryMask(refLabels, width, height);
  const offs = [], R = Math.floor(tol);
  for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) if (dx * dx + dy * dy <= tol * tol) offs.push([dx, dy]);
  const hits = (src, dst) => {
    let total = 0, hit = 0;
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
      if (!src[y * width + x]) continue;
      total++;
      for (const [dx, dy] of offs) {
        const xx = x + dx, yy = y + dy;
        if (xx >= 0 && yy >= 0 && xx < width && yy < height && dst[yy * width + xx]) { hit++; break; }
      }
    }
    return [hit, total];
  };
  const [hp, np] = hits(bp, br), [hr, nr] = hits(br, bp);
  if (np === 0 && nr === 0) return 1;
  if (np === 0 || nr === 0) return 0;
  const P = hp / np, Rc = hr / nr;
  return P + Rc === 0 ? 0 : (2 * P * Rc) / (P + Rc);
}

/**
 * 8-connected component labelling in pure JS (two-pass, union-find). Labels are consecutive 1..N in raster order of
 * each component's first pixel.
 * @param {ArrayLike<number>} binaryOrGrey  length width*height (grey/binary) or width*height*4 (RGBA: foreground = any of R,G,B > 0)
 * @param {{mode?: 'binary'|'byValue'}} [opts]  'binary' (default): any value > 0 is foreground, all foreground connects.
 *        'byValue': only pixels with the SAME non-zero value connect (keeps touching objects of a grey instance mask apart).
 */
export function binaryToInstances(binaryOrGrey, width, height, opts = {}) {
  const N = width * height, mode = opts.mode || 'binary';
  let v;
  if (binaryOrGrey.length === N) v = binaryOrGrey;
  else if (binaryOrGrey.length === 4 * N) {
    v = new Int32Array(N);
    for (let i = 0; i < N; i++) v[i] = binaryOrGrey[4 * i] | (binaryOrGrey[4 * i + 1] << 8) | (binaryOrGrey[4 * i + 2] << 16);
  } else throw new Error(`expected ${N} or ${4 * N} values, got ${binaryOrGrey.length}`);
  const same = mode === 'byValue' ? (a, b) => v[a] === v[b] : () => true;

  const lab = new Int32Array(N), parent = [0];
  const find = (a) => { while (parent[a] !== a) { parent[a] = parent[parent[a]]; a = parent[a]; } return a; };
  const union = (a, b) => { a = find(a); b = find(b); if (a !== b) { if (a < b) parent[b] = a; else parent[a] = b; } };
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const i = y * width + x;
    if (!(v[i] > 0)) continue;
    let l = 0;
    // already-visited 8-neighbours: W, NW, N, NE
    const cand = [x > 0 ? i - 1 : -1, x > 0 && y > 0 ? i - width - 1 : -1, y > 0 ? i - width : -1, x < width - 1 && y > 0 ? i - width + 1 : -1];
    for (const j of cand) {
      if (j < 0 || !lab[j] || !same(i, j)) continue;
      if (!l) l = lab[j]; else union(l, lab[j]);
    }
    if (!l) { l = parent.length; parent.push(l); }
    lab[i] = l;
  }
  const remap = new Int32Array(parent.length); let next = 0;
  for (let i = 0; i < N; i++) if (lab[i]) { const r = find(lab[i]); if (!remap[r]) remap[r] = ++next; lab[i] = remap[r]; }
  return lab;
}

/** Aggregate per-image evaluate() results: macro = mean ± SD across images; micro = pooled pixel / object counts.
 *  Report nImages with every number (docs/09 §5). */
export function aggregate(results) {
  const keys = ['dice', 'iou', 'precision', 'recall', 'objPrecision', 'objRecall', 'objF1', 'dsb', 'boundaryF1', 'countError', 'merges', 'splits'];
  const macro = {};
  for (const k of keys) {
    const xs = results.map(r => r[k]).filter(x => typeof x === 'number' && Number.isFinite(x));
    const mean = xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null;
    const sd = xs.length > 1 ? Math.sqrt(xs.reduce((a, b) => a + (b - mean) ** 2, 0) / (xs.length - 1)) : null;
    macro[k] = { mean, sd, n: xs.length };
  }
  const s = k => results.reduce((a, r) => a + (r[k] || 0), 0);
  const TP = s('pixTP'), FP = s('pixFP'), FN = s('pixFN'), oTP = s('objTP'), oFP = s('objFP'), oFN = s('objFN');
  return {
    nImages: results.length, macro,
    micro: { dice: safeDiv(2 * TP, 2 * TP + FP + FN), iou: safeDiv(TP, TP + FP + FN),
      objPrecision: safeDiv(oTP, oTP + oFP), objRecall: safeDiv(oTP, oTP + oFN), objF1: safeDiv(2 * oTP, 2 * oTP + oFP + oFN),
      countPred: s('countPred'), countRef: s('countRef') },
  };
}
