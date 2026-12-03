# Hand-off log (Step 9 onward)

Every hand-off goes through Atlas. Format: `# | stage | from → to | artifact | purpose | outcome`.
These are real subagent runs of the project agents in `.claude/agents/` (launched with the Agent tool, each with its own model,
skills and knowledge folder), started from one Claude Code session acting as Atlas.

| # | Stage | From → To | Artifact | Purpose | Outcome |
|---|---|---|---|---|---|
| 1 | A | Atlas → all | docs/architecture.md | Module contracts | Published before any code |
| 2 | B | Atlas → Iris (opencv-expert) | contract §1 | Vision pipeline + tests | launched (parallel) |
| 3 | B | Atlas → Verity (validation-expert) | contract §5, docs/23 | Synthetic samples + validation.js | launched (parallel) |
| 4 | B | Atlas → Quinn (statistics-expert) | contract §5 | stats.js | launched (parallel) |
| 5 | B | Atlas → Ledger (indexeddb-expert) | contract §4 | db.js, labels.js, provenance.js | launched (parallel) |
| 6 | B | Atlas → Forge (wasm-expert) | contracts §1–3 | Worker, client, benchmarks | launched (parallel) |
| 7 | B | Atlas → Harbor (netlify-deploy) | D1, D2, docs/17 | netlify.toml, serve.mjs | launched (parallel) |
| 8 | B | Atlas → Wren (ux-designer-apple-hig) | routes §6 | docs/ux-flows.md | launched (parallel) |
| 9 | B | Atlas → Sable (ui-designer-apple-liquid-glass) | routes §6 | css/app.css | launched (parallel) |
| 10 | B | Atlas → Lumen (microscopy-segmentation-expert) | docs/21 | advisor.js, algorithm-decisions.md, frozen configs | launched (parallel) |
| 11 | B | Atlas → Scribe (docs-writer) | docs/ | in-app pages + resources | launched (parallel) |
| 12 | B | Harbor → Atlas | netlify.toml, tools/serve.mjs, tools/check-headers.mjs | Deploy config | Accepted pending review: 61 PASS / 5 WARN (app files absent) / 0 FAIL. Open: Netlify `*` scope and header merging unspecified in docs [U] → avoided by non-overlapping rules |
| 13 | B | Atlas → Forge | Harbor's config | Peer review (Forge reviews Harbor) | queued after Forge's build task |
| 14 | B | Quinn → Atlas | js/stats.js, tests/stats.test.mjs | Statistics | 13/13 tests pass; API notes forwarded to Juno |
| 15 | B | Atlas → Euler (morphology-expert) | js/stats.js | Independent peer review (reviewer per matrix) | launched |
| 16 | B | Euler → Atlas | review of stats.js | Peer review | ACCEPT WITH CHANGES: 0 blocking, 7 non-blocking (N1 '' coerced to 0, N2 null outlier, N3 p underflow, N4 exact MW for unbalanced n, N5 tinv(0.5), N6 shared replicate ids, N7 bootstrap at n=3). Checked vs scipy to ~1e-12, CI coverage 95.55% (20k sims) |
| 17 | B | Atlas → Quinn | Euler's findings N1–N6 | Fix round | sent |
| 18 | B | Verity → Atlas | generate.py, 10 synthetic samples + MANIFEST, js/validation.js | Ground truth + metrics | 15/15 tests; mutation test catches >= bug; deterministic manifest. Contract change accepted as D5; docs/09 corrected to ">" |
| 19 | B | Atlas → Juno, Probe | Verity's API notes | Integration inputs | queued for stage C |
| 20 | B | Ledger → Atlas | js/db.js, labels.js, provenance.js | Persistence | 15/15 Chromium + 9/9 Node; mutation checks caught by suite; docs/16 updated with as-built schema |
| 21 | B | Atlas → Probe (qa-engineer) | Ledger's persistence layer | Independent review (reviewer per matrix; Forge also reviews after his build) | launched |
| 22 | B | Scribe → Atlas | js/ui/pages.js (10 pages, 118 resource links, 51 papers copied from docs/19) | In-app science + Resources | 9/9 tests. Flagged docs/06/09 "≥" inconsistency → fixed to ">" (D3). Feature claims in pages to be checked against final UI by Probe |
| 23 | B | Wren → Atlas | docs/ux-flows.md (status machine, journeys, per-route specs, §7 parameters, §8 destructive patterns, §11 canvas keymap, §13 WCAG) | UX spec | Accepted; open items resolved as D7, D8; docs/10 wording aligned |
| 24 | B | Atlas → Juno | ux-flows.md + 10 key requirements | Frontend input | queued for stage C |
| 25 | B | Quinn → Atlas | stats.js fix round | Euler N1–N6 | 16/16 tests; re-run by Atlas confirms. stats.js ACCEPTED |
| 26 | B | Sable → Atlas | css/app.css, docs/ui-design-system.md, tools/contrast-check.mjs | Visual system | 183/183 contrast checks (both themes, glass over black/white); 0 CSP violations in Chromium; 375 px no horizontal scroll |
| 27 | B | Atlas → Juno | Sable's markup requirements (marker shapes per replicate, overlay cat-1..7 + halo, viewer range before divider, popovers outside glass) | Frontend input | queued for stage C |
| 28 | B | Lumen → Atlas | js/advisor.js (21/21 tests), docs/algorithm-decisions.md, benchmarks/configs.json (10 frozen configs + SHA-256) | Advisor + decisions + frozen configs | Accepted. Measured on TUNING seeds only: single-image blur not detectable with Laplacian variance (rule removed; project-relative rule kept); backgroundCV>0.15 never fires on protocol data (offset/noise dependent) → open item for Iris |
| 29 | B | Atlas → Verity | benchmarks/configs.json + Lumen's notes (+inv brightfield, α sweep 0.3/0.4/0.5) | Validation run input | queued until pipeline accepted |
| 30 | B | Probe → Atlas | Adversarial review of db.js/labels.js/provenance.js (scripts in tests/adversarial/) | ACCEPT WITH CHANGES | B1 blocking: pngBlobToLabels silently mis-decodes 16-bit, palette and partial-alpha PNG masks. N1 export >~400 MB fails (string cap); N2 shallow import validation (dup ids, shared idMap); N3 import does not re-verify configHash; N4 own `__proto__` keys survive; N5 listImages(undefined) returns all; N6 weak write validation (umPerPixel ≤ 0); N7 canonicalJSON non-plain objects/sparse arrays; N8 history has no byProject index. PASS: concurrency, rollback, tamper, XSS-shaped strings |
| 31 | B | Atlas → Ledger | Probe report (B1, N1–N8) | Fix persistence layer | in progress |
| 32 | B | Iris → Atlas | js/vision/pipeline.js, tests/vision.test.mjs | Vision pipeline per architecture §1 | Received; Atlas re-ran `node --test tests/vision.test.mjs` → 18/18 pass, heap growth 0. Notes in docs/notes/pipeline-notes.md. Watershed refinements: per-component markers, dams reassigned. Perf: exact top-hat r25 ≈ 7 s at 2048² |
| 33 | B | Atlas → Lumen, Euler | pipeline.js | Parallel peer review (science; morphometry/morphology) | in progress; Forge review queued after worker hand-back |
| 34 | B | Forge → Atlas | workers/vision.worker.js, js/worker-client.js, benchmarks/bench.mjs, tests/worker.browser.mjs | Worker + VisionClient per arch §2–3 | Worker layer PASS (cancel, watchdog, errors, transfers, rAF max gap 16.8 ms). Browser test 9/10 and bench consistency FAIL caused by pipeline bug: stale typed-array views after Wasm heap growth in watershedStage (count 0 on first 2048² run on fresh heap). Full-res 4096² reaches 1024 MB heap (OOM risk; docs/15 estimate 370 MB was wrong) |
| 35 | B | Atlas → Iris | Forge issues 1 (BLOCKING stale views), 3 (err.stage='config', pointer decoder) | Fix pipeline | in progress; top-hat perf (Forge 2) waits on Lumen's review |
| 36 | C | Atlas → Juno | All contracts + notes (pipeline, worker-client API, security notes) | Build SPA, charts, E2E, tests/run.mjs | in progress (parallel with Iris fix and Ledger fixes) |
| 37 | B | Atlas → Probe | Forge's worker layer | Adversarial review (races, OOM, transfers, CSP) | in progress |
| 38 | B | Euler → Atlas | Morphometry review of pipeline.js (probes in tests/adversarial/euler/) | APPROVE after B1 | B1 solidity polygon-based (ring 0.98, thin L 0.0016). N1 circularity grid bias (half-pixel disc r5 → 1.025; 10-px square 0.970), N2 solidity size dependence, N3 descriptors drift with downsampling, N4 minArea deletes watershed fragments, N5–N6 conventions, N7 no major/minor axes, N8 loose tests. Verified area, calibration, orientation (≤0.08°), opening/closing/fillHoles |
| 39 | B | Atlas → Iris | Euler B1 (D10), N7 (D9), N4 code comment | Pipeline fixes | in progress (with K7) |
| 40 | B | Atlas → Euler | N1–N6, N8 | docs/07, docs/22, tests/morphometry.test.mjs | in progress |
| 41 | B | Ledger → Atlas | js/db.js, js/labels.js, js/provenance.js (+tests, docs 12/16, arch §4) | Fix Probe B1, N1–N8 | Accepted. Atlas re-ran: db.browser 27/27, provenance 21/21. Own PNG decoder (16-bit, palette, Adam7, CRC); named errors; DB v3 with history.byProject migration. Caller notes appended to docs/notes/juno-security-notes.md. Open: real Fiji/Cellpose exports untested; Probe's probe-db sections E/F use old API |
| 42 | B | Euler → Atlas | docs/07, docs/22, tests/morphometry.test.mjs, docs/notes/morphometry-page-notes.md | Morphometry docs + pinned tests | Accepted; Atlas re-ran morphometry 18/18 (against Iris's working-tree D9/D10 change). Notes for Scribe delivered |
| 43 | B | Iris → Atlas | pipeline.js (stale-view fix in watershedStage + computeQC; D9 axes; D10 pixel solidity; err.stage='config'; decodeCvException exported), vision.test.mjs, worker decoder delegation, docs/13 build facts | K7 + Euler items | Accepted. Atlas re-ran: vision 22/22 (fresh-instance 2048² 841/841), worker.browser 10/10. Iris also reported bench consistency PASS. Pre-fix code shown to corrupt QC noiseSigma silently (2.97 → 756) |
| 44 | B | Lumen → Atlas | Science review of pipeline.js (probes in tests/adversarial/lumen/) | ACCEPT WITH CHANGES | B1 marker rule changes α semantics → D11; B2 cv.watershed asymmetric → D12 Meyer flood; top-hat octagon 14× faster → D13; N1 backgroundCV offset-dependent (K2 still open); N2 Triangle after top-hat dilates masks → advisor rule B1 only with background none; N3 C integer; N4 small pairs never split |
| 45 | B | Atlas → Iris | D11–D14 | Implement in pipeline.js + tests | in progress |
| 46 | B | Atlas → Lumen | N2, N4, D11–D13 rationale | advisor.js rule B1, algorithm-decisions §3/§4.3/§11 | in progress |
| 47 | B | Probe → Atlas | Adversarial review of worker layer (tests/adversarial/probe-worker*.mjs) | NOT ACCEPTED YET | B1 post-OOM poisoned module reported as ready; B2 ~1 GiB alloc or exceptionFromPtr(garbage) crashes renderer. N1 late source snapshot; N2 spawn per cancel/restart; N3 no terminal catch; N4 loose plain-object coercion; N5 cancel/init semantics; N6 stale heap info; N7 HEAPU8 leak check blind; N8 slow legal configs vs 60 s watchdog; N9 OOM wording. PASS: races, exactly-once settlement (223 promises), FIFO, dispose, transfers, hostile config, CSP D2 sufficient, responsiveness (max rAF gap 17 ms @1024²) → D15 |
| 48 | B | Atlas → Forge | Probe B1, B2(b,d,e), N1–N4, N6, N7, N9 | Worker/client hardening | in progress |
| 49 | B | Atlas → Iris | D15 (a) drop exceptionFromPtr, (c) maxSide max 4096, N8 tophat radius cap | pipeline.js | queued with D11–D14 |
| 50 | C | Juno → Atlas | index.html, js/app.js, js/router.js, js/ui/* (29 modules), css/app.css §19, tests/e2e/e2e.mjs, tests/run.mjs | SPA + charts + E2E | Accepted for review. Atlas re-ran E2E: 14/14, 0 CSP violations, 0 console/network problems. Gaps documented (extra #/morphometry and #/qc routes, narrow-width nav bar instead of Menu, duplicated Learn title, eviction heuristic). Unit group had 1 failure from Iris's in-progress pipeline edit |
| 51 | C | Atlas → Wren, Sable, Scribe | Running app | Parallel UX/a11y, visual, content review | in progress |
| 52 | C | Scribe → Atlas | js/ui/pages.js (morphometry callout + corrections), tests/pages.test.mjs | Morphometry page + review of Juno's text | Accepted; Atlas re-ran pages 11/11. 23 wording fixes → docs/notes/juno-wording-fixes.md (queued for Juno with Wren/Sable items). Atlas decision: in-app evidence label "[E: measured…]" → "[measured, synthetic]" (page legend); Euler to reconcile AR 2.001 (contour moments) vs 1.984 (pixel moments) in knowledge/morphology-expert |
| 53 | B | Lumen → Atlas | js/advisor.js v1.1.0 (23/23), docs/algorithm-decisions.md v1.1, tests/adversarial/lumen/nu/* | N2 gate, docs, illumination metric | Accepted → D16 (remove B1), D17 (M9 replaces backgroundCV), D18 (smoothed top-hat opening); [E] labels on in-repo measurements in decision log corrected to [measured, synthetic] |
| 54 | B | Atlas → Iris / Lumen / Scribe | D16–D18 | pipeline.js (D17 M9, D18), advisor.js (D16, C1 warning), pages.js:441 | queued/in progress |
| 55 | B | Forge → Atlas | worker + client hardening (B1 fatal/poisoned → restart; B2 no exceptionFromPtr + pre-flight; N1–N9), bench Mat-accounting leak check | Probe fixes | Accepted; Atlas re-ran worker.browser 23/23. Bench (pipeline 1.1.0 WIP, octagon top-hat): 2048² 1016 ms (was 6615), leak 0 live of 56260. D15 amendment logged. Open: recalibrate bytes/analysis-px; Probe section I needs timeoutPerMegapixelMs:0 |
| 56 | C | Scribe → Atlas | pages.js D16 wording + D17 "planned" paragraph, pages 12/12 | Content | Accepted. Follow-up: update D17 paragraph from "planned" to shipped once Iris lands M9 |
