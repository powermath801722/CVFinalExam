# Review: Step 10 deployment configuration — Wasm / worker angle (Forge)

Reviewer: Forge (wasm-expert), matrix-mandated independent review, audit item H1. Author under review: Harbor.
Date: 2026-12-03. Environment: Linux, Node v22.23.5, Playwright Chromium (only Chromium is installed in `/opt/pw-browsers`).
Branch `claude/gracious-ritchie-gqj8mp`, HEAD `7669389` (Step 10 committed as `ff029d1`).
Scope: `netlify.toml`, `tools/serve.mjs`, `tools/check-headers.mjs`, `tools/check-assets.mjs`, `docs/17-netlify-deployment.md`,
`docs/step-10-deployment-readiness.md`. Nothing was deployed, no Netlify host was contacted, the reviewed files were not edited,
nothing was committed.

## Verdict

**ACCEPT — 0 BLOCKING, 7 NON-BLOCKING.** The worker can load and run OpenCV.js 4.12.0 under the configured headers
(measured), `'unsafe-eval'` is confined to `/workers/*` and is necessary (measured), cross-origin isolation is correctly
not required, and the checkers would catch the realistic ways a worker deploy breaks (404, wrong MIME, missing worker CSP
tokens, `*` not crossing `/`). The non-blocking items are hardening, one missing mechanical guard for the immutable vendor
URL, and stale text in the readiness report.

## Evidence (commands run in this review)

