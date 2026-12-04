# 00 — Research overview, architecture recommendation and phased plan

**Project:** MicroScope Research Lab — a browser-only computational microscopy and quantitative cellular image-analysis
research workbench (OpenCV.js on WebAssembly in a Web Worker, IndexedDB archive, static Netlify hosting).
**Scope boundary:** research and education; **not** a clinical or diagnostic tool.

## Method of this research
* Official documentation (OpenCV, MDN, webassembly.org, Chrome DevTools, Netlify, Claude Code) for engineering facts.
* 52 peer-reviewed / authoritative publications (52 entries; 49 carry a DOI, entries 5, 41 and 47 do not), every one checked against Crossref DOI metadata or publisher pages
  ([19](19-literature-review.md), [19b](19b-citation-verification-log.md)).
* **Direct measurement** of the vendored OpenCV.js build where docs were unreachable or ambiguous (13, Step 1 doc).
* Evidence labels: **[E]** established/peer-reviewed, **[D]** official docs, **[R]** our engineering recommendation, **[H]** hypothesis.

## Index
| # | Document | # | Document |
|---|---|---|---|
| 01 | [Microscopy fundamentals](01-microscopy-fundamentals.md) | 14 | [WebAssembly & workers](14-webassembly-and-workers.md) |
| 02 | [Digital image formation](02-digital-image-formation.md) | 15 | [Browser performance](15-browser-performance.md) |
| 03 | [Noise & degradation](03-noise-and-image-degradation.md) | 16 | [IndexedDB research archive](16-indexeddb-research-archive.md) |
| 04 | [Preprocessing](04-preprocessing-and-enhancement.md) | 17 | [Netlify deployment](17-netlify-deployment.md) |
| 05 | [Segmentation methods](05-segmentation-methods.md) | 18 | [Ethics & limitations](18-research-ethics-and-limitations.md) |
| 06 | [Instance separation](06-instance-separation.md) | 19 | [Literature review](19-literature-review.md) · [verification log](19b-citation-verification-log.md) |
| 07 | [Morphometry](07-cellular-morphometry.md) | 20 | [Dataset catalogue](20-dataset-catalog.md) |
| 08 | [Image quality](08-image-quality-assessment.md) | 21 | [Algorithm comparison](21-algorithm-comparison.md) |
| 09 | [Ground truth & validation](09-ground-truth-and-validation.md) | 22 | [Mathematical reference](22-mathematical-reference.md) |
| 10 | [Statistics](10-statistics-and-quantitative-analysis.md) | 23 | [Validation & performance protocol](23-validation-protocol.md) |
| 11 | [Experimental design](11-experimental-design.md) | 24 | [Risk register](24-risk-register.md) |
| 12 | [Reproducibility](12-reproducibility-and-provenance.md) | 25 | [Open questions](25-open-research-questions.md) |
| 13 | [OpenCV.js reference](13-opencvjs-reference.md) | — | [Step 1: the three technologies](step-01-three-technologies.md) |

## Key findings that shape the design
1. Classical OpenCV.js segmentation (Otsu/Triangle/adaptive + distance-transform watershed) is implementable in the
   verified build; CLAHE uses `new cv.CLAHE`, NL-means is absent (13).
2. The build embeds Wasm and is single-threaded: no `.wasm` MIME or COOP/COEP needed; one worker; size caps (14, 15, 17).
3. Validation must be object-level for counting tasks; synthetic ground truth is the only exact truth available offline (09, 23).
4. Statistics must be replicate-aware (10, 11).
5. Provenance = original hash + canonical config hash + versions + output hash (12).
6. ML adds accuracy on diverse data but is not justified without a verified, licensed, browser-tested model (21).

## Architecture recommendation
```
index.html (SPA, hash routing) ── js/app.js (views) ── js/ui/* (charts, overlays, dialogs)
     │                                 │
     │                                 ├── js/db.js (IndexedDB v4: projects, images, analyses, annotations, validations, history, settings, experiments)
     │                                 ├── js/stats.js, js/validation.js (pure, unit-tested)
     │                                 └── js/worker-client.js (promise RPC, watchdog, restart, cancel)
     └── workers/vision.worker.js ── vendor/opencv-4.12.0/opencv.js (Wasm)
                                   └── js/vision/pipeline.js (pure functions on cv; shared with Node tests/benchmarks)
```

## Phased implementation plan
| Phase | Deliverable | Exit criterion |
|---|---|---|
| P1 | Vision core (`pipeline.js`) + synthetic generator + Node tests | 10 pipelines run, no Mat leaks, morphometry tests pass |
| P2 | Worker + client (watchdog, cancel, recovery) | UI responsive, restart works |
| P3 | IndexedDB v1→v2 + export/import + reset | migration test passes, reload persists |
| P4 | UI: library, analysis workspace, compare, morphometry, QC | E2E scenario passes |
| P5 | Quant lab (replicate-aware stats, SuperPlot) + validation lab (annotation, metrics) | stats unit tests pass |
| P6 | Reproducibility (reproduce button, history), docs pages, resources | hash-identical re-run |
| P7 | Validation + performance reports, Netlify config, E2E in Chrome | reports generated from real runs |
