// js/ui/view-learn.js — #/learn/:slug science pages, #/resources, #/troubleshooting and the not-found page.
// Page content lives in js/ui/pages.js (owner: Scribe); this file only lays it out and adds navigation.
import { h } from './dom.js';
import { linkButton } from './common.js';
import { TROUBLESHOOTING_URL } from './recovery.js';
import { PAGE_ORDER, getPage, renderPage, renderResources, REPO_URL } from './pages.js';

function pageNav(current) {
  return h('nav', { 'aria-label': 'Learn pages', class: 'subnav' }, h('ul', { class: 'cluster subnav__list' },
    ...PAGE_ORDER.map(p => h('li', null, h('a', { class: 'subnav__link', href: `#/learn/${p.slug}`, 'aria-current': p.slug === current ? 'page' : null, text: p.title }))),
    h('li', null, h('a', { class: 'subnav__link', href: '#/resources', 'aria-current': current === 'resources' ? 'page' : null, text: 'Resources' })),
    h('li', null, h('a', { class: 'subnav__link', href: '#/troubleshooting', 'aria-current': current === 'troubleshooting' ? 'page' : null, text: 'Troubleshooting' }))));
}

export async function mountLearn(ctx, route, root) {
  const slug = route.id || 'about', page = getPage(slug);
  const host = h('div');
  root.append(pageNav(slug), host);
  renderPage(slug, host); // builds its own single h1 (or "Page not found")
  const title = page ? page.title : 'Page not found';
  return { title, crumbs: [{ label: 'Learn', href: '#/learn/about' }, { label: title }], h1: host.querySelector('h1') };
}

export async function mountResources(ctx, route, root) {
  const host = h('div');
  root.append(pageNav('resources'), host);
  renderResources(host);
  return { title: 'Resources', crumbs: [{ label: 'Learn', href: '#/learn/about' }, { label: 'Resources' }], h1: host.querySelector('h1') };
}

const TROUBLE = [
  ['The status says “Processing — still working”, or an analysis timed out', [
    'Large images take longer. Use Retry at 1024 px, or choose a simpler method such as the global threshold. Otsu + Watershed is the recommended default, not the fastest.',
    'Use Cancel, then Restart engine from the status menu. Cancelling restarts the worker; your originals and saved analyses are not touched.']],
  ['The engine crashed or ran out of memory', [
    'The analysis runs in a background worker, so the page stays usable. Restart the engine, then retry at 1024 px.',
    'Close other heavy tabs. Images above 64 megapixels are refused before decoding.']],
  ['OpenCV did not start', [
    'The engine is a WebAssembly build served with the app. A blocked WebAssembly policy (some managed browsers) or a failed download prevents it. Reload. The app is tested in Chromium; Firefox and Safari have not been tested. If the problem persists, try Chromium.']],
  ['Storage is full, blocked or my projects disappeared', [
    'Browsers can evict IndexedDB data, and private windows may not keep it. Use Archive to export each project; an export file is the copy that survives browser storage clearing; keep it outside the browser.',
    'If the database is “blocked”, close other tabs of this app and reload.',
    'Request persistent storage from Archive to reduce the chance of automatic clearing (the browser may decline).']],
  ['Export says the project is too large', [
    'Export packages are limited to about 400 MB (the browser cannot build a larger JSON string). Split the project into smaller projects and export each. When the limit is hit the export stops before anything is written.']],
  ['Import failed or reports an integrity problem', [
    'Every original and mask is checked against its SHA-256 on import and a failed check stops the import with a named error. Re-export from the source browser, or use Verify archive there to locate the damaged item.',
    'Reference masks must be PNG (24-bit label PNG, grey-value PNG, or a binary mask).']],
  ['Counts look wrong', [
    'Counts are algorithm outputs, not truth. Check polarity (dark objects on bright need Invert), the minimum object size, and the pixel calibration. Use Compare to see how ten pipelines disagree and Validate against a reference mask.',
    'Touching objects may be merged or split; watershed pipelines are sensitive to the separation parameter.']],
  ['Statistics are not shown', [
    'Inference needs at least 2 biological replicates in each group. Set group and biological replicate in each image’s metadata. Objects within one image are not independent replicates.']],
];

export async function mountTroubleshooting(ctx, route, root) {
  const h1 = h('h1', { class: 'page-header__title', tabindex: '-1', text: 'Troubleshooting' });
  root.append(pageNav('troubleshooting'), h('div', { class: 'page-header' }, h('div', null, h1, h('p', { class: 'page-header__subtitle', text: 'Common problems and what to do. Nothing here needs a server: the app runs entirely in your browser.' }))),
    h('div', { class: 'stack' }, TROUBLE.map(([q, items]) => h('details', { class: 'disclosure' }, h('summary', { text: q }), h('div', { class: 'disclosure__body' }, h('ul', { class: 'stack stack--sm' }, items.map(t => h('li', { text: t }))))))),
    h('p', { class: 'text-small', 'data-testid': 'trouble-guide' }, 'The full ', h('a', { href: TROUBLESHOOTING_URL, target: '_blank', rel: 'noopener noreferrer', text: 'troubleshooting guide (docs/troubleshooting.md, opens in a new tab)' }), ' covers recovery step by step. Recovery tools (cancel, restart the engine, clear temporary resources, re-run an interrupted analysis) are in ', h('a', { href: '#/archive#recovery', text: 'Archive › Recovery' }), '.'),
    h('p', { class: 'text-small' }, 'Still stuck? See ', h('a', { href: REPO_URL, rel: 'noopener noreferrer', target: '_blank', text: 'the project repository' }), ' (opens in a new tab).'));
  return { title: 'Troubleshooting', crumbs: [{ label: 'Learn', href: '#/learn/about' }, { label: 'Troubleshooting' }], h1 };
}

export async function mountNotFound(ctx, route, root) {
  const h1 = h('h1', { class: 'page-header__title', tabindex: '-1', text: 'Page not found' });
  root.append(h('div', { class: 'page-header' }, h('div', null, h1, h('p', { class: 'page-header__subtitle', text: 'That address does not match a page in this app.' }))), linkButton('Go to Projects', '#/', 'btn btn--primary'));
  return { title: 'Page not found', crumbs: [{ label: 'Projects', href: '#/' }, { label: 'Not found' }], h1 };
}
