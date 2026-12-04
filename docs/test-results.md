# Test results — Step 11 (Probe)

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
