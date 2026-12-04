# 13 — OpenCV.js implementation reference (verified against the vendored build)

**Sources [D]:** OpenCV.js tutorials root https://docs.opencv.org/4.13.0/d5/d10/tutorial_js_root.html ;
Using OpenCV.js https://docs.opencv.org/4.x/d0/d84/tutorial_js_usage.html ; Image processing
https://docs.opencv.org/4.x/d2/df0/tutorial_js_table_of_contents_imgproc.html ; Contours
https://docs.opencv.org/4.x/d0/d43/tutorial_js_table_of_contents_contours.html ; Watershed
https://docs.opencv.org/4.x/d7/d1c/tutorial_js_watershed.html ; npm package https://www.npmjs.com/package/@techstark/opencv-js .

> Note: `docs.opencv.org` was not reachable from the build sandbox (proxy policy). The API facts below were therefore
> **measured directly** by loading the vendored `opencv.js` in Node 22. Every API fact on this page is asserted by
> `node --test tests/opencv-api.test.mjs` (written 2026-12-04 after audit N2 found that this note named two files that never
> existed; there is no `tools/probe-opencv.mjs`). Facts that need a real browser worker (`cv.imread`/`cv.imshow` on
> OffscreenCanvas) are asserted in Chromium by `node tests/edges.browser.mjs`. The functions the app calls are exported as
> `MSRLPipeline.OPENCV_FUNCTIONS_USED` (43 names; the test checks each exists here and that the list is complete).
> Tutorial links are given for readers. [D] OpenCV 4.13.0 reference pages were reachable on 2026-12-04 (see docs/22 §Edge detection).

## Build used
`vendor/opencv-4.12.0/opencv.js` from `@techstark/opencv-js@4.12.0-release.1` (Apache-2.0). OpenCV 4.12.0, Emscripten,
`SINGLE_FILE=1` (Wasm embedded as base64), `USE_PTHREADS=0`, modules `calib3d core dnn features2d flann imgproc js
objdetect photo video`. Size 10,872,779 bytes (10.9 MB) uncompressed. `gzip -9 -c vendor/opencv-4.12.0/opencv.js | wc -c` gives 3,523,132 bytes
(3.52 MB) [measured, this repository, 2026-12-03]. Brotli was not measured here; compression on the live site is not measured in docs/17. Initialisation in Node: ~0.2 s after parse.

## Loading and readiness
The UMD wrapper sets `self.cv` in a worker (`importScripts`). Depending on build, `cv` may be a **Promise** (Emscripten
MODULARIZE) or an object that fires `onRuntimeInitialized`. Robust pattern used by the app:
```js
importScripts('vendor/opencv-4.12.0/opencv.js');
async function ready() {
  let m = self.cv;
  if (m instanceof Promise) m = await m;
  else if (!m.Mat) await new Promise(r => (m.onRuntimeInitialized = r));
  return m;
}
```

## Availability table (measured)
| Function | Present | Notes |
|---|---|---|
| imread / imshow | ✔ | DOM type checks → **throw ReferenceError in a worker as shipped**; usable there only through `edgeDetect`'s scoped shims (see "Edge Lab" below). `analyze` uses `cv.matFromImageData` |
| matFromImageData, matFromArray, MatVector | ✔ | |
| cvtColor, split, merge | ✔ | |
| GaussianBlur, medianBlur, blur, bilateralFilter | ✔ | bilateral: 8UC1/8UC3 only |
| equalizeHist | ✔ | |
| createCLAHE | ✘ | use `new cv.CLAHE(clip, new cv.Size(t,t))`, `.apply(src,dst)`, `.delete()` |
| threshold (+THRESH_OTSU=8, THRESH_TRIANGLE) | ✔ | returns the threshold value |
| adaptiveThreshold | ✔ | blockSize odd ≥ 3 |
| morphologyEx, getStructuringElement, erode, dilate | ✔ | |
| connectedComponents, connectedComponentsWithStats | ✔ | `...WithAlgorithm` variant ✘ |
| findContours, drawContours, contourArea, arcLength, boundingRect, minAreaRect, fitEllipse, convexHull, approxPolyDP | ✔ | |
| moments, HuMoments | ✔ | moments returns a plain object `{m00, m10, ..., mu20, ...}` |
| distanceTransform | ✔ | DIST_L2=2, mask 5 |
| watershed | ✔ | needs 8UC3 image + 32SC1 markers |
| Laplacian, Sobel, Canny | ✔ | |
| meanStdDev, minMaxLoc, calcHist, normalize, countNonZero, integral | ✔ | |
| floodFill | ✔ | |
| fastNlMeansDenoising | ✘ | not in build |

