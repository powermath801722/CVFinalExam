# Caching, the Wasm MIME type and Content-Security-Policy for OpenCV.js
**Sources:** [D] MDN Cache-Control https://developer.mozilla.org/en-US/docs/Web/HTTP/Headers/Cache-Control ;
[D] RFC 9111 HTTP Caching https://www.rfc-editor.org/rfc/rfc9111 ; [D] RFC 8246 `immutable` https://www.rfc-editor.org/rfc/rfc8246 ;
[D] MDN CSP script-src https://developer.mozilla.org/en-US/docs/Web/HTTP/Headers/Content-Security-Policy/script-src ;
[D] MDN `WebAssembly.instantiateStreaming` https://developer.mozilla.org/en-US/docs/WebAssembly/Reference/JavaScript_interface/instantiateStreaming_static ;
[D] Netlify headers https://docs.netlify.com/routing/headers/ ; [measured] `vendor/opencv-4.12.0/opencv.js`, example 02 `--browser`.

## Caching policy
| Path | Cache-Control | Why |
|---|---|---|
| `/vendor/*` | `public, max-age=31536000, immutable` | Version-pinned file (10,872,779 bytes, measured); `immutable` (RFC 8246) tells browsers not to revalidate during freshness. Safe **only** if a new version gets a new URL. |
| `/`, `/index.html`, `/js/*`, `/css/*`, `/workers/*` | `public, max-age=0, must-revalidate` | App code must update on every deploy; revalidation is cheap (ETag/304). |

* Risk [R]: if `vendor/opencv-4.12.0/opencv.js` were ever replaced **in place**, returning users would keep the old copy for a year.
  Rule: changing the vendored build = new folder (e.g. `vendor/opencv-4.13.0/`) + update the importScripts path + decision-log entry.
* Compression: Netlify's CDN negotiates gzip/brotli itself; `Content-Encoding` cannot be set by custom headers [D].
  Measured locally: `gzip -c opencv.js` = 3,531,595 bytes (≈32% of raw). Verify `content-encoding` on the live site (example 03).

## `application/wasm`
* `WebAssembly.instantiateStreaming`/`compileStreaming` reject a response whose `Content-Type` is not `application/wasm` [D].
* Our build is SINGLE_FILE: measured, the JS embeds a base64 Wasm module (10,647,536 base64 chars → 7,985,650 bytes,
  magic `0061736d`, `WebAssembly.validate` = true) and fetches no `.wasm`. The `/*.wasm` rule is defensive for a future split build.

## CSP: `'wasm-unsafe-eval'` is necessary but NOT sufficient for this build
* `'wasm-unsafe-eval'` allows WebAssembly compile/instantiate without allowing JS `eval`; `'unsafe-eval'` allows both and overrides it [D].
* **Measured (Chromium via Playwright, example 02 `--browser`, 2026-12-03):** the vendored OpenCV.js 4.12.0 contains two
  `new Function(...)` calls in Embind glue (`createNamedFunction`, invoker generation). Results:

  | Case | Policy | Result |
  |---|---|---|
  | A | `script-src 'self' 'wasm-unsafe-eval'` on all files | worker throws `EvalError … 'unsafe-eval' is not an allowed source` |
  | B | `+ 'unsafe-eval'` on all files | `ready: 4.12.0` |
  | C | strict policy on the document; `+ 'unsafe-eval'` only on the worker script response | `ready: 4.12.0` |
* A dedicated worker loaded from a same-origin URL is governed by the CSP delivered with **the worker script's own response**,
  and scripts it pulls in with `importScripts` run under that policy — case C demonstrates this in Chromium.
* **Recommendation [R]:** use case C (example 01): the page that handles user files keeps a strict no-eval policy; only
  `/workers/*` allows `'unsafe-eval'`. Alternative: rebuild OpenCV.js with Emscripten `-sDYNAMIC_EXECUTION=0` [U — not tested here].
* **Conflict to escalate:** docs/17 and risk R14 state that `'wasm-unsafe-eval'` suffices; the measurement contradicts that for
  this build (measured > documentation, team protocol §2.6). Owner: Harbor + Forge; record in docs/decision-log.md.

## Other headers
`X-Content-Type-Options: nosniff` (scripts must have a JS MIME type), `Referrer-Policy: no-referrer` (no URL leakage),
`Permissions-Policy` denying camera/mic/geolocation, `frame-ancestors 'none'`. COOP/COEP **not** set: only needed for
SharedArrayBuffer/threads, which the single-threaded build does not use (docs/17).
