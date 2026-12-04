// js/ui/status.js — global status pill (state machine of docs/ux-flows.md §2), live regions, banners (§3), toasts.
// Owner: Juno. One status surface; announcements throttled (§2.4): state change, stage change, job finish only.
import { h, clear, fmt, cleanText, copyText } from './dom.js';
import { TROUBLESHOOTING_URL } from './recovery.js';

/** Banner action → button, or a link (opens in a new tab) when the action has an href. */
const bannerAction = a => (a.href ? h('a', { class: 'btn btn--sm', href: a.href, target: '_blank', rel: 'noopener noreferrer', text: a.label }) : h('button', { type: 'button', class: 'btn btn--sm', text: a.label, on: { click: a.onClick } }));

export const STAGE_LABELS = {
  decode: 'Reading image', channel: 'Selecting channel', background: 'Correcting background', denoise: 'Smoothing',
  clahe: 'Enhancing contrast', threshold: 'Thresholding', morphology: 'Cleaning mask', instance: 'Separating objects',
  measure: 'Measuring objects', qc: 'Checking image quality', preview: 'Preparing preview', done: 'Finishing', queued: 'Queued',
};
/** Notices rendered inside a view, directly below its page header (not in the global banner region). */
export function noticeHost() {
  const el = h('div', { class: 'stack stack--sm', role: 'group', 'aria-label': 'Notices' }), map = new Map();
  const render = () => {
    el.hidden = map.size === 0; clear(el);
    for (const [id, b] of map) el.append(h('div', { class: `callout callout--${b.tone || 'info'}`, 'data-banner': id },
      h('span', { class: 'callout__icon', 'aria-hidden': 'true' }),
      h('div', { class: 'callout__body' }, h('div', { class: 'callout__title', text: b.title }), h('p', { text: b.text }),
        b.actions && b.actions.length ? h('div', { class: 'cluster' }, b.actions.map(a => h('button', { type: 'button', class: 'btn btn--sm', text: a.label, on: { click: a.onClick } }))) : null)));
  };
  render();
  return { el, set(id, spec) { if (spec) map.set(id, spec); else map.delete(id); render(); } };
}
export const stageLabel = k => STAGE_LABELS[k] || (k ? String(k).charAt(0).toUpperCase() + String(k).slice(1) : 'Working');

/** Stages enabled by a config, in pipeline order (for "stage k of n"). */
export function stageList(config) {
  const c = config || {};
  const l = ['decode', 'channel'];
  if (c.background && c.background.method !== 'none') l.push('background');
  if (c.denoise && c.denoise.method !== 'none') l.push('denoise');
  if (c.clahe && c.clahe.enabled) l.push('clahe');
  l.push('threshold', 'morphology', 'instance', 'measure', 'qc', 'preview');
  return l;
}

const STALL_MS = 20000;

export class StatusController {
  /** els: { pill, popover, live, alert, notices, toasts }; hooks: { navigate(hash), restartEngine(), onChange() } */
  constructor(els, hooks = {}) {
    this.els = els; this.hooks = hooks;
    this.engine = 'idle'; this.engineInfo = null; this.engineDetail = {};
    this.error = null;            // sticky error template (never auto-dismissed)
    this.job = null;              // { title, stage, pct, stageList, startedAt, lastProgressAt, stalled, timeoutS }
    this.pending = null;          // { kind:'completed'|'cancelled', message }
    this.cancelHold = false;      // between cancel() and the respawned worker being ready
    this.storage = null;          // storageInfo() when ≥ 80 %
    this.storageDismissed = false;
    this.lastKey = ''; this.lastAnnounce = ''; this.lastStage = null; this.prevBaseKey = 'loading';
    this.banners = new Map();
    this.copiedNote = '';
    this.open = false;
    this._timer = null;
    this._bindPill();
    this.render();
  }

