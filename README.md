# MicroScope Research Lab

MicroScope Research Lab is a browser-only research workbench for quantitative cellular image analysis. You import a
microscopy image, adjust preprocessing and segmentation, measure the cells it finds, check the result against a reference
mask, compare groups with replicate-aware statistics, and keep a reproducible record of each analysis.

**Research and education only. This is not a diagnostic device.** Do not use it to make clinical or medical decisions.
It makes no biological claims: a number from this tool describes an image-processing result, not a property of cells
or of a patient. Read [docs/limitations.md](docs/limitations.md) before you quote any number.

Credit: the original guide this project builds on is at <https://cvfinal-doc-scanner.netlify.app/guide/> (titled "Computer Vision Final Exam"). The project owner supplied this link with the project request; see [docs/19b](docs/19b-citation-verification-log.md).

---

## What it does and who it is for

**Who it is for.** A student or research assistant who counts stained nuclei in fluorescence microscope images by hand,
one image at a time. The app gives a first count, an outline of every object it found, and a shape table, all on the
device, so you can check each result against the image before you use it.

**What you do, step by step.**

1. Create a project and upload a PNG or JPEG image. No sign-in is needed. The original file is stored unchanged on your
   device with a SHA-256 hash.
2. Check the polarity. Say whether the nuclei are bright on a dark background or dark on a bright one. Bright-on-dark
   images need **Invert** before analysis.
3. Run **Analyze**. The app corrects uneven background, smooths noise, chooses an Otsu threshold, removes specks under
   20 pixels, and separates touching nuclei with a distance-transform watershed. It shows the outline of each object and
   the count.
4. Check the overlay and the quality warnings against the image. If you have a reference mask (a PNG), run **Validate**
   to get Dice and object F1.
5. Read the per-object measurements (area, perimeter, circularity, solidity, axes) and export the project package. The
   package can contain metadata, so check it before you share it.
6. Use **Quantify** to compare groups of biological replicates. Compare replicates, not individual cells.

**Where it runs.** Live app: <https://cvfinal-microscope.netlify.app>. Source code: <https://github.com/powermath801722/CVFinalExam>.
Your images never leave the device. Processing runs in your browser (OpenCV.js 4.12.0 in one Web Worker), results are stored
in IndexedDB on the same device, and the app makes no uploads, no analytics and no third-party requests.

**How it works page.** An in-app **How it works** page (`#/how-it-works`) is being added. It will list the techniques below,
the test scores and two failure cases. Until it is live, the numbers are in
[docs/validation-report.md](docs/validation-report.md) (synthetic test set; see its limitations section).
Headline result, default pipeline on the 39 synthetic test images ([measured, synthetic], from `samples/how-it-works/summary.json`):
object F1 0.985 ± 0.050, Dice 0.985, count error −0.74 ± 2.19 objects per image, exact count on 33 of 39 images. Two failure
cases: touching nuclei merge (touching_s11: 29 of 40 found, 7 merges), and dark-on-bright images analysed without Invert
(brightfield-like_s11: 0 of 40 matched; 40 of 40 with Invert).

**Research and education only.** This is not a diagnostic device, and the counts are image-processing results, not
biological measurements.

### Computer vision techniques and where they live

Course groups follow the technique menu in the CAI 2840 final assignment (group A: image fundamentals; group B: shapes and
geometry). All three techniques are classical methods running in OpenCV.js. The app uses no machine-learning model.

