/*
 * MicroScope Research Lab — vision pipeline (Iris).
 * UMD module: classic Web Worker via importScripts (self.MSRLPipeline) and Node via require().
 * Pure functions that take an initialised OpenCV.js `cv` object. No DOM access.
 *
 * Contract: docs/architecture.md §1. API facts: docs/13-opencvjs-reference.md (verified in the vendored
 * OpenCV 4.12.0 build). Every cv.Mat / MatVector / CLAHE is registered in a scope tracker and deleted in `finally`.
 *
 * Unit conventions
 *  - All SPATIAL CONFIG PARAMETERS (background.radius, denoise.ksize/sigma, threshold.blockSize, morphology radii,
 *    minArea, instance.smoothSigma) are in ANALYSIS pixels, i.e. after maxSide downsampling.
 *  - Result.objects lengths/areas/positions are in ORIGINAL pixel units (× scale, × scale²); µm fields if calibrated.
 *  - Intensity features are measured on the unprocessed analysis channel (selected channel, downsampled, NOT inverted,
 *    NOT background-corrected / denoised / equalised).
 *
 * Research/education tool — not a diagnostic device. Counts are algorithm outputs, not validated biology.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.MSRLPipeline = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const VERSION = '1.2.0';   // D14: 1.1.0 = D11 markers + D12 Meyer flood + D13 octagon top-hat (outputs differ from 1.0.0).
                             // D22: 1.2.0 adds edgeDetect (Edge Lab); analyze/qualityMetrics outputs identical to 1.1.0.

  const METHODS = Object.freeze({
    channel: Object.freeze(['luminance', 'red', 'green', 'blue', 'max']),
    background: Object.freeze(['none', 'tophat', 'gaussianDivide']),
    denoise: Object.freeze(['none', 'gaussian', 'median', 'bilateral']),
    threshold: Object.freeze(['global', 'otsu', 'triangle', 'adaptiveMean', 'adaptiveGaussian']),
    instance: Object.freeze(['cc', 'watershed']),
    // The 10 comparable pipelines (docs/05, docs/21 §D): threshold × instance.
    pipelines: Object.freeze(
      ['global', 'otsu', 'triangle', 'adaptiveMean', 'adaptiveGaussian'].flatMap(t =>
        ['cc', 'watershed'].map(i => Object.freeze({ id: t + '+' + i, threshold: t, instance: i })))
    ),
  });

  // Default = docs/21 §D: top-hat background → Gaussian σ=1 → Otsu → open/fill → DT-watershed α=0.4.
  const DEFAULT_CONFIG = deepFreeze({
    channel: 'luminance', invert: false, maxSide: 2048,
    background: { method: 'tophat', radius: 25 },
    denoise: { method: 'gaussian', sigma: 1.0, ksize: 3 },
    clahe: { enabled: false, clipLimit: 2.0, tiles: 8 },
    threshold: { method: 'otsu', value: 128, blockSize: 51, C: -5 },
    morphology: { openRadius: 1, closeRadius: 0, fillHoles: true, minArea: 20, removeBorder: false },
    instance: { method: 'watershed', alpha: 0.4, smoothSigma: 1.0 },
    calibration: { umPerPixel: null },
  });

  // Numeric parameter schema: [min, max, kind]. Out-of-range values are clamped; non-finite / wrong type throws.
  const PARAM_SCHEMA = deepFreeze({
    maxSide: [64, 4096, 'int'],   // D15: 4096 cap (4096² default measured 25.8 s in Node, heap 1 GB)
    'background.radius': [1, 250, 'int'],   // N8: octagon top-hat r=250 at 2048² measured 4.7 s; gaussianDivide r=250 17.0 s
    'denoise.sigma': [0.1, 20, 'num'],
    'denoise.ksize': [3, 31, 'odd'],
    'clahe.clipLimit': [0.1, 40, 'num'],
    'clahe.tiles': [1, 64, 'int'],
    'threshold.value': [0, 255, 'num'],
    'threshold.blockSize': [3, 1001, 'odd'],
    'threshold.C': [-255, 255, 'int'],   // N3: integer offset in grey levels (8-bit input)
    'morphology.openRadius': [0, 50, 'int'],
    'morphology.closeRadius': [0, 50, 'int'],
    'morphology.minArea': [0, 1e9, 'int'],
    'instance.alpha': [0.05, 0.95, 'num'],
    'instance.smoothSigma': [0, 20, 'num'],
  });

  /**
   * Every cv.* function and constructor the app calls (js/vision/pipeline.js + workers/vision.worker.js), sorted. Shown in
   * the app for masterclass slide 6 ("selected functions, build-dependent"). tests/opencv-api.test.mjs asserts that each one
   * exists in the vendored 4.12.0 build, that the source calls nothing outside this list (static scan) and that a run of every
   * pipeline/option calls nothing outside it (dynamic Proxy). Constants (cv.CV_8UC1, cv.THRESH_OTSU, …), Mat methods and
   * cv.HEAPU8 are not listed. cv.watershed and cv.exceptionFromPtr are deliberately NOT called (D12, D15).
   */
  const OPENCV_FUNCTIONS_USED = Object.freeze([
    'CLAHE', 'Canny', 'GaussianBlur', 'Laplacian', 'Mat', 'MatVector', 'Point', 'Scalar', 'Size', 'Sobel',
    'adaptiveThreshold', 'add', 'arcLength', 'bilateralFilter', 'bitwise_not', 'connectedComponents',
    'connectedComponentsWithStats', 'contourArea', 'convexHull', 'copyMakeBorder', 'countNonZero', 'cvtColor', 'dilate',
    'distanceTransform', 'divide', 'erode', 'fillConvexPoly', 'findContours', 'floodFill', 'getBuildInformation',
    'getStructuringElement', 'imread', 'imshow', 'matFromArray', 'matFromImageData', 'mean', 'meanStdDev', 'medianBlur',
    'minMaxLoc', 'morphologyEx', 'resize', 'subtract', 'threshold',
  ]);

  const SMALL_AREA_PX = 30;          // objects below this many ANALYSIS pixels: shape descriptors unreliable (docs/07)
  const BILATERAL_SIGMA_COLOR = 25;  // fixed intensity sigma for the bilateral filter (8-bit grey levels)
  // N8: bilateral cost explodes for large windows with small sigmaSpace (2048², measured in Node: d=21 σ=1 2.1 s,
  // d=25 5.1 s, d=29 25.2 s, d=31 37.5 s; d=31 σ≥5 4.9 s). For method 'bilateral' denoise.ksize is clamped to this value.
  const BILATERAL_KSIZE_MAX = 21;
  const QC_BG_SIDE = 128;            // backgroundCV (diagnostic only) computed on a ≤128 px copy
  const TOPHAT_EST_SIGMA = 2;        // D18: Gaussian σ of the copy on which the top-hat opening is estimated
  // D17 / M9 object-contrast non-uniformity (docs/algorithm-decisions.md §8d)
  const NU_GRID = 8, NU_MIN_TILE_PX = 30, NU_MIN_TILES = 16, NU_WARN = 0.35, NU_F_WARN = 5;

  // ---------------------------------------------------------------------------------------------- utilities
  function deepFreeze(o) {
    Object.values(o).forEach(v => { if (v && typeof v === 'object') deepFreeze(v); });
    return Object.freeze(o);
  }
  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  const now = () => (typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now());

  /** Scope tracker: t(mat) registers and returns mat; t.free() deletes everything once (LIFO). */
  function scope() {
    const xs = [];
    const t = m => { xs.push(m); return m; };
    t.free = () => {
      while (xs.length) {
        const m = xs.pop();
        try { if (m && typeof m.delete === 'function' && !(m.isDeleted && m.isDeleted())) m.delete(); } catch (_) { /* already freed */ }
      }
    };
    return t;
  }

  /**
   * OpenCV.js throws C++ exceptions as numbers (pointer to the exception object). Decode cv::Exception::msg by reading
   * the libc++ std::string `msg` at offset 4 of the object (wasm32; long-string flag = high bit of byte 11), with every
   * address bounds-checked against the current heap; accepted only if the text starts with "OpenCV(" (Forge's decoder).
   * D15: cv.exceptionFromPtr is NEVER called — with a garbage pointer (−1, heap−1, 1<<30) it crashes the whole Chromium
   * renderer (Probe). Anything else (e.g. std::bad_alloc on heap exhaustion) → null.
   */
  function decodeCvException(cv, ptr) {
    if (!cv || typeof ptr !== 'number' || !Number.isInteger(ptr)) return null;
    try {
      const H = cv.HEAPU8;   // fresh view
      if (!H || ptr <= 0 || ptr + 16 > H.length) return null;
      const p = ptr + 4, dv = new DataView(H.buffer, H.byteOffset, H.byteLength);
      let start, len;
      if (H[p + 11] & 0x80) { start = dv.getUint32(p, true); len = dv.getUint32(p + 4, true); }
      else { start = p; len = H[p + 11]; }
      if (len <= 0 || len > 4096 || start <= 0 || start + len > H.length) return null;
      let str = '';
      for (let i = start; i < start + len; i++) str += String.fromCharCode(H[i]);
      return /^OpenCV\(/.test(str) ? str : null;
    } catch (_) { return null; }
  }

  function cvErrorMessage(cv, e) {
    if (typeof e === 'number') {
      return decodeCvException(cv, e) || ('OpenCV error (exception pointer ' + e + '); possibly out of Wasm memory — try a smaller maxSide');
    }
    if (e && typeof e.message === 'string' && e.message) return e.message;
    if (e && e.msg) return String(e.msg);
    try { return String(e); } catch (_) { return 'Unknown error'; }
  }
  function wrapError(cv, e, stage) {
    const err = e instanceof Error ? e : new Error(cvErrorMessage(cv, e));
    if (!err.stage) err.stage = stage;
    return err;
  }

  function opencvVersion(cv) {
    try { const m = /Version control:\s*(\S+)/.exec(cv.getBuildInformation()); if (m) return m[1]; } catch (_) { /* ignore */ }
    return 'unknown';
  }

  // ---------------------------------------------------------------------------------------------- config
  function normalizeConfig(partial) {
    try { return normalizeConfigImpl(partial); } catch (e) { if (e && typeof e === 'object' && !e.stage) e.stage = 'config'; throw e; }
  }

  function normalizeConfigImpl(partial) {
    if (partial == null) partial = {};
    if (typeof partial !== 'object' || Array.isArray(partial)) throw new Error('config must be an object');
    const cfg = clone(DEFAULT_CONFIG);
    for (const key of Object.keys(partial)) {
      if (!(key in cfg)) throw new Error('unknown config key: ' + key);
      const v = partial[key];
      if (cfg[key] !== null && typeof cfg[key] === 'object') {
        if (v == null) continue;
        if (typeof v !== 'object' || Array.isArray(v)) throw new Error('config.' + key + ' must be an object');
        for (const sub of Object.keys(v)) {
          if (!(sub in cfg[key])) throw new Error('unknown config key: ' + key + '.' + sub);
          if (v[sub] !== undefined) cfg[key][sub] = v[sub];
        }
      } else if (v !== undefined) cfg[key] = v;
    }
    const en = (path, val, list) => { if (!list.includes(val)) throw new Error(`invalid ${path}: ${JSON.stringify(val)} (expected one of ${list.join(', ')})`); };
    const bool = (path, val) => { if (typeof val !== 'boolean') throw new Error(`invalid ${path}: must be boolean`); };
    en('channel', cfg.channel, METHODS.channel);
    bool('invert', cfg.invert);
    en('background.method', cfg.background.method, METHODS.background);
    en('denoise.method', cfg.denoise.method, METHODS.denoise);
    bool('clahe.enabled', cfg.clahe.enabled);
    en('threshold.method', cfg.threshold.method, METHODS.threshold);
    bool('morphology.fillHoles', cfg.morphology.fillHoles);
    bool('morphology.removeBorder', cfg.morphology.removeBorder);
    en('instance.method', cfg.instance.method, METHODS.instance);
    for (const [path, [lo, hi, kind]] of Object.entries(PARAM_SCHEMA)) {
      const parts = path.split('.');
      const obj = parts.length === 1 ? cfg : cfg[parts[0]];
      const k = parts[parts.length - 1];
      let x = obj[k];
      if (typeof x !== 'number' || !Number.isFinite(x)) throw new Error(`invalid ${path}: must be a finite number`);
      if (kind === 'int' || kind === 'odd') x = Math.round(x);
      x = Math.min(hi, Math.max(lo, x));
      if (kind === 'odd' && x % 2 === 0) x = x + 1 <= hi ? x + 1 : x - 1;   // OpenCV requires odd apertures
      obj[k] = x;
    }
    if (cfg.denoise.method === 'bilateral' && cfg.denoise.ksize > BILATERAL_KSIZE_MAX) cfg.denoise.ksize = BILATERAL_KSIZE_MAX;   // N8
    const u = cfg.calibration.umPerPixel;
    if (u !== null && (typeof u !== 'number' || !Number.isFinite(u) || u <= 0)) throw new Error('invalid calibration.umPerPixel: must be null or a positive number');
    return cfg;
  }

  function validateImageData(imageData) {
    try { validateImageDataImpl(imageData); } catch (e) { e.stage = 'input'; throw e; }
  }
  function validateImageDataImpl(imageData) {
    if (!imageData || typeof imageData !== 'object') throw new Error('imageData must be {data, width, height}');
    const { data, width, height } = imageData;
    if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1) throw new Error('imageData width/height must be positive integers');
    if (!data || typeof data.length !== 'number' || data.length !== width * height * 4) throw new Error('imageData.data must be RGBA with length width*height*4');
  }

  // ---------------------------------------------------------------------------------------------- stages
  /** Selected channel as 8UC1 at analysis resolution (caller owns). Returns {mat, scale}. */
  function extractChannel(cv, t, imageData, cfg) {
    const { data, width: W, height: H } = imageData;
    let full;
    if (cfg.channel === 'luminance') {
      const rgba = t(cv.matFromImageData(imageData));
      full = t(new cv.Mat());
      cv.cvtColor(rgba, full, cv.COLOR_RGBA2GRAY);   // OpenCV BT.601 weights 0.299 R + 0.587 G + 0.114 B
    } else {
      full = t(new cv.Mat(H, W, cv.CV_8UC1));
      const out = full.data, n = W * H;
      if (cfg.channel === 'max') {
        for (let i = 0, j = 0; i < n; i++, j += 4) { const r = data[j], g = data[j + 1], b = data[j + 2]; out[i] = r > g ? (r > b ? r : b) : (g > b ? g : b); }
      } else {
        const off = cfg.channel === 'red' ? 0 : cfg.channel === 'green' ? 1 : 2;
        for (let i = 0, j = off; i < n; i++, j += 4) out[i] = data[j];
      }
    }
    const big = Math.max(W, H);
    if (big <= cfg.maxSide) return { mat: full, scale: 1 };
    const f = cfg.maxSide / big;
    const nw = Math.max(1, Math.round(W * f)), nh = Math.max(1, Math.round(H * f));
    const small = t(new cv.Mat());
    cv.resize(full, small, new cv.Size(nw, nh), 0, 0, cv.INTER_AREA);
    return { mat: small, scale: big / Math.max(nw, nh) };
  }

  /**
   * Deep copy of a Mat. NOTE (measured in the vendored 4.12.0 build): `mat.clone()` is embind's ClassHandle.clone — it
   * returns a second JS handle to the SAME cv::Mat (same data pointer), so writing to the "clone" changes the source.
   * copyTo allocates new pixel memory.
   */
  function deepCopy(cv, t, m) { const c = t(new cv.Mat()); m.copyTo(c); return c; }

  function ellipse(cv, t, r) {
    return t(cv.getStructuringElement(cv.MORPH_ELLIPSE, new cv.Size(2 * r + 1, 2 * r + 1)));
  }

  /**
   * White top-hat with an octagonal structuring element of radius r (D13): the opening is r erosions alternating 3×3 cross
   * and 3×3 square, then r dilations in the mirrored order, computed on a Gaussian σ2 copy (D18); result = I − opening
   * (saturating). Cost is O(N·r) instead of the
   * O(N·r²) of an exact ellipse (measured 6.9 s → ≈0.4 s at 2048², r = 25). The octagon approximates a disc (exact on the
   * axes, inscribed between square and diamond on the diagonals); Lumen measured mean area change 0.11 %, p95 0.45 % vs the
   * exact ellipse on 90 synthetic runs (docs/decision-log D13). Applied at every radius for consistency.
   */
  function tophatOctagon(cv, t, src, r) {
    const kc = t(cv.getStructuringElement(cv.MORPH_CROSS, new cv.Size(3, 3)));
    const kr = t(cv.getStructuringElement(cv.MORPH_RECT, new cv.Size(3, 3)));
    // D18: the opening is estimated on a Gaussian σ=2 copy and subtracted from the UNSMOOTHED channel. On noisy images with
    // zero-clipped pixels the min-filter of the raw channel collapses to the noise floor (top-hat ≈ identity); smoothing first
    // keeps the background estimate. NOTE: never src.clone() here — it aliases src (see deepCopy).
    const bg = t(new cv.Mat());
    cv.GaussianBlur(src, bg, new cv.Size(0, 0), TOPHAT_EST_SIGMA, TOPHAT_EST_SIGMA, cv.BORDER_REFLECT);
    octagonOpenInPlace(cv, bg, r, 'alternate', kc, kr);
    const out = t(new cv.Mat());
    cv.subtract(src, bg, out);
    return out;
  }

  /**
   * In-place opening of `m` with an octagonal SE of radius r built from r 3×3 steps: erosions in sequence order, then
   * dilations in reverse order. Patterns:
   *  'alternate' — cross, square, cross, … (D13; diagonal reach 0.75 r; used by the preprocessing top-hat).
   *  'regular'   — round(r(√2 − 1)) square steps spread evenly among crosses (diagonal reach ≈ r/√2, matching a disc);
   *                used by M9 (D17), where it keeps |ΔNU| ≤ 0.02 vs the exact-ellipse reference (measured max 0.0097;
   *                'alternate' gave 0.0211).
   */
  function octagonOpenInPlace(cv, m, r, pattern, kc, kr) {
    const seq = [];
    if (pattern === 'regular') {
      const a = Math.round(r * (Math.SQRT2 - 1));
      let acc = 0;
      for (let i = 0; i < r; i++) { acc += a; if (acc >= r) { acc -= r; seq.push(kr); } else seq.push(kc); }
    } else for (let i = 0; i < r; i++) seq.push(i % 2 ? kr : kc);
    for (let i = 0; i < r; i++) cv.erode(m, m, seq[i]);
    for (let i = r - 1; i >= 0; i--) cv.dilate(m, m, seq[i]);
  }

  /** Preprocessing chain on the analysis channel. Returns new 8UC1 (registered in t). */
  function preprocess(cv, t, raw, cfg, mark) {
    let cur = raw;
    if (cfg.invert) { const inv = t(new cv.Mat()); cv.bitwise_not(cur, inv); cur = inv; }
    mark('background');
    if (cfg.background.method === 'tophat') {
      cur = tophatOctagon(cv, t, cur, cfg.background.radius);   // I − open(I, octagon of radius r) (D13)
    } else if (cfg.background.method === 'gaussianDivide') {
      const f = t(new cv.Mat()); cur.convertTo(f, cv.CV_32F);
      const bg = t(new cv.Mat()); cv.GaussianBlur(f, bg, new cv.Size(0, 0), cfg.background.radius, cfg.background.radius, cv.BORDER_REFLECT);
      const bgMean = cv.mean(bg)[0];
      const one = t(new cv.Mat(bg.rows, bg.cols, cv.CV_32F, new cv.Scalar(1)));
      const den = t(new cv.Mat()); cv.add(bg, one, den);                     // +1 avoids division by zero
      const q = t(new cv.Mat()); cv.divide(f, den, q, bgMean + 1);           // I / (B+1) × mean(B+1)
      const out = t(new cv.Mat()); q.convertTo(out, cv.CV_8U);               // saturating, rounded
      cur = out;
    }
    mark('denoise');
    if (cfg.denoise.method === 'gaussian') {
      const out = t(new cv.Mat()); cv.GaussianBlur(cur, out, new cv.Size(0, 0), cfg.denoise.sigma, cfg.denoise.sigma, cv.BORDER_REFLECT); cur = out;
    } else if (cfg.denoise.method === 'median') {
      const out = t(new cv.Mat()); cv.medianBlur(cur, out, cfg.denoise.ksize); cur = out;
    } else if (cfg.denoise.method === 'bilateral') {
      const out = t(new cv.Mat()); cv.bilateralFilter(cur, out, cfg.denoise.ksize, BILATERAL_SIGMA_COLOR, cfg.denoise.sigma, cv.BORDER_REFLECT); cur = out;
    }
    mark('clahe');
    if (cfg.clahe.enabled) {
      const clahe = t(new cv.CLAHE(cfg.clahe.clipLimit, new cv.Size(cfg.clahe.tiles, cfg.clahe.tiles)));
      const out = t(new cv.Mat()); clahe.apply(cur, out); cur = out;
    }
    if (cur === raw) cur = deepCopy(cv, t, raw);
    return cur;
  }

  /**
   * Foreground mask (8UC1, 0/255; objects BRIGHT after optional inversion). Rule for every method: fg ⇔ I(x) > T(x).
   *  global: T = threshold.value; otsu/triangle: T computed by OpenCV (returned);
   *  adaptive*: T(x) = localMean_W(x) − C (box or Gaussian-weighted mean over blockSize²). With the default C = −5 a pixel
   *  must exceed its local mean by 5 grey levels; C > 0 is more permissive.
   */
  function thresholdStage(cv, t, img, cfg) {
    const th = cfg.threshold, bin = t(new cv.Mat());
    let T = null;
    if (th.method === 'global') T = cv.threshold(img, bin, th.value, 255, cv.THRESH_BINARY);
    else if (th.method === 'otsu' || th.method === 'triangle') {
      const mm = cv.minMaxLoc(img);
      if (mm.minVal === mm.maxVal) {
        // Constant image: the histogram has one bin, so no automatic threshold exists. Return an empty mask instead of
        // OpenCV's degenerate T (which can mark the whole frame as one object).
        img.copyTo(bin); bin.setTo(new cv.Scalar(0)); T = mm.minVal;
      } else {
        T = cv.threshold(img, bin, 0, 255, cv.THRESH_BINARY | (th.method === 'otsu' ? cv.THRESH_OTSU : cv.THRESH_TRIANGLE));
      }
    }
    else {
      const m = th.method === 'adaptiveMean' ? cv.ADAPTIVE_THRESH_MEAN_C : cv.ADAPTIVE_THRESH_GAUSSIAN_C;
      cv.adaptiveThreshold(img, bin, 255, m, cv.THRESH_BINARY, th.blockSize, th.C);
    }
    return { bin, T };
  }

  /** Hole filling: background not reachable from the (padded) border → foreground. */
  function fillHoles(cv, t, bin) {
    const pad = t(new cv.Mat());
    cv.copyMakeBorder(bin, pad, 1, 1, 1, 1, cv.BORDER_CONSTANT, new cv.Scalar(0));
    const empty = t(new cv.Mat());
    cv.floodFill(pad, empty, new cv.Point(0, 0), new cv.Scalar(255));   // reachable background → 255
    const W = bin.cols, H = bin.rows, PW = W + 2, src = pad.data, dst = bin.data;
    for (let y = 0; y < H; y++) {
      const ro = (y + 1) * PW + 1, bo = y * W;
      for (let x = 0; x < W; x++) if (src[ro + x] === 0) dst[bo + x] = 255;   // unreached = hole
    }
  }

  /** Open → close → fill holes → minArea. Returns {bin, cc: Int32Array, nComp} with cc ids 1..nComp (contiguous). */
  function morphologyStage(cv, t, bin0, cfg) {
    const m = cfg.morphology;
    let bin = bin0;
    if (m.openRadius > 0) { const o = t(new cv.Mat()); cv.morphologyEx(bin, o, cv.MORPH_OPEN, ellipse(cv, t, m.openRadius)); bin = o; }
    if (m.closeRadius > 0) { const o = t(new cv.Mat()); cv.morphologyEx(bin, o, cv.MORPH_CLOSE, ellipse(cv, t, m.closeRadius)); bin = o; }
    if (bin === bin0) bin = deepCopy(cv, t, bin0);
    if (m.fillHoles) fillHoles(cv, t, bin);
    const lab = t(new cv.Mat()), stats = t(new cv.Mat()), cents = t(new cv.Mat());
    const n = cv.connectedComponentsWithStats(bin, lab, stats, cents, 8, cv.CV_32S);
    const remap = new Int32Array(n);
    let k = 0;
    for (let i = 1; i < n; i++) remap[i] = stats.intAt(i, cv.CC_STAT_AREA) >= m.minArea ? ++k : 0;
    const src = lab.data32S, N = src.length, cc = new Int32Array(N), bd = bin.data;
    for (let p = 0; p < N; p++) { const v = remap[src[p]]; cc[p] = v; bd[p] = v ? 255 : 0; }
    return { bin, cc, nComp: k };
  }

  /**
   * Distance-transform marker watershed (docs/06), pipeline 1.1.0:
   *  D11 markers: seeds = D_s ≥ α·max(D_s) with the GLOBAL max (frozen α semantics); any mask component that receives no
   *      seed (e.g. a small isolated nucleus) is rescued with D_s ≥ α·max over that component, so no object is deleted.
   *      Seeds are grouped into markers by 8-connected components.
   *  D12 flood: an in-mask hierarchical-queue (Meyer 1994; Vincent & Soille 1991) priority flood on the quantised relief
   *      255 − round(255·D_s/globalMax): 256 levels, FIFO within a level, a pixel takes its label when pushed and enters
   *      the bucket max(current level, own relief). Only mask pixels are flooded; there is no background marker and no
   *      dam, so the labels partition the mask exactly (every component holds ≥ 1 seed and is 8-connected).
   * Replaces cv.watershed, whose background marker captured ~22 % of mask pixels and gave asymmetric partitions of
   * symmetric pairs (Lumen review B2).
   */
  function watershedStage(cv, t, bin, cc, nComp, cfg) {
    const W = bin.cols, H = bin.rows, N = W * H;
    if (nComp === 0) return new Int32Array(N);
    // HEAP-GROWTH SAFETY: any Mat allocation may grow the Wasm heap and detach existing typed-array views. The mask is
    // copied into JS memory; each Mat view is read after the last allocation that precedes its loop.
    const bd = Uint8Array.from(bin.data);
    const dist = t(new cv.Mat());
    cv.distanceTransform(bin, dist, cv.DIST_L2, 5);
    let D = dist;
    if (cfg.instance.smoothSigma > 0) {
      const s = t(new cv.Mat());
      cv.GaussianBlur(dist, s, new cv.Size(0, 0), cfg.instance.smoothSigma, cfg.instance.smoothSigma, cv.BORDER_REFLECT);
      D = s;
    }
    const isSeed = new Uint8Array(N), relief8 = new Uint8Array(N);
    {
      const d = D.data32F;   // no allocation inside this block
      const compMax = new Float32Array(nComp + 1);
      let gmax = 0;
      for (let p = 0; p < N; p++) { const c = cc[p]; if (c && d[p] > compMax[c]) compMax[c] = d[p]; }
      for (let c = 1; c <= nComp; c++) if (compMax[c] > gmax) gmax = compMax[c];
      const alpha = cfg.instance.alpha, tg = alpha * gmax, has = new Uint8Array(nComp + 1);
      for (let p = 0; p < N; p++) { const c = cc[p]; if (c && d[p] > 0 && d[p] >= tg) { isSeed[p] = 1; has[c] = 1; } }
      for (let p = 0; p < N; p++) { const c = cc[p]; if (c && !has[c] && compMax[c] > 0 && d[p] >= alpha * compMax[c]) isSeed[p] = 1; }   // D11 rescue
      const inv = gmax > 0 ? 255 / gmax : 0;
      for (let p = 0; p < N; p++) { if (bd[p]) { const v = 255 - Math.round(d[p] * inv); relief8[p] = v < 0 ? 0 : v; } else relief8[p] = 255; }
    }
    const seed = t(new cv.Mat(H, W, cv.CV_8UC1, new cv.Scalar(0)));
    seed.data.set(isSeed);
    const markers = t(new cv.Mat());
    cv.connectedComponents(seed, markers, 8, cv.CV_32S);   // last allocation of this stage
    const out = new Int32Array(N);
    { const md = markers.data32S; for (let p = 0; p < N; p++) if (isSeed[p]) out[p] = md[p]; }
    // Hierarchical queue: one growable FIFO per relief level.
    const buckets = new Array(256);
    for (let l = 0; l < 256; l++) buckets[l] = [];
    for (let p = 0; p < N; p++) if (out[p]) buckets[relief8[p]].push(p);
    for (let lev = 0; lev < 256; lev++) {
      const B = buckets[lev];
      for (let i = 0; i < B.length; i++) {   // B grows while iterated: FIFO within the level
        const p = B[i], lab = out[p], x = p % W, y = (p - x) / W;
        for (let dy = -1; dy <= 1; dy++) {
          const yy = y + dy; if (yy < 0 || yy >= H) continue;
          for (let dx = -1; dx <= 1; dx++) {
            const xx = x + dx; if (xx < 0 || xx >= W || (dx === 0 && dy === 0)) continue;
            const q = yy * W + xx;
            if (bd[q] && out[q] === 0) { out[q] = lab; const rq = relief8[q]; buckets[rq > lev ? rq : lev].push(q); }
          }
        }
      }
      buckets[lev] = null;   // release memory as levels complete
    }
    return out;
  }

  /**
   * Drop instances (minArea, border) and relabel contiguously 1..count in raster order of first pixel.
   * NOTE: minArea is applied a SECOND time here, after instance separation (it was first applied to mask components in
   * morphologyStage). Watershed fragments smaller than minArea are DELETED (their pixels become background), NOT merged
   * into a neighbour, so with watershed the union of labels can be slightly smaller than the cleaned mask (the D12 flood
   * itself covers the mask exactly; only this filter removes pixels).
   */
  function finalizeLabels(lab, W, H, cfg) {
    const N = W * H;
    let maxId = 0;
    for (let p = 0; p < N; p++) if (lab[p] > maxId) maxId = lab[p];
    const area = new Int32Array(maxId + 1), border = new Uint8Array(maxId + 1);
    for (let p = 0; p < N; p++) {
      const l = lab[p]; if (!l) continue; area[l]++;
      const x = p % W; if (x === 0 || x === W - 1 || p < W || p >= N - W) border[l] = 1;
    }
    const keep = new Uint8Array(maxId + 1);
    for (let l = 1; l <= maxId; l++) keep[l] = area[l] > 0 && area[l] >= cfg.morphology.minArea && !(cfg.morphology.removeBorder && border[l]) ? 1 : 0;
    const remap = new Int32Array(maxId + 1);
    let k = 0;
    for (let p = 0; p < N; p++) {
      const l = lab[p]; if (!l) continue;
      if (!keep[l]) { lab[p] = 0; continue; }
      if (!remap[l]) remap[l] = ++k;
      lab[p] = remap[l];
    }
    return k;
  }

  /** Per-object morphometry. `raw` = unprocessed analysis channel (8UC1). */
  function measure(cv, labels, count, raw, W, H, scale, umPerPixel) {
    const n = count + 1;
    const area = new Float64Array(n), sx = new Float64Array(n), sy = new Float64Array(n);
    const sxx = new Float64Array(n), syy = new Float64Array(n), sxy = new Float64Array(n), si = new Float64Array(n);
    const x0 = new Int32Array(n).fill(W), y0 = new Int32Array(n).fill(H), x1 = new Int32Array(n).fill(-1), y1 = new Int32Array(n).fill(-1);
    const I = raw.data;
    for (let y = 0, p = 0; y < H; y++) for (let x = 0; x < W; x++, p++) {
      const l = labels[p]; if (!l) continue;
      area[l]++; sx[l] += x; sy[l] += y; sxx[l] += x * x; syy[l] += y * y; sxy[l] += x * y; si[l] += I[p];
      if (x < x0[l]) x0[l] = x; if (x > x1[l]) x1[l] = x; if (y < y0[l]) y0[l] = y; if (y > y1[l]) y1[l] = y;
    }
    const objects = [];
    for (let l = 1; l <= count; l++) {
      const A = area[l], cx = sx[l] / A, cy = sy[l] / A;
      // Central second moments of the pixel set, + 1/12 for the unit-square extent of each pixel.
      const mu20 = sxx[l] / A - cx * cx + 1 / 12, mu02 = syy[l] / A - cy * cy + 1 / 12, mu11 = sxy[l] / A - cx * cy;
      const tr = (mu20 + mu02) / 2, dt = Math.sqrt(((mu20 - mu02) / 2) ** 2 + mu11 * mu11);
      const l1 = tr + dt, l2 = Math.max(tr - dt, 1 / 12);   // λ2 ≥ 1/12 always holds analytically; guards rounding
      const orientation = 0.5 * Math.atan2(2 * mu11, mu20 - mu02) * 180 / Math.PI;
      const bw = x1[l] - x0[l] + 1, bh = y1[l] - y0[l] + 1;
      const shape = contourShape(cv, labels, l, x0[l], y0[l], bw, bh, W, A);
      const P = shape.perimeter;
      const touches = x0[l] === 0 || y0[l] === 0 || x1[l] === W - 1 || y1[l] === H - 1;
      const o = {
        id: l,
        area: A * scale * scale,
        perimeter: P * scale,
        eqDiameter: Math.sqrt(4 * A / Math.PI) * scale,
        circularity: P > 0 ? 4 * Math.PI * A / (P * P) : null,
        // D9: full axis lengths of the ellipse with the same second moments (1/12 convention): 4√λ.
        majorAxis: 4 * Math.sqrt(l1) * scale,
        minorAxis: 4 * Math.sqrt(l2) * scale,
        aspectRatio: Math.sqrt(l1 / l2),
        eccentricity: Math.sqrt(Math.max(0, 1 - l2 / l1)),
        solidity: shape.solidity,
        extent: A / (bw * bh),
        cx: (cx + 0.5) * scale - 0.5,
        cy: (cy + 0.5) * scale - 0.5,
        orientation: orientation === -90 ? 90 : orientation,
        bbox: [x0[l] * scale, y0[l] * scale, bw * scale, bh * scale],
        meanIntensity: si[l] / A,
        integratedIntensity: si[l] * scale * scale,
        touchesBorder: touches,
        small: A < SMALL_AREA_PX,
      };
      if (umPerPixel) {
        o.areaUm2 = o.area * umPerPixel * umPerPixel;
        o.perimeterUm = o.perimeter * umPerPixel;
        o.eqDiameterUm = o.eqDiameter * umPerPixel;
        o.majorAxisUm = o.majorAxis * umPerPixel;
        o.minorAxisUm = o.minorAxis * umPerPixel;
      }
      objects.push(o);
    }
    return objects;
  }

  /**
   * One label inside its bbox. Perimeter = arcLength of the largest outer contour (CHAIN_APPROX_NONE).
   * Solidity (D10, docs/07) = pixelArea / pixel count of the RASTERISED convex hull of all the label's outer-contour
   * points (fillConvexPoly), clamped ≤ 1. Pixel/pixel is consistent with area; polygon/polygon gave 0.98 for a ring and
   * 0.0016 for a 1-px-wide L (Euler review B1).
   */
  function contourShape(cv, labels, id, bx, by, bw, bh, W, pixelArea) {
    const t = scope();
    try {
      const m = t(new cv.Mat(bh + 2, bw + 2, cv.CV_8UC1, new cv.Scalar(0)));
      const md = m.data, MW = bw + 2;
      for (let y = 0; y < bh; y++) { const ro = (by + y) * W + bx, mo = (y + 1) * MW + 1;
        for (let x = 0; x < bw; x++) if (labels[ro + x] === id) md[mo + x] = 255; }
      const contours = t(new cv.MatVector()), hier = t(new cv.Mat());
      cv.findContours(m, contours, hier, cv.RETR_EXTERNAL, cv.CHAIN_APPROX_NONE);
      let best = null, bestA = -1, bestLen = -1;
      for (let i = 0; i < contours.size(); i++) {
        const c = t(contours.get(i));
        const a = cv.contourArea(c), len = c.rows;
        if (a > bestA || (a === bestA && len > bestLen)) { best = c; bestA = a; bestLen = len; }
      }
      if (!best) return { perimeter: 0, solidity: 1 };
      const perimeter = cv.arcLength(best, true);
      // All outer-contour points (copied into JS before the next allocation: heap growth would detach the views).
      const pts = [];
      for (let i = 0; i < contours.size(); i++) { const c = t(contours.get(i)); const cd = c.data32S; for (let j = 0; j < cd.length; j++) pts.push(cd[j]); }
      const all = t(cv.matFromArray(pts.length / 2, 1, cv.CV_32SC2, pts));
      const hull = t(new cv.Mat());
      cv.convexHull(all, hull, false, true);
      const hm = t(new cv.Mat(bh + 2, bw + 2, cv.CV_8UC1, new cv.Scalar(0)));
      cv.fillConvexPoly(hm, hull, new cv.Scalar(255), cv.LINE_8, 0);
      const hullPx = cv.countNonZero(hm);
      return { perimeter, solidity: hullPx > 0 ? Math.min(1, pixelArea / hullPx) : 1 };
    } finally { t.free(); }
  }

  // ---------------------------------------------------------------------------------------------- QC
  function percentileFromHist(hist, total, q) {
    const target = q * (total - 1);
    let cum = 0;
    for (let v = 0; v < hist.length; v++) { cum += hist[v]; if (cum > target) return v; }
    return hist.length - 1;
  }

  /** Solve the n×n system A x = b by Gaussian elimination with partial pivoting; null if singular. */
  function solveLinear(A, b) {
    const n = b.length;
    for (let i = 0; i < n; i++) {
      let m = i;
      for (let r = i + 1; r < n; r++) if (Math.abs(A[r][i]) > Math.abs(A[m][i])) m = r;
      [A[i], A[m]] = [A[m], A[i]]; [b[i], b[m]] = [b[m], b[i]];
      if (Math.abs(A[i][i]) < 1e-12) return null;
      for (let r = i + 1; r < n; r++) { const f = A[r][i] / A[i][i]; for (let c = i; c < n; c++) A[r][c] -= f * A[i][c]; b[r] -= f * b[i]; }
    }
    const x = new Array(n).fill(0);
    for (let i = n - 1; i >= 0; i--) { let s = b[i]; for (let c = i + 1; c < n; c++) s -= A[i][c] * x[c]; x[i] = s / A[i][i]; }
    return x;
  }

  /**
   * Least-squares quadratic surface z = c0 + c1u + c2v + c3u² + c4uv + c5v² through tile values (u, v ∈ [−1, 1]).
   * NU = 1 − max(min, 0)/max of the fitted surface over a 33×33 grid on [−1, 1]²; F = ((SS_tot − SS_res)/5)/(SS_res/(n − 6))
   * (quadratic vs constant). Same algorithm as the normative reference m9Reference() in
   * tests/adversarial/lumen/nu/m9_conformance.mjs (D17, §8d), including null when SS_res = 0 or max ≤ 0.
   */
  function quadraticSurfaceNU(pts) {
    const feat = (u, v) => [1, u, v, u * u, u * v, v * v];
    const A = Array.from({ length: 6 }, () => new Array(6).fill(0)), b = new Array(6).fill(0);
    for (const [u, v, y] of pts) { const f = feat(u, v); for (let i = 0; i < 6; i++) { b[i] += f[i] * y; for (let j = 0; j < 6; j++) A[i][j] += f[i] * f[j]; } }
    const c = solveLinear(A, b);
    if (!c) return null;
    let ym = 0; for (const p of pts) ym += p[2]; ym /= pts.length;
    let ssT = 0, ssR = 0;
    for (const [u, v, y] of pts) { const f = feat(u, v); let s = 0; for (let k = 0; k < 6; k++) s += c[k] * f[k]; ssT += (y - ym) ** 2; ssR += (y - s) ** 2; }
    let mn = Infinity, mx = -Infinity;
    for (let i = 0; i <= 32; i++) for (let j = 0; j <= 32; j++) {
      const f = feat(-1 + i / 16, -1 + j / 16); let s = 0; for (let k = 0; k < 6; k++) s += c[k] * f[k];
      if (s < mn) mn = s; if (s > mx) mx = s;
    }
    if (!(mx > 0) || !(ssR > 0)) return null;   // §8d: degenerate surface or exact fit → not assessable (both null)
    return { nu: 1 - Math.max(mn, 0) / mx, F: ((ssT - ssR) / 5) / (ssR / Math.max(1, pts.length - 6)) };
  }

  /**
   * D17 / M9 object-contrast non-uniformity (docs/algorithm-decisions.md §8d), on the analysis channel in the objects-bright
   * polarity (inverted if cfg.invert): (i) T = I − open(I, r), r = background.radius, opening with the 'regular' octagon
   * and no smoothing (the additive offset cancels); (ii) provisional object mask = Otsu on Gaussian σ1 of T; (iii) 8×8 tiles, each
   * with ≥ 30 mask pixels contributes p90 of T over its mask pixels (value at sorted index ⌊0.9(n−1)⌋); (iv) quadratic
   * surface + F; (v) NU = 1 − min/max (gain cancels). Returns {nu, F, tiles}; nu = F = null when < 16 tiles qualify or the
   * image is constant. [measured on synthetic tuning data only; thresholds unvalidated on real data, K10]
   */
  function objectContrastNU(cv, raw, cfg) {
    const t = scope();
    try {
      const W = raw.cols, H = raw.rows, N = W * H;
      let src = raw;
      if (cfg.invert) { const inv = t(new cv.Mat()); cv.bitwise_not(raw, inv); src = inv; }
      // Step 1 (§8d): T = I − open(I, r). Unsmoothed opening (the reference has no σ2 estimate) with the 'regular'
      // octagon approximating the reference's ellipse (conformance: m9_conformance.mjs).
      const kc = t(cv.getStructuringElement(cv.MORPH_CROSS, new cv.Size(3, 3)));
      const kr = t(cv.getStructuringElement(cv.MORPH_RECT, new cv.Size(3, 3)));
      const op = deepCopy(cv, t, src);
      octagonOpenInPlace(cv, op, cfg.background.radius, 'regular', kc, kr);
      const T = t(new cv.Mat()); cv.subtract(src, op, T);
      const sm = t(new cv.Mat()); cv.GaussianBlur(T, sm, new cv.Size(0, 0), 1, 1, cv.BORDER_REFLECT);
      const mm = cv.minMaxLoc(sm);
      if (mm.minVal === mm.maxVal) return { nu: null, F: null, tiles: 0 };
      const bin = t(new cv.Mat()); cv.threshold(sm, bin, 0, 255, cv.THRESH_BINARY | cv.THRESH_OTSU);   // last allocation
      const td = T.data, bd = bin.data;   // views read after the last allocation
      const pts = [], hist = new Int32Array(256);
      for (let ty = 0; ty < NU_GRID; ty++) {
        const y0 = Math.floor(ty * H / NU_GRID), y1 = Math.floor((ty + 1) * H / NU_GRID);
        for (let tx = 0; tx < NU_GRID; tx++) {
          const x0 = Math.floor(tx * W / NU_GRID), x1 = Math.floor((tx + 1) * W / NU_GRID);
          hist.fill(0); let n = 0;
          for (let y = y0; y < y1; y++) for (let x = x0, p = y * W + x0; x < x1; x++, p++) if (bd[p]) { hist[td[p]]++; n++; }
          if (n < NU_MIN_TILE_PX) continue;
          const k = Math.floor(0.9 * (n - 1)); let cum = 0, v = 0;
          for (; v < 256; v++) { cum += hist[v]; if (cum > k) break; }
          pts.push([((tx + 0.5) / NU_GRID) * 2 - 1, ((ty + 0.5) / NU_GRID) * 2 - 1, v]);
        }
      }
      if (pts.length < NU_MIN_TILES) return { nu: null, F: null, tiles: pts.length };
      const r = quadraticSurfaceNU(pts);
      return r ? { nu: r.nu, F: r.F, tiles: pts.length } : { nu: null, F: null, tiles: pts.length };
    } finally { t.free(); }
  }

  /**
   * Image-level QC on the unprocessed analysis channel `raw` (docs/08). `mask` (Uint8/Int32 array, non-zero = object)
   * enables foregroundFraction and CNR. `cfg` gives polarity (invert) and background radius.
   */
  function computeQC(cv, raw, cfg, scale, mask) {
    const t = scope();
    try {
      // HEAP-GROWTH SAFETY: raw.data is re-read before every loop that follows a Mat allocation (see watershedStage).
      const W = raw.cols, H = raw.rows, N = W * H;
      let I = raw.data;
      const hist = new Float64Array(256);
      let sum = 0, sum2 = 0;
      for (let p = 0; p < N; p++) { const v = I[p]; hist[v]++; sum += v; sum2 += v * v; }
      const mean = sum / N, sd = Math.sqrt(Math.max(0, sum2 / N - mean * mean));
      const pc = q => percentileFromHist(hist, N, q);
      const p1 = pc(0.01), p99 = pc(0.99), p001 = pc(0.001), p999 = pc(0.999);
      // Focus: variance of 3×3 Laplacian; Tenengrad mean(Gx² + Gy²) with 3×3 Sobel.
      const lap = t(new cv.Mat()); cv.Laplacian(raw, lap, cv.CV_32F, 1, 1, 0, cv.BORDER_REFLECT_101);
      const lm = t(new cv.Mat()), ls = t(new cv.Mat()); cv.meanStdDev(lap, lm, ls);
      const lapSd = ls.data64F[0];
      const gx = t(new cv.Mat()), gy = t(new cv.Mat());
      cv.Sobel(raw, gx, cv.CV_32F, 1, 0, 3, 1, 0, cv.BORDER_REFLECT_101);
      cv.Sobel(raw, gy, cv.CV_32F, 0, 1, 3, 1, 0, cv.BORDER_REFLECT_101);
      let ten = 0; const gxd = gx.data32F, gyd = gy.data32F;
      for (let p = 0; p < N; p++) ten += gxd[p] * gxd[p] + gyd[p] * gyd[p];
      // Noise: 1.4826 · MAD(I − median3(I)).
      const med = t(new cv.Mat()); cv.medianBlur(raw, med, 3);
      I = raw.data;
      const md = med.data, rh = new Float64Array(511);
      for (let p = 0; p < N; p++) rh[I[p] - md[p] + 255]++;
      const rMed = percentileFromHist(rh, N, 0.5) - 255;
      const ah = new Float64Array(511);
      for (let v = 0; v < 511; v++) if (rh[v]) ah[Math.abs(v - 255 - rMed)] += rh[v];
      const noiseSigma = 1.4826 * percentileFromHist(ah, N, 0.5);
      // D17/M9 object-contrast non-uniformity (computed first: its own allocations precede every view it reads).
      const nu = objectContrastNU(cv, raw, cfg);
      // backgroundCV — DIAGNOSTIC ONLY since D17 (no warning): CV of a heavily smoothed background estimate on a ≤128 px
      // copy (opening in the objects-bright polarity, then Gaussian σ=8). Offset-dependent (known issue K2); kept because
      // existing consumers read it. Do not interpret it as illumination non-uniformity; use nonUniformity.
      const f = Math.min(1, QC_BG_SIDE / Math.max(W, H));
      const sw = Math.max(1, Math.round(W * f)), sh = Math.max(1, Math.round(H * f));
      const small = t(new cv.Mat());
      if (f < 1) cv.resize(raw, small, new cv.Size(sw, sh), 0, 0, cv.INTER_AREA); else raw.copyTo(small);
      if (cfg.invert) cv.bitwise_not(small, small);
      const r = Math.max(3, Math.round(cfg.background.radius * f));
      const opened = t(new cv.Mat()); cv.morphologyEx(small, opened, cv.MORPH_OPEN, ellipse(cv, t, r));
      const bg = t(new cv.Mat()); cv.GaussianBlur(opened, bg, new cv.Size(0, 0), 8, 8, cv.BORDER_REFLECT);
      if (cfg.invert) cv.bitwise_not(bg, bg);
      const bm = t(new cv.Mat()), bs = t(new cv.Mat()); cv.meanStdDev(bg, bm, bs);
      const backgroundCV = bm.data64F[0] > 0 ? bs.data64F[0] / bm.data64F[0] : null;

      let foregroundFraction = null, cnr = null;
      if (mask) {
        I = raw.data;
        let nf = 0, sf = 0, nb = 0, sb = 0, sb2 = 0;
        for (let p = 0; p < N; p++) { const v = I[p]; if (mask[p]) { nf++; sf += v; } else { nb++; sb += v; sb2 += v * v; } }
        foregroundFraction = nf / N;
        if (nf > 0 && nb > 1) {
          const mb = sb / nb, sdb = Math.sqrt(Math.max(0, sb2 / nb - mb * mb));
          cnr = sdb > 0 ? Math.abs(sf / nf - mb) / sdb : null;
        }
      }
      const qc = {
        meanIntensity: mean,
        medianIntensity: pc(0.5),
        rmsContrast: sd,
        michelson: p99 + p1 > 0 ? (p99 - p1) / (p99 + p1) : 0,
        pctSaturated: 100 * hist[255] / N,
        pctZero: 100 * hist[0] / N,
        dynamicRange: (p999 - p001) / 255,
        laplacianVar: lapSd * lapSd,
        tenengrad: ten / N,
        noiseSigma,
        backgroundCV,
        nonUniformity: nu.nu,
        nonUniformityF: nu.F,
        nonUniformityTiles: nu.tiles,
        foregroundFraction,
        cnr,
        warnings: [],
      };
      qc.warnings = qcWarnings(qc, cfg, scale);
      return qc;
    } finally { t.free(); }
  }

  /** Heuristic warnings ("possible issue"), never verdicts. Thresholds are engineering heuristics [R] (docs/08). */
  function qcWarnings(qc, cfg, scale) {
    const w = [], f = x => (Math.round(x * 100) / 100).toString();
    if (qc.pctSaturated > 0.5) w.push(`Possible saturation: ${f(qc.pctSaturated)}% of pixels at 255 (> 0.5%); bright intensities are clipped.`);
    if (qc.pctZero > 0.5) w.push(`Possible clipping at zero: ${f(qc.pctZero)}% of pixels at 0 (> 0.5%); check offset/exposure.`);
    if (qc.dynamicRange < 0.2) w.push(`Low dynamic range: ${f(qc.dynamicRange * 100)}% of the 8-bit range used (p0.1–p99.9); image may be under-exposed.`);
    if (qc.noiseSigma > 8) w.push(`High noise estimate: σ ≈ ${f(qc.noiseSigma)} grey levels; consider denoising.`);
    if (qc.nonUniformity !== null && qc.nonUniformityF !== null && qc.nonUniformity > NU_WARN && qc.nonUniformityF > NU_F_WARN)
      w.push(`Possible uneven illumination of the objects: fitted object-contrast surface varies by ${f(qc.nonUniformity)} (F ${f(qc.nonUniformityF)}); mean and integrated intensities depend on position. Segmentation may still be fine; flat-field correction is outside the app.`);
    if (qc.foregroundFraction !== null) {
      if (qc.foregroundFraction < 0.05) w.push(`Sparse foreground: ${f(qc.foregroundFraction * 100)}% of pixels (< 5%); Otsu may set the threshold too low — consider Triangle.`);
      else if (qc.foregroundFraction > 0.6) w.push(`Large foreground fraction: ${f(qc.foregroundFraction * 100)}% (> 60%); check polarity (invert) and threshold.`);
    }
    if (qc.cnr !== null && qc.cnr < 3) w.push(`Low contrast-to-noise: CNR ${f(qc.cnr)} (< 3); segmentation may be unreliable (CNR uses the same mask, so it is optimistic).`);
    if (scale > 1) w.push(`Analysed at reduced resolution: 1 analysis px = ${f(scale)} original px (maxSide ${cfg.maxSide}); small objects lose detail.`);
    return w;
  }

  // ---------------------------------------------------------------------------------------------- public API
  const PROGRESS = { decode: 2, channel: 5, background: 15, denoise: 30, clahe: 38, threshold: 45, morphology: 55, instance: 65, measure: 82, qc: 92, preview: 97, done: 100 };

  function analyze(cv, imageData, config, onProgress) {
    const cfg = normalizeConfig(config);
    validateImageData(imageData);
    const timings = {};
    let stage = 'decode', t0 = now();
    const mark = next => {
      const t1 = now(); timings[stage] = (timings[stage] || 0) + (t1 - t0); t0 = t1; stage = next;
      if (typeof onProgress === 'function') { try { onProgress(next, PROGRESS[next]); } catch (_) { /* UI errors must not break analysis */ } }
    };
    const tStart = now();
    const t = scope();
    try {
      if (typeof onProgress === 'function') { try { onProgress('decode', PROGRESS.decode); } catch (_) { /* ignore */ } }
      mark('channel');
      const { mat: raw, scale } = extractChannel(cv, t, imageData, cfg);
      const W = raw.cols, H = raw.rows, N = W * H;
      const pre = preprocess(cv, t, raw, cfg, mark);
      mark('threshold');
      const { bin: bin0, T } = thresholdStage(cv, t, pre, cfg);
      mark('morphology');
      const { bin, cc, nComp } = morphologyStage(cv, t, bin0, cfg);
      mark('instance');
      const labels = cfg.instance.method === 'watershed' ? watershedStage(cv, t, bin, cc, nComp, cfg) : cc;
      const count = finalizeLabels(labels, W, H, cfg);
      mark('measure');
      const objects = measure(cv, labels, count, raw, W, H, scale, cfg.calibration.umPerPixel);
      mark('qc');
      const qc = computeQC(cv, raw, cfg, scale, labels);
      if (count === 0) qc.warnings.push('No objects detected with this configuration.');
      mark('preview');
      const processed = new Uint8ClampedArray(N * 4), pd = pre.data;
      for (let p = 0, j = 0; p < N; p++, j += 4) { const v = pd[p]; processed[j] = v; processed[j + 1] = v; processed[j + 2] = v; processed[j + 3] = 255; }
      mark('done');
      timings.total = now() - tStart;
      return {
        width: W, height: H, scale, labels, count,
        threshold: T === null ? null : T,
        objects, qc, processed, timings,
        config: cfg,
        opencv: opencvVersion(cv), pipelineVersion: VERSION,
      };
    } catch (e) {
      throw wrapError(cv, e, stage);
    } finally {
      t.free();
    }
  }

  function qualityMetrics(cv, imageData, config) {
    const cfg = normalizeConfig(config);
    validateImageData(imageData);
    const t = scope();
    try {
      const { mat: raw, scale } = extractChannel(cv, t, imageData, cfg);
      return computeQC(cv, raw, cfg, scale, null);
    } catch (e) {
      throw wrapError(cv, e, 'qc');
    } finally {
      t.free();
    }
  }

  // ---------------------------------------------------------------------------------------------- Edge Lab (D22)
  // Masterclass slides 6–7: cv.imread → cv.cvtColor(RGBA2GRAY) → cv.GaussianBlur → cv.Canny → cv.imshow (docs/architecture.md
  // §7.1). Additive in pipeline 1.2.0: analyze()/qualityMetrics() are unchanged. Edges are clues, not understanding: an edge
  // pixel marks a local intensity gradient above a threshold, not a cell boundary.
  const EDGE_DEFAULTS = deepFreeze({ blurKsize: 5, blurSigma: 0, low: 50, high: 150, L2gradient: false, maxSide: 2048, thumbnails: true });
  const EDGE_THUMB_SIDE = 160;   // row 116: step thumbnails, longer side ≤ 160 px (INTER_AREA)
  // [min, max, kind]; out-of-range values are clamped (with a note), non-finite / wrong type throws (like normalizeConfig).
  const EDGE_SCHEMA = deepFreeze({
    blurKsize: [1, 31, 'odd'],   // 1 = no blur: a 1×1 Gaussian kernel is the identity (measured bit-exact, σ = 0, 3, 10)
    blurSigma: [0, 10, 'num'],   // 0 = auto. Measured in this build: k = 3/5/7 use fixed tables ([1,2,1]/4, [1,4,6,4,1]/16,
                                 // [2,7,14,18,14,7,2]/64), not the documented σ = 0.3((k−1)/2 − 1) + 0.8 (docs/22 §Edge detection 1)
    low: [0, 500, 'num'],
    high: [0, 500, 'num'],
    maxSide: [64, 4096, 'int'],
  });
  const EDGE_APERTURE = 3;       // Sobel aperture inside cv.Canny (fixed; slide 7 exposes only the two thresholds)
  const EDGE_PROGRESS = { read: 10, cvtColor: 30, blur: 50, canny: 75, show: 92, done: 100 };

  /**
   * Normalise Edge Lab options: defaults, clamping, odd blurKsize, low ≤ high. Unknown keys / wrong types throw (stage
   * 'config'). If `notes` (array) is given, a human-readable note is pushed for every clamp or swap.
   */
  function normalizeEdgeOptions(partial, notes) {
    try { return normalizeEdgeOptionsImpl(partial, Array.isArray(notes) ? notes : []); } catch (e) { if (e && typeof e === 'object' && !e.stage) e.stage = 'config'; throw e; }
  }
  function normalizeEdgeOptionsImpl(partial, notes) {
    if (partial == null) partial = {};
    if (typeof partial !== 'object' || Array.isArray(partial)) throw new Error('edge options must be an object');
    const o = clone(EDGE_DEFAULTS);
    for (const k of Object.keys(partial)) {
      if (!(k in o)) throw new Error('unknown edge option: ' + k);
      if (partial[k] !== undefined && partial[k] !== null) o[k] = partial[k];
    }
    if (typeof o.L2gradient !== 'boolean') throw new Error('invalid L2gradient: must be boolean');
    if (typeof o.thumbnails !== 'boolean') throw new Error('invalid thumbnails: must be boolean');
    for (const [k, [lo, hi, kind]] of Object.entries(EDGE_SCHEMA)) {
      const x0 = o[k];
      if (typeof x0 !== 'number' || !Number.isFinite(x0)) throw new Error(`invalid ${k}: must be a finite number`);
      let x = kind === 'num' ? x0 : Math.round(x0);
      x = Math.min(hi, Math.max(lo, x));
      if (kind === 'odd' && x % 2 === 0) x = x + 1 <= hi ? x + 1 : x - 1;   // Gaussian kernel size must be odd
      if (x !== x0) notes.push(`${k} ${x0} → ${x} (allowed ${lo}–${hi}${kind === 'odd' ? ', odd' : kind === 'int' ? ', integer' : ''})`);
      o[k] = x;
    }
    if (o.high < o.low) {
      notes.push(`low (${o.low}) was above high (${o.high}); swapped so that low ≤ high`);
      const tmp = o.low; o.low = o.high; o.high = tmp;
    }
    // Lumen NB8: σ is NOT clamped (the stored value is what was asked for), but a k×k kernel only holds ±(k−1)/2 px. When that
    // half-width is below 1.5σ the kernel is a truncated Gaussian (≥ ~13 % of the mass cut off) that behaves more like a k×k box.
    if (o.blurSigma > 0 && o.blurKsize === 1) notes.push(`blurSigma ${o.blurSigma} has no effect with blurKsize 1 (a 1×1 kernel is the identity: no blur)`);
    else if (o.blurSigma > 0 && (o.blurKsize - 1) / 2 < 1.5 * o.blurSigma) {
      notes.push(`blurSigma ${o.blurSigma} is truncated by the ${o.blurKsize}×${o.blurKsize} kernel (half-width ${(o.blurKsize - 1) / 2} px < 1.5σ), so the blur is closer to a ${o.blurKsize}×${o.blurKsize} box than a Gaussian of σ ${o.blurSigma}; use blurKsize ≥ ${2 * Math.ceil(3 * o.blurSigma) + 1} for a full Gaussian`);
    }
    return o;
  }

  // Lumen NB1: RGBA2GRAY weights (BT.601) — the share of a single channel's contrast that survives the grey conversion.
  const GRAY_WEIGHTS = Object.freeze({ red: 0.299, green: 0.587, blue: 0.114 });
  const DOMINANT_SHARE = 0.8;      // one channel holds ≥ 80 % of the summed per-channel variance
  const COLOR_SAMPLE_PX = 65536;   // strided sample of the RGBA input (deterministic, no Mat)

  /**
   * Which colour channel carries the signal? Per-channel variance of R, G, B on a strided sample of the RGBA input (alpha
   * ignored). Returns {dominantChannel: 'red'|'green'|'blue'|null, share, sd: {red, green, blue}}. Grey images (R = G = B)
   * give shares of 1/3 each → null. Near-constant images (summed variance < 1) → null.
   */
  function colourDominance(rgba, nPx) {
    const step = Math.max(1, Math.floor(nPx / COLOR_SAMPLE_PX));
    const s = [0, 0, 0], q = [0, 0, 0];
    let n = 0;
    for (let p = 0; p < nPx; p += step, n++) {
      const j = p * 4;
      for (let c = 0; c < 3; c++) { const v = rgba[j + c]; s[c] += v; q[c] += v * v; }
    }
    const v = s.map((sum, c) => Math.max(0, q[c] / n - (sum / n) ** 2));
    const tot = v[0] + v[1] + v[2];
    const names = ['red', 'green', 'blue'];
    const sd = { red: Math.sqrt(v[0]), green: Math.sqrt(v[1]), blue: Math.sqrt(v[2]) };
    if (!(tot >= 1)) return { dominantChannel: null, share: null, sd };
    const c = v.indexOf(Math.max(...v)), share = v[c] / tot;
    return { dominantChannel: share >= DOMINANT_SHARE ? names[c] : null, share, sd };
  }

  /**
   * Lumen NB6: block-MAX reduction of an 8-bit edge map (0/255) to w×h, so a 1-px edge stays visible (255) in the thumbnail.
   * Target pixel (x, y) = max over source columns [⌊x·W/w⌋, ⌈(x+1)·W/w⌉) × rows [⌊y·H/h⌋, ⌈(y+1)·H/h⌉) (blocks may overlap by one
   * pixel when W/w is not an integer). Separable (rows, then columns), O(W·H), pure JS (no Mat). Returns RGBA.
   */
  function maxPoolEdges(src, W, H, w, h) {
    // Block bounds are computed once per axis (Forge E4), not per row: [b0[i], b1[i]) in source coordinates.
    const bounds = (S, s) => {
      const b0 = new Int32Array(s), b1 = new Int32Array(s);
      for (let i = 0; i < s; i++) { b0[i] = Math.floor(i * S / s); b1[i] = Math.max(b0[i] + 1, Math.floor(((i + 1) * S + s - 1) / s)); }
      return [b0, b1];
    };
    const [cx0, cx1] = bounds(W, w), [ry0, ry1] = bounds(H, h);
    const rows = new Uint8Array(H * w);
    for (let y = 0; y < H; y++) {
      const r = y * W, o = y * w;
      for (let x = 0; x < w; x++) { let m = 0; for (let i = r + cx0[x], e = r + cx1[x]; i < e; i++) if (src[i] > m) m = src[i]; rows[o + x] = m; }
    }
    const out = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++) {
      const y0 = ry0[y], y1 = ry1[y];
      for (let x = 0; x < w; x++) {
        let m = 0; for (let i = y0; i < y1; i++) if (rows[i * w + x] > m) m = rows[i * w + x];
        const j = (y * w + x) * 4; out[j] = out[j + 1] = out[j + 2] = m; out[j + 3] = 255;
      }
    }
    return out;
  }

  const isCanvasLike = x => !!x && typeof x === 'object' && typeof x.getContext === 'function' && typeof x.width === 'number' && typeof x.height === 'number';

  /**
   * Run `fn` with temporary global shims that let the vendored cv.imread / cv.imshow accept an OffscreenCanvas inside a
   * Web Worker. Measured in vendor/opencv-4.12.0/opencv.js (docs/13 "Edge Lab"): imread evaluates `img instanceof
   * HTMLImageElement` and then `img instanceof HTMLCanvasElement || img instanceof OffscreenCanvas`; imshow accepts only
   * `canvas instanceof HTMLCanvasElement`. A worker defines neither DOM class, so both throw ReferenceError there.
   * Shims are installed ONLY for globals that are undefined, ONLY for the duration of the synchronous call, and removed in
   * `finally`: HTMLImageElement matches nothing; HTMLCanvasElement matches OffscreenCanvas instances. On the main thread
   * (DOM classes defined) nothing is installed.
   */
  function withCanvasShims(fn) {
    const g = typeof globalThis !== 'undefined' ? globalThis : (typeof self !== 'undefined' ? self : {});
    const added = [];
    try {
      if (typeof g.HTMLImageElement === 'undefined') {
        g.HTMLImageElement = class MSRLNoHTMLImageElement { static [Symbol.hasInstance]() { return false; } };
        added.push('HTMLImageElement');
      }
      if (typeof g.HTMLCanvasElement === 'undefined' && typeof g.OffscreenCanvas === 'function') {
        const OC = g.OffscreenCanvas;
        g.HTMLCanvasElement = class MSRLOffscreenAsCanvas { static [Symbol.hasInstance](x) { return x instanceof OC; } };
        added.push('HTMLCanvasElement');
      }
      return fn();
    } finally {
      for (const k of added) { try { delete g[k]; } catch (_) { g[k] = undefined; } }
    }
  }

  /** True for errors raised by the DOM type checks of cv.imread/imshow (JS errors), not for OpenCV (numeric) exceptions. */
  const isDomIoError = e => e instanceof Error && (e instanceof ReferenceError || e instanceof TypeError || /valid canvas/i.test(e.message));

  /** Fallback for cv.imshow (8UC1 edges → RGBA → putImageData); same pixels as cv.imshow (GRAY2RGBA, alpha 255). */
  function putEdges(canvas, edges, W, H) {
    canvas.width = W; canvas.height = H;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('output canvas has no 2d context');
    const id = typeof ctx.createImageData === 'function' ? ctx.createImageData(W, H) : new ImageData(W, H);
    const d = id.data;
    for (let p = 0, j = 0; p < edges.length; p++, j += 4) { const v = edges[p]; d[j] = v; d[j + 1] = v; d[j + 2] = v; d[j + 3] = 255; }
    ctx.putImageData(id, 0, 0);
  }

  /**
   * Step thumbnail (row 116) from a real intermediate Mat (8UC1 or 8UC4): INTER_AREA downscale so the longer side ≤ maxSide
   * (never upscaled), grey → RGBA, copied out to JS. The temporary Mats are registered in the caller's scope and also
   * deleted here as soon as the pixels are copied.
   */
  function stepThumbnail(cv, t, m, maxSide) {
    const W = m.cols, H = m.rows, f = Math.min(1, maxSide / Math.max(W, H));
    const nw = Math.max(1, Math.round(W * f)), nh = Math.max(1, Math.round(H * f));
    let small = m, rgba;
    try {
      if (nw !== W || nh !== H) { small = t(new cv.Mat()); cv.resize(m, small, new cv.Size(nw, nh), 0, 0, cv.INTER_AREA); }
      if (small.channels() === 4) rgba = small;
      else { rgba = t(new cv.Mat()); cv.cvtColor(small, rgba, cv.COLOR_GRAY2RGBA); }
      return { data: new Uint8ClampedArray(rgba.data), width: nw, height: nh, reduce: 'area' };   // copy via a fresh view
    } finally {
      if (rgba && rgba !== small && rgba !== m && !rgba.isDeleted()) rgba.delete();
      if (small !== m && !small.isDeleted()) small.delete();
    }
  }

  /**
   * Edge Lab pipeline (D22, docs/architecture.md §7.1).
   *   input: OffscreenCanvas / HTMLCanvasElement (read with cv.imread) or {data, width, height} RGBA (cv.matFromImageData).
   *   opts:  see EDGE_SCHEMA; plus optional `outCanvas` (OffscreenCanvas / HTMLCanvasElement) → cv.imshow(outCanvas, edges).
   * Steps: read → cvtColor(RGBA2GRAY) → [resize INTER_AREA to maxSide] → GaussianBlur → Canny(low, high, 3, L2) → show.
   * Returns {edges: Uint8Array (w*h, 0/255), width, height, scale, edgeCount, edgeFraction, timings (ms), opts, notes, io,
   * inputWidth, inputHeight, dominantChannel ('red'|'green'|'blue'|null, NB1), channelStats, opencv, pipelineVersion, steps}. `steps` (row 116) = {imread, cvtColor, blur, canny}, each
   * {data: Uint8ClampedArray RGBA, width, height, reduce} with the longer side ≤ 160 px (imread/cvtColor/blur: INTER_AREA,
   * reduce 'area'; canny: block-max, reduce 'max', so thin edges stay visible — NB6), or null when opts.thumbnails === false.
   * Thumbnail time is excluded from the step timings and reported as timings.thumbnails. Every Mat is deleted in `finally`.
   */
  function edgeDetect(cv, input, opts, onProgress) {
    const notes = [];
    let outCanvas = null, rest = opts;
    if (opts && typeof opts === 'object' && !Array.isArray(opts) && 'outCanvas' in opts) {
      ({ outCanvas, ...rest } = opts);
      if (outCanvas != null && !isCanvasLike(outCanvas)) { const e = new Error('outCanvas must be an OffscreenCanvas or HTMLCanvasElement'); e.stage = 'config'; throw e; }
    }
    const o = normalizeEdgeOptions(rest, notes);
    const canvasIn = isCanvasLike(input);
    if (canvasIn) {
      if (!Number.isInteger(input.width) || !Number.isInteger(input.height) || input.width < 1 || input.height < 1) {
        const e = new Error('input canvas width/height must be positive integers'); e.stage = 'input'; throw e;
      }
    } else validateImageData(input);

    const timings = { read: 0, cvtColor: 0, resize: 0, blur: 0, canny: 0, show: 0, thumbnails: 0, total: 0 };
    const steps = o.thumbnails ? {} : null;
    /**
     * Thumbnails are best-effort (Forge E2): a failure sets that step to null, adds a note naming it and keeps the edge result.
     * While a thumbnail runs, `stage` is 'thumbnails', so an error that does propagate is labelled correctly. What still
     * propagates (fatal handling in the worker): numeric throws (Emscripten C++ exceptions, incl. OpenCV out-of-memory),
     * WebAssembly.RuntimeError, and messages that indicate abort / out-of-memory / memory corruption.
     */
    const recoverableThumbError = e => e instanceof Error
      && !(typeof WebAssembly !== 'undefined' && WebAssembly.RuntimeError && e instanceof WebAssembly.RuntimeError)
      && !/out of memory|insufficient memory|failed to allocate|abort|null function|out of bounds|memory access/i.test(e.message || '');
    const bestEffort = (key, make) => {
      if (!steps) return;
      const prev = stage, s0 = now();
      stage = 'thumbnails';
      try { steps[key] = make(); }
      catch (e) {
        timings.thumbnails += now() - s0;
        if (!recoverableThumbError(e)) throw e;   // `stage` stays 'thumbnails' so the outer catch labels it correctly
        steps[key] = null;
        notes.push(`Step thumbnail "${key}" could not be made (${e.message}); the edge result is not affected.`);
        stage = prev;
        return;
      }
      timings.thumbnails += now() - s0;
      stage = prev;
    };
    const thumb = (key, m) => bestEffort(key, () => stepThumbnail(cv, t, m, EDGE_THUMB_SIDE));
    // Canny thumbnail: block-max of the edge map (NB6), so thin edges stay visible; same size rule as the other thumbnails.
    const thumbEdges = (e, W, H) => bestEffort('canny', () => {
      const f = Math.min(1, EDGE_THUMB_SIDE / Math.max(W, H));
      const w = Math.max(1, Math.round(W * f)), h = Math.max(1, Math.round(H * f));
      return { data: maxPoolEdges(e, W, H, w, h), width: w, height: h, reduce: w === W && h === H ? 'none' : 'max' };
    });
    const io = { read: null, show: null };
    const progress = (s) => { if (typeof onProgress === 'function') { try { onProgress(s, EDGE_PROGRESS[s]); } catch (_) { /* UI errors must not break the job */ } } };
    let stage = 'read';
    const tStart = now();
    const t = scope();
    try {
      // ① read
      progress('read');
      let t0 = now(), src;
      if (canvasIn) {
        try { src = t(withCanvasShims(() => cv.imread(input))); io.read = 'cv.imread'; }
        catch (e) {
          if (!isDomIoError(e)) throw e;
          const ctx = input.getContext('2d');
          if (!ctx) throw new Error('input canvas has no 2d context');
          src = t(cv.matFromImageData(ctx.getImageData(0, 0, input.width, input.height)));
          io.read = 'getImageData+cv.matFromImageData';
          notes.push('cv.imread rejected this canvas (' + e.message + '); read with getImageData + cv.matFromImageData instead');
        }
      } else { src = t(cv.matFromImageData(input)); io.read = 'cv.matFromImageData'; }
      const inW = src.cols, inH = src.rows;
      timings.read = now() - t0;
      // NB1: is most of the signal in one colour channel? (cheap strided sample of the RGBA input; no Mat)
      t0 = now();
      const colour = colourDominance(src.data, inW * inH);
      const dominantChannel = colour.dominantChannel;
      if (dominantChannel && GRAY_WEIGHTS[dominantChannel] < 0.5) {
        const keep = Math.round(100 * GRAY_WEIGHTS[dominantChannel]);
        notes.push(`Most signal is in one colour channel (${dominantChannel}); grey conversion keeps ~${keep}% of its contrast — edges may be missing. Lower the thresholds or use a grey export of that channel.`);
      }
      timings.colorCheck = now() - t0;
      thumb('imread', src);

      // ② RGBA → grey (BT.601 weights 0.299 R + 0.587 G + 0.114 B)
      stage = 'cvtColor'; progress('cvtColor'); t0 = now();
      let gray = t(new cv.Mat());
      cv.cvtColor(src, gray, cv.COLOR_RGBA2GRAY);
      src.delete();   // free the 4-channel copy early (peak memory); scope skips deleted objects
      timings.cvtColor = now() - t0;
      thumb('cvtColor', gray);   // full-resolution grey (before the maxSide downscale)

      // downscale to maxSide before the blur (INTER_AREA, same rounding as analyze/extractChannel)
      t0 = now();
      let scale = 1;
      const big = Math.max(inW, inH);
      if (big > o.maxSide) {
        stage = 'resize';
        const f = o.maxSide / big;
        const nw = Math.max(1, Math.round(inW * f)), nh = Math.max(1, Math.round(inH * f));
        const small = t(new cv.Mat());
        cv.resize(gray, small, new cv.Size(nw, nh), 0, 0, cv.INTER_AREA);
        gray.delete(); gray = small;
        scale = big / Math.max(nw, nh);
        notes.push(`Downscaled ${inW}×${inH} → ${nw}×${nh} (maxSide ${o.maxSide}); 1 edge-map px = ${+scale.toFixed(3)} input px.`);
      }
      timings.resize = now() - t0;
      const W = gray.cols, H = gray.rows, N = W * H;

      // ③ Gaussian blur (ksize 1 = identity)
      stage = 'blur'; progress('blur'); t0 = now();
      const blurred = t(new cv.Mat());
      cv.GaussianBlur(gray, blurred, new cv.Size(o.blurKsize, o.blurKsize), o.blurSigma, o.blurSigma, cv.BORDER_DEFAULT);
      timings.blur = now() - t0;
      thumb('blur', blurred);

      // ④ Canny: Sobel 3×3 gradient, non-maximum suppression, hysteresis (low links, high seeds)
      stage = 'canny'; progress('canny'); t0 = now();
      const edgesMat = t(new cv.Mat());
      cv.Canny(blurred, edgesMat, o.low, o.high, EDGE_APERTURE, o.L2gradient);
      const edgeCount = cv.countNonZero(edgesMat);
      const edges = new Uint8Array(edgesMat.data);   // copy via a fresh view (taken after the last allocation)
      timings.canny = now() - t0;
      thumbEdges(edges, W, H);

      // ⑤ show
      stage = 'show'; progress('show'); t0 = now();
      if (outCanvas) {
        try { withCanvasShims(() => cv.imshow(outCanvas, edgesMat)); io.show = 'cv.imshow'; }
        catch (e) {
          if (!isDomIoError(e)) throw e;
          putEdges(outCanvas, edges, W, H);
          io.show = 'putImageData';
          notes.push('cv.imshow rejected this canvas (' + e.message + '); drew the edge map with putImageData instead');
        }
      }
      timings.show = now() - t0;
      progress('done');
      timings.total = now() - tStart;
      return {
        edges, width: W, height: H, scale, inputWidth: inW, inputHeight: inH,
        edgeCount, edgeFraction: N ? edgeCount / N : 0,
        dominantChannel, channelStats: { share: colour.share, sd: colour.sd },
        timings, opts: o, notes, io,
        opencv: opencvVersion(cv), pipelineVersion: VERSION, steps,
      };
    } catch (e) {
      throw wrapError(cv, e, stage);
    } finally {
      t.free();
    }
  }

  return { VERSION, DEFAULT_CONFIG, METHODS, PARAM_SCHEMA, SMALL_AREA_PX, BILATERAL_KSIZE_MAX, normalizeConfig, analyze, qualityMetrics, scope, cvErrorMessage, decodeCvException,
    EDGE_DEFAULTS, EDGE_SCHEMA, normalizeEdgeOptions, edgeDetect, OPENCV_FUNCTIONS_USED };
});