## Mat lifecycle rules
1. Every `new cv.Mat`, `cv.matFromImageData`, `MatVector`, `CLAHE`, and every Mat returned inside a `MatVector`
   (`contours.get(i)`) must be `.delete()`d.
2. Use a **scope tracker**: `const t = track(); const a = t(new cv.Mat()); ... finally { t.free(); }`.
3. Measured: leaking 2048×2048 RGBA Mats grew the heap from 128 MB to 512 MB after 20 leaks and an OOM exception at
   ~1 GB — exceptions are thrown as **numbers** (Emscripten pointer), so `catch (e)` must handle non-Error values.

## Pipeline sketch (used in `js/vision/pipeline.js`)
```
rgba = matFromImageData(img) → channel(gray/R/G/B/max) → [invert] → [tophat|gaussDivide] → [gauss|median|bilateral]
     → [CLAHE] → threshold{global|otsu|triangle|adaptiveMean|adaptiveGauss} → [open, close, fillHoles, minArea]
     → instance{cc | dtWatershed(α, σ)} → labels(Int32) → measure(contours, moments, hull) → QC
```

## Additional build facts (measured by Iris in Node 22 against the vendored 4.12.0 build)
| Fact | Consequence |
|---|---|
| `cv.extractChannel` is **absent** | Single channels are extracted in JS from the RGBA buffer (`pipeline.js` `extractChannel`); luminance uses `cvtColor(RGBA2GRAY)` |
| `cv.floodFill(img, new cv.Mat(), seed, val)` accepts an **empty mask** | Hole filling pads the mask by 1 px (`copyMakeBorder`) and flood-fills from (0,0) |
| `cv.VERSION` is **undefined** | Read the version from `cv.getBuildInformation()` (`Version control: 4.12.0`) |
| `cv.HEAPU8.length` does **not** reveal small leaks: an injected 1 MB/run leak over 20 runs at 1024² left it unchanged (spare heap capacity) | Leak tests also use Mat accounting: a Proxy over `cv` records every Mat/MatVector/CLAHE handed to the pipeline and asserts `isDeleted()` afterwards (`tests/vision.test.mjs`) |
| **Heap growth detaches typed-array views.** After the Wasm heap grows, a view taken earlier (`mat.data`, `data32S`, `data32F`, `cv.HEAPU8`) has length 0: reads return `undefined` and writes are silently lost. Found by Forge: a fresh 128 MB worker returned count 0 on the first 2048² run | Re-read `mat.data*` **after the last allocation** that precedes each loop, or copy the data into JS arrays. Regression tests force heap growth mid-pipeline in a fresh process |
| `cv.exceptionFromPtr(ptr)` exists and decodes a valid `cv::Exception` in Node, **but with a garbage pointer (−1, heap−1, 1<<30) it crashes the whole Chromium renderer** (Probe, D15) | **Never call it.** `pipeline.js` `decodeCvException` only reads the libc++ `std::string msg` at offset 4 of the exception object, bounds-checking every address, and accepts the result only if it starts with `OpenCV(` (Forge's decoder) |
| **`mat.clone()` does NOT copy pixels.** It is embind's generic `ClassHandle.clone`: it returns a second JS handle to the same `cv::Mat` (same `data` pointer), so writing to the "clone", e.g. by in-place `erode`, changes the source. Measured: identical `data.byteOffset`, and a write through the clone is visible in the source | Use `src.copyTo(dst)` (verified deep: different pointer, source unchanged). `mat.mat_clone()` also exists but was not verified here. `pipeline.js` uses a `deepCopy()` helper |
| `bilateralFilter` cost explodes for a large window with small `sigmaSpace` (2048², 8UC1, Node): d=21 σ=1 2.1 s; d=25 σ=1 5.1 s; d=29 σ=1 25.2 s; d=31 σ=1 37.5–38.1 s; but d=31 σ=5 or σ=20 4.9 s. Cause not verified [H: denormal-float arithmetic on the vanishing spatial weights] | `pipeline.js` clamps `denoise.ksize` to ≤ 21 when the method is bilateral |
| `cv.erode`/`cv.dilate` work in place (`src === dst`) with the 3-argument overload; default border = `morphologyDefaultBorderValue` (neutral) | Used by the octagon top-hat (D13): exact ellipse r=25 6.9 s → octagon 0.37 s at 2048²; r=250 4.7 s (exact: 572 s, Probe). M9 QC (D17) uses a 'regular' octagon (round(r(√2−1)) square steps spread evenly) because it approximates the disc better: max \|ΔNU\| vs ellipse reference 0.0097 vs 0.0211 alternating (m9_conformance.mjs, synthetic tuning seeds 21–23) |

## Edge Lab: `cv.imread` / `cv.imshow` with OffscreenCanvas in a Web Worker (D22, pipeline 1.2.0; measured by Iris, 2026-12-04)

**What the vendored code does** [measured: `grep -o 'Module\["imread"\]=function.\{0,900\}' vendor/opencv-4.12.0/opencv.js`, same for `imshow`]:
* `cv.imread(src)` evaluates `src instanceof HTMLImageElement` **first**, then `src instanceof HTMLCanvasElement || src instanceof
  OffscreenCanvas`, then `getContext("2d").getImageData(...)` → `cv.matFromImageData`. OffscreenCanvas is accepted in principle,
  but in a worker the first check already throws, because `HTMLImageElement` is not defined there.
* `cv.imshow(dst, mat)` accepts only `dst instanceof HTMLCanvasElement` (OffscreenCanvas is **not** listed), converts to 8U RGBA
  (`GRAY2RGBA` for 8UC1), then `getContext("2d")`, sets `width`/`height`, and calls `putImageData`; its temporary Mat is deleted inside.

**Measured in Chromium 158.0.8127.36 (Playwright, dedicated worker, `node tests/edges.browser.mjs`, synthetic images):**
| Call (worker, no shims) | Result |
|---|---|
| `cv.imread(new OffscreenCanvas(96, 80))` | `ReferenceError: HTMLImageElement is not defined` |
| `cv.imshow(new OffscreenCanvas(1, 1), mat)` | `ReferenceError: HTMLCanvasElement is not defined` |
| Main thread `cv.imshow(OffscreenCanvas, mat)` | `Error: Please input the valid canvas element or id.` |
| Main thread `cv.imread` / `cv.imshow` with `HTMLCanvasElement` | work |

**How `edgeDetect` makes the five named calls work in the worker** (`withCanvasShims` in `js/vision/pipeline.js`): for the
duration of the synchronous `cv.imread` / `cv.imshow` call only, and only if the global is **undefined**, it defines
`HTMLImageElement` (a class that matches nothing) and `HTMLCanvasElement` (a class whose `Symbol.hasInstance` matches
`OffscreenCanvas` instances), and deletes both in `finally`. Nothing is installed on the main thread (the DOM classes exist), and
OpenCV.js itself is not patched. Measured (same run): `io = {read: 'cv.imread', show: 'cv.imshow'}`, no fallback notes; edges
identical to the `{data, width, height}` path; the output OffscreenCanvas pixels equal the edge map; both globals are
`undefined` again afterwards; Mat accounting in the worker 0 live of 4 tracked; `transferToImageBitmap()` of the output works (preview).
**Fallback** (kept, tested in Node and on the main thread): if `cv.imread` / `cv.imshow` throw a JS `ReferenceError`/`TypeError`/
"valid canvas" error, `edgeDetect` reads with `getContext('2d').getImageData` + `cv.matFromImageData`, draws with
`createImageData` + `putImageData` (same pixels as `cv.imshow`: grey→RGBA, alpha 255), records `io.read`/`io.show` accordingly,
and adds a note. OpenCV (numeric) exceptions are never swallowed. The main-thread OffscreenCanvas output case takes this fallback.

**Other Edge Lab facts** [measured, synthetic, OpenCV.js 4.12.0, Node v22.23.5 unless noted]:
| Fact | Consequence |
|---|---|
| `cv.Canny(img, e, 150, 50, …)` is bit-identical to `cv.Canny(img, e, 50, 150, …)` | Matches the docs [D] (OpenCV Canny tutorial, docs/19b D12): the smaller threshold links, the larger seeds. Detector origin: Canny 1986 [E], docs/19 #51. `normalizeEdgeOptions` still swaps and adds a note so the stored thresholds read low ≤ high |
| `cv.GaussianBlur(src, dst, Size(1,1), σ)` is bit-identical to `src` for σ = 0, 3, 10 | `blurKsize: 1` = no blur, but the call is still made (five named steps) |
| Constant image (0, 128, 255) → 0 edge pixels, even with low = high = 0 | Edge count 0 is a valid result, not an error |
| White 30×30 square (x 30–59, y 20–49) on black, `blurKsize 1`: 116 edge pixels (= 4·30 − 4, a closed 1-px ring) at x = 29 and 59, y = 19 and 49 (L1 and L2) | The ring sits on the **lower-coordinate pixel** of each step pair (left/top: outside pixel; right/bottom: inside pixel), so edge maps are offset by ½ px in each axis. Edge maps are not mask outlines |
| Noisy disc (128², default options): L1 216 vs L2 216 edge pixels, 10 differ | `L2gradient` changes which pixels pass hysteresis near threshold, not the overall picture |
| 2048² synthetic, default options, Node, median of 5: read 1.87, cvtColor 4.54, blur 13.07, canny 41.62, total 61.75 ms | Canny dominates; single-threaded build |
| 1024×768 synthetic in a Chromium worker (single run, via `cv.imread`/`cv.imshow`): read 4.8, cvtColor 2.6, blur 4.2, canny 11.7, show 6.7, total 30 ms | One run, not a benchmark; `performance.now()` in workers is coarsened (0.1 ms steps seen) |
| Step thumbnails (row 116; INTER_AREA to ≤ 160 px + GRAY2RGBA, four per run), Node v22.23.5, 4 vCPU, synthetic, median of 7 interleaved runs, `timings.total` on vs `thumbnails:false`: 512² 14.04 vs 6.29 ms (+7.75); 1024×768 17.40 vs 9.57 (+7.83); 2048² 90.10 vs 56.69 (+33.42); 4096×3072 (maxSide 2048) 135.02 vs 67.41 (+67.61). Inside one 512² call: INTER_AREA 512→160 0.9 ms per 1-channel Mat, 2.4 ms for RGBA; an integer ratio (512→128) is about 3× faster (0.22 vs 0.63 ms standalone) | Benchmarks pass `thumbnails:false`; the imread/gray thumbnails scale with the input size because they come from the full-resolution Mats |
| After Lumen NB6 (canny thumbnail = pure-JS block-max instead of INTER_AREA; re-measured the same way): 512² 7.91 vs 3.47 ms (+4.43); 1024×768 17.30 vs 9.61 (+7.68); 2048² 89.37 vs 55.65 (+33.72); 4096×3072 158.20 vs 82.15 (+76.05). Grid of 1-px lines at 2048² → 160²: INTER_AREA max 38/255, block-max 16,191 of 25,600 thumbnail px at 255 | Overhead unchanged within run-to-run noise; thin edges now visible |