  // ------------------------------------------------------------------------------------------------ engine (VisionClient)
  onClientState(state, detail = {}) {
    this.engine = state; this.engineDetail = detail || {};
    if (state === 'ready' && detail && detail.opencv) this.engineInfo = { ...detail };
    if (state === 'cancelled') { this.cancelHold = true; this.job = null; this.pending = { kind: 'cancelled', message: 'Analysis cancelled. Your images and saved analyses are unchanged; the unfinished result was discarded.' }; }
    if (state === 'ready') { this.cancelHold = false; if (this.job) { /* job result handled by the view */ } }
    if (state === 'processing' && this.job && detail && detail.stage) {
      this.job.stage = detail.stage;
      if (Number.isFinite(detail.pct)) this.job.pct = detail.pct;
      this.job.lastProgressAt = Date.now(); this.job.stalled = false;
    }
    if (state === 'error' && !this.error) {
      const msg = (detail && detail.message) || 'unknown error';
      this.error = this._template(this.engineInfo ? 'worker' : 'init-failed', { message: msg, stage: detail && detail.stage });
    }
    if (state === 'recovering' && detail && detail.reason === 'timeout') this.job = null;
    this.render();
  }
  setEngineInfo(info) { this.engineInfo = info ? { ...this.engineInfo, ...info } : this.engineInfo; this.render(); }
  get engineReady() { return this.engine === 'ready'; }
  get busy() { return !!this.job; }
  /** Human text for why an engine-dependent action is unavailable, or '' when it can run. */
  blockReason() {
    if (this.job) return 'Another analysis is running. Wait for it to finish or cancel it in the status pill.';
    if (this.engine === 'cancelled' || this.engine === 'recovering') return 'Image engine is restarting.';
    if (this.engine === 'error' && !this.engineReady) return 'Image engine is not running. Use Restart engine in the status pill.';
    if (this.engine === 'idle' || this.engine === 'loading') return 'Image engine is still starting.';
    return '';
  }

  // ------------------------------------------------------------------------------------------------ jobs
  startJob({ title, config, timeoutMs = 60000 }) {
    this.error = null; this.pending = null; this.copiedNote = '';
    this.job = { title, stage: 'queued', pct: null, stageList: stageList(config), startedAt: Date.now(), lastProgressAt: Date.now(), stalled: false, timeoutS: Math.round(timeoutMs / 1000) };
    clearInterval(this._timer);
    this._timer = setInterval(() => {
      if (this.job && !this.job.stalled && Date.now() - this.job.lastProgressAt > STALL_MS) { this.job.stalled = true; this.render(); }
    }, 2000);
    this.render();
  }
  /** Per-job title update (compare batch: "i of 10"). */
  updateJob(patch) { if (this.job) { Object.assign(this.job, patch); this.render(); } }
  progress({ stage, pct }) {
    if (!this.job) return;
    if (stage) this.job.stage = stage;
    if (Number.isFinite(pct)) this.job.pct = pct;
    this.job.lastProgressAt = Date.now(); this.job.stalled = false;
    this.render();
  }
  completeJob(message) {
    clearInterval(this._timer);
    this.job = null; this.error = null;
    this.pending = { kind: 'completed', message };
    this.render();
  }
  endJobSilently() { clearInterval(this._timer); this.job = null; this.render(); }
  /** Move Completed / Cancelled to Ready (call on the next user action or navigation, never on a timer). */
  acknowledge() {
    if (this.pending && !(this.pending.kind === 'cancelled' && this.cancelHold)) { this.pending = null; this.render(); }
  }
  userCancel() { this.cancelHold = true; }

  /** Error state. code: see §2.3; vars fill the message; ctx.retry(opts) wires the Retry actions. */
  fail(code, vars = {}, ctx = {}) {
    clearInterval(this._timer);
    this.job = null; this.pending = null; this.copiedNote = '';
    this.error = this._template(code, vars, ctx);
    this.render();
    return this.error;
  }
  clearError() { if (this.error) { this.error = null; this.copiedNote = ''; this.render(); } }

