# Peer review: Edge Lab pipeline (Iris), reviewed by Lumen

Audit item: N7 (docs/final-audit.md), matrix-mandated review of the rework deliverable "Edge Lab pipeline" (D22).
Reviewer: Lumen (microscopy & segmentation). Date: 2026-12-04. Read-only review: no code was changed.

Scope: `js/vision/pipeline.js` (`EDGE_DEFAULTS`, `EDGE_SCHEMA`, `normalizeEdgeOptions`, `stepThumbnail`, `edgeDetect`);
`tests/edges.test.mjs`; `tests/edges.browser.mjs`; docs/22 "Edge detection" section; consistency with
docs/edge-lab-science.md (defaults, plateau rule, presets) and masterclass slides 6 and 7 (docs/notes/masterclass-slides.md).
Where the review touches how the UI (`js/ui/view-edges.js`, Juno) uses the pipeline result, those items are marked as such.

Evidence labels follow the `evidence-standards` skill. **All images used for measurement are SYNTHETIC** (discs and squares
generated with a seeded PRNG). They show how the code behaves, not how it performs on real cells or photos.

## Verdict

**ACCEPT. No BLOCKING findings.** The pipeline implements slide 7's five calls in order, frees every Mat (tested, including
error paths and inside a real worker), normalises options correctly and honestly (clamp, swap and odd-kernel notes), and its
defaults and presets match docs/edge-lab-science.md. Nine NON-BLOCKING findings follow. Three of them (NB1, NB2, NB3) should be
fixed before release because they affect what a user sees or can reproduce. Each is a small change.

## Tests re-run (this session)

| Command | Environment | Result |
|---|---|---|
| `node --test tests/edges.test.mjs` | Node v22.23.5, vendored OpenCV.js 4.12.0 | 16/16 pass (653 ms) |
| `node tests/edges.browser.mjs` | Playwright Chromium 158.0.8127.36 | 15/15 checks pass; worker `io = {read: cv.imread, show: cv.imshow}`, no fallback notes, 0 live Mats |
| `node review.cjs` (my script, see "Reproduce") | Node v22.23.5, OpenCV.js 4.12.0 | numbers below |

## Checks that pass

| Check | Evidence |
|---|---|
| Defaults = docs/edge-lab-science.md §1.1 (`blurKsize` 5, σ auto, 50/150, L1, `maxSide` 2048) | `normalizeEdgeOptions()` output [measured]; UI `DEFAULTS` and `PRESETS` (`default` 5, 50/150; `noisy` 7, 50/150) match §1.1 exactly |
| Clamping with notes | `{blurKsize 32, low 600, high −5, maxSide 63.4, blurSigma 11}` → `{31, 0, 500 (after swap), 64, 10}` with 6 notes, one per change [measured]; `blurKsize 2.4` → 3 (rounded, then made odd) |
| Type errors throw with `stage: 'config'` (NaN, strings, unknown keys) | unit test 1 |
| low > high swap | Pipeline swap is consistent with OpenCV: raw `cv.Canny(b, e, 150, 50)` and `(50, 150)` differ in **0** pixels [measured, 256² noisy discs]. The pipeline swap therefore changes no pixels; it only makes the stored `opts` honest. Good |
| `blurKsize 1` = identity | unit test (bit-exact vs Canny on the grey image) |
| Slide 7 order: imread → cvtColor(RGBA2GRAY) → GaussianBlur → Canny → imshow | code; browser test W3 (real `cv.imread`/`cv.imshow` on OffscreenCanvas in a worker through scoped shims, shims removed afterwards, W4c) |
| Slide 7 "delete every Mat" | unit tests (all options, downscale, 4 injected error stages, positive control detects one leaked Mat); browser W4d; heap does not grow over 20 runs |
| Slide 6 "edges are clues, not understanding" | in the pipeline header comment, docs/22 "Interpretation", and the UI callout/checklist |
| Thumbnails come from the real intermediates | unit test asserts byte equality with an independent INTER_AREA reference for imread, cvtColor, blur and canny; `thumbnails: false` leaves the edges unchanged |
| Monotonicity, constant image, square ring | unit tests; consistent with docs/22 items 5 and 6 |
| docs/22 numbers that I could cross-check | auto-σ (k 3/5/7 → 0.8/1.1/1.4) and the swap equivalence agree with my measurements |

## Resize before blur: does the order matter, and is it disclosed?

**Measured** [synthetic: 4096 × 4096, discs r 40 on a 128 px grid, fg 200 / bg 40, Gaussian-like noise SD 0/20/40; default
thresholds 50/150, L1]. Three orders compared on the same analysed grid:

