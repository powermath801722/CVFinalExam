# Edge Lab: the science behind the defaults (D22)

Owner: Lumen (microscopy & segmentation). Reviewers: Probe (validation), Iris (OpenCV). Date: 2026-12-04.
Scope: the Edge Lab route `#/edges` (docs/architecture.md §7.1, §7.5), masterclass slides 6, 7 and 10
(docs/notes/masterclass-slides.md): "Edges are clues, not understanding" and "Edges: question them".

Evidence labels follow the `evidence-standards` skill: [E] peer-reviewed, [D] official documentation, [R] engineering
recommendation, [H] hypothesis, [U] uncertain. Every number below comes from the commands in §5. **All measured images are
SYNTHETIC** (`samples/synthetic`, seed 1). They show how Canny behaves in the simulator's world, not on real cells or photos.

---

## 1. Recommended defaults

### 1.1 Summary

| Use | Blur `ksize` (σ) | `low` / `high` | Ratio | `L2gradient` | Basis |
|---|---|---|---|---|---|
| **App default** (photos and first look at any image) | 5 (σ auto ≈ 1.1) | 50 / 150 | 1:3 | false | [R] + measured on synthetic (§1.3) |
| **"Noisy microscopy" preset** (offer as one button) | 7 (σ auto ≈ 1.4) | 50 / 150 | 1:3 | false | measured, synthetic: worst-case F2 0.945 vs 0.640 for the default |
| Clean, high-contrast image (optional, "Fine detail") | 3 (σ auto ≈ 0.8) | 50 / 150 | 1:3 | false | [R]; measured F2 ≥ 0.93 on the clean synthetic images, but fails on every noisy one |

The defaults in docs/architecture.md §7.1 (`blurKsize` 5, `low` 50, `high` 150, `L2gradient` false) are kept. I add one preset
and the guidance below. No code change is needed except the optional preset button (Juno/Forge decide).

### 1.2 Why a low:high ratio of about 1:2 to 1:3

* [D] OpenCV's Canny tutorial describes hysteresis: a pixel above `high` is an edge; below `low` is rejected; in between it is
  kept only if it connects to a pixel above `high`. It states: "Canny recommended a upper:lower ratio between 2:1 and 3:1."
  (https://docs.opencv.org/4.x/da/d5c/tutorial_canny_detector.html, opened this session; the page served is the 4.13.0 docs,
  while the app vendors 4.12.0. The Canny API and semantics are the same as far as the vendored build shows (§5).)
* [E] **Canny's own paper:** Canny J. (1986), A computational approach to edge detection, IEEE Trans Pattern Anal Mach Intell
  8(6):679–698, DOI 10.1109/TPAMI.1986.4767851 (docs/19 [51]; verified 2026-12-04 in Crossref and IEEE Xplore; I read its abstract,
  not its body). The 2:1–3:1 ratio rule itself comes from the tutorial [D] (docs/19b D12).
* [R] Why the rule makes sense: `high` decides which edges *start* (it must sit above the noise gradient); `low` decides how
  far a started edge may *continue* through weaker stretches. If `low` is too close to `high` (1:1), real contours break into
  dashes. If `low` is far below `high` (1:5 or more), noise next to a real edge gets attached and edges grow whiskers.
* Measured, synthetic (§1.3): at blur 5 and blur 7, 1:2 (75/150) and 1:3 (50/150) performed almost the same (mean F2 0.960 vs
  0.948 at blur 5; 0.994 vs 0.992 at blur 7). **The ratio mattered much less than blur and the absolute value of `high`.**
  So the UI should teach "move `high` first, keep the ratio" (an optional "lock ratio" toggle is a good fit).

### 1.3 Measured sweep (SYNTHETIC; vendored OpenCV.js 4.12.0)

Method: exactly the D22 path on each 512 × 512 grey image: `GaussianBlur(ksize, σ = 0)` → `Canny(low, high, aperture 3,
L2gradient = false)`. For each run:
* **edge fraction** = edge pixels / all pixels (the number the app shows, `edgeFraction`);
* **F2**: the harmonic mean of boundary precision (share of edge pixels within 2 px of a ground-truth object boundary) and boundary
  recall (share of ground-truth boundary pixels within 2 px of an edge pixel). The ground truth comes from the `_labels.png`
  files. F2 is a diagnostic I made for this sweep. It is not one of the app's validation metrics.