  _template(code, v = {}, ctx = {}) {
    const raw = String(v.message ?? ''), msg = raw.replace(/[.\s]+$/, '');   // msg: no trailing period (templates add their own)
    const T = {
      'init-failed': [`The image engine could not start: ${msg}. Browsing and the archive still work.`, ['restart', 'copy', 'troubleshoot']],
      timeout: [`The analysis stopped responding after ${v.timeoutS ?? 60} s and was stopped. Your stored data is unchanged.`, ['retry1024', 'retry', 'copy']],
      'too-large': [`This image is too large to analyse safely${v.estimateMB ? ` (estimated ${v.estimateMB} MB)` : ''}. Lower the Resolution (longest side) setting or downscale the image. Your stored data is unchanged.`, ['retry1024', 'troubleshoot', 'copy']],
      oom: [`The image engine ran out of memory while ${v.stage ? stageLabel(v.stage).toLowerCase() : 'working'}${v.width ? ` (${v.width} × ${v.height} px)` : ''}. Your stored data is unchanged.`, ['retry1024', 'restart', 'copy']],
      decode: [`“${cleanText(v.name, 60)}” could not be read as an image. The file may be damaged or not a real PNG/JPEG. Check that it opens in another program, or export it again as an 8-bit PNG, then import it again.`, ['troubleshoot', 'dismiss']],
      unsupported: [`“${cleanText(v.name, 60)}” was not imported: ${v.what || 'this format is'} not supported in this version. 8-bit PNG or JPEG only — convert it first, then import it again.`, ['learn-limits']],
      quota: ['Could not save: browser storage is full. Export projects and delete old analyses, then save again. The result is still on screen.', ['export', 'storage']],
      db: [`Could not ${v.verb || 'save'} in the browser archive: ${msg}. Nothing was changed.`, ['retry', 'troubleshoot']],
      'db-interrupted': [`${({ save: 'Saving', delete: 'Deleting', read: 'Reading', import: 'Importing' })[v.verb] || 'The operation'} was interrupted; nothing was changed. Try again.`, ['retry', 'troubleshoot']],
      'import-integrity': [`Import stopped: ${raw}`, ['dismiss']],
      worker: [`The image engine stopped unexpectedly${v.stage ? ` during ${stageLabel(v.stage).toLowerCase()}` : ''}${msg ? ` (${msg})` : ''}. Your stored data is unchanged.`, ['restart', 'copy']],
      integrity: [`${raw} Run Verify archive to see which records are affected.`, ['verify', 'copy']],
      named: [raw, ['copy', 'dismiss']],
    };
    let [message, actions] = T[code] || T.named;
    if (code === 'worker' && ctx && typeof ctx.retry === 'function') actions = ['retry', ...actions];   // a view that can re-run offers Retry (Wren B1)
    return { code, message, stage: v.stage ?? null, actions, ctx, vars: v, time: new Date().toISOString() };
  }

  /** Map any thrown error to an Error-state template; returns null for cancel / restart / dispose (not errors). */
  classify(err, extra = {}) {
    const reason = err && err.reason;
    if (reason === 'cancel' || reason === 'restart' || reason === 'dispose') return null;
    const message = (err && err.message) || String(err);
    const name = err && err.name;
    if (reason === 'timeout') return ['timeout', { ...extra, timeoutS: extra.timeoutS }];
    if (reason === 'too-large' || (err && err.code === 'too-large')) { const m = /(?:is|=)\s*(\d+)\s*MB/.exec(message); return ['too-large', { ...extra, message, estimateMB: m ? Number(m[1]) : null }]; }
    if (/memory|alloc|bad_alloc|out of wasm/i.test(message)) return ['oom', { ...extra, message, stage: (err && err.stage) || extra.stage }];
    if (reason === 'init-timeout' || reason === 'init-failed' || reason === 'spawn') return ['init-failed', { message }];
    if (reason === 'crash' || reason === 'fatal' || reason === 'worker' || reason === 'protocol' || reason === 'post') return ['worker', { ...extra, message, stage: err && err.stage }];
    if (name === 'QuotaExceededError') return ['quota', { message }];
    if (name === 'DecodeError') return ['decode', { name: extra.name }];
    if (name === 'UnsupportedImageError') return ['unsupported', { name: extra.name, what: err.what }];
    if (name === 'IntegrityError') return ['integrity', { message }];
    if (name === 'ImportTooLargeError') return ['import-integrity', { message: message.replace(/^import:\s*/, '') }];
    if (name === 'ExportTooLargeError') return ['named', { message }];
    if (name === 'AbortError' || name === 'InvalidStateError') return ['db-interrupted', { verb: extra.verb }];
    if (name === 'UnsupportedPngError' || name === 'InvalidPngError') return ['named', { message: `${message}. Reference masks must be PNG: convert the mask to a lossless PNG and import it again.` }];
    if (name === 'ImportError') return ['import-integrity', { message: message.replace(/^import:\s*/, '') }];
    if (name === 'NotFoundError' || name === 'TypeError' || name === 'RangeError' || name === 'InvalidStateError' || name === 'AbortError' || name === 'DataError') return ['db', { message, verb: extra.verb }];
    return ['named', { message }];
  }
  failFrom(err, extra = {}, ctx = {}) {
    const c = this.classify(err, extra);
    if (!c) return null;
    return this.fail(c[0], c[1], ctx);
  }

