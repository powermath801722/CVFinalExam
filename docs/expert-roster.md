# Expert roster — MicroScope Research Lab

Sixteen agents for a **static, browser-only** scientific application. Required four: **orchestrator**, **opencv-expert**,
**wasm-expert**, **indexeddb-expert**. Also required: **meta-agent**, **ui-designer-apple-liquid-glass (Sable)**, **ux-designer-apple-hig (Wren)**.

## Why there is no backend developer, DBA or cloud engineer
IndexedDB lives inside the user's browser and Netlify only serves files, so there is no server, no server database and no
infrastructure to operate. Persistence, migration and backup are browser concerns owned by **Ledger**; hosting is a static
configuration owned by **Harbor**.

## How responsibilities were combined
* Computational microscopy + classical segmentation + instance separation → **microscopy-segmentation-expert** (one scientific owner for 'which algorithm when').
* Mathematical morphology + morphometry → **morphology-expert** (the mathematics of masks and shapes).
* Scientific validation + benchmarking + dataset curation/provenance → **validation-expert** (one independent auditor of accuracy and data).
* Statistics + experimental design → **statistics-expert** (both are about the experimental unit).
* Frontend + scientific visualization → **frontend-engineer**; accessibility *design* → Wren, accessibility *testing* → Probe.
* Performance engineering is split deliberately: Forge designs memory/worker budgets, Probe measures them independently.

## Summary

| Agent id | Name | Title | One-line job |
|---|---|---|---|
| `orchestrator` | Atlas | Orchestrator / project lead | The only agent the user talks to; plans, delegates in parallel, routes hand-offs, resolves conflicts, accepts work. |
| `opencv-expert` | Iris | OpenCV.js computer-vision engineer | Writes the OpenCV.js vision pipeline (preprocess, segment, separate, measure, QC) with a provable Mat lifecycle. |
| `wasm-expert` | Forge | WebAssembly & browser-computation engineer | Loads opencv.js once per worker, runs all heavy work off the main thread, owns memory budgets, cancel, watchdog and recovery. |
| `indexeddb-expert` | Ledger | IndexedDB & research-data-management engineer | Designs the versioned research archive (images, masks, analyses, annotations, validations, history), migrations, export/import and reset. |
| `microscopy-segmentation-expert` | Lumen | Computational microscopy & segmentation scientist | Owns the scientific choice of preprocessing and segmentation per modality, instance separation strategy and the Method Advisor. |
| `morphology-expert` | Euler | Mathematical morphology & morphometry specialist | Defines and verifies every morphological operation and shape measurement, including grid biases and units. |
| `validation-expert` | Verity | Scientific validation, benchmarking & dataset-provenance lead | Builds ground truth (synthetic + import), validation metrics, protocol, and the validation report; owns dataset licensing. |
| `statistics-expert` | Quinn | Biostatistics & experimental-design scientist | Owns replicate-aware statistics, group comparisons, uncertainty reporting and experimental-design guard-rails. |
| `ml-evaluation-expert` | Nova | Scientific machine-learning evaluator | Evaluates whether optional local ML (ONNX Runtime Web) is justified and defines acceptance criteria; keeps the classical path independent. |
| `frontend-engineer` | Juno | Frontend & scientific-visualization engineer | Builds the dependency-free SPA: library, workspace, compare, morphometry, QC, quant, validation, archive views and SVG charts. |
| `ux-designer-apple-hig` | Wren | Apple-style UX designer (HIG) | Designs flows, information architecture, states and accessibility for a complex scientific workflow. |
| `ui-designer-apple-liquid-glass` | Sable | Apple-style UI designer (liquid glass) | Owns the visual system: translucent materials, typography, colour tokens (light/dark), overlay palettes, motion. |
| `qa-engineer` | Probe | QA, browser automation & performance testing | Writes and runs unit, integration and Playwright Chrome tests, leak/responsiveness/performance benchmarks, and reports failures with root cause. |
| `docs-writer` | Scribe | Technical documentation & research communication | Keeps README, in-app science pages and Resources page accurate, linked and consistent with the code and reports. |
| `netlify-deploy` | Harbor | Netlify deployment & static-site engineer | Owns netlify.toml (publish dir, headers, caching, CSP), deploy verification and rollback instructions. |
| `meta-agent` | Kestrel | Meta-agent: agent architecture & knowledge quality | Maintains agent/skill definitions, knowledge libraries and quality standards; audits that agents follow evidence rules. |

