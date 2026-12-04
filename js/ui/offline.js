// js/ui/offline.js — offline connectivity UI (masterclass slides 2, 9, 10; D24). Owner: Juno.
//  * Connectivity pill "Offline — working from cached copy" while navigator.onLine is false (#conn-pill, role=status).
//  * "Update available — Reload" banner when a new service worker is waiting (skipWaiting on click, reload on controllerchange).
//  * readiness(): data for Archive > Offline readiness (is the SW active, which cache holds the app, how many files, which version).
// Registration itself lives in js/sw-register.js (Forge). It is imported lazily and defensively, so a missing or failing
// service worker never breaks the app (the app simply runs online-only and the Archive section says so).
import { h } from './dom.js';

const KEY_ASSETS = ['index.html', 'css/app.css', 'js/app.js', 'js/vision/pipeline.js', 'workers/vision.worker.js', 'vendor/opencv-4.12.0/opencv.js'];
const swSupported = () => typeof navigator !== 'undefined' && 'serviceWorker' in navigator;

export function createConnectivity(ctx, { pill, status }) {
  const listeners = new Set();
  const state = { supported: swSupported(), registered: false, registerError: null, waiting: false, online: navigator.onLine !== false };
  let banner = null, regRef = null, swMod = null, lastFocus = null;

  const notify = () => { for (const f of [...listeners]) { try { f(state); } catch (e) { console.error(e); } } };

  // ------------------------------------------------------------------------------------------ online / offline
  function renderOnline() {
    state.online = navigator.onLine !== false;
    if (pill) pill.hidden = state.online;
    notify();
  }
  window.addEventListener('offline', () => { renderOnline(); status.announce('You are offline. Working from the cached copy of the app; saved projects and experiments are still available.'); });
  window.addEventListener('online', () => { renderOnline(); status.announce('Back online.'); });
  renderOnline();

  // ------------------------------------------------------------------------------------------ update banner
  function hideBanner() {
    if (!banner) return;
    const had = banner.contains(document.activeElement);
    banner.remove(); banner = null;
    if (had) { const t = (lastFocus && lastFocus.isConnected ? lastFocus : null) || document.getElementById('main'); if (t) t.focus({ preventScroll: true }); }   // SC 2.4.3: focus never drops to <body>
  }
  function showBanner(reg) {
    state.waiting = true; notify();
    if (banner) return;
    lastFocus = document.activeElement && document.activeElement !== document.body ? document.activeElement : null;
    const reload = h('button', { type: 'button', class: 'btn btn--primary btn--sm update-banner__action', text: 'Reload', on: { click: () => applyUpdate(reg) } });
    banner = h('div', { class: 'update-banner', role: 'status', 'data-testid': 'update-banner' },
      h('span', { class: 'update-banner__icon', 'aria-hidden': 'true' }), h('span', { class: 'update-banner__text', text: 'Update available — Reload' }), h('span', { class: 'text-small', text: 'Reload applies it; unsaved settings on this page are lost.' }), reload,
      h('button', { type: 'button', class: 'btn btn--ghost btn--sm update-banner__later', text: 'Later', on: { click: () => { hideBanner(); status.announce('Update postponed. Archive > Offline readiness has a Reload button, or reload the page later.'); } } }));
    // Early in the DOM (right after the skip link) so keyboard users reach it quickly; it stays fixed at the bottom visually (CSS).
    const skip = document.getElementById('skip-link'); if (skip) skip.after(banner); else document.body.append(banner);
    status.announce('Update available. Use Reload to switch to the new version.');
  }
  function applyUpdate(reg) {
    const r = reg || regRef;
    // sw-register.applyUpdate posts {type:'skipWaiting'} to the waiting worker and reloads once on controllerchange.
    let ok = false;
    try { ok = !!(swMod && typeof swMod.applyUpdate === 'function' && swMod.applyUpdate(r, { reload: true })); } catch { ok = false; }
    if (!ok) location.reload();   // no waiting worker (already activated): a plain reload loads the new files
  }

  // ------------------------------------------------------------------------------------------ registration (Forge: js/sw-register.js)
  async function start() {
    if (!state.supported) { state.registerError = 'Service workers are not available in this browser or context.'; notify(); return; }
    try {
      swMod = await import('../sw-register.js');
      const reg = await swMod.registerServiceWorker({
        onUpdate: r => { regRef = r; showBanner(r); },
        onControllerChange: () => showBanner(regRef),   // another tab applied an update: this tab runs old code under a new worker (Iris S1)
        onReady: info => { state.swInfo = info || null; notify(); },
        onError: e => { state.registerError = String(e && e.message || e); notify(); },
      });
      if (reg) { regRef = reg; state.registered = true; if (reg.waiting && navigator.serviceWorker.controller) showBanner(reg); notify(); }
    } catch (e) { state.registerError = `Service worker registration did not run: ${e && e.message ? e.message : e}`; notify(); }
  }

  // ------------------------------------------------------------------------------------------ readiness (Archive)
  async function readiness() {
    const out = { supported: state.supported, secure: window.isSecureContext, online: navigator.onLine !== false, registered: false, active: false, installing: false, waiting: false,
      controlled: false, scope: null, scriptURL: null, caches: [], files: 0, version: null, assets: [], registerError: state.registerError, cacheApi: 'caches' in window };
    if (state.supported) {
      try {
        const reg = await navigator.serviceWorker.getRegistration();
        if (reg) {
          out.registered = true; out.active = !!reg.active && reg.active.state === 'activated'; out.installing = !!reg.installing; out.waiting = !!reg.waiting;
          out.scope = reg.scope; out.scriptURL = (reg.active || reg.waiting || reg.installing || {}).scriptURL || null;
        }
        out.controlled = !!navigator.serviceWorker.controller;
      } catch (e) { out.registerError = out.registerError || String(e && e.message || e); }
    }
    if (out.cacheApi) {
      try {
        const names = (await caches.keys()).filter(n => n.startsWith('msrl-')).sort();
        for (const name of names) { const c = await caches.open(name); const n = (await c.keys()).length; out.caches.push({ name, files: n, version: name.slice('msrl-'.length) }); out.files += n; }
        const newest = out.caches[out.caches.length - 1]; out.version = newest ? newest.version : null;
        try { const v = swMod && await swMod.getVersion(); if (v) { out.appVersion = v.appVersion; out.precache = v.precache; out.activeCache = v.cache; } } catch { /* worker not controlling yet */ }
        for (const rel of KEY_ASSETS) {
          const urls = [new URL(rel, document.baseURI).href]; if (rel === 'index.html') urls.push(new URL('./', document.baseURI).href);
          let found = false; for (const u of urls) { if (await caches.match(u)) { found = true; break; } }
          out.assets.push({ path: rel, cached: found });
        }
      } catch (e) { out.cacheError = String(e && e.message || e); }
    }
    return out;
  }

  return { state, start, readiness, onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); }, applyUpdate: () => applyUpdate(regRef) };
}