  // ------------------------------------------------------------------------------------------------ storage
  setStorage(info) {
    this.storage = info && info.warning ? info : null;
    this._storageInfo = info;
    this.render();
    const b = this.storage && !this.storageDismissed ? {
      tone: 'warning', title: 'Storage',
      text: `Browser storage is ${Math.round(info.fraction * 100)}% full. Data in this browser can be evicted — export your projects.`,
      actions: [{ label: 'Export projects', onClick: () => this.hooks.navigate('#/archive#export') },
        ...(info.persisted ? [] : [{ label: 'Request persistent storage', onClick: () => this.hooks.requestPersistence && this.hooks.requestPersistence() }])],
      dismissible: true, onDismiss: () => { this.storageDismissed = true; this.render(); },
    } : null;
    this.setBanner('storage', b);
  }

  // ------------------------------------------------------------------------------------------------ derived state
  derive() {
    const e = this.engine;
    if (this.error) {
      return { key: 'error', cls: 'is-error', label: 'Error', detail: '', text: this.error.message, alert: true, actions: this.error.actions, progress: null };
    }
    if (e === 'recovering' && !this.cancelHold) {
      return { key: 'recovering', cls: 'is-recovering', label: 'Recovering', detail: '', text: 'Restarting the image engine after a problem. Your stored data is safe. The parameters on screen are unchanged: use Run again when the engine is ready.', actions: ['retry-last', 'review'], progress: null };
    }
    if (this.job) {
      const j = this.job, n = j.stageList.length;
      const at = j.stageList.indexOf(j.stage);
      if (at >= 0) j.k = at + 1;   // a stage that is switched off (e.g. clahe) keeps the previous k instead of resetting to 1
      const idx = j.stage === 'done' ? n : (j.k || 1);
      const pctTxt = Number.isFinite(j.pct) ? `${Math.round(j.pct)}%` : '';
      const st = stageLabel(j.stage);
      const prog = { pct: Number.isFinite(j.pct) ? Math.round(j.pct) : null, text: `${st}, stage ${Math.min(idx, n)} of ${n}${pctTxt ? `, ${Math.round(j.pct)} percent` : ''}` };
      if (j.stalled) {
        return { key: 'stalled', cls: 'is-processing', label: 'Processing — still working', detail: pctTxt, text: `This step is taking longer than expected (no progress for 20 s). It will be stopped automatically after ${j.timeoutS} s.`, actions: ['keep', 'cancel'], progress: prog };
      }
      return { key: 'processing', cls: 'is-processing', label: `Processing — ${st}${pctTxt ? ' ' + pctTxt : ''}`, stageKey: j.stage, detail: '', text: `${j.title}: ${st} (stage ${Math.min(idx, n)} of ${n}). Images and saved analyses are not affected if you cancel.`, actions: ['cancel'], progress: prog };
    }
    if (this.pending && this.pending.kind === 'cancelled') {
      const t = this.pending.message + (this.cancelHold ? ' Restarting image engine…' : e === 'ready' ? ' Image engine ready.' : '');
      return { key: 'cancelled', cls: 'is-cancelled', label: 'Cancelled', text: t, actions: ['run-again', 'adjust'], progress: null };
    }
    if (this.pending && this.pending.kind === 'completed') {
      return { key: 'completed', cls: 'is-done', label: 'Completed', text: this.pending.message, actions: [], progress: null };
    }
    if (e === 'idle') return { key: 'loading', cls: 'is-loading', label: 'Loading', text: 'Opening MicroScope Research Lab…', actions: [], progress: null };
    if (e === 'loading') return { key: 'init', cls: 'is-init', label: 'Initialising OpenCV', text: 'Preparing the image engine (OpenCV.js). It runs only on this device. You can browse projects and import images meanwhile.', actions: ['browse'], progress: null };
    if (this.storage && !this.storageDismissed) {
      const s = this.storage;
      return { key: 'storage', cls: 'is-warning', label: `Storage ${Math.round(s.fraction * 100)}% full`, text: `Browser storage for this site is ${Math.round(s.fraction * 100)}% full (${fmt.bytes(s.usage)} of ${fmt.bytes(s.quota)}). Data in this browser can be evicted — export your projects.`, actions: ['export', 'storage', ...(s.persisted ? [] : ['persist']), 'dismiss-storage'], progress: null };
    }
    const info = this.engineInfo || {};
    return { key: 'ready', cls: 'is-ready', label: 'Ready', text: `Image engine ready · OpenCV ${info.opencv || '?'} · pipeline ${info.pipelineVersion || '?'}`, actions: [], progress: null };
  }

