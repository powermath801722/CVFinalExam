// MicroScope Research Lab — VisionClient (ESM). Owner: Forge. Contract: docs/architecture.md §3; semantics:
// docs/notes/worker-client-api.md. The only module that touches the Worker object. Promise RPC with ids, one job at a time,
// init timeout, per-job watchdog (scaled by pixel count), cancel/restart = terminate + respawn (coalesced), fatal-error
// restart, error/messageerror recovery, D15 pre-flight size refusal before any Wasm call.
//
// States: 'idle' | 'loading' | 'ready' | 'processing' | 'cancelled' | 'error' | 'recovering'
// onState(state, detail) is called on every transition and, while processing, on every progress message
// (detail = { stage, pct }). Typical sequences:
//   init:      idle → loading → ready
//   job:       ready → processing (×progress) → ready
//   job error: processing → error {message, stage} → ready                 (worker still healthy)
//   fatal:     processing → error {message, stage, fatal:true} → recovering → ready   (worker restarted)
//   cancel():  processing → cancelled → recovering → ready
//   watchdog:  processing → recovering {reason:'timeout'} → ready
//   crash:     → error {message} (worker discarded; the next call respawns it)
//
// Masterclass additions (D21/D22, docs/architecture.md §7.2):
//   edges(source, opts, { onProgress, transfer }) -> Promise<{edges: Uint8Array (w·h, 0/255), width, height, scale, edgeFraction,
//     timings, opts, preview: ImageBitmap (cv.imshow output; caller closes it), previewVia, transferMs, transfer,
//     steps? = {imread, cvtColor, blur, canny} → {data: Uint8ClampedArray RGBA, width, height} (≤ 160 px thumbnails; buffers
//     transferred by the worker; absent when the pipeline does not provide them)}>
//   info.startup = { scriptFetchMs, scriptEvalMs, wasmCompileInitMs, fetchCompileInitMs, pipelineLoadMs, firstReadyMs,
//     workerBootMs, importScriptsMs, opencvTransferSize, opencvFromServiceWorker  (worker clock, ms since worker creation),
//     clientInitMs (main thread: new Worker → ready received) }
//   info.api = { checked: [names], available: [names], missing: [names], kinds: {name: 'function'|'class'|'constant'}, opencv, listProvided }
//     (slide 6, audit N11): every name in MSRLPipeline.OPENCV_FUNCTIONS_USED checked against the loaded build at worker init;
//     null if the worker sent none. Refreshed on every (re)spawn.
//   Per job (slide 5 "copies cost time"): result.transferMs = toWorkerMs + toMainMs for analyze and edges results, and
//   result.transfer = { prepareMs, postCallMs, toWorkerMs, decodeMs, toMainMs, transferMs, roundTripMs }; client.lastJob holds the
//   same for every job type (incl. qc/memory). toWorkerMs/toMainMs compare performance.timeOrigin + now() across threads.

const ERR = (message, reason, extra) => Object.assign(new Error(message), { reason }, extra || {});

