# Troubleshooting and recovery

**Sources:** code paths named inline (read 2026-12-04 from the working tree at HEAD `4041e89` plus uncommitted changes in `js/app.js`, `js/ui/jobs.js`, `js/ui/status.js`, `js/ui/view-analyze.js`, `js/ui/viewer.js`, `js/ui/recovery.js` and others, all Juno's work in progress) ; [decision log](decision-log.md) (D1–D20) ; [known issues](known-issues.md) (K1–K17) ; [responsibility matrix](responsibility-matrix.md) ; [expert roster](expert-roster.md) ; [IndexedDB archive](16-indexeddb-research-archive.md) ; [Netlify deployment](17-netlify-deployment.md) ; [limitations](limitations.md) ; [morphometry](07-cellular-morphometry.md) ; [statistics](10-statistics-and-quantitative-analysis.md) ; [performance report](performance-report.md).

**Evidence labels:** [E] peer-reviewed or consensus, [D] official documentation, [R] engineering recommendation, [H] hypothesis, [U] uncertain or not verified here, [measured] a command run on 2026-12-04 (command and machine named), [planned — verify] behaviour that exists only in uncommitted work and needs owner confirmation.

**Status of this page:** the Chrome DevTools documentation (developer.chrome.com) and MDN could not be reached from the build sandbox on 2026-12-04, so DevTools panel names are [U] until checked in a browser. Strings below were copied from the code as it stood on that date; the in-app wording may change while Juno's recovery work lands.

## 1. Quick triage

| What you see | Go to |
|---|---|
| Pill stays on “Initialising OpenCV”, or “Image engine problem” banner says “could not start” | [1](#1-opencvjs-fails-to-load), [2](#2-webassembly-initialization-fails) |
| “Processing — still working”, “stopped responding”, or “stopped unexpectedly” | [3](#3-worker-crashes-or-becomes-unresponsive), [6](#6-processing-takes-too-long) |
| “Image too large”, “ran out of memory”, “High memory use” | [5](#5-images-exceed-available-memory) |
| Import row says “could not be read as an 8-bit PNG or JPEG image” | [4](#4-image-decoding-fails), [18](#18-unsupported-image-formats-produce-unexpected-behavior) |
| “Database update waiting” or “Reload needed” | [9](#9-database-upgrades-become-blocked) |
| “Could not save in the browser archive” or “Nothing was changed” | [10](#10-indexeddb-transactions-abort) |
| “Storage N% full” or “Projects missing” | [11](#11-storage-quota-is-exceeded) |
| Verify archive reports problems, or export/import fails | [12](#12-research-projects-become-corrupted-or-incomplete), [13](#13-export-or-import-fails) |
| Old UI after a deploy, or the banner “Update available — Reload” | [14](#14-cached-application-assets-become-outdated) |
| App does not open offline: browser error page `net::ERR_INTERNET_DISCONNECTED`, or pill “Offline — working from cached copy” | [19](#19-app-does-not-open-offline) |
| Edges look wrong or empty in the Edge Lab | [20](#20-edges-look-wrong-or-empty) |
| Netlify deploy or post-deploy check fails | [15](#15-netlify-deployment-fails) |
| Lengths or areas in µm look wrong | [16](#16-incorrect-image-calibration-produces-misleading-physical-measurements) |
| Statistics refused, or p-values look too good | [17](#17-statistical-results-become-invalid-because-of-inappropriate-replication) |
| Masks empty or counts implausible | [8](#8-segmentation-produces-empty-or-incorrect-masks) |

## 2. Safety rules before any reset or reproduction

1. **Export first.** Archive → Export… writes one `.msrl.json` per project. Browser storage can be evicted or cleared; the export file is the only durable copy ([limitations](limitations.md) L18; [IndexedDB archive](16-indexeddb-research-archive.md) “Quotas and persistence”).
2. **Originals and annotations are never deleted by recovery.** Reset, Delete image and Delete project always ask for confirmation. “Clear temporary processing resources” does not touch IndexedDB (`js/ui/recovery.js` header; committed in b208b9e).
3. **Reproduce on synthetic data.** Use the bundled samples (labelled SYNTHETIC) or a scratch copy of the repository. Never run adversarial probes against a site holding real data.
4. **Do not edit records in DevTools.** Changing a stored blob or field breaks the SHA-256 and `configHash` checks; Verify archive will report it ([IndexedDB archive](16-indexeddb-research-archive.md) “Integrity”).

## 3. Recovery tools in the app

### 3.1 Available now (in committed code, read 2026-12-04)

- **Status pill** (top bar). Click to open the popover. It shows the state text and the buttons for that state. Buttons seen in code (`js/ui/status.js`, `_actionButton`): Cancel, Keep waiting, Restart engine, Retry, Retry at 1024 px, Run again, Review parameters, Adjust parameters, Copy error details, Open Troubleshooting, Learn why, Export projects, Review storage, Verify archive, Request persistent storage, Dismiss, Dismiss for this session, Close.
- **Engine banner** titled “Image engine problem” (danger tone). It appears for the error codes `init-failed`, `worker`, `oom` and `timeout` and carries the same actions as the pill.
- **Archive → Recovery** (`js/ui/view-archive.js`). Text: “If an analysis hangs or the engine misbehaves, cancel it or restart the engine. Your stored images and analyses are not affected.” Buttons: **Cancel current job** and **Restart image engine**. When idle it shows “No job is running.” Results: “Cancelling. The engine restarts; saved data is unchanged.”, “Restarting the image engine…”, “Image engine restarted.”
- **Archive → Storage, Export and import, Verify archive, History** (`js/ui/view-archive.js`).
- **Archive → Danger zone → Reset database…**. The dialog title is “Reset database?”. It says the reset deletes the projects, images and analyses stored in this browser and that exported files are not affected. Buttons: **Export all projects**, **Cancel** (focused by default) and **Delete Everything**. Delete Everything stays disabled until “RESET” is typed in the field labelled “Type RESET to confirm”. If another tab blocks the reset, the dialog says: “Reset is waiting for other tabs of MicroScope Research Lab to close. Close them, then select Delete Everything again.”
- **Banners** (`js/app.js`, `js/ui/status.js`): “Database update waiting” (blocked upgrade), “Reload needed” (another tab changed the archive), “Browser storage unavailable” (IndexedDB could not open), “Projects missing” (storage was cleared), “High memory use” (heap above 768 MiB), “Storage N% full” (80% or more).

### 3.2 Interrupted-analysis and resource recovery (committed in b208b9e)

- **Archive → Recovery → Clear temporary processing resources** (`js/ui/view-archive.js`). Refused while a job runs. Otherwise it releases page caches (QC results, hand-off result, overlay canvases) and restarts the worker. Result text: “Engine memory (Wasm heap): X MB before, Y MB after. N cached items released in this page.” E2E (Juno, 2026-12-04): 1024 MB before, 128 MB after. It never touches IndexedDB.
- **Interrupted analysis.** A small descriptor is kept in `localStorage` under `msrl.activeJob` while a job runs (`js/ui/recovery.js`). After a reload or a fatal engine error the banner “Analysis interrupted” reads “An analysis of “<name>” was interrupted… Nothing was saved from it and your stored data is unchanged.” with **Re-run**, **Discard** and **Troubleshooting guide**. The same choice also appears in Archive → Recovery. Live jobs in other tabs are ignored (heartbeat under 6 s). Compare runs are not tracked.
- **Export first.** Offered on Reset (all projects), delete project and delete image. Delete image always asks for confirmation.
- **Links.** `docs/troubleshooting.md` is linked from the Troubleshooting page, Archive → Recovery, the engine-error banner and the interrupted banner.
- **Naming.** The assignment says “Reset processing worker”; the UI label is **Restart image engine** (Archive) and **Restart engine** (pill). This page uses the UI labels.

Probe test for the recovery interface: `node tests/troubleshooting.browser.mjs --only R` (real: Clear temporary processing resources, cancel from Archive > Recovery, the interrupted-analysis flow, and the Reset dialog with typed RESET).

## 4. Failure categories

Each category lists: observable symptoms, likely causes, safe reproduction, DevTools inspection, responsible agent, immediate recovery, permanent prevention, verification. Agent names follow the [responsibility matrix](responsibility-matrix.md).

### 1. OpenCV.js fails to load

**Observable symptoms**
- Pill label “Initialising OpenCV” with the text “Preparing the image engine (OpenCV.js). It runs only on this device…” (`js/ui/status.js` `derive`), then the banner “Image engine problem”: “The image engine could not start: <message>. Browsing and the archive still work.”
- Messages from code: `init timeout after 45000 ms` (`js/worker-client.js`, `initTimeoutMs` default); `Worker error: script failed to load or threw (check CSP and paths)` (`onerror`); `opencv.js loaded but did not define cv`; `OpenCV runtime initialised without cv.Mat`; `OpenCV runtime aborted: <what>` (`workers/vision.worker.js`).

**Likely causes**
- Missing or moved `vendor/opencv-4.12.0/opencv.js`; the worker imports `../vendor/opencv-4.12.0/opencv.js` relative to `workers/` ([D1](decision-log.md), [D19](decision-log.md)).
- Worker CSP blocks the script or its `eval` ([D2](decision-log.md)).
- Browser policy blocks WebAssembly (managed browsers) [U].

**Reproduce safely**
- Positive case: `node tests/worker.browser.mjs` (check “init → ready with OpenCV 4.12.0”).
- Negative case on a copy: copy the repository to the scratchpad, delete `vendor/opencv-4.12.0/opencv.js` there, run `node tools/serve.mjs --root <copy> --port 8099`, open the page. Expect the banner above with a 404 for opencv.js.
- `node tests/adversarial/probe-worker-csp.mjs` runs init under several CSP variants (exists; not re-run here).

**Inspect in Chrome DevTools**
- Network: filter `opencv`; status must be 200; response size about 8 MB [measured by `tools/check-assets.mjs`, file listed].
- Console: look for “Refused to load”, “Worker error”, or a `Failed to execute 'importScripts'` message [U wording].
- Sources → Threads [U name] lists the dedicated worker `vision.worker.js` once it starts.

**Responsible agent:** Forge (`wasm-expert`), worker and loader owner. Harbor (`netlify-deploy`) for vendor path and headers. Iris (`opencv-expert`) for the OpenCV API surface.

**Immediate recovery**
- Restart engine (status pill → Restart engine, or Archive → Recovery → Restart image engine).
- Hard reload (Ctrl/Cmd+Shift+R). Browsing and import still work while the engine is down.
- Do not clear site data to fix a load error; it deletes the archive (section 5.8).

**Permanent prevention**
- Single pinned OpenCV.js file, versioned path, SHA-256 pin ([D1](decision-log.md), [D19](decision-log.md)).
- Worker-only CSP relaxation ([D2](decision-log.md)); `netlify.toml` `/workers/*` rule.
- `tools/check-assets.mjs` compares the served file with `vendor/opencv-4.12.0/SHA256`.

**Verify the fix**
- Probe test: `node tests/troubleshooting.browser.mjs --only 1`. Simulated: opencv.js blocked with HTTP 404 (request interception). Command also runs a truncated-file case under category 2.
- `node tests/worker.browser.mjs` → expect `PASS init → ready with OpenCV 4.12.0` and `30/30 checks passed` ([measured 2026-12-04, Chromium 158.0.8127.36]).
- `node tools/check-assets.mjs` → expect `sha256 … equals vendor/opencv-4.12.0/SHA256` and `0 FAIL` ([measured, 67 PASS]).

Related: D1, D2, D19. Known issues: none open for this category.

### 2. WebAssembly initialization fails

**Observable symptoms**
- Same banner as category 1 (“The image engine could not start: …”).
- `OpenCV runtime unusable after an earlier fatal error (<message>)`, which the client reports as fatal and restarts ([D15](decision-log.md) d).
- `OpenCV runtime failure (<message>). The worker will be restarted.` for a `WebAssembly.RuntimeError`.
- Embind `EvalError` when `'unsafe-eval'` is missing from the worker CSP. [U] exact text; [D2](decision-log.md) records that `'wasm-unsafe-eval'` alone fails in Chromium.

**Likely causes**
- Worker CSP lacks `'unsafe-eval'` for the OpenCV.js Embind glue ([D2](decision-log.md)).
- WebAssembly disabled or blocked by policy [U].
- A module poisoned by an earlier out-of-memory error ([D15](decision-log.md)).

**Reproduce safely**
- `node tests/worker.browser.mjs` (positive, includes B1 fatal-restart checks).
- `node tests/adversarial/probe-worker-csp.mjs` (CSP variants; exists, not re-run here).
- `node tests/adversarial/probe-worker3.mjs efp` (exceptionFromPtr section; exists, not re-run here).

**Inspect in Chrome DevTools**
- Network → `vision.worker.js` → Headers: `Content-Security-Policy` must be `default-src 'none'; script-src 'self' 'wasm-unsafe-eval' 'unsafe-eval'; base-uri 'none'` ([netlify.toml](../netlify.toml) `/workers/*`).
- Console: `EvalError`, `CompileError`, `RuntimeError`, `Aborted(...)`.

**Responsible agent:** Forge (`wasm-expert`); Harbor for the header; Probe for the CSP test.

**Immediate recovery**
- Restart engine. Fatal errors already trigger terminate and respawn.
- If restart fails twice, reload the page, then check the worker header in DevTools.

**Permanent prevention**
- Worker-scoped `unsafe-eval` only, never on the page ([D2](decision-log.md)); page CSP stays strict.
- Terminate and respawn on fatal errors ([D15](decision-log.md) d).
- `tools/check-headers.mjs` asserts the worker CSP by exact match ([D19](decision-log.md) text).

**Verify the fix**
- Probe test: `node tests/troubleshooting.browser.mjs --only 2`. Real files: truncated opencv.js (200 KB of the real file), worker served without wasm-unsafe-eval, a byte-flipped embedded Wasm payload.
- `node tools/check-headers.mjs` → expect `== 57 PASS, 0 WARN, 0 FAIL ==` ([measured 2026-12-04]).
- `node tests/worker.browser.mjs` → expect `30/30 checks passed`.

Related: D1, D2, D15, D19. Known issues: none.

### 3. Worker crashes or becomes unresponsive

**Observable symptoms**
- Pill “Processing — still working” with text “This step is taking longer than expected (no progress for 20 s). It will be stopped automatically after 90 s.” Buttons: Keep waiting, Cancel (`js/ui/status.js` STALL_MS = 20000).
- After the watchdog: “The analysis stopped responding after 90 s and was stopped. Your stored data is unchanged.” Buttons: Retry at 1024 px, Retry, Copy error details.
- Retry pressed during an engine restart: “Waiting for the image engine… the analysis will run again as soon as it is ready.” After 60 s without a ready engine: “The image engine did not become ready. Use Restart engine.” (`js/ui/status.js`, commit f9caf7a).
- After a crash: “The image engine stopped unexpectedly during <stage> (<message>). Your stored data is unchanged.” Buttons: Restart engine, Copy error details.
- Pill “Recovering”: “Restarting the image engine after a problem. Your stored data is safe. The parameters on screen are unchanged: use Run again when the engine is ready.”
- `Worker message could not be deserialised (messageerror)`; `Worker error: …`.
- Cancel: pill “Cancelled”: “Analysis cancelled. Your images and saved analyses are unchanged; the unfinished result was discarded.”

**Likely causes**
- A WebAssembly call cannot be interrupted; Cancel and the watchdog terminate the worker instead ([pages](../js/ui/pages.js) processing note).
- Very slow job (see category 6) or fatal error after out-of-memory ([D15](decision-log.md)).
- Malformed message or structured-clone failure.

**Reproduce safely**
- `node tests/worker.browser.mjs` checks “watchdog (30 ms) → timeout rejection, recovering → ready, next job works” and “cancel during 4096² job → rejected 'cancelled', next job works” ([measured: 30/30]).
- Manual on a bundled sample: start an analysis and press Cancel; expect the Cancelled text above.
- `node tests/adversarial/probe-worker3.mjs oom-watchdog` (exists, not re-run here).

**Inspect in Chrome DevTools**
- Console: `Worker error:` and `VisionClient onState handler threw`.
- Sources → Threads [U name]: pause on exceptions inside `workers/vision.worker.js`.
- Network: none (the worker is local).

**Responsible agent:** Forge (`wasm-expert`) owns worker, watchdog and cancel. Juno (`frontend-engineer`) owns status texts. Probe (`qa-engineer`) reviews.

**Immediate recovery**
- Cancel (pill, or Archive → Recovery → Cancel current job).
- Keep waiting if progress resumes; otherwise Restart engine.
- Retry at 1024 px for a large image.

**Permanent prevention**
- Fatal errors terminate and respawn ([D15](decision-log.md) d); watchdog scales with pixel count ([D15](decision-log.md) e).
- Cancel is terminate plus respawn; coalesced restarts ([worker-client](../js/worker-client.js)).
- Known residuals: [K16](known-issues.md) (pathological 1-pixel-object content can exceed the estimate); [K8](known-issues.md) (4096² full resolution fills the heap, so the heap warning and restart are the recovery).

**Verify the fix**
- Probe test: `node tests/troubleshooting.browser.mjs --only 3`. Simulated: a synthetic ErrorEvent on the live Worker (crash); an unresponsive worker (analyze messages swallowed, watchdog shortened to 0.3 s).
- `node tests/worker.browser.mjs` → `30/30 checks passed` ([measured]).
- `node tests/e2e/e2e.mjs` scenario “run the default analysis” → PASS ([measured 2026-12-04]).

Related: D2, D15. Known issues: K8, K16.

### 4. Image decoding fails

**Observable symptoms**
- Import queue row (`js/ui/view-project.js` → `importFiles`, `js/ui/images.js`): “could not be read as an 8-bit PNG or JPEG image.” Summary: “Imported N of M images.” A corrupt header is reported with this text and never with the 64 Mpx text: the PNG IHDR length, type and CRC and the JPEG SOF are validated before the size check (commit f9caf7a).
- Thrown as `DecodeError` when the magic bytes are not PNG or JPEG (GIF, WebP and BMP fall here, see category 18) or when `createImageBitmap` rejects (`decode failed`).
- The pipeline status template for `decode` (“could not be read as an image. The file may be damaged or not a real PNG/JPEG…”) appears only where a `DecodeError` is passed to the status pill; the project import path excludes it.

**Likely causes**
- Damaged or truncated file; mislabelled extension (sniffing uses magic bytes, not the name).
- Browser cannot decode the variant (e.g., unusual JPEG) [U].

**Reproduce safely**
- Create a text file, rename it `bad.png`, and import it into a scratch project. Expect the row text above and no new image in the archive.
- `node tests/db.browser.mjs` covers label-PNG decoding (28/28 [measured]); it does not cover original-image decoding.

**Inspect in Chrome DevTools**
- Application → IndexedDB → microscope-lab → images: confirm no record was written for the failed file.
- Console: `Unhandled rejection` only if the error escaped; import errors are caught per file.

**Responsible agent:** Juno (`frontend-engineer`) for the import UI and messages (`js/ui/images.js`); Ledger (`indexeddb-expert`) for stored originals and the PNG label decoder (`js/labels.js`, [IndexedDB archive](16-indexeddb-research-archive.md) “PNG label import”). The responsibility matrix has no explicit row for image import; this assignment is flagged for Atlas.

**Immediate recovery**
- Check the file opens in another image program; re-export as 8-bit PNG or JPEG and import again.
- Nothing needs cleaning up: failed files are not stored.

**Permanent prevention**
- Magic-byte sniffing before decode; per-file error isolation so one bad file does not stop the batch (`importFiles`).
- Limits and scope: [limitations](limitations.md) L1 (8-bit analysis only).

**Verify the fix**
- Probe test: `node tests/troubleshooting.browser.mjs --only 4`. Real files: truncated PNG, garbage PNG/JPEG stream, text named .png.
- Import a valid 8-bit PNG: row reads “Imported”.
- Import the bad file: row reads the `DecodeError` text above.

Related: none direct. Known issues: none for decoding.

### 5. Images exceed available memory

**Observable symptoms**
- Import refusal (`js/ui/images.js`): “images above 64 megapixels are not supported in this version…” (checked from the PNG/JPEG header before decoding; the decoded size is re-checked as a backstop) and “files larger than 128 MB are not supported in this version…”.
- Pre-flight refusal from the worker (`workers/vision.worker.js` `preflight`, `js/worker-client.js`), shown by `js/ui/status.js` as the `too-large` template: “This image is too large to analyse safely (estimated X MB). Lower the Resolution (longest side) setting or downscale the image. Your stored data is unchanged.” Buttons: Retry at 1024 px, Open Troubleshooting, Copy error details.
- Earlier builds showed a pre-flight refusal as “The image engine ran out of memory while preflight…”, because `classify()` matched the word “memory” first (measured 2026-12-04, scratch script). Fixed in fbb1b5d: the `too-large` reason is checked before the memory regex, so no allocation-error text is shown for a refusal.
- Out of memory during Wasm: “The image engine ran out of memory while <stage> (W × H px). Your stored data is unchanged.” Buttons: Retry at 1024 px, Restart engine, Copy error details.
- Banner “High memory use” (“High memory use. Restart the engine if analyses slow down.”) above 768 MiB heap.

**Likely causes**
- Large original at a high `maxSide` (up to 4096); Gaussian-divide background adds memory ([D15](decision-log.md) amendment 2).
- The Wasm heap never shrinks after a large job, so the heap grows across jobs until restart.
- Adversarial content with millions of 1-px objects ([K16](known-issues.md)).

**Reproduce safely**
- Refusals need no real allocation: `node tests/worker.browser.mjs` checks “B2 client pre-flight refuses 14000² plain RGBA…” and the K8 boundaries ([measured 30/30]).
- Measure one run: `node benchmarks/mem-peak.mjs default 1024 1024 1024` (one case per process). Measured 2026-12-04: `peakBrkMiB` 52.78, `heapMiB` 128, `estMiB` 61.
- Do not test 16384² in a live tab; it crashed the renderer before [D15](decision-log.md).

**Inspect in Chrome DevTools**
- Memory panel → heap snapshot of the worker target [U name]; WebAssembly linear memory is not in the JS heap [U].
- Performance monitor → JS heap size (indirect only).
- Archive → Recovery shows “Engine memory (Wasm heap): X MB” (committed).

**Responsible agent:** Forge (`wasm-expert`) owns memory budgets and pre-flight. Iris (`opencv-expert`) owns pipeline buffers ([K17](known-issues.md)). Probe (`qa-engineer`) measures.

**Immediate recovery**
- Retry at 1024 px.
- Restart engine (the only way to release the Wasm heap).
- Downscale the image, or close other heavy tabs.
- Archive → Recovery → Clear temporary processing resources (section 3.2).

**Permanent prevention**
- Pre-flight: RGBA ≤ 768 MiB; estimate `8 MiB + 5·W·H + 48·w·h` (+22·w·h for Gaussian-divide) ≤ 900 MB ([D15](decision-log.md) amendment 2 and correction).
- Heap warning at 768 MiB; `maxSide` capped at 4096 ([D15](decision-log.md) c).
- Open residuals: [K16](known-issues.md), [K17](known-issues.md).

**Verify the fix**
- Probe test: `node tests/troubleshooting.browser.mjs --only 5`. Real: header-only refusal of a > 64 Mpx PNG; pre-flight refusal at Resolution 4096 (no Wasm call).
- `node tests/worker.browser.mjs` → `30/30 checks passed`, including the K8 boundary lines (peaks at or under 858 MiB, heap 1024 MiB) [measured].
- `node benchmarks/mem-peak.mjs default 1024 1024 1024` → single JSON line with `peakBrkMiB` well under `heapMiB`.

Related: D15. Known issues: K8 (fixed, residual 4096² full resolution), K16, K17.

### 6. Processing takes too long

**Observable symptoms**
- Pill “Processing — <stage> <pct>%”; after 20 s without progress, “Processing — still working” (see category 3).
- Watchdog text: “stopped responding after 90 s” for `maxSide` below 4096, 180 s for 4096 (`js/ui/jobs.js` `timeoutFor`).
- Main thread stays responsive: the worker test requires a max animation-frame gap below 100 ms ([measured]).

**Likely causes**
- Large `maxSide`, large top-hat radius (before [D13](decision-log.md) the exact ellipse top-hat took about 90% of runtime), CLAHE, many objects, Gaussian-divide background.
- Slow device.

**Reproduce safely**
- `node tests/worker.browser.mjs` (rAF gap and watchdog checks) [measured].
- Timing on a bundled sample: `node tests/e2e/e2e.mjs` “run the default analysis” took 1.1 s in the run on 2026-12-04 (wall time including UI). This is one device, not a benchmark.
- `node benchmarks/bench-worker.mjs` (exists; not re-run here).

**Inspect in Chrome DevTools**
- Performance → record while analysing; the worker thread appears as its own track [U].
- The saved analysis keeps `timings` (IndexedDB → analyses → record `timings`).

**Responsible agent:** Forge (watchdog, cancel); Iris (pipeline cost, [D13](decision-log.md)); Probe (measurement); Lumen (`microscopy-segmentation-expert`) for choosing a cheaper method.

**Immediate recovery**
- Keep waiting if progressing; otherwise Cancel.
- Retry at 1024 px; or use a simpler method (global threshold is cheapest, but see [K14](known-issues.md)).

**Permanent prevention**
- Octagonal top-hat ([D13](decision-log.md)); default `maxSide` 2048 (`DEFAULT_CONFIG`).
- Watchdog scales with pixel count ([D15](decision-log.md) e).

**Verify the fix**
- Probe test: `node tests/troubleshooting.browser.mjs --only 6`. Real: cancel during a SYNTHETIC 4096² job. The 3rd check shortens the watchdog to 0.3 s (simulated).
- `node tests/worker.browser.mjs` → PASS “watchdog (30 ms) → timeout rejection…” and “main-thread max rAF gap…”.

Related: D13, D15. Known issues: none open for speed.

### 7. cv.Mat objects are not released

**Observable symptoms**
- No UI message. Symptoms are growing Wasm heap across repeated jobs, then category 5 messages after many runs.

**Likely causes**
- A `cv.Mat`, `MatVector` or CLAHE created outside a `finally` block; a leaked object on an error path.

**Reproduce safely**
- `node tests/worker.browser.mjs` check “no leaked OpenCV objects after 12 analyze + 10 qc jobs” (`acct.live === 0`) [measured].
- Caveat: heap-length stability does not detect leaks. `node tests/adversarial/probe-worker-leakblind.mjs` injects 10 MiB per job and shows the length check is blind to it. Use the accounting check, not heap length alone.

**Inspect in Chrome DevTools**
- Take heap snapshots of the worker target before and after several runs [U].
- Wasm memory is outside the JS heap snapshot [U]; the authoritative measurement is `benchmarks/mem-peak.mjs`.

**Responsible agent:** Iris (`opencv-expert`), Mat lifecycle owner. Forge checks worker accounting. Probe reviews.

**Immediate recovery**
- Restart engine (leaked objects die with the module).
- Archive → Recovery → Clear temporary processing resources (section 3.2).

**Permanent prevention**
- Every `cv.Mat`, `MatVector` and CLAHE deleted in `finally` (CLAUDE.md invariant; `js/vision/pipeline.js`).
- Accounting test in the worker suite.

**Verify the fix**
- Probe test: `node tests/troubleshooting.browser.mjs --only 7`. Real: Mat accounting in the app worker, plus a deliberately leaked Mat that must be detected.
- `node tests/worker.browser.mjs` → `live === 0` check PASS.
- `node --test tests/vision.test.mjs` → 0 failing.

Related: none direct. Known issues: none.

### 8. Segmentation produces empty or incorrect masks

**Observable symptoms**
- Object count shows 0 (`data-testid="object-count"`); no outlines drawn.
- Validate: “The analysis found no objects; overlap metrics are 0.” or “Both masks are empty; overlap metrics are 1 by convention.” or “The reference mask is empty; precision and overlap metrics are not meaningful.” (`js/ui/view-validate.js`).
- Compare: no star or ranking when every pipeline scores 0 (test “B2 compare: no star and no ranking…”).
- Counts that disagree across pipelines (Compare).

**Likely causes**
- Wrong polarity: bright-on-dark images need Invert ([K13](known-issues.md), fixed by exact matching).
- Fixed threshold after top-hat collapses ([K14](known-issues.md)).
- Top-hat on noisy images with zero-clipped pixels ([K11](known-issues.md), [D18](decision-log.md)).
- Small touching pairs not split ([K9](known-issues.md)); non-uniformity thresholds synthetic-only ([K10](known-issues.md)).

**Reproduce safely**
- `node tests/e2e/e2e.mjs` scenarios “run the default analysis” and “B1 polarity…” (PASS [measured]).
- `node --test tests/vision.test.mjs` (symmetric-pair and mixed-size tests).

**Inspect in Chrome DevTools**
- Application → IndexedDB → analyses: check `config` (method, invert, threshold), `count`, `qc`.
- Console: no error is logged for wrong masks (silent).

**Responsible agent:** Lumen (`microscopy-segmentation-expert`) for method choice and the Method Advisor; Iris for pipeline code; Verity (`validation-expert`) for metrics; Juno for polarity UI.

**Immediate recovery**
- Review parameters; toggle Invert for bright-on-dark; use Compare to see ten pipelines; prefer Otsu or adaptive over a fixed threshold ([K14](known-issues.md)).
- Do not report counts as truth; validate on a reference mask ([validation protocol](23-validation-protocol.md)).

**Permanent prevention**
- Matching rule IoU > 0.5 ([D3](decision-log.md)); watershed rescue ([D11](decision-log.md)); Meyer flood ([D12](decision-log.md)); sparse-image rule ([D16](decision-log.md)); non-uniformity warning ([D17](decision-log.md)).

**Verify the fix**
- Probe test: `node tests/troubleshooting.browser.mjs --only 8`. Real: black image (count 0) and a mis-set polarity hint.
- e2e “B1 polarity” PASS and “run the default analysis” PASS ([measured]).

Related: D3, D11, D12, D16, D17, D18. Known issues: K9, K10, K11, K13, K14.

### 9. Database upgrades become blocked

**Observable symptoms**
- Banner “Database update waiting”: “Another tab of this app is keeping an older version of the database open. Close other tabs of the app; this page continues as soon as they are closed.” Action: Retry (`js/app.js`).
- In the older tab: banner “Reload needed”: “The browser archive was updated or reset in another tab…” Action: Reload.
- The title and body match [IndexedDB archive](16-indexeddb-research-archive.md) “Blocked upgrades” (body wording aligned in fbb1b5d).

**Likely causes**
- Another tab (or a stuck one) holds an older version (v1, v2 or v3) open when the app requests v4, the version that adds the `experiments` store (D23).
- A reset waiting on another connection.

**Reproduce safely**
- `node tests/db.browser.mjs` → PASS “blocked upgrade calls onBlocked, then completes after the old connection closes” and PASS “versionchange from another connection closes ours and calls onVersionChange” ([measured 28 passed, 0 failed, Chromium 158.0.8127.36]).

**Inspect in Chrome DevTools**
- Application → IndexedDB → microscope-lab: the version shown is 4 when the upgrade completes. Console: `await indexedDB.databases()` lists name and version (read-only).

**Responsible agent:** Ledger (`indexeddb-expert`) for migrations; Juno for banners.

**Immediate recovery**
- Close the other tabs of the app, then Retry or reload.
- If still blocked, close all windows of the app and reload.
- Do not delete the database to unblock; use Reset only after export.

**Permanent prevention**
- Incremental migrations v0→v4, v1→v4, v2→v4 (v3→v4 adds the `experiments` store, D23); `onversionchange` closes the connection ([IndexedDB archive](16-indexeddb-research-archive.md) “Blocked upgrades”).

**Verify the fix**
- Probe test: `node tests/troubleshooting.browser.mjs --only 9`. The blocked-upgrade scenario opens a v2 database and expects the upgrade to v4; the version-change scenario deletes the database from another tab. Recorded 2026-12-04: 2 passed, 0 failed, 0 skipped.
- Real: a second tab holds the v2 database open (blocked upgrade), and a second tab deletes the database (version change).
- `node tests/db.browser.mjs` → `28 passed, 0 failed` [measured].

Related: none direct. Known issues: K4 (only Chromium tested).

### 10. IndexedDB transactions abort

**Observable symptoms**
- “Could not save in the browser archive: <message>. Nothing was changed.” Buttons: Retry, Open Troubleshooting (for error names NotFoundError, TypeError, RangeError, InvalidStateError, AbortError, DataError).
- Interrupted write (AbortError, InvalidStateError): “Saving was interrupted; nothing was changed. Try again.” The first word follows the action (Deleting / Reading / Importing). Buttons: Retry, Open Troubleshooting (commit f9caf7a).
- Quota: “Could not save: browser storage is full. Export projects and delete old analyses, then save again. The result is still on screen.”
- `<kind> not found: <id>`; `Transaction aborted` (AbortError with no underlying error).

**Likely causes**
- Storage quota reached ([category 11](#11-storage-quota-is-exceeded)).
- Non-cloneable value in a write (e.g., a Blob inside a config; [db.browser N7](#10-indexeddb-transactions-abort) rejects it).
- A non-IDB promise awaited inside a transaction, which auto-commits it ([IndexedDB archive](16-indexeddb-research-archive.md) “Transactions”).

**Reproduce safely**
- `node tests/db.browser.mjs` → PASS “saveAnalysis writes analysis + history atomically”, PASS “N7: canonicalJSON in-browser: Blob in a config is rejected” [measured].
- Quota: `node tests/adversarial/probe-ui.mjs` stubs `navigator.storage.estimate` at 92% and checks the banner (exists; not re-run here). A forced transaction abort is not automated [U].

**Inspect in Chrome DevTools**
- Console: uncaught `DOMException` or `Unhandled rejection` (logged in `js/app.js`).
- Application → IndexedDB: a failed save leaves no new analysis and no history entry (single transaction).

**Responsible agent:** Ledger (`indexeddb-expert`).

**Immediate recovery**
- Retry after freeing space (category 11).
- Reload if the same error repeats; the archive is unchanged.

**Permanent prevention**
- Blobs and hashes prepared before opening a transaction; history written in the same transaction ([IndexedDB archive](16-indexeddb-research-archive.md)).
- Type checks on save and import (N2b, N6, N7 in `tests/db.browser.mjs`).

**Verify the fix**
- Probe test: `node tests/troubleshooting.browser.mjs --only 10`. Simulated: QuotaExceededError and a forced abort injected on IDBObjectStore.add/put.
- `node tests/db.browser.mjs` → `28 passed, 0 failed` [measured].

Related: none direct. Known issues: K4.

### 11. Storage quota is exceeded

**Observable symptoms**
- Banner “Storage” (warning): “Browser storage is N% full. Data in this browser can be evicted — export your projects.” Action: Export projects; Request persistent storage if not granted.
- Pill “Storage N% full”, text “Browser storage for this site is N% full (X of Y). …”.
- Archive → Storage warning: “Storage is more than 80% full. Export and then delete projects you no longer need.”
- Eviction: banner “Projects missing”: “This browser previously held projects here, but none are present now…”.

**Likely causes**
- Large originals, many analyses with stored labels, or storage pressure from other sites. Chrome's share of disk is stated in [IndexedDB archive](16-indexeddb-research-archive.md) as about 60% [U, not checked against the Chrome docs].

**Reproduce safely**
- `node tests/adversarial/probe-ui.mjs` stubs the estimate at 92% and checks the banner “U7a” (exists; not re-run here).
- Manual: no real quota test is automated.

**Inspect in Chrome DevTools**
- Console: `await navigator.storage.estimate()` returns `usage` and `quota`; `await navigator.storage.persisted()` reports persistence.
- Application → Storage: usage breakdown [U panel layout].

**Responsible agent:** Ledger for quota and persistence logic; Juno for banners.

**Immediate recovery**
- Export projects (Archive → Export…).
- Delete old projects only after exporting them.
- Request persistent storage (Archive → Storage).

**Permanent prevention**
- Warning at 80%; persistence requested on first saved analysis (`js/ui/jobs.js` `saveResult`).
- Export regularly; export size limit in [K6](known-issues.md).

**Verify the fix**
- Probe test: `node tests/troubleshooting.browser.mjs --only 11`. Simulated: QuotaExceededError injected on IDBObjectStore.add/put; storage estimate stubbed at 92%.
- Console: `await navigator.storage.estimate()` shows usage below 80% of quota after cleanup.
- `probe-ui.mjs` U7a PASS (not re-run here).

Related: none direct. Known issues: K6.

### 12. Research projects become corrupted or incomplete

**Observable symptoms**
- Archive → Verify archive: “N problems found among N checked items. Export what you can and re-import originals if available.” with table “Integrity problems” (Kind, Record, Problem).
- Problems named in code: `sha256 mismatch`, `blob missing`, `configHash mismatch`, `labels sha256 mismatch`, `outputHash mismatch`.
- Export refusal: “export: <entity> <id>: <message> — run verifyArchive; nothing was exported”.
- Verify success: “All N checked items match their recorded SHA-256 hashes…”.

**Likely causes**
- Edited records outside the app; a damaged import; eviction of part of the archive [U].
- A migration defect (guarded by tests).

**Reproduce safely**
- `node tests/db.browser.mjs` → PASS “verifyArchive detects a corrupted original” and PASS “tampered / invalid packages rejected, nothing written” [measured].

**Inspect in Chrome DevTools**
- Application → IndexedDB → images: `sha256` and `blob`; analyses: `configHash`, `outputHash`, `labelsSha256`; history for the audit trail. Read only.
- Console: `crypto.subtle.digest` can recompute a SHA-256 by hand.

**Responsible agent:** Ledger (`indexeddb-expert`); Probe reviews.

**Immediate recovery**
- Run Verify archive. Export the readable projects.
- Re-import originals from the source file or microscope.
- Delete a damaged analysis only after export; originals are never deleted automatically.
- Re-run the analysis from history (Reproduce).

**Permanent prevention**
- SHA-256 on originals; `configHash` derived on save; `outputHash` checked; history written atomically ([IndexedDB archive](16-indexeddb-research-archive.md) “Integrity”).

**Verify the fix**
- Probe test: `node tests/troubleshooting.browser.mjs --only 12`. Real: a tampered export package, a truncated package, and a stored original replaced behind the app.
- Archive → Verify archive → expect “All N checked items match…”.
- `node tests/db.browser.mjs` → `28 passed, 0 failed`.

Related: none direct. Known issues: none.

### 13. Export or import fails

**Observable symptoms**
- Export too large: “export: package would be about N MB, above the 400.0 MB limit (…). Split the project into smaller projects and export each.”
- Import too large: “Import stopped: package is about X MB, above the Y MB limit this browser can parse. Re-export the project in smaller parts.” (commit f9caf7a).
- Import stopped (banner/row): “Import stopped: import: …”, for example `sha256 mismatch for original of image <id> (<name>)`, `not valid JSON`, `not an msrl package (format)`, `unsupported schemaVersion N (this app reads 1..3)`, `duplicate image id …`.
- Success: “Imported “<name>”: N images, N analyses. All hashes verified.”

**Likely causes**
- Package above the size limit (about 400 MiB of characters; [K6](known-issues.md)).
- Tampered or truncated file; file from a newer app version (schema above 3).
- Wrong file type (not `.msrl.json`).

**Reproduce safely**
- `node tests/db.browser.mjs` → PASS “export → resetDatabase → import round trip with hash verification”, PASS “tampered / invalid packages rejected, nothing written”, PASS “N1: export pre-flight throws ExportTooLargeError” [measured].
- `node tests/e2e/e2e.mjs` → PASS “export then import round-trip verifies hashes” [measured].

**Inspect in Chrome DevTools**
- Console: the error `name` (`ExportTooLargeError`, `ImportError`, `IntegrityError`).
- Open the `.msrl.json` in a text editor (read only): `format` must be `msrl`; `schemaVersion` must be 1 to 3.
- Network: not used; export and import are local.

**Responsible agent:** Ledger (`indexeddb-expert`) for package format and checks; Juno for messages; Probe reviews.

**Immediate recovery**
- Split the project into smaller projects and export each.
- If import rejects, do not edit the file to get past the check. Re-export from the source browser and run Verify archive there.
- If the schema is newer, use the newer app version.

**Permanent prevention**
- Size ceiling checked before encoding; hashes checked on import; dangerous keys stripped ([IndexedDB archive](16-indexeddb-research-archive.md) “Import verification”).
- Streaming export is future work ([K6](known-issues.md)).

**Verify the fix**
- Probe test: `node tests/troubleshooting.browser.mjs --only 13`. Real: not-msrl file, invalid JSON, future schemaVersion, over-limit package.
- `node tests/db.browser.mjs` → `28 passed, 0 failed`.

Related: none direct. Known issues: K6.

### 14. Cached application assets become outdated

**Observable symptoms**
- After a deploy, the old UI or old behaviour persists. The banner “Update available — Reload” appears (the new version is installed and waiting).
- Mixed old and new scripts cause errors such as `is not a function` or missing exports [U wording].

**Likely causes**
- The browser serves an old `/sw.js` or app file from its HTTP cache. App files and `/sw.js` are `must-revalidate`, so this should not happen after a deploy ([Netlify deployment](17-netlify-deployment.md) “Cache behaviour and purge”).
- An old precache: the service worker still serves its own cache, and the new version waits until you reload (D24).
- A precached file changed without a new `sw.js`. The cache name is `msrl-<RELEASE>+<digest>`, and the digest is computed from the precached bytes. If the digest is not updated, the browser sees no new worker and the cache-first rule keeps serving the old file (D24).
- A vendor file changed under the same URL (prevented by [D19](decision-log.md)).

**Reproduce safely**
- `node tools/check-sw.mjs` (local): checks that the ASSET_DIGEST matches the precached files, and that `/sw.js` is served `must-revalidate`. It fails on a stale digest.
- `node tools/check-headers.mjs` (local) and `node tools/check-headers.mjs --base <origin>` (live, read only; not run here, no deploy).
- `node tools/check-assets.mjs` crawls the module graph.

**Inspect in Chrome DevTools**
- Application → Service Workers: `/sw.js` is active and running, with status “activated and is running”.
- Application → Cache Storage: exactly one cache named `msrl-<RELEASE>+<digest>` with 73 entries (the precache).
- Network → `/sw.js` → Headers: `Cache-Control: public, max-age=0, must-revalidate`.
- Network → `opencv.js` → `Cache-Control: public, max-age=31536000, immutable`.
- Archive → Offline readiness shows which cache holds the app, how many files it holds, and the version.

**Responsible agents:** Forge owns `sw.js` and the precache digest (`tools/check-sw.mjs --fix`); Harbor owns the caching rules in `netlify.toml`; Juno owns the update banner.

**Immediate recovery**
1. Reload the page, then use the “Update available — Reload” banner. The new cache replaces the old one. Nothing needs exporting for this step.
2. If there is no banner and the page is still stale: export the archive from the Archive page first. Then unregister the service worker, delete the `msrl-*` caches, and reload. IndexedDB is untouched by this step, so projects remain, but export first anyway ([section 5.8](#58-clearing-site-data)).
3. A hard reload (Ctrl/Cmd+Shift+R) does not bypass a service worker [H]. Do not rely on it.

**Permanent prevention**
- App files and `/sw.js` are `must-revalidate`; vendor files are versioned in the path and `immutable` ([D19](decision-log.md); [netlify.toml](../netlify.toml)).
- The cache name includes the digest, so every change to a precached file gives a new cache.
- `node tools/check-sw.mjs` fails on a stale digest; `node tools/check-sw.mjs --fix` rewrites it. Run it after the last edit to a precached file, before deploying.
- Updates wait for the user: a new worker does not take over a running page (`js/ui/offline.js`, `applyUpdate`).

**Verify the fix**
- Probe test: `node tests/troubleshooting.browser.mjs --only 14` (4 scenarios: cache headers, version rule, new deploy with banner, stale-asset recovery).
- `node tests/offline.browser.mjs` (offline first visit, update and controller checks).
- `node tools/check-sw.mjs` must exit 0. It fails on any precached file change until `--fix` runs (the cat 14 version-rule scenario reports this).
- `node tools/check-headers.mjs` → `== 57 PASS, 0 WARN, 0 FAIL ==` [measured 2026-12-04].

Related: D19, D24 (service worker, offline-first). Known issues: none recorded.

### 15. Netlify deployment fails

**Observable symptoms**
- Netlify build or deploy log errors (not in the app UI).
- After deploy: `check-headers` FAIL, 404 on `/vendor/…`, a CSP violation in the console, or the worker error in category 1 on production only.

**Likely causes**
- Publish directory not `.`; header rules overlapping; CSP that blocks OpenCV.js; SHA-256 pin mismatch; a `.wasm` file reintroduced ([D1](decision-log.md)).

**Reproduce safely**
- `node tools/check-headers.mjs --fixture` (stand-in site).
- `node tools/check-headers.mjs` and `node tools/check-assets.mjs` locally.
- Live (after the owner approves a deploy): `node tools/check-headers.mjs --base <origin>`, `node tools/check-assets.mjs --base <origin>`, and `BASE=<origin> node tests/e2e/e2e.mjs`.

**Inspect in Chrome DevTools**
- Network: response headers for `/`, `/workers/vision.worker.js`, `/vendor/opencv-4.12.0/opencv.js`.
- Console: CSP violations at load.

**Responsible agent:** Harbor (`netlify-deploy`) owns `netlify.toml`; Forge and Probe review.

**Immediate recovery**
- Netlify UI → Deploys → select the last good deploy → Publish deploy [U wording, see [Netlify deployment](17-netlify-deployment.md) “Rollback”].
- Lock deploys while the fix is prepared.
- Record the cause in [known issues](known-issues.md).

**Permanent prevention**
- Follow the post-deploy checklist in [Netlify deployment](17-netlify-deployment.md).
- CLAUDE.md standing instruction: do not deploy until everything is complete, and ask the owner before the Netlify import.

**Verify the fix**
- Probe test: `node tests/troubleshooting.browser.mjs --only 15`. SKIP for a real Netlify failure (needs an account and a deploy). Covered by the broken-config checker test: check-headers and check-assets must exit non-zero on a broken netlify.toml and on a wrong publish directory.
- `node tools/check-headers.mjs` → `0 FAIL`; `node tools/check-assets.mjs` → `0 FAIL` [measured locally].
- `BASE=<origin> node tests/e2e/e2e.mjs` → all scenarios PASS. [17] says 18/18; the suite now has 22 scenarios (see section 7).

Related: D1, D2, D19. Known issues: K5 (external links not checked live).

### 16. Incorrect image calibration produces misleading physical measurements

**Observable symptoms**
- Badge “µm (calibrated: X µm/px, source: …)” or “px (not calibrated)” (`js/ui/common.js`).
- Note: “Not calibrated: lengths are in px and areas in px². Add the pixel size in the image metadata to report µm.”
- Quantify mixed-units warning: “Some images have no calibration, so all values are in pixels. Calibrate every image to compare in µm.”
- Areas off by a constant factor: linear error × s, area error × s².

**Likely causes**
- Wrong pixel size (for example µm and nm mixed, or inverted); a stated source that was not measured.
- The metadata check accepts any finite positive number (`js/db.js` ~line 228); there is no plausibility range, so 0.65 and 65 are both accepted.
- Binning or resampling after acquisition not recorded [U].

**Reproduce safely**
- `node --test tests/morphometry.test.mjs` (units and formulas) and `node --test tests/advisor.test.mjs` (calibration pass-through) [measured by test runner: pass].
- Manual on a synthetic sample: change the pixel size in metadata and compare areas (expect the ratio to be the square of the change).

**Inspect in Chrome DevTools**
- Application → IndexedDB → images → `metadata.umPerPixel`, `metadata.calibrationSource`.
- Application → IndexedDB → analyses → `config.calibration`.

**Responsible agent:** Euler (`morphology-expert`) owns units and formulas ([responsibility matrix](responsibility-matrix.md)); Lumen for method choice; Juno for the metadata form and badges.

**Immediate recovery**
- Edit the pixel size (Analyze → “Edit metadata”), then re-run the analysis and save again. [U: saved analyses keep the scale they were run with.]
- Report values in pixels when calibration is uncertain.

**Permanent prevention**
- Calibration source recorded (options: Stage micrometer, Microscope metadata, Manufacturer nominal, Other).
- µm shown only when calibrated ([morphometry](07-cellular-morphometry.md); [limitations](limitations.md) L4).
- [R] Add a plausibility range check for `umPerPixel` (proposal, not implemented).

**Verify the fix**
- Probe test: `node tests/troubleshooting.browser.mjs --only 16`. Real: invalid pixel sizes (<= 0, NaN, text) rejected; a calibration scales areas by s².
- `node --test tests/morphometry.test.mjs` → 0 failing.
- Synthetic check: area ratio equals the square of the pixel-size ratio.

Related: D9, D10 (µm fields). Known issues: none.

### 17. Statistical results become invalid because of inappropriate replication

**Observable symptoms**
- Compare groups disabled with: “Group comparison needs at least 2 biological replicates per group. “<group>” has N. Objects from one replicate are not independent samples (pseudoreplication).”
- Choose two different groups to compare (same group selected).
- “With n = 2 replicates per group, statistical power is very low…”
- Smallest possible exact Mann–Whitney p cannot reach 0.05 (shown with the exact count).
- Replicate table row “(imputed: image)” when no biological replicate id is set.

**Likely causes**
- Each cell or object treated as a replicate; missing `bioReplicate` metadata (each image becomes its own replicate); the same replicate id used in both groups; batch confounded with group.

**Reproduce safely**
- `node tests/e2e/e2e.mjs` → PASS “statistics refuse inference with 1 replicate per group, then run with 2” [measured].
- `node --test tests/stats.test.mjs` (unit; pass count from the run).

**Inspect in Chrome DevTools**
- Application → IndexedDB → images → `metadata.group`, `metadata.bioReplicate`. DevTools adds little here; the Quantify page is the primary check.

**Responsible agent:** Quinn (`statistics-expert`) owns the guard-rails; Juno for the UI; Euler and Verity review.

**Immediate recovery**
- Set group and biological replicate on each image (Project → metadata).
- Report effect sizes with confidence intervals; treat p-values as exploratory when n is 2.

**Permanent prevention**
- Inference requires at least 2 biological replicates per group ([D8](decision-log.md)).
- Replicate-aware summaries before testing ([stats.js](../js/stats.js)); [statistics](10-statistics-and-quantitative-analysis.md) §3; [limitations](limitations.md) L16–L17.
- Design checklist on the Quantify page (identical settings, independent replicates, balanced batches, blinding).

**Verify the fix**
- Probe test: `node tests/troubleshooting.browser.mjs --only 17`. Real: one biological replicate per group refuses inference; two per group runs with a power warning.
- e2e scenario above → PASS.
- `node --test tests/stats.test.mjs` → 0 failing.

Related: D8. Known issues: none.

### 18. Unsupported image formats produce unexpected behavior

**Observable symptoms**
- TIFF (by magic bytes, even if named `.png`), 16-bit PNG, GIF, WebP and BMP (detected by magic bytes): “<what> not supported in this version. 8-bit PNG or JPEG only — convert it first, then import it again.” (`js/ui/images.js`; the same suffix for all of these).
- Over 128 MB: “files larger than 128 MB are not supported…”; over 64 megapixels: “images above 64 megapixels are not supported…” (checked from the header before decoding).
- Reference mask problems: “Reference masks must be PNG: convert the mask to a lossless PNG and import it again.” Appended to `UnsupportedPngError` and `InvalidPngError` messages.

**Likely causes**
- Formats outside scope (8-bit PNG or JPEG only; [limitations](limitations.md) L1). Unknown or undecodable files produce “could not be read as an 8-bit PNG or JPEG image.”
- Mislabelled or wrong bit depth.

**Reproduce safely**
- `node tests/db.browser.mjs` → PASS “B1: RGBA with partial alpha is rejected (UnsupportedPngError)” and PASS “B1: pngBlobToLabels decodes 16-bit grey exactly” [measured].
- Rename a text file to `.tif` and import it into a scratch project; expect the TIFF-style row only if the magic bytes match; otherwise the DecodeError row.

**Inspect in Chrome DevTools**
- Application → IndexedDB → images: count unchanged after a rejected file.

**Responsible agent:** Juno (import messages); Ledger (`js/labels.js` label-PNG decoder); Lumen for scope ([limitations](limitations.md)).

**Immediate recovery**
- Convert to 8-bit PNG (any image editor that exports 8-bit PNG) and import again.
- For masks, convert to a lossless 8-bit label PNG.

**Permanent prevention**
- Sniffing by magic bytes; explicit limits; clear messages.
- [R] Make the GIF/WebP/BMP wording match the unsupported-format wording (proposal to Juno).

**Verify the fix**
- Probe test: `node tests/troubleshooting.browser.mjs --only 18`. Real: TIFF, 16-bit PNG, BMP, GIF and WebP refused with the 8-bit PNG or JPEG only message.
- Import a real 8-bit PNG: row “Imported”.
- `node tests/db.browser.mjs` → `28 passed, 0 failed`.

Related: none direct. Known issues: none.

### 19. App does not open offline

**Observable symptoms**
- Reloading or opening the app with no network shows the browser's own error page (`net::ERR_INTERNET_DISCONNECTED`). The app never loads.
- Or the app opens, and the connectivity pill reads “Offline — working from cached copy”.

**Likely causes**
- No first visit was made online, so nothing is cached yet.
- The service worker is not installed yet (the first install is still running, or it has not finished).
- The service worker is unregistered, or the caches were cleared or evicted by the browser or by the user.
- Insecure context: the page is not served over HTTPS or localhost, so no service worker is registered.
- A private window or a browser with no service-worker support.
- A failed install. It is atomic: the new cache is discarded and the old version keeps serving (D24).

**Reproduce safely**
- `node tests/troubleshooting.browser.mjs --only 19`: opens the app online, goes offline and reloads (works from the cache); and, with the service worker unregistered and the caches cleared, shows the browser error and recovery.
- `node tests/offline.browser.mjs`.

**Inspect in Chrome DevTools**
- Application → Service Workers: `/sw.js` is activated and running.
- Application → Cache Storage: one `msrl-*` cache with 73 entries. An empty list means nothing is cached.
- Console: `navigator.serviceWorker.controller` is not `null` when the page is controlled by the worker. `null` means the page is not controlled.
- Archive → Offline readiness shows whether the worker is active, which cache holds the app, and how many files it holds.

**Responsible agents:** Forge (`sw.js`, install and cache); Juno (the offline pill, `js/ui/offline.js`).

**Immediate recovery**
1. Go online.
2. Reload the app once.
3. Wait until the cache fills (Application → Cache Storage shows 73 entries).
4. Then go offline.

**Permanent prevention**
- Open the app once while online on each device and browser profile. Offline use needs that first visit.

**Limit (recorded behaviour)**
- Only files in the precache are available offline. Any other request while offline gets a 503 response with the text “Offline, and this file is not in the offline cache: <path>” (`sw.js`).

**Verify the fix**
- Probe test: `node tests/troubleshooting.browser.mjs --only 19` (2 scenarios). Recorded 2026-12-04: 2 passed, 0 failed.
- `node tests/offline.browser.mjs` → `10/10 checks passed` [measured 2026-12-04].

Related: D19, D24. Known issues: K4 (only Chromium tested).

### 20. Edges look wrong or empty

**Observable symptoms**
- The Edge Lab edge map is empty, or has far fewer or far more edges than expected.
- Outlines are broken into dashes, or noise and texture make whole regions into edges.

**Likely causes**
- `high` too high (few edges, empty result) or too low (noise becomes edges). `low` at more than about half of `high` breaks contours.
- Blur too small: noise survives. Blur too large: fine detail and the gap between touching objects disappear.
- Very noisy or bright backgrounds, uneven illumination, halos, and out-of-focus structure all create edges (edges are clues, not cell boundaries).
- The image was resized to the analysis size limit (maxSide) before the blur, so the same blur and thresholds mean something different at another size (js/vision/pipeline.js, edgeDetect; [docs/22](22-mathematical-reference.md) §7).
- A constant image gives 0 edges. That is a valid result, not an error [measured, synthetic; docs/13](13-opencvjs-reference.md).

**Reproduce safely**
- `node --test tests/edges.test.mjs` (unit checks of the Edge Lab pipeline).
- `node tests/edges.browser.mjs` (the Edge Lab in Chromium, including the Mat accounting check).

**Inspect in the app**
- Compare the edge fraction at the default settings (blur 5, low 50, high 150) with the noisy-microscopy preset (blur 7, same thresholds).
- Check the scale shown in the Edge Lab. Compare edge fractions only between images at the same size and settings.

**Recovery and method**
- Use the plateau rule: raise `high` until the edge fraction stops falling quickly. Edges left on the steep part of the curve are mostly noise ([edge science](edge-lab-science.md) §2.4 and §3).
- If the result still looks wrong, try the noisy-microscopy preset before changing the thresholds by hand.
- Do not read edge counts as cell counts. Use segmentation for objects ([edge science](edge-lab-science.md) §2.2).

**Responsible agents:** Iris (OpenCV.js edge pipeline) and Lumen (microscopy and segmentation, Edge Lab science).

**Verify the fix**
- `node --test tests/edges.test.mjs` → 13 pass, 0 fail [measured 2026-12-04].
- `node tests/edges.browser.mjs` → 15/15 edge browser checks passed [measured 2026-12-04].

Related: D22. Known issues: none recorded.

## 5. Chrome DevTools guide

Panel names are [U] until checked in a browser; the steps are read-only unless stated.

### 5.1 Console

1. Open DevTools (F12, or Ctrl/Cmd+Option+I). Choose the Console tab.
2. Enable “Preserve log” in the Console settings before reloading, so the first errors survive a reload.
3. Filter to Errors and Warnings. Look for `Worker error:`, `VisionClient onState handler threw`, `Unhandled rejection`, and CSP “Refused to …” messages.
4. Read-only checks you can paste:
   - `await navigator.storage.estimate()` — usage and quota.
   - `await navigator.storage.persisted()` — persistence granted or not.
   - `await indexedDB.databases()` — name and version (expect `microscope-lab`, version 4).
   - `(await import('/js/db.js')).listProjects()` — lists projects (same module instance as the app).

The OpenCV.js module is not exposed on the page; `cv` exists only in the worker.

### 5.2 Application panel

- Storage section: Local storage (`msrl.hadData`, `msrl.activeJob`, `msrl.tab` in session storage), Session storage, IndexedDB, Cache storage (expected empty), Service workers (expected none) [U layout].
- Use it to confirm state, not to change it.

### 5.3 IndexedDB inspection

- Application → IndexedDB → `microscope-lab`. Version 4.
- Object stores and indexes (from `js/db.js`):
  - `projects` (index `byCreated`)
  - `images` (`byProject`, `byGroup`, `bySha`)
  - `analyses` (`byImage`, `byConfigHash`, `byCreated`, `byProject`)
  - `settings` (keys such as `persistence.requested`, `ui.currentImageId`, `ui.currentProjectId`)
  - `annotations` (`byImage`, `byProject`)
  - `validations` (`byImage`, `byAnalysis`, `byProject`)
  - `history` (auto-increment `seq`; `byTs`, `byProject`)
- Do not edit records; use Verify archive ([section 2](#2-safety-rules-before-any-reset-or-reproduction)).

### 5.4 Storage inspection

- Console commands in 5.1.
- In the app: Archive → Storage shows usage and the Request persistent storage button when not granted. The warning begins at 80% (`js/db.js` `storageInfo`).

### 5.5 Network inspection

- Tick “Preserve log” and “Disable cache” (while investigating only).
- Expected headers ([netlify.toml](../netlify.toml), checked locally by `tools/check-headers.mjs`):
  - `/` and `/js/*`: `Cache-Control: public, max-age=0, must-revalidate`; strict page CSP.
  - `/vendor/opencv-4.12.0/opencv.js`: `Cache-Control: public, max-age=31536000, immutable`.
  - `/workers/vision.worker.js`: worker CSP with `'wasm-unsafe-eval' 'unsafe-eval'`.
  - All: `X-Content-Type-Options: nosniff`.
- SHA-256 check in the Console (read only; expected hash `bd0c3e6448043de04f6a64a12cb7b759f78c3ab8f7c35c9f2e0f71c88bb17103`, the value in `vendor/opencv-4.12.0/SHA256`):

```js
const b = await (await fetch('/vendor/opencv-4.12.0/opencv.js')).arrayBuffer();
[...new Uint8Array(await crypto.subtle.digest('SHA-256', b))].map(x => x.toString(16).padStart(2, '0')).join('')
```

### 5.6 Worker debugging

- Sources → Threads [U] lists the dedicated worker for `vision.worker.js`.
- Set breakpoints in `workers/vision.worker.js`. Use “Pause on exceptions” to catch the fatal path (`classify`).
- The Console context selector can switch to the worker context [U].
- Do not leave breakpoints set during a timed analysis; the watchdog will stop the job.

### 5.7 Memory profiling

- The authoritative number is the Wasm high-water mark, not the JS heap: `node benchmarks/mem-peak.mjs <config> <W> <H> <maxSide>` (one case per process; `IMG=noise|dense|dots|synth` selects the synthetic image). Example output above, category 5.
- The Wasm heap maximum is 1024 MiB (`WebAssembly.Memory` maximum 1073741824; [D15](decision-log.md) amendment 2). It never shrinks, so restart the engine to release it.
- Heap snapshots (Memory panel) show JS objects, not Wasm bytes [U].
- The leak check by heap length is blind to native leaks ([category 7](#7-cvmat-objects-are-not-released)); use the Mat accounting test.

### 5.8 Clearing site data

**Warning: this deletes the archive for this origin.** Export every project first.

- Application → Storage → **Clear site data** (wording [U]). This removes IndexedDB (the archive), `localStorage` keys including `msrl.hadData` and `msrl.activeJob`, and the session state.
- Exported `.msrl.json` files on disk are not affected.
- After clearing, reload and check for the “Projects missing” banner, then import the exports (5.9).

### 5.9 Reloading and restoring

- Reload (F5) keeps the archive. Hard reload (Ctrl/Cmd+Shift+R) refetches app code.
- Restore: Archive → Import a project file… → choose the `.msrl.json` → expect “Imported “<name>”: N images, N analyses. All hashes verified.”
- Verify: Archive → Verify archive → expect “All N checked items match their recorded SHA-256 hashes…”. Verify writes one `verify` entry to the history (`js/db.js` `verifyArchive`), which is expected.

## 6. Verification commands and results

| Command | What it proves | Result recorded 2026-12-04 |
|---|---|---|
| `python3 knowledge/docs-writer/examples/02_check_links.py` | Relative links and anchors in `docs/` | see section 8 (re-run after the edit) |
| `node --test "tests/*.test.mjs"` | Unit tests | 138 pass, 0 fail |
| `node tests/db.browser.mjs` | IndexedDB, labels, export and import in Chromium | 28 passed, 0 failed |
| `node tests/worker.browser.mjs` | Worker, OpenCV.js, watchdog, cancel, memory boundaries | 30/30 checks passed |
| `node tests/e2e/e2e.mjs` | End-to-end scenarios | 20 of 22 passed before this page existed (see section 7) |
| `node tools/check-headers.mjs` | Netlify headers, emulated locally | 57 PASS, 0 WARN, 0 FAIL |
| `node tools/check-assets.mjs` | Module graph, vendor SHA-256 | 73 PASS, 0 WARN, 0 FAIL, 3 unresolved dynamic references (2026-12-04) |
| `node tools/check-sw.mjs` | Service-worker digest and precache | 2026-12-04: FAIL, ASSET_DIGEST out of date because a precached file changed. Expected until the owner runs `node tools/check-sw.mjs --fix` after the last edit. |
| `node tests/troubleshooting.browser.mjs --only 9` | Category 9 (blocked upgrade to v4) | 2 passed, 0 failed |
| `node tests/troubleshooting.browser.mjs --only 14` | Category 14 (stale assets, service worker) | 3 passed, 1 failed: the intended check-sw digest guard |
| `node tests/troubleshooting.browser.mjs --only 19` | Category 19 (offline) | 2 passed, 0 failed |
| `node tests/offline.browser.mjs` | Offline and update flow in Chromium | 10/10 checks passed |
| `node --test tests/edges.test.mjs` | Edge Lab unit checks | 13 pass, 0 fail |
| `node tests/edges.browser.mjs` | Edge Lab in Chromium | 15/15 passed |
| `node benchmarks/mem-peak.mjs default 1024 1024 1024` | Wasm high-water mark, one case | `peakBrkMiB` 52.78, `heapMiB` 128, `estMiB` 61 |

## 7. Open items and discrepancies

Found while writing this page; each needs an owner.

1. **Status text for pre-flight refusals (Juno, Forge).** Resolved in fbb1b5d: refusals use the `too-large` template.
2. **Recovering text (Juno).** Resolved: the Recovering text now says the parameters on screen are unchanged (`js/ui/status.js`).
3. **Blocked-upgrade wording (Juno, Ledger).** Resolved: body text aligned with [IndexedDB archive](16-indexeddb-research-archive.md).
4. **Decode-limit order (Juno).** Resolved: the 64 Mpx check reads the header before decoding PNG/JPEG; the post-decode check remains as a backstop.
5. **Unsupported wording (Juno).** Resolved: GIF, WebP and BMP get the unsupported message, with the shared suffix.
6. **Export size wording (Juno).** Resolved: in-app advice matches the error text.
7. **Netlify check count (Harbor).** [Netlify deployment](17-netlify-deployment.md) expects “18/18 scenarios”; `tests/e2e/e2e.mjs` has 22.
8. **Naming (Juno).** “Reset processing worker” in the assignment is “Restart image engine” in the UI.
9. **Image-import ownership (Atlas).** No responsibility-matrix row covers image import; this page assigns Juno.
10. **Planned features (Juno).** Resolved: both recovery features are committed in b208b9e; the e2e scenario for the guide link now depends only on this file.
11. **`.md` content type (Harbor).** Resolved: `netlify.toml` sets `text/markdown; charset=utf-8` for `/*.md` (2970ac2). Live Netlify behaviour still to confirm after deploy.
12. **Calibration plausibility (Euler, Juno).** No range check on `umPerPixel` ([category 16](#16-incorrect-image-calibration-produces-misleading-physical-measurements)).
13. **Known-issue gaps (Atlas).** No decision or known issue covers decode failures, IndexedDB aborts, blocked upgrades, corrupt-project detection or unsupported formats. Proposed for K18 onward.
14. **Stale service-worker digest (Forge).** `node tools/check-sw.mjs` fails until `--fix` runs after the last precached edit. Cat 14 reports it on purpose.

## 8. Link check

Run 2026-12-04 after the masterclass rework: `python3 knowledge/docs-writer/examples/02_check_links.py docs knowledge` → 53 files, 372 relative links, 0 broken (anchors included).

## Sources

- Code: `js/db.js`, `js/worker-client.js`, `workers/vision.worker.js`, `js/ui/status.js`, `js/ui/jobs.js`, `js/ui/images.js`, `js/ui/view-archive.js`, `js/ui/view-validate.js`, `js/app.js`, `js/ui/recovery.js` (uncommitted), `netlify.toml`.
- Decisions and issues: [decision log](decision-log.md), [known issues](known-issues.md).
- Tests and tools: `tests/run.mjs`, `tests/db.browser.mjs`, `tests/worker.browser.mjs`, `tests/e2e/e2e.mjs`, `tests/adversarial/*`, `tools/check-headers.mjs`, `tools/check-assets.mjs`, `benchmarks/mem-peak.mjs`.
- Docs: [IndexedDB archive](16-indexeddb-research-archive.md), [Netlify deployment](17-netlify-deployment.md), [limitations](limitations.md), [morphometry](07-cellular-morphometry.md), [statistics](10-statistics-and-quantitative-analysis.md), [performance report](performance-report.md).
- External: Chrome DevTools and MDN pages cited in `knowledge/SOURCES.md` were not reachable from the sandbox on 2026-12-04; DevTools claims are [U].
