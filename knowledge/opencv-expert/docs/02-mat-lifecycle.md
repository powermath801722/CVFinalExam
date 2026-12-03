# cv.Mat lifecycle and memory
**Sources:** [D] Core operations tutorial https://docs.opencv.org/4.x/de/d06/tutorial_js_basic_ops.html (".delete()" requirement); [measured] heap probe.
* Mats live in Wasm linear memory; JS GC never frees them. Call `.delete()` on: `Mat`, `MatVector`, Mats returned by `vec.get(i)`, `CLAHE`, `Scalar`-free.
* Measured: heap starts 128 MB; 20 leaked 2048² RGBA Mats → 512 MB; OOM thrown (as a number) near 1 GB.
* Pattern: scope tracker + `try/finally` (example 01). Count leaks by comparing `cv.HEAPU8.length` across repeated runs after warm-up.
