# Test results (Probe): Final (Step 13), with the Step 11 record below

## Final (Step 13)

Fresh runs on **2026-12-04 (UTC)**, tree HEAD `9268a23` (clean except `tests/acceptance.browser.mjs`, which this run adapted to D26), after the D19-D26 work (Edge Lab, `experiments` store v4, offline service worker, bounded experiment preview). Evidence labels as in the Step 11 record: **[measured]** = produced by the command shown; all image data is **synthetic**. Raw outputs were captured to the session scratch directory (not committed); the lines below are verbatim excerpts. The Step 11 sections after this block are kept unchanged as history; where they disagree with this block (counts, HEAD) this block is current.

### F1. Environment

| Item | Value |
|---|---|
| Browser | Chromium 158.0.8127.36, headless, Playwright library mode (not the branded Chrome app); Chromium only (K4) |
| Node / Python | v22.23.5 / 3.13.18 |
| Machine | cloud VM, Linux 6.18.44-fc-v1252 |
| OpenCV.js | 4.12.0 SINGLE_FILE, `vendor/opencv-4.12.0/opencv.js` |
| Server | `tools/serve.mjs` logic with the `netlify.toml` header rules (in-process in the acceptance suite) |

### F2. Result overview (every command exit 0)

| # | Command | Result [measured] |
|---|---|---|
| 1 | `node tests/run.mjs --e2e` | **9/9 test groups passed** (374.7 s) |
| 2 | `node --test "tests/*.test.mjs"` | 179 / 179 pass, 10 files |
| 3 | `node tests/db.browser.mjs` | 36 passed, 0 failed |
| 4 | `node tests/worker.browser.mjs` | 42/42 checks passed |
| 5 | `node tests/edges.browser.mjs` | 15/15 edge browser checks passed |
| 6 | `node tests/e2e/e2e.mjs` x2 (flake check) | 32/32 scenarios, 0 CSP violations, 0 console/network problems, both runs |
| 7 | `node tests/troubleshooting.browser.mjs` | 34 passed, 0 failed, 1 skipped of 35 scenarios (the skip is a real Netlify deploy, cat 15) |
| 8 | `node tests/offline.browser.mjs` | 13/13 checks passed |
| 9 | `node tests/acceptance.browser.mjs` (inside run.mjs, then alone) | 48 checks: **47 PASS, 0 FAIL, 1 SKIP** both times (SKIP = `A1-live`, not deployed) |
| 10 | `node tools/check-sw.mjs` | 0 FAIL, 0 WARN |
| 11 | `node tools/check-headers.mjs` | 57 PASS, 0 WARN, 0 FAIL |
| 12 | `node tools/check-assets.mjs` | 73 assets crawled: 73 PASS, 0 WARN, 0 FAIL, 3 UNRESOLVED dynamic references (expected: `opencv.js` wasmBinaryFile fetch, `js/ui/actions.js` sample fetch, `sw.js` `fetch(req)`) |
| 13 | `node tools/contrast-check.mjs` | 243/243 checks pass |
| 14 | `python3 tools/check_team.py` | TEAM CHECK PASS |
| 15 | `python3 tests/fixtures/generate.py --check` (samples, benchmarks data) | 20 files, 0 problems; 156 files, 0 problems |
| 16 | validation determinism (`node benchmarks/run-validation.mjs --out <scratch>`) | re-run file SHA-256 equals the committed `validation-1.2.0.json` |
| 17 | adversarial probes in use (F5) | all exit 0; `probe-db` 5 PASS lines, `probe-ui` 46 pass 0 fail, others INFO only |
| 18 | `knowledge` audit and relative-link check | `AUDIT PASS: 16 agent folders, 0 fail(s), 2 warning(s)`; `Checked 54 files, 428 relative links; 0 broken.` (docs/) |

Flaky tests in the final runs: **none observed** (e2e twice standalone plus once inside run.mjs; acceptance three times at this HEAD, all identical).

### F3. Verbatim summaries

