# Test plan — MicroScope Research Lab

Owner: Probe (qa-engineer). Reviewers: Atlas (orchestrator), Verity (validation-expert). Version: Step 11, 2026-12-03; updated for the final state (Step 13), 2026-12-04 (changed sections are marked "Step 13"; Step 11 counts are kept in test-results.md).
Companion: [test-results.md](test-results.md) (fresh runs of everything below), [known-issues.md](known-issues.md),
[24-risk-register.md](24-risk-register.md), [23-validation-protocol.md](23-validation-protocol.md).

Evidence labels follow the `evidence-standards` skill: **[D]** official documentation, **[R]** engineering recommendation,
**[measured]** produced by a command run in this repository (output in test-results.md), **[U]** uncertain / not verified.
All image data used by the tests is **synthetic** unless stated; no test touches real microscopy data.

This is a research/education tool. A passing suite shows that the code behaves as specified on the fixtures listed here;
it does not show that segmentation counts or morphometry are biologically correct.

## 1. Scope

In scope (all browser-only, no server, no API key, no remote processing):

| Module (architecture.md) | Files under test |
|---|---|
| M1 Vision pipeline (OpenCV.js) | `js/vision/pipeline.js`, `vendor/opencv-4.12.0/opencv.js` |
| M2 Worker + client (promise RPC, watchdog, cancel, pre-flight) | `workers/vision.worker.js`, `js/worker-client.js` |
| M3 IndexedDB archive, PNG label codec, provenance | `js/db.js`, `js/labels.js`, `js/provenance.js` |
| M4 Statistics (replicate-aware) | `js/stats.js` |
| M5 Validation metrics + synthetic validation run | `js/validation.js`, `benchmarks/run-validation.mjs`, `samples/` |
| M6 Method advisor + QC (M9 non-uniformity) | `js/advisor.js`, `qualityMetrics` in the pipeline |
| M7 UI, router, in-app pages, accessibility | `index.html`, `css/app.css`, `js/app.js`, `js/ui/*`, `js/router.js` |
| M8 Deployment config and static serving | `netlify.toml`, `tools/serve.mjs`, `tools/check-*.mjs` |
| M9 Edge Lab, `experiments` store, offline service worker (Step 13: D21-D26) | `js/ui/view-edges.js`, `js/ui/compute-panel.js`, `edgeDetect` in the pipeline, `js/db.js` v4, `sw.js`, `js/sw-register.js`, `js/ui/offline.js` |

Out of scope: the live Netlify site (nothing is deployed; standing instruction; the post-deploy command is `BASE=<origin> node tests/acceptance.browser.mjs` plus `node tools/check-headers.mjs --base <origin>`), Netlify-side behaviour (labelled [U] in docs/17),
real microscopy data, scientific truth of any biological claim.

## 2. Strategy: risk-based, mapped to docs/24

Effort follows (likelihood x impact) in the risk register. The H-impact rows get at least one deterministic automated test
**and** one adversarial probe; M/L rows get at least one automated test or a documented manual/tool check.