| Command | Result |
|---|---|
| `node tools/check-headers.mjs` | `== 56 PASS, 0 WARN, 0 FAIL ==`, exit 0 |
| `node tools/check-headers.mjs --fixture` | `== 109 PASS, 0 WARN, 0 FAIL ==`, exit 0 |
| `node tools/check-assets.mjs` | `== 67 assets crawled: 67 PASS, 0 WARN, 0 FAIL, 2 UNRESOLVED dynamic reference(s) ==`, exit 0 |
| `node tools/serve.mjs --port 8791` + `BASE=http://127.0.0.1:8791 node tests/e2e/e2e.mjs` | `18/18 scenarios passed; 0 CSP violations; 0 console/network problems`, exit 0 (server stopped afterwards; `pgrep` shows no `serve.mjs` left) |
| `curl -sI http://127.0.0.1:8791/workers/vision.worker.js` | `content-type: application/javascript; charset=utf-8`, `cache-control: public, max-age=0, must-revalidate`, CSP `default-src 'self'; script-src 'self' 'wasm-unsafe-eval' 'unsafe-eval'; connect-src 'self'; object-src 'none'; base-uri 'none'`, nosniff |
| `node tests/adversarial/probe-worker-csp.mjs` (Probe's probe; 7 CSP variants + real headers) | see table below, exit 0 |
| `sha256sum vendor/opencv-4.12.0/opencv.js` | `bd0c3e64…b17103`, equals `vendor/opencv-4.12.0/SHA256` |
| `grep -c SharedArrayBuffer vendor/opencv-4.12.0/opencv.js` | `0` |

Probe output (Chromium; init + analyze + qc + Blob input + restart in each variant):

| Variant | Outcome |
|---|---|
| D2 as configured (page strict, worker `'wasm-unsafe-eval' 'unsafe-eval'`) | init ok 4.12.0, analyze ok, qc ok, Blob ok, restart ok, 0 CSP console lines |
| Worker without `'unsafe-eval'` | init fails: "Evaluating a string as JavaScript violates ... 'unsafe-eval'" |
| Worker = page CSP | init fails (same EvalError) |
| Worker without `'wasm-unsafe-eval'` (`'unsafe-eval'` only) | all ok |
| Page CSP without `worker-src` (falls back to `script-src 'self'`) | all ok |
| Page CSP without `img-src blob:` | all ok |
| Worker `default-src 'none'` and no `connect-src` | all ok |
| Real `netlify.toml` headers via `tools/serve.mjs`, `index.html` + client | init ok 4.12.0, analyze ok, 0 CSP lines |

(The Blob-input variant reports `count 0` because its synthetic input is a single filled square on a transparent canvas; that
is the input, not a CSP effect.)

## Findings by topic

### 1. Worker CSP sufficiency and minimality (D2)
* **Sufficient** [measured, Chromium]: configured policy runs every worker path. `'unsafe-eval'` is **necessary**: the vendored
  Embind glue calls `new Function`; without it init fails. This confirms D2.
* **Scoping is right**: the page CSP has no eval keyword (`check-headers`: `page CSP has no 'unsafe-eval'`); a dedicated worker is
  governed by its own response policy, so `'unsafe-eval'` applies only to `workers/vision.worker.js` and what it `importScripts`
  (`opencv.js`, `js/vision/pipeline.js`). The worker never evaluates user-supplied strings [R, code read].
* **Not minimal** (NON-BLOCKING N1): the probe shows `default-src 'none'; script-src 'self' 'wasm-unsafe-eval' 'unsafe-eval'` also
  works. Why: the SINGLE_FILE build never fetches — `instantiateAsync` only calls `fetch(wasmBinaryFile)` when
  `!isDataURI(wasmBinaryFile)`, and `wasmBinaryFile` is a `data:application/octet-stream;base64,…` URI (grep of the vendored file);
  the worker has no `fetch`/`XMLHttpRequest`; `OffscreenCanvas.drawImage(ImageBitmap)` and `getImageData` are not fetches.
  Optional tightening: `default-src 'none'; script-src 'self' 'wasm-unsafe-eval' 'unsafe-eval'; base-uri 'none'`.
  `object-src` is then covered by `default-src 'none'`.
* `'wasm-unsafe-eval'` is redundant in Chromium when `'unsafe-eval'` is present (probe row 3) [measured]. Keep it [R]: it states the
  intent explicitly and stays correct if a future OpenCV.js build drops the `new Function` use and `'unsafe-eval'` is removed.
* **Cross-browser** (NON-BLOCKING N2, [U]): all CSP evidence is Chromium only; Firefox and WebKit are not installed in this
  environment. That a dedicated worker uses its own response CSP (not the document's) is what CSP Level 3 specifies [R], but
  behaviour in Firefox/Safari was not measured here. If a browser applied the page policy instead, the worker would fail at
  init with an `EvalError` — loud, not silent (the client reports "Worker error … check CSP and paths"). Recommend one manual check
  in Firefox and Safari on the deploy preview (docs/17 section C, step 2 "status pill Ready").

### 2. Page CSP and Blob / OffscreenCanvas needs
* `worker-src 'self'` is correct: the worker is created from a same-origin URL (`new Worker('workers/vision.worker.js')`), never
  from a `blob:` URL, so `blob:` is correctly absent from `worker-src`.
* Image hand-off uses `createImageBitmap(Blob)` → transferred `ImageBitmap` → `OffscreenCanvas` in the worker; none of this is
  subject to `img-src`/`connect-src` (probe: removing `img-src blob:` changes nothing).
* NON-BLOCKING N3: `img-src blob:` is **unused** by the app. The only `URL.createObjectURL` is `js/ui/dom.js:97` (`download()`,
  an `<a download>` click, governed by navigation, not `img-src`); there is no `<img>`, `new Image()` or `.src =` in `js/`.
  `data:` is needed (`<link rel="icon" href="data:,">`). Removing `blob:` is optional hardening; keeping it is harmless.

### 3. Cache policy for `vendor/opencv-4.12.0/opencv.js` vs a future upgrade
* `public, max-age=31536000, immutable` on `/vendor/*` with `max-age=0, must-revalidate` on `/workers/*` and `/js/*` is the right
  split [R]: 10.9 MB is not re-downloaded, app code is never stale.
* The filename is **not versioned** (`vendor/opencv-4.12.0/opencv.js`, version only in `vendor/opencv-4.12.0/README.md` and inside the file).
  `netlify.toml` and docs/17 state the rule "update = new folder + new importScripts path + decision-log entry". The failure mode if
  that rule is broken: a returning browser keeps the old OpenCV.js for up to a year while `pipeline.js` / the worker revalidate to
  new code → mixed versions; the worker still reports the version it actually loaded (`ready.opencv`) so the mismatch is
  diagnosable, but not prevented.
* NON-BLOCKING N4: the rule is **not enforced mechanically**. `grep -rln "SHA256\|bd0c3e64" tests tools` → no match: no test
  compares `vendor/opencv-4.12.0/opencv.js` with `vendor/opencv-4.12.0/SHA256`, and nothing ties the content hash to the URL. Recommend either
  (a) rename now to a versioned path (`vendor/opencv-4.12.0/opencv.js`) before the first public deploy, when no browser has cached
  anything yet, which is the cheapest moment; or (b) add a check that fails when the file's SHA-256 differs from `SHA256` (and a
  note that changing `SHA256` requires a new path). (a) is preferred [R].

### 4. MIME of worker scripts
* Classic-worker scripts and `importScripts` targets must have a JavaScript MIME type; with `nosniff` a wrong type is fatal [R].
  Local: `application/javascript; charset=utf-8` for the worker, `opencv.js` and `pipeline.js` (curl, check-assets).
* `netlify.toml` has no explicit `Content-Type` for `*.js`; Netlify's inference is [U]. This is covered: `check-headers --base`
  asserts `/javascript/` on `/workers/vision.worker.js`, `/vendor/opencv-4.12.0/opencv.js`, `/js/app.js`, `/js/vision/pipeline.js`, and
  `check-assets --base` asserts extension-matched types on every crawled asset. Acceptable.
* `.wasm` rule is defensive only; D1 holds (no `opencv.wasm`, 404, not referenced — asserted).

### 5. Cross-origin isolation not required
* Correct. `vendor/opencv-4.12.0/README.md`: `USE_PTHREADS=0`; `grep -c SharedArrayBuffer vendor/opencv-4.12.0/opencv.js` = 0; no use of
  `SharedArrayBuffer`, `crossOriginIsolated` or `performance.measureUserAgentSpecificMemory` in `js/`, `workers/`, `index.html`.
  Not setting COOP/COEP avoids breaking nothing and keeps the config minimal. If a pthreads build is ever adopted, COOP/COEP
  become mandatory (decision-log entry needed) [D, MDN COEP as cited in docs/17].

### 6. Would the checkers catch a broken worker deploy?

| Fault on the live site | Caught by | How |
|---|---|---|
| `workers/vision.worker.js` or `opencv.js` 404 | check-headers, check-assets | status FAIL (negative test in readiness §2 item 13) |
| Worker/vendor served with non-JS MIME | check-headers, check-assets | `content-type /javascript/` FAIL |
| Worker CSP lost `'unsafe-eval'` or `'wasm-unsafe-eval'` | check-headers | `hasWorkerEval` FAIL |
| `*` does not cross `/` on Netlify (nested vendor/pipeline lose rules) | check-headers | cache-control FAIL on `/vendor/opencv-4.12.0/opencv.js` and `/js/vision/pipeline.js` |
| Page CSP gained an eval keyword | check-headers | exact page CSP + `noEval` FAIL |
| `opencv.js` corrupted/truncated, or replaced in place | **not** by the header/asset checkers; **only** by `BASE=… e2e` (scenario "worker becomes ready") | see N5 |
| Worker CSP **widened** (e.g. `default-src *`, extra script origin) | **not caught** | see N6 |

* NON-BLOCKING N5: `check-assets --base` already downloads `opencv.js`; comparing its SHA-256 with `vendor/opencv-4.12.0/SHA256` would
  catch a corrupt or in-place-changed vendor file without a browser. Note that through a compressing CDN the body that `fetch()`
  returns is decoded, so the hash comparison is valid.
* NON-BLOCKING N6: the worker CSP check is a presence test (`/'wasm-unsafe-eval'/`, `/'unsafe-eval'/`, `/script-src 'self'/`), while the
  page CSP is an exact match. A widened worker policy would pass. Recommend an exact match for the worker CSP as for the page.
* The e2e `BASE=` run is the end-to-end proof that the worker initialises; docs/17 section A already lists it as mandatory.

### 7. `tools/serve.mjs` emulation fidelity (worker-relevant)
* Applies the 12 rules; `/workers/*` CSP reaches the worker (curl). It does not emulate Netlify's `*` semantics, compression or
  ETag [U, documented]. Path traversal → 403 (asserted). No issue for the worker path.

## Stale items in `docs/step-10-deployment-readiness.md` (reported only; not edited)

NON-BLOCKING N7. Step 10 was committed as `ff029d1` and is on `origin/main` (`git branch -a --contains ff029d1` lists
`remotes/origin/claude/gracious-ritchie-gqj8mp` and `remotes/origin/main`), so these statements are out of date:

| Line(s) | Text | Status now |
|---|---|---|
| 8-9 | "base commit `1040467`. Nothing was committed (instruction: "Don't commit")" | Committed as `ff029d1` on top of `1040467` |
| 122 | "Push every commit to both the session branch and `main`": no commit was made, so nothing was pushed | `ff029d1` is on both the session branch and `origin/main` |
| 124 | "Commit per step": pending the owner's review, since this step was prepared without committing | Done (`ff029d1`) |
| 133-136 (section 4) | "Uncommitted changes (`git status`, base `1040467`, not committed as instructed)" list | All listed files are committed in `ff029d1` |
| 141-143 (section 5, items 1-2) | "wasm-expert … that review has not happened yet"; "On the owner's go-ahead: commit this step" | Review: this document. Commit: done |

Line 123 ("Do not deploy … not deployed; this report asks first") remains correct.

## Summary of items

| ID | Severity | Item |
|---|---|---|
| N1 | NON-BLOCKING | Worker CSP can be tightened to `default-src 'none'` (measured to work) |
| N2 | NON-BLOCKING | Worker CSP evidence is Chromium-only; check Firefox/Safari on the preview [U] |
| N3 | NON-BLOCKING | Page `img-src blob:` is unused (optional removal) |
| N4 | NON-BLOCKING | Immutable vendor URL is not versioned and the "new path on upgrade" rule is not enforced; prefer `vendor/opencv-4.12.0/` before first deploy |
| N5 | NON-BLOCKING | Live checkers do not verify `opencv.js` SHA-256 |
| N6 | NON-BLOCKING | Worker CSP is presence-checked, not exact-matched |
| N7 | NON-BLOCKING | Stale commit/push statements in the readiness report (table above) |
