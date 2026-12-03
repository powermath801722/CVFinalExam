/* MicroScope Research Lab — vision worker (classic Web Worker). Owner: Forge.
 *
 * Protocol (docs/architecture.md §2):
 *   → {id, type:'init'}                                    ← {id, type:'ready', opencv, pipelineVersion, heap}
 *   → {id, type:'analyze', bitmap: ImageBitmap | imageData, config}   (bitmap transferred)
 *                                                          ← {id, type:'progress', stage, pct}
 *                                                          ← {id, type:'result', result, heap}  (labels/processed buffers transferred)
 *   → {id, type:'qc', bitmap | imageData, config}          ← {id, type:'result', result: QC, heap}
 *   → {id, type:'memory'}                                  ← {id, type:'result', result: {heap}, heap}
 *   any failure                                            ← {id, type:'error', message, stage, heap, fatal?, code?}
 * Every request receives exactly one `result`/`ready` or `error`.
 *
 * D15 memory guard-rails:
 *  - Pre-flight (before ANY Wasm call): refuse with code 'too-large' when width·height·4 > 768 MiB, or when the estimated
 *    in-heap footprint 8 MiB + 5·W·H (RGBA + grey copy at original size) + 48·w·h (analysis size w×h after maxSide;
 *    +22·w·h for background 'gaussianDivide') > 900 MB. Coefficients from the measured sbrk high-water mark of pipeline
 *    1.1.0 (D15 amendment 2, K8; docs/performance-report.md §5): 42–46 / ≈ 65 B per analysis px (worst config), 5.0 per
 *    original px (exact, no margin), 6.8 MiB. Typical and worst-config accepted jobs peak ≤ 858 MiB; pathological content
 *    (millions of isolated 1-px objects, K16) reaches ≈ 49 B/px (870.8 MiB at 4096²) and relies on the hard headroom
 *    (≥ 153 MiB measured) to this build's fixed 1024 MiB WebAssembly.Memory maximum.
 *  - `cv.exceptionFromPtr` is NEVER called (crashes the renderer on a garbage pointer, Probe B2); only a bounds-checked reader.
 *  - Fatal errors (numeric throw that does not decode to "OpenCV(", WebAssembly.RuntimeError, abort, "null function",
 *    out-of-bounds, OpenCV out-of-memory) reply with fatal:true and poison this worker: every later request is answered
 *    with a fatal error without touching Wasm. The client terminates and respawns on fatal.
 *
 * OpenCV.js runs only here. Requests are processed strictly one at a time (serial queue). A running Wasm call cannot be
 * interrupted; hard cancel is `worker.terminate()` from js/worker-client.js.
 */
'use strict';

var loadError = null;
var loadStage = 'load-opencv';
try {
  importScripts('../vendor/opencv-4.12.0/opencv.js');
  loadStage = 'load-pipeline';
  importScripts('../js/vision/pipeline.js');
  loadStage = 'init';
} catch (e) {
  loadError = e;
}

var MAX_RGBA_BYTES = 768 * 1024 * 1024;     // D15
var MAX_FOOTPRINT_BYTES = 900 * 1000 * 1000; // D15 ("900 MB")
var BASE_BYTES = 8 * 1024 * 1024;            // static data + initial break (measured 6.77 MiB)
var BYTES_PER_ANALYSIS_PX = 48;              // D15 amendment 2: measured 42–46 B/analysis px by config, 49 pathological (K16); was 22
var BYTES_PER_ANALYSIS_PX_GDIV = 22;         // extra for background 'gaussianDivide' (five 32F temporaries; measured ≈ 19–20)
var BYTES_PER_ORIGINAL_PX = 5;               // RGBA Mat + grey channel at original size, before INTER_AREA downsampling (exact; no margin)
var HINT = ' — try a smaller maxSide or downscale the image';

var cvReadyPromise = null;
var currentStage = 'idle';
var poisoned = null;   // message of the fatal error that poisoned this worker's Wasm module

/* ---------- OpenCV readiness ----------
 * The vendored 4.12.0 build returns an Emscripten Module that is a *thenable* (Module.then(func) calls func(Module)).
 * Never resolve a Promise with it (recursive .then → hang). We resolve with undefined and delete `then` afterwards.
 * Newer MODULARIZE builds may expose a real Promise instead — handled as well. */
