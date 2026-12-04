// js/sw-register.js — service-worker registration helper (ESM). Owner: Forge. Decision D24, docs/architecture.md §7.4.
// UI wiring (connectivity pill, "Update available — Reload" banner) is Juno's js/ui/offline.js.
//
//   registerServiceWorker({ onUpdate, onOffline, onOnline, onReady, onError, url, scope }) -> Promise<ServiceWorkerRegistration|null>
//     onUpdate(registration)  a new version is installed and WAITING while this page is controlled by the old one
//                             (called at most once per waiting worker; never on the very first install)
//     onReady({ appVersion, cache, precache } | null)   the active service worker controls the page (offline-ready)
//     onOffline() / onOnline()  window offline/online events; onOffline() is also called at start when navigator.onLine is false
//     onError(error)          registration failed; the app keeps working online-only. Resolves null, never rejects.
//     onControllerChange({ initiatedHere, scriptURL })   a NEW service worker took control of this page after it was already
//                             controlled — in EVERY open tab, not only the one that clicked Reload (Iris review S1). The other
//                             tabs still run old modules while lazy imports and a respawned worker would load new files, so the
//                             UI should prompt "The app was updated in another tab — Reload" (or reload when idle).
//                             initiatedHere is true when applyUpdate() was called in this tab (which reloads by itself).
//                             Not called for the first install's clients.claim() (the page had no controller before).
//   applyUpdate(registration, { reload = true }) -> boolean   posts 'skipWaiting' to the waiting worker; reloads once on
//                             controllerchange (only after this call, so the first install's clients.claim() never reloads)
//   checkForUpdate(registration) -> Promise                    registration.update(), errors swallowed (offline)
//   getVersion() -> Promise<{appVersion, release, cache, precache} | null>   asks the controlling worker over a MessageChannel
//
// Registered with updateViaCache:'none' so the browser always revalidates /sw.js with the server (never the HTTP cache).
// Sources: [D] https://developer.mozilla.org/en-US/docs/Web/API/ServiceWorkerContainer/register ;
//          [D] https://developer.mozilla.org/en-US/docs/Web/API/ServiceWorkerRegistration

const supported = () => typeof navigator !== 'undefined' && 'serviceWorker' in navigator && typeof window !== 'undefined' && window.isSecureContext !== false;
const call = (fn, ...a) => { if (typeof fn === 'function') { try { fn(...a); } catch (e) { console.error('sw-register callback threw', e); } } };

export async function registerServiceWorker({ onUpdate, onOffline, onOnline, onReady, onError, onControllerChange, url = 'sw.js', scope = './' } = {}) {
  if (typeof window !== 'undefined') {
    window.addEventListener('offline', () => call(onOffline));
    window.addEventListener('online', () => call(onOnline));
    if (typeof navigator !== 'undefined' && navigator.onLine === false) call(onOffline);
  }
  if (!supported()) { call(onError, new Error('Service workers are not available (needs a secure context: https or localhost).')); return null; }
  // S1: watch for a change of controller in every tab. The first claim (no controller before) is not an update.
  let controlled = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    const was = controlled;
    controlled = true;
    if (!was) return;
    const ctl = navigator.serviceWorker.controller;
    call(onControllerChange, { initiatedHere: localUpdateRequested, scriptURL: ctl ? ctl.scriptURL : null });
  });
  let reg;
  try {
    reg = await navigator.serviceWorker.register(url, { scope, updateViaCache: 'none' });
  } catch (e) {
    call(onError, e);
    return null;
  }
  const notified = new WeakSet();
  const maybeNotify = () => {
    const w = reg.waiting;
    if (w && navigator.serviceWorker.controller && !notified.has(w)) { notified.add(w); call(onUpdate, reg); }
  };
  maybeNotify();
  reg.addEventListener('updatefound', () => {
    const nw = reg.installing;
    if (!nw) return;
    nw.addEventListener('statechange', () => { if (nw.state === 'installed') maybeNotify(); });
  });
  navigator.serviceWorker.ready.then(async () => {
    // ready resolves when a registration has an active worker; the page is controlled after clients.claim().
    if (!navigator.serviceWorker.controller) await new Promise((r) => navigator.serviceWorker.addEventListener('controllerchange', r, { once: true }));
    call(onReady, await getVersion());
  }).catch((e) => call(onError, e));
  return reg;
}

let reloadArmed = false;
let localUpdateRequested = false;
export function applyUpdate(registration, { reload = true } = {}) {
  const w = registration && registration.waiting;
  if (!w) return false;
  localUpdateRequested = true;
  if (reload && !reloadArmed) {
    reloadArmed = true;
    navigator.serviceWorker.addEventListener('controllerchange', () => location.reload(), { once: true });
  }
  w.postMessage({ type: 'skipWaiting' });
  return true;
}

export async function checkForUpdate(registration) {
  try { await (registration || await navigator.serviceWorker.getRegistration()).update(); } catch (_) { /* offline or no registration */ }
}

export function getVersion(timeoutMs = 2000) {
  const ctl = supported() && navigator.serviceWorker.controller;
  if (!ctl) return Promise.resolve(null);
  return new Promise((resolve) => {
    const ch = new MessageChannel();
    const t = setTimeout(() => resolve(null), timeoutMs);
    ch.port1.onmessage = (ev) => { clearTimeout(t); resolve(ev.data || null); };
    ctl.postMessage({ type: 'version' }, [ch.port2]);
  });
}
