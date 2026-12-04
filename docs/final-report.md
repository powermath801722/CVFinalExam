# MicroScope Research Lab: final academic report (Step 13)

**Document status.** Prepared by Scribe (technical documentation) for Atlas, 2026-12-04. Repository read at HEAD `88a604a`, final figures updated by Atlas at HEAD `3e851ea` on branch `claude/gracious-ritchie-gqj8mp`. The project is **deployed** at <https://cvfinal-microscope.netlify.app> and verified live (section 20). Placeholders for the acceptance and audit results are filled (handoff rows 142–143).

**Scope.** MicroScope Research Lab is a research and education tool. It is **not a diagnostic device**, and no biological or clinical conclusion is drawn from any number in this report. The tool is built to the requirements in docs/notes/step-13-assignment.md (sections A to H), the CAI 2840 masterclass slides in docs/notes/masterclass-slides.md, and the project rules in CLAUDE.md.

**Notation used throughout.**

| Label | Meaning |
|---|---|
| [E] | Peer-reviewed or established consensus. Cited from [docs/19-literature-review.md](19-literature-review.md) only. |
| [D] | Official documentation. Cited from [docs/19b-citation-verification-log.md](19b-citation-verification-log.md) only. |
| [R] | Engineering recommendation of this project. Not a measurement. |
| [H] | Hypothesis, not tested. |
| [U] | Uncertain, or not supported by a source in the repository. |
| [measured, synthetic] | A number produced by a command in this repository on synthetic images. The command or file is named next to it. |
| (HO n) | A number or fact copied from row n of [docs/handoff-log.md](handoff-log.md). Scribe did not re-run it. |

Scribe ran read-only checks for this report: the relative-link checker (section 18), a SHA-256 and field-by-field comparison of two committed JSON result files (section 10.4), counts of precache entries in `sw.js` and of commits in Git, and an attempt to reach `doi.org` (section 18). No test suite was run. Everything else is cited from the repository.

---

## 1. Executive summary

MicroScope Research Lab is a static web application that runs entirely in the browser. A user imports a microscopy image, adjusts preprocessing and segmentation, measures the objects it finds, checks the result against a reference mask, compares groups with replicate-aware statistics, and keeps a record of each analysis. OpenCV.js 4.12.0 runs as WebAssembly inside one Web Worker. IndexedDB stores the images, masks, measurements and settings. There is no server, no analytics and no API key (CLAUDE.md; docs/architecture.md).

The application was produced by a team of 16 AI subagents coordinated by one orchestrator. Every hand-off is recorded in [docs/handoff-log.md](handoff-log.md), which has 121 numbered rows (rows 1 to 122, with row 116 absent).

**Status in one paragraph.** Import, persistence, the classical pipeline (ten frozen configurations), the worker, morphometry, quality checks, statistics, validation metrics, the archive, the Edge Lab and the offline service worker are implemented and have automated tests, all run in Chromium only. Segmentation accuracy has been measured against exact synthetic masks and nowhere else. No accuracy claim has been tested on real microscopy images. The site has not been deployed to Netlify.

**Key numbers.** All are [measured, synthetic] unless stated.

* Default pipeline (Otsu threshold with distance-transform watershed), 39 synthetic test images: object F1 0.985 ± 0.050, DSB score 0.937 ± 0.112, pixel Dice 0.985 ± 0.010 ([validation report](validation-report.md), sections 3 and 5).
* Touching nuclei, the hardest synthetic condition: object F1 0.864 ± 0.132 with the same pipeline (same report, section 3).
* Pipeline 1.2.0, which adds the Edge Lab, leaves the segmentation results unchanged. The 1.2.0 results file differs from the 1.1.0 file only in its pipeline version and pipeline hash (section 10.4).
* Startup: the first ready worker took 321 to 366 ms on the test virtual machine ([performance report](performance-report.md) section 10.1).
* Analysis of a 2048 × 2048 image took a median of 2.0 s in Node and 2.1 to 2.4 s as a round trip in the Chromium worker (performance report sections 3.1 and 3.2).
* Data copies cost 0.8 % of the round trip for a 2048² analysis and 8.2 % for a 2048² Edge Lab run (performance report section 10.2).

**Status.** Acceptance results: locally 47 PASS, 0 FAIL, 1 SKIP of 48 checks in Chromium 158 (the SKIP is the live-site check); against the deployed site <https://cvfinal-microscope.netlify.app> 48 PASS, 0 FAIL, 0 SKIP ([acceptance-results-live.md](acceptance-results-live.md)) — one check per Step 13 bullet of sections A, C, D and per masterclass slide S1–S10, run twice on a clean tree; the SKIP is A1-live (the deployed Netlify site), which runs after the owner's import with `BASE=<site> node tests/acceptance.browser.mjs` ([acceptance-results.md](acceptance-results.md); [test-results.md](test-results.md) §F). Independent audit: Kestrel's independent audit first found 12 non-PASS items (one, N1, was Kestrel's own miscount and was retracted); after remediation (handoff rows 125–141) the re-audit judges all ten masterclass slides PASS and N2–N6, N10, N11 PASS; N7 (matrix reviews) was then closed by Forge's reviews (row 138) and their fixes (rows 139–141); N8 — that agents read their knowledge before answering — is instructed in all 16 agent files but cannot be proven from the repository; offline behaviour is proven on a local server, not on Netlify ([final-audit.md](final-audit.md), 'Re-audit'). Live site verified at <https://cvfinal-microscope.netlify.app> (section 20).

---

## 2. Research question and objectives

**Research question.** Can a browser-only, dependency-free research tool, with OpenCV.js compiled to WebAssembly and run in a Web Worker, perform classical quantitative cell-image analysis (preprocessing, segmentation, morphometry, quality checks, validation against reference masks and replicate-aware statistics), keep all data on the user's device, and record enough detail to reproduce each analysis?

**Objectives**, taken from [docs/00-research-overview.md](00-research-overview.md), the assignment and the masterclass slides:

* **O1.** Operate with no server, no remote processing and no third-party requests (CLAUDE.md invariants; [docs/17](17-netlify-deployment.md) content security policy).
* **O2.** Perform real computer vision with OpenCV.js 4.12.0, and verify the API surface actually present in the vendored build ([docs/13-opencvjs-reference.md](13-opencvjs-reference.md)).
* **O3.** Implement and compare at least three segmentation approaches. The project implements ten frozen configurations: five threshold methods, each with connected components or distance-transform watershed ([validation report](validation-report.md), section 1).
* **O4.** Provide replicate-aware statistics that treat biological replicates, not cells, as the unit of inference ([docs/10](10-statistics-and-quantitative-analysis.md)).
* **O5.** Validate against reference masks with object-level metrics, not only pixel metrics ([docs/09](09-ground-truth-and-validation.md), [docs/23](23-validation-protocol.md)).
* **O6.** Keep a durable local archive with export, reset and recovery ([docs/16](16-indexeddb-research-archive.md), [docs/troubleshooting.md](troubleshooting.md)).
* **O7.** Meet the CAI 2840 masterclass slides 1 to 10 in full (section 6, alignment table). The owner's instruction was that partial alignment does not count (docs/notes/masterclass-slides.md; docs/decision-log.md D21 and D25).

**Non-objectives.** Diagnosis; claims about biology or patients; machine learning in the core (D4 in [docs/decision-log.md](decision-log.md)).

---

## 3. Scientific background

**Microscopy modalities.** Each modality produces contrast in a different way, and that decides which segmentation can work. Brightfield gives dark objects on a bright background and often needs inversion and background flattening. Phase contrast produces bright halos at the edges of cells, which break simple thresholds. Differential interference contrast records intensity gradients, so thresholding is not appropriate without reconstruction. Widefield fluorescence gives bright objects on a dark background, which is the easiest case for threshold-based nucleus segmentation. Confocal imaging gives thinner optical sections with lower background ([docs/01-microscopy-fundamentals.md](01-microscopy-fundamentals.md), section 1; the modality claims are marked [E] there, with sources in [docs/19](19-literature-review.md) entries 27, 28, 29 and 47). The app asks the user for the polarity (bright objects on dark, or the reverse) for this reason ([limitations](limitations.md) L2).

**Image formation and bit depth.** An image is a sampled, quantised measurement of light (docs/02, section 1). Browser canvases and most screens hold 8 bits per channel. Scientific cameras commonly produce 12 to 16 bits, and those extra levels are lost when the image is decoded through a canvas ([docs/02](02-digital-image-formation.md), table in section 1). The consequence is the first limitation in the project: analysis is 8-bit only (L1 in [limitations.md](limitations.md)).

**Noise.** Shot noise follows a Poisson law, with variance equal to the mean. Read noise is Gaussian and independent of signal. Dark current, salt-and-pepper defects and quantisation add further terms. The combined model is σ²_total = S + σ²_read + D·t, with SNR = S / σ_total ([docs/03-noise-and-image-degradation.md](03-noise-and-image-degradation.md), section 1). Doubling exposure improves SNR only by √2 in the shot-noise limit [E], as labelled in docs/03, which lists Waters 2009 [27] among its sources.

**Edges are clues.** An intensity edge is a place where recorded brightness changes quickly. It is a property of the image, not of the cell. Halos, texture, out-of-focus haze, shading, dust and compression all produce edges ([edge science](edge-lab-science.md), section 2.1). A Canny edge map therefore answers "where does brightness change fastest, at this blur scale?" and does not answer "where does this cell end?" The Edge Lab teaches this explicitly (slide 6 and slide 7 of the masterclass).

**Ground truth.** A pixel metric compares masks pixel by pixel. An object metric matches individual objects, so it counts merges and splits. For counting tasks the object level is the relevant one ([docs/09](09-ground-truth-and-validation.md), sections 2 to 4; Maier-Hein et al. 2024 [22] in [docs/19](19-literature-review.md)).

---

## 4. Literature review

**Corpus.** [docs/19-literature-review.md](19-literature-review.md) lists 52 publications. All 52 are numbered in the bibliography (section 18), and their DOIs are copied exactly from that file. [docs/19b](19b-citation-verification-log.md) records the verification status of each entry: 46 VERIFIED, 1 VERIFIED (partial) (entry 5, a book chapter with no DOI), and 5 CORRECTED (entries 7, 18, 43, 45 and 46). Three entries have no DOI: entry 5 (a book chapter with an ACM identifier), entry 41 (a USENIX open-access paper) and entry 47 (a textbook, identified by ISBN). The other 49 entries carry a DOI. The header of docs/19 now states this breakdown. The audit's figure of 50 entries with 50 DOIs is not correct: no entry was removed, and id 21 was split into 21a and 21b when the library was created (commit 95d5a3f).

**Synthesis, as used in this project.** The following six points are the synthesis in docs/19, each with its source.

1. **No universal segmenter.** Classical thresholding with watershed remains competitive on well-separated fluorescent nuclei but degrades with clustering, uneven illumination and change of modality. Deep models generalise better across modalities, at the cost of models, runtimes and validation burden (Meijering 2012 [12]; Caicedo 2019 [16]; Otsu 1979 [1]; Vincent and Soille 1991 [2]; Malpica 1997 [4]).
2. **Preprocessing matters and can bias measurements.** Illumination correction improves segmentation and intensity accuracy. CLAHE helps segmentation but invalidates intensity (Cromey 2010 [30]; Waters 2009 [27]; Peng et al. 2017 [34]; Smith et al. 2015 [35]).
3. **Validation must match the task.** Counting needs object-level metrics, since pixel Dice hides merges. Human annotators disagree, so reference quality bounds the accuracy that can be measured (Maier-Hein 2024 [22]; Coelho 2009 [37]).
4. **Statistics must respect the experimental unit.** Cells are not independent replicates. Replicate-level summaries and SuperPlots are the remedy (Lazic 2010 [24]; Lord 2020 [25]; Cumming 2007 [26]).
5. **Reproducibility needs captured parameters and data.** Pipelines as configuration are the established pattern (Wilkinson 2016 [39]; Carpenter 2006 [13]).
6. **WebAssembly is fast but not native.** The docs/19 synthesis plans for about 1.5 times slowdown and single-thread execution (Haas 2017 [40]; Jangda 2019 [41]). The project has not measured its own native-to-Wasm ratio [U].

