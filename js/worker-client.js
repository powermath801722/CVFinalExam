// MicroScope Research Lab — VisionClient (ESM). Owner: Forge. Contract: docs/architecture.md §3.
// The only module that touches the Worker object. Promise RPC with ids, one job at a time, init timeout, per-job watchdog,
// cancel/restart = terminate + respawn, error/messageerror recovery.
//
// States: 'idle' | 'loading' | 'ready' | 'processing' | 'cancelled' | 'error' | 'recovering'
// onState(state, detail) is called on every transition and, while processing, on every progress message
// (detail = { stage, pct }). Typical sequences:
//   init:      idle → loading → ready
//   job:       ready → processing (×progress) → ready
//   job error: processing → error {message, stage} → ready            (worker still healthy)
//   cancel():  processing → cancelled → recovering → ready
//   watchdog:  processing → recovering {reason:'timeout'} → ready
//   crash:     → error {message} (worker discarded; the next call respawns it)

const ERR = (message, reason, extra) => Object.assign(new Error(message), { reason }, extra || {});

export class VisionClient {
  constructor({ url = 'workers/vision.worker.js', timeoutMs = 60000, initTimeoutMs = 45000, onState = () => {} } = {}) {
    this.url = url;
    this.timeoutMs = timeoutMs;
    this.initTimeoutMs = initTimeoutMs;
    this.onState = typeof onState === 'function' ? onState : () => {};
    this.state = 'idle';
    this.info = null;
    this._worker = null;
    this._nextId = 1;
    this._pending = new Map();   // id -> { resolve, reject, timer, onProgress, kind }
    this._queue = [];            // jobs waiting for the worker
    this._current = null;        // job currently in the worker
    this._initPromise = null;
    this._epoch = 0;             // bumps on every terminate; stale callbacks compare against it
    this._disposed = false;
  }

  // ---------------- public API ----------------
  init() {
    if (this._disposed) return Promise.reject(ERR('disposed', 'dispose'));
    if (this._initPromise) return this._initPromise;
    if (this._worker && this.info) return Promise.resolve(this.info);
    this._setState(this.state === 'recovering' ? 'recovering' : 'loading');
    const p = new Promise((resolve, reject) => {
      let w;
      try { w = this._spawn(); } catch (e) {
        this._setState('error', { message: String(e && e.message || e) });
        reject(ERR('Could not start worker: ' + (e && e.message || e), 'spawn'));
        return;
      }
      const id = this._nextId++;
      const fail = (e) => {            // init failed: discard worker, reject queued jobs too
        this._kill();
        this._setState('error', { message: e.message, stage: e.stage });
        reject(e);
        this._failQueue(ERR('worker failed to initialise: ' + e.message, 'init-failed'));
      };
      const timer = setTimeout(() => {
        if (!this._pending.delete(id)) return;
        fail(ERR(`init timeout after ${this.initTimeoutMs} ms`, 'init-timeout'));
      }, this.initTimeoutMs);
      this._pending.set(id, {
        kind: 'init', timer,
        resolve: (msg) => {
          this.info = { opencv: msg.opencv, pipelineVersion: msg.pipelineVersion, heap: msg.heap };
          this._setState('ready', { ...this.info });
          resolve(this.info);
          this._pump();
        },
        reject: fail,
        rawReject: reject,             // used by cancel/crash, which already killed the worker
      });
      w.postMessage({ id, type: 'init' });
    });
    this._initPromise = p;
    p.catch(() => { if (this._initPromise === p) this._initPromise = null; });
    return p;
  }

  async analyze(source, config, { onProgress, transfer = false } = {}) {
    return this._enqueue('analyze', source, config, onProgress, transfer);
  }

  async qc(source, config, { transfer = false } = {}) {
    return this._enqueue('qc', source, config, null, transfer);
  }

  memory() {
    return this._enqueue('memory', null, null, null, false);
  }

