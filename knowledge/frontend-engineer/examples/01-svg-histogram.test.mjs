// Node test for 01-svg-histogram.mjs. Run: node --test knowledge/frontend-engineer/examples/01-svg-histogram.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fdBins, quantileSorted, renderHistogramSVG } from './01-svg-histogram.mjs';
import { fakeDocument } from './_fake-dom.mjs';

// deterministic pseudo-random normal sample (mulberry32 + Box–Muller) — synthetic data, labelled as such
function normals(n, seed = 42, mu = 100, sd = 15) {
  let a = seed >>> 0; const rnd = () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  return Array.from({ length: n }, () => mu + sd * Math.sqrt(-2 * Math.log(1 - rnd())) * Math.cos(2 * Math.PI * rnd()));
}

test('type-7 quantiles match hand values', () => {
  assert.equal(quantileSorted([1, 2, 3, 4], 0.25), 1.75);
  assert.equal(quantileSorted([1, 2, 3, 4], 0.75), 3.25);
  assert.equal(quantileSorted([5], 0.5), 5);
});

test('FD bin count matches the formula on a hand example', () => {
  const v = [1, 2, 3, 4, 5, 6, 7, 8];                 // IQR = 6.25 - 2.75 = 3.5, n = 8 → h = 2*3.5/2 = 3.5, k = ceil(7/3.5) = 2
  const b = fdBins(v);
  assert.equal(b.rule, 'freedman-diaconis'); assert.equal(b.k, 2); assert.deepEqual(b.counts, [4, 4]);
});

test('counts sum to n, max lands in last bin, NaN dropped', () => {
  const v = [...normals(1000), NaN, Infinity];
  const b = fdBins(v);
  assert.equal(b.counts.reduce((s, c) => s + c, 0), 1000);
  assert.equal(b.dropped, 2);
  assert.ok(b.counts.at(-1) >= 1, 'max value counted');
  assert.ok(b.k >= 10 && b.k <= 40, `reasonable k for n=1000 normal: ${b.k}`);
});

test('edge cases: IQR=0 → Sturges, constant → single, empty, outlier cap', () => {
  assert.match(fdBins([1, 1, 1, 1, 1, 1, 1, 50]).rule, /sturges/);
  assert.equal(fdBins([3, 3, 3]).k, 1);
  assert.equal(fdBins([]).k, 0);
  const capped = fdBins([...normals(100), 1e9]);
  assert.equal(capped.k, 200); assert.match(capped.rule, /capped/);
});

test('SVG render: one rect per bin, accessible title/desc, y axis from 0, labels escaped', () => {
  const b = fdBins(normals(500));
  const svg = renderHistogramSVG(fakeDocument, b, { xLabel: 'Area (px²) <img src=x onerror=alert(1)>', title: 'Nucleus area' });
  assert.equal(svg.querySelectorAll('rect').length, b.k);
  assert.equal(svg.getAttribute('role'), 'img');
  assert.match(svg.querySelectorAll('desc')[0].textContent, /500 values in \d+ bins/);
  const xml = svg.outerHTML;
  assert.ok(!xml.includes('<img'), 'user text is escaped, never parsed as markup');
  assert.ok(xml.includes('&lt;img src=x onerror=alert(1)&gt;'));
  console.log(`k=${b.k} width=${b.width.toFixed(3)} rule=${b.rule}; serialised SVG ${xml.length} bytes`);
});
// Verified: ran `node --test` with node v22.23.5 on 2026-12-03 → 5 pass, 0 fail;
//   diagnostic: "k=17 width=5.277 rule=freedman-diaconis; serialised SVG 2941 bytes" (n=500 synthetic normal, seed 42).
//   Also rendered with the REAL document in Chromium (Playwright, scratch script): 11 <rect> in the SVG namespace, first bar
//   37.18 px wide, an x-label containing "<b>x</b>" produced 0 <b> elements (text only).
