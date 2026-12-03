// node --test tests/provenance.test.mjs — pure parts of js/provenance.js and js/labels.js (Node 22).
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import zlib from 'node:zlib';
import { canonicalJSON, sha256Hex, configHash, MAX_CANONICAL_DEPTH } from '../js/provenance.js';
import { labelsToRGBA, rgbaToLabels, resampleLabelsNearest, isGreyRGBA, detectLabelMode, MAX_LABEL_ID, pngBytesToLabels, parsePng } from '../js/labels.js';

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

// ---------------------------------------------------------------------------------------------------------------
// N7 — canonicalJSON edge cases (Probe review)
test('canonicalJSON rejects non-plain objects instead of hashing them as {}', () => {
  class Foo { constructor() { this.a = 1; } }
  for (const [name, v] of [['Map', new Map([['a', 1]])], ['Set', new Set([1])], ['Blob', new Blob(['x'])], ['Number wrapper', new Number(1)],
    ['String wrapper', new String('s')], ['Boolean wrapper', new Boolean(true)], ['RegExp', /x/], ['Error', new Error('e')],
    ['ArrayBuffer', new ArrayBuffer(4)], ['DataView', new DataView(new ArrayBuffer(4))], ['class instance', new Foo()], ['WeakMap', new WeakMap()]]) {
    assert.throws(() => canonicalJSON(v), TypeError, `top-level ${name}`);
    assert.throws(() => canonicalJSON({ nested: [v] }), TypeError, `nested ${name}`);
  }
  assert.throws(() => canonicalJSON({ m: new Map() }), /Map/);
  // still fine: null-prototype objects, Date (toJSON), typed arrays, plain nesting
  assert.equal(canonicalJSON(Object.assign(Object.create(null), { b: 1, a: 2 })), '{"a":2,"b":1}');
  assert.equal(canonicalJSON({ d: new Date(NaN) }), '{"d":null}');
  assert.equal(canonicalJSON({ f: new Float32Array([0.5]) }), '{"f":[0.5]}');
  assert.equal(canonicalJSON({ toJSON() { return { z: 1 }; } }), '{"z":1}'); // an explicit toJSON defines the canonical form
});

test('canonicalJSON: sparse arrays serialise like JSON.stringify (holes → null)', () => {
  // eslint-disable-next-line no-sparse-arrays
  assert.equal(canonicalJSON([, 1, , ]), JSON.stringify([, 1, , ]));
  assert.equal(canonicalJSON([, 1]), '[null,1]');
  assert.equal(canonicalJSON({ a: new Array(3) }), '{"a":[null,null,null]}');
  assert.equal(JSON.parse(canonicalJSON([, 'x'])).length, 2);
});

test('canonicalJSON: excessive nesting → clean RangeError (not a stack overflow); limit depth is accepted', () => {
  const nest = n => { let o = {}; for (let i = 0; i < n - 1; i++) o = { a: o }; return o; };
  assert.throws(() => canonicalJSON(nest(20000)), err => err instanceof RangeError && /deeper than/.test(err.message));
  assert.throws(() => canonicalJSON(nest(MAX_CANONICAL_DEPTH + 1)), RangeError);
  assert.doesNotThrow(() => canonicalJSON(nest(MAX_CANONICAL_DEPTH)));
  let arr = []; for (let i = 0; i < 20000; i++) arr = [arr];
  assert.throws(() => canonicalJSON(arr), RangeError);
});

