// js/ui/charts.js — dependency-free SVG charts (docs/ux-flows.md §9.4, §10; scientific-visualization skill).
// histogram(): Freedman–Diaconis bins via stats.fdBins, y axis starts at 0, x axis `{feature} ({unit})`.
// superPlot(): faint jittered objects + large replicate summaries, per-replicate colour AND marker shape, group mean ± labelled
//              error bar of replicate summaries. Both return a <figure class="chart"> with title/desc, caption (n, error-bar meaning)
//              and a data-table alternative. Pure DOM (createElementNS + textContent).
import { svg, h, fmt, uid } from './dom.js';
import { fdBins, mean, sd, tinv, mulberry32, describe } from '../stats.js';

const W = 640, H = 340, M = { l: 64, r: 16, t: 14, b: 56 };

function niceTicks(lo, hi, n = 5) {
  if (!(hi > lo)) { hi = lo + 1; }
  const raw = (hi - lo) / n, p = 10 ** Math.floor(Math.log10(raw)), f = raw / p;
  const step = (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * p;
  const start = Math.floor(lo / step) * step, ticks = [];
  for (let v = start; v <= hi + step * 0.5; v += step) ticks.push(Number(v.toPrecision(12)));
  // the axis must extend to a labelled "nice" value at or above the data maximum (bars never overrun the top tick)
  while (ticks[ticks.length - 1] < hi - 1e-9) ticks.push(Number((ticks[ticks.length - 1] + step).toPrecision(12)));
  return ticks;
}
const tickFmt = v => (Math.abs(v) >= 1000 ? fmt.int(v) : Number(v.toPrecision(4)).toString());

function dataTable(caption, header, rows) {
  const t = h('table', { class: 'table table--compact' },
    h('caption', { text: caption }),
    h('thead', null, h('tr', null, header.map(x => h('th', { scope: 'col', class: x.num ? 'num' : null, text: x.label })))),
    h('tbody', null, rows.map(r => h('tr', null, r.map((c, i) => h(i === 0 && header[0].row ? 'th' : 'td', { scope: i === 0 && header[0].row ? 'row' : null, class: header[i].num ? 'num' : null, text: c }))))));
  return h('details', { class: 'disclosure chart__table' }, h('summary', { text: 'Show data table' }), h('div', { class: 'disclosure__body' }, h('div', { class: 'table-wrap', tabindex: 0, 'aria-label': `${caption} (scrollable)` }, t)));
}

function frame({ title, subtitle, desc }) {
  const tid = uid('ct'), did = uid('cd');
  const root = svg('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-labelledby': `${tid} ${did}`, preserveAspectRatio: 'xMidYMid meet' },
    svg('title', { id: tid }, title), svg('desc', { id: did }, desc));
  return { root, tid };
}

