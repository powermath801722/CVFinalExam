// Example 01 — dependency-free SVG histogram with Freedman–Diaconis bins (Juno). ES module; pure binning + safe DOM rendering.
// Sources: [E] Freedman & Diaconis 1981 https://doi.org/10.1007/BF01025868 ; [D] MDN createElementNS
// https://developer.mozilla.org/en-US/docs/Web/API/Document/createElementNS ; [D] MDN SVG <title> https://developer.mozilla.org/en-US/docs/Web/SVG/Element/title
// Test: node --test knowledge/frontend-engineer/examples/01-svg-histogram.test.mjs
const SVG_NS = 'http://www.w3.org/2000/svg';

/** Linear-interpolation quantile ("type 7") of an ascending-sorted array. */
export function quantileSorted(s, p) {
  if (!s.length) return NaN;
  const pos = (s.length - 1) * p, lo = Math.floor(pos), hi = Math.ceil(pos);
  return s[lo] + (s[hi] - s[lo]) * (pos - lo);
}

/** Freedman–Diaconis binning. Returns { edges (k+1), counts (k), width, k, rule, n }. Non-finite values are dropped (counted in `dropped`). */
export function fdBins(values, { maxBins = 200 } = {}) {
  const v = Array.from(values).filter(Number.isFinite).sort((a, b) => a - b);
  const dropped = values.length - v.length, n = v.length;
  if (n === 0) return { edges: [], counts: [], width: NaN, k: 0, rule: 'empty', n, dropped };
  const min = v[0], max = v[n - 1];
  if (n === 1 || min === max) return { edges: [min - 0.5, max + 0.5], counts: [n], width: 1, k: 1, rule: 'single', n, dropped };
  const iqr = quantileSorted(v, 0.75) - quantileSorted(v, 0.25);
  let rule = 'freedman-diaconis', k;
  if (iqr > 0) k = Math.ceil((max - min) / (2 * iqr * Math.cbrt(1 / n)));
  else { rule = 'sturges (IQR = 0)'; k = Math.ceil(Math.log2(n)) + 1; }
  if (k > maxBins) { k = maxBins; rule += ` (capped at ${maxBins})`; }
  k = Math.max(1, k);
  const width = (max - min) / k;
  const edges = Array.from({ length: k + 1 }, (_, i) => min + i * width); edges[k] = max;
  const counts = new Array(k).fill(0);
  for (const x of v) counts[Math.min(k - 1, Math.floor((x - min) / width))]++;   // last bin closed on the right
  return { edges, counts, width, k, rule, n, dropped };
}

/** Render to an <svg> element using DOM APIs only (no innerHTML). `doc` = document (or a test double). */
export function renderHistogramSVG(doc, bins, { width = 480, height = 240, xLabel = 'Value', title = 'Histogram' } = {}) {
  const m = { l: 48, r: 12, t: 12, b: 40 }, W = width - m.l - m.r, H = height - m.t - m.b;
  const el = (tag, attrs = {}, text) => { const e = doc.createElementNS(SVG_NS, tag);
    for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v)); if (text != null) e.textContent = String(text); return e; };
  const svg = el('svg', { viewBox: `0 0 ${width} ${height}`, role: 'img', 'aria-labelledby': 'hist-title hist-desc', class: 'chart' });
  svg.appendChild(el('title', { id: 'hist-title' }, title));
  svg.appendChild(el('desc', { id: 'hist-desc' },
    `${bins.n} values in ${bins.k} bins of width ${fmt(bins.width)} (${bins.rule})` + (bins.dropped ? `; ${bins.dropped} non-finite values excluded` : '')));
  const maxC = Math.max(1, ...bins.counts);
  const x0 = bins.edges[0], x1 = bins.edges[bins.k] ?? x0 + 1, sx = (x) => m.l + ((x - x0) / (x1 - x0 || 1)) * W, sy = (c) => m.t + H - (c / maxC) * H;
  const g = el('g', { class: 'bars' });
  bins.counts.forEach((c, i) => {
    const r = el('rect', { x: sx(bins.edges[i]).toFixed(2), y: sy(c).toFixed(2), width: Math.max(0, sx(bins.edges[i + 1]) - sx(bins.edges[i]) - 1).toFixed(2),
      height: (m.t + H - sy(c)).toFixed(2), fill: 'var(--accent, #0058b0)' });
    r.appendChild(el('title', {}, `${fmt(bins.edges[i])} – ${fmt(bins.edges[i + 1])}: ${c}`));     // native tooltip, text only
    g.appendChild(r);
  });
  svg.appendChild(g);
  // axes: y starts at zero (honest bars)
  svg.appendChild(el('line', { x1: m.l, y1: m.t + H, x2: m.l + W, y2: m.t + H, stroke: 'currentColor' }));
  svg.appendChild(el('line', { x1: m.l, y1: m.t, x2: m.l, y2: m.t + H, stroke: 'currentColor' }));
  svg.appendChild(el('text', { x: m.l - 6, y: m.t + H, 'text-anchor': 'end', 'font-size': 11 }, '0'));
  svg.appendChild(el('text', { x: m.l - 6, y: m.t + 10, 'text-anchor': 'end', 'font-size': 11 }, maxC));
  svg.appendChild(el('text', { x: m.l, y: height - 22, 'font-size': 11 }, fmt(x0)));
  svg.appendChild(el('text', { x: m.l + W, y: height - 22, 'text-anchor': 'end', 'font-size': 11 }, fmt(x1)));
  svg.appendChild(el('text', { x: m.l + W / 2, y: height - 6, 'text-anchor': 'middle', 'font-size': 12 }, xLabel));
  svg.appendChild(el('text', { x: 12, y: m.t + H / 2, transform: `rotate(-90 12 ${m.t + H / 2})`, 'text-anchor': 'middle', 'font-size': 12 }, 'Count'));
  return svg;
}
const fmt = (x) => Number.isFinite(x) ? (Math.abs(x) >= 1000 || Number.isInteger(x) ? String(Math.round(x * 100) / 100) : x.toPrecision(3)) : '–';
