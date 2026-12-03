# Step 11 audit report: evidence, process, team, CLAUDE.md compliance

**Auditor:** Kestrel (`meta-agent`), independent of the authors. **Date:** 2026-12-03. **Scope:** repository state at commit
`ff029d1` (= `origin/main` = session branch) plus the uncommitted working-tree edits listed in section 8.
**Rules applied:** `.claude/skills/evidence-standards`, `docs/team-protocol.md`, `docs/responsibility-matrix.md`, `CLAUDE.md`.
Labels: **[measured]** = produced by a command I ran in this audit (command named); **[D]** official documentation; **[R]** my
recommendation; **[U]** not verified. App code was not edited, nothing was committed, nothing was deployed.

## 1. Verdict

**ACCEPT WITH CHANGES.** No fabricated DOI, no [E] label on an in-repo measurement, no biological/clinical/diagnostic claim, and every
spot-checked number reproduces except two small transcription errors. The product is sound. The weaknesses are in the **process
record** (independent reviews that the matrix requires are not logged for 13 of 16 deliverables) and in **stale statements** that
survived later decisions (D11–D18) in in-app text, in other agents' knowledge notes and in agent skills (the latter fixed here).

| Severity | Count | Meaning |
|---|---|---|
| High | 3 (1 fixed) | Process claim not backed by the log; agent instruction that could crash the renderer (fixed); missing test-evidence documents |
| Medium | 12 | In-app or doc statement that is stale, unsupported or inconsistent; unverified URLs; log/decision gaps |
| Low | 11 | Transcription errors, cosmetic drift, hygiene |

Fixed by this audit (generators and Kestrel-owned files only): 12 skill files plus one agent file regenerated from
`tools/skills_content.py` / `tools/team_data.py`; `knowledge/meta-agent/docs/03-…`; `knowledge/SOURCES.md` regenerated. Everything else is
routed to its owner below.

## 2. Verification commands run [measured]

| Command | Result |
|---|---|
| `python3 tools/check_team.py` (before and after regeneration) | `TEAM CHECK PASS` |
| `python3 tools/gen_agents.py && python3 tools/gen_brains.py && python3 tools/check_team.py` | 16 agents, 24 skills, `TEAM CHECK PASS`; only the intended files changed |
| `python3 knowledge/meta-agent/examples/02_audit_knowledge.py` | `AUDIT PASS: 16 agent folders, 0 fail(s), 2 warning(s)` |
| `node tests/run.mjs --e2e` | unit 133/133, IndexedDB 28/28, worker 30/30, E2E 18/18 (0 CSP violations, 0 console/network problems): `4/4 test groups passed` |
| per-file `node --test tests/*.test.mjs` | advisor 22, morphometry 18, pages 12, provenance 21, stats 16, validation-run 2, validation 15, vision 27 = 133 |
| `node tools/check-headers.mjs` / `check-assets.mjs` / `contrast-check.mjs` | 56 PASS 0 WARN 0 FAIL / 67 PASS 0 FAIL / 191/191 |
| `python3 knowledge/docs-writer/examples/02_check_links.py` | 45 files, 135 relative links, 0 broken |
| `python3 tests/fixtures/generate.py --check samples/MANIFEST.json` | `checked 20 files, 0 problems` |
| `node benchmarks/validation-tables.mjs benchmarks/results/validation-1.1.0.json` | the 212 table lines equal docs/validation-report.md §5 line for line |
| `sha256sum` of results file, vendored `opencv.js`, pre-registration | all equal the values quoted in the docs |
| `node benchmarks/mem-peak.mjs default 1024 1024 4096` / `… 2048 2048 4096` | peak 52.78 / 194.82 MiB (report §5.1: 52.78 / 194.82) |
| `knowledge/statistics-expert/examples/01-pseudoreplication-simulation.mjs`, `knowledge/morphology-expert/examples/01-descriptor-bias.js`, `knowledge/microscopy-segmentation-expert/examples/02-otsu-vs-triangle-sparse.js`, `tests/adversarial/lumen/p7_pair.mjs` | reproduce 87.2 % / 3.0 %; the 5-row disc table; T = 32 / 27 831 / ≈ 402; 979 / 958 px |
| Python scan of every DOI (427 occurrences, 53 distinct) in README, docs, js, knowledge, tests, tools, benchmarks scripts | 0 outside docs/19, docs/19b, SOURCES.md |
| Crossref API via Firecrawl for the 2 DOIs that are only in SOURCES.md | both resolve (section 4, C3) |

Not re-run: the in-browser Playwright visual sweeps, `benchmarks/run-validation.mjs` (≈ 90 s, deterministic, hash compared instead), the
heavy `bench-worker.mjs` (≈ 6 min; committed JSON compared instead), D17/D18/D13 tuning scripts under `tests/adversarial/lumen/nu/`, the
baseline minimum-IoU statement in validation-report §3 (needs the gitignored `benchmarks/data/`). These are marked [U] in the table below.

## 3. Findings by severity

Each row: ID, location, finding, fix and owner. Evidence for each is in sections 4–7.

### High