| Noise SD | maxSide (scale) | Pipeline: resize → blur k5 | blur k5 → resize | blur σ = 1.1·scale → resize | Pipeline vs (σ·scale) pixel-identical |
|---|---|---|---|---|---|
| 0 | 2048 (2) | 3.564 % | 3.467 % | 3.564 % | 100 % |
| 0 | 1024 (4) | 7.227 % | 7.227 % | 7.227 % | 100 % |
| 20 | 2048 (2) | 3.573 % | 3.586 % | 3.572 % | 99.87 % |
| 20 | 1024 (4) | 7.208 % | 7.156 % | 7.207 % | 99.86 % |
| **40** | **2048 (2)** | **3.574 %** | **18.317 %** | 3.574 % | 99.82 % |
| 40 | 1024 (4) | 7.185 % | 7.357 % | 7.182 % | 99.75 % |

Conclusions:
1. [measured] **The order matters on noisy images.** At noise SD 40 and scale 2, blur-then-resize gives 5× more edge pixels
   (18.3 % vs 3.6 %); only 19.7 % of its edge pixels lie within 1 px of a pipeline edge. On clean images the two orders agree
   within 1 px.
2. [measured] **What the pipeline does is equivalent to blurring the original with σ × scale** and then downscaling (99.75 to
   100 % pixel-identical). So "blur 5" on a 4032-px photo means σ ≈ 2.2 input px, not 1.1. This is the more robust order
   (INTER_AREA averaging removes noise first), and I agree with it. [R]
3. **Disclosure:** the order is disclosed in the `edgeDetect` doc comment, docs/22 item 7 ("kernel size and thresholds act on the
   downscaled image"), docs/edge-lab-science.md §1.4, and the run note "Downscaled W×H → w×h …; 1 edge-map px = s input px".
   What is **not** stated anywhere is the effective σ in input pixels (NB7). The unit test named "maxSide downscales … before the
   blur" checks dimensions, scale and the note, but not the order itself (NB7).

## Findings

### BLOCKING

None.

### NON-BLOCKING, fix before release

**NB1. A pure-blue image gives zero edges at the default settings, with no warning** (microscopy-specific). [measured, synthetic
512², discs fg 200 / bg 20, noise SD 4, default options] edge fraction: grey 4.47 %, red 4.43 %, green 4.45 %, **blue 0.00 %**.
`COLOR_RGBA2GRAY` weights B by 0.114 [D], so a DAPI/Hoechst image saved as blue RGB keeps about 11 % of its contrast. A
step of 180 grey levels becomes about 20, which is below `high` = 150 in Sobel units even before blur (4 × 20 = 80). Slide 7
requires RGBA → grey, so the conversion itself should stay. The fix is a note, not a new method: after `cvtColor`, if the grey
range (or the p99 − p1 spread) is small while one input channel carries most of the signal, push a note such as "This image is
mostly blue; grayscale keeps 11 % of blue contrast, so edges may be missing. Lower the thresholds or use a grey export." This is
the "luminance on multi-channel fluorescence" mistake in the `microscopy-image-analysis` skill. A user could otherwise read
"0 % edges" as "nothing there".

**NB2. The UI never shows the downscale factor** (UI, Juno; contract mismatch). The pipeline's `scale` is input px per edge-map
px, so it is ≥ 1 (2 for 300 → 150; unit test). It uses the same convention as `analyze`. `view-edges.js` line 449 prints
"(scaled …)" only when `res.scale < 1`, so the size line never shows it. The run-status text still includes the pipeline note,
so the information is not lost. But the stat that the checklist points to ("the scale shown") is missing. One-character fix:
`res.scale > 1`.

**NB3. Saved experiments do not store `scale` / `maxSide`** (UI + store). `saveExperiment` stores thresholds (low, high,
blurKsize, blurSigma, L2gradient), edge fraction, timings and versions. It does not store `scale`, `inputWidth/Height` or
`maxSide`. docs/edge-lab-science.md §1.4 asks for `scale` to be recorded. Because the effective σ is σ × scale (above), two
experiments with the same thresholds on images of different size are not like-for-like. Today this can only be reconstructed
from the blob dimensions, and only while `MAX_SIDE` stays 2048. Add `scale` and `maxSide` to the record (and to Compare).

### NON-BLOCKING, improvements

**NB4. The displayed step times do not add up to Total.** `timings.total` includes `resize` and `thumbnails`, but the UI lists
only the five slide steps and Total. [measured, Node, median of 7, synthetic]:

| Input | read | cvtColor | resize | blur | canny | thumbnails | total |
|---|---|---|---|---|---|---|---|
| 512 × 512 | 0.1 | 0.2 | 0 | 0.6 | 2.0 | **4.7** | 8.1 |
| 2048 × 1536 | 1.7 | 4.8 | 0 | 7.5 | 25.6 | **26.2** | 68.9 |
| 4032 × 3024 | 6.9 | 21.8 | **52.6** | 7.3 | 28.4 | **70.8** | 193.0 |

Thumbnails are 37 to 58 % of Total, and resize is 27 % at 12 MP. Neither appears as a row, which conflicts with slide 5
("measure the pipeline"). Show both rows, or report Total without thumbnails and list them separately. In Chromium (browser
test W6, 1024 × 768) thumbnails took 10.6 of 41.1 ms.

**NB5. Two of the four thumbnails are computed but not used by the UI, and they are the expensive ones.** The UI paints step 1
from the image blob and step 4 from the full edge map, so `steps.imread` and `steps.canny` are discarded after transfer.
`steps.imread` is an INTER_AREA reduction of the full-resolution RGBA Mat: [measured, Node] 38 ms at 4032 × 3024 (gray: 26 ms).
Either use them or allow `thumbnails` to select steps.

**NB6. The Canny thumbnail is faithful in density but visually near-empty on large images.** INTER_AREA averages a 1-px line
over the block. [measured, synthetic] Mean intensity is preserved exactly (thumbnail mean 1.46 vs 255 × edgeFraction = 1.45),
but at 2048² the brightest thumbnail pixel is **26/255** (123/255 at 512²). It is correct as a down-sampled image and misleading
as a picture of edges. [H, not measured] The UI's step-4 canvas (`drawImage` of the full edge map with smoothing) is affected the
same way or worse, because browser downscaling may sample instead of average. Suggest a max-pool reduction for edge maps (for
example dilate by ⌈factor⌉ before INTER_AREA, or a block-max), labelled "edges thickened for display".

**NB7. Docs and tests on the order.** Add to docs/22 item 7: "equivalent to blurring the original with σ × scale (measured
99.75 to 100 % pixel-identical); blurring before downscaling gives different edges on noisy images (5× more at noise SD 40,
scale 2)". Add a unit test that asserts the pipeline output equals blur(σ·scale) → resize and differs from blur(k) → resize on a
noisy input, so that a future reorder is caught.