| Risk (docs/24) | L / I | Primary tests (automated) | Adversarial / extra | Residual |
|---|---|---|---|---|
| R1 opencv.js fails to load | M / H | `worker.browser` check 1 (init to ready, 4.12.0); e2e "worker becomes ready" | `probe-worker` B (cancel during init), `probe-worker-csp` | Timeout UI path only exercised via watchdog test, not a blocked network [U] |
| R2 Wasm OOM | M / H | `worker.browser` B1/B2/K8 (pre-flight refusals and largest-accepted completions, peak <= 858 MiB), `vision.test` forced heap growth | `probe-worker3 oom efp huge`, `probe-worker2 --big` | Estimate is a calibrated model for this build only (D15 amendment 2); K16: pathological 1-px-object content exceeds it (870.8 MiB vs 856 MiB, measured by Forge/Iris, not part of the automated run) |
| R3 Mat leak | M / M | `vision.test` Mat accounting (every pipeline), leak test x20 + error path; `worker.browser` leak check | `probe-worker-leakblind` (proves heap-length alone is blind, Mat accounting catches an injected leak) | Native allocations outside embind objects are not seen by Mat accounting |
| R4 worker hang | M / M | `worker.browser` watchdog, cancel (reject latency), N2 restart storm, N8 watchdog scaling | `probe-worker` A-K (races, FIFO, exactly-once settlement, dispose) | Real 4096 full-res runs ~64 s vs 167 s watchdog; margin is modelled |
| R5 blocked DB upgrade | M / M | `db.browser` blocked upgrade, versionchange, reset blocked | `probe-ui` U6b/U7c (second tab, blocked banner) | Chromium only (K4) |
| R6 quota exceeded | L / H | `db.browser` storageInfo; `probe-ui` U7a banner at 92 % (injected numbers; adversarial, not in the CI-style run) | none | Real quota exhaustion not reproduced [U] |
| R7 eviction | L / H | `probe-ui` U7b "Projects missing" banner | none | Real browser eviction cannot be triggered in CI |
| R8 corrupted records | L / M | `db.browser` verifyArchive, tamper rejection, atomic saveAnalysis rollback | `probe-db` A/C (two-tab races, delete during export) | |
| R9 stale cache after deploy | M / M | `check-headers` (must-revalidate on app files, immutable on vendor), `check-assets` | none | Post-deploy behaviour at Netlify is PENDING (docs/17 post-deploy list) |
| R10 misleading um values | M / H | `vision.test` calibration (um absent when uncalibrated), `morphometry.test` calibration; advisor "calibration only with a source" | e2e "Not calibrated" notice present | User-supplied calibration correctness is not testable |
| R11 pseudoreplication | H / H | `stats.test` replicateSummary, pseudoreplication guard; e2e "refuse inference with 1 replicate, run with 2" | none | Statistical power/assumptions are outside the tests |
| R12 over-trust in counts | H / H | `pages.test` (circularity callout, retired-rule wording), e2e limitations notice; validation tests (merge case: high Dice, F1 0) | | Wording quality is human-reviewed, not machine-verifiable |
| R13 unsupported formats | H / L | `db.browser` B1 PNG codec rejections; `provenance.test` PNG corruption cases | `probe-db` D (PNG variants) | TIFF unsupported by design |
| R14 CSP blocks Wasm | M / H | `check-headers` exact page and worker CSP; e2e 0 CSP violations; `worker.browser` D2 | `probe-worker-csp` (CSP variants + real netlify.toml headers via serve.mjs) | Netlify applying the toml identically is PENDING |
| R15 malicious import | L / M | `db.browser` N2/N4 (strict validation, proto-pollution keys); e2e hostile project name as text | `probe-db` B (import fuzz, 50 MB name, 200k history), `probe-ui` (hostile imports) | |
| R16 JPEG artifacts | M / M | validation set includes a `jpeg-artifact` condition (`run-validation`) | | Whether the app shows a JPEG import warning is **not asserted by any test** (gap) |

## 3. Test levels and commands