**Table A: edge fraction % (F2) at blur 5, the default blur** [measured, synthetic]

| Condition | 10/30 | 25/50 | 25/75 | 50/100 | **50/150** | 75/150 | 100/200 | 100/300 | 150/300 |
|---|---|---|---|---|---|---|---|---|---|
| baseline | 2.1 (0.76) | 2.0 (0.79) | 1.8 (0.83) | 1.5 (0.93) | **1.3 (0.99)** | 1.3 (1.00) | 1.3 (1.00) | 1.3 (1.00) | 1.3 (1.00) |
| sparse | 0.9 (0.73) | 0.8 (0.78) | 0.7 (0.85) | 0.6 (0.94) | **0.5 (1.00)** | 0.5 (1.00) | 0.5 (1.00) | 0.5 (1.00) | 0.5 (1.00) |
| dense | 4.9 (0.76) | 4.7 (0.78) | 4.3 (0.82) | 3.5 (0.92) | **3.0 (0.99)** | 3.0 (1.00) | 3.0 (1.00) | 3.0 (1.00) | 3.0 (1.00) |
| touching | 2.1 (0.73) | 2.0 (0.77) | 1.8 (0.80) | 1.4 (0.91) | **1.2 (0.98)** | 1.2 (0.98) | 1.2 (0.98) | 1.2 (0.98) | 1.2 (0.98) |
| noisy | 31.9 (0.08) | 6.8 (0.33) | 2.3 (0.73) | 2.0 (0.79) | **1.6 (0.90)** | 1.5 (0.93) | 1.3 (1.00) | 1.3 (1.00) | 1.3 (1.00) |
| very-noisy | 35.9 (0.07) | 34.1 (0.08) | 32.4 (0.08) | 12.6 (0.20) | **2.9 (0.64)** | 2.5 (0.71) | 1.8 (0.88) | 1.4 (0.97) | 1.4 (0.99) |
| blurred | 1.8 (0.85) | 1.6 (0.90) | 1.5 (0.94) | 1.4 (0.97) | **1.3 (0.99)** | 1.3 (0.99) | 1.2 (0.94) | 0.0 (0.00) | 0.0 (0.00) |
| uneven-illumination | 2.2 (0.75) | 2.0 (0.79) | 1.7 (0.87) | 1.4 (0.98) | **1.3 (1.00)** | 1.3 (1.00) | 1.3 (1.00) | 1.2 (0.97) | 1.2 (0.97) |
| brightfield-like | 33.4 (0.08) | 14.3 (0.17) | 2.4 (0.71) | 1.3 (1.00) | **1.3 (1.00)** | 1.3 (1.00) | 1.3 (1.00) | 0.6 (0.63) | 0.6 (0.63) |
| jpeg-artifact | 2.4 (0.70) | 2.1 (0.78) | 1.9 (0.82) | 1.5 (0.93) | **1.3 (0.99)** | 1.3 (0.99) | 1.3 (1.00) | 1.3 (1.00) | 1.3 (1.00) |

**Table B: effect of blur at the default thresholds 50/150, edge fraction % (F2)** [measured, synthetic]

| Condition | k = 1 (no blur) | k = 3 | **k = 5** | k = 7 | k = 9 |
|---|---|---|---|---|---|
| baseline | 2.5 (0.71) | 1.5 (0.94) | **1.3 (0.99)** | 1.3 (1.00) | 1.3 (1.00) |
| noisy | 17.6 (0.16) | 2.4 (0.72) | **1.6 (0.90)** | 1.3 (1.00) | 1.3 (1.00) |
| very-noisy | 36.0 (0.10) | 26.6 (0.11) | **2.9 (0.64)** | 1.5 (0.94) | 1.3 (1.00) |
| blurred | 3.7 (0.67) | 1.7 (0.93) | **1.3 (0.99)** | 1.2 (1.00) | 1.2 (0.99) |
| brightfield-like | 26.7 (0.10) | 1.3 (1.00) | **1.3 (1.00)** | 1.3 (1.00) | 1.3 (1.00) |