/** values: number[] (finite); opts: { title, feature, unit, groupLabel, nReplicates } */
export function histogram(values, { title, feature, unit, subtitle, nReplicates } = {}) {
  const v = (values || []).filter(Number.isFinite);
  const fig = h('figure', { class: 'chart' });
  const ttl = title || `Distribution of ${feature}`;
  fig.append(h('h3', { class: 'chart__title', text: ttl }));
  if (subtitle) fig.append(h('p', { class: 'chart__subtitle', text: subtitle }));
  if (!v.length) { fig.append(h('p', { class: 'text-secondary', text: 'No measurable values to plot.' })); return fig; }
  const { width, edges } = fdBins(v);
  const lo = edges[0], hi = edges[edges.length - 1];
  const counts = new Array(edges.length - 1).fill(0);
  for (const x of v) { let k = Math.floor((x - lo) / (width || 1)); if (k >= counts.length) k = counts.length - 1; if (k < 0) k = 0; counts[k]++; }
  const ymax = Math.max(...counts);
  const xs = x => M.l + ((x - lo) / ((hi - lo) || 1)) * (W - M.l - M.r);
  const yT = niceTicks(0, ymax, 5), ytop = yT[yT.length - 1];
  const ys = y => H - M.b - (y / (ytop || 1)) * (H - M.t - M.b);
  const xAxisLabel = `${feature} (${unit})`;
  const { root } = frame({ title: ttl, desc: `Histogram of ${feature} (${unit}): ${v.length} objects in ${counts.length} bins of width ${tickFmt(width)} ${unit} (Freedman–Diaconis). Tallest bin holds ${ymax} objects. Value range ${tickFmt(lo)} to ${tickFmt(hi)} ${unit}.` });
  const g = svg('g');
  for (const t of yT) g.append(svg('line', { class: 'chart__gridline', x1: M.l, x2: W - M.r, y1: ys(t), y2: ys(t) }), svg('text', { x: M.l - 8, y: ys(t) + 4, 'text-anchor': 'end' }, fmt.int(t)));
  counts.forEach((c, i) => {
    if (!c) return;
    g.append(svg('rect', { class: 'chart__bar', x: xs(edges[i]), y: ys(c), width: Math.max(1, xs(edges[i + 1]) - xs(edges[i]) - 1), height: ys(0) - ys(c) }));
  });
  g.append(svg('line', { class: 'chart__axis-line', x1: M.l, x2: W - M.r, y1: ys(0), y2: ys(0) }), svg('line', { class: 'chart__axis-line', x1: M.l, x2: M.l, y1: M.t, y2: ys(0) }));
  for (const t of niceTicks(lo, hi, 6).filter(t => t >= lo - 1e-9 && t <= hi + 1e-9)) {
    g.append(svg('line', { class: 'chart__tick', x1: xs(t), x2: xs(t), y1: ys(0), y2: ys(0) + 5 }), svg('text', { x: xs(t), y: ys(0) + 19, 'text-anchor': 'middle' }, tickFmt(t)));
  }
  g.append(svg('text', { class: 'chart__axis-label', x: (M.l + W - M.r) / 2, y: H - 10, 'text-anchor': 'middle' }, xAxisLabel));
  g.append(svg('text', { class: 'chart__axis-label', transform: `translate(16 ${(M.t + ys(0)) / 2}) rotate(-90)`, 'text-anchor': 'middle' }, 'Objects (count)'));
  root.append(g);
  fig.append(h('div', { class: 'chart__scroll' }, root));
  fig.append(h('p', { class: 'chart__caption', text: `n = ${fmt.int(v.length)} objects${nReplicates ? ` pooled from ${nReplicates} replicate${nReplicates === 1 ? '' : 's'}` : ''}; bin width ${tickFmt(width)} ${unit} (Freedman–Diaconis). The y axis starts at 0. A histogram of pooled objects does not show replicate structure.` }));
  fig.append(dataTable(`Histogram bins of ${feature}`, [{ label: `Bin start (${unit})`, num: true }, { label: `Bin end (${unit})`, num: true }, { label: 'Objects (count)', num: true }],
    counts.map((c, i) => [tickFmt(edges[i]), tickFmt(edges[i + 1]), String(c)])));
  return fig;
}

const SHAPES = ['circle', 'square', 'triangle', 'diamond', 'cross', 'hexagon', 'star', 'plus'];
function marker(shape, cx, cy, r, attrs) {
  switch (shape) {
    case 'square': return svg('rect', { ...attrs, x: cx - r, y: cy - r, width: 2 * r, height: 2 * r });
    case 'triangle': return svg('polygon', { ...attrs, points: `${cx},${cy - r * 1.15} ${cx + r * 1.1},${cy + r * 0.9} ${cx - r * 1.1},${cy + r * 0.9}` });
    case 'diamond': return svg('polygon', { ...attrs, points: `${cx},${cy - r * 1.25} ${cx + r * 1.25},${cy} ${cx},${cy + r * 1.25} ${cx - r * 1.25},${cy}` });
    case 'cross': return svg('polygon', { ...attrs, points: `${cx - r},${cy - r * 0.4} ${cx - r * 0.4},${cy - r * 0.4} ${cx - r * 0.4},${cy - r} ${cx + r * 0.4},${cy - r} ${cx + r * 0.4},${cy - r * 0.4} ${cx + r},${cy - r * 0.4} ${cx + r},${cy + r * 0.4} ${cx + r * 0.4},${cy + r * 0.4} ${cx + r * 0.4},${cy + r} ${cx - r * 0.4},${cy + r} ${cx - r * 0.4},${cy + r * 0.4} ${cx - r},${cy + r * 0.4}` });
    case 'hexagon': return svg('polygon', { ...attrs, points: [0, 1, 2, 3, 4, 5].map(k => `${cx + r * 1.1 * Math.cos(k * Math.PI / 3)},${cy + r * 1.1 * Math.sin(k * Math.PI / 3)}`).join(' ') });
    case 'star': return svg('polygon', { ...attrs, points: Array.from({ length: 10 }, (_, k) => { const rr = k % 2 ? r * 0.5 : r * 1.3; const a = -Math.PI / 2 + k * Math.PI / 5; return `${cx + rr * Math.cos(a)},${cy + rr * Math.sin(a)}`; }).join(' ') });
    case 'plus': return svg('polygon', { ...attrs, points: `${cx - r * 1.2},${cy - r * 0.25} ${cx - r * 0.25},${cy - r * 0.25} ${cx - r * 0.25},${cy - r * 1.2} ${cx + r * 0.25},${cy - r * 1.2} ${cx + r * 0.25},${cy - r * 0.25} ${cx + r * 1.2},${cy - r * 0.25} ${cx + r * 1.2},${cy + r * 0.25} ${cx + r * 0.25},${cy + r * 0.25} ${cx + r * 0.25},${cy + r * 1.2} ${cx - r * 0.25},${cy + r * 1.2} ${cx - r * 0.25},${cy + r * 0.25} ${cx - r * 1.2},${cy + r * 0.25}` });
    default: return svg('circle', { ...attrs, cx, cy, r });
  }
}
export const replicateStyle = i => ({ cls: `rep-${(i % 8) + 1}`, shape: SHAPES[i % SHAPES.length] });