| # | Level | Command | Count (fresh run, see results) | Notes |
|---|---|---|---|---|
| L1 | Unit, Node `node:test` | `node --test "tests/*.test.mjs"` (quote the glob) | **179 in 10 files** (Step 11: 138 in 8) | Step 13: advisor 22, edges 22, morphometry 18, opencv-api 14, pages 20, provenance 21, stats 16, validation-run 4, validation 15, vision 27. Vision tests load the vendored OpenCV.js in Node and spawn subprocesses for forced heap-growth cases. |
| L2 | Browser integration: IndexedDB + PNG labels | `node tests/db.browser.mjs` | **36** (Step 11: 28) | Fresh Chromium context per check; migrations v1 to v2 (hand-built v1), N8 v2 to v3, N9 v3 to v4 (experiments store + 3 indexes); N10-N16 experiments (fields, rollback, export/import, cascade, run geometry, D26 bounded preview) |
| L3 | Browser integration: worker + OpenCV.js | `node tests/worker.browser.mjs` | **42** (Step 11: 30) | RPC, cancel, watchdog, leak, rAF gap, pre-flight, K8 memory-worst cases (~70 s); Step 13 adds E1-E8 (edges RPC, stages, thumbnails, fatal/cancel), S1/S2 (startup and transfer costs), A1/A2 (OpenCV function-list check) |
| L4 | End-to-end, Chromium via `tools/serve.mjs` | `node tests/e2e/e2e.mjs` (optional `BASE=<origin>`) | **32 scenarios** (Step 11: 18) | Fails on any pageerror, CSP violation, console error or third-party request |
| L5 | Single entry point | `node tests/run.mjs [--e2e]` | 4 groups, or **9 groups with `--e2e`** (Step 11: 4) | Exit 0 only if all groups pass. With `--e2e`: unit, db, worker, edges.browser, e2e, troubleshooting, check-sw, acceptance, offline |
| L6 | Adversarial probes | `tests/adversarial/*` (section 5) | informational + counted | Read-only against the app; they report INFO lines, not pass/fail, except `probe-db`, `probe-ui`, wren `check()` |
| L7 | Scientific validation | `node benchmarks/run-validation.mjs` (needs `benchmarks/data/`, generated by `python3 tests/fixtures/generate.py --validation`) | 420 runs + 135 alpha-sweep runs | Determinism check: output file SHA-256 equals the one in docs/validation-report.md |
| L8 | Performance and memory benchmarks | `node benchmarks/bench.mjs`, `bench-worker.mjs`, `mem-peak.mjs <cfg> <W> <H> <maxSide>` | numbers in docs/performance-report.md | Not part of the pass/fail run: timings are environment-relative |
| L9 | Contrast gate (WCAG 2.2) | `node tools/contrast-check.mjs` | **243 checks** (Step 11: 191) | Tokens in both themes, glass and HUD over worst-case backdrops |
| L10 | Header gate | `node tools/check-headers.mjs` | 57 checks (+ `--fixture`, `--base <url>` modes) | Emulates `netlify.toml` via `tools/serve.mjs` |
| L11 | Asset gate | `node tools/check-assets.mjs` | **73 assets crawled** (Step 11: 67) | Every file reached from index.html, the module graph, worker and sample manifest is served with correct type/cache |
| L12 | Data/fixture integrity | `python3 tests/fixtures/generate.py --check samples/MANIFEST.json` and `... benchmarks/data/MANIFEST.json` | 20 and 156 files | SHA-256 of every sample and label |
| L14 | Edge Lab worker facts | `node tests/edges.browser.mjs` | 15 | W1/W2 raw `cv.imread`/`cv.imshow` need DOM classes in a worker; W3-W6 `edgeDetect` with the scoped shims (0 live Mats); M1 main-thread variants |
| L15 | Troubleshooting and recovery | `node tests/troubleshooting.browser.mjs` | 35 scenarios (34 pass, 1 skip: a real Netlify deploy) | 18 failure categories (engine blocked/truncated/CSP/corrupt Wasm, worker crash/hang, corrupt images, size limits, cancel, quota, tampered import, stale cache, offline) with the recovery UI |
| L16 | Offline-first service worker | `node tools/check-sw.mjs` then `node tests/offline.browser.mjs` | 0 FAIL; 13 checks | PRECACHE + ASSET_DIGEST in sync with the app; offline reload/new tab/worker/analysis/edges/IndexedDB; update flow (waiting worker, skipWaiting, other-tab notification, failing-precache install keeps the live cache) |
| L17 | **Step 13 acceptance** (independent) | `node tests/acceptance.browser.mjs` (`BASE=<origin>` post-deploy; `--only=ID`) | 48 checks: 47 PASS, 1 SKIP (not deployed) | One named check per bullet of assignment sections A, C, D and per slide S1-S10; real UI, raw IndexedDB introspection, independent recalculation; writes `docs/acceptance-results.md` |
| L13 | Team/knowledge integrity | `python3 tools/check_team.py`; `python3 knowledge/meta-agent/examples/02_audit_knowledge.py`; `python3 knowledge/docs-writer/examples/02_check_links.py [dirs]` | pass/fail | Relative links only; external links are not checked (K5) |

Test conventions [R]: deterministic seeds (demo 1, test 11-13, tuning 21-23, D6); expected values come from analytic results,
hand calculation or independently counted pixels, never from "whatever the code returned"; every fixed bug has a regression test
named with its bug id (K7, K8, B1, B2, N1-N8 appear in test names); no sleeps in new tests (wait on conditions) [D: Playwright
docs, `knowledge/qa-engineer/docs/01`]; one Chromium context per test for storage isolation.

## 4. Traceability: requirement to test

### 4.1 CLAUDE.md testing, coding and architecture requirements

