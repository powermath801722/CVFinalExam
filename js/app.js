// js/app.js — bootstrap (owner: Juno). Wires the shell, the status pill, the VisionClient lifecycle, the database
// handlers and the hash router. Views are loaded lazily (one failing view never takes the shell down).
// No inline scripts, no innerHTML: all text goes through js/ui/dom.js helpers.
import * as db from './db.js';
import { VisionClient } from './worker-client.js';
import { Router, parseHash } from './router.js';
import { StatusController } from './ui/status.js';
import { h, clear, userText, cleanText } from './ui/dom.js';
import { checkHeap } from './ui/jobs.js';
import { createConnectivity } from './ui/offline.js';
import { interruptedJob, clearJob, clearTemporaryResources, TROUBLESHOOTING_URL } from './ui/recovery.js';

const APP_TITLE = 'MicroScope Research Lab';
const $ = id => document.getElementById(id);
const els = { pill: $('status-pill'), popover: $('status-details'), live: $('app-status'), alert: $('app-alert'), notices: $('app-notices'), toasts: $('toasts') };
const view = $('view'), main = $('main');
const HAD_DATA = 'msrl.hadData';

const VIEWS = {
  projects: () => import('./ui/view-projects.js').then(m => m.mount),
  project: () => import('./ui/view-project.js').then(m => m.mount),
  analyze: () => import('./ui/view-analyze.js').then(m => m.mount),
  compare: () => import('./ui/view-compare.js').then(m => m.mount),
  edges: () => import('./ui/view-edges.js').then(m => m.mount),
  morphometry: () => import('./ui/view-morphometry.js').then(m => m.mount),
  qc: () => import('./ui/view-qc.js').then(m => m.mount),
  quant: () => import('./ui/view-quant.js').then(m => m.mount),
  validate: () => import('./ui/view-validate.js').then(m => m.mount),
  archive: () => import('./ui/view-archive.js').then(m => m.mount),
  howitworks: () => import('./ui/view-how.js').then(m => m.mount),
  learn: () => import('./ui/view-learn.js').then(m => m.mountLearn),
  resources: () => import('./ui/view-learn.js').then(m => m.mountResources),
  troubleshooting: () => import('./ui/view-learn.js').then(m => m.mountTroubleshooting),
  notfound: () => import('./ui/view-learn.js').then(m => m.mountNotFound),
};
const NAV_OF = { projects: 'projects', project: 'projects', analyze: 'analyze', compare: 'compare', edges: 'edges', morphometry: 'morphometry', qc: 'qc', quant: 'quant', validate: 'validate', archive: 'archive', howitworks: 'howitworks', learn: 'learn', resources: 'resources', troubleshooting: 'resources' };
const SCIENCE_OF = { analyze: 'segmentation', compare: 'segmentation', edges: 'edges', morphometry: 'morphometry', qc: 'microscopy', quant: 'statistics', validate: 'validation', archive: 'reproducibility' };

