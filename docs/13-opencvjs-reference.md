# 13 — OpenCV.js implementation reference (verified against the vendored build)

**Sources [D]:** OpenCV.js tutorials root https://docs.opencv.org/4.13.0/d5/d10/tutorial_js_root.html ;
Using OpenCV.js https://docs.opencv.org/4.x/d0/d84/tutorial_js_usage.html ; Image processing
https://docs.opencv.org/4.x/d2/df0/tutorial_js_table_of_contents_imgproc.html ; Contours
https://docs.opencv.org/4.x/d0/d43/tutorial_js_table_of_contents_contours.html ; Watershed
https://docs.opencv.org/4.x/d7/d1c/tutorial_js_watershed.html ; npm package https://www.npmjs.com/package/@techstark/opencv-js .

> Note: `docs.opencv.org` was not reachable from the build sandbox (proxy policy). The API facts below were therefore
> **measured directly** by loading the vendored `opencv.js` in Node 22 (`tests/opencv-api.test.mjs`, script
> `tools/probe-opencv.mjs`). Tutorial links are given for readers.

## Build used
`vendor/opencv/opencv.js` from `@techstark/opencv-js@4.12.0-release.1` (Apache-2.0). OpenCV 4.12.0, Emscripten,
`SINGLE_FILE=1` (Wasm embedded as base64), `USE_PTHREADS=0`, modules `calib3d core dnn features2d flann imgproc js
objdetect photo video`. Size 10.9 MB uncompressed (~2.8 MB gzip/brotli is typical for base64 Wasm + JS — measured
value in 17). Initialisation in Node: ~0.2 s after parse.

## Loading and readiness
The UMD wrapper sets `self.cv` in a worker (`importScripts`). Depending on build, `cv` may be a **Promise** (Emscripten
MODULARIZE) or an object that fires `onRuntimeInitialized`. Robust pattern used by the app:
```js
importScripts('vendor/opencv/opencv.js');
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
| imread / imshow | ✔ | DOM-dependent → **not usable in a worker**; use `cv.matFromImageData` and return `ImageData` |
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
| `cv.exceptionFromPtr(ptr)` is present and decodes `cv::Exception` (`{code, msg}`) in Node; Forge reported it unavailable in the worker | `pipeline.js` `decodeCvException` tries it first, then falls back to reading the libc++ `std::string msg` at offset 4 of the exception object (Forge). Either result is accepted only if it starts with `OpenCV(` |