  // ------------------------------------------------------------------------------------------------ rendering
  render() {
    const d = this.derive();
    const { pill } = this.els;
    pill.className = `status-pill ${d.cls}`;
    pill.dataset.state = d.key;
    const parts = [];
    parts.push(h('span', { class: 'status-pill__icon', 'aria-hidden': 'true' }));
    parts.push(h('span', { class: 'status-pill__label', text: d.label }));
    if (d.detail) parts.push(h('span', { class: 'status-pill__detail', text: d.detail }));
    if (d.progress) {
      const attrs = { class: 'status-pill__progress', max: 100, 'aria-hidden': 'true' };
      if (d.progress.pct !== null) attrs.value = d.progress.pct;
      parts.push(h('progress', attrs));
    }
    pill.replaceChildren(...parts);
    pill.setAttribute('aria-expanded', String(this.open));
    this._renderPopover(d);
    this._syncErrorBanner();
    // announcements (§2.4)
    const stageChanged = d.key === 'processing' && d.stageKey !== this.lastStage;
    this.lastStage = d.key === 'processing' ? d.stageKey : null;
    if (d.key !== this.lastKey || stageChanged) {
      const prevKey = this.lastKey;
      this.lastKey = d.key;
      const quietReady = d.key === 'ready' && !['init', 'cancelled', 'recovering', 'loading', 'error'].includes(prevKey);
      if (!quietReady && !(d.key === 'storage' && prevKey !== 'init' && prevKey !== 'loading')) {
        if (d.alert) this.alert(d.text); else this.announce(d.text);
      }
    }
    if (this.hooks.onChange) this.hooks.onChange(this);
  }

  titlePrefix() { return this.job && Number.isFinite(this.job.pct) ? `(${Math.round(this.job.pct)}%) ` : ''; }

  announce(text) {
    const live = this.els.live;
    const msg = String(text).slice(0, 200);
    if (msg === this.lastAnnounce) { live.textContent = ''; requestAnimationFrame(() => { live.textContent = msg; }); } else live.textContent = msg;
    this.lastAnnounce = msg;
  }
  alert(text) {
    const a = this.els.alert, msg = String(text).slice(0, 300);
    a.textContent = '';
    requestAnimationFrame(() => { a.textContent = msg; });
  }

  _bindPill() {
    const { pill, popover } = this.els;
    pill.addEventListener('click', () => this.togglePopover());
    document.addEventListener('keydown', ev => {
      if (ev.key === 'Escape' && this.open) { ev.preventDefault(); this.togglePopover(false, true); }
    });
    document.addEventListener('click', ev => {
      if (this.open && !popover.contains(ev.target) && !pill.contains(ev.target)) this.togglePopover(false);
    });
  }
  togglePopover(force, refocus) {
    this.open = force === undefined ? !this.open : force;
    this.els.pill.setAttribute('aria-expanded', String(this.open));
    this.els.popover.hidden = !this.open;
    if (this.open) {
      const r = this.els.pill.getBoundingClientRect();
      this.els.popover.style.top = `${Math.round(r.bottom + 6)}px`;
      this.els.popover.style.right = `${Math.max(8, Math.round(window.innerWidth - r.right))}px`;
      this._renderPopover(this.derive());
    }
    if (!this.open && refocus) this.els.pill.focus();
  }