**Evidence gaps the project states.** Little peer-reviewed work benchmarks browser (WebAssembly) microscopy pipelines, so the project measures its own ([performance report](performance-report.md)). Few studies quantify how JPEG compression affects nucleus morphometry, so that was tested on synthetic data only ([validation report](validation-report.md), section 1).

**Official documentation used.** Three [D] sources are cited by the project, all listed in docs/19b: the OpenCV Canny tutorial, which states the 2:1 to 3:1 upper-to-lower ratio rule (entry D12), and the MDN pages on service workers and the Cache API (entries D13 and D14). The OpenCV tutorial URL in docs/19b is the 4.x alias, which was served from the 4.13.0 documentation tree; the vendored build is 4.12.0 (docs/19b, D12).

---

## 5. Research methodology

**5.1 Engineering method.** One orchestrator (Atlas) runs the experts in parallel and routes hand-offs. Every deliverable has an independent reviewer named in [docs/responsibility-matrix.md](responsibility-matrix.md). Reviews of the deployment configuration, the pre-flight memory formulas and the validation statistics are in [docs/reviews/](reviews/). Each hand-off appears in the handoff log (section 19).

**5.2 Synthetic ground truth.** Synthetic images are generated by `tests/fixtures/generate.py`, version 1.0.0, a simplified SIMCEP-style simulator (Lehmussola et al. 2007 [36]). The generator writes exact instance masks, so ground truth is known without annotation. The validation split uses seeds 11, 12 and 13 across 13 conditions, giving 39 images of 512 × 512 pixels, 8-bit grey. The tuning split uses seeds 21 to 23 ([validation report](validation-report.md), sections 1 and 2). Every image is labelled synthetic. The bundled 10-image sample set is described in [samples/README.md](../samples/README.md).

**5.3 Frozen configurations.** The ten pipelines are frozen in `benchmarks/configs.json` before the test images are generated, and each carries a SHA-256 configuration hash ([validation report](validation-report.md), section 1). Brightfield-like images are scored with an inverted-polarity variant (`+inv`), which the configuration file declares in advance.

**5.4 Metrics.** Implemented in `js/validation.js` ([validation report](validation-report.md), section 1). Pixel Dice and IoU. Object matching uses strict IoU greater than 0.5, one to one (decision D3). Object F1 is computed from those matches. The DSB score averages TP / (TP + FP + FN) over IoU thresholds 0.50, 0.55, …, 0.95, following Caicedo et al. 2019 [16]. Merges and splits follow a 50 % area rule. Count error is predicted minus reference.

**5.5 Tuning decision rule.** Two design choices were open after the first implementation: whether the top-hat opening uses a Gaussian copy (D18), and whether the octagon decomposition is alternating or regular. The 2 × 2 factorial was decided with a rule written in a pre-registration file before any variant was run. The rule was a tie, so the shipped setting was kept ([validation report](validation-report.md), section 2). The report notes [U] that the pre-registration timestamp cannot be verified independently, because the file was committed with its results.

**5.6 Performance protocol.** One warm-up run, then the median of five timed runs, in Node and in the Chromium worker, on identical pixels ([performance report](performance-report.md), section 2). Heavy cases are run once.

**5.7 Replication vocabulary.** The project separates three units. A cell is an object measurement, not a replicate. A biological replicate is an independent preparation, which is the unit of statistical inference (D8: at least two per group). A technical replicate is a repeated measurement of the same preparation. In the validation, the unit is the image (seed), not the object ([docs/11-experimental-design.md](11-experimental-design.md); [limitations](limitations.md) L16).

**5.8 Reproducibility.** Each validation result file stores the SHA-256 of the configuration, the pipeline, the manifest and the validation module, with the pipeline version and OpenCV version (`benchmarks/results/validation-1.2.0.json`, fields `configsSha256`, `pipelineSha256`, `manifestSha256`, `pipelineVersion`, `environment`). Results are keyed by configuration hash and pipeline version (D14).

---

## 6. System architecture

```
index.html (single page, hash routes) ── js/app.js, js/router.js ── js/ui/*.js (views, charts, dialogs)
   │                                          │
   │                                          ├── js/db.js, labels.js, provenance.js   (IndexedDB v4 archive)
   │                                          ├── js/stats.js, validation.js, advisor.js (pure functions)
   │                                          ├── js/sw-register.js                     (service worker)
   │                                          └── js/worker-client.js                   (promise RPC, watchdog, cancel)
   │                                                     │  postMessage (transferred buffers)
   └── sw.js (cache first, offline) ──                   ▼
                                       workers/vision.worker.js  ── vendor/opencv-4.12.0/opencv.js (WebAssembly)
                                                     └── js/vision/pipeline.js (shared with Node tests and benchmarks)
```

Source: [architecture](architecture.md), sections 1 to 7, and [D2 and D15 in the decision log](decision-log.md).

**Division of work between JavaScript and WebAssembly.** The user interface, routing, storage and chart drawing run in JavaScript on the main thread. OpenCV.js runs in a single Web Worker. The worker receives a bitmap or pixel buffer, runs the pipeline, and returns labels and measurements as transferred buffers. No DOM access happens in the worker (architecture §2 and §3; worker protocol in `workers/vision.worker.js`).

**Persistence.** The database is named `microscope-lab` and is at schema version 4 ([architecture](architecture.md) §4; `js/db.js` line 28 lists eight object stores: projects, images, analyses, settings, annotations, validations, history and experiments). Version 4 adds the `experiments` store with key `id` and indexes `byCreatedAt`, `byImage` and `byProject` (`js/db.js` lines 102 to 106; decision D23). Originals are stored unchanged with a SHA-256 hash.

**Offline behaviour.** `sw.js` precaches 73 entries, including `vendor/opencv-4.12.0/opencv.js` and the worker. It answers same-origin GET requests cache first, then from the network. It updates only when the user chooses to reload (D24; [docs/17](17-netlify-deployment.md), section "Service worker and offline checks"). The cache name combines the release and a digest of the precached bytes. In `sw.js` the `RELEASE` constant is `1.1.0` while the pipeline is version 1.2.0 (see section 19.4).

**Security boundary.** The page policy is strict (`script-src 'self'`). The worker policy additionally allows `'wasm-unsafe-eval' 'unsafe-eval'`, because the Embind glue of the vendored build calls `new Function` (D2). The worker never evaluates user input. `netlify.toml` sets the headers, with `publish = "."` and no build step ([docs/17](17-netlify-deployment.md), section "Decisions").

**Memory guard.** Before any Wasm call, the worker and the client refuse inputs whose estimated footprint exceeds 900 MB (D15, amendment 2; [performance report](performance-report.md) section 5.3).

---

## Alignment with the CAI 2840 masterclass

The masterclass slides are transcribed in [docs/notes/masterclass-slides.md](notes/masterclass-slides.md). The table maps each slide to the feature, the code and the test that show it. Evidence is named by file. "Tested" means an automated test in the repository covers the feature in Chromium.

| Slide | Requirement (abridged) | Feature and location | Evidence | Status |
|---|---|---|---|---|
| 1. The browser is the computer | Compiled code, structured storage and vision all in the browser | OpenCV.js in `workers/vision.worker.js`; IndexedDB in `js/db.js` | `tests/worker.browser.mjs` (40/40, HO 118); `tests/db.browser.mjs` (34/34 after v4, HO 109) | Implemented and tested (Chromium) |
| 2. Server or tab; offline reopening | Local compute, edge outline, save locally, reopen offline | Edge Lab view `js/ui/view-edges.js`; `edgeDetect` in `js/vision/pipeline.js` (line 949); `experiments` store; `sw.js` | `tests/edges.browser.mjs` (15/15, HO 119); `tests/offline.browser.mjs` (10/10, HO 113) | Implemented and tested (Chromium) |
| 3. Muscle, memory and eyes | JavaScript orchestrates the three | `js/worker-client.js` (RPC), `js/ui/view-edges.js`, `js/db.js` | `tests/e2e/e2e.mjs` (31 scenarios, 31/31 twice, HO 115) | Implemented and tested (Chromium) |
| 4. JavaScript plus WebAssembly | Show the JS to Wasm split; UI never in Wasm | Split described in the in-app Learn page "Browser as computer" (`js/ui/pages.js`, slug `browser-computer`) and in [architecture](architecture.md) sections 2 and 3 | Page test `tests/pages.test.mjs`; no DOM use in the worker | Implemented and documented |
| 5. Speed inside a sandbox | Benchmark the whole pipeline; include startup and copies | Startup and transfer timings exposed as `VisionClient.info.startup` and `result.transfer` | [Performance report](performance-report.md) section 10; `benchmarks/bench-worker.mjs --startup`; `benchmarks/results/startup-bench.json` | Implemented and measured (Chromium, loopback) |
| 6. OpenCV.js, the vision toolbox | Read, transform, display through `cv.Mat` and canvas; wait for readiness; verified function list; "edges are clues" | Edge Lab five-step path in `js/vision/pipeline.js`; verified API in [docs/13](13-opencvjs-reference.md); "edges are clues" in the Edge Lab and [edge science](edge-lab-science.md) section 2 | `tests/edges.test.mjs` (16/16, HO 119); readiness in `js/worker-client.js` | Implemented and tested; function list is build-dependent |
| 7. From pixels to edges | Exactly five steps (imread, cvtColor, GaussianBlur, Canny, imshow) with adjustable thresholds; every Mat deleted | `pipeline.js` lines 1019 to 1026 (GaussianBlur and Canny calls); threshold controls in the Edge Lab | `tests/edges.test.mjs`; `tests/edges.browser.mjs`; Mat deletion in `finally` (pipeline header, line 7) | Implemented and tested |
| 8. A database in the browser | `experiments` store with id, imageBlob, edgesBlob, thresholds, createdAt, and a createdAt index; transactions; export as backup | `js/db.js` lines 102 to 106; export and import at schema version 4 (HO 109) | `tests/db.browser.mjs` (34/34, HO 109); [docs/16](16-indexeddb-research-archive.md) | Implemented and tested |
| 9. Zero processing servers | Service worker with Cache API, cache first, reopen offline; reopen and compare saved experiments | `sw.js` (73 precached entries); `js/sw-register.js`; `tools/check-sw.mjs`; compare panel in `js/ui/view-edges.js` | `tests/offline.browser.mjs` (10/10, HO 113); `tests/e2e/e2e.mjs` mission 2/4 (reopen and compare) and mission 3/4 (service worker caches the app) | Implemented and tested (Chromium) |
| 10. The magic and your mission | Three photos; change threshold; save; reload; test offline; choose, process, save, compare, improve; measure speed; export; question the edges | Mission loop in the Edge Lab; "question these edges" checklist in [edge science](edge-lab-science.md) section 2.4; experiment design in section 3 | `tests/e2e/e2e.mjs` mission 1/4 to 4/4, including offline in mission 4/4 | Implemented and tested (Chromium). The "three photos" are synthetic; no photograph is bundled (edge science section 1.5) |

**Caveats for this alignment.** The Edge Lab compares edge maps, not segmentations. Slide 10's "three photos" were not available to the project, so the mission was tested with synthetic images. No test uses a real photograph [U]. Offline behaviour was tested in Chromium only (limitation L21).

---

## 7. Computer vision algorithms