| Requirement | Test(s) |
|---|---|
| `node tests/run.mjs` covers vision, morphometry, validation, stats, reproducibility, leaks | L1 (`vision`, `morphometry`, `validation`, `validation-run`, `stats`, `provenance`, leak tests inside `vision.test`), L5 |
| `node tests/e2e/e2e.mjs` Playwright Chromium against `tools/serve.mjs` (Netlify headers emulated) | L4 (all 32); L10 asserts the same header rules |
| Never report a pass without output | test-results.md quotes verbatim summaries and links raw command lines |
| OpenCV.js runs only in the Web Worker | `worker.browser` check 1 + 8 (main-thread max rAF gap 16.8 ms during 2048-px analysis); `check-assets` (every asset incl. opencv.js is reachable and served); `check-headers` D1 audit. Step 13: acceptance C2/S4 assert `window.cv`/`Module` undefined, no DOM in the worker, and zero main-thread `WebAssembly.instantiate/compile` calls |
| Shared pure pipeline used by Node tests and the worker | `vision.test` runs `js/vision/pipeline.js` in Node; `worker.browser` runs the same file in Chromium; `worker.browser` also checks that the same 2048-px image gives identical counts on a fresh worker (1467 / 1467) |
| One persistent worker, promise RPC, watchdog, cancel = terminate + respawn | `worker.browser` cancel, watchdog, N2 (42 synchronous restarts spawn one worker); `probe-worker` A-K; `probe-ui` U5 (at most 1 live worker after restart storm) |
| IndexedDB `microscope-lab`, versioned schema + migrations, originals immutable + SHA-256 | `db.browser` v1 to v2, N8 v2 to v3 and N9 v3 to v4 migrations (current schema is **v4**, 8 stores), CRUD with immutable originals, verifyArchive, tamper rejection; acceptance A4 (stored SHA-256 == file on disk after analysis/export/import) and D7 (raw v1/v2/v3 fixtures migrate to v4 with data intact); `provenance.test` sha256 vectors |
| Netlify static: `publish = "."`, no build, no env vars, no backend, no API key | `check-headers` + docs/step-10 items 1, 23; no test can prove absence of a backend beyond `check-assets` + no third-party request check in e2e/`probe-ui` |
| Every `cv.Mat`/`MatVector`/`CLAHE` deleted in `finally` | `vision.test` "Mat accounting: zero live OpenCV objects ... every pipeline and option", "leak test (error path)"; `worker.browser` leak check (33,668 tracked objects, live 0); `probe-worker-leakblind` |
| Originals immutable | `db.browser` CRUD check; `vision.test` "intensity is measured on the unprocessed channel" |
| Statistics are replicate-aware | `stats.test` (replicateSummary, compareGroups, pseudoreplication guard); e2e statistics scenario (1 replicate refused, 2 run); D8 |
| No `innerHTML` with user data | `pages.test` source scan for HTML sinks; e2e "hostile project name rendered as text"; `probe-ui` hostile names/metadata/filenames through every view |
| Scientific limitations visible in app + docs | e2e "limitations notice" in app load; e2e "science pages ... limitations link"; `pages.test` (limitations wording); [R] docs wording is reviewed by humans |
| Not a diagnostic tool; no biological/clinical claims | `advisor.test` "never claims suitability and never returns high confidence"; `pages.test` wording checks; human review for the rest |
| Data privacy: no analytics / third-party requests | e2e `problems` collector fails on any non-origin http(s) request; `probe-ui` "THIRD-PARTY request" check on every view; `check-assets` crawl is same-origin only |
| Citation requirements, no fabricated DOIs | `pages.test` "all 52 publications of docs/19 listed, URLs verbatim from docs/19"; link check L13 (relative only; K5) |
| Export packages warn about metadata | [U] no automated assertion of the warning text; covered by e2e export/import round trip only (section 7) |

### 4.2 Decisions D1-D26 (docs/decision-log.md; Step 13 rows D21-D26 added)

