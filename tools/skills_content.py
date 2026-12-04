"""Step 6: body content of every project skill (.claude/skills/<name>/SKILL.md)."""
S = {}
S["evidence-standards"] = dict(when="Before writing any claim, citation, result, or report.",
proc="""1. Label each claim: [E] peer-reviewed/consensus, [D] official docs, [R] engineering recommendation, [H] hypothesis, [U] uncertain.
2. Cite only sources listed in `docs/19-literature-review.md`, `knowledge/SOURCES.md`, or ones you opened in this session.
3. Numbers (timings, accuracies) must come from a command you ran; include the command and environment.
4. Label synthetic data and results as **synthetic**.
5. If a source is unreachable, say so and state the fallback (e.g. "measured directly in the vendored build").""",
math="—", sci="A metric is evidence about a method, not about biology. Counts are algorithm hypotheses until validated.",
std="Use the exact citation form in docs/19. Never write a DOI from memory.",
mistakes="Fabricated DOIs; 'tested' code that was never run; pixel units presented as µm; cell-level n presented as replicates.",
verify="Reviewer re-runs at least one cited command or follows one link per document.",
src="docs/19b-citation-verification-log.md; docs/team-protocol.md", ex="`Otsu (1979) [E] maximises between-class variance; measured threshold on sample A = 87 (node tests/vision.test.mjs).`")
S["opencv-js"] = dict(when="Any code that calls `cv.*`.",
proc="""1. Load once per worker: `importScripts('../vendor/opencv-4.12.0/opencv.js')`; await readiness (Promise or onRuntimeInitialized).
2. `cv.imread/imshow` throw ReferenceError in a worker as shipped (DOM type checks, docs/13 "Edge Lab"). Analysis uses `cv.matFromImageData(imageData)` and returns typed arrays; the Edge Lab (`edgeDetect`, D22) calls them on OffscreenCanvas only through its call-scoped `withCanvasShims`. Do not install those shims globally.
3. Wrap each function body in a scope: `const t = scope(); try { const a = t(new cv.Mat()); ... } finally { t.free(); }`.
4. Check availability against `docs/13-opencvjs-reference.md` (e.g. `new cv.CLAHE(clip, size)`; no `createCLAHE`, no NL-means).
5. `distanceTransform` returns 32F. `cv.watershed` needs 8UC3 + 32SC1 markers, but the app does not call it: instance separation is the in-mask priority flood in `watershedStage` (D12).
6. Exceptions may be numbers (Emscripten pointers). **Never call `cv.exceptionFromPtr`**: on a garbage pointer it crashes the whole renderer (D15a, docs/performance-report.md §5.4). Use the bounds-checked `decodeCvException` / `cvErrorMessage` from `js/vision/pipeline.js`; an undecodable number is fatal and the worker is restarted.""",
math="See docs/22.", sci="Processing changes intensities — measure intensity on the unprocessed channel.",
std="Pure functions in `js/vision/pipeline.js`, shared by worker and Node tests.",
mistakes="Forgetting `contours.get(i).delete()`; deleting a Mat twice; using `cv.CV_8UC1` Mat where 32S is required; leaking on early return.",
verify="Run `node --test tests/vision.test.mjs` (unit) and `node benchmarks/bench.mjs` (leak check by Mat accounting: every tracked cv object deleted, 0 live; heap length is too coarse to prove no leak, decision N7).",
src="https://docs.opencv.org/4.13.0/d5/d10/tutorial_js_root.html ; docs/13-opencvjs-reference.md", ex="knowledge/opencv-expert/examples/")
S["microscopy-image-analysis"] = dict(when="Choosing how to treat an image: modality, polarity, channel, calibration.",
proc="""1. Identify modality (fluorescence, brightfield, phase) and polarity (bright-on-dark or dark-on-bright).
2. Choose analysis channel (single fluorescence channel beats luminance).
3. Check histogram for saturation / under-exposure (QC).
4. Calibration: px unless µm/px with a source is supplied.
5. Record all of the above as metadata.""",
math="Rayleigh d = 0.61λ/NA; Nyquist pixel ≤ d/2.", sci="2-D images are projections/sections; JPEG is unsuitable for intensity work.",
std="Never compare raw intensities across differently acquired images.", mistakes="Thresholding phase-contrast halos; luminance on multi-channel fluorescence.",
verify="Metadata present for every image used in a comparison.", src="docs/01, docs/02; Waters 2009; North 2006", ex="docs/01 tables")
S["image-preprocessing"] = dict(when="Before segmentation, to correct background, noise and contrast.",
proc="""Order: channel → invert? → background (top-hat radius > object, or Gaussian division) → denoise (Gaussian σ 1–2 / median 3–5) → CLAHE (clip 2, tiles 8) → segment.
Apply the *same* config to every image compared; store parameters.
App specifics (pipeline 1.1.0): the top-hat uses an octagon decomposition (D13) and its opening is estimated on a Gaussian σ2 copy (D18); a fixed (global) threshold after the top-hat is a manual choice only (K14).""",
math="Top-hat I − open(I,B); Gaussian kernel; CLAHE clip β = clip·N/L.", sci="All filters bias size/intensity; quantify effect via validation.",
std="Preprocessed image feeds the mask only; intensity features use the original channel.", mistakes="σ larger than inter-nucleus gap; equalisation before intensity measurement.",
verify="Validation sweep with/without each step (docs/validation-report.md).", src="docs/04; Zuiderveld 1994; Sternberg 1983", ex="knowledge/opencv-expert/examples/02")
S["segmentation-algorithms"] = dict(when="Turning an image into a foreground mask and labelled instances.",
proc="""1. Foreground: global | Otsu | Triangle | adaptive mean/Gaussian (block > object diameter, odd).
2. Clean: opening (remove specks), hole fill (flood fill from border), min-area filter.
3. Instances: connected components (8-conn) or DT-watershed (pipeline 1.1.0: markers = D ≥ α·globalMax, components without a marker get D ≥ α·their own max (D11); in-mask hierarchical-queue flood, not `cv.watershed` (D12)).
4. Remove/flag border-touching objects.
5. Save config + threshold value used.""",
math="Otsu σ_B² = ω0ω1(μ0−μ1)²; adaptive T = mean_W − C.", sci="No method fits all modalities (Meijering 2012).",
std="Every method registered in `METHODS` with param schema and defaults.", mistakes="Otsu on sparse images; adaptive window smaller than objects (hollow masks).",
verify="Object F1 on synthetic sweep; DT-watershed splits touching pairs test.", src="docs/05, docs/06, docs/21", ex="knowledge/microscopy-segmentation-expert/examples/")
S["mathematical-morphology"] = dict(when="Cleaning masks, background estimation, distance transforms, separation.",
proc="Use elliptical structuring elements for isotropy (the app's large-radius top-hat uses an octagon decomposition for speed, D13: area error mean 0.11 %, p95 0.45 % [measured, synthetic]); opening to remove noise, closing to bridge gaps; top-hat for background; distance transform for markers.",
math="A⊖B, A⊕B, opening, closing, top-hat (docs/22).", sci="Opening with radius r deletes objects of width < 2r.",
std="Radius chosen relative to expected object size (stored).", mistakes="Square kernels producing anisotropy; closing merging neighbours.",
verify="Unit test: opening removes 1-px specks but keeps r=8 discs.", src="docs/22; Gonzalez & Woods ch. 9", ex="knowledge/morphology-expert/examples/")
S["cellular-morphometry"] = dict(when="Computing per-object measurements.",
proc="""Per label: area (pixel count), contour (RETR_EXTERNAL, CHAIN_APPROX_NONE), perimeter (arcLength closed), hull area (pixel count of the rasterised convex hull, D10), moments ellipse, bbox, centroid, border flag, mean intensity on original channel.
Scale: area × s², lengths × s, and × downsample factor.""",
math="Eq. diameter √(4A/π); circularity 4πA/P²; solidity A/A_hull (pixel/pixel, clamped ≤ 1, D10); eccentricity √(1−λ2/λ1).", sci="Shape ≠ biological state.",
std="Flag objects < 30 px² as 'too small for shape descriptors'.", mistakes="Mixing units; circularity > 1 not explained; including border objects in size stats.",
verify="tests/morphometry: disc r=20 area within 2% of πr².", src="docs/07; CellProfiler docs", ex="knowledge/morphology-expert/examples/")
S["segmentation-validation"] = dict(when="Comparing predicted masks with reference masks.",
proc="""1. Pixel: TP/FP/FN → Dice, IoU, precision, recall.
2. Object: IoU matrix via label co-occurrence (one pass over pixels), match IoU strictly > 0.5 (D3; `>=` double-matches a merged blob) → TP/FP/FN, F1; DSB AP over τ 0.5..0.95.
3. Merges/splits counts; count error.
4. Macro and micro aggregation; report n images.""",
math="Dice = 2TP/(2TP+FP+FN); IoU = TP/(TP+FP+FN); Dice = 2J/(1+J).", sci="Reference annotations have their own error (Coelho 2009).",
std="Freeze configs before test evaluation.", mistakes="Tuning on test set; reporting only pixel Dice for counting tasks.",
verify="tests/validation: identical masks → all metrics 1; shifted disc known IoU.", src="docs/09, docs/23; Maier-Hein 2024; Caicedo 2019", ex="knowledge/validation-expert/examples/")
S["dataset-provenance"] = dict(when="Adding any image or dataset to the repo or app.",
proc="Record source, licence, URL, retrieval date, SHA-256, generator + seed (synthetic). Bundle only licence-compatible data.",
math="SHA-256 integrity.", sci="Selection of images is part of the method.", std="`samples/MANIFEST.json` lists every sample.",
mistakes="Bundling data with unknown licence; losing the generator seed.", verify="`python3 tests/fixtures/generate.py --check samples/MANIFEST.json` → 0 problems (hashes match manifest).",
src="docs/20; BBBC pages", ex="samples/MANIFEST.json")
S["scientific-statistics"] = dict(when="Summaries, CIs, group comparisons.",
proc="""1. Decide the experimental unit (biological replicate).
2. Summarise cells per replicate (median), then compare replicates.
3. Report n (replicates and cells), effect size with 95% CI, then p.
4. Holm-adjust multiple features; label exploratory analyses.""",
math="Welch t, Welch–Satterthwaite df, Cohen's d/Hedges' g, Mann–Whitney U, bootstrap percentile CI (docs/22).",
sci="Pseudoreplication inflates significance (Lazic 2010).", std="`js/stats.js` pure, seeded bootstrap.",
mistakes="SEM error bars unlabelled; t-test on 3000 cells.", verify="tests/stats compares to tabulated t quantiles and hand-computed examples.",
src="docs/10; Cumming 2007; Lord 2020", ex="knowledge/statistics-expert/examples/")
S["experimental-design"] = dict(when="Setting up groups, replicates, metadata, comparisons.",
proc="Require group, bioReplicate, batch per image; one config per comparison; blind mode for annotation; confounding checklist.",
math="—", sci="Batch confounded with group makes effects uninterpretable.", std="Metadata form fields in docs/11.",
mistakes="All controls imaged on one day; analysing groups with different parameters.", verify="App warns when configs differ within a comparison.",
src="docs/11; Jost & Waters 2019", ex="knowledge/statistics-expert/examples/")
S["scientific-reproducibility"] = dict(when="Saving, exporting, re-running analyses.",
proc="Canonical JSON (sorted keys) → SHA-256 config hash; store app version, OpenCV version, schema version, original hash, output hash; Reproduce = re-run + compare hash.",
math="SHA-256.", sci="Determinism holds per build/platform; state the environment.", std="Export `.msrl.json` verified on import.",
mistakes="Non-canonical JSON → different hashes for identical configs; unseeded randomness.", verify="tests: same input+config twice → identical label hash.",
src="docs/12; Wilkinson 2016", ex="knowledge/indexeddb-expert/examples/")
S["webassembly"] = dict(when="Loading, memory, performance and threading questions about Wasm.",
proc="Know the build: SINGLE_FILE, no pthreads, heap 128 MB → ~1 GB max (measured). Report heap after jobs. Never assume memory shrinks.",
math="Measured peak ≈ 6.8 MiB + 5·W·H + ≤43.4·w·h bytes (≤63.4 with gaussianDivide); heap max 1024 MiB (docs/performance-report.md, D15 amendment 2).", sci="—", std="Separate .wasm files need `application/wasm` for streaming compile.",
mistakes="Reading stale HEAP views after growth; expecting GC to free Mats.", verify="Heap stable after 20 repeated jobs.",
src="https://webassembly.org ; MDN WebAssembly; Haas 2017; Jangda 2019", ex="knowledge/wasm-expert/examples/")
S["web-workers"] = dict(when="Running OpenCV off the main thread.",
proc="Promise RPC with request ids; every request → exactly one result|error; progress messages; transfer ImageBitmap/ArrayBuffers; watchdog → terminate + respawn; cancel = terminate.",
math="—", sci="—", std="`js/worker-client.js` is the only code that touches the Worker object.",
mistakes="Lost promises after a crash; copying large buffers instead of transferring.", verify="E2E: cancel mid-job → state 'Cancelled', next job succeeds.",
src="MDN Web Workers; MDN Transferable objects", ex="knowledge/wasm-expert/examples/")
S["browser-performance"] = dict(when="Large images, slow jobs, memory warnings, benchmarks.",
proc="Cap longest side (2048 interactive / 4096 full); downsample with INTER_AREA and record factor; measure per-stage timings; rAF heartbeat for responsiveness.",
math="Peak ≈ 6.8 MiB + 5·W·H + ≤43.4·w·h bytes (W×H original, w×h analysis; measured sbrk high-water mark).", sci="—", std="Report median of 5 runs + environment.", mistakes="Benchmarking first (cold) run only.",
verify="benchmarks/bench.mjs output committed in performance report.", src="docs/15; web.dev long tasks", ex="benchmarks/")
S["indexeddb"] = dict(when="Any persistence.",
proc="""open('microscope-lab', 4) (schema version 4, js/db.js; v4 adds the masterclass `experiments` store, D23); onupgradeneeded with `if (oldVersion < 1)`, `< 2`, `< 3`, `< 4`; onblocked → banner; db.onversionchange → close.
Prepare Blobs/hashes before the transaction; one readwrite tx across stores for atomicity; resolve on complete.
Quota: navigator.storage.estimate(); persist(). Reset: close → deleteDatabase → handle blocked.""",
math="—", sci="Archive ≠ permanent storage; export.", std="All access through `js/db.js`.",
mistakes="Awaiting fetch inside a transaction (auto-commit); forgetting onversionchange.", verify="tests/db with fake-indexeddb-free in-browser Playwright test (tests/db.browser.mjs) incl. migrations up to v4.",
src="MDN IndexedDB; Chrome DevTools IndexedDB", ex="knowledge/indexeddb-expert/examples/")
S["scientific-visualization"] = dict(when="Charts, overlays, colour maps.",
proc="Histogram (Freedman–Diaconis), SuperPlot, scatter; overlays with colour-blind-safe palette; label every axis/unit/error bar; provide a data table alternative.",
math="FD bin width 2·IQR·n^(−1/3).", sci="Charts must show replicate structure and n.", std="Dependency-free SVG in `js/ui/charts.js`.",
mistakes="Truncated axes for counts; rainbow colour maps; unlabeled error bars.", verify="Visual review by Wren + Sable; a11y check for chart text alternatives.",
src="Lord 2020; Cumming 2007", ex="js/ui/charts.js")
S["frontend-architecture"] = dict(when="Building UI modules.",
proc="ES modules, hash router, one view module per lab, state in a small store; DOM via createElement/textContent (never innerHTML with user data).",
math="—", sci="—", std="No build step; relative paths; works from any subpath.", mistakes="innerHTML with filenames (XSS); main-thread heavy loops.",
verify="E2E navigation through all views; CSP without 'unsafe-inline' scripts.", src="MDN", ex="js/app.js")
S["apple-ui-design"] = dict(when="Visual design.",
proc="Tokens on :root (light) and dark; translucent 'glass' panels with backdrop-filter and solid fallback; SF-like system font stack; 8-pt spacing; restrained motion with prefers-reduced-motion.",
math="Contrast ≥ 4.5:1 text, 3:1 UI.", sci="Data colours must stay distinguishable.", std="css/app.css only.",
mistakes="Glass over images reducing contrast; colour-only status.", verify="Contrast check in test results.",
src="Apple HIG (materials, color, typography)", ex="knowledge/ui-designer-apple-liquid-glass/examples/")
S["ux-accessibility"] = dict(when="Flows, states, interaction, accessibility.",
proc="Define every state (loading, initialising OpenCV, ready, processing, done, cancelled, error, storage warning, recovery) with a next action; progressive disclosure for parameters; keyboard paths; aria-live status.",
math="—", sci="Use precise scientific terms with tooltips.", std="WCAG 2.2 AA.", mistakes="Dead-end error states; destructive actions without confirmation.",
verify="Keyboard-only E2E pass; axe-like checks for labels.", src="Apple HIG; WCAG 2.2", ex="knowledge/ux-designer-apple-hig/examples/")
S["browser-testing"] = dict(when="Writing or running tests.",
proc="Everything: `node tests/run.mjs` (unit `tests/*.test.mjs`, IndexedDB and worker in Chromium); add `--e2e` for `tests/e2e/e2e.mjs` (Playwright Chromium, local server with Netlify headers). Record the command and output in the hand-off or report (docs/test-results.md does not exist).",
math="—", sci="Synthetic fixtures are labelled.", std="Each failing test → root cause, owner, fix, retest.",
mistakes="Claiming pass without output; flaky timing assertions.", verify="CI-like single command exits 0.",
src="https://playwright.dev/docs/intro", ex="tests/")
S["netlify-deployment"] = dict(when="Deploy config and verification.",
proc="netlify.toml: publish='.', no command; headers for vendor caching, strict page CSP (script-src 'self', no unsafe-eval), a worker-scoped CSP with 'wasm-unsafe-eval' 'unsafe-eval' on /workers/* only (D2: the Embind glue calls new Function), nosniff. The SINGLE_FILE build has no separate .wasm. Verify with `node tools/check-headers.mjs`, `node tools/check-assets.mjs`, curl -I and Console.",
math="—", sci="—", std="Same headers emulated by tools/serve.mjs locally.", mistakes="Worker CSP without 'unsafe-eval' → EvalError in the OpenCV.js glue (measured, D2); putting 'unsafe-eval' on the page policy; absolute paths.",
verify="docs/17 checklist.", src="https://docs.netlify.com/routing/headers/", ex="netlify.toml")
S["technical-documentation"] = dict(when="Writing README, reports, in-app pages.",
proc="State what was done, how it was verified, and what is limited; link sources; keep docs in sync with code.",
math="—", sci="Separate 'implemented and tested' / 'implemented, not validated' / 'partial' / 'future'.", std="Markdown in docs/; in-app pages from js/ui/pages.js.",
mistakes="Marketing language; claims without evidence.", verify="Link check: `python3 knowledge/docs-writer/examples/02_check_links.py` (relative links and anchors; external links are not checked, K5).", src="docs/", ex="README.md")
S["ml-evaluation"] = dict(when="Considering any ML model.",
proc="Check: licence, size, runtime (ONNX Runtime Web), memory < 1 GB, offline, validation on held-out annotated data vs best classical with CIs. Otherwise reject and document.",
math="Bootstrap CI of F1 difference.", sci="Domain shift; training-data bias.", std="Classical path always works without ML.",
mistakes="Adding a model 'to look advanced'.", verify="Acceptance criteria in docs/23.", src="docs/21; Stringer 2021; Schmidt 2018; Caicedo 2019", ex="docs/21")