// ---------------------------------------------------------------------------------------------------------------
// B1 — PNG label decoding (crafted PNGs, Node zlib; the decoder itself uses DecompressionStream)
const SIG = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const chunk = (type, data) => {
  const t = Buffer.from(type), len = Buffer.alloc(4), c = Buffer.alloc(4);
  len.writeUInt32BE(data.length); c.writeUInt32BE(zlib.crc32(Buffer.concat([t, data])) >>> 0);
  return Buffer.concat([len, t, data, c]);
};
const ihdrOf = (w, h, bitDepth, colorType, interlace = 0) => { const b = Buffer.alloc(13); b.writeUInt32BE(w, 0); b.writeUInt32BE(h, 4); b[8] = bitDepth; b[9] = colorType; b[12] = interlace; return b; };
const assemble = ({ w, h, bitDepth, colorType, interlace = 0, rawFiltered, plte, extra = [], idatSplit = 1, omitIend = false }) => {
  const z = zlib.deflateSync(rawFiltered);
  const parts = []; const step = Math.ceil(z.length / idatSplit);
  for (let i = 0; i < z.length; i += step) parts.push(chunk('IDAT', z.subarray(i, i + step)));
  return new Uint8Array(Buffer.concat([SIG, chunk('IHDR', ihdrOf(w, h, bitDepth, colorType, interlace)), ...extra, ...(plte ? [chunk('PLTE', Buffer.from(plte))] : []),
    ...parts, ...(omitIend ? [] : [chunk('IEND', Buffer.alloc(0))])]));
};
const png = ({ rows, ...o }) => assemble({ ...o, rawFiltered: Buffer.concat(rows.map(r => Buffer.concat([Buffer.from([0]), Buffer.from(r)]))) });
const labelsOf = async (bytes, opts) => (await pngBytesToLabels(bytes, opts));
const arr = x => [...x.labels];

test('PNG 16-bit grey: full 16-bit ids, labels differing only in the low byte stay distinct', async () => {
  const d = await labelsOf(png({ w: 5, h: 1, bitDepth: 16, colorType: 0, rows: [[0, 0, 0, 1, 0x01, 0x00, 0x01, 0x01, 0xFF, 0xFF]] }));
  assert.deepEqual(arr(d), [0, 1, 256, 257, 65535]); assert.equal(d.mode, 'grey'); assert.deepEqual(d.ids, [1, 256, 257, 65535]);
  assert.equal(d.bitDepth, 16); assert.equal(d.colorType, 0);
});

test('PNG grey 1/2/4/8-bit: 8-bit raw, <8-bit scaled per PNG spec', async () => {
  assert.deepEqual(arr(await labelsOf(png({ w: 8, h: 1, bitDepth: 1, colorType: 0, rows: [[0b01011010]] }))), [0, 255, 0, 255, 255, 0, 255, 0]);
  assert.deepEqual(arr(await labelsOf(png({ w: 4, h: 1, bitDepth: 2, colorType: 0, rows: [[0b00011011]] }))), [0, 85, 170, 255]);
  assert.deepEqual(arr(await labelsOf(png({ w: 3, h: 1, bitDepth: 4, colorType: 0, rows: [[0x01, 0xF0]] }))), [0, 17, 255]);
  assert.deepEqual(arr(await labelsOf(png({ w: 4, h: 1, bitDepth: 8, colorType: 0, rows: [[0, 1, 2, 255]] }))), [0, 1, 2, 255]);
  // row padding: 3 px at 1 bit/pixel occupies 1 byte per row
  assert.deepEqual(arr(await labelsOf(png({ w: 3, h: 2, bitDepth: 1, colorType: 0, rows: [[0b10100000], [0b01000000]] }))), [255, 0, 255, 0, 255, 0]);
});

test('PNG indexed: id = palette INDEX (any depth), not the palette colour; out-of-range index rejected', async () => {
  const plte = [0, 0, 0, 255, 0, 0, 0, 255, 0, 0, 0, 255];
  const d = await labelsOf(png({ w: 4, h: 1, bitDepth: 8, colorType: 3, rows: [[0, 1, 2, 3]], plte }));
  assert.deepEqual(arr(d), [0, 1, 2, 3]); assert.equal(d.mode, 'grey');
  // a grey palette whose colours differ from the indices must still give the indices
  assert.deepEqual(arr(await labelsOf(png({ w: 4, h: 1, bitDepth: 8, colorType: 3, rows: [[0, 1, 2, 3]], plte: [0, 0, 0, 100, 100, 100, 200, 200, 200, 250, 250, 250] }))), [0, 1, 2, 3]);
  // 4-bit indices are raw (not scaled)
  const pal16 = Array.from({ length: 16 * 3 }, (_, i) => i * 5);
  assert.deepEqual(arr(await labelsOf(png({ w: 4, h: 1, bitDepth: 4, colorType: 3, rows: [[0x0F, 0x37]], plte: pal16 }))), [0, 15, 3, 7]);
  await assert.rejects(() => labelsOf(png({ w: 2, h: 1, bitDepth: 8, colorType: 3, rows: [[0, 5]], plte: [0, 0, 0, 1, 1, 1] })), { name: 'InvalidPngError' });
  await assert.rejects(() => labelsOf(png({ w: 1, h: 1, bitDepth: 8, colorType: 3, rows: [[0]] })), { name: 'InvalidPngError' }); // no PLTE
});