function whenCvReady() {
  if (cvReadyPromise) return cvReadyPromise;
  cvReadyPromise = new Promise(function (resolve, reject) {
    if (loadError) { reject(loadError); return; }
    var m = self.cv;
    if (!m) { reject(new Error('opencv.js loaded but did not define cv')); return; }
    var settled = false;
    function done(mod) {
      if (settled) return;
      if (!mod || typeof mod.Mat !== 'function') { settled = true; reject(new Error('OpenCV runtime initialised without cv.Mat')); return; }
      settled = true;
      if (typeof mod.then === 'function') { try { delete mod.then; } catch (_) { mod.then = undefined; } }
      self.cv = mod;
      resolve();
    }
    function fail(err) { if (settled) return; settled = true; reject(err instanceof Error ? err : new Error(String(err))); }
    try {
      if (typeof Promise !== 'undefined' && m instanceof Promise) {
        m.then(function (mod) { done(mod); }, fail);
        return;
      }
      m.onAbort = function (what) {
        if (!settled) fail(new Error('OpenCV runtime aborted: ' + what));
        else poisoned = 'OpenCV runtime aborted: ' + what;
      };
      if (typeof m.Mat === 'function') { done(m); return; }
      if (typeof m.then === 'function') { m.then(function () { done(m); }); return; }   // callback ignores the thenable
      var prev = m.onRuntimeInitialized;
      m.onRuntimeInitialized = function () { if (typeof prev === 'function') { try { prev(); } catch (_) {} } done(m); };
    } catch (e) { fail(e); }
  });
  return cvReadyPromise;
}

function pipeline() {
  var P = self.MSRLPipeline;
  if (!P || typeof P.analyze !== 'function') throw new Error('js/vision/pipeline.js did not define self.MSRLPipeline');
  return P;
}

function opencvVersion() {
  try {
    var m = /Version control:\s+(\S+)/.exec(self.cv.getBuildInformation());
    if (m) return m[1];
  } catch (_) {}
  return 'unknown';
}

function heapBytes() {
  try { return self.cv && self.cv.HEAPU8 ? self.cv.HEAPU8.length : null; } catch (_) { return null; }
}

/* ---------- Errors ----------
 * OpenCV/Emscripten throw C++ exceptions as numbers (pointer to the exception object). We decode cv::Exception::msg
 * (std::string at offset 4, libc++ layout, wasm32) with bounds checks and accept it only if it starts with "OpenCV(".
 * Measured on the vendored 4.12.0 build (arithm size mismatch → "OpenCV(4.12.0) ...arithm.cpp:665: error: (-209:...)").
 * cv.exceptionFromPtr is deliberately not used (D15). */
