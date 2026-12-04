# Final audit, Step 13 (Kestrel, meta-agent)

**Scope:** assignment sections B, E, F, G; a slide-by-slide audit of masterclass slides S1 to S10 from the documentation and code side
(Probe audits the UI side in parallel). Sections A, C, D, H are outside this audit; where a test of mine touches them it is
listed as supporting evidence only.
**Governing sources:** `docs/notes/step-13-assignment.md` (earlier claims not trusted; everything re-verified) and
`docs/notes/masterclass-slides.md` (owner: partial does not count; CLAUDE.md "User instructions on requirements").
**Tree audited:** HEAD `88a604a` = `origin/main` = `origin/claude/gracious-ritchie-gqj8mp` (`git ls-remote origin`, this session, 2026-12-04).
**Environment:** Linux 6.18, Node 22 (as used by the repo tools), Playwright Chromium 158.0.8127.36, vendored OpenCV.js 4.12.0.
No app code, precached file or commit was changed by this audit; the only new file is this report.
Evidence labels: [measured] = a command I ran this session; `file:line` = read this session. All data are **synthetic** unless stated.
Research/education tool; not a diagnostic device.

## 0. Verdict

**NOT READY to be declared complete.** The application, the computer-vision core, the persistence layer, the offline mechanism and
the validation numbers all re-verify. The remaining defects are in the documentation record and the process record, and one
masterclass slide is only partly met in the UI. Strict reading (partial does not count) gives these **non-PASS** items:

