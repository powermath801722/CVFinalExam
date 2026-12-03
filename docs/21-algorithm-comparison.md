# 21 — Algorithm comparison and decision matrix

## A. Twelve approaches compared
| # | Approach | Type | OpenCV.js | Params | Strength | Weakness | Speed (O) |
|---|---|---|---|---|---|---|---|
| 1 | Manual global threshold | semantic | ✔ | T | Transparent | Illumination | N |
| 2 | Otsu | semantic | ✔ | — | Automatic for bimodal | Sparse FG | N+L |
| 3 | Triangle | semantic | ✔ | — | Sparse FG | Dense FG | N+L |
| 4 | Adaptive mean | semantic | ✔ | W, C | Uneven illumination | Hollow big objects | N (box filter) |
| 5 | Adaptive Gaussian | semantic | ✔ | W, C | Smoother than mean | Same | N·k (sep.) |
| 6 | Sauvola (integral images) | semantic | build from `integral` | W, k | Low contrast | Not built in | N |
| 7 | Canny + fill | semantic | ✔ | t1, t2 | Precise edges | Open contours | N |
| 8 | Connected components | instance | ✔ | conn. | Exact, fast | Merges touching | N |
| 9 | Erosion + CC + reconstruct | instance | ✔ | iterations | Simple splitting | Loses small | N·i |
| 10 | DT + marker watershed | instance | ✔ | α, σ | Splits round touching nuclei | Over-split elongated | N log N |
| 11 | Gradient watershed | instance | ✔ | markers | Uses intensity edges | Noise | N log N |
| 12 | StarDist / Cellpose / U-Net (ONNX Runtime Web) | instance | ✘ (needs ORT Web) | model | Accuracy & generality | Model size, licence, validation, ~10–100 MB | model-dependent |

## B. Decision matrix (✔✔ recommended, ✔ acceptable, ✘ avoid)
| Condition | Otsu+CC | Otsu+DT-WS | Triangle+DT-WS | Adaptive+DT-WS | Top-hat→Otsu+DT-WS | ML |
|---|---|---|---|---|---|---|
| Fluorescence, sparse, even light | ✔ | ✔✔ | ✔✔ | ✔ | ✔ | ✔ |
| Fluorescence, dense, touching | ✘ | ✔✔ | ✔ | ✔ | ✔✔ | ✔✔ |
| Uneven illumination | ✘ | ✘ | ✘ | ✔✔ | ✔✔ | ✔ |
| High noise | ✔ (with blur) | ✔ (with blur) | ✔ | ✘ | ✔ | ✔✔ |
| Brightfield / phase | ✘ | ✘ | ✘ | ✔ (inverted) | ✔ | ✔✔ |
| Very sparse (<5% FG) | ✘ | ✘ | ✔✔ | ✔ | ✔ | ✔ |

The app's **Method Advisor** applies this table using measured QC (foreground fraction, noise σ̂, and the M9 non-uniformity warning NU and F; background CV is no longer read, decision D17) to suggest
a starting pipeline — clearly labelled as a suggestion.

## C. Classical vs. optional machine learning
| Criterion | Classical (OpenCV.js) | Local ML (ONNX Runtime Web + StarDist/Cellpose export) |
|---|---|---|
| Download | 10.9 MB (already needed) | +ORT Web Wasm (~10 MB) + model (StarDist ~5 MB; Cellpose ~25 MB) |
| Explainability | High — every step visible | Low |
| Validation burden | Moderate | High (domain shift; need labelled data) |
| Licences | Apache-2.0 | Model licences vary (check each) |
| Accuracy on diverse modalities | Lower (DSB 2018) | Higher (DSB 2018; Cellpose) |
| Browser feasibility | Verified | Not verified in this project |

**Decision [R]:** no ML model in the core (no verified, licensed, browser-tested model available within the sandbox).
A documented extension point (`js/vision/methods.js` registry) allows adding one; acceptance criteria are in 23.

## D. Selected pipelines for the app
Ten pipelines: {Global, Otsu, Triangle, Adaptive-mean, Adaptive-Gaussian} × {CC, DT-watershed}, each with optional
preprocessing. Default: **Top-hat background → Gaussian σ=1 → Otsu → open/fill → DT-watershed α=0.4**.
