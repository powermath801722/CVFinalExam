// tests/validation.test.mjs — Verity. Run: node --test tests/validation.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { inflateSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { evaluate, binaryToInstances, boundaryF1, boundaryMask, aggregate } from '../js/validation.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const W = 100, H = 100;
const blank = () => new Int32Array(W * H);
const disc = (L, cx, cy, r, id) => { for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if ((x - cx) ** 2 + (y - cy) ** 2 <= r * r) L[y * W + x] = id; return L; };
const rect = (L, x0, y0, w, h, id) => { for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) L[y * W + x] = id; return L; };
const close = (a, b, eps = 1e-12) => assert.ok(Math.abs(a - b) <= eps, `${a} != ${b} (eps ${eps})`);
const geo = { width: W, height: H };

function threeObjects() { const L = blank(); disc(L, 30, 50, 12, 1); disc(L, 55, 50, 12, 2); disc(L, 80, 20, 6, 3); return L; }

test('identical masks -> every score 1, no errors', () => {
  const ref = threeObjects(), m = evaluate(ref, Int32Array.from(ref), geo);
  for (const k of ['dice', 'iou', 'precision', 'recall', 'objPrecision', 'objRecall', 'objF1', 'dsb', 'boundaryF1']) assert.equal(m[k], 1, k);
  assert.deepEqual([m.objTP, m.objFP, m.objFN, m.merges, m.splits, m.countError], [3, 0, 0, 0, 0, 0]);
  assert.equal(m.matched.length, 3);
  assert.ok(m.matched.every(x => x.iou === 1 && x.p === x.r));
  assert.equal(m.empty, 'none');
});

test('identical objects with permuted ids still match perfectly', () => {
  const ref = threeObjects(), pred = ref.map(v => (v ? 10 + (3 - v) * 7 : 0));
  const m = evaluate(pred, ref, geo);
  assert.equal(m.objF1, 1); assert.equal(m.dsb, 1); assert.equal(m.boundaryF1, 1);
});

test('empty / empty -> agreement (1), counts 0; one side empty -> 0', () => {
  const e = evaluate(blank(), blank(), geo);
  for (const k of ['dice', 'iou', 'precision', 'recall', 'objPrecision', 'objRecall', 'objF1', 'dsb', 'boundaryF1']) assert.equal(e[k], 1, k);
  assert.deepEqual([e.countPred, e.countRef, e.countError, e.objTP, e.objFP, e.objFN], [0, 0, 0, 0, 0, 0]);
  assert.equal(e.empty, 'both');
  const missAll = evaluate(blank(), threeObjects(), geo);
  for (const k of ['dice', 'iou', 'precision', 'recall', 'objPrecision', 'objRecall', 'objF1', 'dsb', 'boundaryF1']) assert.equal(missAll[k], 0, k);
  assert.equal(missAll.countError, -3); assert.equal(missAll.objFN, 3); assert.equal(missAll.empty, 'pred');
  const halluc = evaluate(threeObjects(), blank(), geo);
  assert.equal(halluc.objFP, 3); assert.equal(halluc.objF1, 0); assert.equal(halluc.countError, 3); assert.equal(halluc.empty, 'ref');
});

test('merge case: high pixel Dice but object F1 0, merges = 1 (Maier-Hein 2024 pitfall)', () => {
  const ref = blank(); disc(ref, 30, 50, 12, 1); disc(ref, 55, 50, 12, 2); disc(ref, 80, 20, 6, 3);
  const pred = blank(); disc(pred, 30, 50, 12, 1); disc(pred, 55, 50, 12, 1);     // two refs merged, third missed
  const m = evaluate(pred, ref, geo);
  assert.ok(m.dice > 0.9, `pixel Dice ${m.dice}`);
  assert.equal(m.objF1, 0); assert.equal(m.objTP, 0); assert.equal(m.objFP, 1); assert.equal(m.objFN, 3);
  assert.equal(m.merges, 1); assert.equal(m.splits, 0); assert.equal(m.countError, -2);
  assert.equal(m.precision, 1);
});