| Decision | Test(s) | Status |
|---|---|---|
| D1 SINGLE_FILE OpenCV.js, no `.wasm` file | `check-headers` ("opencv.wasm absent", 404, runtime sources never reference it) | covered |
| D2 strict page CSP, worker CSP with `'wasm-unsafe-eval' 'unsafe-eval'` | `check-headers` exact CSPs; `probe-worker-csp` variants; e2e 0 CSP violations | covered |
| D3 object match IoU strictly > 0.5 | `validation.test` regression "IoU exactly 0.5 is NOT a match" | covered |
| D4 no ML model in core | no test (absence): `check-assets` shows no model files are served | covered by absence only |
| D5 `evaluate(pred, ref, {width, height, tolerance})` contract | `validation.test` exports/contract, boundaryF1 tests | covered |
| D6 seed splits | `validation-run.test` ("refuses a variant pipeline on the test split"); `run-validation` split logic | covered |
| D7 picker states for id-less routes | e2e "picker states for routes without ids" | covered |
| D8 >= 2 replicates per group for inference | `stats.test`, e2e statistics scenario | covered |
| D9 major/minor axes | `morphometry.test` D9 (4 tests), `vision.test` D9/D10 | covered |
| D10 pixel-based solidity | `morphometry.test` D10 (6), `vision.test` | covered |
| D11 watershed markers with rescue | `vision.test` D11 (4), `morphometry.test` D11 | covered |
| D12 Meyer in-mask flood | `vision.test` D12 (6) incl. symmetric pair split | covered |
| D13 octagon top-hat | `vision.test` D13 (octagon vs exact, max abs diff 2 grey levels) | covered |
| D14 pipelineVersion (1.1.0 at Step 11, **1.2.0 now** with `edgeDetect`) | `vision.test` exports/version; `worker.browser` check 1 (pipeline 1.2.0); `run-validation` stores version; `validation-run.test` compares against `validation-1.2.0.json` | covered |
| D15 (+2 amendments) memory guard-rails | `worker.browser` B2 + K8 (boundaries, refusals, six memory-worst completions); `probe-worker3 huge oom` | covered |
| D16 advisor rule B1 removed | `advisor.test` D16 | covered |
| D17 M9 non-uniformity | `advisor.test` C1 (boundaries, defensive), `vision.test` D17 (offset/gain invariant), `lumen/nu/m9_conformance.mjs` | covered |
| D18 top-hat opening on Gaussian sigma 2 copy | `vision.test` D18 (7) | covered |
| D19 versioned vendor path (now also the SW cache key input) | implemented in Step 11: OpenCV.js at `vendor/opencv-4.12.0/`, all references moved; SHA-256 pin assertion added to `tools/check-headers.mjs` and `tools/check-assets.mjs` (N5); full re-run in test-results.md (all green on the D19 tree) | covered |
| D21 match the masterclass slides in full | slide traceability 4.5 (S1-S10) and `acceptance` (L17) | covered |
| D22 Edge Lab five-step pipeline | `edges.test` (22), `edges.browser` (15), `worker.browser` E1-E8, e2e mission scenarios, acceptance S6/S7 (call trace imread, cvtColor, GaussianBlur, Canny, imshow; thresholds change edges; 0 live Mats) | covered |
| D23 IndexedDB v4 `experiments` | `db.browser` N9-N16; acceptance S8 (keyPath `id`, index `byCreatedAt`, in-transaction rollback), D6, D7 | covered |
| D24 offline-first service worker | `check-sw` + `offline.browser` (13); `troubleshooting` cats 14, 19; acceptance S9 (Cache API, cache first: 0 server requests online, offline reopen, compare) | covered |
| D25 two governing sources | acceptance suite covers assignment A/C/D and slides S1-S10 (4.5, 4.6) | covered |
| D26 experiment `imageBlob` is a bounded preview | `db.browser` N16; e2e "D26 ... export grows by far less than 3x"; acceptance A16 (preview hash, `imageSha256` == archived original, longer side <= 512) | covered |
| D20 border/small exclusion stays opt-in | `vision.test` removeBorder (drop vs flag); `pages.test` "morphometry page states the default-off border/small exclusion and the 30-px small flag" | covered |

### 4.3 Accessibility (WCAG 2.2 AA) and UX