**NB8. `blurSigma` (API only) can exceed what the kernel can hold.** The schema allows σ up to 10 with any `blurKsize`. At k 3,
σ 10 the truncated kernel is close to a 3 × 3 box, not a Gaussian of σ 10. The UI always sends σ 0, so users are not affected.
Either add a note when σ > (k − 1)/3, or document that σ is truncated by k.

**NB9. Small text inaccuracies.**
(a) `view-edges.js` plateau comment says "same blur and low:high ratio class", but the code checks only blur. The hint's
15 % "still falling" cut-off is per slider move, so it depends on step size. It is correctly labelled [R] "rule of thumb, not a
test". A per-unit form (percent change per +25 of `high`) would be steadier.
(b) `tests/edges.test.mjs` comment "(same thumb size)" in the maxSide-100 case: the cvtColor thumbnail is 160 × 120 and the canny
thumbnail is 100 × 75. The assertions are right; the comment is wrong.
(c) `EDGE_SCHEMA` caps thresholds at 500. With L1 and aperture 3, a 0 → 255 step can reach 1020 (|Gx|) and diagonals up to
2040 (docs/22 item 2). So on very high-contrast images some edges cannot be removed by `high`. That is acceptable for teaching,
and the 0–500 range is stated in docs/22, but say "edges stronger than 500 always remain" next to the slider range.

## Consistency with docs/edge-lab-science.md and slides 6 to 7

| Item | Status |
|---|---|
| Defaults k 5 / 50 / 150 / L1 | consistent (pipeline, UI, docs/22) |
| "Noisy microscopy" preset k 7, 50/150 | implemented as specified |
| Plateau rule ("raise high until the edge fraction stops falling quickly") | implemented as an always-visible hint plus a live per-run message, labelled [R]; checklist §2.4 shipped verbatim |
| §2.3 correction (Canny not used for QC) | no edge code is used by `analyze` / `qualityMetrics` (pipeline 1.2.0 note: outputs identical to 1.1.0) |
| §1.4 "record `scale` with every saved experiment" | **not done** (NB3) |
| Slide 6: read → transform → display through `cv.Mat` to a canvas; readiness | met (browser test W3, W5; cv readiness handled in worker) |
| Slide 7: five calls, adjustable low/high, delete every Mat | met; the extra INTER_AREA downscale is outside the slide's five steps. It is disclosed in docs and in the run note, and it runs only above 2048 px |

## Reproduce

Scripts (scratchpad, not in the repo): `/tmp/claude-0/s/128380596128/scratchpad/lumen-n7/review.cjs` (defaults, clamping, raw
Canny swap, channel test, order comparison, thumbnail statistics, timings; `node review.cjs`, about 13 s) and
`/tmp/claude-0/s/128380596128/scratchpad/lumen-n7/thumbcost.cjs` (cost of one INTER_AREA thumbnail by type and size).
Output: `/tmp/claude-0/s/128380596128/scratchpad/lumen-n7/out.json`. Environment: Linux container, Node v22.23.5,
`vendor/opencv-4.12.0/opencv.js` through `knowledge/_shared/load-opencv.cjs`. Timings are Node and single-threaded Wasm; browser
times differ (use the app's numbers). Limits: one seed per condition; synthetic discs only; no natural photos are bundled
(docs/edge-lab-science.md §1.5).
