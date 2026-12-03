# Step 1 — The three technologies and their scientific-computing jobs

MicroScope Research Lab is a browser-only computational-microscopy workbench. Nothing runs on a server:
Netlify only serves static files; the user's browser does all the image analysis and keeps all the data.

| Piece | Role in this project | One rule you must never break |
|---|---|---|
| **OpenCV.js** — *the eyes* | Preprocesses, segments, separates and measures cells | Every `cv.Mat` is freed with `.delete()` — also on error paths (`try/finally`) |
| **WebAssembly + Web Workers** — *the engine* | Runs OpenCV's compiled C++ at near-native speed, off the UI thread | Heavy work never runs on the main thread; the worker can be cancelled and restarted |
| **IndexedDB** — *the archive* | Stores original images, masks, measurements, parameters, annotations, provenance | Originals are immutable; schema changes go through versioned migrations |

## Four different things that are easy to confuse

| Stage | Question it answers | Example output | Is it a scientific conclusion? |
|---|---|---|---|
| Image processing | "Can I make the signal easier to analyse?" | CLAHE-enhanced, background-corrected image | No — it changes pixel values |
| Segmentation | "Which pixels belong to which object?" | Label mask with 118 objects | No — it is an algorithm's hypothesis |
| Measurement | "How big / round / bright is each object?" | Area 412 px², circularity 0.87 | No — only as good as the mask and calibration |
| Validation | "How close is the algorithm to a trusted reference?" | Dice 0.91, object F1 0.88 vs. annotated mask | It is *evidence about the method*, not about biology |

An algorithm that reports "118 objects" has not shown that there are 118 cells. Only validation against
reference annotations tells you how far the count can be trusted, and only a properly replicated experiment
supports a biological claim.

## Facts verified in this repository (not assumed)

Measured with the vendored OpenCV.js build (`@techstark/opencv-js@4.12.0-release.1`, OpenCV 4.12.0) in Node 22:

* The build is compiled with `-s SINGLE_FILE=1 -s USE_PTHREADS=0`: the `.wasm` binary is **embedded** (base64) inside
  the ~10.9 MB `opencv.js`, and it is single-threaded. No separate `.wasm` file has to be served, and no
  cross-origin isolation (COOP/COEP) is required.
* Modules built: `calib3d core dnn features2d flann imgproc js objdetect photo video`.
* `cv.watershed`, `cv.distanceTransform`, `cv.connectedComponentsWithStats`, `cv.moments`, `cv.convexHull`,
  `cv.fitEllipse`, `cv.bilateralFilter`, `cv.medianBlur`, `cv.equalizeHist`, `cv.Laplacian` are exposed.
* `cv.createCLAHE` is **not** exposed — CLAHE is created with `new cv.CLAHE(clipLimit, new cv.Size(tx, ty))`.
* `cv.fastNlMeansDenoising` is **not** exposed in this build.
* WebAssembly heap starts at 128 MB and grows; after leaking Mats it reached ~1 GB and then threw an
  out-of-memory exception. That is why the Mat lifecycle rule is non-negotiable.

## Data flow

```
File / sample  ──►  main thread: decode to ImageBitmap, store original Blob in IndexedDB
                     │  postMessage(bitmap, [bitmap])   (transfer, zero-copy)
                     ▼
               Web Worker: opencv.js (Wasm) → preprocess → segment → separate → measure → QC
                     │  postMessage({labels, overlay, measurements}, [buffers])
                     ▼
main thread: render overlays, charts, statistics, validation  ──►  IndexedDB (masks, results, provenance)
```

See `docs/00-research-overview.md` for the full research library.
