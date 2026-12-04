# 17 — Netlify deployment and static hosting

**Status: DEPLOYED by the owner at <https://cvfinal-microscope.netlify.app> (Netlify project `cvfinal-microscope`) and verified live — see [live-verification.md](live-verification.md). The text below records the preparation as it stood before the deploy.** Previously: Nothing in this repository has been connected to Netlify, linked, initialised or deployed. Readiness evidence: [step-10-deployment-readiness.md](step-10-deployment-readiness.md).

**Sources.** [D] = official Netlify documentation as cited in `knowledge/netlify-deploy/docs/`:
file-based configuration https://docs.netlify.com/configure-builds/file-based-configuration/ ;
custom headers https://docs.netlify.com/routing/headers/ (now /manage/routing/headers/) ;
deploy previews https://docs.netlify.com/site-deploys/deploy-previews/ ;
rollbacks https://docs.netlify.com/site-deploys/manage-deploys/ ; MDN COOP/COEP
https://developer.mozilla.org/en-US/docs/Web/HTTP/Headers/Cross-Origin-Embedder-Policy .
**The Netlify host could not be reached from the build session of 2026-12-03** (DNS ENOTFOUND for docs.netlify.com), so
Netlify-specific statements below that are not backed by a measurement are marked [U]. Re-check them against the live
documentation before relying on them.

## Decisions