`node tests/run.mjs --e2e`:
```
PASS  unit (node --test tests/*.test.mjs)  (20.7 s)
PASS  IndexedDB + PNG labels in Chromium (tests/db.browser.mjs)  (2.2 s)
PASS  Worker + OpenCV.js in Chromium (tests/worker.browser.mjs)  (65.0 s)
PASS  Edge Lab: cv.imread/cv.imshow on OffscreenCanvas in a worker, Chromium (tests/edges.browser.mjs)  (1.0 s)
PASS  end-to-end (tests/e2e/e2e.mjs)  (50.1 s)
PASS  troubleshooting: 18 failure categories + recovery UI in Chromium (tests/troubleshooting.browser.mjs)
PASS  service worker PRECACHE + ASSET_DIGEST in sync with the app (tools/check-sw.mjs)  (0.4 s)
PASS  STEP 13 acceptance: one check per bullet of assignment sections A, C, D and per masterclass slide S1-S10 ...
PASS  offline: service worker cache-first, offline reload/new tab/worker/analysis/edges/IndexedDB, update flow ...
9/9 test groups passed
real 374.696s
```
Unit tests per file (`node --test tests/<file>.test.mjs`, each exit 0; total from `node --test "tests/*.test.mjs"` is `# tests 179 # pass 179 # fail 0 # skipped 0`):
```
advisor 22   edges 22   morphometry 18   opencv-api 14   pages 20
provenance 21   stats 16   validation-run 4   validation 15   vision 27      = 179
```
Browser suites (last lines):
```
db.browser:            36 passed, 0 failed (Chromium 158.0.8127.36)
worker.browser:        42/42 checks passed
edges.browser:         15/15 edge browser checks passed
e2e (run 1, run 2):    32/32 scenarios passed; 0 CSP violations; 0 console/network problems
troubleshooting:       34 passed, 0 failed, 1 skipped of 35 scenarios
offline:               13/13 checks passed
acceptance:            48 checks: 47 PASS, 0 FAIL, 1 SKIP; 0 CSP violations; 0 console/page problems; 158.0.8127.36
```
Static gates:
```
node tools/check-sw.mjs        -> == check-sw: 0 FAIL, 0 WARN ==   (ASSET_DIGEST 5ed86520679106df, 73 precache entries)
node tools/check-headers.mjs   -> == 57 PASS, 0 WARN, 0 FAIL ==
node tools/check-assets.mjs    -> == 73 assets crawled: 73 PASS, 0 WARN, 0 FAIL, 3 UNRESOLVED dynamic reference(s) ==
node tools/contrast-check.mjs  -> 243/243 checks pass
python3 tools/check_team.py    -> TEAM CHECK PASS
generate.py --check samples/MANIFEST.json            -> checked 20 files, 0 problems
generate.py --check benchmarks/data/MANIFEST.json    -> checked 156 files, 0 problems
```

### F4. Validation determinism (pipeline 1.2.0)

`node --test tests/validation-run.test.mjs` prints `# compared 4 rows with benchmarks/results/validation-1.2.0.json` (keyed on `pipelineVersion`, 4 / 4 pass). Full re-run, 420 runs + 135 alpha-sweep runs (68.6 s):
```
wrote .../validation-rerun.json  (420 runs + 135 α-sweep runs)  resultsSha256 1523e11d43d23ac3c56f37e1c55fcb94a261215bace88ed723eacd698487487a
2c42c82f5ce7c1c16abd5e471e01557559fe34b239ab42062f371f6abe67e21b  benchmarks/results/validation-1.2.0.json
2c42c82f5ce7c1c16abd5e471e01557559fe34b239ab42062f371f6abe67e21b  <scratch>/validation-rerun.json
```
The regenerated file is byte-identical to the committed one (same SHA-256), so the 1.2.0 results are deterministic [measured]; `docs/validation-report.md` (line 58, refreshed in handoff row 140) quotes exactly this file SHA-256 `2c42c82f...e21b` and resultsSha256 `1523e11d...`: **consistent**. The 1.1.0 file `validation-1.1.0.json` (`0d8c7c73...c86c`) is unchanged and was not re-run.

### F5. Adversarial probes still in use (all exit 0)