  cancel() { this._abortAll('cancelled', 'cancel', 'cancelled'); }

  restart() { this._abortAll('restart', 'restart', null); }

  dispose() {
    this._disposed = true;
    this._kill();
    this._rejectEverything(ERR('disposed', 'dispose'));
    this._initPromise = null;
    this.info = null;
    this._setState('idle');
  }

  // ---------------- internals ----------------
  _setState(state, detail) {
    this.state = state;
    try { this.onState(state, detail || {}); } catch (e) { console.error('VisionClient onState handler threw', e); }
  }

  _spawn() {
    const w = new Worker(this.url); // classic worker (uses importScripts)
    const epoch = this._epoch;
    w.onmessage = (ev) => { if (epoch === this._epoch) this._onMessage(ev.data); };
    w.onerror = (ev) => {
      if (epoch !== this._epoch) return;
      if (ev && typeof ev.preventDefault === 'function') ev.preventDefault();
      this._crash('Worker error: ' + ((ev && ev.message) || 'script failed to load or threw (check CSP and paths)'));
    };
    w.onmessageerror = () => { if (epoch === this._epoch) this._crash('Worker message could not be deserialised (messageerror)'); };
    this._worker = w;
    return w;
  }

  _kill() {
    this._epoch++;
    if (this._worker) { try { this._worker.terminate(); } catch (_) {} }
    this._worker = null;
    this.info = null;
    this._initPromise = null;
  }

  _onMessage(msg) {
    if (!msg || typeof msg !== 'object') return;
    const p = this._pending.get(msg.id);
    if (!p) return;
    if (msg.type === 'progress') {
      if (p.onProgress) { try { p.onProgress({ stage: msg.stage, pct: msg.pct }); } catch (e) { console.error(e); } }
      if (this.state === 'processing') this._setState('processing', { stage: msg.stage, pct: msg.pct });
      return;
    }
    clearTimeout(p.timer);
    this._pending.delete(msg.id);
    if (msg.type === 'error') {
      const e = ERR(msg.message || 'worker error', 'worker', { stage: msg.stage });
      p.reject(e);
      return;
    }
    if (msg.type === 'ready' || msg.type === 'result') {
      if (typeof msg.heap === 'number' && this.info) this.info.heap = msg.heap;
      p.resolve(msg);
      return;
    }
    p.reject(ERR('Unexpected worker message type: ' + msg.type, 'protocol'));
  }

  _enqueue(type, source, config, onProgress, transfer) {
    if (this._disposed) return Promise.reject(ERR('disposed', 'dispose'));
    return new Promise((resolve, reject) => {
      this._queue.push({ type, source, config, onProgress, transfer, resolve, reject });
      this._pump();
    });
  }

  async _pump() {
    if (this._current || !this._queue.length) return;
    const job = this._queue.shift();
    this._current = job;
    let payload, transfer = [];
    try {
      if (job.type !== 'memory') ({ payload, transfer } = await toPayload(job.source, job.transfer));
      if (job.aborted) { closeTransfer(transfer); return; }
      if (!this._worker || !this.info) await this.init();
      if (job.aborted) { closeTransfer(transfer); return; }
    } catch (e) {
      closeTransfer(transfer);
      if (this._current === job) this._current = null;
      if (!job.aborted) job.reject(e);
      this._pump();
      return;
    }
    const id = this._nextId++;
    const timer = setTimeout(() => this._watchdog(id), this.timeoutMs);
    job.id = id;
    this._pending.set(id, {
      kind: 'job', timer, onProgress: job.onProgress,
      resolve: (msg) => { this._finishJob(job); this._setState('ready', { heap: msg.heap }); job.resolve(msg.result); this._pump(); },
      reject: (e) => {
        this._finishJob(job);
        if (e.reason === 'worker') { this._setState('error', { message: e.message, stage: e.stage }); this._setState('ready', {}); }
        job.reject(e);
        this._pump();
      },
    });
    this._setState('processing', { stage: 'queued', pct: 0, type: job.type });
    try {
      this._worker.postMessage({ id, type: job.type, ...(payload || {}), config: job.config || {} }, transfer);
    } catch (e) {
      clearTimeout(timer);
      this._pending.delete(id);
      this._finishJob(job);
      closeTransfer(transfer);
      this._setState('ready', {});
      job.reject(ERR('Could not post job to worker: ' + (e && e.message || e), 'post'));
      this._pump();
    }
  }