/**
 * superPlot({ groups: [{ name, replicates: [{ id, value, objects: number[] }] }], feature, unit, summary: 'median'|'mean' })
 * Error bars: 95 % CI of the mean of replicate summaries (t-based, n−1 df); undefined for n < 2 (descriptive only).
 */
export function superPlot({ groups, feature, unit, summary = 'median', title }) {
  const fig = h('figure', { class: 'chart' });
  const ttl = title || `SuperPlot of ${feature} by group`;
  fig.append(h('h3', { class: 'chart__title', text: ttl }));
  const all = groups.flatMap(g => g.replicates.flatMap(r => [...r.objects, r.value])).filter(Number.isFinite);
  if (!all.length) { fig.append(h('p', { class: 'text-secondary', text: 'No measurable values to plot.' })); return fig; }
  let lo = Math.min(...all), hi = Math.max(...all);
  const pad = (hi - lo) * 0.05 || 1; lo -= pad; hi += pad;
  const yT = niceTicks(lo, hi, 5), ylo = yT[0], yhi = yT[yT.length - 1];
  const ys = v => H - M.b - ((v - ylo) / ((yhi - ylo) || 1)) * (H - M.t - M.b);
  const gw = (W - M.l - M.r) / groups.length;
  const repMeans = groups.map(g => g.replicates.map(r => r.value).filter(Number.isFinite));
  const desc = `SuperPlot of ${feature} (${unit}) for ${groups.map(g => g.name).join(' and ')}. ` + groups.map((g, i) =>
    `${g.name} replicate ${summary}s: ${g.replicates.map(r => Number.isFinite(r.value) ? tickFmt(r.value) : 'n/a').join(', ')}.`).join(' ');
  const { root } = frame({ title: ttl, desc });
  const g = svg('g');
  for (const t of yT) g.append(svg('line', { class: 'chart__gridline', x1: M.l, x2: W - M.r, y1: ys(t), y2: ys(t) }), svg('text', { x: M.l - 8, y: ys(t) + 4, 'text-anchor': 'end' }, tickFmt(t)));
  g.append(svg('line', { class: 'chart__axis-line', x1: M.l, x2: W - M.r, y1: H - M.b, y2: H - M.b }), svg('line', { class: 'chart__axis-line', x1: M.l, x2: M.l, y1: M.t, y2: H - M.b }));
  const rnd = mulberry32(7);
  const rows = [], legendMap = new Map();
  let repIdx = 0;
  groups.forEach((grp, gi) => {
    const cx = M.l + gw * (gi + 0.5), spread = Math.min(gw * 0.38, 90);
    const reps = grp.replicates;
    // objects: faint, jittered, capped for rendering (all objects stay in the data table)
    reps.forEach((r, ri) => {
      const idx = repIdx + ri, st = replicateStyle(idx);
      const step = Math.max(1, Math.ceil(r.objects.length / 300));
      r.objects.forEach((v, k) => {
        if (k % step || !Number.isFinite(v)) return;
        g.append(marker(st.shape, cx + (rnd() - 0.5) * 2 * spread, ys(v), 2.6, { class: `chart__point chart__point--cell ${st.cls}` }));
      });
    });
    // group mean of replicate summaries ± 95 % CI
    const vals = reps.map(r => r.value).filter(Number.isFinite);
    const m = mean(vals);
    let ci = null;
    if (vals.length >= 2) { const half = tinv(0.975, vals.length - 1) * sd(vals) / Math.sqrt(vals.length); ci = [m - half, m + half]; }
    if (vals.length) g.append(svg('line', { class: 'chart__mean', x1: cx - spread, x2: cx + spread, y1: ys(m), y2: ys(m) }));
    if (ci) {
      g.append(svg('line', { class: 'chart__errorbar', x1: cx, x2: cx, y1: ys(ci[0]), y2: ys(ci[1]) }),
        svg('line', { class: 'chart__errorbar', x1: cx - 8, x2: cx + 8, y1: ys(ci[0]), y2: ys(ci[0]) }),
        svg('line', { class: 'chart__errorbar', x1: cx - 8, x2: cx + 8, y1: ys(ci[1]), y2: ys(ci[1]) }));
    }
    // replicate summaries: large markers with matching shape + outline
    reps.forEach((r, ri) => {
      if (!Number.isFinite(r.value)) return;
      const idx = repIdx + ri, st = replicateStyle(idx);
      const off = reps.length > 1 ? (ri / (reps.length - 1) - 0.5) * spread * 0.9 : 0;
      g.append(marker(st.shape, cx + off, ys(r.value), 7, { class: `chart__point chart__point--replicate ${st.cls}` }));
      legendMap.set(`${grp.name}\u0000${r.id}`, { st, label: `${grp.name} · replicate ${r.id} (${fmt.int(r.objects.length)} objects)` });
      rows.push([grp.name, String(r.id), fmt.int(r.objects.length), fmt.f(r.value, 3)]);
    });
    repIdx += reps.length;
    g.append(svg('text', { x: cx, y: H - M.b + 20, 'text-anchor': 'middle' }, grp.name),
      svg('text', { class: 'chart__annotation', x: cx, y: H - M.b + 36, 'text-anchor': 'middle' }, `n = ${vals.length} replicate${vals.length === 1 ? '' : 's'}`));
    rows.push([`${grp.name} (group)`, `mean of replicate ${summary}s`, '', Number.isFinite(m) ? fmt.f(m, 3) : '—']);
    rows.push([`${grp.name} (95% CI)`, ci ? `of the mean of replicate ${summary}s` : 'needs ≥ 2 replicates', '', ci ? `${fmt.f(ci[0], 3)} to ${fmt.f(ci[1], 3)}` : '—']);
  });
  g.append(svg('text', { class: 'chart__axis-label', transform: `translate(16 ${(M.t + H - M.b) / 2}) rotate(-90)`, 'text-anchor': 'middle' }, `${feature} (${unit})`));
  root.append(g);
  fig.append(h('div', { class: 'chart__scroll' }, root));
  const legend = h('ul', { class: 'legend', 'aria-label': 'Replicates' });
  for (const { st, label } of legendMap.values()) {
    const sw = { circle: '', square: 'legend__swatch--square', diamond: 'legend__swatch--diamond', triangle: 'legend__swatch--triangle' }[st.shape] ?? 'legend__swatch--square';
    legend.append(h('li', { class: `legend__item ${st.cls}` }, h('span', { class: `legend__swatch ${sw}`, 'aria-hidden': 'true' }), label + ` — ${st.shape}`));
  }
  fig.append(legend);
  const nTxt = groups.map(grp => `${grp.name}: n = ${grp.replicates.length} biological replicates (${fmt.int(grp.replicates.reduce((s, r) => s + r.objects.length, 0))} objects)`).join(' · ');
  fig.append(h('p', { class: 'chart__caption', text: `${nTxt}. Small faint markers: individual objects (jittered; up to 300 drawn per replicate). Large markers: replicate ${summary}s. Horizontal line: mean of replicate ${summary}s. Error bars: 95% CI of that mean (t distribution, n − 1 df; only for n ≥ 2). Intervals exclude segmentation uncertainty.` }));
  fig.append(dataTable(`Replicate summaries of ${feature}`, [{ label: 'Group', row: true }, { label: 'Replicate' }, { label: 'Objects', num: true }, { label: `${summary} (${unit})`, num: true }], rows));
  return fig;
}

/** Tiny helper used by views: describe() with units for a feature column. */
export const summarise = arr => describe(arr);