| Probe | Verbatim summary [measured] |
|---|---|
| `tests/adversarial/probe-db.mjs` | PASS A (concurrent saves from two tabs), C (deleteProject while another tab reads/exports), B (import fuzz), F (xss/validation/canonical), E (quota/pressure) |
| `probe-db2.mjs` | JSON summary printed, exit 0 (export size limit, history flood) |
| `probe-worker.mjs` | `0 pass, 0 fail, 11 info` |
| `probe-worker2.mjs` | `0 pass, 0 fail, 8 info` |
| `probe-worker3.mjs oom` / `efp` / `huge` | `0 pass, 0 fail, 1 info` / `5 info` / `3 info` |
| `probe-worker-csp.mjs` | `0 pass, 0 fail, 9 info` |
| `probe-worker-leakblind.mjs` | `inject=false: {"tracked":2571,"live":0,"heapMB":128} control clean`; `inject=true: {"tracked":2571,"live":191,"heapMB":128} CAUGHT by Mat accounting` |
| `probe-ui.mjs` | `SUMMARY: 46 pass, 0 fail` |

Not re-run in Step 13 (historical, unchanged since Step 11; see section 5 below): `lumen/*`, `lumen-n7/*`, `euler/*`, `wren/*`, `wren-rework/*`. They are exploratory and not part of any gate.

### F6. Acceptance suite outcome (`docs/acceptance-results.md`)

Independent examination of assignment sections A, C, D and slides S1-S10 (one named check each, real UI in Chromium, independent recalculation): **47 PASS, 0 FAIL, 1 SKIP** (`A1-live`: not deployed; command in the report). The first full run found two real defects (a hidden file input without an accessible name in Validate, a stray "null" under the Morphometry summary); both were fixed by the owners and the checks (A2, A2b) pass now.

### F7. Failures seen during this session and their root cause