function decodeCvException(ptr) {
  var cv = self.cv;
  if (!cv || typeof ptr !== 'number' || !isFinite(ptr) || ptr !== Math.floor(ptr)) return null;
  try {
    var H = cv.HEAPU8;   // fresh view (the heap may have grown)
    if (!H || ptr <= 0 || ptr + 16 > H.length) return null;
    var p = ptr + 4;
    var dv = new DataView(H.buffer, H.byteOffset, H.byteLength);
    var start, len;
    if (H[p + 11] & 0x80) { start = dv.getUint32(p, true); len = dv.getUint32(p + 4, true); }
    else { start = p; len = H[p + 11]; }
    if (len <= 0 || len > 4096 || start <= 0 || start + len > H.length) return null;
    var s = '';
    for (var i = start; i < start + len; i++) s += String.fromCharCode(H[i]);
    return /^OpenCV\(/.test(s) ? s : null;
  } catch (_) { return null; }
}

var OOM_RE = /Insufficient memory|Failed to allocate|out of memory|Cannot enlarge memory|bad_alloc/i;
var FATAL_RE = /null function|function signature mismatch|memory access out of bounds|unreachable|^abort|Aborted\(|OpenCV runtime aborted|RuntimeError/i;

/** Classify any thrown value → { message, fatal, code }. */
function classify(e) {
  if (typeof e === 'number') {
    var msg = decodeCvException(e);
    if (msg) return OOM_RE.test(msg) ? { message: msg + HINT, fatal: true, code: 'oom' } : { message: msg, fatal: false };
    return { message: 'OpenCV failed with an undecodable exception (pointer ' + e + '), most likely out of Wasm memory' + HINT + '. The worker will be restarted.', fatal: true, code: 'wasm-exception' };
  }
  var message = '';
  if (e && typeof e.message === 'string') message = e.message;
  else if (e && e.msg) message = String(e.msg);
  else { try { message = String(e); } catch (_) { message = 'Unknown worker error'; } }
  // pipeline.js wraps numeric throws as Error('OpenCV error ... <ptr> ...'); re-decode (no-op if it already decoded).
  var wrapped = /^OpenCV error (?:\(exception pointer )?(-?\d+)/.exec(message);
  if (wrapped) {
    var dec = decodeCvException(+wrapped[1]);
    if (dec) return OOM_RE.test(dec) ? { message: dec + HINT, fatal: true, code: 'oom' } : { message: dec, fatal: false };
    return { message: 'OpenCV failed with an undecodable exception (pointer ' + wrapped[1] + '), most likely out of Wasm memory' + HINT + '. The worker will be restarted.', fatal: true, code: 'wasm-exception' };
  }
  var isRuntime = (typeof WebAssembly !== 'undefined' && WebAssembly.RuntimeError && e instanceof WebAssembly.RuntimeError) || (e && e.name === 'RuntimeError');
  if (isRuntime || FATAL_RE.test(message)) return { message: 'OpenCV runtime failure (' + (message || 'RuntimeError') + '). The worker will be restarted.', fatal: true, code: 'runtime' };
  if (OOM_RE.test(message)) return { message: message + HINT, fatal: true, code: 'oom' };
  if (e && e.code === 'too-large') return { message: message, fatal: false, code: 'too-large' };
  return { message: message || 'Unknown worker error', fatal: false };
}

/** Message-only view of classify() (kept for adversarial probes that call errorMessage directly). */
function errorMessage(e) { return classify(e).message; }

function post(msg, transfer) {
  self.postMessage(msg, transfer || []);
}

function postError(id, e, stage) {
  var c = classify(e);
  if (c.fatal && !poisoned) poisoned = c.message;
  var msg = { id: id, type: 'error', message: c.message, stage: stage || currentStage, heap: heapBytes() };
  if (c.fatal) msg.fatal = true;
  if (c.code) msg.code = c.code;
  post(msg);
}

/* ---------- Image input + pre-flight (no Wasm before these checks pass) ---------- */
function tooLarge(message) { var e = new Error(message); e.code = 'too-large'; e.stage = 'preflight'; return e; }

function sourceDims(msg) {
  var src = msg.bitmap != null ? msg.bitmap : msg.imageData;
  if (src == null) throw Object.assign(new Error('No image supplied (expected bitmap or imageData)'), { stage: 'decode' });
  if (typeof ImageBitmap !== 'undefined' && src instanceof ImageBitmap) {
    if (!src.width || !src.height) throw Object.assign(new Error('ImageBitmap is empty or was already closed/detached'), { stage: 'decode' });
    return { width: src.width, height: src.height, bitmap: src };
  }
  var data = src.data, width = src.width, height = src.height;
  if (!(Number.isSafeInteger(width) && Number.isSafeInteger(height) && width > 0 && height > 0))
    throw Object.assign(new Error('imageData width and height must be positive safe integers'), { stage: 'decode' });
  if (!(data instanceof Uint8ClampedArray || data instanceof Uint8Array))
    throw Object.assign(new Error('imageData.data must be a Uint8ClampedArray or Uint8Array'), { stage: 'decode' });
  if (data.length !== width * height * 4)
    throw Object.assign(new Error('imageData.data length ' + data.length + ' != width*height*4 (' + (width * height * 4) + ')'), { stage: 'decode' });
  return { width: width, height: height, data: data };
}

function preflight(width, height, maxSide, backgroundMethod) {
  var rgba = width * height * 4;
  if (rgba > MAX_RGBA_BYTES)
    throw tooLarge('Image too large for in-browser analysis: ' + width + '×' + height + ' RGBA = ' + Math.round(rgba / 1048576) + ' MiB (limit 768 MiB). Downscale the image before importing it.');
  var big = Math.max(width, height), f = big > maxSide ? maxSide / big : 1;
  var aw = Math.max(1, Math.round(width * f)), ah = Math.max(1, Math.round(height * f));
  var gdiv = backgroundMethod === 'gaussianDivide';
  var est = BASE_BYTES + BYTES_PER_ORIGINAL_PX * width * height + (BYTES_PER_ANALYSIS_PX + (gdiv ? BYTES_PER_ANALYSIS_PX_GDIV : 0)) * aw * ah;
  if (est > MAX_FOOTPRINT_BYTES)
    throw tooLarge('Estimated Wasm memory for this analysis is ' + Math.round(est / 1e6) + ' MB (' + width + '×' + height + ', analysed at ' + aw + '×' + ah + (gdiv ? ', Gaussian-divide background' : '') + '; limit 900 MB)' + HINT + '.');
}

function toImageData(d) {
  if (!d.bitmap) return { data: d.data instanceof Uint8ClampedArray ? d.data : new Uint8ClampedArray(d.data.buffer, d.data.byteOffset, d.data.length), width: d.width, height: d.height };
  var src = d.bitmap;
  try {
    if (typeof OffscreenCanvas === 'undefined') throw new Error('OffscreenCanvas is not available in this browser worker');
    var canvas = new OffscreenCanvas(d.width, d.height);
    var ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) throw new Error('OffscreenCanvas 2D context unavailable');
    ctx.drawImage(src, 0, 0);
    var id = ctx.getImageData(0, 0, d.width, d.height);
    return { data: id.data, width: d.width, height: d.height };
  } finally {
    try { src.close(); } catch (_) {}
  }
}

function closeSource(msg) {
  var b = msg && msg.bitmap;
  if (b && typeof ImageBitmap !== 'undefined' && b instanceof ImageBitmap) { try { b.close(); } catch (_) {} }
}

function collectTransfer(result) {
  var out = [];
  var heapBuf = self.cv && self.cv.HEAPU8 ? self.cv.HEAPU8.buffer : null;
  ['labels', 'processed'].forEach(function (k) {
    var v = result && result[k];
    if (!v || !v.buffer || !ArrayBuffer.isView(v)) return;
    // Never transfer the Wasm heap; copy views that do not own their whole buffer so the transfer stays exact.
    if (v.buffer === heapBuf || v.byteOffset !== 0 || v.byteLength !== v.buffer.byteLength || out.indexOf(v.buffer) >= 0) {
      result[k] = v.slice();
    }
    out.push(result[k].buffer);
  });
  return out;
}

/* ---------- Handlers ---------- */
function onProgressFor(id) {
  return function (stage, pct) {
    if (stage && typeof stage === 'object') { pct = stage.pct; stage = stage.stage; }
    currentStage = String(stage);
    var p = Number(pct);
    post({ id: id, type: 'progress', stage: currentStage, pct: isFinite(p) ? p : null });
  };
}

function prepareImage(P, msg) {
  currentStage = 'config';
  var cfg = P.normalizeConfig(msg.config || {});       // pure JS; throws readable errors
  currentStage = 'decode';
  var dims = sourceDims(msg);
  currentStage = 'preflight';
  preflight(dims.width, dims.height, cfg.maxSide, cfg.background && cfg.background.method);
  currentStage = 'decode';
  return { cfg: cfg, img: toImageData(dims) };
}

function handle(msg) {
  var id = msg && msg.id;
  var type = msg && msg.type;
  currentStage = 'init';
  return whenCvReady().then(function () {
    var P = pipeline();
    if (poisoned && type !== 'memory') {
      closeSource(msg);
      throw new Error('OpenCV runtime is unusable after an earlier fatal error (' + poisoned + ')');
    }
    switch (type) {
      case 'init':
        post({ id: id, type: 'ready', opencv: opencvVersion(), pipelineVersion: P.VERSION, heap: heapBytes() });
        return;
      case 'analyze': {
        var a = prepareImage(P, msg);
        currentStage = 'analyze';
        var result = P.analyze(self.cv, a.img, a.cfg, onProgressFor(id));
        currentStage = 'transfer';
        var transfer = collectTransfer(result);
        try {
          post({ id: id, type: 'result', result: result, heap: heapBytes() }, transfer);
        } catch (e) {
          postError(id, new Error('Could not send result: ' + classify(e).message), 'transfer');
        }
        return;
      }
      case 'qc': {
        var q = prepareImage(P, msg);
        currentStage = 'qc';
        var qc = P.qualityMetrics(self.cv, q.img, q.cfg);
        post({ id: id, type: 'result', result: qc, heap: heapBytes() });
        return;
      }
      case 'memory':
        post({ id: id, type: 'result', result: { heap: heapBytes(), poisoned: !!poisoned }, heap: heapBytes() });
        return;
      default:
        throw new Error('Unknown request type: ' + type);
    }
  }).catch(function (e) {
    closeSource(msg);
    var stage = e && typeof e.stage === 'string' && e.stage ? e.stage : currentStage;
    if (loadError && stage === 'init') stage = loadStage;
    if (poisoned) {
      // Anything after poisoning is fatal too, so the client restarts.
      var m = classify(e).message;
      post({ id: id, type: 'error', message: /unusable/.test(m) ? m : m + ' (OpenCV runtime unusable after an earlier fatal error)', stage: stage, heap: heapBytes(), fatal: true, code: 'poisoned' });
      return;
    }
    postError(id, e, stage);
  }).then(function () { currentStage = 'idle'; });
}

var queue = Promise.resolve();
self.onmessage = function (ev) {
  var msg = ev.data;
  if (!msg || typeof msg !== 'object') return;
  queue = queue.then(function () { return handle(msg); }).catch(function (e) {
    // Last resort (e.g. postMessage itself threw): still answer the request exactly once if we can.
    try { post({ id: msg.id, type: 'error', message: 'Worker internal error: ' + (e && e.message || e), stage: 'internal', fatal: true, code: 'internal' }); } catch (_) {}
  });
};