// D15 limits (mirrored in workers/vision.worker.js; keep in sync). Footprint coefficients recalibrated in D15 amendment 2
// (Forge, K8) from the measured sbrk high-water mark of pipeline 1.1.0 on a fresh module per case (docs/performance-report.md §5):
//   original-size copies (RGBA Mat + grey)      5.0 B per original px      (exact allocation count: NO margin)
//   analysis-size work, any non-gaussianDivide  42–46 B per analysis px    (typical 42–44; worst config incl. invert + close 46)
//   gaussianDivide adds five 32F temporaries    ≈ +19–20 B per analysis px (worst config 65 total)
//   static data + break at init                 6.8 MiB
// Typical and worst-CONFIG accepted jobs peak ≤ 858 MiB (the 900 MB limit). Known pathological CONTENT exceeds the estimate:
// ~N/4 isolated 1-px objects cost +36 B per component (stats + centroids), c ≈ 49 B/px, 870.8 MiB at 4096² vs 856 MiB
// estimated (K16, Iris N1). No pre-flight term can see the object count; safety there rests on the hard headroom to the build's
// fixed 1024 MiB WebAssembly.Memory maximum (≥ 153 MiB in every measured case; no trimming, the break never shrinks).
// The same hard headroom covers the zero-margin original-size term (12971²@1024 worst config: Chromium peak 855.0 vs estimate 858.3 MiB).
export const LIMITS = Object.freeze({
  maxRgbaBytes: 768 * 1024 * 1024,      // width·height·4
  maxFootprintBytes: 900 * 1000 * 1000, // baseBytes + 5·W·H + (48 [+22 gaussianDivide])·w·h  (w×h = analysis size after maxSide)
  baseBytes: 8 * 1024 * 1024,           // static data + initial break (measured 6.77 MiB)
  bytesPerAnalysisPx: 48,               // measured 42–46 by config (49 for pathological 1-px-object content, K16); was 22 (K8)
  bytesPerAnalysisPxGaussianDivide: 22, // added when background.method === 'gaussianDivide' (measured ≈ 19–20)
  bytesPerOriginalPx: 5,                // exact (RGBA 4 + grey 1); no margin — covered by the hard headroom
  wasmHeapMaxBytes: 1024 * 1024 * 1024, // fixed maximum of the vendored build's WebAssembly.Memory (information)
  defaultMaxSide: 2048,                 // pipeline DEFAULT_CONFIG.maxSide
  maxMaxSide: 4096,                     // pipeline PARAM_SCHEMA.maxSide upper clamp (D15c)
  heapWarnBytes: 768 * 1024 * 1024,     // docs/14: warn above 768 MB; the Wasm heap never shrinks → restart()
});
const HINT = ' — try a smaller maxSide or downscale the image';

/** Estimated peak Wasm footprint in bytes (D15 amendment 2). `config` is optional; only background.method matters. */
export function estimateFootprint(width, height, aw, ah, config) {
  const gdiv = !!(config && config.background && config.background.method === 'gaussianDivide');
  const perA = LIMITS.bytesPerAnalysisPx + (gdiv ? LIMITS.bytesPerAnalysisPxGaussianDivide : 0);
  return LIMITS.baseBytes + LIMITS.bytesPerOriginalPx * width * height + perA * aw * ah;
}

/**
 * Pure pre-flight. Returns { aw, ah, analysisPixels, estimatedBytes } or throws Error{reason:'too-large', code:'too-large',
 * stage:'preflight'}. `config` (optional, 4th argument) selects the gaussianDivide coefficient; without it the pipeline
 * default (top-hat) is assumed — the client always passes the job's config, so jobs are always checked with the right one.
 */
export function preflight(width, height, maxSide, config) {
  const ms = Number.isFinite(maxSide) ? Math.min(LIMITS.maxMaxSide, Math.max(64, Math.round(maxSide))) : LIMITS.defaultMaxSide;
  const rgba = width * height * 4;
  const tooLarge = (m) => ERR(m, 'too-large', { code: 'too-large', stage: 'preflight', name: 'ImageTooLargeError' });
  if (rgba > LIMITS.maxRgbaBytes)
    throw tooLarge(`Image too large for in-browser analysis: ${width}×${height} RGBA = ${Math.round(rgba / 2 ** 20)} MiB (limit 768 MiB). Downscale the image before importing it.`);
  const big = Math.max(width, height), f = big > ms ? ms / big : 1;
  const aw = Math.max(1, Math.round(width * f)), ah = Math.max(1, Math.round(height * f));
  const est = estimateFootprint(width, height, aw, ah, config);
  if (est > LIMITS.maxFootprintBytes) {
    const gd = config && config.background && config.background.method === 'gaussianDivide' ? ', Gaussian-divide background' : '';
    throw tooLarge(`Estimated Wasm memory for this analysis is ${Math.round(est / 1e6)} MB (${width}×${height}, analysed at ${aw}×${ah}${gd}; limit 900 MB)${HINT}.`);
  }
  return { aw, ah, analysisPixels: aw * ah, estimatedBytes: est };
}