| When | What failed | Root cause | Resolution |
|---|---|---|---|
| HEAD `0f0a301` run | acceptance A16, S8, S2; troubleshooting cat 14 | D26 changed the experiment record (`imageBlob` is a bounded preview, `imageSha256` is the archived original's hash) while the acceptance fixtures still hashed the preview against `imageSha256` (A16), and S8 relied on a validation error that now fires before the transaction; S2 depends on S8. Cat 14 failed because another agent had edited `sw.js`/`js/ui/view-edges.js` without running `check-sw --fix` yet (uncommitted tree, `ASSET_DIGEST 0a5239... != 5ed865...`) | A16 got the D26 branch (preview hash, `imageSha256 == archived original`, longer side <= 512); S8 now makes `experiments.add` throw inside a valid save (simulated QuotaExceededError after `history.add` is queued) and still aborts a hand-made multi-store transaction, then compares experiment and history counts (non-PNG input is checked separately as an early validation error). Cat 14 passes on the committed tree with the digest in sync |
| Earlier in the acceptance work | export-button ambiguity after importing a copy of the project (A4), a flaky "last annotation" pick (A10), D9 comparing the wrong project | test harness defects, not app defects | fixed in the harness; recorded in the acceptance run log |

### F8. Process notes

* Other agents committed code and tests while these runs were in progress; the final runs above were started on a clean tree at `9268a23` and no app file changed while they ran.
* No app code and no precached file was edited by Probe in Step 13; only `tests/acceptance.browser.mjs`, `tests/run.mjs`, `docs/acceptance-results.md`, this file and `docs/test-plan.md`.
* Headless timings are environment-relative; the 2048-px responsiveness figures in `docs/acceptance-results.md` (max rAF gap 17-33 ms during the job, 83-117 ms while the page draws the result) are not benchmarks.

---

# Step 11 record (historical, unchanged)

Date of runs: **2026-12-04T01:40:07Z** (all runs below were made in one session on 2026-12-04, after the D19 vendor-path change).
Tree: HEAD `146ec5d` at the start of the runs; commit `77fc199` (comment/wording change in `js/worker-client.js`, `benchmarks/mem-peak.mjs`, performance-report) landed mid-session, so unit, `db.browser` and `worker.browser` were re-run on `77fc199` afterwards: 138/138, 28 passed, 30/30 checks passed. Working tree was clean at the start (only Probe's docs are uncommitted now). Nothing was committed or deployed by Probe.
Plan and traceability: [test-plan.md](test-plan.md). Evidence labels: **[measured]** = produced by the command shown; all image
data is **synthetic**. A pass shows the code meets its specification on these fixtures; it says nothing about biology.

## 1. Environment

| Item | Value |
|---|---|
| Browser | Chromium 158.0.8127.36, headless, Playwright (library mode), Chromium only (K4: Firefox/Safari untested) |
| Node / Python | v22.23.5 / 3.13.18 |
| Machine | cloud VM, 4 cores, ~16 GB RAM, Linux 6.18.44-fc-v1252 |
| OpenCV.js | 4.12.0 SINGLE_FILE at `vendor/opencv-4.12.0/opencv.js` (D19) |
| Server | `tools/serve.mjs` (12 `[[headers]]` rules from `netlify.toml`) |

Raw outputs were captured to `/tmp/claude-0/s/128380596128/scratchpad/r2/*.txt` (session scratch, not committed); the blocks below are verbatim excerpts.

## 2. Result overview

| # | Command | Exit | Result |
|---|---|---|---|
| 1 | `node tests/run.mjs --e2e` | 0 | 4/4 groups passed (1 m 49.8 s) |
| 2 | `node --test "tests/*.test.mjs"` | 0 | 138 / 138 pass (8 files) |
| 3 | `node tests/db.browser.mjs` | 0 | 28 passed, 0 failed |
| 4 | `node tests/worker.browser.mjs` | 0 | 30/30 checks passed |
| 5 | `node tests/e2e/e2e.mjs` x3 (flake check) | 0,0,0 | 18/18 scenarios each, 0 CSP violations, 0 console/network problems |
| 6 | adversarial probes (section 5) | all 0 | probe-db 10 PASS; probe-ui 46 PASS 0 FAIL; others INFO only; m9 conformance PASS |
| 7 | `node benchmarks/run-validation.mjs` | 0 | results-file SHA-256 identical before and after (determinism) and equal to docs/validation-report.md |
| 8 | `node tools/contrast-check.mjs` | 0 | 191/191 |
| 9 | `node tools/check-headers.mjs` | 0 | 57 PASS, 0 WARN, 0 FAIL |
| 10 | `node tools/check-assets.mjs` | 0 | 67 PASS, 0 WARN, 0 FAIL, 2 UNRESOLVED dynamic references (expected, listed in docs/step-10) |
| 11 | `python3 tests/fixtures/generate.py --check` samples / benchmarks data | 0, 0 | 20 files and 156 files, 0 problems |
| 12 | `python3 tools/check_team.py` | 0 | TEAM CHECK PASS |
| 13 | knowledge audit and link checks | 0 / 0 / 1 | audit PASS; links in knowledge+docs/notes+reviews 0 broken; `docs/` run: 1 broken = this file's absence when the check ran (see section 7) |

Failures in this session's final runs: **none**. Flaky tests: **none observed** (E2E run 4 times in total: once inside run.mjs, three times alone; all 18/18).

## 3. Node and browser suites (verbatim)

### 3.1 `node tests/run.mjs --e2e`
```
PASS  unit (node --test tests/*.test.mjs)  (24.5 s)
PASS  IndexedDB + PNG labels in Chromium (tests/db.browser.mjs)  (1.2 s)
PASS  Worker + OpenCV.js in Chromium (tests/worker.browser.mjs)  (65.8 s)
PASS  end-to-end (tests/e2e/e2e.mjs)  (18.2 s)
4/4 test groups passed

real	1m49.810s
user	0m35.646s
sys	0m3.090s
```

### 3.2 `node --test "tests/*.test.mjs"` (summary lines)
```
# tests 138
# suites 0
# pass 138
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 23285.741184
```
Per file (`node --test tests/<file>.test.mjs`, each exit 0):
```
advisor                # tests 22 # pass 22 # fail 0
morphometry            # tests 18 # pass 18 # fail 0
pages                  # tests 15 # pass 15 # fail 0
provenance             # tests 21 # pass 21 # fail 0
stats                  # tests 16 # pass 16 # fail 0
validation-run         # tests 4 # pass 4 # fail 0
validation             # tests 15 # pass 15 # fail 0
vision                 # tests 27 # pass 27 # fail 0
```
Total 22+18+15+21+16+4+15+27 = 138. The coordinator's expected figures (>= 138 unit, validation tests 19/19 = validation 15 + validation-run 4) are met.

### 3.3 `node tests/db.browser.mjs`
```
28 passed, 0 failed (Chromium 158.0.8127.36)
```
### 3.4 `node tests/worker.browser.mjs`
```
30/30 checks passed
```
K8 memory-worst cases (last six PASS lines; peak is the sbrk high-water mark, invert + close config):
```
PASS  K8 pre-flight boundaries: largest accepted square per   — 4096/tophat: 4154² ok, 4155² refused; 4096/gaussianDivide: 3447² ok, 3448² refused; 2048/tophat: 11749² ok, 11750² refused; 2048/gaussianDivide: 10936² ok, 10937² ref…
PASS  K8 4096² full-res default accepted; 4096² gaussianDivi  — {"d4096":"898 MB ok","g4096":"refused","o8192at4096":"refused","o8192at2048":"545 MB ok"}
PASS  K8 Chromium: 4154² tophat memory-worst @maxSide 4096 (  — count 8449 (analysed 4096²), 15.6 s, peak 841.4 MiB, est 858.3 MiB, heap 1024.0 MiB, follow-up count 18
PASS  K8 Chromium: 3447² gaussianDivide memory-worst @maxSid  — count 5832 (analysed 3447²), 8.9 s, peak 800.2 MiB, est 857.9 MiB, heap 1024.0 MiB, follow-up count 18
PASS  K8 Chromium: 11749² tophat memory-worst @maxSide 2048   — count 50074 (analysed 2048²), 4.5 s, peak 855.3 MiB, est 858.2 MiB, heap 1024.0 MiB, follow-up count 18
PASS  K8 Chromium: 10936² gaussianDivide memory-worst @maxSi  — count 54653 (analysed 2048²), 4.8 s, peak 843.1 MiB, est 858.3 MiB, heap 1024.0 MiB, follow-up count 18
PASS  K8 Chromium: 12971² tophat memory-worst @maxSide 1024   — count 241 (analysed 1024²), 1.6 s, peak 855.0 MiB, est 858.3 MiB, heap 1024.0 MiB, follow-up count 18
```

### 3.5 `node tests/e2e/e2e.mjs`, three consecutive runs (flake gate)
```
run 1: 18/18 scenarios passed; 0 CSP violations; 0 console/network problems
run 2: 18/18 scenarios passed; 0 CSP violations; 0 console/network problems
run 3: 18/18 scenarios passed; 0 CSP violations; 0 console/network problems
```

## 4. Static gates (verbatim last lines)

```
node tools/contrast-check.mjs      -> 191/191 checks pass
node tools/check-headers.mjs       -> == 57 PASS, 0 WARN, 0 FAIL ==
node tools/check-assets.mjs        -> == 67 assets crawled: 67 PASS, 0 WARN, 0 FAIL, 2 UNRESOLVED dynamic reference(s) ==
generate.py --check samples/MANIFEST.json          -> checked 20 files, 0 problems
generate.py --check benchmarks/data/MANIFEST.json  -> checked 156 files, 0 problems
python3 tools/check_team.py        -> TEAM CHECK PASS
02_audit_knowledge.py              -> AUDIT PASS: 16 agent folders, 0 fail(s), 2 warning(s)
02_check_links.py knowledge docs/notes docs/reviews .  -> Checked 69 files, 119 relative links; 0 broken.
```
Audit warnings (2): two agent folders hold 7 and 4 examples where the brief says 2-3 (not a failure).
`02_check_links.py` is relative-link only and non-recursive; external links remain unchecked (K5).

## 5. Adversarial probes (`tests/adversarial/`)

Run with the commands in test-plan section 5. The probes mostly print INFO findings; "0 FAIL" means no scripted assertion failed.

| Probe | Exit | Verbatim summary / finding |
|---|---|---|
| `probe-db.mjs` | 0 | 10 PASS lines (A concurrent saves from two tabs, C deleteProject while another tab reads, B import fuzz, D PNG variants); import fuzz: all hostile packages rejected with named `ImportError`s, `pollution after import => "clean"`, 200k history entries rejected in 565 ms |
| `probe-db2.mjs` | 0 | `export500MB`: `ExportTooLargeError ... above the 400.0 MB limit`, named, 284 ms; `noPartialProjectAfterRejections: true`; `dbStillUsable` |
| `probe-worker.mjs` | 0 | `0 pass, 0 fail, 11 info` (A-K: cancel/restart races, FIFO true, 0 unsettled / 0 double-settled in a 300-op storm, watchdog sweep consistent) |
| `probe-worker2.mjs` | 0 | `0 pass, 0 fail, 8 info` (deep nesting 5000 -> clean `post` rejection, next job OK; prototype pollution `{}`) |
| `probe-worker3.mjs oom` | 0 | 8192^2 at maxSide 8192 refused at pre-flight (`reason too-large`, est. 1149 MB), worker stays ready |
| `probe-worker3.mjs efp` | 0 | raw `cv.exceptionFromPtr(garbage)` inside the worker kills the target (as documented, never called by the app); the app's `errorMessage(<garbage>)` returns "OpenCV failed with an undecodable exception"; `rendererCrash:false` |
| `probe-worker3.mjs huge` | 0 | 14000^2, 16000^2 and 16384^2 refused at pre-flight, follow-up job `ok`, `rendererCrash:false` |
| `probe-worker-csp.mjs` | 0 | `0 pass, 0 fail, 9 info`; worker CSP from `serve.mjs`: `default-src 'self'; script-src 'self' 'wasm-unsafe-eval' 'unsafe-eval'; connect-src 'self'; object-src 'none'; base-uri 'none'` (page-CSP-only worker fails as designed; real headers: `init ok 4.12.0`, no CSP console errors) |
| `probe-worker-leakblind.mjs` | 0 | injected 10 MiB native leak: `heapLengthChanged: false` (heap-length criterion is blind); Mat accounting: `inject=false ... control clean`, `inject=true: live 191 ... CAUGHT by Mat accounting` |
| `probe-ui.mjs` | 0 | `SUMMARY: 46 pass, 0 fail` |
| `lumen/nu/m9_conformance.mjs` (recipe: `gen_nu.py img`, `decode_nu.py` in a scratch cwd) | 0 | `CONFORMANCE: PASS (|dNU| <= 0.02, no null mismatch)`; max |dNU| 0.0097, 0 null mismatches |
| `lumen/nu/{nu2,sparse,sparse2,thnoise}.mjs` | 0 | run (K15 smoke, first session pass); numeric output unchanged by the path change |
| `lumen/p1_configs, p7_pair, p6_dbg` | 0 | run (all config hashes `unchanged: true`) |
| `lumen/p10.mjs` | 7 | first half (adaptiveThreshold C rounding) prints and finishes; second half needs `lumen/raw/dense_s1`, a dataset not in the repo -> `ENOENT` (pre-existing, same before the K15 change) |
| `lumen/p2_eval, p3_tophat, p4_qc, p9_nu` | n/a | need the same missing `lumen/raw/*` dataset (names `baseline_s1` ... not produced by `gen_nu.py`); with `LUMEN_RAW=<scratch>/raw` they load data from the supplied directory (verified that the path error disappears), but their original dataset is not reproducible from the repo -> **not re-run to completion** |
| `euler/probe1-6.cjs` | 0 x6 | analytic shape checks print as before (e.g. ring 30/15 solidity 0.734, ellipse 60x30 solidity 0.986) |
| `wren/t16.mjs`, `wren/t17.mjs` (server: `node tools/serve.mjs --port 44125`, `BASE` default) | 0, 0 | t16: validate metrics of baseline/touching/sparse dumped (baseline Dice 0.991, object F1 1.000); t17: Compare page dump, 10 pipelines Done. Both are exploratory dumps, not assertions. **Side effect:** t17 writes `compare.png` into the current directory (the repo root), modifying a tracked file; it was restored with `git checkout compare.png` |

K15 verification (the requested grep):
```
$ grep -rn "/home/user\|/tmp/claude-0" tests knowledge
$ echo $?
1
```
(`__pycache__` directories, which embedded the old paths in untracked bytecode, were deleted; the runs used `PYTHONDONTWRITEBYTECODE=1`.)
Changed scripts: 26 files (euler 6, lumen p*.mjs 10, lumen/nu 5 + `gen_nu.py`, `common.cjs` gained `LUMEN_RAW`, probe-db, probe-db2, probe-worker-lib, probe-worker-csp) and the recorded output in `knowledge/meta-agent/examples/01-check-team-explained.md` (paths replaced by `<repo>`). Outside `tests/` and `knowledge/`, the strings still occur in documentation text only: docs/known-issues.md, docs/audit-report.md, docs/17-netlify-deployment.md, docs/step-10-deployment-readiness.md, docs/reviews/quinn-validation-formulas.md (descriptions of the paths, not code).

## 6. Scientific validation and determinism

`node benchmarks/run-validation.mjs` (420 runs + 135 alpha-sweep runs, 1 m 19.6 s; tuning data in `benchmarks/data/`, gitignored):
```
sys	0m0.407s
```
File hash (`sha256sum benchmarks/results/validation-1.1.0.json`) before the run and after the run:
```
0d8c7c734cf85af855e21b7abcae69d4636963e0b03cf90624d7c3080634c86c  benchmarks/results/validation-1.1.0.json
0d8c7c734cf85af855e21b7abcae69d4636963e0b03cf90624d7c3080634c86c  benchmarks/results/validation-1.1.0.json
```
docs/validation-report.md line 20 quotes `0d8c7c734cf85af855e21b7abcae69d4636963e0b03cf90624d7c3080634c86c`: **equal**. The file was byte-identical after being regenerated (determinism [measured]); `git status` shows it unmodified. The recorded `pipelineSha256`, `manifestSha256` and `validationSha256` inside the results file equal the SHA-256 of `js/vision/pipeline.js`, `benchmarks/data/MANIFEST.json` and `js/validation.js` (checked with a script in the earlier pass; pipeline.js unchanged since). The printed `resultsSha256` (internal content hash) differs from the file hash by design.
Spot check of report tables against the results file (script, 5 cells): touching otsu+dtws objF1 0.864 +/- 0.132 [0.725, 0.987]; triangle+dtws 0.432 +/- 0.128; global+cc 0.399 +/- 0.146; adaptive-gaussian+dtws 1.000; baseline otsu+cc 1.000: all equal the report. (`validation-tables.mjs` equality was verified by Kestrel and is not repeated here.)

## 7. Cross-check of reports against the fresh results

Checked: docs/validation-report.md, docs/performance-report.md, docs/known-issues.md (and the README / docs that quote test counts). Not rewritten; owners listed.

| # | Where | Statement | Fresh result | Verdict / owner |
|---|---|---|---|---|
| 1 | validation-report.md l.20 | results SHA-256 `0d8c7c73...c86c` | identical (section 6) | consistent |
| 2 | validation-report.md l.21 | determinism: byte-identical | reproduced | consistent |
| 3 | validation-report.md l.24 | run takes "about 90 s" | 79.6 s on this VM | consistent within environment noise |
| 4 | performance-report.md section 5.2 table, Chromium column | peaks 841.4 / 800.2 / 855.3 / 843.1 / 855.0 MiB, estimates 858.3 / 857.9 / 858.2 / 858.3 / 858.3 | identical peaks and estimates in `worker.browser` (section 3.4); wall times differ (report 16.2/9.4/5.0/5.0/1.9 s vs 15.6/8.9/4.5/4.8/1.6 s) | consistent; times are environment-relative |
| 5 | performance-report.md section 5 | largest accepted per maxSide (4154, 3447, 11749, 10936, 12971 ...) | `K8 pre-flight boundaries` PASS with the same sizes | consistent |
| 6 | known-issues K8 | worst measured accepted 855.3 MiB, <= 858 MiB | matches (855.3) | consistent |
| 7 | known-issues K15 | "Open" | fixed in this step | **updated by Probe** (row K15) |
| 8 | known-issues K16 / K17 | 870.8 MiB pathological content; pre-flight over-budget | not part of the automated runs; K16 not re-measured by Probe (it takes 73 s per Forge) | [U] for this session; owners Forge / Iris |
| 9 | README.md l.94 | "passed in the Step 11 audit on 2026-12-03 (unit 133/133 ...)" | unit is now 138/138 (pages 15, validation-run 4); IndexedDB 28, worker 30, E2E 18 unchanged | **stale count**, owner Scribe |
| 10 | docs/16-indexeddb-research-archive.md l.79 | `db.browser` -> 27 passed | 28 passed (N8 added) | **stale**, owner Ledger |
| 11 | docs/ui-design-system.md l.106 | contrast-check 183/183 | 191/191 | **stale**, owner Sable |
| 12 | docs/step-10-deployment-readiness.md (item 8, evidence) | check-headers 56 PASS | 57 PASS after D19 adds the SHA-256 pin check | historical snapshot superseded by D19; owner Harbor to note |
| 13 | docs/step-09-build-summary.md l.23 | check-headers 41 PASS 1 WARN | 57 PASS 0 WARN | historical (Step 9), no action unless presented as current |
| 14 | docs/audit-report.md section 2 | unit 133/133, 45 files in link check | now 138 and 47 `docs/` files | historical audit record; superseded |
| 15 | docs/validation-report.md, performance-report.md | no new-bug evidence found: numbers spot-checked equal the results file and the fresh Chromium run | | consistent |

## 8. Root-cause notes

* No test failed in the final runs, so no failure triage is needed. During the session an early partial run (first pass, HEAD `ff029d1`) also passed everything; between that run and the final one other agents changed `tests/pages.test.mjs`, `tests/validation-run.test.mjs`, `tools/check-assets.mjs`, `benchmarks/tuning-variants.mjs` and the D19 path, which is why counts differ (133 -> 138) and why the whole list was re-run on the final tree.
* Process incident (Probe): while checking whether the original `lumen/p2_eval.mjs` also failed without the `raw/` data, Probe ran `git stash` / `git stash pop` in a shared working tree. The pop succeeded and `git stash list` was empty afterwards, and no file was lost as far as the later `git status` and diffs show, but this could have interfered with other agents' uncommitted edits for a few seconds. Not repeated.
* Pre-existing, unchanged by K15: `lumen/p2,p3,p4,p9` and the second half of `p10` depend on `tests/adversarial/lumen/raw/` which is not in the repository. Proposed owner/fix: Lumen to add a generator script, or mark the probes as historical.
* Possible new test gaps (not bugs): no assertion that `cv` is absent from the main thread; no emulation of dark mode / reduced motion; no assertion of the JPEG import warning or the export-metadata warning text (test-plan sections 4.1, 4.3, 7).
* Hygiene: `wren/t17.mjs` writes `compare.png` into the working directory; run it from a scratch directory.

## 9. Not tested (see test-plan section 8)

Firefox/Safari; the live Netlify site; external links; real microscopy; dark mode / reduced motion / target size; real quota exhaustion and eviction; export above 400 MiB.

## Live deployment (after Step 13)

The owner deployed the site to Netlify. Live verification on 2026-12-04 by Atlas — full table in [live-verification.md](live-verification.md):
headers 58 PASS / 0 WARN / 0 FAIL; asset crawl 73 PASS / 0 FAIL; acceptance **48 PASS, 0 FAIL, 0 SKIP** (A1-live and offline S9/S10 on the live origin; [acceptance-results-live.md](acceptance-results-live.md)); end-to-end **32/32**. Local re-run after the test-harness changes (proxy routing for `BASE`, S6 service-worker blocking, Cache-Control directive comparison): `node tests/run.mjs --e2e` → 9/9 groups.