// ------------------------------------------------------------------------------------------------ context shared with views
const ctx = {
  vc: null, status: null, router: null,
  handoff: null, runAgain: null, focusParams: null, retry: null,
  qcCache: new Map(), imageCount: null,
  metrics: { last: null },     // cost of the most recent worker job (compute panel, slide 5)
  offline: null,               // connectivity + service-worker controller (js/ui/offline.js)
  edgesHandoff: null,          // Edge Lab: { experiment } to reopen after navigation
  currentImage: null, currentProjectId: null,
  _statusListeners: new Set(), _pageHide: [],
  releasers: new Set(),   // views register page-side cache releasers (overlay canvases, …) for "Clear temporary processing resources"
  navigate(hash) { router.go(hash); },
  reload() { return router.resolve(); },
  onStatus(fn) { this._statusListeners.add(fn); return () => this._statusListeners.delete(fn); },
  addPageHide(fn) { this._pageHide.push(fn); },
  addReleaser(fn) { this.releasers.add(fn); return () => this.releasers.delete(fn); },
  acknowledge() { this.status.acknowledge(); },
  markHasData() { try { localStorage.setItem(HAD_DATA, '1'); } catch { /* storage unavailable */ } },
  setImageCount(n) { this.imageCount = n; },
  setCurrentImage(img) {
    this.currentImage = img ? { id: img.id, name: img.name, projectId: img.projectId } : null;
    if (img) { this.currentProjectId = img.projectId; db.setSetting('ui.currentImageId', img.id).catch(() => {}); db.setSetting('ui.currentProjectId', img.projectId).catch(() => {}); }
    updateNav();
  },
  setCurrentProject(id) { this.currentProjectId = id; db.setSetting('ui.currentProjectId', id).catch(() => {}); updateNav(); },
  async refreshStorage() { try { this.status.setStorage(await db.storageInfo()); } catch { /* estimate unsupported */ } },
  cancelJob() { this.status.userCancel(); this.vc.cancel(); },
  async restartEngine(reason = 'restarted by you') {
    this.status.clearError();
    this.lastRestart = { time: new Date().toISOString(), reason };
    this._restartReason = reason;   // the client's own 'recovering' notification must not overwrite why the user restarted
    try { this.vc.restart(); await this.vc.init(); this.status.setEngineInfo(this.vc.info); checkHeap(this); } catch { /* state + error are reported through onClientState */ }
    finally { this._restartReason = null; }
  },
  /** Recovery: release page caches and restart the worker (frees the Wasm heap). Never touches IndexedDB. */
  clearResources() { return clearTemporaryResources(this); },
  /** Interrupted-analysis recovery (descriptor in localStorage, see js/ui/recovery.js). */
  interruptedJob() { return this.status.busy ? null : interruptedJob(); },
  syncInterrupted() {
    const d = this.interruptedJob();
    if (!d) { status.setBanner('job-interrupted', null); return null; }
    const name = cleanText(d.imageName || 'an image', 60);
    status.setBanner('job-interrupted', { tone: 'warning', title: 'Analysis interrupted', text: `An analysis of “${name}” was interrupted (the page was closed or reloaded, or the engine stopped). Nothing was saved from it and your stored data is unchanged.`,
      actions: [{ label: 'Re-run', onClick: () => this.rerunInterrupted() }, { label: 'Discard', onClick: () => this.discardInterrupted() }, { label: 'Troubleshooting guide', href: TROUBLESHOOTING_URL }] });
    return d;
  },
  discardInterrupted() { clearJob(); status.setBanner('job-interrupted', null); status.announce('Interrupted analysis discarded.'); for (const f of [...this._statusListeners]) { try { f(status); } catch (e) { console.error(e); } } },
  async rerunInterrupted() {
    const d = interruptedJob(); if (!d) { status.setBanner('job-interrupted', null); return; }
    const img = await db.getImage(d.imageId).catch(() => null);
    if (!img) { clearJob(); status.setBanner('job-interrupted', null); status.toast({ tone: 'error', title: 'Cannot re-run', body: 'The image of this analysis is no longer in the archive.' }); return; }
    status.setBanner('job-interrupted', null);
    this.handoff = { imageId: d.imageId, config: d.config, autorun: true };
    this.navigate(`#/analyze/${encodeURIComponent(d.imageId)}`);
  },
};

const status = new StatusController(els, {
  navigate: hash => router.go(hash),
  restartEngine: () => ctx.restartEngine(),
  cancel: () => ctx.cancelJob(),
  runAgain: () => { if (ctx.runAgain) ctx.runAgain(); else router.go(ctx.currentImage ? `#/analyze/${encodeURIComponent(ctx.currentImage.id)}` : '#/analyze'); },
  focusParams: () => { if (ctx.focusParams) ctx.focusParams(); },
  requestPersistence: async () => { const ok = await db.requestPersistence(); status.announce(ok ? 'Persistent storage granted.' : 'The browser kept storage in best-effort mode. Export regularly.'); ctx.refreshStorage(); return ok; },
  onChange: () => { if (!ctx.status) return; updateTitle(); for (const f of [...ctx._statusListeners]) { try { f(status); } catch (e) { console.error(e); } } },
});
ctx.status = status;

ctx.vc = new VisionClient({ onState: (state, detail) => { status.onClientState(state, detail); if (state === 'recovering') ctx.lastRestart = { time: new Date().toISOString(), reason: ctx._restartReason || (detail && detail.reason) || 'engine recovered' }; if (state === 'ready') { status.setEngineInfo(ctx.vc.info); checkHeap(ctx); } } });

// ------------------------------------------------------------------------------------------------ router
let viewHandle = null, token = 0, lastRoute = null;
const router = new Router(route => showRoute(route));
ctx.router = router;
let docTitle = APP_TITLE;

function updateTitle() { document.title = `${status.titlePrefix()}${docTitle}`; }

function renderCrumbs(crumbs) {
  const list = $('breadcrumb-list');
  clear(list);
  const items = crumbs && crumbs.length ? crumbs : [{ label: 'Projects', href: '#/' }];
  items.forEach((c, i) => {
    const last = i === items.length - 1;
    list.append(h('li', null, !last && c.href ? h('a', { href: c.href }, userText(c.label, 40)) : h('span', last ? { 'aria-current': 'page' } : null, userText(c.label, 40))));
  });
}