**Table C: robustness across all 10 conditions (mean / worst F2)** [measured, synthetic]

| Setting | mean F2 | worst F2 (condition) |
|---|---|---|
| k 5, 50/150 (app default) | 0.948 | 0.640 (very-noisy) |
| k 5, 75/150 | 0.960 | 0.708 (very-noisy) |
| k 7, 50/150 (proposed preset) | 0.992 | 0.945 (very-noisy) |
| k 7, 75/150 | 0.994 | 0.959 (very-noisy) |
| k 9, 50/150 | 0.997 | 0.979 |

What the tables say:
1. **There is a plateau.** On every condition the edge fraction falls steeply as the thresholds rise, then flattens at the true
   outline length (about 1.3 % for 40 nuclei, 3.0 % for 90, 0.5 % for 15). **On the steep part the detector is counting noise.
   On the plateau it is tracing outlines.** "Find the plateau" is the most useful rule the UI can teach, because it needs no
   ground truth (§2.4, item 4).
2. **Noise moves the knee to the right.** Without blur, `noisy` needs `high` ≥ 200 and `very-noisy` needs more than 300 before
   the edge fraction reaches the plateau. Blur moves the knee back to the left (Table B). With blur 5, `very-noisy` still has
   2.9 % edges at 50/150, about twice the plateau. That is why I propose the k 7 preset for noisy microscopy.
3. **Too high a threshold deletes real edges.** `blurred` falls to 0.0 % at 100/300 (k ≥ 5), and `brightfield-like` drops to
   0.6 % at k 5, 100/300. Blur lowers the gradient. A threshold that suits a sharp image hides everything in a soft one.