| Item | Test(s) | Gap |
|---|---|---|
| 1.4.3 text contrast, 1.4.11 non-text contrast (both themes, glass, HUD, data palette halo) | `contrast-check` 191 checks | Tokens only; rendered pixels are not sampled |
| 1.4.10 reflow at 320 CSS px | e2e "reflow at 320 px: no horizontal page scroll on any route"; acceptance A2 (13 routes) | Only horizontal scroll is tested, not text clipping |
| 2.1.1 keyboard / 2.4.3 focus order | e2e keyboard nav of main nav, focus lands on h1; `wren` t1-t26 exploratory audits (`lib.mjs` AUDIT) | No full keyboard-only workflow test (annotation is out of scope, K12) |
| 1.3.1 / 2.4.6 landmarks and headings (one h1) | e2e app load, science pages, picker states | |
| 4.1.3 status messages, dialogs | e2e dialog focus/validation; `probe-ui` banners | No screen-reader run [U] |
| Dark mode, reduced motion | `contrast-check` (tokens in both dark blocks must be identical); Step 13: acceptance A2 emulates `prefers-color-scheme` light/dark (computed colours differ as expected) and `prefers-reduced-motion` (reported, informational) | `[data-theme]` attribute path and rendered-pixel contrast still not sampled |
| 2.5.8 target size | none | **Not tested** |

### 4.4 Security, CSP, privacy

| Item | Test(s) |
|---|---|
| Page CSP strict (no inline script/style, no eval) | `check-headers` exact CSP; e2e 0 CSP violations; `index.html` source checks in docs/step-10 |
| Worker CSP scoped to `/workers/*` | `check-headers`; `probe-worker-csp` ("worker = page CSP" variant is refused as designed; D2 variants initialise and analyse) |
| nosniff, Referrer-Policy, Permissions-Policy on every path, no header set by two rules | `check-headers` security and overlap audits (the overlap detector is itself tested against a deliberately bad config) |
| MIME types (.mjs, .json, .png) | `check-headers`, `check-assets` |
| Path traversal blocked by the local server | `check-headers` ("..%2f ... -> 403") |
| Hostile import packages, proto-pollution, huge strings | `probe-db` B (import fuzz), `db.browser` N2/N4 |
| No third-party requests, no analytics | e2e and `probe-ui` collectors; `check-assets` |
| No secrets in tracked files | not part of the suite; one-off audit in docs/step-10 item 16 |

### 4.5 Masterclass slides S1-S10 (docs/notes/masterclass-slides.md; Step 13)

All rows are checked by `node tests/acceptance.browser.mjs` (L17) in Chromium through the real UI; supporting lower-level tests in the last column.

| Slide | Requirement | Acceptance check | Supporting tests |
|---|---|---|---|
| S1 | Wasm, IndexedDB, OpenCV.js all visibly used | S1: compute panel names the three layers; worker runs OpenCV 4.12.0 as WebAssembly; `microscope-lab@4` stores listed | `worker.browser` check 1 |
| S2 | No upload; local edge outline; saved locally; offline reopen | S2: 0 third-party, 0 non-GET, 0 body-carrying requests over the whole run, CSP blocks a deliberate fetch/beacon; depends on S7, S8, S9, S10 | e2e third-party collector; `probe-ui` |
| S3 | JavaScript orchestrates the three | S3: traced round trip JS to worker/Wasm to JS to IndexedDB (record carries `opencv`, thresholds, timings) | e2e mission scenarios |
| S4 | JS-Wasm split; UI never in Wasm | S4: no DOM in worker or pipeline sources, worker globals, 0 main-thread Wasm calls, split explained in the app | `pages.test` browser-computer page |
| S5 | Measure startup, copy/transfer, per-step ms; show them | S5: panel metrics are numbers and agree with independent wall-clock/worker-clock measurements | `worker.browser` S1/S2 |
| S6 | Readiness waits; cv.Mat to canvas; verified function list; edges are clues | S6: opencv.js delayed 3 s (UI waits, then runs by itself), canvas == worker edge map, 43 listed functions exist in the build, callout present | `opencv-api.test`, `edges.browser` W1-W6 |
| S7 | Exactly imread, cvtColor, GaussianBlur, Canny, imshow; thresholds; every Mat deleted | S7: worker cv.* call trace, io/stages/timings, edge fraction falls as thresholds rise, square gives 396 edge pixels, Mat accounting 0 live | `edges.test`, `worker.browser` E4 |
| S8 | `experiments` store fields + `createdAt` index; transactions; export as backup | S8: raw introspection, `IDBKeyRange` search on the index, in-transaction rollback, export carries experiments | `db.browser` N9-N16 |
| S9 | Service worker + Cache API, cache first, offline reopen, reopen + compare | S9: 73 cached files, 0 server requests on online reload, offline compute/save/compare, new tab offline | `check-sw`, `offline.browser`, `troubleshooting` cat 14/19 |
| S10 | Full mission loop incl. offline | S10: 3 photos, threshold change, save, reload, offline, improve, compare, export, 0 third-party requests | e2e "mission 1/4 ... 4/4" |

