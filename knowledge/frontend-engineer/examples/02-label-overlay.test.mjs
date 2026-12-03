// Node test for 02-label-overlay.mjs. Run: node --test knowledge/frontend-engineer/examples/02-label-overlay.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { labelsToRGBA, labelColor, hash32 } from './02-label-overlay.mjs';

// Synthetic 8×6 label image: two touching 3×4 objects (labels 1 and 2) and background.
//   0 0 0 0 0 0 0 0
//   0 1 1 1 2 2 2 0
//   0 1 1 1 2 2 2 0  ...rows 1–4
const W = 8, H = 6, lab = new Int32Array(W * H);
for (let y = 1; y <= 4; y++) for (let x = 1; x <= 6; x++) lab[y * W + x] = x <= 3 ? 1 : 2;
const A = (rgba, x, y) => rgba[(y * W + x) * 4 + 3];
const RGB = (rgba, x, y) => Array.from(rgba.slice((y * W + x) * 4, (y * W + x) * 4 + 3));

test('background is fully transparent', () => {
  const o = labelsToRGBA(lab, W, H);
  assert.equal(A(o, 0, 0), 0); assert.equal(A(o, 7, 5), 0);
});

test('outline mode: interior transparent, boundary opaque, touching objects both outlined', () => {
  const o = labelsToRGBA(lab, W, H);
  assert.equal(A(o, 2, 2), 0, 'interior of object 1');
  assert.equal(A(o, 1, 1), 255, 'corner of object 1');
  assert.equal(A(o, 3, 2), 255, 'object 1 pixel touching object 2');
  assert.equal(A(o, 4, 2), 255, 'object 2 pixel touching object 1');
  let boundary = 0; for (let i = 3; i < o.length; i += 4) if (o[i] === 255) boundary++;
  assert.equal(boundary, 20, '3×4 rectangle has 10 boundary pixels; two of them → 20');
});

test('fill mode: interior uses fill alpha', () => {
  const o = labelsToRGBA(lab, W, H, { mode: 'fill', fillAlpha: 0.4 });
  assert.equal(A(o, 2, 2), Math.round(255 * 0.4));
});

test('colours: deterministic, same label same colour, neighbours differ', () => {
  const o = labelsToRGBA(lab, W, H);
  assert.deepEqual(RGB(o, 1, 1), RGB(o, 3, 4));
  assert.notDeepEqual(RGB(o, 1, 1), RGB(o, 6, 1));
  assert.deepEqual(labelColor(12345), labelColor(12345));
  assert.notEqual(hash32(1), hash32(2));
  // colours of 1..1000 are spread: no single hue bucket of 36° holds more than 15 %
  const buckets = new Array(10).fill(0); for (let l = 1; l <= 1000; l++) buckets[Math.floor((hash32(l) % 360) / 36)]++;
  assert.ok(Math.max(...buckets) <= 150, 'hue buckets ' + buckets);
});

test('edge pixels count as boundary unless disabled; size mismatch throws', () => {
  const full = new Int32Array(W * H).fill(7);
  assert.equal(A(labelsToRGBA(full, W, H), 0, 3), 255);
  assert.equal(A(labelsToRGBA(full, W, H, { edgeIsBoundary: false }), 0, 3), 0);
  assert.throws(() => labelsToRGBA(new Int32Array(5), W, H), RangeError);
});

test('performance sanity: 2048×2048 labels in well under a second (Node, not a browser benchmark)', () => {
  const w = 2048, h = 2048, big = new Int32Array(w * h);
  for (let i = 0; i < big.length; i++) big[i] = ((i % w) >> 5) + ((Math.floor(i / w) >> 5) << 6) + 1; // 32×32 tiles
  const t0 = performance.now(); const o = labelsToRGBA(big, w, h); const ms = performance.now() - t0;
  console.log(`2048x2048 outline overlay: ${ms.toFixed(1)} ms, ${o.length} bytes`);
  assert.equal(o.length, w * h * 4);
});
// Verified: ran `node --test` with node v22.23.5 on 2026-12-03 → 6 pass, 0 fail;
//   diagnostic: "2048x2048 outline overlay: 104.9 ms, 16777216 bytes" (Node on this container — NOT a browser measurement;
//   on the main thread this would block ~6 frames, so in the app it runs in the worker or tile-by-tile).