| # | Area | Verdict | One-line reason |
|---|---|---|---|
| N1 | E, literature | **FAIL** (claim), library itself PASS | `docs/19` says "52 verified publications"; it holds **50** numbered entries (ids 1 to 20 and 22 to 51; `[21]` absent), 50 distinct DOIs |
| N2 | B, API verified | **PARTIAL** | `docs/13` cites `tests/opencv-api.test.mjs` and `tools/probe-opencv.mjs`; neither exists, and neither ever existed in git history. The facts themselves re-measure correctly |
| N3 | B, reference comparison | **PARTIAL** (numbers PASS) | Re-run reproduces every metric of `validation-1.2.0.json`; only the stored `pipelineSha256` is stale (pipeline.js was edited afterwards for thumbnails) |
| N4 | B, maths | **PARTIAL** (minor) | `docs/22` section 1 says `blurSigma=0` means sigma = 0.3((k-1)/2-1)+0.8 for every k; measured, k = 3, 5, 7 use OpenCV fixed tables. `docs/edge-lab-science.md` 1.4 discloses this, `docs/22` does not |
| N5 | E, limitations | **PARTIAL** | `docs/limitations.md` (the central register) has no entry for the Edge Lab, offline mode or the service worker. They are disclosed in `docs/edge-lab-science.md` and in-app, not in the register |
| N6 | F, hand-off log | **PARTIAL** | Row 116 is missing (rows run 1 to 115 and 117 to 122; 121 rows, not 1 to 121) although code and docs cite "row 116". Git cannot show which agent ran (119 of 120 commits are authored "Claude") |
| N7 | F, peer reviews | **PARTIAL** | `docs/reviews/` holds 3 documents. Rework deliverables (rows 107 to 121) were accepted by Atlas re-running tests; no matrix-reviewer review is logged for them |
| N8 | F, "reads knowledge first" | **PARTIAL (not provable)** | Instructed in 16/16 agent files; runtime compliance cannot be proven from the repository |
| N9 | G, repository docs | **PARTIAL** | README and several docs are stale after the rework (schema "3", no Edge Lab, no offline, test counts 138). `docs/troubleshooting.md` tells users to expect IndexedDB version 3 |
| N10 | G, repository | **PARTIAL** | Untracked `tests/acceptance.browser.mjs` exists in the working tree (not mine; Probe's). Not on `origin/main` |
| N11 | Slide S6 | **PARTIAL** | The app does not show a verified, build-dependent function list; it exists in `docs/13` and one line on the Segmentation page |
| N12 | Outside scope, flagged | **FAIL / open** | Section H: no final academic report and no final submission checklist exist in `docs/` (only a PowerPoint brief). No live Netlify URL (deployment deliberately deferred by the owner's standing instruction) |

Note on N12: when I scanned `docs/` no final report existed; an untracked `docs/final-report.md` appeared in the working tree at the end of my
session (not written by me, not on `origin/main`, not audited here). N12 and N10 stand until it is reviewed and committed.

Everything else audited below is PASS. Fix order by owner value: N9 + N12 (README / final report), N1, N6/N7, N5, N11, N2, N4, N3.

## 1. Section B, computer vision

| Bullet | Verdict | Evidence |
|---|---|---|
| OpenCV.js performs genuine computer vision | **PASS** | `grep -on 'cv\.[A-Za-z_0-9]*' js/vision/pipeline.js` [measured]: `imread`, `imshow`, `matFromImageData`, `matFromArray`, `cvtColor`, `GaussianBlur`, `medianBlur`, `bilateralFilter`, `resize` (INTER_AREA), `Canny`, `Sobel`, `threshold` (Otsu, Triangle), `adaptiveThreshold`, `morphologyEx`, `erode`, `dilate`, `getStructuringElement`, `bitwise_not`, `subtract`, `add`, `divide`, `minMaxLoc`, `meanStdDev`, `mean`, `countNonZero`, `floodFill`, `copyMakeBorder`, `findContours`, `contourArea`, `arcLength`, `convexHull`, `fillConvexPoly`, `distanceTransform`, `connectedComponents`, `connectedComponentsWithStats`, `watershed`, `getBuildInformation`, classes `Mat`, `MatVector`, `CLAHE`. `edgeDetect` (`js/vision/pipeline.js:949-1057`) calls `cv.imread` or `cv.matFromImageData`, then `cvtColor(RGBA2GRAY)`, `resize`, `GaussianBlur`, `Canny`, `countNonZero`, `cv.imshow`. Moments and axis lengths are computed in JS from pixel sets (`pipeline.js:485,500`), not by `cv.moments`: OpenCV does the pixel operations, not every measurement |
| Actual API availability verified | **PARTIAL** (N2) | Re-measured against the vendored build with my own script [measured]: `createCLAHE` undefined, `CLAHE` function, `extractChannel` undefined, `fastNlMeansDenoising` undefined, `connectedComponentsWithAlgorithm` undefined; `watershed`, `distanceTransform`, `findContours`, `moments`, `HuMoments`, `floodFill`, `equalizeHist`, `bilateralFilter`, `Sobel`, `Canny`, `imread`, `imshow` are functions; `cv.VERSION` undefined while `getBuildInformation()` gives 4.12.0; `mat.clone()` shares pixels (same `byteOffset`) while `copyTo` is deep. All match the `docs/13` table. Defect: `docs/13:10-11` names `tests/opencv-api.test.mjs` and `tools/probe-opencv.mjs`; `ls` fails and `git log --all -- <both>` is empty |
| Documented mathematical foundations | **PARTIAL** (N4) | `docs/22` has 195 lines including the Canny section (`docs/22:14-55`: Gaussian, Sobel, magnitude L1/L2, non-maximum suppression, hysteresis, monotonicity). Re-measured [measured]: a 0 to 200 step gives edges at `high` 799 (20 px) and none at 801, i.e. abs(Gx) = 4h = 800 as stated (item 2); a 30x30 square gives **116** edge pixels as stated. Defect: with `blurSigma = 0` the k = 5 weights measured `0.0625 0.25 0.375 0.25 0.0625` (binomial table) versus `0.0708 0.2445 0.3695 0.2445 0.0708` for sigma = 1.1; k = 3 gave `0.25 0.5 0.25` versus `0.239 0.522 0.239` for sigma = 0.8. So the formula in `docs/22:23-25` is approximate for k <= 7 (the Edge Lab default is k = 5). `docs/edge-lab-science.md:104-107` says "within <= 3 grey levels ... fixed small-kernel tables". I did not verify the "<= 3 grey levels" figure |
| Tested using known inputs | **PASS** | `node --test "tests/*.test.mjs"` [measured]: `# tests 159 / pass 159 / fail 0` (per file: advisor 22, edges 16, morphometry 18, pages 20, provenance 21, stats 16, validation-run 4, validation 15, vision 27 = 159). Browser suites [measured]: `tests/edges.browser.mjs` 15/15, `tests/worker.browser.mjs` 40/40, `tests/db.browser.mjs` 34 passed, 0 failed. Known-input examples: 116-px ring, step edge, exact synthetic masks (`samples/MANIFEST.json` test passes) |
| Segmentation compared with reference data | **PASS** (synthetic only) | `node benchmarks/run-validation.mjs --out <scratch>/val-rerun` [measured]: exit 0, "420 runs + 135 alpha-sweep runs". JSON compared leaf by leaf with `benchmarks/results/validation-1.2.0.json`: **1 differing leaf in the whole file**, `/pipelineSha256`. `validation-1.1.0.json` vs `1.2.0.json` differ only in `pipelineVersion` and `pipelineSha256`. All metrics reproduce. Caveats (N3): the stored hash `1cb2e900...` is the pipeline at commit `38e3f14`; current `pipeline.js` is `6913df6f...` after the thumbnail commit `0d35233`, which changed only `edgeDetect` helpers. `docs/validation-report.md` is titled "pipeline 1.1.0" and quotes the 1.1.0 file hash. Test data are SIMCEP-style **synthetic** (stated in the report header). No real annotated image has been validated (README states it) |
| Failure cases and limitations documented | **PASS** | `docs/validation-report.md:132` "Failure modes (with example images)" (merged touching nuclei: touching_s11 7 merges, objF1 0.725; brightfield-like objF1 0.000 without `invert`), `:143` "Limitations (read before quoting any number)", `:424` worst-images table; `docs/limitations.md` L1 to L26; `docs/edge-lab-science.md` states edges are clues, not segmentation |
| Every `cv.Mat` released | **PASS** | Audit grep [measured]: every allocation form (`new cv.Mat`, `new cv.MatVector`, `new cv.CLAHE`, `matFromImageData`, `matFromArray`, `cv.imread`, `getStructuringElement`) is wrapped in the scope tracker `t(...)` (`pipeline.js:89-99`); the only unwrapped matches of my allocation regex are 5 comment lines (826, 878, 941, 983, 984). `t.free()` is in `finally` at `pipeline.js:561, 653, 739, 806, 820, 900, 933, 1054` (`edgeDetect` at 1054; `stepThumbnail` at 933 deletes its own temporaries). No `new cv.*` or `matFrom*` outside `pipeline.js` in `js/` or `workers/`. Mat-accounting tests (Proxy over `cv`; every created object must report `isDeleted()`): unit tests 34, 37, 150, 151, 152 pass, including error injection and thumbnails; browser `W4d` "0 live, tracked 7" and `M1c` "0 live" pass. Honest limit: the Proxy tracks objects that pass through `cv`; a leak in a path no test exercises would not be seen |

## 2. Section E, scientific research

| Bullet | Verdict | Evidence |
|---|---|---|
| Substantial technical documentation | **PASS** | 27 numbered docs (`docs/00` to `25` plus `19b`, 24,669 words), 53 entries in `docs/`, 16 agent knowledge folders (16,614 words; `AUDIT PASS: 16 agent folders, 0 fail(s), 2 warning(s)`). Link check [measured]: `Checked 51 files, 277 relative links; 0 broken` |
| Peer-reviewed literature referenced | **FAIL for the "52" claim** (N1), library PASS | [measured] `grep -oE '\*\*\[[0-9]+\]\*\*' docs/19-literature-review.md`: ids 1..20 and 22..51, no duplicates = **50 entries**; 50 distinct DOIs in the file. Header and line 4 say 52. `git log -S'52 verified'` shows the header edit in `221383d` (Canny, 51 to 52) on top of a count that was already off by one (`[21]` never existed in the file; `docs/19b` has no row 21 either). The target of at least 25 is met. DOIs were not re-resolved online this session; the repo's own verification log `docs/19b` was read, and the Step 11 scan in `knowledge/meta-agent/docs/03` records every in-repo DOI as present in docs/19, 19b or SOURCES.md |
| Dataset sources and licences documented | **PASS** | `docs/20-dataset-catalog.md` (BBBC038/039/005 CC0, Cell Tracking Challenge permission needed, IDR per study, MSRL synthetic MIT); licence facts logged in `docs/19b` "Datasets" with the wording seen; `samples/README.md:34-40` (MIT, generated, SHA-256 per file); why real data is not bundled is stated in `docs/20` |
| Segmentation algorithms compared | **PASS** | `docs/21` (12 approaches, decision matrix) and 10 frozen pipelines scored in `benchmarks/results/validation-1.2.0.json` (re-run reproduces); Compare module in the app (README) |
| Mathematical definitions | **PASS** with N4 | `docs/22` (195 lines: filtering, edge detection, histograms, thresholds, morphology, distance transform, moments, shape descriptors, grid biases, validation, statistics) |
| Validation methodology | **PASS** | `docs/23-validation-protocol.md` (frozen configs, tuning split seeds 21 to 23 vs test split 11 to 13, object F1 at IoU > 0.5, DSB AP, bootstrap), `docs/validation-report.md` section 1 gives the exact reproduce command |
| Statistical assumptions explained | **PASS** | `docs/10:27-38` (Welch: approximately normal replicate means, unequal variances allowed; Mann-Whitney; Holm); `js/stats.js:5` experimental unit is the biological replicate; `js/stats.js:282-283` warnings for fewer than 3 replicates; `tests/stats.test.mjs` 16 pass |
| Biological vs technical replication distinguished | **PASS** | `docs/11:8-9` (table of both), `docs/10:16-24` pseudoreplication, `techReplicate` field, "n = 3 biological replicates (2,714 objects)" display rule, `js/stats.js:232` collapse to one value per (group, biological replicate) |
| Limitations and uncertainties disclosed | **PARTIAL** (N5) | `docs/limitations.md` L1 to L26, `docs/18`, `docs/24` risk register, `docs/25`, in-app "Limitations" page (`js/ui/pages.js:978-985`), CLAUDE.md. Gap: `grep -ni 'offline\|service worker\|edge' docs/limitations.md` returns only unrelated "image edge" lines (69, 71, 85, 220): no Edge Lab, experiments-store or offline limitation is in the register |
| No unsupported biological or clinical claims | **PASS** | `grep -rniE 'diagnos\|clinical\|cancer\|malignan\|patient' js index.html`: every hit is a disclaimer ("not a diagnostic tool", "not designed for identifiable patient data", `pages.js:102,133,140,978-985`; `index.html:7,55`) or a code comment. `grep` for "significant", "proves", "treatment works" in `js/` finds only the rule "No 'significant' without the test, n, effect size and CI" (`pages.js:902`). In `docs/` the only matches are rules forbidding such wording (`docs/ux-flows.md:640`) |

## 3. Section F, agent system

| Bullet | Verdict | Evidence |
|---|---|---|
| Every required expert exists | **PASS** | 16 files in `.claude/agents/`; `python3 tools/check_team.py` gives `TEAM CHECK PASS` [measured]; it checks name, skills, model, non-empty knowledge docs/examples and matrix reviewers |
| Appropriate model | **PASS** | opus (7): opencv, wasm, microscopy-segmentation, morphology, validation, statistics, orchestrator; sonnet (7): frontend, indexeddb, ml-evaluation, qa, ui-designer, ux-designer, meta; haiku (2): docs-writer, netlify-deploy. Rationale per agent in `docs/agent-brains.md`. Whether the allocation is optimal is a judgement [R] |
| Distinct name and personality | **PASS** | 16 distinct names (Atlas, Euler, Forge, Harbor, Iris, Juno, Kestrel, Ledger, Lumen, Nova, Probe, Quinn, Sable, Scribe, Verity, Wren); 16 distinct personality lines [measured from `## Personality` of each file] |
| Relevant skills | **PASS** | 2 to 6 skills each, resolved by `check_team.py`; 24 `SKILL.md` files [measured]. Relevance is a judgement; no agent lacks its domain skill |
| Knowledge folder per agent | **PASS** | 16 folders, docs 2 to 4 and examples 2 to 7 each [measured]; `02_audit_knowledge.py`: 0 fail, 2 warnings (example count outside 2 to 3 for frontend-engineer and ux-designer-apple-hig; accepted) |
| Source-linked documentation and examples | **PASS** | Audit rule A2 (every note has an http(s) source link) is enforced by the script. I did not re-run all knowledge examples (only `02_audit_knowledge.py` and `check_team.py`), so "all examples were run" is not independently confirmed |
| Every agent reads its knowledge before answering | **PARTIAL, not provable** (N8) | `grep -c 'Read every relevant file in your knowledge folder'` is 1 in each of the 16 agent files. This is an instruction. Nothing in the repository can show that a run actually read the files |
| Orchestrator coordinates the team | **PASS** with caveat | `.claude/agents/orchestrator.md`, `docs/team-protocol.md`; hand-off rows show parallel launches (rows 2 to 4, 107). Caveat: the log says its rows are real subagent runs; git shows 119 commits by "Claude" and 1 by the owner, with the agent named only in commit messages, so agent identity per run is not independently verifiable |
| Peer reviews documented | **PARTIAL** (N7) | `docs/reviews/`: `forge-deploy-config.md`, `iris-preflight-formulas.md`, `quinn-validation-formulas.md`; plus review rows 30, 38, 44, 47, 61, 81, 84, 88 in the log. `docs/audit-report.md` section 5.1 (Step 11) found 3 met, 5 partial, 8 missing of 16 matrix deliverables; remediation added the three documents above. For the rework (Edge Lab pipeline, worker edges RPC and service worker, IndexedDB v4, Edge Lab UI; rows 107 to 121) the log records submission and "Accepted; Atlas re-ran ..." only. Matrix reviewers for those (for example Forge on Iris's pipeline, Forge and Probe on Ledger's v4 store) have no review row. Probe's rework tests (row 114) are tests, not a review |
| Hand-off log accurately records work | **PARTIAL** (N6) | See the spot check below: 14 of 15 rows are consistent with git and re-run counts; row 116 is absent |

### Hand-off spot check (15 rows against `git log` and re-run commands)

| Row | Claim in log | Check [measured] | Result |
|---|---|---|---|
| 3 | Atlas to Verity, validation.js | commit `04285ec` "synthetic samples + validation.js (Verity)" | match |
| 18 | Verity: 15/15 tests, D5 | `tests/validation.test.mjs` has 15 tests, all pass; `04285ec` mentions D5/D6 | match |
| 30 | Probe review of db/labels/provenance, scripts in `tests/adversarial/` | `9fe1395`; `tests/adversarial/probe-db.mjs` exists | match |
| 44 | Lumen review; D11 to D13 | `c19a005` "D11 (marker rescue), D12 (Meyer flood), D13 (octagon top-hat)"; `tests/adversarial/lumen/` exists | match |
| 57 | Euler; morphometry 18/18 | `672e754`; `tests/morphometry.test.mjs` 18 tests pass (pages "12/12" was true then; now 20) | match |
| 66 | Atlas to Verity, pipeline 1.1.0 | `65b2965`, then `b52ebd2` frozen validation | match |
| 75 | Atlas to Harbor, step 10, no deploy | `ff029d1`; no deploy evidence anywhere (no live URL) | match |
| 88 | Iris review file | `docs/reviews/iris-preflight-formulas.md` exists; `e802088` | match |
| 96 | Step 12 launch | `4041e89` | match |
| 101 | Scribe, links 265/0 | link check now `277 relative links; 0 broken` (more docs since) | consistent |
| 106 | Owner masterclass, D21 to D24 | `da4458a`, `0c8d826`, `58ce65b` (D25) | match |
| 110 | Lumen, edge-lab-science, sweep scripts in `benchmarks/edge-sweep/` | `2cc9b61`; directory lists 5 scripts and `sweep.json` | match |
| 113 | Forge, `sw.js`, `tools/check-sw.mjs`, offline 10/10, worker 38/38 | `f474c8b`; offline re-run `10/10 checks passed`; worker now 40/40 (row 118 adds E7/E8) | match |
| 119 | Iris: edges 16/16, unit 159/159, edges.browser 15/15 | re-run: 16 tests, 159/159, 15/15 | match |
| 116 | cited as "row 116" in `pipeline.js:830,920,945`, `docs/13:120`, `docs/architecture.md:241` | `grep '^| 116 '` finds nothing; the sequence jumps 115 to 117 | **missing row** |

Also re-run: row 120 "contrast 243/243" (`node tools/contrast-check.mjs`: `243/243 checks pass`) and "check-sw 0 FAIL" match.

## 4. Section G, repository

`git fetch origin main` then `git ls-remote origin` [measured]: `refs/heads/main` and `refs/heads/claude/gracious-ritchie-gqj8mp` are both
`88a604a1e344db19abf5b8995e198167438a6824`; `git rev-parse HEAD origin/main` identical; `git diff --stat origin/main HEAD` empty.
**main == session branch: PASS.**

Paths on `origin/main` (`git cat-file -e origin/main:<path>`; file counts from `git ls-tree`):

| Required | On origin/main | Verdict |
|---|---|---|
| `docs/` | 66 files | PASS |
| `.claude/agents/` | 16 | PASS |
| `.claude/skills/` | 24 | PASS |
| `knowledge/` | 97 | PASS |
| `samples/` | 22 | PASS |
| `tests/` | 83 | PASS |
| `benchmarks/` | 22 | PASS |
| complete application | `index.html`, `sw.js`, `css/`, `js/` (46), `workers/`, `vendor/opencv-4.12.0/opencv.js` | PASS |
| `netlify.toml`, `CLAUDE.md`, `README.md` | present | PASS (README content: N9) |
| Scientific validation reports | `docs/validation-report.md`, `benchmarks/results/validation-1.{1,2}.0.json` | PASS (N3) |
| Performance reports | `docs/performance-report.md`, `benchmarks/results/{node,worker,startup}-bench.json` | PASS |
| Handoff documentation | `docs/handoff-log.md`, `docs/reviews/` | PASS (N6, N7) |

Defects. **N9:** `README.md:47` says IndexedDB "schema version **3**" (code: `js/db.js:18` `DB_VERSION = 4`); the README feature table lists
"eight working modules" and never mentions the Edge Lab, experiments, service worker or offline mode (no match for "edge", "offline",
"service worker"); `README.md:94` quotes the Step 11 counts (unit 138) while the tree has 159; `docs/test-results.md` is wholly Step 11
(138 unit tests, 4 groups). `docs/troubleshooting.md:838,850` tell users to expect `microscope-lab` "version 3"; `docs/00-research-overview.md:44`
and `docs/test-plan.md:91` also say v3 (`docs/step-09-build-summary.md:10` is a dated historical record). **N10:** untracked
`tests/acceptance.browser.mjs`. Benchmark inputs `benchmarks/data/` are gitignored by design (`.gitignore:2`): a fresh clone must regenerate
them with `python3 tests/fixtures/generate.py --validation` (`docs/validation-report.md` section 1) before the validation run.

## 5. Masterclass slides S1 to S10 (documentation and code side, strict)

Supporting runs [measured]: `node tests/e2e/e2e.mjs` gives `31/31 scenarios passed; 0 CSP violations; 0 console/network problems`;
`node tests/offline.browser.mjs` gives `10/10 checks passed` (offline reload, new tab, worker and OpenCV from cache, analysis and Edge Lab
job, IndexedDB, 0 requests reaching the server while offline, update flow U1/U2); `node tools/check-sw.mjs` gives `0 FAIL, 0 WARN`.
Offline tests run against a local HTTP server, not the real Netlify origin (not deployed).

| Slide | Requirement | Implemented in | Verdict |
|---|---|---|---|
| S1 Browser is the computer | Wasm, IndexedDB, OpenCV.js all visibly used | Learn page `browser-computer` table (`js/ui/pages.js:166-190`: compute / remember / see with file names); compute panel (`js/ui/compute-panel.js`) shows live engine, heap, storage | **PASS** |
| S2 What if the server was the tab | No upload; local edge outline; saved locally; offline reopen from cached code | `netlify.toml` static only; `edgeDetect`; `saveExperiment` (`js/db.js`); `sw.js` cache-first and `js/sw-register.js`; offline.browser O2, O4 to O7 pass; CSP `connect-src 'self'` | **PASS** (offline proven on localhost; the first visit must be online) |
| S3 Muscle, memory, eyes | JavaScript orchestrates the three | `compute-panel.js:2-4,51-53` ("JavaScript orchestrates the other two"), `js/worker-client.js`, `js/db.js` | **PASS** |
| S4 Not just JavaScript | Explain the JS and Wasm split; UI never in Wasm | `compute-panel.js:51-53`; `pages.js` "JavaScript and WebAssembly work together" ("only the pixel work crosses into the module"; "JavaScript plus WebAssembly, not JavaScript versus WebAssembly"); `docs/14` | **PASS** |
| S5 Speed inside a sandbox | Measure end to end incl. startup and copy; show measured speed in the app | `compute-panel.js:57-75` (startup fetch, Wasm compile+init, first ready, transfer ms; "n/a" when missing); `docs/performance-report.md` section 10 (`benchmarks/results/startup-bench.json`, `bench-worker.mjs --startup`); the Learn page quotes "320 to 370 ms" and "9.9 ms of 121.1 ms (8.2 %)" labelled measured, synthetic; worker tests E7/E8 pass | **PASS** |
| S6 OpenCV.js toolbox | read, transform, display (Mat to canvas); readiness waits; **verified function list, build-dependent**; "edges are clues" | `edgeDetect` (`cv.imread`/`cv.imshow` on canvas, shim and fallback, edges.browser W3/M1); worker `init`/`ready` handshake (`workers/vision.worker.js:4`); callout "Edges are clues, not understanding" (`js/ui/view-edges.js:87`); verified table in `docs/13` "Availability table (measured)" | **PARTIAL** (N11). All but one element present. The in-app text never tells the learner that OpenCV.js exposes a build-dependent subset or lists which functions were verified; only `pages.js:277` notes two absent functions (`createCLAHE`, non-local-means). The list lives in `docs/13` only |
| S7 Pixels to edges | Exact 5 steps `imread`, `cvtColor`, `GaussianBlur`, `Canny`, `imshow`; adjustable thresholds; delete every Mat | `pipeline.js:949-1057` (steps in this order); `view-edges.js:16-22,329-352` (range sliders low/high 0 to 500, blur kernel, presets; strip of 5 real thumbnails); Mat-accounting tests 34, 37 and browser W4d "0 live"; comment `pipeline.js:826` | **PASS** |
| S8 Database in browser | Store `experiments` {id pk, imageBlob, edgesBlob, thresholds, createdAt} and a createdAt index; transactions; async; not localStorage; export as backup | `js/db.js:28,102-106` (`createObjectStore('experiments', {keyPath:'id'})`, index `byCreatedAt` on `createdAt`, plus `byImage`, `byProject`); record shape `db.js:584-586`; transaction `db.js:667`; export/import schemaVersion 4; `db.browser` 34/0 incl. v1, v2, v3 to v4 migrations. `localStorage` is used only for a small crash-recovery descriptor (`js/ui/recovery.js:3`), not for experiments. The index is named `byCreatedAt`; it indexes the `createdAt` field as the slide requires | **PASS** |
| S9 Zero processing servers | Choose, compute, preview, IndexedDB, reopen and compare; Service Worker + Cache API, cache first, offline reopen | `sw.js:126-202` (atomic precache on install, activate removes old caches, cache-first fetch; navigations: cached, then network, then cached index); PRECACHE includes `vendor/opencv-4.12.0/opencv.js` and `workers/vision.worker.js` (`sw.js:104-105`); compare view (`view-edges.js:223-231`); `netlify.toml` `/sw.js` `max-age=0, must-revalidate`; offline.browser 10/10 | **PASS** |
| S10 Mission | 3 photos; change a threshold; save; reload; offline; Choose, Process, Save, Compare, Improve; speed, storage export, question edges | `tests/e2e/e2e.mjs:525-` "mission 1/4 ..." (import 3 photos, five steps, change threshold, save two experiments) plus offline.browser O4/O5; Edge Lab "plateau" and checklist (`view-edges.js:30,329`); export in Archive | **PASS** |

**Slides result: 9 PASS, 1 PARTIAL (S6).** Under the owner's rule S6 must be closed: one short in-app paragraph or a small table on the Edge Lab
or Learn page, labelled [measured] with a pointer to `docs/13`, would do it.

## 6. Self-assessment against a 100-point rubric (**self-assessment, not an independent grade**)

The assignment file contains **no rubric**: its last line, "6. I would also substantially increase the grading rubric", is a request, not a
rubric. The weights below are mine, built from sections A to H plus the slides; they are not the owner's. Ranges are honest uncertainty, not a
target. A, C, D and H were not independently audited by me (supporting test runs only).

| Part | Weight | Self-assessed range | Basis |
|---|---|---|---|
| A Application | 18 | 14 to 16 | e2e 31/31, db 34/0; no live URL; Chromium, not Chrome; UI audited by Probe, not me |
| B Computer vision | 12 | 10 to 11 | N2, N3, N4 are documentation defects; behaviour re-verified |
| C WebAssembly and Worker | 8 | 6 to 8 | worker 40/40, offline 10/10; not independently reviewed here |
| D IndexedDB | 8 | 7 to 8 | db 34/0; blocked-upgrade and reset not re-run by me |
| E Scientific research | 12 | 9 to 10 | N1, N5; synthetic-only validation is disclosed |
| F Agent system | 10 | 6 to 8 | N6, N7, N8; structure is sound |
| G Repository | 6 | 4 to 5 | pushed and equal; N9, N10 |
| H Submission package | 10 | 0 to 2 | no final report or checklist found (N12) |
| Slides S1 to S10 | 16 | 14 to 15 | 9 PASS, S6 PARTIAL |
| **Total** | **100** | **70 to 81** | would rise to roughly 88 to 93 if N1, N5, N6/N7, N9, N11 and Section H are closed [H: my estimate] |

## 7. Commands run this session (reproduce)

```
git fetch origin main; git ls-remote origin; git rev-parse HEAD origin/main
python3 tools/check_team.py                                    # TEAM CHECK PASS
python3 knowledge/meta-agent/examples/02_audit_knowledge.py    # AUDIT PASS: 16 agent folders, 0 fail(s), 2 warning(s)
python3 knowledge/docs-writer/examples/02_check_links.py       # Checked 51 files, 277 relative links; 0 broken
node --test "tests/*.test.mjs"                                 # tests 159, pass 159, fail 0
node benchmarks/run-validation.mjs --out <scratch>/val-rerun   # exit 0; 1 differing leaf (pipelineSha256) vs validation-1.2.0.json
node tests/edges.browser.mjs                                   # 15/15
node tests/worker.browser.mjs                                  # 40/40
node tests/db.browser.mjs                                      # 34 passed, 0 failed
node tests/offline.browser.mjs                                 # 10/10
node tests/e2e/e2e.mjs                                         # 31/31 scenarios, 0 CSP violations
node tools/check-sw.mjs; node tools/contrast-check.mjs         # 0 FAIL; 243/243
```
Scratch probes (not in the repo, in the session scratchpad): OpenCV API availability, `clone` vs `copyTo`, Canny step and ring, Gaussian
kernel weights for `sigma = 0` (k = 3, 5, 7, 9).
Not done: DOIs were not re-resolved online; `tests/troubleshooting.browser.mjs`, `tools/check-headers.mjs` and `tools/check-assets.mjs` were
not re-run; the live site does not exist.

---

# Re-audit (after remediation), Kestrel, 2026-12-04

**Tree:** HEAD `638f3d7` = `origin/main` (`git fetch origin main; git rev-parse HEAD origin/main`; `git ls-remote origin` showed the session branch and `main`
equal at the earlier `a561942`; `638f3d7` is a "WIP agent files snapshot" commit that changes only `docs/acceptance-results.md` and `tests/acceptance.browser.mjs`).
Working tree was clean when I started. Running the full suite regenerates `docs/acceptance-results.md`; I restored it with `git checkout` so this audit leaves
no change except this appended section. Nothing was committed. The coordinator's statements were not trusted; each item below was re-checked.
Evidence labels as above. All data synthetic. Research/education tool.

## R0. Corrections to my first audit (my errors)

* **N1 was my mistake, not a defect in the library.** My regex `\*\*\[[0-9]+\]\*\*` skipped ids written `[21a]` and `[21b]`. `git show 95d5a3f:docs/19-literature-review.md | grep -c '\*\*\[21[ab]\]\*\*'` gives 2: the split existed from the first commit, and `docs/19b` rows 21a and 21b exist. Re-count [measured]: 52 entries (ids 1 to 51 with 21a/21b), 49 carry `DOI: 10.`, 3 do not ([5], [41], [47]), exactly as `docs/19:8` now states. The "52 verified publications" claim was correct. I should not have scored it FAIL.
* In section 1 I listed `watershed` among the `cv.*` calls of `pipeline.js`. It appears only in comments (`pipeline.js:75, 399`: "cv.watershed … deliberately NOT called", replaced by a JS Meyer flood, D12). I also omitted `cv.Laplacian` (called at `pipeline.js:689`). The "genuine CV" verdict stands.

## R1. Per-item re-judgement

| # | Item | Verdict | Fresh evidence [measured] |
|---|---|---|---|
| N1 | Literature count | **PASS** (my error, see R0) | 52 entries, 49 DOIs, 21a/21b in docs/19 and 19b |
| N2 | `docs/13` phantom files | **PASS** | `tests/opencv-api.test.mjs` exists; `node --test tests/opencv-api.test.mjs` gives `tests 14, pass 14, fail 0`. `docs/13:11-12` now says it was written after this audit and that `tools/probe-opencv.mjs` does not exist. `grep probe-opencv docs/*.md` finds only that disclosure and my old audit text |
| N3 | Stale `pipelineSha256` | **PASS** | Stored hash prefix `3fb552db…` equals `sha256sum js/vision/pipeline.js`. `node benchmarks/run-validation.mjs --out <scratch> --quiet` gave a file **byte-identical** (`cmp`) to `benchmarks/results/validation-1.2.0.json`. Residual: `docs/validation-report.md` is still titled for pipeline 1.1.0 (metrics identical, row 132 says so); acceptable, but a one-line "also valid for 1.2.0" is cheap |
| N4 | Gaussian kernel maths | **PASS** | `docs/22:26-41` now has the table I measured: k=3 `[1,2,1]/4`, k=5 `[1,4,6,4,1]/16`, k=7 `[2,7,14,18,14,7,2]/64`, k=9 identical to the formula in 8U; my k=9 oddity is explained as [U] (32F table vs 8U formula) and tested in `tests/opencv-api.test.mjs`. Matches my own earlier measurements for k=3 and 5 |
| N5 | Limitations register | **PASS** | `docs/limitations.md:199-229` has L27 to L33 (edges are not cell boundaries; synthetic-only defaults; faint Canny thumbnail [U]; experiments browser-local and export size; offline needs one online visit; only precached files offline (503); offline tested on a local server only) |
| N6 | Row 116 | **PASS** | `grep '^| 116 '` finds it, labelled as recorded retroactively. Rows are now 1 to 136 with no gap (`awk` gap check). Residual (unchanged, not fixable from the repo): git author is "Claude" for every commit, so per-agent runs are asserted by the log, not provable |
| N7 | Peer reviews | **PARTIAL** | Present and substantive: `docs/reviews/lumen-edge-lab.md` (ACCEPT, 0 blocking, NB1 to NB9), `wren-edge-lab.md` (2 blocking, B1 pill stays Error, B2 "Later" removes the only Reload), `iris-rework-worker-sw.md` (accepts; 1 blocking SW item). Fixes landed and are logged: rows 130 (Ledger NB3), 133 (Iris), 134 (Juno B1/B2), 135 (Forge SW B1 with negative control); the suites that cover them pass (below). Still open against `docs/responsibility-matrix.md`: **Forge** is a required reviewer of the vision pipeline (Lumen reviewed, Forge did not) and **Forge and Probe** of the IndexedDB v4 store (no review document; Probe's acceptance D1 to D10 test it functionally, which is evidence but not a review). Minor, but the matrix is the project's own rule |
| N8 | Agents read knowledge | **PARTIAL, not provable** | Unchanged: instructed in 16/16 agent files only |
| N9 | Stale docs | **PARTIAL** | Fixed: `README.md:50` schema 4 and Edge Lab/offline mentions (11 matches); `docs/troubleshooting.md:838` "version 4"; no remaining "version 3 expected" hits in troubleshooting, docs/00 or test-plan. Open: `README.md:109-110` still quotes the Step 11 run as the "recorded results" (unit 138/138, IndexedDB 28/28, worker 30/30, E2E 18/18) although the tree now has unit 177, db 35, worker 42, E2E 31, acceptance 47/1, and 9 groups. It is labelled "Step 11", so it is not false, but it is not the current evidence |
| N10 | Untracked files | **PASS** | `git ls-files` lists `tests/acceptance.browser.mjs`, `docs/acceptance-results.md`, `docs/final-report.md`; `git status` clean at start. `docs/acceptance-results.md`: `47 PASS, 0 FAIL, 1 SKIP of 48`; the SKIP is `A1-live` ("NOT DEPLOYED"), correctly not counted as a pass |
| N11 | Slide 6 function list | **PASS** | Real runtime check, not text: `workers/vision.worker.js:157-178` `apiCheck` probes each name of `OPENCV_FUNCTIONS_USED` (43) on `self.cv` at init and reports `checked/available/missing/kinds`; `js/ui/compute-panel.js:19-33` shows "OpenCV.js functions this app uses: N of N verified in this build (4.12.0)", the list, a warning if any is missing, and the sentence "OpenCV.js exposes only selected functions and which ones depends on the build". I cross-checked the list against `pipeline.js`: every called function is listed (`watershed` and `exceptionFromPtr` are comment-only, correctly absent). Worker suite 42/42, E2E assertion included |
| N12 | Final report | **PARTIAL** | `docs/final-report.md` exists (664 lines, the 20 required sections 1 to 20 are present). It is still a draft: it states "read at HEAD `88a604a`", holds two placeholders (`<<acceptance summary>>`, `<<audit summary>>`, lines 3 and 40, to be filled from this audit), and quotes stale counts (line 369 "unit suite reached 159 of 159"; the tree has 177). Live Netlify URL still pending (deployment deliberately deferred). Section H is therefore not yet complete |

## R2. Full-suite and tool re-run (fresh)

```
node tests/run.mjs --e2e                      # 9/9 test groups passed, exit 0
  unit (node --test tests/*.test.mjs)         # tests 177, pass 177, fail 0
  db.browser 35 passed, 0 failed | worker.browser 42/42 | edges.browser 15/15
  e2e 31/31 scenarios, 0 CSP violations      | troubleshooting 34 passed, 0 failed, 1 skipped of 35 scenarios
  acceptance (A, C, D, S1-S10) 47 PASS, 1 SKIP | check-sw, offline.browser (incl. U1, U2, S1 cross-tab) PASS
node benchmarks/run-validation.mjs --out <scratch>   # byte-identical to validation-1.2.0.json
python3 tools/check_team.py                    # TEAM CHECK PASS
python3 knowledge/meta-agent/examples/02_audit_knowledge.py   # AUDIT PASS: 16 agent folders, 0 fail(s), 2 warning(s)
python3 knowledge/docs-writer/examples/02_check_links.py      # Checked 54 files, 428 relative links; 0 broken
```
The troubleshooting suite has 1 skipped scenario; I did not inspect which. `docs/acceptance-results.md` was regenerated by the run and then restored.

## R3. Slides S1 to S10 re-judged (strict)

| Slide | Verdict | Change / evidence |
|---|---|---|
| S1 | **PASS** | unchanged; acceptance S1 PASS |
| S2 | **PASS** | unchanged; offline suite and acceptance S2 PASS (local server only, L33) |
| S3 | **PASS** | unchanged |
| S4 | **PASS** | unchanged |
| S5 | **PASS** | unchanged; worker checks incl. startup/transfer pass |
| S6 | **PASS** (was PARTIAL) | verified, build-dependent function list now shown and computed at worker init (N11); acceptance S6 PASS, including a 3 s delayed `opencv.js` showing the waiting state then auto-running |
| S7 | **PASS** | unchanged; `edgeDetect` order test added (row 133 NB7); Mat accounting still 0 live |
| S8 | **PASS** | `experiments` store now also records scale, maxSide and input size (row 130; optional fields, legacy import null); `db.browser` 35/35 |
| S9 | **PASS** | SW install no longer deletes an existing cache, digest now covers `sw.js` itself, cross-tab update notice (row 135); offline suite PASS |
| S10 | **PASS** | E2E mission scenarios and acceptance S10 PASS |

**Slides: 10 PASS, 0 PARTIAL.** Caveat that applies to S2, S9, S10: offline behaviour is proven on a local HTTP server and Chromium, not on the live Netlify origin (not deployed; L33).

## R4. `docs/test-results.md` (Step 11 snapshot): acceptable or refresh?

**Acceptable as a dated historical record, not acceptable as the current evidence.** It correctly says Step 11, HEAD `146ec5d`, unit 138, 4 groups, and
`docs/test-results.md:184-186` already marks older documents as superseded. But it has no banner pointing forward, and `README.md:109-110` presents it as the
recorded result. A full re-run by Probe is **not** required (acceptance-results.md plus `tests/run.mjs --e2e` 9/9 is the current record). Needed: (1) a two-line
banner at the top of `docs/test-results.md`: "Historical snapshot, Step 11. Current results: docs/acceptance-results.md and docs/final-audit.md re-audit R2";
(2) update `README.md:109-110` to the current counts or point to those two files; (3) make `docs/final-report.md` section 13 use the current counts.

## R5. Updated rubric self-assessment (**self-assessment, not an independent grade**; weights are mine)

| Part | Weight | Before | Now | Basis |
|---|---|---|---|---|
| A Application | 18 | 14 to 16 | 15 to 17 | acceptance 47/1 and e2e 31/31 re-run; no live Netlify URL; Chromium, not Chrome |
| B Computer vision | 12 | 10 to 11 | 11 to 12 | N2, N3, N4 closed with evidence |
| C WebAssembly / Worker | 8 | 6 to 8 | 7 to 8 | worker 42/42, acceptance C1 to C6 PASS |
| D IndexedDB | 8 | 7 to 8 | 8 | db 35/35, acceptance D1 to D10 PASS |
| E Scientific research | 12 | 9 to 10 | 11 to 12 | N1 was my error; L27 to L33 added; validation still synthetic-only |
| F Agent system | 10 | 6 to 8 | 7 to 9 | rows 1 to 136 gapless; 3 new reviews; Forge/Probe matrix reviews missing; runtime knowledge-reading unprovable |
| G Repository | 6 | 4 to 5 | 5 to 6 | main == branch, nothing untracked; README test-results line stale |
| H Submission package | 10 | 0 to 2 | 4 to 7 | 20-section draft exists, two placeholders, stale counts, no live URL |
| Slides | 16 | 14 to 15 | 15 to 16 | 10 PASS |
| **Total** | **100** | 70 to 81 | **83 to 94** | I widen the top because A, C, D, H are only partly audited by me |

## R6. Still open (ordered)

1. **Section H:** fill the two placeholders (acceptance summary from `docs/acceptance-results.md`: 47 PASS, 0 FAIL, 1 SKIP not-deployed; audit summary from this section), refresh the "read at HEAD" line and the test counts (177 unit, 9 groups), then re-read the report against the code once. Live Netlify URL cannot exist until the owner approves deployment (CLAUDE.md standing instruction: first ask whether anything needs addressing and offer the compliance checklist).
2. **R4** test-results banner and README line 109-110.
3. **N7** remainder: a Forge review of `edgeDetect`/`pipeline.js` and a Forge or Probe review of the IndexedDB v4 store, or an explicit note in the log that Probe's acceptance suite stands in for them.
4. **N8** cannot be closed from the repository; say so in the final report (it does in section 19 only if the owner reads it as "instructed").
5. Optional: one line in `docs/validation-report.md` that its numbers hold unchanged for pipeline 1.2.0.
6. Not re-run by me: DOI resolution online, `check-headers` / `check-assets` (covered inside the suite groups), live-site checks.

## Post-deployment note (Atlas, handoff row 145)

The owner deployed the site at <https://cvfinal-microscope.netlify.app>. The items this audit left open because nothing was deployed are now evidenced on the live origin: A1-live PASS, offline reopening (S2, S9, S10) PASS on Netlify, headers 58/0/0, assets 73 PASS, end-to-end 32/32 ([live-verification.md](live-verification.md)). The final report's placeholders were filled at handoff row 143 and its status updated after the deploy. Browser coverage remains Chromium only (K4).