test('PNG RGBA 8-bit: A=255 decodes (our encoding), A=0 is background, alpha 1..254 rejected with UnsupportedPngError', async () => {
  const ok = await labelsOf(png({ w: 4, h: 1, bitDepth: 8, colorType: 6, rows: [[1, 2, 3, 255, 9, 9, 9, 0, 7, 0, 0, 255, 0, 0, 0, 255]] }));
  assert.deepEqual(arr(ok), [1 | (2 << 8) | (3 << 16), 0, 7, 0]); assert.equal(ok.mode, 'rgb24');
  const grey = await labelsOf(png({ w: 3, h: 1, bitDepth: 8, colorType: 6, rows: [[0, 0, 0, 255, 5, 5, 5, 255, 255, 255, 255, 255]] }));
  assert.equal(grey.mode, 'grey'); assert.deepEqual(arr(grey), [0, 5, 255]);
  for (const a of [1, 2, 127, 128, 254]) {
    await assert.rejects(() => labelsOf(png({ w: 2, h: 1, bitDepth: 8, colorType: 6, rows: [[1, 0, 0, 255, 2, 0, 0, a]] })), err => err.name === 'UnsupportedPngError' && /partial alpha/.test(err.message), `alpha ${a}`);
  }
});

test('PNG grey+alpha: alpha 0 → background, full alpha → grey id (8 and 16 bit), partial alpha rejected', async () => {
  assert.deepEqual(arr(await labelsOf(png({ w: 3, h: 1, bitDepth: 8, colorType: 4, rows: [[10, 255, 20, 0, 30, 255]] }))), [10, 0, 30]);
  assert.deepEqual(arr(await labelsOf(png({ w: 2, h: 1, bitDepth: 16, colorType: 4, rows: [[0x01, 0x02, 0xFF, 0xFF, 0x09, 0x09, 0x00, 0x00]] }))), [0x0102, 0]);
  await assert.rejects(() => labelsOf(png({ w: 2, h: 1, bitDepth: 8, colorType: 4, rows: [[10, 128, 20, 255]] })), { name: 'UnsupportedPngError' });
  await assert.rejects(() => labelsOf(png({ w: 1, h: 1, bitDepth: 16, colorType: 4, rows: [[0, 5, 0xFF, 0xFE]] })), { name: 'UnsupportedPngError' });
});

test('PNG RGB: 8-bit auto (grey mask vs 24-bit ids); 16-bit RGB/RGBA rejected; forced modes', async () => {
  const rgb = await labelsOf(png({ w: 3, h: 1, bitDepth: 8, colorType: 2, rows: [[1, 0, 0, 0, 1, 0, 0, 0, 1]] }));
  assert.deepEqual(arr(rgb), [1, 256, 65536]); assert.equal(rgb.mode, 'rgb24');
  const g = await labelsOf(png({ w: 2, h: 1, bitDepth: 8, colorType: 2, rows: [[0, 0, 0, 200, 200, 200]] }));
  assert.equal(g.mode, 'grey'); assert.deepEqual(arr(g), [0, 200]);
  assert.deepEqual(arr(await labelsOf(png({ w: 2, h: 1, bitDepth: 8, colorType: 2, rows: [[0, 0, 0, 200, 200, 200]] }), { mode: 'rgb24' })), [0, 200 * 65793]);
  await assert.rejects(() => labelsOf(png({ w: 1, h: 1, bitDepth: 16, colorType: 2, rows: [[0, 1, 0, 2, 0, 3]] })), { name: 'UnsupportedPngError' });
  await assert.rejects(() => labelsOf(png({ w: 1, h: 1, bitDepth: 16, colorType: 6, rows: [[0, 1, 0, 2, 0, 3, 255, 255]] })), { name: 'UnsupportedPngError' });
  await assert.rejects(() => labelsOf(png({ w: 1, h: 1, bitDepth: 8, colorType: 0, rows: [[3]] }), { mode: 'rgb24' }), TypeError);
  await assert.rejects(() => labelsOf(png({ w: 1, h: 1, bitDepth: 8, colorType: 0, rows: [[3]] }), { mode: 'nope' }), TypeError);
});