| Topic | Decision | Reason / evidence |
|---|---|---|
| Build | **none**: `command = ""`, `publish = "."` | Pure static files; nothing to compile (CLAUDE.md invariant) |
| opencv.js | vendored at `vendor/opencv-4.12.0/opencv.js` (SINGLE_FILE, Wasm embedded, D1); licence and SHA256 alongside | No CDN; version-pinned. **No `opencv.wasm` file exists or is referenced**: `node tools/check-headers.mjs` asserts this |
| Page CSP | `default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; worker-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'` | No inline script or style in `index.html`; no `img` element or blob image source (N3, Step 11): previews and overlays are canvas-only, and the download uses `<a href=blob:>`, which `img-src` does not govern; the app never calls `eval`/`new Function` on the page; `h()` refuses `style=` attributes (`js/ui/dom.js`) |
| Worker CSP | `default-src 'none'; script-src 'self' 'wasm-unsafe-eval' 'unsafe-eval'; base-uri 'none'`, set **only** on `/workers/*` (N1, N6: exact match in the checker) | Measured (D2): with `'wasm-unsafe-eval'` alone the worker throws `EvalError`; the vendored Embind glue calls `new Function`. A dedicated worker is governed by its own script response, so the page stays strict |
| Generic headers | `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, `Permissions-Policy: camera=(), microphone=(), geolocation=()` on `/*` | No camera, microphone or location use in the app |
| Caching: app code | `/`, `/*.html`, `/js/*`, `/css/*`, `/workers/*`, `/samples/*`: `public, max-age=0, must-revalidate` | A redeploy is picked up on the next load (see "Cache behaviour") |
| Caching: vendor | `/vendor/*`: `public, max-age=31536000, immutable` | Safe only because a file never changes under the same URL. Updating OpenCV.js = new folder + new importScripts path + decision-log entry |
| MIME | explicit `Content-Type` for `/*.wasm` (defensive), `/*.mjs`, `/*.json` (also `.msrl.json`), `/*.png` | Explicit beats inferred. Netlify's inference is [U]; the post-deploy check verifies it |
| Compression | Netlify's CDN negotiates gzip/brotli; `Content-Encoding` cannot be set by a custom header [D] | Local emulator does not compress, so compression is verified **only** on the live site (WARN otherwise) |
| COOP/COEP | **not set** | Only needed for SharedArrayBuffer/threads; the build is single-threaded |
| Service worker | **Offline-first service worker, D24** (supersedes the Step 10 "none") | Precaches the app shell, the worker and OpenCV.js; cache first; updates wait for the user to reload (see "Service worker and offline checks"). The "Offline behaviour" section below is the pre-D24 record |
| Paths | relative; worker created with `new Worker('workers/vision.worker.js')`; the app uses hash routes (`#/analyze`) | Works on any sub-path and on localhost; no server-side routes are needed, so no SPA fallback |
| Previews / rollback | Netlify deploy previews per pull request and one-click "publish a previous deploy" | See sections "Rollback" and "Deploy previews" |

Netlify merge rule for overlapping rules is undocumented in the sources we could read [U], so the rules are kept disjoint:
each header name is set by at most one matching rule for every path in the repository (`check-headers` audits all files).

## Offline behaviour before the service worker (measured 2026-12-03; superseded by D24)

Earlier text said the app "works offline after first load". That is only partly true. Measured on 2026-12-03 with Playwright
Chromium against `tools/serve.mjs` (`context.setOffline(true)` after the worker reported `ready`):

| Action while offline | Result |
|---|---|
| Work in the page that is already open (state in memory, worker running) | Continues: marker kept, status stays `ready` |
| Reload the page | **Fails**: `net::ERR_INTERNET_DISCONNECTED` |
| Open the site in a new tab | **Fails**: `net::ERR_INTERNET_DISCONNECTED` |

Why: there is no service worker, and the document is revalidated on every load (`max-age=0, must-revalidate`), so a reload
needs the network. Stored data is not affected: projects, originals and analyses stay in IndexedDB (`microscope-lab`) on
the same browser. **Correct statement for users:** after the page has loaded, analysis and editing continue without a
network; reloading or opening the app again needs the network. This is one browser (Chromium) and one run [R].

## Service worker and offline checks (D24, 2026-12-04)

The app ships an offline-first service worker (`sw.js`, D24). On install it precaches the app files (73 entries, listed in
`sw.js`), including the vendored OpenCV.js. Later requests are answered cache first, then from the network. Navigations fall
back to the cached page. The cache name is `msrl-<RELEASE>+<digest>`, where the digest is computed from the precached bytes.
Updates wait for the user: a new worker installs, shows the “Update available — Reload” banner, and takes over only when
the user reloads.

* `/sw.js` is served `Cache-Control: public, max-age=0, must-revalidate`, so the browser checks for a new worker on each load.
* `node tools/check-sw.mjs` checks that the digest matches the precached files and that `/sw.js` is `must-revalidate`. It
  fails on a stale digest; `node tools/check-sw.mjs --fix` rewrites the digest. Run it last, after every edit to a precached
  file, before deploying.
* `node tests/offline.browser.mjs` checks the offline first visit, the offline reload, the update banner, and that no request
  reaches the server while offline.
* A file outside the precache gets a 503 response while offline. See [troubleshooting category 19](troubleshooting.md#19-app-does-not-open-offline).

## What is public after deployment (publish scope decision)

`publish = "."` publishes every file that Netlify receives from the repository. Netlify builds from the Git commit, so files
ignored by `.gitignore` (`benchmarks/data/`, `node_modules/`, `__pycache__/`) are not part of the site [R]. Every **tracked**
file is therefore public:

| Group | Tracked files | Bytes | Publish? | Reason |
|---|---|---|---|---|
| App: `index.html`, `css/`, `js/`, `workers/`, `vendor/opencv-4.12.0/`, `samples/` | 70 | 13.3 MB | Yes (required) | The app |
| Docs: `docs/`, `README.md`, `CLAUDE.md` | 52 | 0.49 MB | Yes (accepted) | Explains limits and method; no secrets |
| Tests: `tests/` | 78 | 0.68 MB | Yes (accepted) | Source; the repository is public |
| Tools: `tools/` | 10 | 0.09 MB | Yes (accepted) | `serve.mjs` and the checkers |
| Benchmarks: `benchmarks/` | 14 | 2.31 MB | Yes (accepted) | Results and configs; raw `benchmarks/data/` is not tracked |
| Knowledge: `knowledge/` | 98 | 0.30 MB | Yes (accepted) | Agent knowledge; no secrets |
| Agent config: `.claude/` | 40 | 0.07 MB | Yes (accepted) | Agent definitions and skills |
| Config: `netlify.toml`, `.gitignore` | 2 | 0.01 MB | Yes | Config |

**Why accepted, not excluded:**
1. The GitHub repository `powermath801722/CVFinalExam` is **public** (GitHub REST API: `private: false`, default branch `main`),
   so the same files are already public. Netlify adds a second address for the same tree; it exposes nothing new.
2. CLAUDE.md requires `publish = "."` with no build step. Excluding folders would need a build that copies the app to a
   `dist/` folder (violates the invariant) or `[[redirects]]` 404 rules whose behaviour could not be verified in this session [U].
3. Redirect-based hiding is not a security boundary.

**Items for the owner to decide (not changed in this step):**
* `git ls-files` shows **one tracked `.pyc`** (`knowledge/microscopy-segmentation-expert/examples/__pycache__/`). It was committed
  before `__pycache__/` was ignored. Remove it from the index with `git rm --cached` in a later commit.
* 26 tracked files contain absolute local paths (`/home/user/CVFinalExam/...`): 25 in `tests/adversarial/` and 1 in
  `knowledge/meta-agent/examples/`. Not secrets, but untidy.
* The Git metadata of one commit carries a personal e-mail address as its author. The repository is public, so this is
  already visible on GitHub. Rewriting history is a separate decision for the owner. No such address appears in any file.
* Scans run for this step: no e-mail addresses in tracked file contents; no secret-shaped strings (`ghp_`, `github_pat_`,
  `AKIA`-style keys, `sk-`, private-key headers) in tracked files or in the full Git history. The few `AKIA`-like matches
  are random base64 fragments inside the embedded Wasm of `vendor/opencv-4.12.0/opencv.js`.
* `.git/HEAD` is served by the local emulator, because `serve.mjs` serves dotfiles. Whether Netlify serves `.git/` is [U].
  `node tools/check-assets.mjs --base <origin>` reports it as WARN if so.

## Import steps for the owner (do NOT run before the go-ahead)

Labels below are the expected Netlify wording [U]; if the screens differ, match the meaning, not the text.

1. Sign in to Netlify and choose **Add new site** → **Import an existing project**.
2. Choose **GitHub** and authorise Netlify for the repository **`powermath801722/CVFinalExam`** (select this repository only).
3. Set **Branch to deploy** to **`main`**. (Session work lands on `main` only after the final merge; see CLAUDE.md.)
4. Build settings:
   * **Base directory:** empty.
   * **Build command:** **empty**.
   * **Publish directory:** **`.`** (a single dot). `netlify.toml` already sets `publish = "."`, so the field should fill in.
5. **Environment variables:** none. No API keys, no secrets, no build variables.
6. Deploy. Netlify reads `netlify.toml` from the repository root, so the headers apply without further configuration.
7. Do not add a custom domain or change the site name until the verification below passes on the `.netlify.app` URL.

**Do not use drag-and-drop** of the folder for production: it is not connected to a commit, so the rollback and history described
below would not point at a known source state.

## Post-deploy verification (run after step 6, on the production URL and on any deploy preview)

Set `SITE` to the origin only, for example `SITE=https://<site>.netlify.app`.

### A. Automated (read-only GET/HEAD against the origin)

```
node tools/check-headers.mjs --base "$SITE"      # expect: 0 FAIL; WARN only for compression if Netlify does not compress
node tools/check-assets.mjs  --base "$SITE"      # expect: 0 FAIL; WARN for /.git/HEAD only if it is served
BASE="$SITE" node tests/e2e/e2e.mjs             # expect: all scenarios pass (22 at Step 12), 0 CSP violations, 0 console/network problems
```

Both checkers also hash the served `opencv.js` and compare it with the pin `vendor/opencv-4.12.0/SHA256` (D19, N5): a
corrupted or in-place-changed vendor file fails here, without a browser. The worker CSP is compared exactly (N6).

The e2e run writes data only into its own throw-away browser profile. It does not touch your browser's storage.

### B. Headers per path, by hand (`curl -sI` = HEAD request)

```
curl -sI "$SITE/"                              # cache-control: public, max-age=0, must-revalidate; CSP = page policy (no unsafe-eval)
curl -sI "$SITE/js/app.js"                     # must-revalidate; no unsafe-eval in CSP
curl -sI "$SITE/js/vision/pipeline.js"         # nested file: must-revalidate (confirms /js/* reaches sub-folders)
curl -sI "$SITE/workers/vision.worker.js"      # CSP: default-src 'none'; script-src 'self' 'wasm-unsafe-eval' 'unsafe-eval'; base-uri 'none'
curl -sI "$SITE/vendor/opencv-4.12.0/opencv.js"       # 200; content-type javascript; cache-control: ...max-age=31536000, immutable
curl -sI "$SITE/samples/MANIFEST.json"         # content-type application/json; must-revalidate
curl -sI "$SITE/samples/synthetic/baseline_s1.png"   # content-type image/png
curl -sI "$SITE/vendor/opencv-4.12.0/opencv.wasm"     # 404 (D1: no .wasm file)
curl -sI "$SITE/this-page-does-not-exist"     # 404
curl -sI "$SITE/.git/HEAD"                     # informational: not 200 is expected [U]
curl -sI "$SITE/" | grep -i '^x-content-type-options'   # nosniff, on every path above
curl -sH 'Accept-Encoding: br, gzip' -o /dev/null -D - "$SITE/vendor/opencv-4.12.0/opencv.js" | grep -i '^content-encoding'   # br or gzip [U]
```

Every header that the checker asserts is listed in `netlify.toml`; if a header differs, fix `netlify.toml` and re-run locally
(`node tools/check-headers.mjs`) before redeploying.

### C. In a real browser (Chromium or Edge, DevTools open, on the production URL)

1. **Console:** no `Content-Security-Policy` violation messages, no errors at load.
2. **Worker:** the status pill shows **Ready** and the engine information names **OpenCV 4.12.0**.
3. **IndexedDB:** after creating a project, Application → IndexedDB → `microscope-lab` exists in this origin.
4. **Sample analysis:** Projects → add the bundled synthetic samples (labelled SYNTHETIC) → run the default analysis → a count
   and an overlay appear.
5. **Reload (online):** the project and the analysis are still listed (archive persists in this origin).
6. **Network tab:** `opencv.js` is transferred compressed (`Content-Encoding: br` or `gzip`) [U].
7. **Offline (D24):** after step 5, visit the production URL once while online and wait for Application → Cache Storage to show
   the `msrl-*` cache with 73 entries. Then, in DevTools, set Network → Offline and reload. The app should open from the cache,
   the pill should read “Offline — working from cached copy”, and IndexedDB projects should still list. Set the network back
   on afterwards.

Preview origins have **separate** IndexedDB archives (IndexedDB is per origin), so an archive made on a preview does not
appear on production.

## Rollback

1. **Netlify UI:** open the site → **Deploys** → select the last good deploy → **Publish deploy** (wording [U]; per
   `knowledge/netlify-deploy/docs/03-previews-rollback-verification.md`). This needs no rebuild.
2. While the fix is prepared, **lock** auto-publishing ("Lock deploys" [U]) so the rolled-back deploy stays live.
3. Record the cause in `docs/known-issues.md`. For the audit trail, also `git revert <commit>` on `main` and push; that
   produces a new, normal deploy.
4. Re-run section A and the browser checks in section C after any rollback.

**Limit:** rollback changes what the server sends. A browser that already holds a `vendor/` file under the same URL keeps it
for up to a year (`immutable`). That is why vendored files must never be changed in place (see the rule in Decisions).

## Deploy previews

With the repository connected, Netlify builds a preview for each pull request. A preview uses the same `netlify.toml`, so the
same headers apply [D]. Run section A against the preview URL before merging. Previews are public unless password-protected
in the site settings [U]. Previews are per-origin, so their IndexedDB archives are separate.

## Cache behaviour and purge

* **App code** (`/`, `/js/*`, `/css/*`, `/workers/*`, `/samples/*`) revalidates on every load (`max-age=0, must-revalidate`).
  After a redeploy, a returning browser asks the server before using a cached copy, so new code is not served stale. This
  relies on Netlify sending validators (ETag or Last-Modified); whether it does is [U], and the browser-side check is the
  `cache-control` header itself, which is asserted.
* **Vendor files** (`/vendor/*`) are cached for a year and never revalidated. They must not change under the same URL.
* **No build cache exists** (no build), so Netlify's "clear build cache" has nothing to clear [R]. A new deploy replaces the
  site on Netlify's CDN [U].
* **Service worker** (`sw.js`, D24): its cache is `msrl-<RELEASE>+<digest>`, and `/sw.js` is `must-revalidate`. Update through
  the “Update available — Reload” banner. To purge, export the archive, unregister the service worker, delete the `msrl-*`
  caches and reload ([troubleshooting category 14](troubleshooting.md#14-cached-application-assets-become-outdated)).
* **Forcing a user's browser to refetch** (only if a fault is reported): hard reload (Ctrl/Cmd+Shift+R), or clear site data
  for the origin. Clearing site data also deletes that browser's IndexedDB archive, so **export projects first** (Archive page).

## Local production-like run

```
node tools/serve.mjs                       # http://127.0.0.1:8080, applies netlify.toml headers (emulation)
node tools/check-headers.mjs               # header assertions + overlap audit + D1 (no .wasm) audit
node tools/check-assets.mjs                # crawls index.html and the module graph; 404s and wrong headers fail
node tools/check-sw.mjs                    # service worker: digest matches the precached files; /sw.js must-revalidate
node tests/offline.browser.mjs             # offline first visit, offline reload, update banner (Chromium)
node tests/run.mjs --e2e                   # unit, IndexedDB, worker, and e2e (Chromium) suites
```

The emulator does not compress, does not emulate Netlify's CDN and does not reproduce Netlify's merge rule for overlapping
rules. Those are checked on the live site only.

## Known limits (recorded, not hidden)

* Netlify-specific behaviour not verifiable in this session is [U]: wildcard matching of `*` across `/`, default MIME
  inference, validators (ETag), compression, `.git/` serving, UI labels and the rollback UI wording.
* Offline behaviour was measured in one browser only (Chromium, one run).
* The worker's `'unsafe-eval'` is confined to `/workers/*` (D2); the worker never evaluates user-supplied code.