test('regression: IoU exactly 0.5 is NOT a match (">=" bug gave 2 TPs and objFP = -1)', () => {
  const ref = blank(); rect(ref, 10, 10, 10, 10, 1); rect(ref, 20, 10, 10, 10, 2);  // two equal, adjacent squares
  const pred = blank(); rect(pred, 10, 10, 20, 10, 1);                              // one prediction covering both
  const m = evaluate(pred, ref, geo);
  const ious = [...new Set(m.matched.map(x => x.iou))];
  assert.equal(m.matched.length, 0, `matched ${JSON.stringify(m.matched)} ${ious}`);
  assert.equal(m.objTP, 0); assert.equal(m.objFP, 1); assert.equal(m.objFN, 2);
  assert.ok(m.objFP >= 0 && m.objFN >= 0);
  assert.equal(m.merges, 1);
  assert.equal(m.dice, 1);                                                            // pixel-perfect yet 0 objects right
});

test('shifted square: exact IoU 0.6, Dice 0.75, DSB = 2/10 (strict thresholds)', () => {
  const ref = rect(blank(), 10, 10, 20, 20, 1), pred = rect(blank(), 15, 10, 20, 20, 1);
  const m = evaluate(pred, ref, geo);
  close(m.iou, 0.6); close(m.dice, 0.75); close(m.matched[0].iou, 0.6);
  assert.equal(m.objTP, 1);
  close(m.dsb, 0.2);                                                                  // τ = 0.5, 0.55 match; 0.6 does not (0.6 > 0.6 false)
});

test('shifted disc: IoU equals independent pixel count and the analytic lens formula', () => {
  const r = 20, d = 4, ref = disc(blank(), 50, 50, r, 1), pred = disc(blank(), 54, 50, r, 1);
  let inter = 0, uni = 0; for (let i = 0; i < W * H; i++) { inter += ref[i] && pred[i] ? 1 : 0; uni += ref[i] || pred[i] ? 1 : 0; }
  const m = evaluate(pred, ref, geo);
  close(m.iou, inter / uni); close(m.matched[0].iou, inter / uni);
  const lens = 2 * r * r * Math.acos(d / (2 * r)) - (d / 2) * Math.sqrt(4 * r * r - d * d);
  const analytic = lens / (2 * Math.PI * r * r - lens);
  close(m.iou, analytic, 0.01);                                                     // pixel-grid discretisation tolerance
  close(m.dice, 2 * m.iou / (1 + m.iou), 1e-12);                                     // Dice = 2J/(1+J)
});

test('split case: one reference covered by two predictions -> splits = 1', () => {
  const ref = rect(blank(), 10, 10, 20, 10, 1);
  const pred = blank(); rect(pred, 10, 10, 10, 10, 1); rect(pred, 20, 10, 10, 10, 2);
  const m = evaluate(pred, ref, geo);
  assert.equal(m.splits, 1); assert.equal(m.merges, 0); assert.equal(m.objTP, 0); assert.equal(m.countError, 1);
});

test('label <= 0 is background (e.g. watershed -1 ridges)', () => {
  const ref = rect(blank(), 10, 10, 10, 10, 1), pred = Int32Array.from(ref); pred[0] = -1; pred[1] = -1;
  assert.equal(evaluate(pred, ref).dice, 1);
});

test('size mismatch throws', () => {
  assert.throws(() => evaluate(new Int32Array(4), new Int32Array(5)));
  assert.throws(() => evaluate(new Int32Array(4), new Int32Array(4), { width: 3, height: 2 }));
});

// Independent brute-force boundary F1 (O(B_p * B_r)) to check the neighbourhood implementation.
function boundaryF1Brute(p, r, w, h, tol) {
  const pts = m => { const out = []; for (let i = 0; i < w * h; i++) if (m[i]) out.push([i % w, Math.floor(i / w)]); return out; };
  const A = pts(boundaryMask(p, w, h)), B = pts(boundaryMask(r, w, h));
  if (!A.length && !B.length) return 1; if (!A.length || !B.length) return 0;
  const frac = (S, T) => S.filter(([x, y]) => T.some(([u, v]) => (x - u) ** 2 + (y - v) ** 2 <= tol * tol)).length / S.length;
  const P = frac(A, B), R = frac(B, A); return P + R ? 2 * P * R / (P + R) : 0;
}