### 4.6 Assignment sections A, C, D (docs/notes/step-13-assignment.md; Step 13)

| Section | Bullets to acceptance IDs (see `docs/acceptance-results.md` for each evidence line) |
|---|---|
| A Application | A1 opens in Chrome (A1-live SKIP until deployed), A2 accessible (automated subset, not a WCAG audit) + A2b polish, A3 upload, A4 originals preserved, A5 preprocessing, A6 three or more segmentation approaches compared, A7 morphometry, A8 quality, A9 visualisation, A10 reference masks, A11 metrics correct, A12 statistics documented + A12b replicate gating, A13 metadata, A14 settings saved and reproduced, A15 persistence after refresh, A16 export, A17 reset and recovery |
| C WebAssembly | C1 OpenCV.js loads, C2 heavy work in a worker, C3 responsiveness (rAF gaps), C4 memory monitoring, C5 worker failures, C6 cancellation and recovery |
| D IndexedDB | D1 images, D2 masks, D3 measurements, D4 metadata, D5 configurations, D6 experiments (persistence across a browser restart), D7 versioning and v1/v2/v3 to v4 migrations, D8 blocked upgrades, D9 export and restoration, D10 safe reset |

Sections B, E, F, G, H are outside this plan (documentation and repository audits).

## 5. Adversarial probe catalogue (`tests/adversarial/`)

| Script | Targets | Output type |
|---|---|---|
| `probe-db.mjs` | two-tab concurrency, import fuzz, PNG decoder variants | PASS/INFO lines, 10 PASS |
| `probe-db2.mjs` | metadata validation, export size limit, history flood | JSON summary |
| `probe-worker.mjs` | cancel/restart races, FIFO order, exactly-once settlement, watchdog sweep, dispose, transfer semantics | 11 INFO |
| `probe-worker2.mjs [--big]` | odd/huge inputs, hostile config, deep nesting, prototype pollution | 8 INFO |
| `probe-worker3.mjs [oom efp huge ...]` | OOM poisoning and recovery, `exceptionFromPtr` crash, huge allocations | INFO |
| `probe-worker-csp.mjs` | worker CSP variants, real `netlify.toml` headers | 9 INFO |
| `probe-worker-leakblind.mjs` | is the heap-length leak criterion able to see a leak | text verdict |
| `probe-ui.mjs` | hostile data through every view, restart storm, banners (quota, eviction, blocked), reset, offline | PASS/FAIL, 46 PASS |
| `lumen/nu/*` + `m9_conformance.mjs` | illumination metric design and conformance (needs scratch data: `gen_nu.py` then `decode_nu.py`, then `LUMEN_RAW=<scratch>/raw` for `p2/p3/p4/p9`) | text |
| `lumen/p*.mjs` | tuning-era probes (config hashes, watershed variants, top-hat approximations) | text; `p2,p3,p4,p9` need a raw dataset not shipped in the repo |
| `euler/probe1-6.cjs` | shape descriptors against analytic values | text |
| `wren/t1-t26.mjs` | UX/accessibility explorations (need `BASE=http://127.0.0.1:44125/` served by `tools/serve.mjs --port 44125`) | PASS/FAIL or dumps |

Step 13: re-run and recorded in test-results.md F5: `probe-db`, `probe-db2`, `probe-worker`, `probe-worker2`, `probe-worker3 oom|efp|huge`, `probe-worker-csp`, `probe-worker-leakblind`, `probe-ui` (all exit 0). `lumen/*`, `lumen-n7/*`, `euler/*`, `wren/*`, `wren-rework/*` are historical explorations, last run in Step 11 or earlier and not part of any gate.