**Preprocessing** ([docs/04-preprocessing-and-enhancement.md](04-preprocessing-and-enhancement.md)). The channel is extracted with OpenCV's RGBA to grey conversion, which uses BT.601 weights (`js/vision/pipeline.js`, `cv.cvtColor` near line 210). Background is estimated with a grey opening, implemented as an octagonal top-hat built from alternating 3 × 3 erosions and dilations (D13), and computed on a Gaussian σ = 2 copy of the image (D18). Denoising offers a Gaussian, a median or a bilateral filter, the bilateral kernel being clamped to 21 (performance report section 8). Contrast-limited adaptive histogram equalisation (CLAHE) uses `cv.CLAHE` (Zuiderveld 1994 [5]; Pizer et al. 1987 [6]). The documentation states that CLAHE is for display and segmentation only, and that it never feeds intensity measurements ([docs/18](18-research-ethics-and-limitations.md), "Image-manipulation ethics").

**Thresholding** ([docs/05-segmentation-methods.md](05-segmentation-methods.md)). The project implements a global threshold (fixed at 100 in the frozen configurations), Otsu's method (Otsu 1979 [1], which maximises between-class variance), a Triangle method, and adaptive mean and Gaussian thresholds with block size 51 and offset C = −5 ([validation report](validation-report.md), section 4). Triangle has no entry in docs/19, so it is described here without a citation [U].

**Morphology.** Opening, closing, hole filling and small-object removal follow the set definitions in [docs/22-mathematical-reference.md](22-mathematical-reference.md), section "Morphology". Their textbook treatment is in Gonzalez and Woods [47] [E].

**Instance separation** ([docs/06-instance-separation.md](06-instance-separation.md)). Connected components (`cv.connectedComponentsWithStats` in `js/vision/pipeline.js`) give one object per connected foreground region. Distance-transform watershed separates touching nuclei. The distance transform is computed with chamfer distances (Borgefors 1986 [10]). Markers are the regions above α times the global maximum, with α = 0.4 frozen (D11). Components with no marker are rescued with their own maximum. The flood itself is a hierarchical-queue (Meyer) flood, which replaces `cv.watershed` because `cv.watershed` gave asymmetric partitions on a symmetric pair (D12; Vincent and Soille 1991 [2]; Meyer 1994 [3]). The marker-controlled watershed follows Malpica et al. 1997 [4]. Contours come from `cv.findContours`, whose border-following algorithm is described by Suzuki and Abe 1985 [9].

**Morphometry** ([docs/07-cellular-morphometry.md](07-cellular-morphometry.md)). Per-object area, perimeter, equivalent diameter, circularity, major and minor axes, solidity, extent and intensity. Axes come from moments (Hu 1962 [42]). Solidity is pixel-based (D10). Shape descriptors have grid biases, which are worst for small objects ([docs/22](22-mathematical-reference.md), section "Morphometry: measured grid biases"; limitation L6). Values are pixels unless a calibration is entered (L4).

**Quality checks** ([docs/08-image-quality-assessment.md](08-image-quality-assessment.md)). Intensity, saturation, dynamic range and noise estimates. The non-uniform illumination warning uses object-contrast non-uniformity, M9 (D17), with thresholds calibrated on synthetic shading only (K10). Blur detection from a single image is unreliable, and the project says so (K1). Focus-measure literature (Pertuz et al. 2013 [32]; Pech-Pacheco et al. 2000 [33]) motivates relative checks rather than absolute verdicts.

**Edge Lab** ([edge science](edge-lab-science.md); [docs/22](22-mathematical-reference.md), section "Edge detection"). The five-step path is `cv.imread` to `cv.cvtColor` to `cv.GaussianBlur` to `cv.Canny` to `cv.imshow` (D22). Canny's detector and its criteria are described in Canny 1986 [51] [E]. The recommended upper-to-lower ratio of 2:1 to 3:1 is a [D] statement from the OpenCV tutorial (docs/19b, D12). The defaults are blur kernel 5, low 50 and high 150, and the noisy-microscopy preset is kernel 7. A measured sweep of 450 Canny runs on synthetic images supports these defaults (edge science section 1.3; HO 110; `benchmarks/edge-sweep/`). Canny is not used by any segmentation method or quality metric (edge science section 2.3).

**Method advisor.** `js/advisor.js` suggests a configuration from image statistics. A suggestion is not a decision. Rule B1 was removed because, once gated to the no-background case, it could never fire (D16).

**Machine learning.** None is included (D4). Atlas, with Nova and Verity, recorded that no verified, licensed and browser-tested model was available in the sandbox ([decision log](decision-log.md), D4). StarDist (Schmidt et al. 2018 [19]) and Cellpose (Stringer et al. 2021 [18]) are candidates for future evaluation only [H].

---

## 8. Mathematical foundations

The formal definitions are in [docs/22-mathematical-reference.md](22-mathematical-reference.md). This section summarises them and records the formula that matters most for interpreting results.

**Filtering.** A separable Gaussian kernel has entries G_i = α exp(−(i − (k−1)/2)² / 2σ²), normalised so that the sum is 1 [D]. The Edge Lab passes an explicit odd kernel size k. When σ is zero, OpenCV derives σ = 0.3((k−1)/2 − 1) + 0.8 [D] (docs/22, Edge detection, item 1).

**Gradients.** Sobel kernels K_x = [[−1, 0, 1], [−2, 0, 2], [−1, 0, 1]] and K_y = K_xᵀ [D] (docs/22, Edge detection, item 2).

**Thresholds.** Otsu's method chooses the threshold that maximises the between-class variance of the grey-level histogram [E] (Otsu 1979 [1]).

**Morphology and distance.** Erosion, dilation, opening and closing use a structuring element B. The distance transform is computed with chamfer masks [E] (Borgefors 1986 [10]) ([docs/22](22-mathematical-reference.md), sections "Morphology" and "Distance transform").

**Validation metrics.** Dice coefficient: 2|P ∩ G| / (|P| + |G|), with origin in Dice 1945 [23]. Intersection over union (IoU, also called the Jaccard index): |P ∩ G| / |P ∪ G|, origin in Jaccard 1912 [50]. Object F1 counts a match when IoU is greater than 0.5, one to one (D3). The DSB score is the mean over IoU thresholds 0.50 to 0.95 of TP / (TP + FP + FN) (Caicedo et al. 2019 [16]). Boundary F1 uses a 2-pixel tolerance and is stored per image but not tabulated ([validation report](validation-report.md), section 1).

**Statistics.** The project uses Welch's t-test, the Mann–Whitney U test, Holm's correction for multiple comparisons, and bootstrap percentile intervals with a fixed seed (docs/10, sections 4 and 5; docs/22, "Statistics"). The methods are implemented in `js/stats.js` and tested in `tests/stats.test.mjs`. The original papers for Welch and Mann–Whitney and for Holm's method are not in docs/19, so no citation is given here [U].

**Caveat.** The Edge Lab section of docs/22 cites the OpenCV 4.13.0 reference, while the vendored build is 4.12.0. The two agree on the API used (docs/22, Edge detection; the Edge Lab sources say the same) [U for the exact 4.12.0 semantics beyond what the vendored build shows].

---

## 9. Implementation methodology

**Language and build.** Plain ES modules with no framework and no build step (CLAUDE.md, coding standards). Relative paths only. The page does not use `innerHTML` with user data.

**Worker design.** One persistent worker, promise-based RPC in `js/worker-client.js`, a watchdog, and cancel by terminate and respawn (architecture §2 and §3). The watchdog timeout is the larger of 60 s and 10 s per megapixel, and the UI sets 90 s or 180 s for large images ([performance report](performance-report.md), section 6).

**Mat lifecycle.** Every `cv.Mat`, `MatVector` and `CLAHE` is released in a `finally` block. A proxy-based accounting test confirms that every object the pipeline receives is deleted. The Node benchmark tracked 56,500 objects with 0 live after the run, and the Chromium worker run tracked 33,668 with 0 live (performance report section 7).

**Memory pre-flight.** Estimated footprint is 8 MiB + 5·W·H + 48·w·h, plus 22·w·h for the gaussianDivide background method, and the limit is 900 MB. The coefficients were recalibrated from measured peaks (D15 amendment 2). The measured worst accepted peak was 855.3 MiB against a 1024 MiB Wasm maximum. A pathological image with about 4 million one-pixel objects exceeded the estimate, reaching 870.8 MiB, and is documented as K16 ([performance report](performance-report.md) section 5; [known issues](known-issues.md)).

**Decision record.** The 25 decisions in [docs/decision-log.md](decision-log.md) are summarised below. Each has its evidence and owner in the log itself.

| ID | Decision (short) |
|---|---|
| D1 | SINGLE_FILE OpenCV.js 4.12.0, vendored |
| D2 | Strict page policy; worker allows `unsafe-eval` for the Embind glue only |
| D3 | Object matching uses IoU strictly greater than 0.5 |
| D4 | No machine-learning model in the core |
| D5 | `evaluate()` takes width and height as a third argument |
| D6 | Seeds: demo 1, test 11 to 13, tuning 21 to 23 |
| D7 | Routes without an id render a picker |
| D8 | Inference needs at least two biological replicates per group |
| D9 | Major and minor axes added to object output |
| D10 | Solidity is pixel-based |
| D11 | Watershed markers use a global α with per-component rescue |
| D12 | Meyer hierarchical flood replaces `cv.watershed` |
| D13 | Top-hat by octagon decomposition |
| D14 | Pipeline version 1.1.0 (later 1.2.0) and result keying |
| D15 | Memory guard-rails, with two amendments (measured pre-flight) |
| D16 | Advisor rule B1 removed |
| D17 | M9 replaces the uniformity coefficient |
| D18 | Top-hat opening on a Gaussian σ = 2 copy (tie on tuning; kept) |
| D19 | Versioned vendor path, SHA-256 checked |
| D20 | Border and small-object exclusion stays opt-in |
| D21 | Match the CAI 2840 slides in full |
| D22 | Edge Lab, five-step Canny pipeline |
| D23 | IndexedDB v4 `experiments` store |
| D24 | Offline-first service worker with cache first and user-chosen update |
| D25 | Two governing requirement sources (prompt and slides) |

**Versions in use.** Pipeline 1.2.0 (`js/vision/pipeline.js`, `VERSION` at line 24). Application release 1.1.0 (`sw.js`, `RELEASE`). IndexedDB schema 4. OpenCV.js 4.12.0 (`vendor/opencv-4.12.0/`). The README was updated to these versions in the doc-fix pass (section 19.4).

---

## 10. Scientific validation

**10.1 Protocol.** The protocol is [docs/23-validation-protocol.md](23-validation-protocol.md), Part A. The test split is seeds 11 to 13 across 13 conditions, 39 images in total. The command is `node benchmarks/run-validation.mjs` (about 90 s; 420 runs plus 135 alpha-sweep runs), and its output file is `benchmarks/results/validation-1.1.0.json` (SHA-256 `0d8c7c734cf85af855e21b7abcae69d4636963e0b03cf90624d7c3080634c86c`). The run is byte-identical on repeat ([validation report](validation-report.md), section 1; [test results](test-results.md) section 6).

**10.2 Headline results.** [measured, synthetic]. Macro means over the 39 test images (`validation-report.md`, section 5, overall table). For the default configuration the report gives a 95 % interval of 0.967 to 0.998 for object F1, treating the 39 images as exchangeable across conditions. The report states that this interval does not describe other condition mixes.

