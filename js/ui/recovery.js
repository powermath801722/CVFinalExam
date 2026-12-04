// js/ui/recovery.js — in-app recovery helpers (docs/troubleshooting.md): interrupted-analysis descriptor, clearing temporary
// processing resources. Nothing here touches IndexedDB (originals, annotations and analyses are never deleted by recovery).
// The job descriptor is tiny ({ imageId, imageName, config, configHash, startedAt }) and lives in localStorage so it survives a
// reload or a closed tab; every storage access is wrapped in try/catch and the app works without it.
import { canonicalJSON, sha256Hex } from '../provenance.js';

export const TROUBLESHOOTING_URL = 'docs/troubleshooting.md';   // published with the site; relative so it works from any subpath
export const JOB_KEY = 'msrl.activeJob';
const HEARTBEAT_MS = 2000, FRESH_MS = 6000;

// A tab id that survives reload (sessionStorage) so a reload mid-job is recognised as "this tab was interrupted".
let memTab = null;
const tabId = () => {
  try { let t = sessionStorage.getItem('msrl.tab'); if (!t) { t = Math.random().toString(36).slice(2) + Date.now().toString(36); sessionStorage.setItem('msrl.tab', t); } return t; }
  catch { return memTab || (memTab = Math.random().toString(36).slice(2)); }
};
let activeRun = null;   // runId of the job running in THIS page right now (never reported as interrupted)

function readRaw() {
  try {
    const d = JSON.parse(localStorage.getItem(JOB_KEY) || 'null');
    return d && d.v === 1 && typeof d.imageId === 'string' && d.config && typeof d.config === 'object' ? d : null;
  } catch { return null; }
}
function write(d) { try { localStorage.setItem(JOB_KEY, JSON.stringify(d)); } catch { /* storage unavailable or full: recovery is best-effort */ } }
export function clearJob() { try { localStorage.removeItem(JOB_KEY); } catch { /* unavailable */ } }

/** The descriptor of an analysis that did not finish, or null. Excludes this page's running job and another tab's live job. */
export function interruptedJob() {
  const d = readRaw();
  if (!d) return null;
  if (d.runId && d.runId === activeRun) return null;
  if (d.tab !== tabId() && Date.now() - (d.heartbeat || 0) < FRESH_MS) return null;   // another tab is still working on it
  return d;
}

/**
 * Persist the descriptor while a job runs. Returns { end(keep) }: call end(false) on success / cancel / non-fatal error and
 * end(true) when the worker died (the descriptor is kept so the interruption can be recovered).
 */
export async function beginJob({ imageId, imageName, config }) {
  if (!imageId) return { end() {} };
  let configHash = null;
  try { configHash = await sha256Hex(canonicalJSON(config)); } catch { /* optional */ }
  const runId = Math.random().toString(36).slice(2);
  activeRun = runId;
  const d = { v: 1, runId, tab: tabId(), imageId, imageName: String(imageName || '').slice(0, 120), config: JSON.parse(JSON.stringify(config)), configHash, startedAt: new Date().toISOString(), heartbeat: Date.now() };
  write(d);
  const timer = setInterval(() => { d.heartbeat = Date.now(); write(d); }, HEARTBEAT_MS);
  return {
    end(keep) {
      clearInterval(timer);
      if (activeRun === runId) activeRun = null;
      if (keep) { d.heartbeat = 0; write(d); } else { const cur = readRaw(); if (!cur || cur.runId === runId) clearJob(); }
    },
  };
}

/** Errors that mean the worker died or lost its state (the job may be worth re-running), as opposed to a refused or invalid job. */
export const isFatalJobError = e => !!e && (e.fatal === true || ['crash', 'worker', 'protocol', 'post'].includes(e.reason));

// ----------------------------------------------------------------------------------------------------- heap + resources
const heapOf = r => (Number.isFinite(r) ? r : r && Number.isFinite(r.heap) ? r.heap : null);
async function measureHeap(vc) {
  try { if (vc.state === 'ready') { const h = heapOf(await vc.memory()); if (h !== null) return h; } } catch { /* fall back to the last known value */ }
  return vc.info && Number.isFinite(vc.info.heap) ? vc.info.heap : null;
}

/**
 * Clear temporary processing resources: drop page-side caches (cached QC results, hand-off results, overlay/label canvases,
 * registered releasers) and restart the worker so the Wasm heap (which never shrinks) is released. Never touches IndexedDB.
 * Returns { ok, reason?, before, after, released }. Heap values are bytes or null when unknown.
 */
export async function clearTemporaryResources(ctx) {
  if (ctx.status.busy) return { ok: false, reason: 'An analysis is running. Cancel it first (or wait for it to finish).' };
  const before = await measureHeap(ctx.vc);
  let released = 0;
  for (const f of [...ctx.releasers]) { try { f(); released++; } catch (e) { console.error(e); } }
  if (ctx.qcCache.size) { released += ctx.qcCache.size; ctx.qcCache.clear(); }
  if (ctx.handoff) { ctx.handoff = null; released++; }
  await ctx.restartEngine('temporary resources cleared by you');
  const after = await measureHeap(ctx.vc);
  return { ok: ctx.vc.state === 'ready', reason: ctx.vc.state === 'ready' ? '' : 'The image engine did not restart; use Restart image engine.', before, after, released };
}
export const mb = b => (Number.isFinite(b) ? `${Math.round(b / 1048576)} MB` : 'unknown');
