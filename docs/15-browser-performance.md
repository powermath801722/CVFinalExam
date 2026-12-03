# 15 — Browser architecture and large-image processing

**Sources [D]:** MDN File API https://developer.mozilla.org/en-US/docs/Web/API/File_API ; MDN Blob
https://developer.mozilla.org/en-US/docs/Web/API/Blob ; MDN ImageBitmap https://developer.mozilla.org/en-US/docs/Web/API/ImageBitmap ;
MDN OffscreenCanvas https://developer.mozilla.org/en-US/docs/Web/API/OffscreenCanvas ; web.dev "Optimize long tasks"
https://web.dev/articles/optimize-long-tasks ; WCAG 2.2 https://www.w3.org/TR/WCAG22/ .

## Memory budget per image (W×H pixels, N = W·H)
| Buffer | Bytes | 2048² | 4096² |
|---|---|---|---|
| RGBA ImageData | 4N | 16 MB | 64 MB |
| Gray 8U working Mats (~6 live) | 6N | 24 MB | 96 MB |
| Float32 distance transform | 4N | 16 MB | 64 MB |
| Int32 labels / markers (2) | 8N | 32 MB | 128 MB |
| **Peak (approx.)** | ~22N *(early estimate — superseded: measured peak = 6.8 MiB + 5·W·H + ≤43.4·w·h, ≤63.4·w·h with gaussianDivide; see [performance-report.md](performance-report.md), D15 amendment 2)* | ~92 MB | ~370 MB |

With a 1 GB Wasm ceiling (measured) and JS-side copies, **4096² is the practical upper bound**; the default cap is
2048 px on the longest side for interactive work, 4096 for "full-resolution" runs. Larger images are downsampled
with `INTER_AREA` and the factor is stored; morphometry is scaled back (area × f², length × f) and flagged.

## Tiling [R]
Tiled processing with overlap (≥ max object diameter) avoids the memory cap but needs label stitching across tiles.
**Not implemented** (complexity vs. benefit for typical ≤ 4 MP images) → future work (25).

## Responsiveness
* Main thread only decodes (`createImageBitmap`, itself off-thread in Chrome), renders and runs light statistics.
* Long JS loops on the main thread (object matching for validation on large masks) are chunked or run in the worker.
* Measured with a `requestAnimationFrame` heartbeat during analysis: the max frame gap must stay < 100 ms
  (test `tests/e2e/responsiveness`).

## Rendering
Overlays drawn on `<canvas>` from label buffers (colour by label hash); boundaries computed in the worker.
Charts are dependency-free SVG (histograms, box/SuperPlots, scatter).

## Accessibility
Keyboard-operable controls, visible focus, `aria-live` status region for worker state, colour-blind-safe overlay
palette, text alternatives for charts (data tables). Target: WCAG 2.2 AA contrast.

## Compatibility
Requires: Web Workers, OffscreenCanvas 2D in workers (Chrome 69+, Firefox 105+, Safari 16.4+), IndexedDB with Blobs,
`createImageBitmap`, `crypto.subtle.digest`. Chrome is the graded target; others "best effort".
