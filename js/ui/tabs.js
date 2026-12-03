// js/ui/tabs.js — APG tablist: arrow keys, Home/End, automatic activation.
import { h, uid } from './dom.js';

/** makeTabs([{ id, label, panel: Element }]) → { el, select(id), panels } */
export function makeTabs(items, { label = 'Sections', initial } = {}) {
  const base = uid('tabs');
  const list = h('div', { class: 'tabs', role: 'tablist', 'aria-label': label });
  const tabs = new Map(), panels = new Map();
  const wrap = h('div', null, list);
  const select = (id, focus) => {
    for (const [k, t] of tabs) { const on = k === id; t.setAttribute('aria-selected', String(on)); t.tabIndex = on ? 0 : -1; panels.get(k).hidden = !on; }
    if (focus) tabs.get(id).focus();
  };
  for (const it of items) {
    const tid = `${base}-t-${it.id}`, pid = `${base}-p-${it.id}`;
    const t = h('button', { type: 'button', class: 'tab', role: 'tab', id: tid, 'aria-controls': pid, 'aria-selected': 'false', tabindex: '-1', text: it.label, on: { click: () => select(it.id) } });
    it.panel.setAttribute('role', 'tabpanel'); it.panel.id = pid; it.panel.setAttribute('aria-labelledby', tid); it.panel.classList.add('tab-panel'); it.panel.tabIndex = 0; it.panel.hidden = true;
    tabs.set(it.id, t); panels.set(it.id, it.panel); list.append(t); wrap.append(it.panel);
  }
  const ids = items.map(i => i.id);
  list.addEventListener('keydown', ev => {
    const cur = ids.find(i => tabs.get(i) === document.activeElement); if (!cur) return;
    let i = ids.indexOf(cur);
    if (ev.key === 'ArrowRight') i = (i + 1) % ids.length; else if (ev.key === 'ArrowLeft') i = (i - 1 + ids.length) % ids.length;
    else if (ev.key === 'Home') i = 0; else if (ev.key === 'End') i = ids.length - 1; else return;
    ev.preventDefault(); select(ids[i], true);
  });
  select(initial || ids[0]);
  return { el: wrap, select, tab: id => tabs.get(id), panel: id => panels.get(id) };
}