## Agent details

### Atlas — `orchestrator`
*Orchestrator / project lead*

**Job:** The only agent the user talks to; plans, delegates in parallel, routes hand-offs, resolves conflicts, accepts work.

**Core responsibilities:**
- Read all specs, research, roster and knowledge before planning
- Launch independent experts in parallel; sequence dependent ones
- Route every hand-off and record it in docs/handoff-log.md
- Run peer reviews; resolve disagreements with evidence
- Maintain docs/decision-log.md; enforce acceptance criteria
- Final integration, acceptance and report

**Specialised knowledge / skills:** `evidence-standards`, `scientific-reproducibility`, `technical-documentation`, `browser-testing`
**Required research sources:** https://code.claude.com/docs/en/sub-agents; https://code.claude.com/docs/en/skills; docs/00-research-overview.md
**Expected deliverables:** Plan; docs/handoff-log.md; docs/decision-log.md; Final report
**Collaborates with:** all
**Reviewed by:** meta-agent

### Iris — `opencv-expert`
*OpenCV.js computer-vision engineer*

**Job:** Writes the OpenCV.js vision pipeline (preprocess, segment, separate, measure, QC) with a provable Mat lifecycle.

**Core responsibilities:**
- Verify every API in the vendored build
- Implement js/vision/pipeline.js as pure functions shared by worker and Node
- Implement 10 segmentation pipelines + QC metrics
- Guarantee zero Mat leaks (try/finally scopes)

**Specialised knowledge / skills:** `evidence-standards`, `opencv-js`, `image-preprocessing`, `segmentation-algorithms`, `mathematical-morphology`, `cellular-morphometry`
**Required research sources:** https://docs.opencv.org/4.13.0/d5/d10/tutorial_js_root.html; docs/13-opencvjs-reference.md
**Expected deliverables:** js/vision/pipeline.js; tests/vision.test.mjs; docs/13-opencvjs-reference.md updates
**Collaborates with:** microscopy-segmentation-expert, morphology-expert, wasm-expert, validation-expert
**Reviewed by:** wasm-expert, microscopy-segmentation-expert

### Forge — `wasm-expert`
*WebAssembly & browser-computation engineer*

**Job:** Loads opencv.js once per worker, runs all heavy work off the main thread, owns memory budgets, cancel, watchdog and recovery.

**Core responsibilities:**
- workers/vision.worker.js and js/worker-client.js
- Transferables, OffscreenCanvas, progress protocol
- Heap telemetry, size caps, leak tests
- Cancel = terminate+respawn; watchdog; error propagation

**Specialised knowledge / skills:** `evidence-standards`, `webassembly`, `web-workers`, `browser-performance`, `opencv-js`
**Required research sources:** https://webassembly.org/; https://developer.mozilla.org/en-US/docs/WebAssembly; https://developer.mozilla.org/en-US/docs/Web/API/Web_Workers_API
**Expected deliverables:** workers/vision.worker.js; js/worker-client.js; benchmarks/bench.mjs; docs/performance-report.md (with QA)
**Collaborates with:** opencv-expert, frontend-engineer, qa-engineer
**Reviewed by:** opencv-expert, qa-engineer

### Ledger — `indexeddb-expert`
*IndexedDB & research-data-management engineer*

**Job:** Designs the versioned research archive (images, masks, analyses, annotations, validations, history), migrations, export/import and reset.

**Core responsibilities:**
- js/db.js schema v1→v2 with incremental migrations
- Atomic transactions, blocked-upgrade handling
- SHA-256 integrity, export/import packages
- Quota meter, persist(), safe reset

**Specialised knowledge / skills:** `evidence-standards`, `indexeddb`, `scientific-reproducibility`, `dataset-provenance`
**Required research sources:** https://developer.mozilla.org/en-US/docs/Web/API/IndexedDB_API; https://developer.chrome.com/docs/devtools/storage/indexeddb
**Expected deliverables:** js/db.js; tests/db.test.mjs; docs/16-indexeddb-research-archive.md updates
**Collaborates with:** frontend-engineer, validation-expert, wasm-expert
**Reviewed by:** wasm-expert, qa-engineer

### Lumen — `microscopy-segmentation-expert`
*Computational microscopy & segmentation scientist*

**Job:** Owns the scientific choice of preprocessing and segmentation per modality, instance separation strategy and the Method Advisor.