test('boundaryF1 sanity: identity 1, 1-2 px shift 1, larger shifts < 1 and match brute force, none without geometry', () => {
  const ref = rect(blank(), 10, 10, 20, 20, 1);
  assert.equal(boundaryF1(ref, ref, W, H), 1);
  assert.equal(boundaryF1(rect(blank(), 11, 10, 20, 20, 1), ref, W, H), 1);
  assert.ok(boundaryF1(rect(blank(), 13, 10, 20, 20, 1), ref, W, H) < 1);           // 3 px shift exceeds tolerance
  for (const s of [2, 3, 5, 8]) {
    const pred = rect(blank(), 10 + s, 10, 20, 20, 1);
    close(boundaryF1(pred, ref, W, H), boundaryF1Brute(pred, ref, W, H, 2), 1e-12);
  }
  const f5 = boundaryF1(rect(blank(), 15, 10, 20, 20, 1), ref, W, H);
  assert.ok(f5 > 0 && f5 < 1, `f5 ${f5}`);
  const d1 = threeObjects(), d2 = blank(); disc(d2, 31, 51, 11, 1); disc(d2, 57, 50, 12, 2); disc(d2, 80, 20, 9, 3);
  close(boundaryF1(d2, d1, W, H), boundaryF1Brute(d2, d1, W, H, 2), 1e-12);
  assert.equal(evaluate(d2, d1).boundaryF1, null);
  assert.equal(boundaryF1(blank(), blank(), W, H), 1);
  assert.equal(boundaryF1(blank(), ref, W, H), 0);
});

test('boundaryF1 sees an instance-separation line that pixel Dice ignores', () => {
  const ref = blank(); rect(ref, 10, 10, 10, 10, 1); rect(ref, 20, 10, 10, 10, 2);
  const merged = rect(blank(), 10, 10, 20, 10, 1);
  const m = evaluate(merged, ref, geo);
  assert.equal(m.dice, 1); assert.ok(m.boundaryF1 < 1, `bF1 ${m.boundaryF1}`);
});

test('binaryToInstances: 8-connectivity, U-shapes, consecutive ids, RGBA input, byValue mode', () => {
  const w = 6, h = 5;
  const g = Uint8Array.from([
    255, 0, 0, 0, 0, 0,
    0, 255, 0, 0, 255, 0,     // diagonal touch -> same object under 8-connectivity
    0, 0, 0, 0, 255, 0,
    255, 0, 255, 0, 255, 0,   // U-shape: two arms join at the bottom -> union-find merge
    255, 255, 255, 0, 0, 0]);
  const L = binaryToInstances(g, w, h);
  const ids = new Set([...L].filter(Boolean));
  assert.equal(ids.size, 3); assert.deepEqual([...ids].sort(), [1, 2, 3]);
  assert.equal(L[0], 1); assert.equal(L[w + 1], 1); assert.equal(L[3 * w], L[3 * w + 2]);
  const rgba = new Uint8Array(w * h * 4); g.forEach((v, i) => { rgba[4 * i] = rgba[4 * i + 1] = rgba[4 * i + 2] = v; rgba[4 * i + 3] = 255; });
  assert.deepEqual([...binaryToInstances(rgba, w, h)], [...L]);
  const two = Uint8Array.from([5, 5, 7, 7]);                                          // touching grey instances
  assert.equal(Math.max(...binaryToInstances(two, 4, 1)), 1);
  assert.equal(Math.max(...binaryToInstances(two, 4, 1, { mode: 'byValue' })), 2);
  assert.equal(Math.max(...binaryToInstances(new Uint8Array(12), 4, 3)), 0);
  const ref = threeObjects(), bin = Uint8Array.from(ref, v => (v ? 255 : 0));       // discs 1,2 touch at (42|43, 50)
  assert.equal(new Set(binaryToInstances(bin, W, H)).size - 1, 2);                   // binary mask cannot separate them
  assert.equal(new Set(binaryToInstances(ref, W, H, { mode: 'byValue' })).size - 1, 3);
  assert.throws(() => binaryToInstances(new Uint8Array(5), 2, 2));
});