function updateNav() {
  const route = lastRoute || parseHash();
  const current = NAV_OF[route.name] || '';
  const img = ctx.currentImage, pid = ctx.currentProjectId;
  const set = (key, href, sub) => {
    const a = document.querySelector(`[data-nav="${key}"]`); if (!a) return;
    a.setAttribute('href', href);
    if (key === current) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    const text = a.querySelector('.nav__text');
    let s = text.querySelector('.nav__sub');
    if (sub) { if (!s) { s = h('span', { class: 'nav__sub' }); text.append(s); } s.textContent = cleanText(sub, 30); } else if (s) s.remove();
  };
  const imgHref = base => (img ? `#/${base}/${encodeURIComponent(img.id)}` : `#/${base}`);
  const projHref = base => (pid ? `#/${base}/${encodeURIComponent(pid)}` : `#/${base}`);
  set('projects', '#/', null);
  set('analyze', imgHref('analyze'), img && img.name); set('compare', imgHref('compare'), img && img.name); set('edges', imgHref('edges'), img && img.name);
  set('morphometry', imgHref('morphometry'), img && img.name); set('validate', imgHref('validate'), img && img.name);
  set('qc', projHref('qc'), null); set('quant', projHref('quant'), null);
  set('archive', '#/archive', null); set('howitworks', '#/how-it-works', null); set('learn', '#/learn/about', null); set('resources', '#/resources', null);
  const jobOwner = status.job ? NAV_OF[(lastRoute || {}).name] : null;
  for (const a of document.querySelectorAll('[data-nav]')) a.classList.toggle('is-busy', a.dataset.nav === jobOwner);
  const slug = SCIENCE_OF[route.name];
  $('science-notes').setAttribute('href', `#/learn/${slug || 'about'}`);
}
ctx.onStatus(() => updateNav());

async function leaveCurrent() {
  const handle = viewHandle; viewHandle = null;
  const hooks = ctx._pageHide.splice(0);
  if (handle) {
    try { if (typeof handle.leave === 'function') await handle.leave(); } catch (e) { console.error(e); }
    try { if (typeof handle.dispose === 'function') handle.dispose(); } catch (e) { console.error(e); }
  }
  for (const f of hooks) { try { await f(); } catch (e) { console.error(e); } }
  ctx.runAgain = null; ctx.focusParams = null; ctx.retry = null;
}

async function showRoute(route) {
  const mine = ++token;
  lastRoute = route;
  await leaveCurrent();
  if (mine !== token) return;
  status.clearScopedBanners();
  status.acknowledge();
  view.setAttribute('aria-busy', 'true');
  clear(view);
  docTitle = APP_TITLE; updateTitle(); updateNav();
  const root = h('div', { class: 'stack stack--lg' });
  view.append(root);
  let handle = null;
  try {
    const mount = await (VIEWS[route.name] || VIEWS.notfound)();
    handle = await mount(ctx, route, root);
    if (mine !== token) { try { handle && handle.dispose && handle.dispose(); } catch { /* ignore */ } return; }
  } catch (e) {
    if (mine !== token) return;
    console.error(e);
    clear(root);
    root.append(h('h1', { class: 'page-header__title', tabindex: '-1', text: 'This page could not be loaded' }),
      h('p', { class: 'callout callout--warning', role: 'alert', text: `Something went wrong while opening this page: ${cleanText(e && e.message ? e.message : String(e), 200)}. Your stored data is unchanged.` }),
      h('div', { class: 'cluster' }, h('button', { type: 'button', class: 'btn btn--primary', text: 'Try again', on: { click: () => router.resolve() } }), h('a', { class: 'btn', href: '#/', text: 'Go to Projects' }), h('a', { class: 'btn', href: '#/troubleshooting', text: 'Troubleshooting' })));
    handle = null;
  }
  viewHandle = handle || null;
  view.removeAttribute('aria-busy');
  const title = handle && handle.title ? cleanText(handle.title, 80) : 'MicroScope Research Lab';
  docTitle = title.includes(APP_TITLE) ? title : `${title} · ${APP_TITLE}`;
  updateTitle(); renderCrumbs(handle && handle.crumbs); updateNav();
  focusHeading(handle, route);
}

