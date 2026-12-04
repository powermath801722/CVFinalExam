// js/ui/jobs.js — runs worker jobs through the status state machine, saves analyses, reproduces them.
import * as db from '../db.js';
import { labelsToPngBlob, pngBlobToLabels } from '../labels.js';
import { sha256Hex } from '../provenance.js';
import { describeConfig } from './presets.js';
import { beginJob, isFatalJobError } from './recovery.js';
import { recordJob } from './compute-panel.js';

const HEAP_WARN = 768 * 1048576;
export const timeoutFor = config => (config && config.maxSide >= 4096 ? 180000 : 90000);

/**
 * runAnalysis(ctx, { blob, config, title, width, height, retry }) →
 *   { result } | { cancelled: true } | { error }   (the Error state is already shown for { error })
 * The job stays active on success: the caller MUST end it with status.completeJob(text) or status.endJobSilently().
 */
export async function runAnalysis(ctx, { blob, config, title, width, height, retry, imageId, imageName }) {
  const timeoutMs = timeoutFor(config);
  ctx.vc.timeoutMs = timeoutMs;
  // Interrupted-analysis recovery: a small descriptor is kept while the job runs (cleared on success / cancel / non-fatal error).
  const track = await beginJob({ imageId, imageName, config });
  ctx.status.startJob({ title, config, timeoutMs });
  try {
    const result = await ctx.vc.analyze(blob, config, { onProgress: p => ctx.status.progress(p) });
    track.end(false);
    checkHeap(ctx);
    recordJob(ctx, 'analysis', result);
    return { result };
  } catch (e) {
    if (e && (e.reason === 'cancel' || e.reason === 'restart' || e.reason === 'dispose')) { track.end(false); return { cancelled: true }; }
    const fatal = isFatalJobError(e);
    track.end(fatal);
    ctx.status.failFrom(e, { width, height, stage: e && e.stage, timeoutS: Math.round(timeoutMs / 1000), name: title }, { retry });
    if (fatal && ctx.syncInterrupted) ctx.syncInterrupted();
    return { error: e };
  }
}

export function checkHeap(ctx) {
  const heap = ctx.vc && ctx.vc.info && ctx.vc.info.heap;
  if (Number.isFinite(heap) && heap > HEAP_WARN) {
    ctx.status.setBanner('engine-heap', { tone: 'warning', title: 'High memory use', text: 'High memory use. Restart the engine if analyses slow down.', actions: [{ label: 'Restart engine', onClick: () => ctx.restartEngine() }], dismissible: true });
  } else ctx.status.setBanner('engine-heap', null);
}

/** Persist a result. Throws the db error (callers show it via status.failFrom). */
export async function saveResult(ctx, { image, result, config, note }) {
  const labelsBlob = await labelsToPngBlob(result.labels, result.width, result.height);
  const outputHash = await sha256Hex(result.labels);
  const rec = await db.saveAnalysis({
    imageId: image.id, config: structuredClone(config || result.config), labelsBlob, count: result.count, objects: result.objects,
    qc: result.qc, threshold: result.threshold, scale: result.scale, width: result.width, height: result.height, timings: result.timings,
    versions: { opencv: result.opencv, pipeline: result.pipelineVersion }, outputHash,
    note: note || `Preset: ${describeConfig(result.config || config)}`,
  });
  if (!(await db.getSetting('persistence.requested', false))) {
    await db.setSetting('persistence.requested', true);
    const granted = await db.requestPersistence();
    ctx.status.announce(granted ? 'Persistent storage granted.' : 'The browser kept storage in best-effort mode. Export regularly.');
    rec.__persistNote = granted ? 'Persistent storage granted.' : 'The browser kept storage in best-effort mode. Export regularly.';
  }
  ctx.refreshStorage();
  return rec;
}

export async function loadAnalysisLabels(rec) {
  if (!rec || !rec.labelsBlob) throw new Error('this analysis has no stored labels');
  const r = await pngBlobToLabels(rec.labelsBlob, { mode: 'rgb24' });
  return { labels: r.labels, width: r.width, height: r.height };
}

/** Re-run a saved config on the stored original and compare label hashes (J3). */
export async function reproduce(ctx, rec, image) {
  const title = `Reproducing analysis #${String(rec.id).slice(0, 8)}`;
  const out = await runAnalysis(ctx, { blob: image.blob, config: rec.config, title, width: image.width, height: image.height, imageId: image.id, imageName: image.name });
  if (!out.result) return out;
  const hash = await sha256Hex(out.result.labels);
  const identical = !!rec.outputHash && hash === rec.outputHash;
  let nDiff = 0, pct = 0;
  if (!identical) {
    try {
      const saved = await loadAnalysisLabels(rec);
      const a = saved.labels, b = out.result.labels;
      if (a.length !== b.length) { nDiff = Math.max(a.length, b.length); pct = 100; } else {
        for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) nDiff++;
        pct = (nDiff / a.length) * 100;
      }
    } catch { nDiff = NaN; }
  }
  const info = ctx.vc.info || {};
  const text = identical ? `Reproduced: bit-identical — output hash matches (${hash.slice(0, 8)}).`
    : `Reproduced: not identical — ${Number.isFinite(nDiff) ? nDiff : 'unknown'} pixels differ (${Number.isFinite(pct) ? pct.toFixed(3) : '?'}%). Environment: ${navigator.userAgent.split(' ').slice(-2).join(' ')}, OpenCV ${info.opencv || '?'}.`;
  ctx.status.completeJob(text);
  return { identical, hash, nDiff, pct, text, result: out.result };
}