All adversarial scripts derive the repository root from `import.meta.url` / `__dirname` (K15 fixed in Step 11). They accept no
absolute paths; scratch data goes to a caller-chosen directory or `os.tmpdir()`.

## 6. Entry and exit criteria

Entry (before a test cycle):
1. Working tree state recorded (`git rev-parse --short HEAD`, `git status --short`); no other agent is editing `js/`, `workers/`, `css/`, `index.html` during the run [R].
2. Node >= 22, Playwright with its Chromium installed globally (no `playwright install`), Python 3 with the standard library plus the packages the fixture generator imports.
3. `benchmarks/data/` generated (gitignored) when L7 is in scope.

Exit (a build is "test-green" only if all hold):
1. `node tests/run.mjs --e2e` exits 0 (**9 groups** in Step 13: unit, db, worker, edges.browser, e2e, troubleshooting, check-sw, acceptance, offline).
2. E2E passes 3 consecutive runs (flake gate); any intermittent failure is recorded as a flaky test with root cause or marked [U].
3. L9, L10, L11, L12, L16 (`check-sw`) and `check_team.py` exit 0; link check reports 0 broken relative links.
4. Validation re-run reproduces the committed `benchmarks/results/validation-1.2.0.json` SHA-256 (determinism; `validation-report.md` quotes it).
5. No adversarial probe reports FAIL; INFO findings are triaged into known-issues.md.
6. Each failing test has a root cause, owner, fix and retest (browser-testing skill); no skipped test hides a failure.
7. The acceptance suite reports no FAIL (SKIPs are listed with the command that would run them); after a deploy, `BASE=<origin> node tests/acceptance.browser.mjs` and `node tools/check-headers.mjs --base <origin>` must pass too.
8. docs/validation-report.md, performance-report.md and known-issues.md agree with the fresh numbers; discrepancies are listed in test-results.md section 7.

## 7. Environment

| Item | Value |
|---|---|
| Browser | **Chromium 158.0.8127.36 (Playwright, headless) only** |
| Node | v22.23.5 |
| Python | 3.13 |
| Machine | cloud VM, 4 cores, ~16 GB RAM, Linux 6.18.44-fc-v1252 |
| Server | `tools/serve.mjs` (applies the 12 `[[headers]]` rules of `netlify.toml`) |

Headless timing is not user timing; performance numbers are relative comparisons within one environment [D: knowledge/qa-engineer/docs/04].

## 8. What is NOT tested, and why

| Not tested | Why | Tracking |
|---|---|---|
| Firefox, Safari (and mobile browsers) | Only Chromium is installed in the sandbox; IndexedDB, worker and Wasm-memory behaviour may differ | K4 (open) |
| The live Netlify site, header behaviour at the CDN, compression, ETag validators | Nothing is deployed (standing instruction); `check-headers --base` and `check-assets --base` exist and were exercised only against a local origin | docs/step-10 items 12, 19; post-deploy list in docs/17 |
| External links | Sandbox proxy blocks doc hosts; link checker is relative-only | K5 |
| Real microscopy images | None bundled (licence/provenance); every accuracy number is synthetic | docs/20, K10 |
| Full WCAG audit, screen readers, touch/target size, `[data-theme]` attribute path | Acceptance A2 is an automated subset only (landmarks, names, keyboard path, focus indicator, 320 px reflow, light/dark, contrast tokens) | section 4.3 (gap) |
| Real IndexedDB quota exhaustion and storage eviction | Cannot be triggered deterministically; banners are tested with injected numbers | R6, R7 |
| Export/import above ~400 MiB | Documented limit with a named error; streaming export is future work | K6 |
| Multi-threaded or SIMD Wasm | The vendored build is single-threaded | docs/14 |
| Memory behaviour on devices with less RAM than the VM | Cannot be emulated; 1024 MiB Wasm ceiling is tested instead | docs/performance-report.md |
| Annotation canvas | Feature not implemented | K12 |
| Print stylesheet, i18n, RTL | Not in scope of the product | |
| Statistical correctness beyond the unit cases (power, assumptions, multiplicity beyond Holm) | Scientific review, not a test | docs/10 |
| Firefox/Safari service-worker and Cache API behaviour | Chromium only | K4 |
| JPEG import warning and export-metadata warning text | The export dialog warning is asserted by acceptance A16; no assertion for a JPEG import warning | section 4.1 |