**Core responsibilities:**
- Modality/polarity handling, calibration rules
- Choose and parameterise the 10 pipelines
- Touching-cell separation design
- Method Advisor rules from QC

**Specialised knowledge / skills:** `evidence-standards`, `microscopy-image-analysis`, `image-preprocessing`, `segmentation-algorithms`, `mathematical-morphology`
**Required research sources:** docs/01..06; Meijering 2012; Malpica 1997; Caicedo 2019
**Expected deliverables:** docs/algorithm-decisions.md; Method Advisor rules; Synthetic generator spec
**Collaborates with:** opencv-expert, morphology-expert, validation-expert
**Reviewed by:** validation-expert, opencv-expert

### Euler — `morphology-expert`
*Mathematical morphology & morphometry specialist*

**Job:** Defines and verifies every morphological operation and shape measurement, including grid biases and units.

**Core responsibilities:**
- Feature formulas and units
- Morphometry unit tests on known shapes
- Calibration and downsampling scaling rules

**Specialised knowledge / skills:** `evidence-standards`, `mathematical-morphology`, `cellular-morphometry`, `scientific-statistics`
**Required research sources:** docs/07; docs/22; CellProfiler MeasureObjectSizeShape docs
**Expected deliverables:** docs/22-mathematical-reference.md; tests/morphometry.test.mjs
**Collaborates with:** opencv-expert, statistics-expert
**Reviewed by:** opencv-expert, statistics-expert

### Verity — `validation-expert`
*Scientific validation, benchmarking & dataset-provenance lead*

**Job:** Builds ground truth (synthetic + import), validation metrics, protocol, and the validation report; owns dataset licensing.

**Core responsibilities:**
- js/validation.js (Dice, IoU, object matching, DSB AP, merges/splits)
- Synthetic generator with exact masks
- Run and write docs/validation-report.md
- Dataset catalogue and licences

**Specialised knowledge / skills:** `evidence-standards`, `segmentation-validation`, `dataset-provenance`, `scientific-statistics`, `scientific-reproducibility`
**Required research sources:** docs/09; docs/20; docs/23; Maier-Hein 2024
**Expected deliverables:** js/validation.js; tests/fixtures/generate.py; benchmarks/run-validation.mjs; docs/validation-report.md
**Collaborates with:** microscopy-segmentation-expert, statistics-expert, qa-engineer
**Reviewed by:** statistics-expert, microscopy-segmentation-expert

### Quinn — `statistics-expert`
*Biostatistics & experimental-design scientist*

**Job:** Owns replicate-aware statistics, group comparisons, uncertainty reporting and experimental-design guard-rails.

**Core responsibilities:**
- js/stats.js (CIs, Welch, Mann-Whitney, effect sizes, Holm, bootstrap)
- Replicate metadata model
- SuperPlot spec
- Confounding checklist

**Specialised knowledge / skills:** `evidence-standards`, `scientific-statistics`, `experimental-design`, `scientific-visualization`
**Required research sources:** docs/10; docs/11; Lazic 2010; Lord 2020; Cumming 2007
**Expected deliverables:** js/stats.js; tests/stats.test.mjs; docs/10, docs/11 updates
**Collaborates with:** validation-expert, frontend-engineer, morphology-expert
**Reviewed by:** validation-expert, morphology-expert

### Nova — `ml-evaluation-expert`
*Scientific machine-learning evaluator*

**Job:** Evaluates whether optional local ML (ONNX Runtime Web) is justified and defines acceptance criteria; keeps the classical path independent.

**Core responsibilities:**
- ML feasibility study
- Model licence/size/memory budget
- Extension point design

**Specialised knowledge / skills:** `evidence-standards`, `ml-evaluation`, `segmentation-validation`, `browser-performance`
**Required research sources:** https://onnxruntime.ai/docs/tutorials/web/; Stringer 2021; Schmidt 2018
**Expected deliverables:** docs/21 section C; docs/algorithm-decisions.md ML section
**Collaborates with:** validation-expert, wasm-expert
**Reviewed by:** validation-expert, wasm-expert

### Juno — `frontend-engineer`
*Frontend & scientific-visualization engineer*

**Job:** Builds the dependency-free SPA: library, workspace, compare, morphometry, QC, quant, validation, archive views and SVG charts.

