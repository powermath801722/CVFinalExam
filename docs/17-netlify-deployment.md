# 17 — Netlify deployment and static hosting

**Sources [D]:** Netlify docs https://docs.netlify.com/ ; file-based configuration https://docs.netlify.com/configure-builds/file-based-configuration/ ;
custom headers https://docs.netlify.com/routing/headers/ ; deploy previews https://docs.netlify.com/site-deploys/deploy-previews/ ;
rollbacks https://docs.netlify.com/site-deploys/manage-deploys/ ; MDN COOP/COEP
https://developer.mozilla.org/en-US/docs/Web/HTTP/Headers/Cross-Origin-Embedder-Policy .

## Decisions
| Topic | Decision | Reason |
|---|---|---|
| Build | **none** (`command` empty), `publish = "."` | Pure static files; nothing to compile |
| opencv.js | vendored at `vendor/opencv/opencv.js` (Apache-2.0 licence file alongside) | No CDN dependency, version-pinned, works offline after first load |
| `.wasm` MIME | header rule `Content-Type: application/wasm` for `/*.wasm` (defensive) | Our build embeds Wasm, but a future split build needs it for streaming compile |
| Caching | `vendor/*`: `public, max-age=31536000, immutable` (path contains version folder); HTML/JS app files: `max-age=0, must-revalidate` | Big asset cached once; app code updates on every deploy |
| Compression | Netlify serves gzip/brotli automatically for text types | 10.9 MB JS compresses well (measured in perf report) |
| Security headers | `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, `Permissions-Policy` minimal. **Page CSP:** `script-src 'self'` (strict). **Worker script CSP:** `script-src 'self' 'wasm-unsafe-eval' 'unsafe-eval'` set only on `/workers/*` responses | **Corrected by measurement (Step 7, Harbor):** with only `'wasm-unsafe-eval'` the worker throws `EvalError` — the vendored opencv.js Embind glue calls `new Function` twice. Scoping `'unsafe-eval'` to the worker response keeps the page strict (a dedicated worker uses the CSP of its own script response) |
| COOP/COEP | **not set** | Only needed for SharedArrayBuffer/threads; would also complicate future embedding |
| Paths | all relative (`./vendor/...`), worker created with `new Worker('workers/vision.worker.js')` | Works on any sub-path and on localhost |
| Previews / rollback | Netlify deploy previews per PR and one-click rollback in *Deploys* | Safe releases |

## Verification checklist after deploy (Step 10)
1. `curl -sI https://<site>/vendor/opencv/opencv.js` → 200, `content-type: application/javascript`, cache header immutable.
2. Console: no CSP violations, worker reports `ready` with OpenCV 4.12.0.
3. Network: opencv.js transferred compressed (`content-encoding: br` or `gzip`).
4. Run a sample → result appears; reload → archive persists.