  _finishJob(job) { if (this._current === job) this._current = null; }

  _watchdog(id) {
    const p = this._pending.get(id);
    if (!p) return;
    this._pending.delete(id);
    const job = this._current;
    if (job) job.aborted = true;
    this._kill();
    this._recover('timeout');          // state 'recovering' first, then re-init (the next queued job waits for it)
    p.reject(ERR('timeout: worker restarted', 'timeout'));
  }

  _abortAll(message, reason, stateName) {
    const hadWorker = !!this._worker || !!this._current || this._queue.length > 0;
    this._kill();
    this._rejectEverything(ERR(message, reason));
    if (stateName) this._setState(stateName, { reason });
    if (hadWorker || reason === 'restart') this._recover(reason);
    else this._setState('idle');
  }

  _recover(reason) {
    if (this._disposed) return;
    this._setState('recovering', { reason });
    this.init().catch(() => { /* state already 'error' */ });
  }

  _crash(message) {
    this._kill();
    this._rejectEverything(ERR(message, 'crash'));
    this._setState('error', { message });
  }

  _failQueue(err) {
    const q = this._queue.splice(0);
    for (const j of q) j.reject(err);
  }

  _rejectEverything(err) {
    const cur = this._current;
    this._current = null;
    const pend = [...this._pending.values()];
    this._pending.clear();
    for (const p of pend) {
      clearTimeout(p.timer);
      if (p.kind === 'init') { try { p.rawReject(err); } catch (_) {} }
    }
    if (cur) { cur.aborted = true; try { cur.reject(err); } catch (_) {} }
    this._failQueue(err);
  }
}

// ---------------- helpers ----------------
const BITMAP_OPTS = { premultiplyAlpha: 'none', colorSpaceConversion: 'none' };

async function toPayload(source, transferOwned) {
  if (source == null) throw ERR('No image source given', 'input');
  if (typeof ImageBitmap !== 'undefined' && source instanceof ImageBitmap) {
    // Transfer the caller's bitmap only if asked; otherwise transfer a copy so the caller can reuse it (e.g. Compare view).
    const bmp = transferOwned ? source : await createImageBitmap(source);
    return { payload: { bitmap: bmp }, transfer: [bmp] };
  }
  if (typeof Blob !== 'undefined' && source instanceof Blob) {
    const bmp = await createImageBitmap(source, BITMAP_OPTS);
    return { payload: { bitmap: bmp }, transfer: [bmp] };
  }
  if (typeof ImageData !== 'undefined' && source instanceof ImageData) {
    const bmp = await createImageBitmap(source, BITMAP_OPTS);
    return { payload: { bitmap: bmp }, transfer: [bmp] };
  }
  if (source && source.data && source.width > 0 && source.height > 0) {
    // Plain {data,width,height}: structured-cloned (copied); transferred only when the caller passes { transfer: true }.
    const imageData = { data: source.data, width: source.width, height: source.height };
    return { payload: { imageData }, transfer: transferOwned && source.data.buffer ? [source.data.buffer] : [] };
  }
  throw ERR('Unsupported image source (expected ImageBitmap, ImageData, Blob or {data,width,height})', 'input');
}

function closeTransfer(list) {
  for (const t of list || []) if (typeof ImageBitmap !== 'undefined' && t instanceof ImageBitmap) { try { t.close(); } catch (_) {} }
}
