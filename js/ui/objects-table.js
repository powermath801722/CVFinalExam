// js/ui/objects-table.js — per-object table (docs/ux-flows.md §6.3): unit-bearing headers, sortable (aria-sort buttons),
// 100 rows per page, row ↔ stage selection, CSV export with units and a `synthetic` column.
import { h, fmt, toCSV, uid } from './dom.js';

const PAGE = 100;

export function columnsFor(unit, objects) {
  const um = unit === 'µm';
  const has = k => objects && objects.length && objects[0][k] !== undefined;
  const cols = [
    { key: 'id', label: 'ID', f: v => String(v), csv: 'id', num: true },
    { key: um ? 'areaUm2' : 'area', label: `Area (${um ? 'µm²' : 'px²'})`, f: v => fmt.f(v, 1), csv: `area_${um ? 'um2' : 'px2'}`, num: true },
    { key: um ? 'perimeterUm' : 'perimeter', label: `Perimeter (${unit})`, f: v => fmt.f(v, 2), csv: `perimeter_${um ? 'um' : 'px'}`, num: true },
    { key: um ? 'eqDiameterUm' : 'eqDiameter', label: `Eq. diameter (${unit})`, f: v => fmt.f(v, 2), csv: `eq_diameter_${um ? 'um' : 'px'}`, num: true },
  ];
  if (has('majorAxis')) {
    cols.push({ key: um && has('majorAxisUm') ? 'majorAxisUm' : 'majorAxis', label: `Major axis (${um && has('majorAxisUm') ? 'µm' : 'px'})`, f: v => fmt.f(v, 2), csv: 'major_axis', num: true });
    cols.push({ key: um && has('minorAxisUm') ? 'minorAxisUm' : 'minorAxis', label: `Minor axis (${um && has('minorAxisUm') ? 'µm' : 'px'})`, f: v => fmt.f(v, 2), csv: 'minor_axis', num: true });
  }
  cols.push(
    { key: 'circularity', label: 'Circularity', f: v => fmt.fixed(v, 3), csv: 'circularity', num: true, tip: '4π·area / perimeter². 1 for a perfect circle; can exceed 1 for very small objects.' },
    { key: 'aspectRatio', label: 'Aspect ratio', f: v => fmt.fixed(v, 3), csv: 'aspect_ratio', num: true, tip: 'Ratio of major to minor axis of the equivalent ellipse (second moments).' },
    { key: 'solidity', label: 'Solidity', f: v => fmt.fixed(v, 3), csv: 'solidity', num: true, tip: 'Object area / convex hull area.' },
    { key: 'eccentricity', label: 'Eccentricity', f: v => fmt.fixed(v, 3), csv: 'eccentricity', num: true, tip: '0 for a circle, towards 1 for elongated shapes.' },
    { key: 'meanIntensity', label: 'Mean intensity (0–255)', f: v => fmt.f(v, 1), csv: 'mean_intensity_0_255', num: true, tip: '8-bit analysis; measured on the unprocessed analysis channel.' },
    { key: 'integratedIntensity', label: 'Integrated intensity', f: v => fmt.int(v), csv: 'integrated_intensity', num: true, tip: 'Sum of grey levels over the object (8-bit scale, original-pixel units).' },
    { key: 'flags', label: 'Flags', f: v => v, csv: 'flags', num: false },
  );
  return cols;
}
const flagsOf = o => [o.touchesBorder ? 'Touches border' : '', o.small ? 'Small' : ''].filter(Boolean).join(', ');