| Configuration | Object F1, mean ± SD | DSB, mean ± SD | Pixel Dice | Merges per image | Count error per image |
|---|---|---|---|---|---|
| global + CC | 0.848 ± 0.304 | 0.629 ± 0.289 | 0.867 ± 0.248 | 1.3 | −5.4 |
| global + DT watershed | 0.909 ± 0.268 | 0.701 ± 0.241 | 0.867 ± 0.248 | 0.3 | −3.0 |
| Otsu + CC | 0.931 ± 0.171 | 0.864 ± 0.256 | 0.985 ± 0.010 | 1.5 | −2.8 |
| **Otsu + DT watershed (default)** | **0.985 ± 0.050** | **0.937 ± 0.112** | **0.985 ± 0.010** | **0.6** | **−0.7** |
| Triangle + CC | 0.790 ± 0.289 | 0.349 ± 0.190 | 0.825 ± 0.062 | 3.4 | −4.9 |
| Triangle + DT watershed | 0.853 ± 0.280 | 0.390 ± 0.192 | 0.825 ± 0.062 | 1.7 | −2.8 |
| Adaptive mean + CC | 0.873 ± 0.236 | 0.593 ± 0.234 | 0.915 ± 0.033 | 1.5 | 5.4 |
| Adaptive mean + DT watershed | 0.928 ± 0.163 | 0.641 ± 0.175 | 0.915 ± 0.033 | 0.9 | 7.2 |
| Adaptive Gaussian + CC | 0.893 ± 0.216 | 0.780 ± 0.278 | 0.966 ± 0.024 | 1.4 | 6.2 |
| Adaptive Gaussian + DT watershed | 0.955 ± 0.156 | 0.872 ± 0.190 | 0.966 ± 0.024 | 0.0 | 8.6 |

Values are copied from `docs/validation-report.md` section 5. The brightfield-like images were scored with the `+inv` variant. Without inversion, the default pipeline's object F1 on that condition is 0.000, and the all-image mean drops to 0.908 ± 0.270 ([validation report](validation-report.md), section 3).

**10.3 Per-condition results and failure modes.** The default pipeline reaches object F1 1.000 on 11 of 13 conditions. On touching nuclei it reaches 0.864 ± 0.132, with a mean of 4.0 merges per image and a count 5.7 below the reference (40 nuclei). Pixel Dice does not rank the methods for counting: on the touching condition, Otsu with CC and Otsu with watershed both have Dice 0.987, but object F1 of 0.413 and 0.864 ([validation report](validation-report.md), sections 3 and 5). Watershed never lowers the 39-image mean object F1 relative to CC: the paired difference is +0.054 to +0.063 across threshold methods, driven by the touching conditions ([validation report](validation-report.md), section 4). The failure modes are listed with example images in the same report: merged touching nuclei, brightfield polarity not inverted, the interaction of a fixed threshold with the top-hat amplitude (K14), fragmentation under noise with adaptive thresholds, and boundary displacement under blur.

**10.4 Pipeline 1.2.0 leaves the segmentation results unchanged.** The Edge Lab added `edgeDetect` to pipeline 1.2.0, and the file states that the analysis and quality outputs are unchanged ([`js/vision/pipeline.js`](../js/vision/pipeline.js), lines 24 and 25). The results file for 1.2.0 was regenerated, and Scribe compared it with the 1.1.0 file field by field:

```
sha256sum benchmarks/results/validation-1.1.0.json benchmarks/results/validation-1.2.0.json
0d8c7c734cf85af855e21b7abcae69d4636963e0b03cf90624d7c3080634c86c  benchmarks/results/validation-1.1.0.json
48f55f0e55840236c8c2047967fecf2a5814ad45fb69f298395eb31ef98fe1d7  benchmarks/results/validation-1.2.0.json
```

A recursive comparison of the two parsed JSON files reported exactly two differing fields, `pipelineVersion` (1.1.0 to 1.2.0) and `pipelineSha256` (`0194ac9f…803ec1` to `1cb2e900…d631d768b`). Every other field, including all per-image rows, the overall rows, the bootstrap, the configurations and the α sweep, is identical [measured, synthetic]. The validation report's title and environment section still say 1.1.0. They should be updated, and this is listed in section 19.4.

**10.5 Tuning decisions.** The pre-registered 2 × 2 test found that the default with D18 on and the alternating octagon was tied with the alternative on object F1 (difference +0.0015) and on DSB (difference +0.0019). The rule was a tie, so the shipped setting was kept. D18 helps the adaptive configurations (very-noisy object F1 0.421 and 0.430 with D18, against 0.245 and 0.215 without) and harms the fixed-threshold ones (brightfield `+inv` global + CC: 0.000 with D18, 0.992 without) ([validation report](validation-report.md), section 2). The mechanism is a hypothesis [H]. The α sweep was exploratory, on the seen test seeds, and is not a basis for changing α ([validation report](validation-report.md), section 4).

**10.6 Limits of these results.** All images are synthetic. The simulator is easy: smooth ellipses, a 0.8-pixel point spread function and a boundary that coincides with the steepest intensity change, which makes boundary metrics optimistic ([validation report](validation-report.md), "Limitations" item 1). There are three seeds per condition (L9). The test seeds have been seen during the failure analysis (L10). The bootstrap over three values is a range, not a confidence interval (validation report, "Limitations" item 2). No real microscopy image has been evaluated, so these numbers do not estimate accuracy on real cells (L8; [limitations](limitations.md) L8 and L22).

---

## 11. Statistical analysis

**What is implemented.** `js/stats.js` provides descriptive statistics, distribution checks, Welch's test, Mann–Whitney, Holm's correction, effect sizes and replicate-aware summaries, documented in [docs/10](10-statistics-and-quantitative-analysis.md). Its tests are in `tests/stats.test.mjs`, which reported 16 passing at Step 11 ([test results](test-results.md), section 3.2). Euler's independent check found agreement with scipy to about 1e-12, and a coverage simulation of the confidence intervals of 95.55 % over 20,000 runs (HO 16). Quinn's review of the validation statistics recomputed 21 headline numbers, all matching, and recorded two blocking issues that were closed (HO 84, HO 86, HO 87; [docs/reviews/quinn-validation-formulas.md](reviews/quinn-validation-formulas.md)).

**Design rules shown in the app.** The unit of inference is the biological replicate. Cells and images are descriptive, not inferential units (L16). At least two biological replicates per group are required before any comparison is shown as inference (D8). A confounding checklist appears before a comparison (docs/11, section "Confounding checklist"). SuperPlots show replicate-level variability (Lord et al. 2020 [25]). Error bars are labelled as SD, SEM or confidence interval, following Cumming et al. 2007 [26]. Pseudoreplication is described in Lazic 2010 [24].

**Assumptions.** Welch's test assumes unequal variances but approximate normality of the replicate means. Mann–Whitney makes no normality assumption but compares ranks. Both are unreliable with two or three replicates per group, and the power of any single study is low (L17). Holm's correction controls the family-wise error rate across the comparisons shown ([docs/10](10-statistics-and-quantitative-analysis.md), section 5).

**What this report does not claim.** No biological effect is reported. Statistics exclude segmentation uncertainty (L15). The validation statistics described in section 10 are descriptive over synthetic images.

---

## 12. Performance benchmarks

**12.1 Environment.** All figures come from the [performance report](performance-report.md), section 1 unless noted. A cloud virtual machine with four cores and 15.7 GB of RAM ran Node v22.23.5 and Chromium 158.0.8127.36 (Playwright 1.63.0, headless). The OpenCV.js build is 4.12.0, SINGLE_FILE, single-threaded, with an initial memory of 128 MiB and a maximum of 1024 MiB. The machine is shared, and its reported clock changed between sessions, so absolute times differ by up to about 25 % across days (performance report section 1). Compare within one table only.

**12.2 Node run time.** `node benchmarks/bench.mjs`, median of five runs after one warm-up [measured, synthetic].

| Case | Analysed size | Count | Total (ms) | Heap |
|---|---|---|---|---|
| 512² default | 512² | 81 | 138.8 | 128 MB |
| 1024² default | 1024² | 338 | 525.8 | 128 MB |
| 2048² default | 2048² | 1417 | 2018.2 | 256 MB |
| 4096² default | 2048² | 5683 | 2247.7 | 512 MB |
| 4096² with maxSide 4096 | 4096² | 5683 | 8147.4 | 1024 MB |

The count equals the number of synthetic discs at every size. In the stage timings, background correction and the quality measure (qc) together take about 70 % of the default run time (performance report section 3.2, text after the worker table).

**12.3 Chromium worker, round trip.** `node benchmarks/bench-worker.mjs`, run B, median of five (heavy cases once) [measured, synthetic].

| Case | Count | Round trip (ms) | Worker compute (ms) | Peak Wasm (MiB) | Heap after (MiB) |
|---|---|---|---|---|---|
| 512² default | 81 | 139.9 | 136.8 | 18.3 | 128 |
| 1024² default | 338 | 526.7 | 516.3 | 52.8 | 128 |
| 2048² default | 1417 | 2437.2 | 2392.6 | 194.8 | 256 |
| 4096² default | 5683 | 2889.8 | 2718.0 | 259.0 | 512 |
| 4096² with maxSide 4096 | 5683 | 10123.3 | 9950.4 | 759.0 | 1024 |
| 4096² heavy top-hat | 5683 | 66345.7 | 66191.5 | 775.0 | 1024 |
| 3447² heavy gaussianDivide | 4018 | 58379.8 | 58256.6 | 766.2 | 1024 |

Run A of the 2048² default case gave 2101.1 ms round trip, against 2437.2 ms in run B. Run B overlapped two short Node jobs, so its 2048² figure is inflated, as the report notes. The overhead of the worker over the pipeline is 3 to 173 ms, which is 0.2 to 2.2 % of the round trip. It is 5.9 % for the 4096² original analysed at 2048², where the 64 MiB bitmap is copied and decoded at full size. The worker is 2 to 22 % slower than Node on identical pixels, and its counts equal Node's.

**12.4 Main-thread responsiveness.** During one 2048² analysis lasting 2346 ms, the largest gap between animation frames was 16.8 ms over 141 frames. Ten sequential 2048² jobs gave a largest gap of 17 ms, with no task longer than 50 ms ([performance report](performance-report.md), section 4). Cancelling during a 4096² job rejected within 0.8 ms (`worker.browser` check 4).

**12.5 Memory.** Measured peaks for the worst accepted configurations were at most 855.3 MiB, against an estimate of 858 MiB and a hard ceiling of 1024 MiB (performance report section 5; HO 93). The full-resolution 4096² case peaks at 759 to 795 MiB and keeps its heap until the worker is restarted, because the build never shrinks its heap. The client warns above 768 MiB, and the Reset worker action releases the memory ([performance report](performance-report.md), sections 7 and 9; K8).

**12.6 Watchdog margin.** The slowest accepted configurations took 0.04 to 0.51 of the default client watchdog. The report notes that a device about twice as slow as this machine would hit the default watchdog on the heaviest gaussianDivide case at 3447² ([performance report](performance-report.md), section 6, marked [R]).

**12.7 Startup and copies** (performance report section 10, added for slide 5). Each figure is a median of five fresh workers in Chromium, served over loopback.

| Delivery of OpenCV.js (10,873,079 bytes) | Script fetch (ms) | Script evaluation (ms) | Wasm compile and init (ms) | First ready (ms) |
|---|---|---|---|---|
| Cold (no cache) | 50.7 | 135.4 | 182.0 | 366.0 |
| Warm HTTP cache | 36.6 | 130.9 | 154.3 | 327.0 |
| Service worker (Cache API) | 40.0 | 125.5 | 155.1 | 321.5 |

Per-job transfer costs are small for the full analysis and larger for the Edge Lab. For the 2048² analysis, transfer is 15.4 ms of a 2004.7 ms round trip (0.8 %). For the 2048² Edge Lab run, transfer is 9.9 ms of 121.1 ms (8.2 %) (performance report section 10.2). The service worker's benefit is availability: offline reloads work, but first compile time does not change. A cold download over a real network would add about 4.3 s at 20 Mbit/s, which is a computed value and not a measurement (section 10.1). Netlify's compression of the file is [U].

