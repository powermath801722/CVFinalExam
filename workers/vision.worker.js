/* MicroScope Research Lab — vision worker (classic Web Worker). Owner: Forge.
 *
 * Protocol (docs/architecture.md §2):
 *   → {id, type:'init'}                                    ← {id, type:'ready', opencv, pipelineVersion, heap}
 *   → {id, type:'analyze', bitmap: ImageBitmap | imageData, config}   (bitmap transferred)
 *                                                          ← {id, type:'progress', stage, pct}
 *                                                          ← {id, type:'result', result, heap}  (labels/processed buffers transferred)
 *   → {id, type:'qc', bitmap | imageData, config}          ← {id, type:'result', result: QC, heap}
 *   → {id, type:'memory'}                                  ← {id, type:'result', result: {heap}}
 *   any failure                                            ← {id, type:'error', message, stage}
 * Every request receives exactly one `result`/`ready` or `error`.
 *
 * OpenCV.js runs only here. Requests are processed strictly one at a time (serial queue). A running Wasm call cannot be
 * interrupted; hard cancel is `worker.terminate()` from js/worker-client.js.
 */
'use strict';

var loadError = null;
var loadStage = 'load-opencv';
try {
  importScripts('../vendor/opencv/opencv.js');
  loadStage = 'load-pipeline';
  importScripts('../js/vision/pipeline.js');
  loadStage = 'init';
} catch (e) {
  loadError = e;
}

var cvReadyPromise = null;
var currentStage = 'idle';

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
      m.onAbort = function (what) { fail(new Error('OpenCV runtime aborted: ' + what)); };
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
 * OpenCV/Emscripten throw C++ exceptions as numbers (pointer to the exception object). This build has no
 * cv.exceptionFromPtr; we decode cv::Exception::msg (std::string at offset 4, libc++ layout, wasm32) and accept it only if
 * it looks like an OpenCV message. Measured on the vendored 4.12.0 build (arithm size mismatch → "OpenCV(4.12.0) ...").
 * Anything else (e.g. std::bad_alloc on heap exhaustion) gets a generic message. */
function decodeCvException(ptr) {
  var cv = self.cv;
  if (!cv) return null;
  // Single source of truth: the decoder lives in js/vision/pipeline.js (shared with Node). Local copy kept as fallback
  // in case the pipeline script failed to load.
  if (self.MSRLPipeline && typeof self.MSRLPipeline.decodeCvException === 'function') {
    try { return self.MSRLPipeline.decodeCvException(cv, ptr); } catch (_) { return null; }
  }
  if (typeof cv.exceptionFromPtr === 'function') {
    try { var ex = cv.exceptionFromPtr(ptr); if (ex && ex.msg) return String(ex.msg); } catch (_) {}
  }
  try {
    var H = cv.HEAPU8;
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

function errorMessage(e) {
  if (typeof e === 'number') {
    var msg = decodeCvException(e);
    return msg || ('OpenCV error (exception pointer ' + e + '); possibly out of Wasm memory — try a smaller maxSide');
  }
  if (e && typeof e.message === 'string' && e.message) {
    // Older pipeline.js versions wrapped numeric exceptions as Error('OpenCV error <ptr>'); the current one decodes itself.
    var m = /^OpenCV error (\d+)$/.exec(e.message);
    if (m) { var decoded = decodeCvException(+m[1]); if (decoded) return decoded; }
    return e.message;
  }
  if (e && e.msg) return String(e.msg);
  try { return String(e); } catch (_) { return 'Unknown worker error'; }
}

function post(msg, transfer) {
  self.postMessage(msg, transfer || []);
}

function postError(id, e, stage) {
  post({ id: id, type: 'error', message: errorMessage(e), stage: stage || currentStage });
}

/* ---------- Image input ---------- */
function toImageData(msg) {
  var src = msg.bitmap != null ? msg.bitmap : msg.imageData;
  if (src == null) throw new Error('No image supplied (expected bitmap or imageData)');
  if (typeof ImageBitmap !== 'undefined' && src instanceof ImageBitmap) {
    try {
      var w = src.width, h = src.height;
      if (!w || !h) throw new Error('ImageBitmap is empty or was already closed/detached');
      if (typeof OffscreenCanvas === 'undefined') throw new Error('OffscreenCanvas is not available in this browser worker');
      var canvas = new OffscreenCanvas(w, h);
      var ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) throw new Error('OffscreenCanvas 2D context unavailable');
      ctx.drawImage(src, 0, 0);
      var id = ctx.getImageData(0, 0, w, h);
      return { data: id.data, width: w, height: h };
    } finally {
      try { src.close(); } catch (_) {}
    }
  }
  var width = src.width | 0, height = src.height | 0, data = src.data;
  if (!(width > 0 && height > 0)) throw new Error('imageData must have positive integer width and height');
  if (!data || typeof data.length !== 'number') throw new Error('imageData.data missing');
  if (data.length !== width * height * 4) throw new Error('imageData.data length ' + data.length + ' != width*height*4 (' + (width * height * 4) + ')');
  if (!(data instanceof Uint8ClampedArray)) data = new Uint8ClampedArray(data.buffer || data, data.byteOffset || 0, data.length);
  return { data: data, width: width, height: height };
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

function handle(msg) {
  var id = msg && msg.id;
  var type = msg && msg.type;
  currentStage = 'init';
  return whenCvReady().then(function () {
    var P = pipeline();
    switch (type) {
      case 'init':
        post({ id: id, type: 'ready', opencv: opencvVersion(), pipelineVersion: P.VERSION, heap: heapBytes() });
        return;
      case 'analyze': {
        currentStage = 'decode';
        var img = toImageData(msg);
        currentStage = 'analyze';
        var result = P.analyze(self.cv, img, msg.config || {}, onProgressFor(id));
        currentStage = 'transfer';
        var transfer = collectTransfer(result);
        try {
          post({ id: id, type: 'result', result: result, heap: heapBytes() }, transfer);
        } catch (e) {
          postError(id, new Error('Could not send result: ' + errorMessage(e)), 'transfer');
        }
        return;
      }
      case 'qc': {
        currentStage = 'decode';
        var img2 = toImageData(msg);
        currentStage = 'qc';
        var qc = P.qualityMetrics(self.cv, img2, msg.config || {});
        post({ id: id, type: 'result', result: qc, heap: heapBytes() });
        return;
      }
      case 'memory':
        post({ id: id, type: 'result', result: { heap: heapBytes() }, heap: heapBytes() });
        return;
      default:
        throw new Error('Unknown request type: ' + type);
    }
  }).catch(function (e) {
    var stage = e && typeof e.stage === 'string' && e.stage ? e.stage : currentStage;
    if (loadError && stage === 'init') stage = loadStage;
    postError(id, e, stage);
  }).then(function () { currentStage = 'idle'; });
}

var queue = Promise.resolve();
self.onmessage = function (ev) {
  var msg = ev.data;
  if (!msg || typeof msg !== 'object') return;
  queue = queue.then(function () { return handle(msg); });
};