export function createObjectsTable({ unit = 'px', unitNote = 'px (not calibrated)', onSelect = () => {}, synthetic = false, label = 'Objects table' }) {
  let objects = [], cols = columnsFor(unit, objects), sort = { key: 'id', dir: 1 }, limit = PAGE, selected = 0;
  const wrap = h('div', { class: 'table-wrap', tabindex: 0, role: 'region', 'aria-label': `${label} (scrollable)` });
  wrap.style.setProperty('--table-max-h', '420px');
  const moreBtn = h('button', { type: 'button', class: 'btn btn--sm', text: `Show next ${PAGE}`, on: { click: () => { limit += PAGE; render(); } } });
  const moreRow = h('div', { class: 'cluster', hidden: true }, moreBtn);
  const root = h('div', { class: 'stack stack--sm' }, wrap, moreRow);

  const sorted = () => {
    const c = cols.find(x => x.key === sort.key) || cols[0];
    const val = o => (c.key === 'flags' ? flagsOf(o) : o[c.key]);
    return [...objects].sort((a, b) => {
      const x = val(a), y = val(b);
      if (x == null && y == null) return a.id - b.id;
      if (x == null) return 1; if (y == null) return -1;
      return (x < y ? -1 : x > y ? 1 : a.id - b.id) * sort.dir;
    });
  };
  function render() {
    const rows = sorted();
    const selIdx = rows.findIndex(o => o.id === selected);
    if (selIdx >= limit) limit = Math.ceil((selIdx + 1) / PAGE) * PAGE;
    const shown = rows.slice(0, limit);
    const caption = h('caption', { text: `${fmt.int(objects.length)} object${objects.length === 1 ? '' : 's'}. Units: ${unitNote}. Intensities are measured on the unprocessed analysis channel (8-bit).` });
    const head = h('tr', null, cols.map(c => {
      const btn = h('button', { type: 'button', text: c.label, title: c.tip || null, on: { click: () => { sort = { key: c.key, dir: sort.key === c.key ? -sort.dir : 1 }; render(); const b = wrap.querySelector(`th[data-key="${c.key}"] button`); if (b) b.focus(); } } });
      return h('th', { scope: 'col', class: c.num ? 'num' : null, 'aria-sort': sort.key === c.key ? (sort.dir === 1 ? 'ascending' : 'descending') : 'none', dataset: { key: c.key } }, btn);
    }));
    const body = h('tbody', null, shown.map(o => {
      const tr = h('tr', { 'aria-selected': String(o.id === selected), dataset: { id: String(o.id) }, on: { click: () => pick(o.id, false) } },
        cols.map((c, i) => {
          const raw = c.key === 'flags' ? flagsOf(o) : o[c.key];
          const txt = raw === null || raw === undefined || raw === '' ? (c.key === 'flags' ? '' : '—') : c.f(raw);
          if (i === 0) return h('th', { scope: 'row', class: 'num' }, h('button', { type: 'button', class: 'btn btn--ghost btn--sm', 'aria-label': `Select object ${o.id}`, text: txt, on: { click: ev => { ev.stopPropagation(); pick(o.id, false); } } }));
          return h('td', { class: c.num ? 'num' : null, text: txt });
        }));
      return tr;
    }));
    wrap.replaceChildren(h('table', { class: 'table table--compact' }, caption, h('thead', null, head), body));
    moreRow.hidden = rows.length <= limit;
    moreBtn.textContent = `Show next ${Math.min(PAGE, rows.length - limit)} (${fmt.int(limit)} of ${fmt.int(rows.length)} shown)`;
  }
  function pick(id, fromStage) { selected = id; onSelect(id, fromStage); mark(); }
  function mark() {
    for (const tr of wrap.querySelectorAll('tbody tr')) tr.setAttribute('aria-selected', String(Number(tr.dataset.id) === selected));
  }
  return {
    el: root,
    setObjects(list, newUnit, newNote) {
      objects = list || []; if (newUnit) unit = newUnit; if (newNote) unitNote = newNote;
      cols = columnsFor(unit, objects); selected = 0; limit = PAGE; if (!cols.some(c => c.key === sort.key)) sort = { key: 'id', dir: 1 };
      render();
    },
    /** Select from the stage: updates the row, scrolls to it and moves focus to its button (§6.3). */
    select(id, { focus = false } = {}) {
      selected = id;
      if (!wrap.querySelector(`tr[data-id="${id}"]`)) render(); else mark();
      const tr = wrap.querySelector(`tr[data-id="${id}"]`);
      if (tr) { tr.scrollIntoView({ block: 'nearest' }); if (focus) tr.querySelector('button').focus(); }
    },
    nextId(dir) {
      const rows = sorted(); if (!rows.length) return 0;
      const i = rows.findIndex(o => o.id === selected);
      return rows[(i + dir + rows.length * 2) % rows.length].id;
    },
    csv() {
      const c = cols;
      const header = [...c.map(x => x.csv), 'synthetic'];
      return toCSV(header, sorted().map(o => [...c.map(x => (x.key === 'flags' ? flagsOf(o) : o[x.key])), synthetic ? 'true' : 'false']));
    },
    get count() { return objects.length; },
  };
}