**12.8 Interpretation.** Slide 5 asks for the whole pipeline to be measured, not a slogan. The data show that compute dominates the full analysis, and that copy and startup costs matter more for the cheap Edge Lab path. Timings vary by up to 25 % between sessions on the shared machine, so the figures are for orientation within one table.

---

## 13. Browser and usability testing

**13.1 Browser coverage.** Every automated browser test runs in Chromium 158, and no other browser was tested. Firefox and Safari are untested, and the IndexedDB layer is verified in Chromium only (K4; limitation L21).

**13.2 Results at Step 11.** [test results](test-results.md), sections 2 to 4. These were produced by Probe in one session. The runs started at HEAD `146ec5d`, and commit `77fc199` landed mid-session, so the unit, db and worker suites were re-run on `77fc199` ([test results](test-results.md), header).

| Command | Result |
|---|---|
| `node tests/run.mjs --e2e` | 4 of 4 groups passed (1 min 49.8 s) |
| `node --test "tests/*.test.mjs"` | 138 of 138 passed |
| `node tests/db.browser.mjs` | 28 passed |
| `node tests/worker.browser.mjs` | 30 of 30 checks passed |
| `node tests/e2e/e2e.mjs`, three runs | 18 of 18 each, with 0 CSP violations |
| `node tools/contrast-check.mjs` | 191 of 191 |
| `node tools/check-headers.mjs` | 57 pass, 0 warn, 0 fail |
| `node tools/check-assets.mjs` | 67 pass, 0 warn, 0 fail |

**13.3 Results after the masterclass rework (final, Step 13).** Fresh run by Probe and confirmed by Atlas ([test-results.md](test-results.md) §F): `node tests/run.mjs --e2e` 9 of 9 groups; unit 179/179 (advisor 22, edges 22, morphometry 18, opencv-api 14, pages 20, provenance 21, stats 16, validation-run 4, validation 15, vision 27); IndexedDB 36/36; worker 42/42; Edge Lab browser 15/15; end-to-end 32/32 twice (0 CSP violations); troubleshooting 34 pass + 1 skip (real Netlify failure); offline 13/13; acceptance 47 pass + 1 skip; headers 57/0/0; assets 73 pass; contrast 243/243; team check pass; validation results byte-identical on re-run. All in Chromium 158 on synthetic data [measured, synthetic].

**13.4 Troubleshooting and recovery.** [Troubleshooting guide](troubleshooting.md) has 20 failure categories, each with symptoms, causes and steps. The categories are: OpenCV.js load failure, Wasm initialisation, worker crash, image decoding, memory, slow processing, `cv.Mat` leaks, empty masks, blocked database upgrades, transaction aborts, quota, corrupt projects, export and import failure, stale assets, Netlify deployment failure, calibration, statistical replication, unsupported formats, offline opening, and Edge Lab output. Categories 1 to 19 have tests in `tests/troubleshooting.browser.mjs` (HO 102, HO 114). The test coverage of category 20, the Edge Lab, is not recorded in the handoff log [U]. Recovery actions include Clear temporary resources, interrupted-analysis recovery, and export before any destructive action (HO 97).

**13.5 Usability and accessibility.** The interaction flows and states were specified in [docs/ux-flows.md](ux-flows.md). Visual review by Sable covered more than 84 screenshots and approved with conditions (HO 58). The conditions were fixed in later rounds (HO 63, HO 64). A review by Wren found a polarity bug in which bright-on-dark samples were inverted, giving a Dice of 0.020 and a false on-screen claim. It was fixed and covered by an end-to-end check (HO 61, HO 67). The Edge Lab was checked visually at 1440 and 390 pixels with no sideways scroll (HO 121). The project's colour-contrast gate is `tools/contrast-check.mjs`, which checks the colour tokens in `css/app.css` against WCAG 2.2 AA-level contrast ratios (README, "Running the tests"). The WCAG text is not among the sources in docs/19 or docs/19b, so the exact criteria are [U]. A complete accessibility audit was not run [U].

**13.6 Acceptance results.** locally 47 PASS, 0 FAIL, 1 SKIP of 48 checks in Chromium 158 (the SKIP is the live-site check); against the deployed site <https://cvfinal-microscope.netlify.app> 48 PASS, 0 FAIL, 0 SKIP ([acceptance-results-live.md](acceptance-results-live.md)) — one check per Step 13 bullet of sections A, C, D and per masterclass slide S1–S10, run twice on a clean tree; the SKIP is A1-live (the deployed Netlify site), which runs after the owner's import with `BASE=<site> node tests/acceptance.browser.mjs` ([acceptance-results.md](acceptance-results.md); [test-results.md](test-results.md) §F)

**13.7 Not tested.** The live Netlify site; external links (section 18); real microscopy; Firefox and Safari; dark mode and reduced motion (the test results list these as gaps); storage eviction under real quota pressure; export above about 400 MiB (K6) ([test results](test-results.md), section 9; [known issues](known-issues.md)).

---

## 14. Results and discussion

**14.1 What the segmentation results show.** On synthetic images with exact masks, the default configuration (Otsu with distance-transform watershed) counts objects well. Its object F1 is 0.985, and its count error averages −0.7 per image. The method does not separate every touching pair. Its weakest condition is touching nuclei, and it under-separates there by 4.0 merges per image on average. The adaptive Gaussian with watershed is the only configuration that separates all touching nuclei in these images, with object F1 1.000 on touching and touching-mild. On very noisy images the adaptive methods over-segment, with 106 to 111 extra objects, so the same method has a trade-off that the report records (validation report, section 4). Otsu ranks first on 10 of 13 conditions by object F1 and then DSB, which is why it is the default ([validation report](validation-report.md), sections 3 and 4). The default is a reasoned choice from these data, not a claim that it is best for real cells.

**14.2 Why thresholds are fragile.** A fixed global threshold fails in two ways: it gives zero object F1 on inverted brightfield after the top-hat (K14), and it loses objects under uneven illumination. The top-hat amplitudes fall below the absolute threshold of 100 [H for the mechanism]. This is why the project prefers Otsu or adaptive thresholds and treats global configurations as manual choices ([known issues](known-issues.md), K14).

**14.3 What edges can and cannot do.** On isolated synthetic nuclei, the default Canny settings produced a closed outline for each of the 40 baseline and 90 dense nuclei, with boundary F2 of at least 0.99. On touching nuclei, only 16 closed regions were found for 40 nuclei, and only 65 % of the shared borders had an edge within 2 pixels. Where two nuclei touch without a dark gap, there is no intensity edge to find ([edge science](edge-lab-science.md), section 2.2). This is why the segmentation methods do not use Canny, and why the Edge Lab presents edges as clues to be questioned (section 2.4 of the same file).

**14.4 Morphometry.** Shape values are pixel-based unless a calibration is entered. Shape descriptors have grid biases, most severe for small objects, and border-touching objects are truncated. The project keeps border exclusion opt-in so that dropped objects are not hidden by default (D20; L6; L7).

**14.5 Statistics.** The statistics are designed to treat biological replicates as the unit. With the small numbers typical of a pilot study, any comparison is exploratory and the power is low (L17). The app shows this, but a user with two replicates per group should not expect a stable p-value.

**14.6 Engineering.** Memory is bounded: the worst accepted configuration peaks below the 1024 MiB Wasm maximum, and an adversarial image can exceed the estimate but remains below the ceiling (K16). Startup and copy costs are measured and small on this machine. Concurrency was tested with the watchdog, cancel and restart, and no unsettled or double-settled promise was seen in the probes ([test results](test-results.md), section 5).

**14.7 What these results do not show.** They do not estimate accuracy on real microscopy, which is unknown (L8). They do not show that the default works on any particular tissue, stain or microscope. They say nothing about biology or disease. The synthetic validation tells us how the algorithms behave in the simulator's world and where they fail there (validation report, "Limitations").

**14.8 Comparison with literature.** This report does not compare its synthetic scores with published real-data benchmark scores. The data, the metrics and the matching rules differ, and the project cites no published numbers for direct comparison [U]. The synthetic scores are high partly because the simulator is easy (validation report, section 3, "baseline ceiling"). The literature reports that deep models generalise better across modalities (Caicedo et al. 2019 [16]; Caicedo et al. 2019 [17]). The project has not measured a deep model, so it cannot say whether this holds for the app [U].

---

## 15. Limitations

The full, sourced list is [limitations.md](limitations.md), with items L1 to L33. Items L27 to L33 cover the Edge Lab, the experiments store and offline use, and were added in the doc-fix pass. The app shows the same points in its Learn > Limitations page. The items are:

* **Image data.** L1 analysis is 8-bit only. L2 polarity must be set correctly. L3 quality heuristics are weak on a single image.
* **Measurements.** L4 pixel units unless calibrated. L5 morphology is not biology. L6 shape measurements have grid biases. L7 minimum-area filtering deletes fragments.
* **Segmentation and separation.** L8 validation is synthetic only. L9 small sample and one-factor design. L10 the test seeds have been seen. L11 touching nuclei are the weakest case. L12 fixed thresholds are fragile. L13 background correction has limits. L14 no machine-learning model is included.
* **Statistics.** L15 statistics exclude segmentation uncertainty. L16 cells are not replicates. L17 power is low and results are exploratory.
* **Storage, memory and browser.** L18 browser storage can be cleared. L19 export and import are size-limited. L20 large images are downsampled and memory is capped. L21 only Chromium has been tested. L22 results may differ across platforms.
* **Scope and interface.** L23 there is no annotation canvas. L24 only single two-dimensional images are analysed. L25 the app is not a diagnostic tool and is not validated for clinical use.
* **Privacy.** L26 exports can contain metadata.

Open or partly resolved items in [known-issues.md](known-issues.md) that a reader should know: K4 (IndexedDB verified only in Chromium, open), K5 (external links not checked, open), K6 (export limited to about 400 MiB, mitigated), K10 (illumination thresholds calibrated on synthetic shading only, open), K12 (no annotation canvas, scoped out), K14 (global thresholds fragile after the top-hat, documented), K16 (pre-flight can be exceeded by pathological images, documented), K17 (original-size Mats held during analysis, open future work), and K18 (unit suite can time out under CPU contention, open).

---

## 16. Future research directions

Each item below is a proposal. None is implemented. The labels say how strong the basis is.

| Direction | Why | Basis |
|---|---|---|
| Real-data validation on a public benchmark, for example BBBC039 with its exact masks (docs/23 step 6) | Synthetic results do not estimate real accuracy (L8) | [R]; dataset [15] (BBBC) and licence checks in [docs/18](18-research-ethics-and-limitations.md) |
| Evaluate a local deep model (StarDist or Cellpose) in the browser | Deep models generalise better across modalities; the project has no measured evidence for itself | [H]; [19] StarDist, [18] Cellpose; licence and runtime budget first (ML-evaluation criteria in docs/21) |
| Threaded and SIMD OpenCV.js build with cross-origin isolation | Could cut compute time | [H]; docs/25 question 3; requires COOP and COEP headers |
| Tiled processing with label stitching above 4096² | Lifts the memory ceiling | [H]; docs/25 question 4 |
| 16-bit input and intensity-preserving pipelines | Current analysis is 8-bit (L1) | [R]; docs/25 question 5 |
| Shading correction from an image set (BaSiC) | Better than single-image correction | [E] Peng et al. 2017 [34]; [H] for feasibility in the browser; docs/25 question 6 |
| Calibration from metadata (OME-TIFF, EXIF) | Units are pixels unless calibrated (L4) | [R]; docs/25 question 7 |
| In-app inter-annotator agreement | Bounds the attainable accuracy | [E] Coelho et al. 2009 [37]; docs/25 question 8 |
| Object-count cap for pathological images | Closes the residual memory gap (K16) | [R]; Iris review N6 and N7 ([performance report](performance-report.md), section 5.3) |
| Free original-size Mats after the resize | Lowers the pre-flight estimate for large images (K17) | [R]; known issue K17 |
| Streaming export above 400 MiB | Removes the size limit (K6) | [R]; known issue K6 |
| In-app annotation canvas | Allows reference masks to be drawn in the app (K12) | [R]; known issue K12 |
| Time-lapse tracking | Needs a different validation (cell tracking metrics) | [E] Maška et al. 2023 [21b]; Ulman et al. 2017 [45]; docs/25 question 10 |
| Firefox and Safari testing of the IndexedDB and worker layers | Only Chromium has been tested (K4, L21) | [R] |

