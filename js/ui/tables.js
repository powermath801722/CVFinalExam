// js/ui/tables.js — generic sortable data table (sort buttons with aria-sort, scrollable region, caption).
import { h } from './dom.js';

/** columns: [{ key, label, num, fmt(value, row) → string|Node, sort(row) → comparable, title }] */
export function dataTable({ caption, columns, rows = [], sortKey = null, dir = 1, label = caption, maxH = '420px' }) {
  let data = rows, sk = sortKey, sd = dir;
  const wrap = h('div', { class: 'table-wrap', tabindex: 0, role: 'region', 'aria-label': `${label} (scrollable)` });
  wrap.style.setProperty('--table-max-h', maxH);
  const val = (c, r) => (c.sort ? c.sort(r) : r[c.key]);
  function render() {
    const c0 = columns.find(c => c.key === sk);
    const sorted = c0 ? [...data].sort((a, b) => {
      const x = val(c0, a), y = val(c0, b);
      if (x == null && y == null) return 0; if (x == null) return 1; if (y == null) return -1;
      return (x < y ? -1 : x > y ? 1 : 0) * sd;
    }) : data;
    const head = h('tr', null, columns.map(c => h('th', { scope: 'col', class: c.num ? 'num' : null, 'aria-sort': c.key === sk ? (sd === 1 ? 'ascending' : 'descending') : 'none', dataset: { key: c.key } },
      h('button', { type: 'button', title: c.title || null, text: c.label, on: { click: () => { sd = sk === c.key ? -sd : 1; sk = c.key; render(); const b = wrap.querySelector(`th[data-key="${c.key}"] button`); if (b) b.focus(); } } }))));
    const body = h('tbody', null, sorted.map(r => h('tr', null, columns.map((c, i) => {
      const v = c.fmt ? c.fmt(r[c.key], r) : r[c.key];
      const content = v === null || v === undefined || v === '' ? '—' : v;
      return i === 0 ? h('th', { scope: 'row', class: c.num ? 'num' : null }, content) : h('td', { class: c.num ? 'num' : null }, content);
    }))));
    wrap.replaceChildren(h('table', { class: 'table table--compact' }, h('caption', { text: caption }), h('thead', null, head), body));
  }
  render();
  return { el: wrap, setRows(r) { data = r; render(); } };
}