test('aggregate: macro mean/SD and micro pooling', () => {
  const ref = threeObjects(), a = evaluate(ref, ref, geo), b = evaluate(blank(), ref, geo);
  const s = aggregate([a, b]);
  assert.equal(s.nImages, 2); close(s.macro.objF1.mean, 0.5); close(s.macro.objF1.sd, Math.SQRT1_2);
  close(s.micro.objRecall, 0.5); assert.equal(s.micro.countRef, 6);
});

// ---- bundled SYNTHETIC samples: decode label PNGs (contract encoding) and check MANIFEST hashes -------------------
function decodePng(buf) {
  assert.equal(buf.toString('latin1', 1, 4), 'PNG');
  let off = 8, w, h, depth, ctype, interlace; const idat = [];
  while (off < buf.length) {
    const len = buf.readUInt32BE(off), type = buf.toString('latin1', off + 4, off + 8), d = buf.subarray(off + 8, off + 8 + len);
    if (type === 'IHDR') { w = d.readUInt32BE(0); h = d.readUInt32BE(4); depth = d[8]; ctype = d[9]; interlace = d[12]; }
    if (type === 'IDAT') idat.push(d);
    off += 12 + len;
  }
  assert.equal(depth, 8); assert.equal(interlace, 0);
  const ch = { 0: 1, 2: 3, 4: 2, 6: 4 }[ctype], raw = inflateSync(Buffer.concat(idat)), stride = w * ch, out = new Uint8Array(h * stride);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)], src = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    for (let x = 0; x < stride; x++) {
      const a = x >= ch ? out[y * stride + x - ch] : 0, b = y ? out[(y - 1) * stride + x] : 0, c = x >= ch && y ? out[(y - 1) * stride + x - ch] : 0;
      let p = src[x];
      if (f === 1) p += a; else if (f === 2) p += b; else if (f === 3) p += (a + b) >> 1;
      else if (f === 4) { const q = a + b - c, pa = Math.abs(q - a), pb = Math.abs(q - b), pc = Math.abs(q - c); p += pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
      out[y * stride + x] = p & 255;
    }
  }
  return { w, h, ctype, data: out };
}

const MANIFEST = join(ROOT, 'samples', 'MANIFEST.json');
test('samples/MANIFEST.json: hashes match, labels decode per contract, ids 1..n_objects', { skip: !existsSync(MANIFEST) && 'no samples generated' }, () => {
  const man = JSON.parse(readFileSync(MANIFEST, 'utf8')), dir = join(ROOT, 'samples', man.directory);
  assert.ok(man.images.length >= 10);
  for (const e of man.images) {
    assert.equal(e.licence, 'MIT (generated)'); assert.equal(e.synthetic, true);
    for (const [f, h] of [[e.file, e.sha256], [e.labels, e.labels_sha256]])
      assert.equal(createHash('sha256').update(readFileSync(join(dir, f))).digest('hex'), h, f);
    const png = decodePng(readFileSync(join(dir, e.labels)));
    assert.equal(png.ctype, 6, 'labels must be RGBA'); assert.equal(png.w, e.width); assert.equal(png.h, e.height);
    const ids = new Int32Array(png.w * png.h); let alphaOk = true;
    for (let i = 0; i < ids.length; i++) { const d = png.data; ids[i] = d[4 * i] | (d[4 * i + 1] << 8) | (d[4 * i + 2] << 16); alphaOk &&= d[4 * i + 3] === 255; }
    assert.ok(alphaOk, 'A = 255');
    const u = new Set(ids); u.delete(0);
    assert.equal(u.size, e.n_objects, e.labels); assert.equal(Math.max(...u), e.n_objects);
    if (!e.file.endsWith('.jpg')) { const img = decodePng(readFileSync(join(dir, e.file))); assert.equal(img.ctype, 0, 'image must be 8-bit grey'); }
    const m = evaluate(ids, ids, { width: png.w, height: png.h });
    assert.equal(m.objF1, 1);
  }
});