---

## 17. Ethical considerations

**Research and education only.** The app does not diagnose disease, is not validated for clinical use, and must not be used with identifiable patient data (L25; [docs/18](18-research-ethics-and-limitations.md), "Responsible ML"). Numbers describe image-processing results, not cells or patients (README).

**Image integrity.** Image manipulation is an ethical question in its own right (Cromey 2010 [30]; Rossner and Yamada 2004 [31]). The app stores originals unchanged with SHA-256 hashes. Every image in a comparison receives the same processing from a shared configuration. Display enhancements such as CLAHE are labelled as display or segmentation only and never feed intensity features ([docs/18](18-research-ethics-and-limitations.md), "Image-manipulation ethics").

**Privacy.** All data stays on the user's device, in IndexedDB. The app makes no analytics calls and no third-party requests. Exported packages can contain notes and metadata, so users are warned to check them before sharing (L26; README, "Privacy"). The repository's files contain no e-mail addresses and no secret-shaped strings, according to a scan recorded in [docs/17](17-netlify-deployment.md) ("What is public after deployment"). That scan covered the tracked files and the Git history at the time it ran, and it is not a guarantee for later commits [U].

**Data licences.** Synthetic images generated by the repository's own generator are bundled. The BBBC005, BBBC038 and BBBC039 sets are CC0 but were not bundled, because the build sandbox could not download them. Cell Tracking Challenge data cannot be redistributed for public scientific use without the organisers' permission. IDR data must be checked per study (licensing table in [docs/18](18-research-ethics-and-limitations.md); IDR platform [43]; BioImage Archive [44]).

**Reproducibility and FAIR.** Export packages record hashes, versions and parameters. They follow FAIR-inspired reuse (Wilkinson et al. 2016 [39]; [docs/12](12-reproducibility-and-provenance.md)).

**Authorship and oversight.** The software and documentation were produced by AI agents under the direction of a human owner. Every claim is labelled with its evidence, and every hand-off is recorded (section 19). The owner decides on release, licence and deployment. The repository has no root `LICENSE` file yet, and the owner must choose one [U].

**Personal data in Git metadata.** One commit carries a personal e-mail address in its Git author metadata. The repository is public, so the address is already visible there. Rewriting the history is a separate decision for the owner ([docs/17](17-netlify-deployment.md), "Items for the owner to decide").

---

## 18. References

The list below is generated from [docs/19-literature-review.md](19-literature-review.md), with each DOI copied exactly from that file. Numbers in square brackets in the text refer to these entries. The three official-documentation entries are copied from [docs/19b](19b-citation-verification-log.md). Bracketed numbers in the text match docs/19.

**Verification status.** [docs/19b](19b-citation-verification-log.md): 46 entries VERIFIED, 1 VERIFIED (partial) (entry 5), 5 CORRECTED (entries 7, 18, 43, 45, 46). The docs/19 entry for entry 7 now marks the initials "SR" as not confirmed in a source, matching docs/19b, so they are [U]. Entry 18 was published online in 2020 and appears in volume 18(1) in 2021; cite 2021 with the volume and issue.

**Links.** External links were not checked. The sandbox could not reach `doi.org` during this review (HTTP status 000 for three sample DOIs), so DOI resolution is not confirmed by Scribe. docs/19b records earlier checks through Crossref [K5 in [known-issues.md](known-issues.md) remains open].

**Official documentation ([D], from docs/19b)**

- [D12] OpenCV: Canny Edge Detector (tutorial). <https://docs.opencv.org/4.x/da/d5c/tutorial_canny_detector.html>
- [D13] MDN: Using Service Workers. <https://developer.mozilla.org/en-US/docs/Web/API/Service_Worker_API/Using_Service_Workers>
- [D14] MDN: Cache. <https://developer.mozilla.org/en-US/docs/Web/API/Cache>

**Literature ([E], from docs/19)**

- [1] Otsu N. A threshold selection method from gray-level histograms. IEEE Trans Syst Man Cybern. 1979;9(1):62–66. DOI: 10.1109/TSMC.1979.4310076 — <https://doi.org/10.1109/TSMC.1979.4310076>
- [11] Sauvola J, Pietikäinen M. Adaptive document image binarization. Pattern Recognition. 2000;33(2):225–236. DOI: 10.1016/S0031-3203(99)00055-2 — <https://doi.org/10.1016/S0031-3203(99)00055-2>
- [2] Vincent L, Soille P. Watersheds in digital spaces: an efficient algorithm based on immersion simulations. IEEE Trans Pattern Anal Mach Intell. 1991;13(6):583–598. DOI: 10.1109/34.87344 — <https://doi.org/10.1109/34.87344>
- [3] Meyer F. Topographic distance and watershed lines. Signal Processing. 1994;38(1):113–125. DOI: 10.1016/0165-1684(94)90060-4 — <https://doi.org/10.1016/0165-1684(94)90060-4>
- [4] Malpica N, de Solórzano CO, Vaquero JJ, et al. Applying watershed algorithms to the segmentation of clustered nuclei. Cytometry. 1997;28(4):289–297. DOI: 10.1002/(SICI)1097-0320(19970801)28:4<289::AID-CYTO3>3.0.CO;2-7 — <https://doi.org/10.1002/(SICI)1097-0320(19970801)28:4%3C289::AID-CYTO3%3E3.0.CO;2-7>
- [9] Suzuki S, Abe K. Topological structural analysis of digitized binary images by border following. Comput Vis Graph Image Process. 1985;30(1):32–46. DOI: 10.1016/0734-189X(85)90016-7 — <https://doi.org/10.1016/0734-189X(85)90016-7>
- [10] Borgefors G. Distance transformations in digital images. Comput Vis Graph Image Process. 1986;34(3):344–371. DOI: 10.1016/S0734-189X(86)80047-0 — <https://doi.org/10.1016/S0734-189X(86)80047-0>
- [12] Meijering E. Cell segmentation: 50 years down the road [Life Sciences]. IEEE Signal Process Mag. 2012;29(5):140–145. DOI: 10.1109/MSP.2012.2204190 — <https://doi.org/10.1109/MSP.2012.2204190>
- [5] Zuiderveld K. Contrast limited adaptive histogram equalization. In: Graphics Gems IV. Academic Press; 1994.  — <https://dl.acm.org/doi/10.5555/180895.180940>
- [6] Pizer SM, Amburn EP, Austin JD, et al. Adaptive histogram equalization and its variations. Comput Vis Graph Image Process. 1987;39(3):355–368. DOI: 10.1016/S0734-189X(87)80186-X — <https://doi.org/10.1016/S0734-189X(87)80186-X>
- [7] Sternberg SR [initials not confirmed in a source; see docs/19b entry 7]. Biomedical image processing. Computer (IEEE). 1983;16(1):22–34. DOI: 10.1109/MC.1983.1654163 — <https://doi.org/10.1109/MC.1983.1654163>
- [8] Tomasi C, Manduchi R. Bilateral filtering for gray and color images. In: Sixth International Conference on Computer Vision (ICCV). 1998:839–846. DOI: 10.1109/ICCV.1998.710815 — <https://doi.org/10.1109/ICCV.1998.710815>
- [34] Peng T, Thorn K, Schroeder T, et al. A BaSiC tool for background and shading correction of optical microscopy images. Nat Commun. 2017;8:14836. DOI: 10.1038/ncomms14836 — <https://doi.org/10.1038/ncomms14836>
- [35] Smith K, Li Y, Piccinini F, et al. CIDRE: an illumination-correction method for optical microscopy. Nat Methods. 2015;12(5):404–406. DOI: 10.1038/nmeth.3323 — <https://doi.org/10.1038/nmeth.3323>
- [51] Canny J. A computational approach to edge detection. IEEE Trans Pattern Anal Mach Intell. 1986;PAMI-8(6):679–698. DOI: 10.1109/TPAMI.1986.4767851 — <https://doi.org/10.1109/TPAMI.1986.4767851>
- [16] Caicedo JC, Goodman A, Karhohs KW, et al. Nucleus segmentation across imaging experiments: the 2018 Data Science Bowl. Nat Methods. 2019;16(12):1247–1253. DOI: 10.1038/s41592-019-0612-7 — <https://doi.org/10.1038/s41592-019-0612-7>
- [17] Caicedo JC, Roth J, Goodman A, et al. Evaluation of deep learning strategies for nucleus segmentation in fluorescence images. Cytometry A. 2019;95(9):952–965. DOI: 10.1002/cyto.a.23863 — <https://doi.org/10.1002/cyto.a.23863>
- [18] Stringer C, Wang T, Michaelos M, Pachitariu M. Cellpose: a generalist algorithm for cellular segmentation. Nat Methods. 2021;18(1):100–106. DOI: 10.1038/s41592-020-01018-x — <https://doi.org/10.1038/s41592-020-01018-x>
- [19] Schmidt U, Weigert M, Broaddus C, Myers G. Cell detection with star-convex polygons. In: Medical Image Computing and Computer Assisted Intervention – MICCAI 2018. Springer; 2018:265–273. DOI: 10.1007/978-3-030-00934-2_30 — <https://doi.org/10.1007/978-3-030-00934-2_30>
- [20] Ronneberger O, Fischer P, Brox T. U-Net: convolutional networks for biomedical image segmentation. In: MICCAI 2015. Springer; 2015:234–241. DOI: 10.1007/978-3-319-24574-4_28 — <https://doi.org/10.1007/978-3-319-24574-4_28>
- [49] Hollandi R, Szkalisity A, Toth T, et al. nucleAIzer: a parameter-free deep learning framework for nucleus segmentation using image style transfer. Cell Syst. 2020;10(5):453–458.e6. DOI: 10.1016/j.cels.2020.04.003 — <https://doi.org/10.1016/j.cels.2020.04.003>
- [38] Kumar N, Verma R, Sharma S, et al. A dataset and a technique for generalized nuclear segmentation for computational pathology. IEEE Trans Med Imaging. 2017;36(7):1550–1560. DOI: 10.1109/TMI.2017.2677499 — <https://doi.org/10.1109/TMI.2017.2677499>
- [21a] Maška M, Ulman V, Svoboda D, et al. A benchmark for comparison of cell tracking algorithms. Bioinformatics. 2014;30(11):1609–1617. DOI: 10.1093/bioinformatics/btu080 — <https://doi.org/10.1093/bioinformatics/btu080>
- [21b] Maška M, Ulman V, Delgado-Rodriguez P, et al. The Cell Tracking Challenge: 10 years of objective benchmarking. Nat Methods. 2023;20(7):1010–1020. DOI: 10.1038/s41592-023-01879-y — <https://doi.org/10.1038/s41592-023-01879-y>
- [45] Ulman V, Maška M, Magnusson KEG, et al. An objective comparison of cell-tracking algorithms. Nat Methods. 2017;14(12):1141–1152. DOI: 10.1038/nmeth.4473 — <https://doi.org/10.1038/nmeth.4473>
- [22] Maier-Hein L, Reinke A, Godau P, et al. Metrics reloaded: recommendations for image analysis validation. Nat Methods. 2024;21(2):195–212. DOI: 10.1038/s41592-023-02151-z — <https://doi.org/10.1038/s41592-023-02151-z>
- [23] Dice LR. Measures of the amount of ecologic association between species. Ecology. 1945;26(3):297–302. DOI: 10.2307/1932409 — <https://doi.org/10.2307/1932409>
- [50] Jaccard P. The distribution of the flora in the alpine zone. New Phytol. 1912;11(2):37–50. DOI: 10.1111/j.1469-8137.1912.tb05611.x — <https://doi.org/10.1111/j.1469-8137.1912.tb05611.x>
- [37] Coelho LP, Shariff A, Murphy RF. Nuclear segmentation in microscope cell images: a hand-segmented dataset and comparison of algorithms. In: 2009 IEEE Int Symp Biomedical Imaging (ISBI). 2009:518–521. DOI: 10.1109/ISBI.2009.5193098 — <https://doi.org/10.1109/ISBI.2009.5193098>
- [36] Lehmussola A, Ruusuvuori P, Selinummi J, Huttunen H, Yli-Harja O. Computational framework for simulating fluorescence microscope images with cell populations. IEEE Trans Med Imaging. 2007;26(7):1010–1016. DOI: 10.1109/TMI.2007.896925 — <https://doi.org/10.1109/TMI.2007.896925>
- [15] Ljosa V, Sokolnicki KL, Carpenter AE. Annotated high-throughput microscopy image sets for validation. Nat Methods. 2012;9(7):637. DOI: 10.1038/nmeth.2083 — <https://doi.org/10.1038/nmeth.2083>
- [24] Lazic SE. The problem of pseudoreplication in neuroscientific studies: is it affecting your analysis? BMC Neurosci. 2010;11:5. DOI: 10.1186/1471-2202-11-5 — <https://doi.org/10.1186/1471-2202-11-5>
- [25] Lord SJ, Velle KB, Mullins RD, Fritz-Laylin LK. SuperPlots: communicating reproducibility and variability in cell biology. J Cell Biol. 2020;219(6):e202001064. DOI: 10.1083/jcb.202001064 — <https://doi.org/10.1083/jcb.202001064>
- [26] Cumming G, Fidler F, Vaux DL. Error bars in experimental biology. J Cell Biol. 2007;177(1):7–11. DOI: 10.1083/jcb.200611141 — <https://doi.org/10.1083/jcb.200611141>
- [27] Waters JC. Accuracy and precision in quantitative fluorescence microscopy. J Cell Biol. 2009;185(7):1135–1148. DOI: 10.1083/jcb.200903097 — <https://doi.org/10.1083/jcb.200903097>
- [28] Jost AP-T, Waters JC. Designing a rigorous microscopy experiment: validating methods and avoiding bias. J Cell Biol. 2019;218(5):1452–1466. DOI: 10.1083/jcb.201812109 — <https://doi.org/10.1083/jcb.201812109>
- [29] North AJ. Seeing is believing? A beginners' guide to practical pitfalls in image acquisition. J Cell Biol. 2006;172(1):9–18. DOI: 10.1083/jcb.200507103 — <https://doi.org/10.1083/jcb.200507103>
- [30] Cromey DW. Avoiding twisted pixels: ethical guidelines for the appropriate use and manipulation of scientific digital images. Sci Eng Ethics. 2010;16(4):639–667. DOI: 10.1007/s11948-010-9201-y — <https://doi.org/10.1007/s11948-010-9201-y>
- [31] Rossner M, Yamada KM. What's in a picture? The temptation of image manipulation. J Cell Biol. 2004;166(1):11–15. DOI: 10.1083/jcb.200406019 — <https://doi.org/10.1083/jcb.200406019>
- [39] Wilkinson MD, Dumontier M, Aalbersberg IJ, et al. The FAIR Guiding Principles for scientific data management and stewardship. Sci Data. 2016;3:160018. DOI: 10.1038/sdata.2016.18 — <https://doi.org/10.1038/sdata.2016.18>
- [43] Williams E, Moore J, Li SW, et al. Image Data Resource: a bioimage data integration and publication platform. Nat Methods. 2017;14(8):775–781. DOI: 10.1038/nmeth.4326 — <https://doi.org/10.1038/nmeth.4326>
- [44] Hartley M, Kleywegt GJ, Patwardhan A, et al. The BioImage Archive – building a home for life-sciences microscopy data. J Mol Biol. 2022;434(11):167505. DOI: 10.1016/j.jmb.2022.167505 — <https://doi.org/10.1016/j.jmb.2022.167505>
- [46] Linkert M, Rueden CT, Allan C, et al. Metadata matters: access to image data in the real world. J Cell Biol. 2010;189(5):777–782. DOI: 10.1083/jcb.201004104 — <https://doi.org/10.1083/jcb.201004104>
- [13] Carpenter AE, Jones TR, Lamprecht MR, et al. CellProfiler: image analysis software for identifying and quantifying cell phenotypes. Genome Biol. 2006;7(10):R100. DOI: 10.1186/gb-2006-7-10-r100 — <https://doi.org/10.1186/gb-2006-7-10-r100>
- [14] Schindelin J, Arganda-Carreras I, Frise E, et al. Fiji: an open-source platform for biological-image analysis. Nat Methods. 2012;9(7):676–682. DOI: 10.1038/nmeth.2019 — <https://doi.org/10.1038/nmeth.2019>
- [48] Bankhead P, Loughrey MB, Fernández JA, et al. QuPath: open source software for digital pathology image analysis. Sci Rep. 2017;7:16878. DOI: 10.1038/s41598-017-17204-5 — <https://doi.org/10.1038/s41598-017-17204-5>
- [42] Hu MK. Visual pattern recognition by moment invariants. IRE Trans Inf Theory. 1962;8(2):179–187. DOI: 10.1109/TIT.1962.1057692 — <https://doi.org/10.1109/TIT.1962.1057692>
- [32] Pertuz S, Puig D, Garcia MA. Analysis of focus measure operators for shape-from-focus. Pattern Recognition. 2013;46(5):1415–1432. DOI: 10.1016/j.patcog.2012.11.011 — <https://doi.org/10.1016/j.patcog.2012.11.011>
- [33] Pech-Pacheco JL, Cristóbal G, Chamorro-Martínez J, Fernández-Valdivia J. Diatom autofocusing in brightfield microscopy: a comparative study. In: Proc 15th Int Conf Pattern Recognition (ICPR-2000). 2000;3:314–317. DOI: 10.1109/ICPR.2000.903548 — <https://doi.org/10.1109/ICPR.2000.903548>
- [40] Haas A, Rossberg A, Schuff DL, et al. Bringing the web up to speed with WebAssembly. In: Proc 38th ACM SIGPLAN Conf Programming Language Design and Implementation (PLDI). 2017:185–200. DOI: 10.1145/3062341.3062363 — <https://doi.org/10.1145/3062341.3062363>
- [41] Jangda A, Powers B, Berger ED, Guha A. Not so fast: analyzing the performance of WebAssembly vs. native code. In: 2019 USENIX Annual Technical Conference (USENIX ATC 19). USENIX Association; 2019:107–120.  — <https://www.usenix.org/conference/atc19/presentation/jangda>
- [47] Gonzalez RC, Woods RE. Digital Image Processing. 4th ed. Pearson; 2018. ISBN 978-0-13-335672-4.  — <https://www.pearson.com/en-us/subject-catalog/p/Gonzalez-Digital-Image-Processing-4th-Edition/P200000003224>

