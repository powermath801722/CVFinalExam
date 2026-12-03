# In-app wording fixes for Juno (Scribe review, handoff row 52)

Apply together with Wren/Sable review items. Proposed text is Scribe's; Atlas approved all items.

| # | File:line | Issue | Proposed |
|---|---|---|---|
| 1 | view-learn.js:31 | "Stalled" is not a UI string | "The status says “Processing — still working”, or an analysis timed out" |
| 2 | view-learn.js:32 | "fastest default" unsupported | "Use Retry at 1024 px, or choose a simpler method such as the global threshold. Otsu + Watershed is the recommended default, not the fastest." |
| 3 | view-learn.js:38 | Firefox/Safari untested (K4) | "The app is tested in Chromium. Firefox and Safari have not been tested; if the problem persists, try Chromium." |
| 4 | view-learn.js:40 | "only durable copy" overstated | "an export file is the copy that survives browser storage clearing; keep it outside the browser." |
| 5 | view-learn.js:44 | all-or-nothing write unverified | "a failed check stops the import with a named error" (unless verified atomic) |
| 6 | view-learn.js (new) | K6 missing | "Export says the project is too large" → packages limited to ≈ 400 MiB; export fewer/smaller; nothing is written |
| 7 | view-quant.js:98 | means vs medians | label by selected summary (`means`/`medians`) with unit |
| 8 | view-quant.js:103 | not labelled exploratory | "Results (exploratory: one pre-chosen comparison)" |
| 9 | view-quant.js:92 | jargon | "...so a p-value from them would overstate the evidence (pseudoreplication)." |
| 10 | view-qc.js:69 | contradicts K1 | "Focus measure (Laplacian variance). Higher usually means sharper, but it depends on image content. Compare only within this project." |
| 11 | view-qc.js:71 | wording | "Possible issue: unusually low focus for this project (more than 3 MAD below the median)" |
| 12 | view-qc.js:80 | internal ID shown | "Blur detection from a single image is unreliable, so focus is only compared within the project." |
| 13 | view-qc.js:74 | Background CV unexplained (K2) | add title: "Relative spread of background brightness. Depends on camera offset and noise; not a reliable uniformity measure on its own." |
| 14 | view-validate.js:19 | "AP" ambiguous | "DSB score (mean TP/(TP+FP+FN) over IoU 0.50–0.95)" |
| 15 | view-validate.js:140 | macro mean wording | "Average over saved validations, mean ± SD; images saved more than once count more than once." |
| 16 | view-morphometry.js:~80 | no circularity caution in view | when circularity selected: "Circularity can exceed 1 for small objects and on pixel grids. That is a digitisation artefact, not “rounder than a circle”. See Learn › Morphometry." |
| 17 | view-project.js:235 | polarity hint ambiguous | "Whether the objects are brighter or darker than the background. Dark objects on a bright background need Invert in Analyze." |
| 18 | view-archive.js:36 | persistence overstated | "Persistent storage is granted. This makes automatic clearing less likely, but export regularly anyway." |
| 19 | index.html:57 | px vs µm | "Measurements are in pixels (px, px²) unless you enter a pixel size in µm per pixel. µm values are only as accurate as that pixel size." |
| 20 | index.html:59 | stats | "Statistics exclude segmentation uncertainty. Group comparisons are exploratory and need at least 2 biological replicates per group." |
| 21 | index.html:17 | brand | use "MicroScope Research Lab" consistently |
| 22 | charts.js:149,162 | "mean of replicates" when median | label by selected summary, e.g. "mean of replicate medians (95% CI)" |
| 23 | app.js:159 | duplicated title | `docTitle = title.includes(APP_TITLE) ? title : \`${title} · ${APP_TITLE}\`;` and route view-analyze.js:171 through the same formatter |
