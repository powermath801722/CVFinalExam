# Shape descriptors and digitisation biases
**Sources:** [D] OpenCV contour features https://docs.opencv.org/4.x/dc/dcf/tutorial_js_contour_features.html , properties https://docs.opencv.org/4.x/da/dc1/tutorial_js_contour_properties.html ;
[D] CellProfiler MeasureObjectSizeShape https://cellprofiler-manual.s3.amazonaws.com/CellProfiler-4.2.6/modules/measurement.html ; [E] Hu 1962 doi:10.1109/TIT.1962.1057692 ; repo docs/07, 22.
* Area from pixel counts (unbiased for large objects); `contourArea` underestimates by ≈ half a boundary-pixel ring (measured, opencv-expert notes).
* Perimeter from 8-connected chain overestimates diagonal edges relative to Euclidean; circularity of digital discs plateaus ≈ 0.87–0.90 (measured in examples/01).
* Moment-ellipse axes: a = 2√λ1, b = 2√λ2 from the normalised central-moment covariance.
* Units: area × s², lengths × s (s = µm/px); downsampling factor f multiplies s.

## Measured (examples/01, rendered discs, `CHAIN_APPROX_NONE`)
| r (px) | area error | perimeter error | circularity |
|---|---|---|---|
| 3 | +2.6% | +2.5% | 0.977 |
| 5 | +3.1% | +4.9% | 0.936 |
| 10 | +0.9% | +4.9% | 0.916 |
| 20 | 0.0% | +4.9% | 0.908 |
| 50 | −0.1% | +4.9% | 0.907 |
Ellipse 60×30 at 30°: moment aspect ratio 2.001 (true 2.000).
**Consequences [R]:** area tolerance ±2% only for r ≥ 10 px; circularity of a perfect digital disc ≈ 0.91, so "round" thresholds must be calibrated on discs; aspect ratio from moments is accurate.