export class VisionClient {
  constructor({ url = 'workers/vision.worker.js', timeoutMs = 60000, initTimeoutMs = 45000, timeoutPerMegapixelMs = 10000, onState = () => {} } = {}) {
    this.url = url;
    this.timeoutMs = timeoutMs;                     // floor of the per-job watchdog
    this.timeoutPerMegapixelMs = timeoutPerMegapixelMs; // watchdog = max(timeoutMs, this × analysis megapixels); 0 disables scaling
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
    this._recoverScheduled = false;
    this._disposed = false;
    this.lastJob = null;         // { type, prepareMs, postCallMs, toWorkerMs, decodeMs, toMainMs, transferMs, roundTripMs }
  }

  // ---------------- public API ----------------
  init() {
    if (this._disposed) return Promise.reject(ERR('disposed', 'dispose'));
    if (this._initPromise) return this._initPromise;
    if (this._worker && this.info) return Promise.resolve(this.info);
    this._setState(this.state === 'recovering' ? 'recovering' : 'loading');
    const p = new Promise((resolve, reject) => {
      let w;
      const tSpawn = performance.now();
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
          const startup = msg.startup && typeof msg.startup === 'object' ? { ...msg.startup } : {};
          startup.clientInitMs = performance.now() - tSpawn;
          const api = msg.api && typeof msg.api === 'object' ? msg.api : null;
          this.info = { opencv: msg.opencv, pipelineVersion: msg.pipelineVersion, heap: msg.heap, startup, api };
          this._noteHeap(msg.heap);
          this._setState('ready', { ...this.info });
          resolve(this.info);
          this._pump();
        },
        reject: fail,
        rawReject: reject,             // used by cancel/crash, which already killed the worker
      });
      w.postMessage({ id, type: 'init', sentAt: absNow() });
    });
    this._initPromise = p;
    p.catch(() => { if (this._initPromise === p) this._initPromise = null; });
    return p;
  }

  analyze(source, config, { onProgress, transfer = false } = {}) {
    return this._enqueue('analyze', source, config, onProgress, transfer);
  }

  qc(source, config, { transfer = false } = {}) {
    return this._enqueue('qc', source, config, null, transfer);
  }

  /** Edge Lab (D22): imread(OffscreenCanvas) → cvtColor → GaussianBlur → Canny → imshow, in the worker. Same pre-flight,
   *  watchdog, cancel and fatal semantics as analyze(). The resolved preview ImageBitmap belongs to the caller (close() it). */
  edges(source, opts, { onProgress, transfer = false } = {}) {
    return this._enqueue('edges', source, opts, onProgress, transfer);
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

  _noteHeap(heap) {
    if (typeof heap !== 'number' || !this.info) return;
    this.info.heap = heap;
    this.info.heapHigh = heap > LIMITS.heapWarnBytes;
    this.info.heapWarning = this.info.heapHigh
      ? `Wasm heap is ${Math.round(heap / 2 ** 20)} MB and cannot shrink; call restart() (Reset worker) to release it.`
      : null;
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
    const recvAt = absNow();
    if (typeof msg.heap === 'number') this._noteHeap(msg.heap);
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
      const extra = { stage: msg.stage, code: msg.code, fatal: !!msg.fatal };
      p.reject(msg.fatal ? ERR(msg.message || 'fatal worker error', 'fatal', extra)
        : ERR(msg.message || 'worker error', msg.code === 'too-large' ? 'too-large' : 'worker', extra));
      return;
    }
    if (msg.type === 'ready' || msg.type === 'result') { msg.recvAt = recvAt; p.resolve(msg); return; }
    p.reject(ERR('Unexpected worker message type: ' + msg.type, 'protocol'));
  }

  _enqueue(type, source, config, onProgress, transfer) {
    if (this._disposed) return Promise.reject(ERR('disposed', 'dispose'));
    const job = { type, config: config || {}, onProgress, transfer };
    // N1: snapshot the source NOW (createImageBitmap / copy start synchronously), so later caller mutation/close is harmless.
    // D15: refuse oversize inputs before any copy, transfer or Wasm call.
    if (type !== 'memory') {
      try {
        const dims = knownDims(source);
        if (dims) job.analysis = preflight(dims.width, dims.height, maxSideOf(config), config);
        const tPrep = performance.now();
        job.payload = toPayload(source, transfer).then((r) => { job.prepareMs = performance.now() - tPrep; return r; });
        job.payload.catch(() => {});
      } catch (e) {
        return Promise.reject(e);
      }
    }
    return new Promise((resolve, reject) => {
      job.resolve = resolve; job.reject = reject;
      this._queue.push(job);
      this._pump();
    });
  }

  _pump() {
    this._pumpAsync().catch((e) => console.error('VisionClient internal error', e));   // N3: terminal catch
  }

  async _pumpAsync() {
    if (this._current || !this._queue.length) return;
    const job = this._queue.shift();
    this._current = job;
    let payload, transfer = [];
    try {
      if (job.payload) {
        ({ payload, transfer } = await job.payload);
        if (!job.analysis) job.analysis = preflight(payload.width, payload.height, maxSideOf(job.config), job.config); // Blob: dims known after decode
      }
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
    const timeout = this._jobTimeout(job);
    const timer = setTimeout(() => this._watchdog(id), timeout);
    job.id = id;
    this._pending.set(id, {
      kind: 'job', timer, onProgress: job.onProgress,
      resolve: (msg) => {
        this._finishJob(job);
        const t = msg.timing || {};
        const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
        const toWorkerMs = num(t.toWorkerMs), toMainMs = num(t.replyAt) === null ? null : msg.recvAt - t.replyAt;
        const cost = { type: job.type, prepareMs: num(job.prepareMs), postCallMs: num(job.postCallMs), toWorkerMs, decodeMs: num(t.decodeMs), toMainMs,
          transferMs: toWorkerMs === null || toMainMs === null ? null : toWorkerMs + toMainMs, roundTripMs: num(job.sentAt) === null ? null : msg.recvAt - job.sentAt };
        this.lastJob = cost;
        const result = msg.result;
        if ((job.type === 'analyze' || job.type === 'edges') && result && typeof result === 'object') {
          result.transferMs = cost.transferMs;
          result.transfer = { ...cost };
        }
        this._setState('ready', { heap: msg.heap, heapWarning: this.info && this.info.heapWarning || null });
        job.resolve(result);
        this._pump();
      },
      reject: (e) => {
        this._finishJob(job);
        if (e.reason === 'fatal') {
          // B1: the Wasm module may be poisoned → never report 'ready' on it; terminate + respawn, then reject.
          this._setState('error', { message: e.message, stage: e.stage, fatal: true });
          this._kill();
          this._recover('fatal');
        } else if (e.reason === 'worker' || e.reason === 'too-large') {
          this._setState('error', { message: e.message, stage: e.stage }); this._setState('ready', {});
        }
        job.reject(e);
        this._pump();
      },
    });
    this._setState('processing', { stage: 'queued', pct: 0, type: job.type });
    try {
      const { width: _w, height: _h, ...wire } = payload || {};
      const msg = { id, type: job.type, ...wire, config: job.config };
      if (job.type === 'edges') msg.opts = job.config;
      const t0 = performance.now();
      job.sentAt = msg.sentAt = absNow();
      this._worker.postMessage(msg, transfer);
      job.postCallMs = performance.now() - t0;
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

  /** N8: watchdog = max(timeoutMs, timeoutPerMegapixelMs × analysis megapixels). */
  _jobTimeout(job) {
    const mp = job.analysis ? job.analysis.analysisPixels / 1e6 : 0;
    return Math.max(this.timeoutMs, (this.timeoutPerMegapixelMs || 0) * mp);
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
    const hadWorker = !!this._worker || !!this._current || this._queue.length > 0 || this._recoverScheduled;
    this._kill();
    this._rejectEverything(ERR(message, reason));
    if (stateName) this._setState(stateName, { reason });
    if (hadWorker || reason === 'restart') this._recover(reason);
    else this._setState('idle');
  }

  /** N2: coalesced — any number of synchronous cancel/restart/fatal calls spawn at most one new worker. */
  _recover(reason) {
    if (this._disposed) return;
    this._setState('recovering', { reason });
    if (this._recoverScheduled) return;
    this._recoverScheduled = true;
    queueMicrotask(() => {
      this._recoverScheduled = false;
      if (this._disposed) return;
      this.init().catch(() => { /* state already 'error' */ });
    });
  }

  _crash(message) {
    this._kill();
    this._rejectEverything(ERR(message, 'crash'));
    this._setState('error', { message });
  }

  _failQueue(err) {
    const q = this._queue.splice(0);
    for (const j of q) { closePayload(j); j.reject(err); }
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
/** Cross-thread comparable clock (ms): both threads share the wall-clock base of performance.timeOrigin. */
function absNow() { return performance.timeOrigin + performance.now(); }
const BITMAP_OPTS = { premultiplyAlpha: 'none', colorSpaceConversion: 'none' };

function maxSideOf(config) {
  const m = config && config.maxSide;
  return typeof m === 'number' && Number.isFinite(m) ? Math.min(LIMITS.maxMaxSide, Math.max(64, Math.round(m))) : LIMITS.defaultMaxSide;
}

function isPlain(source) {
  return source && typeof source === 'object' && !(typeof Blob !== 'undefined' && source instanceof Blob)
    && !(typeof ImageBitmap !== 'undefined' && source instanceof ImageBitmap)
    && !(typeof ImageData !== 'undefined' && source instanceof ImageData);
}

/** N4: strict validation of plain {data,width,height}. */
function checkPlain(source) {
  const { data, width, height } = source;
  if (!(Number.isSafeInteger(width) && Number.isSafeInteger(height) && width > 0 && height > 0))
    throw ERR('Image width and height must be positive safe integers', 'input', { stage: 'decode' });
  if (!(data instanceof Uint8ClampedArray || data instanceof Uint8Array))
    throw ERR('Image data must be a Uint8ClampedArray or Uint8Array (RGBA)', 'input', { stage: 'decode' });
  if (data.length !== width * height * 4)
    throw ERR(`Image data length ${data.length} != width*height*4 (${width * height * 4})`, 'input', { stage: 'decode' });
}

function knownDims(source) {
  if (source == null) throw ERR('No image source given', 'input');
  if (typeof Blob !== 'undefined' && source instanceof Blob) return null;     // known only after decode
  if ((typeof ImageBitmap !== 'undefined' && source instanceof ImageBitmap) || (typeof ImageData !== 'undefined' && source instanceof ImageData)) {
    if (!source.width || !source.height) throw ERR('Image is empty or the ImageBitmap was already closed', 'input', { stage: 'decode' });
    return { width: source.width, height: source.height };
  }
  if (isPlain(source)) { checkPlain(source); return { width: source.width, height: source.height }; }
  throw ERR('Unsupported image source (expected ImageBitmap, ImageData, Blob or {data,width,height})', 'input');
}

/** Starts the snapshot synchronously (createImageBitmap / copy are invoked before the first await). */
async function toPayload(source, transferOwned) {
  if (typeof ImageBitmap !== 'undefined' && source instanceof ImageBitmap) {
    // Transfer the caller's bitmap only if asked; otherwise transfer a copy so the caller can reuse it (e.g. Compare view).
    const bmp = transferOwned ? source : await createImageBitmap(source);
    return { payload: { bitmap: bmp, width: bmp.width, height: bmp.height }, transfer: [bmp] };
  }
  if ((typeof Blob !== 'undefined' && source instanceof Blob) || (typeof ImageData !== 'undefined' && source instanceof ImageData)) {
    const bmp = await createImageBitmap(source, BITMAP_OPTS);
    return { payload: { bitmap: bmp, width: bmp.width, height: bmp.height }, transfer: [bmp] };
  }
  // Plain {data,width,height}: copied now (snapshot) and the copy transferred; with { transfer: true } the caller's buffer is moved.
  const own = transferOwned && source.data.byteOffset === 0 && source.data.byteLength === source.data.buffer.byteLength;
  const data = own ? source.data : new Uint8ClampedArray(source.data);
  return { payload: { imageData: { data, width: source.width, height: source.height }, width: source.width, height: source.height }, transfer: [data.buffer] };
}

function closeTransfer(list) {
  for (const t of list || []) if (typeof ImageBitmap !== 'undefined' && t instanceof ImageBitmap) { try { t.close(); } catch (_) {} }
}

function closePayload(job) {
  if (job && job.payload) job.payload.then((r) => closeTransfer(r.transfer), () => {});
}