// Move focus to the view's single h1 after every navigation (WCAG 2.4.3), without scrolling past a requested anchor.
const ARCHIVE_ANCHORS = new Set(['history', 'export', 'verify', 'storage', 'offline', 'recovery', 'reset']);
function focusHeading(handle, route) {
  if (route && route.name === 'archive' && ARCHIVE_ANCHORS.has(route.anchor)) {
    const h2 = view.querySelector(`#${route.anchor} > h2`);
    if (h2) { h2.scrollIntoView({ block: 'start' }); h2.focus({ preventScroll: true }); return; }
  }
  const h1 = (handle && handle.h1) || view.querySelector('h1');
  if (!h1) { main.focus({ preventScroll: true }); return; }
  if (!h1.hasAttribute('tabindex')) h1.setAttribute('tabindex', '-1');
  h1.focus({ preventScroll: true });
  window.scrollTo(0, 0);
}

// ------------------------------------------------------------------------------------------------ shell behaviour
$('skip-link').addEventListener('click', ev => { ev.preventDefault(); const h1 = view.querySelector('h1'); (h1 || main).focus(); });
window.addEventListener('pagehide', () => { for (const f of ctx._pageHide) { try { f(); } catch { /* best effort */ } } });
window.addEventListener('unhandledrejection', ev => { console.error('Unhandled rejection', ev.reason); });

// ------------------------------------------------------------------------------------------------ database
function dbBanner(id, spec) { status.setBanner(id, spec); }
async function openDatabase() {
  try {
    await db.openDB({
      onBlocked: () => dbBanner('db-blocked', { tone: 'warning', title: 'Database update waiting', text: 'Another tab of this app is keeping an older version of the database open. Close other tabs of the app; this page continues as soon as they are closed.', actions: [{ label: 'Retry', onClick: () => router.resolve() }] }),
      onVersionChange: () => dbBanner('db-version', { tone: 'warning', title: 'Reload needed', text: 'The browser archive was updated or reset in another tab, so this tab closed its connection. Reload to continue. Unsaved results on screen are not stored.', actions: [{ label: 'Reload', onClick: () => location.reload() }] }),
    });
    dbBanner('db-blocked', null);
    return true;
  } catch (e) {
    dbBanner('db-unavailable', { tone: 'warning', title: 'Browser storage unavailable', text: `The browser archive could not be opened (${cleanText(e && e.message ? e.message : String(e), 120)}). Private windows and some privacy settings block IndexedDB. You can still read the Learn pages; saving and projects are unavailable.`, actions: [{ label: 'Open Troubleshooting', onClick: () => router.go('#/troubleshooting') }, { label: 'Try again', onClick: () => location.reload() }] });
    return false;
  }
}

async function detectEviction() {
  let had = false; try { had = localStorage.getItem(HAD_DATA) === '1'; } catch { /* unavailable */ }
  let projects; try { projects = await db.listProjects(); } catch { return; }
  if (projects.length) { ctx.markHasData(); return; }
  if (had) status.setBanner('db-evicted', { tone: 'warning', title: 'Projects missing', text: 'This browser previously held projects here, but none are present now. The browser may have cleared this site’s storage. If you exported a project, import the .msrl.json file from Archive.', actions: [{ label: 'Open Archive', onClick: () => router.go('#/archive') }], dismissible: true, onDismiss: () => { try { localStorage.removeItem(HAD_DATA); } catch { /* ignore */ } } });
}

async function restoreContext() {
  try {
    const iid = await db.getSetting('ui.currentImageId', null), pid = await db.getSetting('ui.currentProjectId', null);
    if (iid) { const img = await db.getImage(iid).catch(() => null); if (img) { ctx.currentImage = { id: img.id, name: img.name, projectId: img.projectId }; ctx.currentProjectId = img.projectId; } }
    if (!ctx.currentProjectId && pid) { const p = await db.getProject(pid).catch(() => null); if (p) ctx.currentProjectId = p.id; }
  } catch { /* defaults */ }
}

// ------------------------------------------------------------------------------------------------ connectivity (D24)
ctx.offline = createConnectivity(ctx, { pill: $('conn-pill'), status });

// ------------------------------------------------------------------------------------------------ start
async function start() {
  renderCrumbs([{ label: 'Projects' }]);
  updateNav();
  // The engine starts in parallel with the archive: browsing and importing never wait for OpenCV (docs/ux-flows.md §0).
  ctx.vc.init().catch(() => { /* surfaced through onClientState('error') */ });
  const ok = await openDatabase();
  if (ok) { await restoreContext(); await detectEviction(); ctx.refreshStorage(); }
  ctx.syncInterrupted();
  router.start();
  // Service worker after the page has loaded, so registration never competes with the first render (docs/architecture.md 7.4).
  const startSW = () => ctx.offline.start();
  if (document.readyState === 'complete') startSW(); else window.addEventListener('load', startSW, { once: true });
}
start();
