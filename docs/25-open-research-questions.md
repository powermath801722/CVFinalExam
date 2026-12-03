# 25 — Open research questions

1. How large is the accuracy gap between our best classical pipeline and a local ML model (StarDist ONNX) on BBBC039 when run
   in-browser? (Needs network access to models/data and ORT Web validation.)
2. Can per-object segmentation uncertainty (e.g., parameter perturbation: vary α and threshold ±10%) be propagated into the
   statistical CIs? Prototype: "stability score" = fraction of perturbations in which an object is matched.
3. Does a threaded + SIMD OpenCV.js build (needs COOP/COEP) give enough speed-up to justify cross-origin isolation?
4. Tiled processing with label stitching for > 4096² images — correctness at tile seams.
5. 16-bit TIFF ingestion in JS — memory cost vs. benefit for intensity measurements.
6. Single-image illumination correction vs. set-based (BaSiC) in the browser — feasible with IndexedDB-held image sets?
7. Calibration recovery from metadata (OME-TIFF, EXIF) in the browser.
8. Inter-annotator agreement measurement inside the app (two annotation layers) to bound attainable accuracy.
9. How robust is the Method Advisor's rule table on real (non-synthetic) data?
10. Time-lapse tracking (CTC metrics) under browser memory constraints.