---

## 19. Agent collaboration and handoffs

**19.1 The team.** Sixteen project subagents are defined in `.claude/agents/`, with 24 shared skills in `.claude/skills/`. Each has a knowledge folder in `knowledge/<agent>/`. The roster is in [docs/expert-roster.md](expert-roster.md). The user speaks only to the orchestrator.

| Agent (name) | Role |
|---|---|
| orchestrator (Atlas) | Plans, delegates, routes hand-offs, accepts work |
| opencv-expert (Iris) | OpenCV.js pipeline and Mat lifecycle |
| wasm-expert (Forge) | Worker, client, memory, cancel and watchdog |
| indexeddb-expert (Ledger) | Archive, migrations, export and import |
| microscopy-segmentation-expert (Lumen) | Preprocessing and segmentation science |
| morphology-expert (Euler) | Morphology and morphometry |
| validation-expert (Verity) | Ground truth, metrics, validation report |
| statistics-expert (Quinn) | Replicate-aware statistics |
| ml-evaluation-expert (Nova) | Evaluates whether local ML is justified |
| frontend-engineer (Juno) | Single-page app and charts |
| ux-designer-apple-hig (Wren) | Flows, states and accessibility |
| ui-designer-apple-liquid-glass (Sable) | Visual system and colour tokens |
| qa-engineer (Probe) | Tests, Playwright, performance and leaks |
| docs-writer (Scribe) | Documentation and in-app pages |
| netlify-deploy (Harbor) | Deployment configuration and checks |
| meta-agent (Kestrel) | Agent definitions, knowledge quality and audit |

**19.2 Process and reviews.** Every hand-off passes through Atlas and is recorded in [handoff-log.md](handoff-log.md). Reviews are independent and follow [responsibility-matrix.md](responsibility-matrix.md). Several reviews found blocking problems, and each was fixed and re-checked before acceptance. Examples: a PNG decoder that silently mis-decoded 16-bit and palette masks (HO 30, fixed in HO 41); stale typed-array views after Wasm heap growth that gave a count of 0 on the first large run (HO 34, fixed in HO 43, K7); a worker that reported ready after an out-of-memory error (HO 47, fixed in HO 55, D15); a polarity bug that inverted bright-on-dark images (HO 61, fixed in HO 67, K13); and a control that scrolled sideways at 320 pixels (HO 58, fixed in HO 63). The independent reviews of this step are in [docs/reviews/](reviews/): the deployment configuration (accepted with seven non-blocking items), the pre-flight formulas (accepted, with wording corrections) and the validation statistics (accepted with changes).

**19.3 The masterclass rework after the owner's review.** The owner supplied the masterclass slides and asked that every slide be matched, because partial alignment does not count (HO 106; [masterclass slides](../docs/notes/masterclass-slides.md)). The Step 13 agents were paused and the rework began at row 107. The rework added the Edge Lab (D22), the `experiments` store (D23), an offline-first service worker (D24), startup and copy measurements, and the requirement that both sources govern (D25). The rework ran from HO 107 to HO 121, and HO 122 records publication of the revised guide as a private artifact. The rework commits begin at `da4458a` (the masterclass plan) and run to HEAD `88a604a` (`git log`).

**19.4 Honest notes on the process.** The following points are the ones a reader should know before trusting the history.

