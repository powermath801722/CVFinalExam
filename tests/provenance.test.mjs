// node --test tests/provenance.test.mjs — pure parts of js/provenance.js and js/labels.js (Node 22).
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { canonicalJSON, sha256Hex, configHash } from '../js/provenance.js';
import { labelsToRGBA, rgbaToLabels, resampleLabelsNearest, isGreyRGBA, detectLabelMode, MAX_LABEL_ID } from '../js/labels.js';

const nodeSha = buf => createHash('sha256').update(buf).digest('hex');

test('canonicalJSON sorts keys recursively, keeps array order, no whitespace', () => {
  const a = { b: 1, a: { d: [3, { z: 1, y: 2 }], c: 'x' } };
  const b = { a: { c: 'x', d: [3, { y: 2, z: 1 }] }, b: 1 };
  assert.equal(canonicalJSON(a), '{"a":{"c":"x","d":[3,{"y":2,"z":1}]},"b":1}');
  assert.equal(canonicalJSON(a), canonicalJSON(b));
  assert.notEqual(canonicalJSON([1, 2]), canonicalJSON([2, 1]));
});

test('canonicalJSON follows JSON.stringify for primitives', () => {
  assert.equal(canonicalJSON({ u: undefined, f: () => 1, n: null, x: NaN, i: Infinity }), '{"i":null,"n":null,"x":null}');
  assert.equal(canonicalJSON([undefined, () => 1]), '[null,null]');
  assert.equal(canonicalJSON('a"b\n'), JSON.stringify('a"b\n'));
  assert.equal(canonicalJSON(new Date('2026-01-02T03:04:05.000Z')), '"2026-01-02T03:04:05.000Z"');
  assert.equal(canonicalJSON({ t: new Int32Array([1, -2]) }), '{"t":[1,-2]}');
  assert.equal(canonicalJSON(-0), '0');
  assert.equal(canonicalJSON({ 'é': 1, e: 2, E: 3 }), '{"E":3,"e":2,"é":1}');
  // parses back to the same value
  const v = { k: [1, 'two', { three: true }], z: null };
  assert.deepEqual(JSON.parse(canonicalJSON(v)), v);
});

test('canonicalJSON rejects cycles and BigInt', () => {
  const o = { a: 1 }; o.self = o;
  assert.throws(() => canonicalJSON(o), /circular/);
  assert.throws(() => canonicalJSON({ b: 1n }), /BigInt/);
  // shared (non-cyclic) references are fine
  const s = { x: 1 };
  assert.equal(canonicalJSON({ a: s, b: s }), '{"a":{"x":1},"b":{"x":1}}');
});

test('sha256Hex: known vectors and input kinds', async () => {
  assert.equal(await sha256Hex(''), 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
  assert.equal(await sha256Hex('abc'), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  const bytes = new Uint8Array([0, 1, 2, 250, 255]);
  const expect = nodeSha(bytes);
  assert.equal(await sha256Hex(bytes), expect);
  assert.equal(await sha256Hex(bytes.buffer), expect);
  assert.equal(await sha256Hex(new Blob([bytes])), expect);
  // a view hashes only its own bytes
  const big = new Uint8Array([9, 9, 0, 1, 2, 250, 255, 9]);
  assert.equal(await sha256Hex(big.subarray(2, 7)), expect);
  assert.equal(await sha256Hex('µm'), nodeSha(Buffer.from('µm', 'utf8')));
  await assert.rejects(() => sha256Hex(42), TypeError);
});

test('configHash is key-order independent', async () => {
  const h1 = await configHash({ threshold: { method: 'otsu', value: 128 }, channel: 'luminance' });
  const h2 = await configHash({ channel: 'luminance', threshold: { value: 128, method: 'otsu' } });
  assert.equal(h1, h2);
  assert.notEqual(h1, await configHash({ channel: 'red', threshold: { value: 128, method: 'otsu' } }));
});

test('labelsToRGBA / rgbaToLabels round trip incl. ids > 65535', () => {
  const w = 5, h = 3;
  const ids = [0, 1, 255, 256, 65535, 65536, 65793, 70000, 123456, MAX_LABEL_ID, 2, 3, 4, 5, 6];
  const labels = Int32Array.from(ids);
  const rgba = labelsToRGBA(labels, w, h);
  assert.equal(rgba.length, w * h * 4);
  // encoding spec: R = id&255, G = (id>>8)&255, B = (id>>16)&255, A = 255
  const k = ids.indexOf(70000) * 4;
  assert.deepEqual([...rgba.subarray(k, k + 4)], [70000 & 255, (70000 >> 8) & 255, (70000 >> 16) & 255, 255]);
  assert.deepEqual([...rgba.subarray(0, 4)], [0, 0, 0, 255]);
  assert.equal(detectLabelMode(rgba), 'rgb24');
  assert.deepEqual([...rgbaToLabels(rgba, w, h)], ids);
});

test('labels codec rejects bad input', () => {
  assert.throws(() => labelsToRGBA(Int32Array.from([-1]), 1, 1), RangeError);
  assert.throws(() => labelsToRGBA(Float64Array.from([1.5]), 1, 1), RangeError);
  assert.throws(() => labelsToRGBA(Int32Array.from([MAX_LABEL_ID + 1]), 1, 1), RangeError);
  assert.throws(() => labelsToRGBA(new Int32Array(5), 2, 2), RangeError);
  assert.throws(() => rgbaToLabels(new Uint8ClampedArray(15), 2, 2), RangeError);
});

test('grey / binary masks decode to grey values as ids', () => {
  // 2x2: black, white, grey 128, transparent red (ignored)
  const rgba = Uint8ClampedArray.from([0, 0, 0, 255, 255, 255, 255, 255, 128, 128, 128, 255, 255, 0, 0, 0]);
  assert.equal(isGreyRGBA(rgba), true);
  assert.deepEqual([...rgbaToLabels(rgba, 2, 2)], [0, 255, 128, 0]);
  // forcing rgb24 decodes our encoding instead
  assert.deepEqual([...rgbaToLabels(rgba, 2, 2, { mode: 'rgb24' })], [0, 0xFFFFFF, 128 | (128 << 8) | (128 << 16), 0]);
});

test('resampleLabelsNearest: identity, upsample, downsample never invent ids', () => {
  const l = Int32Array.from([1, 2, 3, 4]); // 2x2
  assert.deepEqual([...resampleLabelsNearest(l, 2, 2, 2, 2)], [1, 2, 3, 4]);
  assert.deepEqual([...resampleLabelsNearest(l, 2, 2, 4, 4)], [1, 1, 2, 2, 1, 1, 2, 2, 3, 3, 4, 4, 3, 3, 4, 4]);
  const big = new Int32Array(10 * 6);
  for (let i = 0; i < big.length; i++) big[i] = (i % 7) * 10000;
  const small = resampleLabelsNearest(big, 10, 6, 3, 2);
  const allowed = new Set(big);
  assert.equal(small.length, 6);
  for (const v of small) assert.ok(allowed.has(v));
  // pixel-centre mapping: 3 -> 1 picks the middle pixel
  assert.deepEqual([...resampleLabelsNearest(Int32Array.from([5, 6, 7]), 3, 1, 1, 1)], [6]);
  assert.throws(() => resampleLabelsNearest(l, 2, 2, 0, 2), RangeError);
});