test('PNG scanline filters 0-4 (Sub, Up, Average, Paeth) reconstruct exactly; multiple IDAT chunks; colour-management chunks ignored', async () => {
  const w = 17, h = 9, bpp = 2; // 16-bit grey
  let seed = 12345; const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) >>> 8;
  const rows = Array.from({ length: h }, () => Array.from({ length: w * 2 }, () => rnd() & 255));
  const paeth = (a, b, c) => { const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c); return pa <= pb && pa <= pc ? a : pb <= pc ? b : c; };
  const filtered = rows.map((row, y) => {
    const ft = y % 5, prev = y ? rows[y - 1] : new Array(row.length).fill(0);
    const out = row.map((v, i) => {
      const a = i >= bpp ? row[i - bpp] : 0, b = prev[i], c = i >= bpp ? prev[i - bpp] : 0;
      const pred = ft === 0 ? 0 : ft === 1 ? a : ft === 2 ? b : ft === 3 ? (a + b) >> 1 : paeth(a, b, c);
      return (v - pred) & 255;
    });
    return Buffer.concat([Buffer.from([ft]), Buffer.from(out)]);
  });
  const bytes = assemble({ w, h, bitDepth: 16, colorType: 0, rawFiltered: Buffer.concat(filtered), idatSplit: 4,
    extra: [chunk('gAMA', Buffer.from([0, 0, 0x4e, 0x20])), chunk('sRGB', Buffer.from([0])), chunk('tRNS', Buffer.from([0, 7]))] });
  const d = await labelsOf(bytes);
  const want = rows.flatMap(r => Array.from({ length: w }, (_, i) => (r[2 * i] << 8) | r[2 * i + 1]));
  assert.deepEqual(arr(d), want);
  assert.equal(parsePng(bytes).idat.length, 4);
});

test('PNG Adam7 interlaced decodes to the same ids as the non-interlaced image (8-bit and 16-bit grey, 3-bit-free sizes incl. 1x1 and 2x2)', async () => {
  const PASSES = [[0, 0, 8, 8], [4, 0, 8, 8], [0, 4, 4, 8], [2, 0, 4, 4], [0, 2, 2, 4], [1, 0, 2, 2], [0, 1, 1, 2]];
  const interlace = (w, h, depthBytes, get) => {
    const out = [];
    for (const [x0, y0, dx, dy] of PASSES) {
      const pw = Math.ceil((w - x0) / dx), ph = Math.ceil((h - y0) / dy);
      if (pw <= 0 || ph <= 0) continue;
      for (let j = 0; j < ph; j++) {
        out.push(0);
        for (let i = 0; i < pw; i++) { const v = get(x0 + i * dx, y0 + j * dy); if (depthBytes === 2) out.push(v >> 8, v & 255); else out.push(v); }
      }
    }
    return Buffer.from(out);
  };
  for (const [w, h] of [[13, 11], [1, 1], [2, 2], [8, 8], [5, 3]]) {
    for (const depthBytes of [1, 2]) {
      const val = (x, y) => (depthBytes === 2 ? (x * 4099 + y * 257 + 1) & 0xFFFF : (x * 31 + y * 7 + 1) & 255);
      const d = await labelsOf(assemble({ w, h, bitDepth: depthBytes * 8, colorType: 0, interlace: 1, rawFiltered: interlace(w, h, depthBytes, val) }));
      const want = []; for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) want.push(val(x, y));
      assert.deepEqual(arr(d), want, `${w}x${h} ${depthBytes * 8}-bit`); assert.equal(d.interlaced, true);
    }
  }
});