| Technique | Course group / lab | What it does here | File and function |
|---|---|---|---|
| Thresholding and masks (Otsu, global, triangle, adaptive) | A: Labs 01–02 | Picks a cut-off that splits nuclei from background into a binary mask, then opens the mask, fills holes and drops objects under 20 px. | `js/vision/pipeline.js`: `thresholdStage()` (`cv.threshold`, `cv.adaptiveThreshold`), `morphologyStage()` and `fillHoles()` (`cv.morphologyEx`, `cv.floodFill`) |
| Filtering and edge detection (top-hat background, Gaussian blur, Canny) | A: Lab 08 | Removes uneven background with an octagonal white top-hat and smooths with a Gaussian (σ = 1) before thresholding. Canny edges appear only in the Edge Lab; they do not feed the counts. | `js/vision/pipeline.js`: `preprocess()` and `tophatOctagon()` (`cv.GaussianBlur`, `cv.erode`, `cv.dilate`); `edgeDetect()` for the Edge Lab (`cv.Canny`) |
| Contours, counting and shape measurement | B: Lab 05 | Counts objects as connected components, separates touching nuclei with a distance-transform watershed, and measures each object's perimeter, circularity, solidity and axes. | `js/vision/pipeline.js`: `morphologyStage()` (`cv.connectedComponentsWithStats`), `watershedStage()` (`cv.distanceTransform`, marker flood), `measure()` and `contourShape()` (`cv.findContours`, `cv.arcLength`, `cv.convexHull`). `analyze()` runs them in order. |

Why not a deep-learning model: the classical route runs offline in the browser with no model download, and each step can be
read and changed. Deep models generalise better across imaging modalities, but they need a model, a runtime and a larger
validation burden (Caicedo et al. 2019, see [docs/19](docs/19-literature-review.md)).

---

## Status

Each feature is labelled with one word, following [docs/01 status words](knowledge/docs-writer/docs/01-writing-for-scientific-software.md):
**Implemented** (code exists), **Tested** (automated tests cover it), **Validated (synthetic)** (accuracy measured
against exact synthetic masks). No feature is validated on real annotated microscopy images yet.

## Features by module

The app has the working modules below, plus the Learn pages and the Resources page. Routes are listed in
[docs/architecture.md](docs/architecture.md) section 6.

| Module | What it does | Status | Scope and honest limits |
|---|---|---|---|
| **Projects and import** (`js/ui/view-project.js`, `view-projects.js`) | Creates projects, imports PNG/JPEG images and the bundled synthetic samples, stores the original file unchanged with a SHA-256 hash. | Implemented; Tested (`tests/db.browser.mjs`) | 8-bit analysis only (see limitations). Originals are never overwritten. |
| **Analyze** (`js/ui/view-analyze.js`) | Runs the pipeline: channel choice, background correction, denoising, optional CLAHE, threshold, morphology clean-up, instance separation. Shows overlay, object table, QC panel and a Method Advisor suggestion. | Implemented; Tested (`tests/vision.test.mjs`); Validated (synthetic) for the 10 frozen configurations | Classical methods only; no machine-learning model (D4). Advisor output is a suggestion, not a decision. |
| **Compare** (`js/ui/view-compare.js`) | Runs the 10 frozen pipelines (5 threshold methods × connected components or watershed) on one image and shows overlays and metrics side by side. | Implemented; Validated (synthetic) | Comparing pipelines on one image is not a validation set. Synthetic results do not rank methods for real data. |
| **Morphometry** (`js/ui/view-morphometry.js`) | Per-object area, perimeter, equivalent diameter, circularity, axes, solidity, extent and intensity, in px or µm when calibrated. | Implemented; Tested (`tests/morphometry.test.mjs`) | Shape descriptors have grid biases, worst for small objects (see limitations). Units are pixels unless you enter a calibration. |
| **QC** (`js/ui/view-qc.js`, `js/ui/qc-panel.js`) | Whole-image quality checks: intensity, saturation, dynamic range, sharpness and noise estimates, and a non-uniform illumination warning. | Implemented; Tested (`tests/vision.test.mjs`); thresholds synthetic-only | Warnings are heuristics. The illumination thresholds were calibrated on synthetic images only (K10). Blur detection is unreliable on a single image (K1). |
| **Quantify** (`js/ui/view-quant.js`, `js/stats.js`) | Replicate-aware summaries, histogram, SuperPlot, group comparison with Welch and Mann-Whitney tests, effect sizes, Holm correction and a confounding checklist. | Implemented; Tested (`tests/stats.test.mjs`) | Statistics use biological replicates, not cells. At least 2 biological replicates per group are needed for inference (D8). Results are exploratory. Segmentation uncertainty is not included. |
| **Validate** (`js/ui/view-validate.js`, `js/validation.js`) | Compares an analysis with a reference mask: Dice, IoU, object F1 at IoU > 0.5, DSB score, boundary F1, merges and splits. | Implemented; Tested (`tests/validation.test.mjs`); Validated (synthetic) | Reference masks are imported as PNG. There is no in-app drawing canvas (K12). One image is not a validation set. |
| **Archive** (`js/ui/view-archive.js`, `js/db.js`, `js/provenance.js`) | Lists the history, reproduces past analyses, exports and imports project packages (`.msrl.json`), verifies hashes, shows storage use and offers recovery actions. | Implemented; Tested (`tests/provenance.test.mjs`, `tests/db.browser.mjs`) | IndexedDB is evictable by the browser; export to keep data (see limitations). Chromium only in tests (K4). Export packages are size-limited (K6). |
| **Edge Lab** (`js/ui/view-edges.js`, `edgeDetect` in `js/vision/pipeline.js`) | The five-step Canny path (imread, cvtColor, GaussianBlur, Canny, imshow) with live thresholds, per-step thumbnails, saved experiments and a side-by-side compare. | Implemented; Tested (`tests/edges.test.mjs`, `tests/edges.browser.mjs`) | Edges are clues, not cell boundaries. Canny is not used by any segmentation or quality metric. Defaults are measured on synthetic images only (L27, L28). |
| **Compute panel** (`js/ui/compute-panel.js`, "How this page computes" in the Edge Lab) | Shows which parts run in JavaScript, WebAssembly and IndexedDB, and the startup, copy and per-step times measured on this device. | Implemented; the Edge Lab scenarios are in `tests/e2e/e2e.mjs` | The numbers describe this device only. Missing values read "n/a". |
| **Offline and updates** (`js/ui/offline.js`, `sw.js`, `js/sw-register.js`) | Caches the app, the worker and OpenCV.js for offline use; shows an offline pill and an "Update available" banner; Archive reports offline readiness. | Implemented; Tested (`tests/offline.browser.mjs`) | Needs one online visit first; only precached files work offline (L31, L32). Tested on a local server in Chromium only (L33). |