  _actionButton(id) {
    const hk = this.hooks, err = this.error, ctx = (err && err.ctx) || {};
    const B = (label, fn, cls = 'btn btn--sm') => h('button', { type: 'button', class: cls, text: label, on: { click: () => { fn(); } } });
    switch (id) {
      case 'cancel': return B('Cancel', () => hk.cancel && hk.cancel(), 'btn btn--sm btn--secondary');
      case 'keep': return B('Keep waiting', () => { if (this.job) { this.job.lastProgressAt = Date.now(); this.job.stalled = false; this.render(); } });
      case 'restart': return B('Restart engine', () => { this.clearError(); hk.restartEngine && hk.restartEngine(); });
      case 'retry': return B('Retry', () => { const r = ctx.retry; this.clearError(); if (r) this._whenReady(() => r({})); else hk.restartEngine && hk.restartEngine(); }, 'btn btn--sm btn--primary');
      case 'retry1024': return B('Retry at 1024 px', () => { const r = ctx.retry; this.clearError(); if (r) this._whenReady(() => r({ maxSide: 1024 })); else hk.restartEngine && hk.restartEngine(); });
      case 'retry-last': case 'run-again': return B('Run again', () => { this.acknowledge(); hk.runAgain && hk.runAgain(); });
      case 'review': case 'adjust': return B(id === 'adjust' ? 'Adjust parameters' : 'Review parameters', () => { this.acknowledge(); this.togglePopover(false); hk.focusParams && hk.focusParams(); });
      case 'browse': return B('Browse projects', () => { this.togglePopover(false); hk.navigate('#/'); });
      case 'copy': return B('Copy error details', async () => {
        const ok = await copyText(JSON.stringify(this.errorDetails(), null, 2));
        this.copiedNote = ok ? 'Error details copied.' : 'Could not copy to the clipboard.';
        this.render();
      });
      case 'troubleshoot': return B('Open Troubleshooting', () => { this.togglePopover(false); hk.navigate('#/troubleshooting'); });
      case 'learn-limits': return B('Learn why', () => { this.clearError(); this.togglePopover(false); hk.navigate('#/learn/limitations'); });
      case 'export': return B('Export projects', () => { this.clearError(); this.togglePopover(false); hk.navigate('#/archive#export'); });
      case 'storage': return B('Review storage', () => { this.clearError(); this.togglePopover(false); hk.navigate('#/archive#storage'); });
      case 'persist': return B('Request persistent storage', async () => { hk.requestPersistence && await hk.requestPersistence(); });
      case 'dismiss-storage': return B('Dismiss for this session', () => { this.storageDismissed = true; this.setBanner('storage', null); this.render(); });
      case 'verify': return B('Verify archive', () => { this.clearError(); this.togglePopover(false); hk.navigate('#/archive#verify'); });
      case 'dismiss': return B('Dismiss', () => { this.clearError(); this.togglePopover(false, true); });
      default: return null;
    }
  }

  /** Run fn once the engine is ready and idle (a Retry clicked while the engine is still restarting must not be dropped). */
  _whenReady(fn) {
    if (this.engine === 'ready' && !this.job) { fn(); return; }
    this.announce('Waiting for the image engine…');
    this.pending = { kind: 'cancelled', message: 'Waiting for the image engine… the analysis will run again as soon as it is ready.' }; this.cancelHold = true; this.render();
    const t0 = Date.now(), iv = setInterval(() => {
      if (this.engine === 'ready' && !this.job) { clearInterval(iv); this.cancelHold = false; this.pending = null; this.render(); fn(); }
      else if (Date.now() - t0 > 60000) { clearInterval(iv); this.cancelHold = false; this.pending = null; this.render(); this.announce('The image engine did not become ready. Use Restart engine.'); }
    }, 150);
  }

  errorDetails() {
    const e = this.error || {}, i = this.engineInfo || {}, v = e.vars || {};
    return {
      code: e.code ?? null, message: e.message ?? null, stage: e.stage ?? null, opencv: i.opencv ?? null, pipelineVersion: i.pipelineVersion ?? null,
      heapMB: Number.isFinite(i.heap) ? Math.round(i.heap / 1048576) : null, imageWH: v.width ? `${v.width}x${v.height}` : null,
      configHash: v.configHash ?? null, time: e.time ?? new Date().toISOString(),
    };
  }