4. **Bright backgrounds are noisier.** The bright-background `brightfield-like` image gives 26.7 % edges with no blur, but the
   matching dark-background baseline gives 2.5 %. [E] Photon shot noise grows with signal (Waters 2009, docs/19 #27), so a bright
   background carries more absolute noise than a dark one. This is a microscopy reason, not a software one.
5. **The ratio is a weak lever** (Table C, §1.2).
6. **JPEG did not hurt here** at the default (the q 60 `jpeg-artifact` scored 0.99). It did add edges at low thresholds (2.4 %
   vs 2.1 % at 10/30). [R] Real photos at lower quality will show 8 × 8 block edges. Look for them (§2.4).

### 1.4 Blur size: justification

* [D] With σ = 0, OpenCV derives σ from the kernel size. Measured in the vendored build, `GaussianBlur(k, 0)` matches an explicit
  σ = 0.3·((k−1)/2 − 1) + 0.8 within ≤ 3 grey levels on the synthetic samples (on pure noise up to 6 levels for k 3 and 4 for k 5 — Iris, docs/22 §1 table) (k 3: σ 0.8; k 5: 1.1; k 7: 1.4; k 9: 1.7). The difference comes from
  OpenCV's fixed small-kernel tables. So "blur 5" means σ ≈ 1.1 px.
* [R] Blur sets the **scale** of the edges you ask for. Edges finer than about σ disappear, and noise at the pixel scale disappears
  with them. The synthetic nuclei have semi-axes of 8 to 15 px with gaps of 3 px or more (MANIFEST.json), so σ up to 1.7 does not
  merge neighbours (dense: 90/90 closed outlines at k 5 and k 7, §2.2). On real cells, keep σ well below half the smallest gap
  between objects you want to keep apart. This is the same rule as the `image-preprocessing` skill ("σ larger than inter-nucleus
  gap" is a common mistake).
* [R] Blur also moves edges on curved objects. Measured mean distance from an edge pixel to the true boundary was
  0.36 to 0.46 px on clean images (k 5 to 7). On `very-noisy` it was 7.2 px at k 5 (mostly noise edges far from any nucleus) and
  1.0 px at k 7. Edge position is sub-pixel-good only once noise is under control.
* [R] For **photos**, keep k 5. Typical phone photos are large, and the app first downscales anything longer than 2048 px
  (`maxSide`). Downscaling is itself a smoothing, so the same thresholds give fewer, smoother edges on a downscaled photo
  than on the original. Record `scale` with every saved experiment (it is already in the result, §7.1).
* [R] Thresholds are in **Sobel units, not grey levels**. With aperture 3 and the L1 norm (`L2gradient = false`), an ideal
  vertical step of height Δ grey levels gives |Gx| up to 4Δ. So `high = 150` corresponds to a local step of roughly 40 grey
  levels, and less after blur, which lowers the peak. This is why thresholds of 300 still find the high-contrast synthetic
  nuclei (Δ ≈ 150). The Learn page should say "gradient strength", not "brightness".
* `L2gradient = true` [measured, synthetic]: at k 5, 50/150 it raised `very-noisy` F2 from 0.640 to 0.796 and `noisy` from
  0.899 to 0.995. The L2 norm gives smaller magnitudes than L1 for diagonal gradients, so the same numbers act as slightly
  stricter thresholds. Keep it `false` by default (it matches the slide and most tutorials). Expose it under "Advanced" with that
  explanation.

### 1.5 Photos: what I could not measure

* [U] **No natural photographs are bundled**, and the evidence rules do not allow me to add one without provenance. So the photo
  defaults (k 5, 50/150) are an [R] engineering recommendation based on the OpenCV tutorial ratio [D] and the Sobel-units argument
  above. They are **not** a measurement. The slide-10 experiment (§3) is the place to test them, on the user's own three photos.

---

## 2. What edges are, and are not, in microscopy

### 2.1 What the microscope records, and what Canny sees

* [E] A microscope image is a blurred (PSF), noisy (shot + read noise), sampled record of light from the specimen (Waters 2009;
  North 2006; docs/01, docs/02). An intensity edge is a place where that recorded light changes quickly. It is a property of the
  **image**, not of the cell.
* Intensity changes for many reasons besides a cell boundary: noise, texture inside the nucleus, out-of-focus haze, phase-contrast
  halos (docs/01: halos make intensity non-monotone, so edges come in double rings), uneven illumination, dust, JPEG blocks,
  saturation plateaus, and in photos shadows, reflections and print patterns.
* [R] So Canny answers "where does brightness change fastest, at this blur scale, above this strength?" It does **not** answer
  "where does this cell end?". Edges are clues.

### 2.2 Edges are not cell boundaries (measured on the bundled set)

[measured, synthetic] At the default (k 5, 50/150), Canny traced the outlines of isolated nuclei very well. Each of the 40
`baseline` and 90 `dense` nuclei produced a closed outline (counted as enclosed non-edge regions ≥ 50 px), with F2 ≥ 0.99. But on
`touching` (40 nuclei, 28 in contact):
* only 16 closed regions were found for 40 nuclei (14 at k 7);
* only 65 % of the pixels on the shared border between two touching nuclei had an edge within 2 px (50 % at k 7). Where two
  nuclei touch, there is often no dark gap, so there is **no intensity edge to find**.

More blur made the touching case *worse* (fewer closed regions), and it made the noisy cases *better*. **No single setting is
right for both.** This is the trade-off on the slide ("detail ↔ noise"), measured. And the simulator is the easy case: smooth
ellipses, a 0.8 px PSF, and a ground truth that sits exactly on the steep part of the intensity profile. [H] On real nuclei with
chromatin texture, out-of-focus neighbours and touching clusters, expect broken outlines, internal edges and more merges than on
this synthetic set.

### 2.3 Why segmentation in this app does not use Canny

* [R] The segmenters (docs/05, docs/06, docs/algorithm-decisions.md) need **closed, filled regions with one label per object**.
  Canny gives thin, often open curves with no inside or outside. To get objects from them you must close gaps, fill, and split
  merges. Each step adds parameters and errors, and none of them separates touching nuclei that have no intensity gap between
  them (§2.2).
* [E] Region and threshold methods, plus marker-controlled watershed on the distance transform, are the established classical
  route for clustered fluorescent nuclei (Malpica 1997, docs/19 #4; Vincent & Soille 1991, #2). [E] No classical method fits
  all modalities (Meijering 2012, #12; Caicedo 2019, #16). Adding an edge-closing segmenter would add an eleventh weak method
  without an expected gain.
* Correction for Scribe/Atlas: docs/05 §8 says Canny is "used here only as a quality / focus signal". The code does not use
  Canny for QC. The focus measures are Laplacian variance and Tenengrad (Sobel) (`js/vision/pipeline.js`, near lines 671–677).
  Suggested wording: "Canny is not used by any segmentation pipeline or QC metric. It appears only in the Edge Lab as a teaching
  tool."

### 2.4 "Question the edges" checklist (for the UI, short form)

Show it next to the Edge Lab preview, collapsed by default ("Question these edges"):

1. **Is this an edge of the object, or of the light?** Shadows, halos, reflections, uneven illumination and dust all make edges.
2. **Does the line close?** An open curve is not an outline. Count how many objects are fully enclosed.
3. **Where two objects touch, is there a line between them?** Often there is not. Edges do not count cells.
4. **Did you find the plateau?** Raise `high` until the edge fraction stops falling quickly. Edges on the steep part are
   mostly noise.
5. **What did blur remove?** Compare blur 3 and blur 7. Fine detail and noise go away together.
6. **Would a different setting tell a different story?** If one small change in thresholds changes your conclusion, the
   conclusion came from the threshold.
7. **Is the image compressed or resized?** JPEG makes 8 × 8 block edges. Downscaling (the `scale` shown) smooths edges.
8. **Are you comparing like with like?** Compare edge fractions only between images with the same settings, size/scale and
   acquisition. The edge fraction is a property of image + settings, not of the specimen.

---

## 3. Slide-10 mission: experiment design

Goal: complete Choose → Process → Save → Compare → Improve, and learn what a threshold does. This is a **demonstration, not a
study**: three photos are n = 3 images from one person and one camera, and the edge fraction is not a biological measurement.

**Materials.** Choose three photos that differ in one way each, so each one teaches something:
* **A, simple:** one high-contrast object on a plain background (a mug on a table). The expected result is a clean outline.
* **B, textured:** a scene full of texture (foliage, fabric, gravel). This shows texture edges versus object edges.
* **C, difficult:** a dim indoor or night photo (sensor noise), or one with strong shadows. This shows noise and lighting edges.
* Optional **control:** one synthetic sample (`baseline_s1` or `very-noisy_s1`), the only image with known true outlines.

**Protocol.**
1. **Predict first.** Before moving a slider, write one sentence: "If I raise `high` from 150 to 250, the edges on B will …".
2. **Baseline run.** Run each photo at the default (blur 5, 50/150) and **Save** it (experiment 1 for A, B and C).
3. **Change one thing.** For each photo, change only `high` (keep the ratio 1:3, so 250 → `low` 83). Save it. Then, separately,
   change only the blur (5 → 9) at 50/150 and save that too. That gives three saved experiments per photo and nine in total.
   Never change two settings in one step.
4. **Reload.** Reload the page, and once more with the network off (offline). Open the saved list (ordered by createdAt).
   Check: are all nine there with the same thresholds, edge fraction and thumbnails?
5. **Reproduce.** Open a saved experiment and re-run it with its stored settings on its stored image. The [R] expectation is the
   identical edge fraction and identical edge pixels. The run is deterministic for the same build, image and settings. Any
   difference is a bug to report (Probe), not a "variation".
6. **Compare.** Use Compare on pairs that differ in one setting (A-default vs A-high250; B-blur5 vs B-blur9).

**What to look at in Compare.**
* **Edge fraction change** (in percentage points) for each photo. Which photo is most sensitive? [H] Expect C (noise) and B (texture)
  to change much more than A.
* **Which edges vanished first?** Usually the weak ones: texture, noise and soft shadows. Strong object outlines persist.
* **Did the outline of the main object in A stay closed?** If it broke, `high` is too high, or `low` too high for continuity.
* **Shadows and highlights:** in C, is the strongest edge an object or a shadow boundary?
* **Blur 9 vs 5:** what fine structure (text, leaf veins) disappeared, and did any real outline move or merge?
* **Timings:** Canny's share of the total versus read/convert/show (slide 5: "measure the pipeline"). [measured, Node, not browser]
  The Canny call took a median of 2.4 ms on 512 × 512 in Node 22.23.5. Browser times will differ, so use the app's numbers.

**Improve.** Choose a setting for each photo by the plateau rule (§2.4, item 4), not "the picture that looks nicest". Write one
line on why. Then answer the slide's question honestly: *what did the edges tell you that you did not already know, and what
did they not tell you?*

**Export.** Export the project (it includes experiments, schemaVersion 4), because IndexedDB can be evicted.

---

## 4. Text for other agents

### 4.1 For Scribe: Learn page "Edges" (4 to 6 sentences)

1. An edge is a place where image brightness changes quickly. Canny finds edges by smoothing the image, measuring how steeply
   brightness changes, thinning the result to one-pixel lines, and keeping lines whose gradient strength clears two thresholds.
2. The thresholds measure gradient strength, not brightness. `high` decides where an edge may start, `low` decides how far it may
   continue, and keeping `low` at one-half to one-third of `high` is the usual rule.
3. Blur trades detail for noise: more blur removes noise edges, and it also removes fine structure and can blur away the gap
   between touching objects.
4. In microscopy an edge is not a cell boundary. Noise, texture, halos and uneven light all make edges, and touching cells often
   have no edge between them, so this app segments cells with thresholds and watershed, not with Canny.
5. A good habit: raise `high` until the edge fraction stops falling quickly, because the edges that remain are less likely to be
   noise.
6. Edge counts and edge fractions describe the image and the settings, not the specimen. Edges are clues, not understanding.

(Citations for that page: OpenCV Canny tutorial [D] (URL in §1.2; docs/19b D12); Canny 1986 [E] (docs/19 #51); Waters 2009 (#27);
Meijering 2012 (#12); Malpica 1997 (#4).)

### 4.2 For Juno: caption text

* **Caption (under the title):** "Edges are clues, not understanding. These lines mark where brightness changes fast at the
  chosen blur and thresholds, not where objects or cells end."
* **Limitation line (small text, always visible):** "Edges change with blur, thresholds, image size and compression. Touching
  objects often have no edge between them. Not a segmentation and not a measurement of the specimen."
* **Slider hint (`high`):** "Gradient strength needed to start an edge. Raise it until the edge fraction stops falling fast."
* **Slider hint (`low`):** "Gradient strength needed to continue an edge. Keep it at about ½ to ⅓ of high."
* **Slider hint (blur):** "Bigger blur means fewer noise edges and less fine detail."
* **Checklist toggle label:** "Question these edges" (content: §2.4).

---

## 5. Reproduce the measurements

Environment: Linux container, Node v22.23.5, vendored `vendor/opencv-4.12.0/opencv.js` (build info reports 4.12.0) loaded through
`knowledge/_shared/load-opencv.cjs`. The JPEG sample was decoded to raw grey bytes with Python `cv2` (`cv2.__version__` 5.1.0,
used only for decoding; Canny ran in OpenCV.js). PNGs were decoded with the same minimal decoder as `tests/vision.test.mjs`.

Scripts (scratchpad; not part of the repo, so copy them before the session is cleaned up if Probe wants to re-run):
* `/tmp/claude-0/s/128380596128/scratchpad/lumen-edges/edges.cjs`: the sweep, 10 conditions × blur {1,3,5,7,9} × 9 threshold
  pairs = 450 runs, which writes `sweep.json` (`node edges.cjs`, about 22 s).
* `/tmp/claude-0/s/128380596128/scratchpad/lumen-edges/report.cjs`: Tables A to C (`node report.cjs`).
* `/tmp/claude-0/s/128380596128/scratchpad/lumen-edges/extra.cjs`: closed regions, contact-border recall, localisation,
  L2gradient, auto-σ check (`node extra.cjs`).

Limits of this evidence: one seed for each condition. The ground truth is the generator's masks. F2 uses a 2 px tolerance and is a
diagnostic, not a validated metric. The images are synthetic and the bundled photos number zero (§1.5).
