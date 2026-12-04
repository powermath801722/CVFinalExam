---
name: opencv-js
description: OpenCV.js loading, verified API surface, Mat lifecycle, worker-safe I/O. Use when any code that calls `cv.*`.
---

# opencv-js

**Shared by:** opencv-expert, wasm-expert

## When to use
Any code that calls `cv.*`.

## Procedure
1. Load once per worker: `importScripts('../vendor/opencv-4.12.0/opencv.js')`; await readiness (Promise or onRuntimeInitialized).
2. `cv.imread/imshow` throw ReferenceError in a worker as shipped (DOM type checks, docs/13 "Edge Lab"). Analysis uses `cv.matFromImageData(imageData)` and returns typed arrays; the Edge Lab (`edgeDetect`, D22) calls them on OffscreenCanvas only through its call-scoped `withCanvasShims`. Do not install those shims globally.
3. Wrap each function body in a scope: `const t = scope(); try { const a = t(new cv.Mat()); ... } finally { t.free(); }`.
4. Check availability against `docs/13-opencvjs-reference.md` (e.g. `new cv.CLAHE(clip, size)`; no `createCLAHE`, no NL-means).
5. `distanceTransform` returns 32F. `cv.watershed` needs 8UC3 + 32SC1 markers, but the app does not call it: instance separation is the in-mask priority flood in `watershedStage` (D12).
6. Exceptions may be numbers (Emscripten pointers). **Never call `cv.exceptionFromPtr`**: on a garbage pointer it crashes the whole renderer (D15a, docs/performance-report.md §5.4). Use the bounds-checked `decodeCvException` / `cvErrorMessage` from `js/vision/pipeline.js`; an undecodable number is fatal and the worker is restarted.

## Mathematical definitions
See docs/22.

## Scientific considerations
Processing changes intensities — measure intensity on the unprocessed channel.

## Implementation standards
Pure functions in `js/vision/pipeline.js`, shared by worker and Node tests.

## Common mistakes
Forgetting `contours.get(i).delete()`; deleting a Mat twice; using `cv.CV_8UC1` Mat where 32S is required; leaking on early return.

## Verification
Run `node --test tests/vision.test.mjs` (unit) and `node benchmarks/bench.mjs` (leak check by Mat accounting: every tracked cv object deleted, 0 live; heap length is too coarse to prove no leak, decision N7).

## Sources
https://docs.opencv.org/4.13.0/d5/d10/tutorial_js_root.html ; docs/13-opencvjs-reference.md

## Examples
knowledge/opencv-expert/examples/
