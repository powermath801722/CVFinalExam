# Live deployment verification

Site: <https://cvfinal-microscope.netlify.app> (Netlify project `cvfinal-microscope`, deployed by the owner). Checked by Atlas on 2026-12-04T17:57Z from the cloud session, Chromium 158.0.8127.36, Node v22.23.5, read-only (GET/HEAD).

| Check | Command | Result |
|---|---|---|
| Headers (CSP, cache, MIME, nosniff, SHA-256 pin of vendor/opencv-4.12.0/opencv.js) | `node tools/check-headers.mjs --base https://cvfinal-microscope.netlify.app` | 58 PASS, 0 WARN, 0 FAIL |
| Asset crawl (every file the app loads, 200 + type + cache policy) | `node tools/check-assets.mjs --base https://cvfinal-microscope.netlify.app` | 73 assets crawled: 73 PASS, 0 WARN, 0 FAIL, 3 UNRESOLVED dynamic reference(s) |
| Acceptance (A, C, D bullets + masterclass slides S1–S10, incl. A1-live and offline S9/S10 on the live origin) | `BASE=https://cvfinal-microscope.netlify.app node tests/acceptance.browser.mjs` | 48 checks: 48 PASS, 0 FAIL, 0 SKIP; 0 CSP violations; 0 console/page problems; 158.0.8127.36 — details in [acceptance-results-live.md](acceptance-results-live.md) |
| End-to-end | `BASE=https://cvfinal-microscope.netlify.app node tests/e2e/e2e.mjs` | 32/32 scenarios passed; 0 CSP violations; 0 console/network problems |

Notes:
- Netlify serves `Cache-Control` without spaces (`public,max-age=0,must-revalidate`); the checkers now compare the directives, not the spacing (same meaning).
- From this sandbox, Node and Playwright's request API need the HTTPS proxy (`NODE_USE_ENV_PROXY=1`; the test contexts now pass the proxy when `BASE` is set). The browser itself loaded the site directly.
- The acceptance check S6 (readiness) now blocks the service worker in its two delay contexts, because Playwright's `route()` cannot see service-worker-served requests and real-network sample loading takes longer than the old 3 s delay.
- Offline reopening (slides 2, 9, 10) is therefore now proven on the live Netlify origin, not only on a local server.
