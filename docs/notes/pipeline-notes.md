# Pipeline notes (Iris hand-back, handoff row 32)

## For Forge (worker)
- `importScripts('../js/vision/pipeline.js')` → `self.MSRLPipeline`; Node uses `require()`. `delete cv.then` after ready.
- Errors are always `Error` with `err.stage`; map to `{type:'error', message, stage}`. Emscripten numeric exceptions converted via `cv.exceptionFromPtr`. Invalid configs throw in `normalizeConfig` before any Mat allocation.
- `result.labels.buffer` / `result.processed.buffer` are fresh, unshared → transferable.
- `onProgress(stage,pct)`: decode 2, channel 5, background 15, denoise 30, clahe 38, threshold 45, morphology 55, instance 65, measure 82, qc 92, preview 97, done 100.
- Timing (measured, synthetic): 2048² default ≈ 7.8 s (≈ 7.0 s is exact ellipse top-hat r=25); background 'none' ≈ 0.54 s; 1024² default ≈ 1.5 s. Heap reached 256 MB at 2048².

## For Juno (UI)
- Spatial config params are in analysis pixels (after downsampling); object outputs are in original pixels.
- `labels` are at analysis resolution; multiply by `result.scale` for overlays. `bbox` may be fractional when scale > 1.
- `circularity` null when perimeter 0; can exceed 1 for tiny objects; `small` flag (< 30 analysis px).
- `orientation` degrees in (−90, 90], from +x toward +y (y down).
- QC warnings are "possible issue" with measured value, never verdicts; thresholds are heuristics [R]. No absolute focus warning (rank within project).
- Extra exports: `METHODS` (channel/background/denoise/pipelines), `PARAM_SCHEMA` (`[min,max,kind]` for sliders), `SMALL_AREA_PX`, `result.config` (normalized config).

## OpenCV.js 4.12.0 facts to add to docs/13 (measured by Iris)
- `cv.extractChannel` absent in this build.
- `floodFill` accepts an empty mask.
- `cv.VERSION` undefined — read version from `getBuildInformation()`.
- `cv.HEAPU8.length` leak test misses a 1 MB/run leak (spare heap); use Mat-accounting Proxy test instead.