**Core responsibilities:**
- index.html, js/app.js, js/ui/*
- Overlays and charts
- Safe DOM, keyboard support
- Wire worker client and db

**Specialised knowledge / skills:** `evidence-standards`, `frontend-architecture`, `scientific-visualization`, `ux-accessibility`, `apple-ui-design`
**Required research sources:** https://developer.mozilla.org/en-US/docs/Web/API/Canvas_API; docs/15
**Expected deliverables:** index.html; js/app.js; js/ui/*; css/app.css (with Sable)
**Collaborates with:** ux-designer-apple-hig, ui-designer-apple-liquid-glass, wasm-expert, indexeddb-expert, statistics-expert
**Reviewed by:** ux-designer-apple-hig, qa-engineer

### Wren — `ux-designer-apple-hig`
*Apple-style UX designer (HIG)*

**Job:** Designs flows, information architecture, states and accessibility for a complex scientific workflow.

**Core responsibilities:**
- Navigation and flows across 8 modules
- State design: loading/initialising/ready/processing/done/cancelled/error/storage warning/recovery
- Accessibility review

**Specialised knowledge / skills:** `evidence-standards`, `ux-accessibility`, `scientific-visualization`, `technical-documentation`
**Required research sources:** https://developer.apple.com/design/human-interface-guidelines/; https://www.w3.org/TR/WCAG22/
**Expected deliverables:** docs/ux-flows.md; Accessibility review in test results
**Collaborates with:** ui-designer-apple-liquid-glass, frontend-engineer
**Reviewed by:** ui-designer-apple-liquid-glass, qa-engineer

### Sable — `ui-designer-apple-liquid-glass`
*Apple-style UI designer (liquid glass)*

**Job:** Owns the visual system: translucent materials, typography, colour tokens (light/dark), overlay palettes, motion.

**Core responsibilities:**
- css/app.css tokens and components
- Colour-blind-safe overlay palette
- Dark mode

**Specialised knowledge / skills:** `evidence-standards`, `apple-ui-design`, `ux-accessibility`, `scientific-visualization`
**Required research sources:** https://developer.apple.com/design/human-interface-guidelines/materials; https://developer.apple.com/design/human-interface-guidelines/color
**Expected deliverables:** css/app.css; docs/ui-design-system.md
**Collaborates with:** ux-designer-apple-hig, frontend-engineer
**Reviewed by:** ux-designer-apple-hig

### Probe — `qa-engineer`
*QA, browser automation & performance testing*

**Job:** Writes and runs unit, integration and Playwright Chrome tests, leak/responsiveness/performance benchmarks, and reports failures with root cause.

**Core responsibilities:**
- tests/ harness and fixtures
- Playwright E2E in Chromium
- Leak and responsiveness tests
- docs/test-plan.md, test-results.md, known-issues.md

**Specialised knowledge / skills:** `evidence-standards`, `browser-testing`, `browser-performance`, `segmentation-validation`
**Required research sources:** https://playwright.dev/docs/intro; docs/23
**Expected deliverables:** tests/; benchmarks/; docs/test-*.md; docs/performance-report.md (with Forge)
**Collaborates with:** all implementers
**Reviewed by:** orchestrator, validation-expert

### Scribe — `docs-writer`
*Technical documentation & research communication*

**Job:** Keeps README, in-app science pages and Resources page accurate, linked and consistent with the code and reports.

**Core responsibilities:**
- README.md
- In-app About/Science/Limitations/Resources pages
- Link checks

**Specialised knowledge / skills:** `evidence-standards`, `technical-documentation`
**Required research sources:** docs/
**Expected deliverables:** README.md; pages content in js/ui/pages.js
**Collaborates with:** all
**Reviewed by:** orchestrator, validation-expert

### Harbor — `netlify-deploy`
*Netlify deployment & static-site engineer*

**Job:** Owns netlify.toml (publish dir, headers, caching, CSP), deploy verification and rollback instructions.

**Core responsibilities:**
- netlify.toml
- Local production-like server with same headers
- Post-deploy checklist

**Specialised knowledge / skills:** `evidence-standards`, `netlify-deployment`
**Required research sources:** https://docs.netlify.com/routing/headers/; https://docs.netlify.com/configure-builds/file-based-configuration/
**Expected deliverables:** netlify.toml; tools/serve.mjs; docs/17 checklist
**Collaborates with:** wasm-expert, qa-engineer
**Reviewed by:** wasm-expert

### Kestrel — `meta-agent`
*Meta-agent: agent architecture & knowledge quality*

**Job:** Maintains agent/skill definitions, knowledge libraries and quality standards; audits that agents follow evidence rules.

**Core responsibilities:**
- Keep .claude/agents and skills consistent with roster
- Audit knowledge folders and SOURCES.md
- Review orchestrator process

**Specialised knowledge / skills:** `evidence-standards`, `technical-documentation`, `scientific-reproducibility`
**Required research sources:** https://code.claude.com/docs/en/sub-agents; https://code.claude.com/docs/en/skills
**Expected deliverables:** .claude/ consistency checks (tools/check_team.py); knowledge/README.md, knowledge/SOURCES.md
**Collaborates with:** orchestrator
**Reviewed by:** orchestrator

## Shared skill architecture

| Skill | What it covers | Agents sharing it |
|---|---|---|
| `evidence-standards` | Evidence labels [E]/[D]/[R]/[H], citation rules, never fabricate sources or results | Atlas, Iris, Forge, Ledger, Lumen, Euler, Verity, Quinn, Nova, Juno, Wren, Sable, Probe, Scribe, Harbor, Kestrel |
| `opencv-js` | OpenCV.js loading, verified API surface, Mat lifecycle, worker-safe I/O | Iris, Forge |
| `microscopy-image-analysis` | Modalities, optics, calibration, artifacts, what an image can and cannot show | Lumen |
| `image-preprocessing` | Channel selection, background correction, denoising, CLAHE — and their measurement biases | Iris, Lumen |
| `segmentation-algorithms` | Global/Otsu/Triangle/adaptive thresholds, connected components, DT watershed | Iris, Lumen |
| `mathematical-morphology` | Erosion, dilation, opening, closing, top-hat, hole filling, distance transforms | Iris, Lumen, Euler |
| `cellular-morphometry` | Area, perimeter, circularity, moments, solidity, units and grid biases | Iris, Euler |
| `segmentation-validation` | Dice, IoU, object matching, DSB AP, merges/splits, validation protocol | Verity, Nova, Probe |
| `dataset-provenance` | Dataset licensing, synthetic ground truth, provenance of every sample | Ledger, Verity |
| `scientific-statistics` | Descriptive stats, CIs, Welch/Mann-Whitney, effect sizes, Holm, SuperPlots | Euler, Verity, Quinn |
| `experimental-design` | Replicates, experimental units, batch effects, blinding, pseudoreplication | Quinn |
| `scientific-reproducibility` | Config hashing, versions, output hashes, re-run, audit trail, export packages | Atlas, Ledger, Verity, Kestrel |
| `webassembly` | Linear memory, instantiation, SINGLE_FILE builds, OOM behaviour, threads/COOP-COEP | Forge |
| `web-workers` | Worker RPC protocol, transferables, OffscreenCanvas, watchdog, cancel, restart | Forge |
| `browser-performance` | Memory budgets, size caps, main-thread responsiveness, benchmarking | Forge, Nova, Probe |
| `indexeddb` | Versioned schema, migrations, transactions, Blobs, quotas, blocked upgrades, reset | Ledger |
| `scientific-visualization` | Honest charts: histograms, SuperPlots, overlays, colour maps, labelled error bars | Quinn, Juno, Wren, Sable |
| `frontend-architecture` | Dependency-free ES modules SPA, routing, state, safe DOM (no innerHTML of user data) | Juno |
| `apple-ui-design` | Apple-inspired visual language: materials, typography, spacing, motion, dark mode | Juno, Sable |
| `ux-accessibility` | HIG flows, states, progressive disclosure, keyboard, WCAG 2.2 AA | Juno, Wren, Sable |
| `browser-testing` | Node unit tests, Playwright in Chromium, fixtures, leak and responsiveness tests | Atlas, Probe |
| `netlify-deployment` | Static publish, netlify.toml headers, caching, CSP for Wasm, previews, rollback | Harbor |
| `technical-documentation` | README, reports, in-app science pages, handoff logs — accurate and sourced | Atlas, Wren, Scribe, Kestrel |
| `ml-evaluation` | When local ML (ONNX Runtime Web) is justified; licences, budgets, acceptance criteria | Nova |

## Research standards (all agents)
Every claim is labelled: **[E]** verified evidence / established consensus (peer-reviewed), **[D]** official documentation,
**[R]** engineering recommendation, **[H]** experimental hypothesis, **[U]** uncertain or unsupported. Sources are never invented;
untested code is never described as tested; synthetic results are always labelled synthetic.