Learn pages (`#/learn/...`) explain the method, its limits and the evidence. The Resources page (`#/resources`) lists
links to the references and standards the project uses.

## Architecture

- **OpenCV.js 4.12.0** is vendored at `vendor/opencv-4.12.0/opencv.js` (single-threaded, WebAssembly embedded). It runs in **one
  Web Worker** (`workers/vision.worker.js`). Requests are serial, with a watchdog, cancel by terminate and respawn, and
  pre-flight size checks. See [docs/architecture.md](docs/architecture.md) sections 1–3 and decisions D1, D2, D15.
- The image-processing pipeline is pure JavaScript and OpenCV calls in `js/vision/pipeline.js` (pipeline version 1.2.0; see [Version labels](#version-labels)). The
  same file is used by the worker and by the Node tests and benchmarks.
- **IndexedDB** database `microscope-lab`, schema version **4** (`js/db.js`; v4 adds the `experiments` store used by the Edge Lab). Originals are stored immutably with SHA-256.
  Label masks use a 24-bit PNG encoding (`js/labels.js`).
- **Static Netlify site.** No build step, no server, no backend, no analytics, no third-party requests, no API keys.
  The page's Content Security Policy is strict (`script-src 'self'`). The worker's response allows `'unsafe-eval'`
  because the OpenCV.js Embind glue needs it (D2). The worker never evaluates user input.
- Every `cv.Mat` is deleted in a `finally` block. Statistics are replicate-aware.

## Version labels

Three version numbers appear in the project. They are separate.

- **App release 1.1.0**: `RELEASE` in `sw.js`, `APP_VERSION` in `js/db.js` (written into export packages as `appVersion`), and the footer in `index.html`. The release number is still 1.1.0 because the app has not been released publicly; `sw.js` says to bump it for every public release.
- **Pipeline 1.2.0**: `VERSION` in `js/vision/pipeline.js`. It labels the analysis algorithm and is stored with each result. Version 1.2.0 added the Edge Lab `edgeDetect`; the segmentation and quality outputs are unchanged from 1.1.0.
- **IndexedDB schema 4**: `DB_VERSION` in `js/db.js`. It is the database layout, separate from both of the above.

## Quick start (run locally)

The app is plain ES modules. It needs no `npm install` and no build step.

```bash
cd CVFinalExam
node tools/serve.mjs          # default: http://127.0.0.1:8080/ (use --port 0 for a free port)
```

Open the printed URL in **Chromium** (the only browser the project tests). The server applies the same HTTP headers as
`netlify.toml`, so local behaviour matches the deployed site. Node 22 is the version the project's tests were run with;
other Node versions are untested [U].

To try the app, open **Projects**, create a project, then use the import action to add the bundled synthetic samples.

## Bundled synthetic samples

`samples/synthetic/` contains **10 SYNTHETIC images** (512 × 512 px, 8-bit grey, seed 1), each with exact instance
ground truth. The images are computer-generated "nuclei", not photographs of cells. Conditions: baseline, dense, sparse,
noisy, very-noisy, uneven-illumination, touching, blurred, brightfield-like (dark nuclei on a bright background, to be
inverted) and jpeg-artifact. See [samples/README.md](samples/README.md) and `samples/MANIFEST.json` (licence
"MIT (generated)", generator `tests/fixtures/generate.py`, a simplified SIMCEP-style simulator; Lehmussola 2007
[E] <https://doi.org/10.1109/TMI.2007.896925>, see [docs/19](docs/19-literature-review.md) entry 36).

## Running the tests and checks

Run these from the repository root. For this README, only `node --test tests/pages.test.mjs` was re-run (12/12 pass);
the other commands are documented here, not re-run, so their results are not claimed.

| Command | What it checks | Requirements |
|---|---|---|
| `node tests/run.mjs` | Unit tests (`node --test tests/*.test.mjs`), IndexedDB and PNG labels in Chromium, worker and OpenCV.js in Chromium. Prints a PASS/FAIL summary. | Node 22; the `playwright` npm package with Chromium. The repo has no `package.json`, so install it yourself [U exact steps]. |
| `node tests/run.mjs --e2e` | The above plus the end-to-end suite `tests/e2e/e2e.mjs` (Playwright, served by `tools/serve.mjs`). | As above. |
| `node --test tests/pages.test.mjs` | In-app pages: every Learn page and the Resources links render. | Node 22 only. |
| `node tests/edges.browser.mjs` | Edge Lab in Chromium: the five-step path on an OffscreenCanvas, Mat accounting and the fallbacks. | Playwright and Chromium, as for the other browser tests. |
| `node tests/offline.browser.mjs` | Offline first visit, offline reload, the update banner, and that no request reaches the server while offline. | Playwright and Chromium. |
| `node tests/troubleshooting.browser.mjs` | Browser checks for the failure categories and recovery actions in `docs/troubleshooting.md` (`--only N` runs one category). | Playwright and Chromium. |
| `node tools/check-sw.mjs` | The service-worker precache digest matches the precached files, and `/sw.js` is `must-revalidate`. Run it after any edit to a precached file; `--fix` rewrites the digest. | Node 22. |
| `node benchmarks/run-validation.mjs` | Reproduces the synthetic validation (test split, seeds 11–13, 39 images). About 90 s. Writes the file named by `--out`. The committed results are `benchmarks/results/validation-1.1.0.json` and `validation-1.2.0.json`, which differ only in version fields. | Needs the data first: `python3 tests/fixtures/generate.py --validation` (python3, numpy, opencv-python; versions in the manifest). |
| `node benchmarks/bench.mjs` | Node timing and memory benchmark of the pipeline. Writes `benchmarks/results/node-bench.json`. | Node 22. |
| `node tools/contrast-check.mjs` | WCAG 2.2 contrast gate for the colour tokens in `css/app.css`. Exit code 1 on failure. | Node 22. |
| `node tools/check-headers.mjs` | Checks that the headers produced by `netlify.toml` are as designed. | Node 22. |
| `python3 knowledge/docs-writer/examples/02_check_links.py` | Relative links and anchors in `docs/*.md`. External links are not checked. | python3 standard library. |

Recorded results: `node tests/run.mjs --e2e` passed in the Step 11 test run on 2026-12-04 (docs/test-results.md) (unit 138/138, IndexedDB 28/28,
worker 30/30, E2E 18/18; [docs/audit-report.md](docs/audit-report.md) §2). This README did not re-run it.

## Validation: headline numbers

All numbers below are **[measured, synthetic]**. They come from the frozen test split of pipeline 1.1.0 (pipeline 1.2.0 gives identical results) on the synthetic
images, not from real microscopy. Full method, tables and limitations are in
[docs/validation-report.md](docs/validation-report.md).

- Default pipeline (Otsu threshold + distance-transform watershed), all 39 test images: object F1 **0.985 ± 0.050**
  (95% bootstrap CI 0.967 to 0.998); DSB score 0.937 ± 0.112; pixel Dice 0.985 ± 0.010.
- Touching nuclei (the hardest condition): object F1 **0.864 ± 0.132**; merges occur (under-separation is the main failure).
- Pixel Dice does not rank the counting methods: on the touching condition, two methods share Dice 0.987 but object F1 0.413
  vs 0.864 (same report, section 3).
- Only 3 seeds per condition (n = 3), and the test seeds were seen during the failure analysis. These numbers
  describe the synthetic images only; they are not an estimate of accuracy on real microscopy.

## Scientific limitations (summary)

The full, sourced list is in **[docs/limitations.md](docs/limitations.md)**. The same points appear in the app under
Learn > Limitations (`#/learn/limitations`). In short:

- 8-bit analysis only. Intensities above 255 are clipped.
- Synthetic validation only. Real-image accuracy is unknown until you validate against your own reference masks.
- Pixel units unless you enter a calibration (µm per pixel).
- Morphology is not biology. Counts are algorithm hypotheses.
- Shape measurements have grid biases, worst for small objects.
- Statistics exclude segmentation uncertainty and are exploratory; they need biological replicates.
- Browser storage (IndexedDB) can be cleared. Export your projects.
- Edges are clues, not cell boundaries. The Edge Lab defaults are tuned on synthetic images only (L27, L28).
- Saved Edge Lab experiments live only in this browser and add to export size (L30).
- Offline use needs one online visit first; only precached files work offline, and the checks ran in Chromium on a local server and on the live Netlify site (L31 to L33).

## Privacy

All data stays in your browser. Images, masks, measurements and the archive are stored in IndexedDB on your device. The
app makes no analytics calls and no third-party requests. Exported `.msrl.json` packages contain the original images,
masks, parameters, hashes and metadata (including any notes you entered). Check a package before you share it.

## Repository layout

```
index.html                 single-page app shell
sw.js                      service worker: precache and cache-first offline use (`tools/check-sw.mjs`)
css/app.css                design tokens (light/dark), components
js/app.js, js/router.js    bootstrap, hash router, status pill
js/ui/*.js                 views (view-*.js), charts, dialogs, pages.js (Learn and Resources content)
js/vision/pipeline.js      image-processing pipeline (OpenCV.js; shared with Node tests)
workers/vision.worker.js   the one Web Worker that runs OpenCV.js
js/worker-client.js        promise-based client for the worker
js/db.js, labels.js, provenance.js   IndexedDB archive, label PNG codec, canonical JSON and hashes
js/stats.js, validation.js, advisor.js  pure statistics, validation metrics, Method Advisor
vendor/opencv-4.12.0/             OpenCV.js 4.12.0 and its Apache-2.0 LICENSE
samples/                   bundled SYNTHETIC images with ground truth
tests/                     unit, browser and end-to-end tests; tests/fixtures/generate.py
benchmarks/                validation and performance scripts; results/
tools/                     static server, header check, contrast gate, team tools
docs/                      architecture, decisions, known issues, validation report, literature review
knowledge/                 per-agent knowledge folders and shared sources (knowledge/SOURCES.md)
netlify.toml               publish = ".", no build, HTTP headers
```

Project records: [docs/architecture.md](docs/architecture.md) · [docs/decision-log.md](docs/decision-log.md) (D1–D25) ·
[docs/known-issues.md](docs/known-issues.md) (K1–K18) · [docs/validation-report.md](docs/validation-report.md) ·
[docs/handoff-log.md](docs/handoff-log.md).

## How this project was built: the agent team

The project was built by a team of AI agents coordinated by an orchestrator. Sixteen project subagents are defined in
`.claude/agents/` and 24 shared skills in `.claude/skills/`. Each agent's knowledge is in `knowledge/<agent>/`. The
user talks only to the orchestrator: `@agent-orchestrator <request>`.

- Roster and responsibilities: [docs/expert-roster.md](docs/expert-roster.md)
- Who reviews what: [docs/responsibility-matrix.md](docs/responsibility-matrix.md)
- Hand-off rules: [docs/team-protocol.md](docs/team-protocol.md) and [docs/handoff-log.md](docs/handoff-log.md)
- Per-agent memory: [docs/agent-brains.md](docs/agent-brains.md)

Agents defined in a session are loaded at the start of the next session. The team's outputs are reviewed independently, and
all claims are labelled with the evidence standard in `.claude/skills/evidence-standards`.

## Deployment

> **Deployed:** <https://cvfinal-microscope.netlify.app> — verified live on 2026-12-04: headers 58 PASS, assets 73 PASS, acceptance 48/48 (including offline reopening on the live origin), end-to-end 32/32 ([docs/live-verification.md](docs/live-verification.md)).

To redeploy or reproduce the deployment with Netlify:

1. In Netlify, choose **Add new site**, then **Import an existing project**, and connect the GitHub repository
   `powermath801722/CVFinalExam` on branch `main`. Do not drag-and-drop the folder: that deploy is not tied to a commit.
2. Build settings: leave **Build command** empty. Set **Publish directory** to `.` (a single dot). `netlify.toml` already
   sets this, so Netlify should fill it in.
3. No environment variables and no API keys are needed.
4. Netlify reads the HTTP headers from `netlify.toml`. Nothing else needs configuring.
5. Deploy. Then run the post-deploy checks in [docs/17-netlify-deployment.md](docs/17-netlify-deployment.md) (section
   "Post-deploy verification"): `node tools/check-headers.mjs --base <origin>`, `node tools/check-assets.mjs --base <origin>`,
   and `BASE=<origin> node tests/e2e/e2e.mjs`, followed by the browser checks in that section.

Netlify deploy previews and one-click rollback are described in docs/17.

## Licences

- **OpenCV.js 4.12.0**: Apache License 2.0. The licence is at `vendor/opencv-4.12.0/LICENSE`, and the source note is in
  `vendor/opencv-4.12.0/README.md`.
- **Synthetic samples and generator**: "MIT (generated)" in `samples/MANIFEST.json`. No third-party data is included.
- **Repository licence**: this repository has no root `LICENSE` file [U]. The owner should choose and add one before release.

## Citations and sources

- Literature used by the project, with DOIs: [docs/19-literature-review.md](docs/19-literature-review.md). Verification
  log: [docs/19b-citation-verification-log.md](docs/19b-citation-verification-log.md).
- Shared sources for agents: [knowledge/SOURCES.md](knowledge/SOURCES.md).
- Claims in this README are labelled: **[E]** peer-reviewed or consensus, **[D]** official documentation,
  **[R]** engineering recommendation, **[H]** hypothesis, **[U]** uncertain, **[measured, synthetic]** a number produced by a
  command in this repository on synthetic data.