* **WIP snapshot commits mix agents' files.** At HEAD `88a604a`, 34 of 120 commits carry a "(WIP)" subject, such as "in-progress agent files snapshot (not yet accepted)". These snapshots were made to save work in progress when several agents shared one working tree. They contain files from more than one agent. For example, commit `3996919` contains changes to `js/db.js` and `tests/db.browser.mjs`, which fall in the v4 archive rework (HO 109), and commit `10db075` contains `js/ui/view-edges.js` and `tests/e2e/e2e.mjs`, which fall in the Edge Lab rework (HO 115). Row 73 records that Forge's worker-client and vision-worker edits were swept into snapshot `535a91a`, which was labelled "Probe retest". The commit messages and authorship therefore do not show which agent wrote which line. The handoff log is the attribution record.
* **Usage-limit stop.** Commit `146ec5d` ("Step 11 (WIP): Probe/Forge partial work saved at usage-limit stop") records a session that stopped at a usage limit with partial, unaccepted work. The handoff log records no other interruption. Other stops may have occurred without a record [U]. The masterclass rework paused the Step 13 agents at HO 106, but the reason is not recorded in the log beyond the rework itself.
* **Shared working tree.** During Step 11, Probe ran `git stash` and `git stash pop` in a shared tree. The pop succeeded, and no loss was seen in later diffs, but the operation could have interfered with other agents' uncommitted edits for a few seconds ([test results](test-results.md), section 8).
* **Concurrent edits during review.** The pre-flight review by Iris ran while other agents edited `docs/22` and moved the vendored path (D19). The review states the line numbers it used ([Iris review](reviews/iris-preflight-formulas.md), header).
* **Flaky test under load.** One unit group ran for 322 s and failed while other agents ran browser suites at the same time. Clean reruns passed in about 23 s (138 of 138). This is K18, and it is still open.
* **Missing row.** Row 116 was absent from the handoff log. The coordinator has recorded it retroactively: it is the step-thumbnail contract, delivered in rows 118 and 119.
* **Stale statements found while writing this report.** None of these were edited here. They are for Atlas or the owners:
  * Fixed in the doc-fix pass: README (IndexedDB v4, pipeline 1.2.0, D1 to D25, K1 to K18, the Edge Lab, offline and compute-panel modules, the new test commands, and a release-label section); docs/00 (52 publications, IndexedDB v4); docs/17 decisions table (the service-worker row now records D24); docs/19 entry 7 (initials marked unconfirmed, as in docs/19b); docs/22 (a version note on the OpenCV 4.13.0 pages and the 4.12.0 measurement in `tests/edges.test.mjs`); the performance report's timeOrigin citation (now marked [U]); docs/troubleshooting.md v3 references (it is in the precache, so `check-sw --fix` must be re-run).
  * Still open, outside this report's remit: `js/ui/pages.js` says "51 publications" in two places (lines 152 and 161), while `tests/pages.test.mjs` asserts 52. The app code was not edited. `docs/validation-report.md` (Verity) still has the 1.1.0 title and does not mention the identical 1.2.0 results. `docs/test-results.md` (Probe) is a Step 11 snapshot. `sw.js` has `RELEASE` 1.1.0 while the pipeline is 1.2.0; the labels are now explained in README and section 20.
  * Known issues added for the unsourced statements: K19 (the assumption text of Welch, Mann–Whitney and Holm, and the triangle threshold, are not in docs/19) and K20 (the faint Canny thumbnail reported by the coordinator, not reproduced).
* **Earlier audit.** Kestrel's audit at Step 11 ([audit report](audit-report.md)) recorded that matrix reviews were missing for 13 of 16 deliverables, that a final report was missing (H3, which this document addresses), and that 95 numbers were spot-checked with 2 mismatches. It found zero fabricated DOIs (HO 77). The current audit is Kestrel's independent audit first found 12 non-PASS items (one, N1, was Kestrel's own miscount and was retracted); after remediation (handoff rows 125–141) the re-audit judges all ten masterclass slides PASS and N2–N6, N10, N11 PASS; N7 (matrix reviews) was then closed by Forge's reviews (row 138) and their fixes (rows 139–141); N8 — that agents read their knowledge before answering — is instructed in all 16 agent files but cannot be proven from the repository; offline behaviour is proven on a local server, not on Netlify ([final-audit.md](final-audit.md), 'Re-audit').

---

## 20. Deployment instructions

**20.1 Status.** **Deployed by the owner.** Live site: <https://cvfinal-microscope.netlify.app> (deployed by the owner; verified by Atlas — headers 58/0/0, assets 73 PASS, acceptance 48/48 incl. A1-live and offline on the live origin, end-to-end 32/32; [live-verification.md](live-verification.md)). GitHub repository: https://github.com/powermath801722/CVFinalExam (default branch `main`). The work is on the session branch `claude/gracious-ritchie-gqj8mp`. Per CLAUDE.md, the final submission must be merged to `main` and every commit pushed to both the session branch and `main`. Scribe did not verify that the merge and push have been done [U].

**Version labels.** App release 1.1.0 is `RELEASE` in `sw.js`, `APP_VERSION` in `js/db.js` (written into export packages), and the footer in `index.html`. Pipeline 1.2.0 is `VERSION` in `js/vision/pipeline.js`. IndexedDB schema 4 is `DB_VERSION` in `js/db.js`. The three are separate. The release number is 1.1.0 because the app has not been released publicly, and `sw.js` says to bump it for every public release.

**20.2 Standing instruction.** CLAUDE.md says not to deploy to Netlify until everything is complete. The owner must be asked first whether anything needs to be addressed, and then offered an instruction-by-instruction compliance checklist before the repository is imported into Netlify. The checklist is in section 20.7.

**20.3 Import steps** (summarised from [docs/17-netlify-deployment.md](17-netlify-deployment.md), section "Import steps"; Netlify's labels are [U] until checked against the live screens).

1. In Netlify, choose **Add new site**, then **Import an existing project**.
2. Choose GitHub and authorise Netlify for the repository `powermath801722/CVFinalExam` only.
3. Set the branch to deploy to `main`.
4. Leave the **build command** and the **base directory** empty. Set the **publish directory** to `.` (a single dot). `netlify.toml` already says `publish = "."`.
5. Add no environment variables. The project has no API keys and no secrets.
6. Deploy. Netlify reads the headers from `netlify.toml`.
7. Do not add a custom domain or rename the site until the verification below passes on the `.netlify.app` address.

Do not use drag-and-drop of the folder, because a folder upload is not tied to a commit, and rollback would not point at a known source state (docs/17).

**20.4 Post-deploy verification** (docs/17, section "Post-deploy verification"). Set `SITE` to the origin only.

```
node tools/check-headers.mjs --base "$SITE"
node tools/check-assets.mjs --base "$SITE"
BASE="$SITE" node tests/e2e/e2e.mjs
node tools/check-sw.mjs        # local digest check, run last before deploy
```

Then check the headers per path by hand with `curl -sI`, and run the browser checks in Chromium with DevTools open, as docs/17 describes. The check that Netlify compresses the 10.9 MB OpenCV.js file is [U] until it is run on the live site (docs/17, "Decisions", Compression).

**20.5 Rollback and previews.** Netlify deploy previews are created for each pull request. Rollback is "publish a previous deploy" in the Netlify interface (docs/17, sections "Deploy previews" and "Rollback"). Both are described in docs/17 from Netlify documentation that could not be re-read in this session [U], and neither has been exercised on this project.

**20.6 Owner decisions still open** (docs/17, "What is public after deployment"). The publish scope accepts every tracked file, because the repository is already public. Also open: one tracked `.pyc` file, 26 tracked files with absolute local paths (mostly in `tests/adversarial/`), the personal e-mail in Git metadata, and the missing `LICENSE` file ([README](../README.md), "Licences").

**20.7 Final submission checklist.** The four categories follow the assignment (section H). Each row names the evidence, so a reviewer can check it.

*Fully implemented and tested (Chromium)*

* Project and image import; originals kept unchanged with SHA-256 ([db.browser](test-results.md), 28 passed; [architecture](architecture.md) section 4).
* Image preprocessing with known inputs (`tests/vision.test.mjs`; [docs/04](04-preprocessing-and-enhancement.md)).
* Three or more segmentation approaches implemented and compared, ten configurations ([validation report](validation-report.md), section 1).
* Cellular morphometry (`tests/morphometry.test.mjs`; [docs/07](07-cellular-morphometry.md)).
* Results persist after refresh, and the mission reopens saved experiments (`tests/e2e/e2e.mjs` mission 2/4).
* Analysis configurations and provenance are saved (`tests/provenance.test.mjs`; [docs/12](12-reproducibility-and-provenance.md)).
* Export and restoration of project packages, with named import errors (`probe-db` in [test results](test-results.md), section 5).
* Reset and recovery, with export first on every destructive path (`tests/troubleshooting.browser.mjs`; HO 97, HO 102).
* Worker, responsive interface, cancel and restart (`tests/worker.browser.mjs`; [performance report](performance-report.md) sections 4 and 6).
* Blocked database upgrade handling (troubleshooting category 9; HO 114).
* Statistics documented and tested (`tests/stats.test.mjs`; [docs/10](10-statistics-and-quantitative-analysis.md)).
* Offline reopen with the service worker (`tests/offline.browser.mjs`, 10 of 10; HO 113).
* Edge Lab five-step pipeline with adjustable thresholds (`tests/edges.test.mjs`, `tests/edges.browser.mjs`; HO 119).
* The `experiments` store with createdAt index (`tests/db.browser.mjs`; HO 109).

*Implemented but not scientifically validated*

* Segmentation accuracy: measured only on synthetic images (section 10). Not validated on real annotated images.
* Quality warnings: thresholds calibrated on synthetic shading only (K10).
* Edge Lab defaults: measured on synthetic images only, and the photo defaults are a recommendation, not a measurement (edge science, section 1.5).
* Statistics: correct in implementation, but no biological result has been validated, and the power of a pilot study is low (L17).
* Morphometry: grid biases are documented (docs/22, section "Morphometry: measured grid biases"; L6), and their size on real cells is unknown.

*Partially implemented*

* Reference masks: they are imported as PNG, and there is no drawing canvas (K12, L23).
* Browsers: Chromium only (K4, L21).
* Export size: packages above about 400 MiB are refused with a named error (K6).
* Large images: capped at maxSide 4096 and refused by the memory pre-flight, with a residual gap for pathological content (K16).
* Input depth: 8-bit only (L1).
* Blur detection on a single image is unreliable and is only a project-relative rule (K1).
* Touching nuclei: merges remain the main failure (L11).

*Proposed future work*

* Real-data validation and a licensed, browser-tested local model, with ML acceptance criteria (D4; [docs/21](21-algorithm-comparison.md); section 16).
* Threaded and SIMD build with cross-origin isolation (docs/25 question 3).
* Tiled processing above 4096² (docs/25 question 4).
* Object-count cap and free original-size Mats (K16, K17).
* Streaming export (K6), annotation canvas (K12), time-lapse tracking (docs/25 question 10).

*Deployment and acceptance*

* Netlify site opened in Chromium from the live URL <https://cvfinal-microscope.netlify.app>: **done** (acceptance A1-live PASS).
* Post-deploy checks in section 20.4: **run** — headers 58/0/0, assets 73 PASS, acceptance 48/48, end-to-end 32/32 ([live-verification.md](live-verification.md)).
* Acceptance criteria by the Probe run: locally 47 PASS, 0 FAIL, 1 SKIP of 48 checks in Chromium 158 (the SKIP is the live-site check); against the deployed site <https://cvfinal-microscope.netlify.app> 48 PASS, 0 FAIL, 0 SKIP ([acceptance-results-live.md](acceptance-results-live.md)) — one check per Step 13 bullet of sections A, C, D and per masterclass slide S1–S10, run twice on a clean tree; the SKIP is A1-live (the deployed Netlify site), which runs after the owner's import with `BASE=<site> node tests/acceptance.browser.mjs` ([acceptance-results.md](acceptance-results.md); [test-results.md](test-results.md) §F).
* Independent audit by Kestrel: Kestrel's independent audit first found 12 non-PASS items (one, N1, was Kestrel's own miscount and was retracted); after remediation (handoff rows 125–141) the re-audit judges all ten masterclass slides PASS and N2–N6, N10, N11 PASS; N7 (matrix reviews) was then closed by Forge's reviews (row 138) and their fixes (rows 139–141); N8 — that agents read their knowledge before answering — is instructed in all 16 agent files but cannot be proven from the repository; offline behaviour is proven on a local server, not on Netlify ([final-audit.md](final-audit.md), 'Re-audit').
* Merge to `main` and push to both branches (CLAUDE.md): not verified.

**20.8 Repository contents** (assignment section G). The tree contains `docs/`, `.claude/agents/`, `.claude/skills/`, `knowledge/`, `samples/`, `tests/`, `benchmarks/`, the application files, `netlify.toml`, `CLAUDE.md`, `README.md`, validation and performance reports, and the handoff documentation. The final state is on `main` only after the owner's merge (section 20.1).

---

*End of report. Word count and link-check results are reported to Atlas, not in this file.*
