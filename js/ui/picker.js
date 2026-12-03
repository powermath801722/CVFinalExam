// js/ui/picker.js — picker state for image-scoped / project-scoped routes without a valid id (docs/ux-flows.md §1.3, D7).
import * as db from '../db.js';
import { h, userText, cleanText } from './dom.js';
import { emptyState, actionButton, linkButton, isSynthetic, syntheticBadge, errorBlock } from './common.js';
import { thumbCanvas } from './images.js';
import { createSampleProject } from './actions.js';

const IMAGE_TITLES = { analyze: 'Choose an image to analyze', compare: 'Choose an image to compare', validate: 'Choose an image to validate', morphometry: 'Choose an image to measure' };
const PROJECT_TITLES = { quant: 'Choose a project to quantify', qc: 'Choose a project to check' };

export async function mountPicker(ctx, kind, root, unknownId) {
  const projectScoped = kind in PROJECT_TITLES;
  const title = projectScoped ? PROJECT_TITLES[kind] : IMAGE_TITLES[kind];
  const h1 = h('h1', { class: 'page-header__title', tabindex: '-1', text: title });
  root.append(h1);
  if (unknownId) root.append(h('p', { class: 'callout callout--warning', role: 'status' }, h('span', { class: 'callout__icon', 'aria-hidden': 'true' }),
    h('span', { class: 'callout__body', text: projectScoped ? 'That project is not in this browser’s archive. It may have been deleted, or the link came from another browser.' : 'That image is not in this browser’s archive. It may have been deleted, or the link came from another browser.' })));
  let projects;
  try { projects = await db.listProjects(); } catch (e) { root.append(errorBlock('projects', e, () => ctx.reload(), ctx)); return { title, crumbs: [{ label: 'Projects', href: '#/' }, { label: title }] }; }
  const rows = [];
  if (projectScoped) {
    for (const p of projects) { const imgs = await db.listImages(p.id); rows.push({ p, imgs }); }
    if (!rows.length) return empty(ctx, root, title);
    root.append(h('ul', { class: 'list', 'aria-label': 'Projects' }, rows.map(({ p, imgs }) => h('li', null, h('a', { class: 'list__item list__item--link', href: `#/${kind}/${encodeURIComponent(p.id)}` },
      h('div', { class: 'list__main' }, h('div', { class: 'list__title' }, userText(p.name, 60)), h('div', { class: 'list__meta', text: `${imgs.length} image${imgs.length === 1 ? '' : 's'}` })))))));
  } else {
    const all = [];
    for (const p of projects) for (const i of await db.listImages(p.id)) all.push({ img: i, p });
    all.sort((a, b) => String(b.img.created).localeCompare(String(a.img.created)));
    if (!all.length) return empty(ctx, root, title);
    const ul = h('ul', { class: 'list', 'aria-label': 'Recent images' });
    for (const { img, p } of all.slice(0, 40)) {
      const th = h('span');
      thumbCanvas(img.blob, `${cleanText(img.name, 50)}, ${img.metadata.modality || 'modality not set'}`).then(c => th.replaceChildren(c));
      ul.append(h('li', null, h('a', { class: 'list__item list__item--link', href: `#/${kind}/${encodeURIComponent(img.id)}` }, th,
        h('div', { class: 'list__main' }, h('div', { class: 'list__title' }, userText(img.name, 60)), h('div', { class: 'list__meta' }, userText(p.name, 40), ` · ${img.width} × ${img.height} px`)),
        isSynthetic(img) ? syntheticBadge() : null)));
    }
    root.append(ul);
  }
  return { title, crumbs: [{ label: 'Projects', href: '#/' }, { label: title }] };
}

function empty(ctx, root, title) {
  const note = h('p', { class: 'text-secondary', role: 'status' });
  const sample = actionButton('Open sample project', async () => {
    sample.disabled = true;
    try { const r = await createSampleProject((i, n) => { note.textContent = `Importing samples… ${i} of ${n}`; }); ctx.markHasData(); ctx.navigate(`#/project/${r.project.id}`); } catch (e) { sample.disabled = false; ctx.status.failFrom(e, { verb: 'save' }); }
  }, 'btn btn--primary');
  root.append(emptyState({ title: 'No images yet', text: 'No images yet. Import images into a project, or open the synthetic sample project to try the app.', actions: [linkButton('Go to Projects', '#/'), sample] }), note);
  return { title, crumbs: [{ label: 'Projects', href: '#/' }, { label: title }] };
}