| ID | Location | Finding | Fix / owner |
|---|---|---|---|
| H1 | `docs/handoff-log.md` rows 1–76; `docs/step-09-build-summary.md:8-17`; `docs/performance-report.md:8`; `docs/ux-flows.md:4` | **Matrix-mandated independent reviews are not recorded.** Of 16 deliverables: 3 met, 5 partial, 8 with no logged review (table in §5.1). Three documents name reviewers that the log never shows (Forge for the pipeline and for Harbor's config, Iris and Probe for the performance report, Sable and Probe for the UX spec). `docs/team-protocol.md` §4 makes validation, Wasm memory handling, IndexedDB integrity, statistics, security/privacy and formulas mandatory review areas; the log shows no review of validation (Quinn, Probe), of the D15 amendment-2 pre-flight (Iris, Probe), of the Step 10 deploy config (Forge, Probe) or of the formulas in docs/07/22 (Quinn, Iris). Row 61 (Wren, NOT ACCEPTED) was closed by Atlas and Probe only. | Atlas: run the missing reviews in parallel now (list in §5.1), log each as a row, or delete the reviewer claims from the three documents. Kestrel re-checks. |
| H2 | `.claude/skills/opencv-js/SKILL.md` (generated from `tools/skills_content.py`, opencv-js, procedure step 6) | The skill told every expert to call `cv.exceptionFromPtr`. Decision D15(a) forbids it: on a garbage pointer it crashes the whole renderer (docs/performance-report.md §5.4). Its verification line also named `node tests/run.mjs vision` (the runner ignores arguments) and a heap-growth leak test (leak proof is Mat accounting, decision N7). | **FIXED here** via the generator: never call it, use `decodeCvException` / `cvErrorMessage`; verification now `node --test tests/vision.test.mjs` and `node benchmarks/bench.mjs`. |
| H3 | `docs/README.md:6`, `docs/expert-roster.md:253`, `.claude/agents/qa-engineer.md:32` | `docs/test-plan.md`, `docs/test-results.md`, `docs/troubleshooting.md` and `docs/final-report.md` are listed as build/test documents but **do not exist**. Test output lives only as prose in handoff-log rows and `step-09-build-summary.md`. CLAUDE.md: "Never report a pass without output". | Probe: write `docs/test-results.md` from this audit's §2 outputs and the committed JSON; Atlas: `docs/final-report.md`; Scribe: drop or write troubleshooting (the app route exists, `js/router.js:15`). |

### Medium

| ID | Location | Finding | Fix / owner |
|---|---|---|---|
| M1 | `js/ui/pages.js:437` (pinned by `tests/pages.test.mjs:154-160`) | In-app Segmentation page says the M9 non-uniformity score "is decided but not yet in the code … [planned; …]". It shipped in pipeline 1.1.0 (`js/vision/pipeline.js:729-749`, row 65 M9 conformance PASS, README QC row). Handoff row 56 asked for this update. | Scribe: rewrite as shipped (NU > 0.35 and F > 5, synthetic-only thresholds, K10) and update the test. |
| M2 | `js/ui/pages.js:427-428` | Formulas say markers are `D > α · max D` and that boundaries are "labelled −1 by cv.watershed". Since D11/D12 markers are `D ≥ α·globalMax` with per-component rescue and the flood is an in-mask priority flood; `cv.watershed` is no longer called (`pipeline.js:382`). Same pattern in `docs/05-segmentation-methods.md:55` and `docs/06-instance-separation.md:21` (method docs, but they present `cv.watershed` as the app's route). | Scribe (pages.js), Lumen (docs/05, docs/06): state D11/D12; keep `cv.watershed` as an available-API fact only. |
| M3 | `js/ui/pages.js:831` | "accuracy on diverse modalities … is lower than state-of-the-art models (Caicedo et al. 2019)" is an unlabelled claim about this app. `docs/limitations.md:113` (L14) says the accuracy on those modalities is **untested here** and that the paper does not measure this app. | Scribe: reword to L14 ("untested here; published comparisons suggest deep models generalise better [E]"). |
| M4 | `js/ui/pages.js:145-146`, `:208`, legend `:1212-1213`; `docs/14-webassembly-and-workers.md:43` | The About page says "Every scientific claim … is labelled". My scan of all 137 paragraphs/bullets found 27 numeric statements without a label (most are specifications, e.g. 2000 bootstrap resamples, 30 px "Small" flag, which match the code). One is an empirical number with no source: "OpenCV re-initialises in roughly 0.2–1 s" (no measurement in `benchmarks/` or the performance report). The legend omits [H], [U], [planned] and "measured, synthetic" although the pages use the last and `:437` uses [planned]. | Scribe: soften the "Every claim" sentence, label or remove the 0.2–1 s figure (Forge can measure it), complete the legend. |
| M5 | `docs/known-issues.md` rows K2 (line 6), K11 (line 15); `README.md:153` | **K2 is stale:** still "Open — offset-invariant metric proposed" although D17/M9 shipped and passed conformance (rows 60, 65). **K11** says FIXED "validated", but the pre-registered 39-image run is a tie on D18 (validation-report §2) and D18 lowers fixed-threshold results (K14); the specific zero-clipped case is validated only on tuning images. README says K1–K14; K15 exists. | Atlas: K2 → "Mitigated by D17 (M9); thresholds synthetic-only, K10"; K11 → "FIXED on tuning images; test-set effect neutral (tie) and harmful for fixed thresholds (K14)"; README K1–K15. |
| M6 | `docs/decision-log.md` lines 14–66 | Owner missing: D10, D11, D12, D13, D14, D15 (base), D18. Evidence missing or unlabelled: D9 (review reference only), D10 (0.98 / 0.0016 unlabelled), D14, D15 base and amendment 1. **D11** still says "To be confirmed by Verity on tuning seeds 21–23 before the frozen test run"; the report confirms only D18 and the octagon, not D11. **D18** (line 57) says "not yet validated or released", but it shipped and was validated by the pre-registered rule (row 68) with a tie; its only evidence is one image and the report says that observation was "not reproduced". | Atlas adds Owner and Evidence lines (owners are in the log rows: D9 Iris/Euler, D10 Iris/Euler, D11–D13 Iris/Lumen, D14 Atlas, D15 Forge/Probe, D18 Iris/Lumen). Verity: state whether D11 was confirmed. Lumen: point D18 to validation-report §2. |
| M7 | `docs/04-preprocessing-and-enhancement.md:27` | "CLAHE improves Otsu separability (measured in validation report)". The validation report contains no CLAHE measurement (grep: none; frozen configs have CLAHE off). | Lumen/Scribe: relabel [H] or delete. |
| M8 | `docs/13-opencvjs-reference.md:16` | "~2.8 MB gzip/brotli is typical … measured value in 17". Measured gzip is 3.52 MB (`gzip -9` 3,523,132 B; D1 3.51 MB; knowledge/netlify-deploy note 3,531,595 B) and docs/17 holds no such value (compression is verified only on the live site). | Iris: replace with the D1 numbers and fix the cross-reference. |
| M9 | `js/ui/pages.js` lines 13, 73, 81, 227, 1001, 1005, 1010, 1017, 1034, 1057, 1064, 1080, 1081, 1088, 1092, 1094; `README.md:11` | **13 of 115 distinct URLs in the in-app Resources/sources are not in docs/19, docs/19b or SOURCES.md** (list in §4). One is the "original guide" link (`GUIDE_URL`, `https://cvfinal-doc-scanner.netlify.app/guide/`, README:11, `tests/pages.test.mjs:85`) whose provenance is recorded nowhere in the repo. K5 already says external links were never checked live. | Scribe: add the 12 official URLs to docs/19 or SOURCES.md after opening them, or drop them; Atlas: confirm the origin of the guide link with the owner and record it. |
| M10 | `tools/team_data.py` reviewers vs `tools/gen_roster.py` `subsystems` (matrix) | The matrix and the agent definitions disagree for 4 agents: Lumen (agent adds Iris), Verity (agent: Quinn + Lumen; matrix: Quinn + Probe), Probe (agent adds Verity), Harbor (agent: Forge only; matrix: Forge + Probe). `tools/check_team.py` does not check reviewers. The matrix is the document the protocol cites. | Atlas decides the canonical side. [R] Matrix wins: edit the 4 `reviewers=` lines in `team_data.py` (lines 77, 95, 149, 167), run `gen_roster.py`, `gen_agents.py`, `gen_brains.py`, `check_team.py`. I did not change this: it is a decision, not a stale fact. |
| M11 | Stale facts outside Kestrel's files (list in §6.2) | `knowledge/ml-evaluation-expert/docs/03…:22` (IoU ≥ 0.5, D3 is strict >); `knowledge/frontend-engineer/docs/03…:43` (page CSP with `'wasm-unsafe-eval'`, `base-uri 'self'`, `form-action`; `netlify.toml` page policy has none of these); `knowledge/microscopy-segmentation-expert/docs/02…:8` (Advisor: FG < 5 % → Triangle, background CV > 0.15; removed by D16, D17); `knowledge/ml-evaluation-expert/examples/01…:17` (CSP); `docs/00-research-overview.md:44` (IndexedDB v2; code is v3); `docs/21-algorithm-comparison.md:29` (Advisor uses background CV); `docs/ux-flows.md:236` (pipeline 1.0.0); `README.md:94` (worker 23/23; now 30/30); `docs/decision-log.md` D15(b) keeps "22 B" without a "superseded" marker; `docs/step-10-deployment-readiness.md:122-124` ("no commit was made"; ff029d1 was committed and pushed). | Owners in §6.2. |
| M12 | `benchmarks/results/tuning-phase1/tuning_{A,B,C,D}.json` (`pipelineFile`) | The committed tuning results embed scratch paths (`../../../tmp/claude-0/s/…/verity/pipeline_X.cjs`); the variant pipelines they name are not in the repo. Same family as K15, which does not list these files. | Verity: record the variant patches (or their SHA-256) next to the results; K15 to include these files. |

### Low

| ID | Location | Finding | Fix / owner |
|---|---|---|---|
| L1 | `docs/validation-report.md:50` | Variant D "mean objF1 of all 10 configs" is 0.907; the JSON gives 0.90649 → 0.906. | Verity |
| L2 | `js/ui/pages.js:538` (pinned by `tests/pages.test.mjs:127`) | "reads 1.977–1.989 (1.984 at 30°)": the app reads 1.989 at 30°; 1.984 is the reference for the rendered semi-axes (`knowledge/morphology-expert/examples/01-descriptor-bias.js` output, `docs/22:71`). | Scribe/Euler |
| L3 | `docs/19-literature-review.md:149`, `pages.js:201`, `docs/14:14` | Jangda 2019 "1.45× / 1.55×": docs/19b verified only the bibliographic data (USENIX BibTeX), not these numbers. | Scribe: label [E, from the paper abstract] after opening it, or say "about 1.5×". |
| L4 | `docs/decision-log.md` D1 | gzip 3.51 MB vs 3.52 MB measured here (0.3 %); tool-dependent. | none |
| L5 | `knowledge/SOURCES.md:10` | Placeholder `https://doi.org/...` listed as a source (from `knowledge/docs-writer/docs/02-markdown-and-link-hygiene.md:12`; my own copy was fixed). | Scribe: rephrase, then `python3 tools/gen_knowledge_index.py` |
| L6 | git history | 21 commits marked "(WIP)" (e.g. "in-progress … snapshot (not yet accepted)") mix several agents' files; `535a91a` is labelled "Probe retest" but holds Forge's edits (row 73 already says so). Local ref `main` is at `7c38b27` (remote `origin/main` is correct). | none; note only |
| L7 | `docs/performance-report.md` §5.1 "Where it goes" | Stage names (channel 5.0, top-hat 2.0 … QC 17.0) do not match the `growthByStageMiB` keys printed by `mem-peak.mjs` (background 5, denoise 2, … preview 16); attribution looks shifted by one stage. Totals are right. | Forge: label the attribution [H] |
| L8 | `docs/algorithm-decisions.md:117` | The measured T = 32 sits in a row tagged only [E] (for Otsu 1979). The number reproduces; add `[measured, synthetic]`. | Lumen |
| L9 | `tools/team_data.py` Ledger deliverable | Named `tests/db.test.mjs`; the file is `tests/db.browser.mjs`. | **Fixed here** |
| L10 | `README.md:94` and handoff row 67 | Test counts quoted from row 67 (worker 23/23) are older than the current 30/30. | Scribe |
| L11 | `docs/algorithm-decisions.md` §8 / `docs/validation-report.md` §3 | One sentence (baseline minimum matched IoU 0.959, median 0.979) and the D17/D18/D13 effect sizes could not be re-run without regenerating `benchmarks/data/` or the nu scripts. | Verity/Lumen: keep the commands next to the numbers |

## 4. Evidence rules and citations

### 4.1 Scan results [measured]

* **[E] used for in-repo measurements:** none. Python scan of README, docs (not docs/19, 19b, handoff-log), pages.js and knowledge docs for [E] on a line containing measured/synthetic/seed/command words: 8 hits, all of the form "method from Author year [E]" followed by a separate [measured, synthetic] tag. The pages test (`tests/pages.test.mjs:135-136`) maps the old "[E: measured …]" to "[measured, synthetic]"; no "[E: measured" remains in docs, pages or knowledge.
* **Biological, clinical or diagnostic claims:** none. Every hit for diagnos*/clinical/patient/disease/cancer/viability/toxic/proliferation etc. in README, docs, js, index.html, knowledge docs is a disclaimer (README:5-9, `index.html` footer, `pages.js:816-817`, limitations L25) or a literature title (Kumar 2017, QuPath). UX rules forbid "significant/healthy/abnormal" (`docs/ux-flows.md:639`); no such use in `js/ui/*.js`. One hedged sentence (`pages.js:481-483`, low circularity "can be an error, a dividing cell, a dying cell or an artifact") is correctly framed as an alternative explanation, not a conclusion.
* **Synthetic data labelling:** validation report, README headline numbers, pages (9 uses of "[measured, synthetic]"), known-issues K1/K10/K14, decision log D11–D18 all carry "synthetic". `samples/MANIFEST.json` and the README sample section state SYNTHETIC. No unlabelled synthetic result found.
* **Unlabelled numeric in-app statements:** 27 of 137 items; classified in M4.

### 4.2 Numeric spot-check (95 numbered values, several rows hold more than one; [measured] by me unless marked)

| # | Claim (location) | Recomputed from | Result |
|---|---|---|---|
| 1–5 | otsu+dtws over 39 images: objF1 0.985 ± 0.050, DSB 0.937 ± 0.112, Dice 0.985 ± 0.010, merges 0.6 (0.564), splits 0 (README, report §3, §5) | `validation-1.1.0.json` `perImage` | match |
| 6 | count error −0.7 ± 2.2 per image (−0.744 ± 2.185) | same | match |
| 7–8 | brightfield as-is objF1 0.000; all-image as-is 0.908 ± 0.270 | same | match |
| 9–12 | touching: objF1 0.864 ± 0.132, DSB 0.704, merges 4.0, count −5.7 | same | match |
| 13–14 | touching-mild 0.938 ± 0.042, DSB 0.772 | same | match |
| 15 | blurred DSB 0.841 | same | match |
| 16–18 | touching otsu+cc objF1 0.413 / Dice 0.987 vs dtws 0.864 / 0.987 | same | match |
| 19–20 | Δ objF1 (dtws − cc) +0.054 to +0.063 over all images (0.054, 0.055, 0.061, 0.062, 0.063) | same | match |
| 21–23 | touching Δ +0.19 to +0.58; touching-mild +0.04 to +0.24; dense Δ 0 except triangle +0.13 | same | match |
| 24–26 | α sweep (otsu+dtws, touching) objF1 0.559 / 0.864 / 0.952; count error −18.7 / −5.7 / −1.7; splits 0 | `alphaSweep` | match |
| 27–28 | Triangle overall DSB 0.35 / 0.39; blurred objF1 0.11 / 0.12 (0.109, 0.122) | `perImage` | match |
| 29 | Triangle median area error ≈ 0.41 (0.412 dense, 0.415 touching) | same | match |
| 30–31 | adaptive very-noisy +106 / +111 objects (106.0, 110.7); objF1 ≈ 0.43 (0.431, 0.420) | same | match (≈) |
| 32 | global blurred DSB 0.478; global uneven-illumination objF1 0.90–0.91 (0.901, 0.910) | same | match |
| 33 | touching_s11 otsu+dtws 29 of 40, 7 merges, objF1 0.725 (0.7246) | same | match |
| 34–35 | "objF1 1.000 on 11 of 13 conditions" (10 as-is, 11 with +inv); Otsu first on 10 of 13 | same | match |
| 36 | §5 generated tables, 212 lines | `validation-tables.mjs` re-run | identical |
| 37–38 | results SHA-256 `0d8c7c73…`; pre-registration SHA-256 `f4cbba80…9bc39` | `sha256sum` | match |
| 39–58 | Tuning table A–D (objF1, DSB, Dice, merges, count error, 5 columns × 4 variants; 0.9814/0.9829, 0.9333/0.9352, …) | `tuning_A…D.json` | match; **D "mean of 10 configs" 0.907 vs 0.9065 (L1)** |
| 59–62 | node-bench totals 138.8 / 525.8 / 2018.2 / 2247.7 / 8147.4 ms; counts 81 / 338 / 1417 / 5683 equal the synthetic nuclei; leak 56,500 tracked, 0 live | `node-bench.json` | match |
| 63 | worker run B round trips 139.9 / 526.7 / 2437.2 / 2889.8 / 10123.3 / 66345.7 / 58379.8 ms; peaks 18.3 / 52.8 / 194.8 / 259.0 / 759.0 / 775.0 / 766.2 MiB | `worker-bench.json` | match |
| 64 | re-run peaks 52.78 and 194.82 MiB | `mem-peak.mjs` | match |
| 65 | pre-flight largest accepted: 4154² / 3447² @4096, 11749² / 10936² @2048, 12971² / 12792² @1024; estimates 858.3 / 857.9 / 858.2 / 858.3 / 858.3 / 858.3 MiB; 8192² @4096 refused (1149 MB); 8192×4096 @4096 579 MB | `js/worker-client.js` `preflight`, `estimateFootprint` | match |
| 66 | limits: RGBA 768 MiB, 900 MB footprint, heap max 1024 MiB, heap warning 768 MiB | `LIMITS`, `opencv.js` (`"maximum":1073741824/WASM_PAGE_SIZE`) | match |
| 67–68 | D1: opencv.js 10,872,779 B (≈ 10.9 MB), base64 10,647,536 chars → 7,985,650 B; SHA-256 `bd0c3e64…` equals `vendor/opencv-4.12.0/SHA256` | direct | match |
| 69 | D12: symmetric pair 979 / 958 px | `tests/adversarial/lumen/p7_pair.mjs` | match (holds at α ≥ 0.7; D12 does not state α) |
| 70–72 | algorithm-decisions: Otsu T = 32, 27 831 fg px vs ≈ 402 | knowledge example 02 | match |
| 73–74 | pages: false-positive 87.2 % / 3.0 % | knowledge statistics example 01 | match |
| 75–89 | pages: disc table (3, 5, 10, 20, 50 px: area, perimeter, circularity) | knowledge morphology example 01 | match |
| 90 | pages:538 AR "1.984 at 30°" | same example (app 1.989; 1.984 = reference) | **mismatch (L2)** |
| 91–93 | docs/07 / pages solidity r5 0.91, r50 0.99 (0.910, 0.988) | docs/22 table | consistent |
| 94 | test counts 133 / 28 / 30 / 18 / 191 / 56 / 67 / 135 | commands in §2 | match |
| 95 | docs/17 tracked-file table (benchmarks 14 / 2.31 MB, tests 78 / 0.68 MB, docs 51–52 / 0.5 MB) | `git ls-files` | match (knowledge 97 vs 98, tools 11 vs 10: later commits) |
| — | D17 detection rates (0/27, 24/27, 26/27), D18 single-image effect, D13 area error 0.11 % / p95 0.45 %, K1 Laplacian values, K6 0.27 s, baseline min IoU 0.959 | — | **[U] not re-run** (L11) |

Mismatches: 2 (L1, L2) plus one rounding-level (L4); 6 statements marked [U] because they could not be re-run.

### 4.3 Citations (check 2)

* **C1. No fabricated DOI.** 427 occurrences, 53 distinct DOIs across README, docs, js, knowledge, tests, tools and benchmark scripts; the 51 entries of docs/19 are all in docs/19b (50 DOI rows plus the USENIX paper, which has none). Every DOI printed in `js/ui/pages.js` (lines 21–60, 885–1000) maps to the same paper title in docs/19b.
* **C2. URLs in pages.js not in docs/19, docs/19b or SOURCES.md** (13 of 115 distinct): `cvfinal-doc-scanner.netlify.app/guide` (line 13), `developer.mozilla.org/en-US/docs/WebAssembly` (73, 1017), `w3.org/TR/prov-overview` (81, 1080), `npmjs.com/package/@techstark/opencv-js` (227, 1010), OpenCV.js imgproc and contours tutorials (1001, 1005), MDN Canvas_API (1034), `docs.netlify.com` (1057), MDN COEP header (1064), OME model (1081), BBBC root (1088), IDR (1092), BioImage Archive (1094). Also outside pages.js: MDN Blob / File_API in `docs/15:3-4` and COEP in `docs/17:10`. The GitHub repository URL (`pages.js:12`) is the project's own. Fix: M9.
* **C3. Two DOIs exist only in SOURCES.md, not in docs/19b:** `10.1007/BF01025868` (Freedman & Diaconis 1981, used by `knowledge/frontend-engineer`) and `10.1038/nmeth.1618` (Wong 2011, used by the design knowledge and `docs/ui-design-system.md:6`). SOURCES.md is generated from the knowledge notes, so it records use, not verification (its header claim "verified against Crossref … see 19b" is untrue for these two). I checked both now against the Crossref API in this session: Freedman D, Diaconis P. On the histogram as a density estimator: L2 theory. Z Wahrscheinlichkeitstheorie verw Gebiete 1981;57(4):453–476; Wong B. Points of view: Color blindness. Nat Methods 2011;8(6):441 (an Author Correction exists, 10.1038/s41592-023-01974-0). **Fix (Scribe, owner of docs/19b):** add both rows to docs/19b; Kestrel then regenerates SOURCES.md and amends its header sentence in `tools/gen_knowledge_index.py`.
* **C4.** docs/19b lists #5 Zuiderveld "VERIFIED (partial)" and #47 resting on notes; the About page says all 51 were "checked against Crossref or publisher pages" (`pages.js:145-146`): acceptable but add "(two partially)".

## 5. Process (check 3)

### 5.1 Deliverables vs matrix-mandated reviewers (handoff-log rows 1–76)

Rows are numbered 1–76 without gaps. Parallel launches are evidenced (rows 2–11, 33, 51). Review coverage:

| # | Deliverable (rows) | Matrix reviewers | Logged review | Status |
|---|---|---|---|---|
| 1 | Vision pipeline 1.0/1.1.0 (32, 43, 65) | Forge, Lumen | Lumen row 44 (+ M9 conformance row 60/65); Forge "queued" rows 13, 33, never logged (row 34 is a functional finding). Euler row 38 is extra. | **Partial** (Forge) |
| 2 | Method Advisor, algorithm decisions (28, 53, 60) | Verity | none (Verity rows 29, 66, 68 consume frozen configs; advisor rules are not reviewed) | **Missing** |
| 3 | Morphometry docs 07/22 and tests (40, 42, 57) | Quinn, Iris | none (Atlas re-ran tests) | **Missing** |
| 4 | Worker, client, memory (34, 55, 73) | Iris, Probe | Probe rows 37, 47, 70; none for row 73 (D15 amendment 2); Iris none | **Partial** |
| 5 | IndexedDB layer (20, 41, 72) | Forge, Probe | Probe rows 21→30, 70; Forge promised (row 21), never logged; row 72 Atlas only | **Partial** |
| 6 | Validation metrics, samples, report (18, 68) | Quinn, Probe | none (Atlas re-ran tests) | **Missing** |
| 7 | Statistics (14, 25) | Verity, Euler | Euler rows 15–16; Verity none | **Partial** |
| 8 | ML evaluation (docs/21 §C, D4) | Verity, Forge | no hand-off or review row (work predates the log, "Step 9 onward") | **Missing** |
| 9 | Application UI (50, 67) | Wren, Probe | Wren row 61 (not accepted), Probe row 70; Wren re-review after fixes not logged | **Met** (note) |
| 10 | UX flows (8, 23) | Sable, Probe | none for the document (they reviewed the running app, rows 51, 58, 70) | **Missing** |
| 11 | Visual design system (26, 63, 64) | Wren | none as a design-system review (row 61 is UX/a11y of the app) | **Missing** |
| 12 | Tests, E2E, performance measurement (50, 67, 70) | Atlas | Atlas re-ran suites (rows 50, 67, 74) | **Met** |
| 13 | Docs, pages, Resources (22, 52, 56, 69) | Verity, Atlas | Atlas rows 22, 52, 56, 69; Verity none | **Partial** |
| 14 | Netlify config and Step 10 prep (12, 76) | Forge, Probe | none (row 13 queued; row 76 Atlas re-ran checkers) | **Missing** |
| 15 | Agents, skills, knowledge (Steps 6–8) | Atlas | no row (Kestrel's work predates the log; no Atlas review row) | **Missing** |
| 16 | Integration, acceptance, log | Kestrel | this audit | **Met** |

Totals: 3 met, 5 partial, 8 missing. The reviewer sets are as in `docs/responsibility-matrix.md`; the roster and agent files disagree for four agents (M10). **Reviews to run now, in parallel** [R]: Verity → advisor.js, docs, statistics; Quinn → validation, formulas; Probe → validation, Harbor's config; Forge → pipeline, IndexedDB, ML note, Harbor's config; Iris → worker pre-flight, morphometry; Sable/Probe → ux-flows.md; Wren → design system and a re-check of the K13 fix; Atlas → Kestrel's folder.

### 5.2 Decisions D1–D18: evidence and owner

| Decision | Evidence | Owner | Verdict |
|---|---|---|---|
| D1 | numbers reproduce (§4.2 rows 67–68) | Atlas (Forge, Harbor) | complete |
| D2 | Chromium measurement recorded (`knowledge/netlify-deploy`); `netlify.toml` matches (lines 50–78) | Atlas | complete |
| D3 | example run; `tests/validation.test.mjs` strict thresholds | Atlas (Verity) | complete |
| D4 | docs/21 §C; no model in repo | Atlas (Nova, Verity) | complete, but no Nova row in the log |
| D5–D8 | contract, UX spec, stats behaviour | Atlas | complete |
| D9 | review reference only (additive change) | Iris, Euler | evidence thin |
| D10 | numbers unlabelled | none named | owner missing |
| D11 | [measured, synthetic, n=1]; "to be confirmed" never closed | none named | owner missing, confirmation open |
| D12 | [measured, synthetic]; 979/958 reproduces | none named | owner missing |
| D13 | [measured, synthetic, 90 runs] | none named | owner missing |
| D14 | n/a (version bump) | none named | owner missing |
| D15 base | review reference, no numbers | none named | owner and evidence missing |
| D15 amend. 1 | none | Forge (heading) | evidence missing |
| D15 amend. 2 | reproduces (§4.2 rows 64–66) | Forge | complete |
| D16 | [measured, synthetic, tuning seeds] | Lumen, Scribe | complete |
| D17 | [measured, synthetic, 135 images]; K10 caveat | Iris, Lumen | complete ([U] rates not re-run) |
| D18 | single image; contradicted by the pre-registered run (tie); text says "not yet validated" | none named | owner missing, stale (M6) |

### 5.3 Known issues K1–K15 vs the log

| K | Status in known-issues | Log / evidence | Consistent? |
|---|---|---|---|
| K1 | Mitigated | row 28 | yes |
| K2 | **Open** | rows 53, 60, 65: D17 shipped, conformance PASS | **no (M5)** |
| K3 | Documented | docs/04 | yes |
| K4 | Open | row 70 | yes |
| K5 | Open | link check = relative only (135 links) | yes |
| K6 | Mitigated | rows 30, 41 | yes |
| K7 | FIXED | rows 43, 65, report §9 | yes |
| K8 | FIXED | row 73; reproduces | yes |
| K9 | Documented | row 44 | yes |
| K10 | Open | D17 caveat | yes |
| K11 | FIXED "validated" | row 68: tie; K14 | **overstated (M5)** |
| K12 | Scoped out | row 61 | yes |
| K13 | FIXED | rows 67, 70 | yes (Wren re-review not logged, H1) |
| K14 | Documented | row 68, report §2 | yes |
| K15 | Open ("fix in Step 11") | row 76 | yes; a parallel working-tree fix is in progress (§8) and does not yet cover the tuning JSON files (M12) |

## 6. Team consistency (check 4)

### 6.1 Results

`python3 tools/check_team.py` → `TEAM CHECK PASS` before and after the edits below; knowledge audit script `AUDIT PASS` (16 folders, 0 fail, 2 warn). Stale facts were grepped for: IoU ≥ 0.5, 22 B/px, 2 GiB / 370 MB, CSP claims, polygon solidity, backgroundCV / 0.15, `cv.watershed`, `exceptionFromPtr`, schema v2, pipeline 1.0.0.

**Fixed through the generators** (`tools/skills_content.py`, `tools/team_data.py`, then `gen_agents.py`, `gen_brains.py`, `check_team.py`):

| Skill / file | Stale statement | Now |
|---|---|---|
| `opencv-js` | call `cv.exceptionFromPtr`; `node tests/run.mjs vision`; heap-growth leak test; `cv.watershed` implied | never call it (D15a), decode helpers; real verification commands; Mat accounting (N7); app uses its own flood (D12) |
| `segmentation-validation` | match IoU ≥ 0.5 | strictly > 0.5 (D3) |
| `segmentation-algorithms` | markers `D > α·max D` | `D ≥ α·globalMax` with per-component rescue (D11), in-mask flood (D12) |
| `cellular-morphometry` | solidity A/A_hull (polygon reading) | pixel count of rasterised hull, clamped ≤ 1 (D10) |
| `mathematical-morphology`, `image-preprocessing` | elliptical SE only; top-hat order only | octagon decomposition (D13), σ2 opening (D18), K14 |
| `netlify-deployment` | page CSP with `'wasm-unsafe-eval'` | strict page CSP; worker-scoped `'wasm-unsafe-eval' 'unsafe-eval'` (D2); real check commands |
| `indexeddb` | `open(…, 2)`, v1→v2 | schema 3 (`DB_VERSION = 3`), `tests/db.browser.mjs` |
| `dataset-provenance` | `tools/check_samples.py` (does not exist) | `python3 tests/fixtures/generate.py --check samples/MANIFEST.json` (run: 0 problems) |
| `technical-documentation` | `tools/check_links.py` (does not exist) | `knowledge/docs-writer/examples/02_check_links.py` |
| `browser-testing` | `docs/test-results.md` (does not exist), no db/worker/`--e2e` | actual runner behaviour |
| `indexeddb-expert` agent | deliverable `tests/db.test.mjs` | `tests/db.browser.mjs` (L9) |

Skills already correct: `browser-performance` and `webassembly` (D15 amendment 2 formula, 1024 MiB), `scientific-statistics`, `scientific-reproducibility`.

### 6.2 Stale facts left for their owners

| File:line | Stale fact | Owner |
|---|---|---|
| `knowledge/ml-evaluation-expert/docs/03-domain-shift-licensing-evaluation.md:22` | matching rule IoU ≥ 0.5 | Nova |
| `knowledge/ml-evaluation-expert/examples/01-ml-acceptance-checklist.md:17` | "deployed CSP (`'wasm-unsafe-eval'`)" | Nova |
| `knowledge/frontend-engineer/docs/03-safe-dom-and-csp.md:43` | page policy shape with `'wasm-unsafe-eval'`, `base-uri 'self'`, `form-action` (contradicts lines 40–41 and `netlify.toml:50`) | Juno |
| `knowledge/microscopy-segmentation-expert/docs/02-segmentation-review.md:8` | Advisor heuristics FG < 5 % → Triangle, background CV > 0.15 (D16, D17) | Lumen |
| `docs/00-research-overview.md:44`, `docs/21-algorithm-comparison.md:29`, `docs/ux-flows.md:236`, `docs/05-segmentation-methods.md:55`, `docs/06-instance-separation.md:21`, `docs/decision-log.md` D15(b), `README.md:94,153`, `docs/step-10-deployment-readiness.md:122-124`, `docs/known-issues.md` K2/K11 | see M2, M5, M11 | Atlas / Scribe / Lumen |

Not stale (checked): `knowledge/netlify-deploy/examples/01-netlify.toml` (a documented counter-example), `docs/15-browser-performance.md:15` (marks the 22 N estimate superseded), `docs/17` CSP rows (match `netlify.toml`).

## 7. CLAUDE.md compliance (check 5)

| Instruction | Evidence | Status |
|---|---|---|
| Objective: browser-only research workbench; never claim biological or clinical conclusions | README:5-9; `index.html` footer; `pages.js:816-817`; limitations L25; scan in §4.1 found 0 such claims | Met |
| OpenCV.js 4.12.0 vendored, runs only in the Worker; shared pure pipeline | `vendor/opencv-4.12.0/SHA256` matches; loaded only by `importScripts` in `workers/vision.worker.js:32`; `cv.` calls only in `pipeline.js` and the worker; same file used by Node tests | Met |
| One persistent worker, promise RPC, watchdog, cancel = terminate + respawn | `js/worker-client.js`; `tests/worker.browser.mjs` 30/30 today | Met |
| IndexedDB `microscope-lab`, versioned schema and migrations, originals immutable with SHA-256 | `js/db.js` `DB_VERSION = 3`; `tests/db.browser.mjs` 28/28 today | Met |
| Netlify static, `publish = "."`, no build, no env vars, no backend, no API keys | `netlify.toml:24-25` (`command = ""`); check-headers 56/0/0 today; no `fetch` to non-self origins (`js/ui/actions.js:12,19` load samples) | Met |
| Scientific limitations visible in app and docs | `index.html` footer lists the six (8-bit, synthetic validation, pixel units, morphology ≠ biology, statistics exclude segmentation uncertainty, evictable IndexedDB); README; limitations.md L1–L26 | Met |
| 16 subagents, 24 skills, knowledge per agent; roster, matrix, protocol, brains | `check_team.py` PASS; files exist | Met (M10: reviewer sets differ) |
| User talks only to Atlas; experts in parallel; hand-offs logged; independent peer review | log rows 1–76 gapless; parallel launches rows 2–11, 33, 51; reviews: H1 | **Gap (H1)** |
| Coding standards: ES modules, no framework, no build, relative paths, no `innerHTML` of user data, every Mat deleted in `finally` | `index.html` has no absolute `src`/`href`; `innerHTML` appears only in two comments; leak checks: 56,500 tracked / 0 live (bench), 33,668 / 0 (worker check 7) | Met |
| Tests: `node tests/run.mjs` and `node tests/e2e/e2e.mjs`; never report a pass without output | both run today: 4/4 (unit 133, db 28, worker 30, E2E 18); outputs are not stored in the repo | **Gap (H3)** |
| Citations: docs/19 and SOURCES.md only; labels; no fabricated DOIs; label synthetic data | §4: 0 fabricated; 13 unverified URLs, 2 DOIs missing from 19b | **Partial (M9, C3)** |
| Data privacy: all data in browser, no analytics or third-party requests, warn about export metadata | CSP `connect-src 'self'`; E2E 0 CSP violations and 0 network problems today; warnings at `view-archive.js:49`, `pages.js:126`, README Privacy | Met. Owner decision open: one commit's author e-mail is public (docs/step-10 §3, item 2) |
| Deployment: `netlify.toml` headers; verify with the docs/17 checklist | check-headers 56 PASS, check-assets 67 PASS today; live checks wait for deployment | Met (pre-deploy) |
| Git: feature branch; final submission merged to `main`; commit per step | `HEAD` = `origin/main` = `origin/claude/gracious-ritchie-gqj8mp` = `ff029d1`; steps 1, 4–10 each committed; WIP snapshot commits (L6) | Met; local ref `main` is stale (remote correct) |
| Standing: push every commit to both the session branch and `main` | the two remote refs are identical at `ff029d1`. **Step 11 edits (§8) are uncommitted**: they must be pushed to both | Met so far; pending for Step 11 |
| Standing: do not deploy until everything is complete | README "Not yet deployed"; docs/step-10 "NOT DEPLOYED"; no Netlify state in the repo | Met |
| Standing: when complete, first ask the user whether anything needs addressing and offer an instruction-by-instruction compliance checklist | not yet done; this table is the checklist (use it verbatim, add the Step 11 outcome) | **Pending (Atlas)** |

## 8. Working-tree state and changes made by this audit

* **Mine (uncommitted):** `tools/skills_content.py`, `tools/team_data.py`, 12 files under `.claude/skills/` and `.claude/agents/indexeddb-expert.md` (regenerated), `knowledge/meta-agent/docs/03-knowledge-quality-audit.md` (Step 11 section, placeholder fixed), `knowledge/SOURCES.md` (regenerated), this report.
* **Not mine:** 26 modified files under `tests/adversarial/` and `knowledge/meta-agent/examples/01-check-team-explained.md` (absolute paths replaced by `<repo>`): a parallel K15 fix. Kestrel did not touch them. I confirmed `grep -rn "/home/user\|/tmp/claude" tests knowledge` is empty in the working tree; the remaining occurrences are the tuning JSON files (M12) and prose in docs/17, docs/step-10 and known-issues K15.
* After Atlas accepts: commit and push to both the session branch and `main`; re-run `python3 tools/check_team.py` and `python3 knowledge/meta-agent/examples/02_audit_knowledge.py`.

## 9. Recommended order of work [R]

1. H1 reviews (parallel, one round) and H3 documents: Atlas, Probe.
2. M1–M3, M9 (Scribe, in-app text and sources; update `tests/pages.test.mjs` lines 127 and 154-160 with it).
3. M5, M6 (Atlas, log hygiene) and M10 (decision, then regenerate).
4. M7, M8, M11, M12, then the Low items.
5. Atlas: commit, push both refs, ask the owner the standing question and offer the §7 checklist.