test('PNG corruption: bad signature, CRC, truncation, missing IEND/IDAT, wrong data length, IHDR order, decompression bomb, huge dimensions', async () => {
  const good = png({ w: 4, h: 1, bitDepth: 8, colorType: 0, rows: [[0, 1, 2, 3]] });
  await assert.rejects(() => pngBytesToLabels(new Uint8Array(0)), { name: 'InvalidPngError' });
  await assert.rejects(() => pngBytesToLabels(new TextEncoder().encode('not a png at all')), { name: 'InvalidPngError' });
  const badCrc = good.slice(); badCrc[badCrc.length - 20] ^= 1; // inside IDAT payload/crc region
  await assert.rejects(() => pngBytesToLabels(badCrc), err => err.name === 'InvalidPngError');
  const ihdrCrc = good.slice(); ihdrCrc[20] ^= 1; // IHDR height byte → CRC mismatch
  await assert.rejects(() => pngBytesToLabels(ihdrCrc), /CRC/);
  await assert.rejects(() => pngBytesToLabels(good.slice(0, good.length - 7)), { name: 'InvalidPngError' });
  await assert.rejects(() => pngBytesToLabels(assemble({ w: 4, h: 1, bitDepth: 8, colorType: 0, rawFiltered: Buffer.from([0, 0, 1, 2, 3]), omitIend: true })), /IEND/);
  // data shorter / longer than IHDR implies
  await assert.rejects(() => pngBytesToLabels(assemble({ w: 4, h: 2, bitDepth: 8, colorType: 0, rawFiltered: Buffer.from([0, 0, 1, 2, 3]) })), /shorter/);
  await assert.rejects(() => pngBytesToLabels(assemble({ w: 4, h: 1, bitDepth: 8, colorType: 0, rawFiltered: Buffer.alloc(5000, 0) })), /longer/);
  // decompression bomb: tiny file inflating to 50 MB for a 4x1 image is refused without allocating it
  await assert.rejects(() => pngBytesToLabels(assemble({ w: 4, h: 1, bitDepth: 8, colorType: 0, rawFiltered: Buffer.alloc(50 * 1024 * 1024, 0) })), /longer/);
  // filter byte out of range
  await assert.rejects(() => pngBytesToLabels(assemble({ w: 2, h: 1, bitDepth: 8, colorType: 0, rawFiltered: Buffer.from([9, 1, 2]) })), /filter type 9/);
  // invalid colour type / depth combination, oversize dimensions
  await assert.rejects(() => pngBytesToLabels(assemble({ w: 1, h: 1, bitDepth: 8, colorType: 1, rawFiltered: Buffer.from([0, 0]) })), { name: 'InvalidPngError' });
  await assert.rejects(() => pngBytesToLabels(assemble({ w: 1, h: 1, bitDepth: 4, colorType: 2, rawFiltered: Buffer.from([0, 0]) })), { name: 'InvalidPngError' });
  const huge = new Uint8Array(Buffer.concat([SIG, chunk('IHDR', ihdrOf(65536, 65536, 8, 0)), chunk('IDAT', zlib.deflateSync(Buffer.from([0]))), chunk('IEND', Buffer.alloc(0))]));
  await assert.rejects(() => pngBytesToLabels(huge), { name: 'UnsupportedPngError' });
  // first chunk must be IHDR
  const noIhdr = new Uint8Array(Buffer.concat([SIG, chunk('IDAT', zlib.deflateSync(Buffer.from([0, 0]))), chunk('IEND', Buffer.alloc(0))]));
  await assert.rejects(() => pngBytesToLabels(noIhdr), /IHDR/);
});
