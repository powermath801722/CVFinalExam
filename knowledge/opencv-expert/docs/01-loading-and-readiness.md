# Loading OpenCV.js and knowing when it is ready
**Sources:** [D] Using OpenCV.js — https://docs.opencv.org/4.x/d0/d84/tutorial_js_usage.html ; [D] OpenCV.js root — https://docs.opencv.org/4.13.0/d5/d10/tutorial_js_root.html ; [measured] `vendor/opencv-4.12.0/opencv.js` (4.12.0).
* Official docs load `opencv.js` with `<script async onload=...>` and wait for `cv.onRuntimeInitialized`. In newer MODULARIZE builds
  `cv` is a Promise. **Handle both** (see example 01).
* In a worker: `importScripts('../vendor/opencv-4.12.0/opencv.js')`; the UMD wrapper assigns `self.cv`.
* `cv.imread`/`cv.imshow` test `instanceof HTMLImageElement/HTMLCanvasElement` → ReferenceError in a worker as shipped (measured in
  Chromium 158, `tests/edges.browser.mjs`). Analysis uses `cv.matFromImageData`; `edgeDetect` (D22) makes them accept an
  OffscreenCanvas with call-scoped shims (docs/13 "Edge Lab"). `cv.imshow` never accepts OffscreenCanvas on the main thread.
* Build info: `cv.getBuildInformation()` contains `Version control: 4.12.0` — stored in provenance.
* Outdated info warning: tutorials for 3.x show `cv.createCLAHE`; this build exposes `new cv.CLAHE(...)` instead (measured).
* **Gotcha (found by running example 01):** the Emscripten module is a *thenable*. Returning it from an `async` function or `resolve(cv)` hangs forever (recursive `.then`). Delete `cv.then` after readiness.
