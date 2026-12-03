---
name: opencv-js
description: OpenCV.js loading, verified API surface, Mat lifecycle, worker-safe I/O. Use when any code that calls `cv.*`.
---

# opencv-js

**Shared by:** opencv-expert, wasm-expert

## When to use
Any code that calls `cv.*`.

## Procedure
1. Load once per worker: `importScripts('../vendor/opencv/opencv.js')`; await readiness (Promise or onRuntimeInitialized).
2. Never use `cv.imread/imshow` in workers (DOM). Use `cv.matFromImageData(imageData)` and return typed arrays.
3. Wrap each function body in a scope: `const t = scope(); try { const a = t(new cv.Mat()); ... } finally { t.free(); }`.
4. Check availability against `docs/13-opencvjs-reference.md` (e.g. `new cv.CLAHE(clip, size)`; no `createCLAHE`, no NL-means).
5. `cv.watershed` needs 8UC3 + 32SC1 markers; `distanceTransform` returns 32F.
6. Exceptions may be numbers (Emscripten pointers): `catch (e) { msg = typeof e === 'number' ? cv.exceptionFromPtr?.(e)?.msg ?? 'OpenCV error '+e : e.message }`.

## Mathematical definitions
See docs/22.

## Scientific considerations
Processing changes intensities — measure intensity on the unprocessed channel.

## Implementation standards
Pure functions in `js/vision/pipeline.js`, shared by worker and Node tests.

## Common mistakes
Forgetting `contours.get(i).delete()`; deleting a Mat twice; using `cv.CV_8UC1` Mat where 32S is required; leaking on early return.

## Verification
Run `node tests/run.mjs vision` — includes heap-growth leak test (0 MB growth after warm-up over 20 runs).

## Sources
https://docs.opencv.org/4.13.0/d5/d10/tutorial_js_root.html ; docs/13-opencvjs-reference.md

## Examples
knowledge/opencv-expert/examples/