  /** Engine errors also get a persistent banner (not only the pill popover); it carries the same next actions. */
  _syncErrorBanner() {
    const e = this.error, engine = e && ['init-failed', 'worker', 'oom', 'timeout', 'too-large'].includes(e.code);
    const had = this.banners.has('engine-error');
    if (!engine) { if (had) this.setBanner('engine-error', null); return; }
    const actions = e.actions.map(id => this._actionButton(id)).filter(Boolean).map(btn => ({ label: btn.textContent, onClick: () => btn.click() }));
    actions.push({ label: 'Troubleshooting guide', href: TROUBLESHOOTING_URL });
    const text = e.message + (this.copiedNote ? ` ${this.copiedNote}` : '');
    const prev = this.banners.get('engine-error');
    if (prev && prev.text === text && prev.title === 'Image engine problem') return;
    this.setBanner('engine-error', { tone: 'danger', title: 'Image engine problem', text, actions });
  }

  _renderPopover(d) {
    const pop = this.els.popover;
    if (pop.hidden) return;
    const kids = [h('p', { class: 'text-small', text: d.text })];
    if (d.progress) {
      const attrs = { class: 'progress', max: 100, role: 'progressbar', 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-valuetext': d.progress.text, 'aria-label': 'Analysis progress' };
      if (d.progress.pct !== null) { attrs.value = d.progress.pct; attrs['aria-valuenow'] = d.progress.pct; }
      kids.push(h('progress', attrs));
    }
    if (this.copiedNote) kids.push(h('p', { class: 'text-small text-success', text: this.copiedNote }));
    const acts = (d.actions || []).map(a => this._actionButton(a)).filter(Boolean);
    acts.push(h('button', { type: 'button', class: 'btn btn--sm btn--ghost', text: 'Close', on: { click: () => this.togglePopover(false, true) } }));
    kids.push(h('div', { class: 'cluster' }, acts));
    pop.replaceChildren(...kids);
  }

  // ------------------------------------------------------------------------------------------------ banners (§3)
  /** spec: { tone: info|warning|danger|success, title, text, actions:[{label,onClick}], dismissible, onDismiss } or null to remove. */
  setBanner(id, spec) {
    if (!spec) this.banners.delete(id); else this.banners.set(id, spec);
    this._renderBanners();
  }
  clearScopedBanners() {
    let changed = false;
    for (const k of [...this.banners.keys()]) if (k.startsWith('view:')) { this.banners.delete(k); changed = true; }
    if (changed) this._renderBanners();
  }
  _renderBanners() {
    const root = this.els.notices;
    clear(root);
    for (const [id, b] of this.banners) {
      const acts = (b.actions || []).map(bannerAction);
      if (b.dismissible) acts.push(h('button', { type: 'button', class: 'btn btn--sm btn--ghost', text: 'Dismiss', 'aria-label': `Dismiss: ${b.title}`, on: { click: () => { const keys = [...this.banners.keys()], at = keys.indexOf(id); this.banners.delete(id); if (b.onDismiss) b.onDismiss(); this._renderBanners(); const next = this.els.notices.children[Math.min(at, this.els.notices.children.length - 1)]; const target = next && next.querySelector('button, a'); (target || document.querySelector('#view h1') || document.getElementById('main')).focus(); } } }));
      root.append(h('div', { class: `callout callout--${b.tone || 'info'}`, 'data-banner': id },
        h('span', { class: 'callout__icon', 'aria-hidden': 'true' }),
        h('div', { class: 'callout__body' },
          h('div', { class: 'callout__title', text: b.title }),
          h('p', { text: b.text }),
          acts.length ? h('div', { class: 'cluster' }, acts) : null)));
    }
  }

  // ------------------------------------------------------------------------------------------------ toasts (persist until closed)
  toast({ tone = 'success', title, body, actions = [] }) {
    const t = h('div', { class: `toast toast--${tone}`, role: tone === 'error' ? 'alert' : null, style: null },
      h('span', { class: 'toast__icon', 'aria-hidden': 'true' }),
      h('div', { class: 'toast__title', text: title }),
      h('button', { type: 'button', class: 'btn btn--sm btn--ghost toast__close', 'aria-label': `Dismiss: ${title}`, text: '×', on: { click: () => t.remove() } }),
      body ? h('div', { class: 'toast__body', text: body }) : null,
      actions.length ? h('div', { class: 'toast__actions' }, actions.map(a => h('button', { type: 'button', class: 'btn btn--sm', text: a.label, on: { click: () => { a.onClick(); t.remove(); } } }))) : null);
    t.style.pointerEvents = 'auto';
    this.els.toasts.append(t);
    return t;
  }
}
