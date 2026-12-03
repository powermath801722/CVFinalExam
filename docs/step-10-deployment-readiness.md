# Step 10 — Netlify deployment readiness (Harbor)

> **NOT DEPLOYED — awaiting owner's go-ahead.**
> Per the standing instruction in CLAUDE.md: nothing was deployed, linked, initialised, created or contacted on Netlify.
> Per the same instruction, the owner is asked first whether anything needs addressing, and offered the compliance checklist
> in section 3 before anyone imports the repository into Netlify.

Date of evidence: 2026-12-03. Node v22.23.5. Branch `claude/gracious-ritchie-gqj8mp`.
Step 10 was committed as `ff029d1` on top of `1040467` and is contained in both `origin/main` and
`origin/claude/gracious-ritchie-gqj8mp` (`git branch -a --contains ff029d1`, verified in Step 11).

**Step 11 update (supersedes the evidence in sections 1 and 2 where they differ).** Forge's review (`docs/reviews/forge-deploy-config.md`,
findings N1-N7) and decision D19 were implemented after `ff029d1`:
* OpenCV.js moved to the versioned path `vendor/opencv-4.12.0/` (`git mv`); all references updated. Paths in sections 1-2 below read
  `vendor/opencv-4.12.0/` where the Step 10 text used the unversioned folder name.
* N1: worker CSP is now `default-src 'none'; script-src 'self' 'wasm-unsafe-eval' 'unsafe-eval'; base-uri 'none'`.
* N3: `img-src blob:` removed from the page CSP (`img-src 'self' data:`). Previews and overlays are canvas-only; the download uses `<a href=blob:>`.
* N5: `check-headers` and `check-assets` compare the served `opencv.js` SHA-256 with `vendor/opencv-4.12.0/SHA256`.
* N6: worker CSP is an exact match in `check-headers`.
* Step 11 results are in section 6.

Verdicts: **PASS** = verified by a command in this session (output quoted or referenced). **FAIL** = verified and wrong.
**OPEN** = known issue, not a blocker for the sandbox but needs an owner decision or follow-up. **PENDING** = can only be
verified after a deploy, so it was not run.

## 1. Readiness checklist

| # | Item | Verdict | Evidence |
|---|---|---|---|
| 1 | `netlify.toml`: `publish = "."`, empty `command`, no env vars, no functions, no redirects | PASS | `netlify.toml` lines 23-25: `publish = "."`, `command = ""`. `grep` for `[[redirects]]`, `[[functions]]`, `build.environment`: 0 matches. |
| 2 | Page CSP strict: `script-src 'self'`, no inline script or style, no `eval` | PASS | `index.html` has two `<script>` tags, both with `src`, and no `<style>`. `check-headers`: `PASS / exact page CSP` and `PASS / page CSP has no 'unsafe-eval' / 'wasm-unsafe-eval'`. e2e: 0 CSP violations. |
| 3 | Worker CSP scoped to `/workers/*`: `'wasm-unsafe-eval' 'unsafe-eval'` (D2) | PASS | `check-headers`: `PASS /workers/vision.worker.js content-security-policy ... [worker CSP ... (D2)]`. Page CSP has no `unsafe-eval` (item 2). Measured in Step 7 (`knowledge/netlify-deploy/docs/02`). |
| 4 | Vendored OpenCV.js: `immutable` cache; app code: `must-revalidate`, so a redeploy is not served stale | PASS | `check-headers`: `PASS /vendor/opencv-4.12.0/opencv.js cache-control: public, max-age=31536000, immutable`; `PASS /js/app.js cache-control: public, max-age=0, must-revalidate`; `check-assets` asserts `must-revalidate` for all 66 non-vendor assets. Validator (ETag) behaviour at Netlify is [U]. |
| 5 | Generic headers: `nosniff`, `Referrer-Policy`, `Permissions-Policy` on every path | PASS | `check-headers` SECURITY checks PASS on `/`, `/vendor/...`, `/workers/...`, `/js/app.js`. Overlap audit: `PASS no header is set by two rules for any audited path`. |
| 6 | MIME types: `.mjs`, `.json` (incl. `.msrl.json`), `.png`, `.wasm` set explicitly | PASS | Rules added in `netlify.toml` section 6. `check-headers`: `PASS /samples/MANIFEST.json content-type: application/json`, `PASS /samples/synthetic/baseline_s1.png content-type: image/png`, `PASS /tools/serve.mjs content-type: text/javascript`; fixture: `PASS /vendor/opencv-4.12.0/opencv.wasm content-type: application/wasm`. |
| 7 | D1 (SINGLE_FILE): no `opencv.wasm` file, and no runtime code references one | PASS | `check-headers` (was WARN, now an assertion): `PASS vendor/opencv-4.12.0/opencv.wasm absent (D1 ...)`, `PASS /vendor/opencv-4.12.0/opencv.wasm status 404`, `PASS runtime sources (index.html, js/, workers/, css/) never reference opencv.wasm`. |
| 8 | Local emulator applies the same headers as `netlify.toml` | PASS | `tools/serve.mjs` parses 12 `[[headers]]` rules from `netlify.toml` (no change to `serve.mjs` was needed). `node tools/check-headers.mjs` output: `== 56 PASS, 0 WARN, 0 FAIL ==`. |
| 9 | Every asset referenced by `index.html`, the ES module graph, the worker and the sample manifest is served | PASS | `node tools/check-assets.mjs` output: `== 67 assets crawled: 67 PASS, 0 WARN, 0 FAIL, 2 UNRESOLVED dynamic reference(s) ==`. No local `.js`/`.css` file is unreached (no `INFO` lines). The 2 unresolved references are listed in section 2. |
| 10 | Full test suite including e2e (local) still green | PASS | `node tests/run.mjs --e2e`: unit `# pass 133 / # fail 0`; `28 passed, 0 failed (Chromium 158.0.8127.36)`; `30/30 checks passed`; `18/18 scenarios passed; 0 CSP violations; 0 console/network problems`; `4/4 test groups passed`. |
| 11 | e2e supports `BASE=<origin>` without breaking local runs | PASS | `BASE=http://127.0.0.1:8765 node tests/e2e/e2e.mjs` (serve.mjs on that port): `external site (BASE): ...` and `18/18 scenarios passed; 0 CSP violations; 0 console/network problems`. Local run: item 10. |
| 12 | Live-site checkers work against an origin (`--base`) | PASS (tool) / PENDING (site) | Tool verified against a local origin: `check-headers --base`: `== 56 PASS, 1 WARN, 0 FAIL ==` (WARN = no compression by the emulator, expected); `check-assets --base`: `67 PASS, 1 WARN, 0 FAIL` (WARN = `/.git/HEAD` served by the emulator, expected). The **live** Netlify site has not been checked: PENDING (needs deploy). |
| 13 | Negative tests: the checkers fail when they should | PASS | Site with a missing module (`js/missing.js`): `check-assets` FAIL lines `/js/missing.js status 404`, `/workers/vision.worker.js status 404`, exit 6. Bad config (`Cache-Control` overlap on `/*` and `/js/*`): `check-headers` exit 17, FAIL lines for missing headers, CSP and cache. |
| 14 | Offline wording corrected to what was measured; no service worker added | PASS | Probe (section 2, item 14): reload and new tab fail offline; in-page work continues. `docs/17` corrected. No service worker in the repo (`grep -rn serviceWorker js index.html` = 0). |
| 15 | Publish scope decided and documented | PASS (decision recorded) | Decision: publish all tracked files; repo is public (`gh api repos/powermath801722/CVFinalExam` → `"private":false`). Table in `docs/17`, "What is public after deployment". Owner items listed in section 3. |
| 16 | Privacy: no e-mail addresses, tokens or keys in tracked files or history | PASS (with one owner item) | Tracked files: no e-mail addresses; no `ghp_`/`github_pat_`/`AKIA[0-9A-Z]{16}`/`sk-`/private-key patterns outside the base64 Wasm blob of `opencv.js` (fragments only). Full history (65 commits): no secret-shaped additions; one commit carries a personal author e-mail in its metadata (owner item, section 3). |
| 17 | Stray tracked bytecode | **OPEN** | `git ls-files | grep '\.pyc$'`: `knowledge/microscopy-segmentation-expert/examples/__pycache__/01-synthetic-nuclei.cpython-313.pyc`. Fix: `git rm --cached` in a later commit (owner approval). Not published secrets; untidy. |
| 18 | Absolute local paths in tracked files | **OPEN** (cosmetic) | 26 tracked files contain `/home/user/` or `/root/` paths (25 in `tests/adversarial/`, 1 in `knowledge/meta-agent/`). No secrets. Not changed in this step. |
| 19 | Netlify-specific claims verified against Netlify's documentation | **OPEN** | Netlify docs could not be fetched from this session: `getaddrinfo ENOTFOUND docs.netlify.com`. Every Netlify-specific claim not backed by a measurement is labelled [U] in `netlify.toml` and `docs/17`. Action: owner or a session with the docs host allowed to re-check the [U] list in `docs/17` "Known limits". |
| 20 | Post-deploy checklist (curl per path, CSP console, worker, IndexedDB, sample, e2e against URL) | PASS (written) | `docs/17` "Post-deploy verification" sections A, B, C. Verified against a local origin: `bash knowledge/netlify-deploy/examples/03-post-deploy-check.sh http://127.0.0.1:8766` → `== 0 FAIL(s) ...` (1 WARN: compression, expected locally). |
| 21 | Rollback and cache-purge notes | PASS (written, UI labels [U]) | `docs/17` "Rollback", "Cache behaviour and purge". Netlify UI wording is [U]; the procedure follows `knowledge/netlify-deploy/docs/03`. |
| 22 | Docs and README consistent with the config | PASS | README deploy section: drag-and-drop removed; the post-deploy commands match `docs/17`. `knowledge/netlify-deploy/examples/03-post-deploy-check.sh` expected `'wasm-unsafe-eval'` in the page CSP, which contradicts D2; corrected to `script-src 'self'`. `knowledge/netlify-deploy/examples/01-netlify.toml` marked SUPERSEDED. |
| 23 | No deploy, no Netlify CLI, no Netlify site created | PASS | No `netlify` command was run. No deploy, link, init or site creation. The only Netlify contact was a read of the public documentation site (failed, item 19); see section 4. |
| 24 | Test and check tools leave no server processes running | PASS (with note) | Three orphaned `tools/serve.mjs --port 0` processes were found mid-session (PPID 1, started earlier in the session) and killed. Not reproduced: after each of `check-headers --fixture`, `check-assets` and `tests/e2e/e2e.mjs` the count was 0, and after a full `node tests/run.mjs --e2e` it was 0. `serve.mjs` exits on SIGTERM with and without an open keep-alive connection (tested). Cause of the earlier orphans not established. |

## 2. Evidence (commands and outputs)

**Header checks, local repository (`node tools/check-headers.mjs`)**
```
== Overlap audit (every repo file, emulator matcher) ==
rules: 12; paths audited: 529
PASS  no header is set by two rules for any audited path
PASS  overlap detector flags a deliberately bad config: cache-control set by "/*" and "/vendor/*"
...
== 56 PASS, 0 WARN, 0 FAIL ==        (exit 0)
```
Baseline before this step: `== 41 PASS, 1 WARN, 0 FAIL ==` (the WARN was the missing `opencv.wasm`).

**Header checks with a stand-in site (`--fixture`):** `== 109 PASS, 0 WARN, 0 FAIL ==` (exit 0).

**Asset crawl, local (`node tools/check-assets.mjs`)**
```
== 67 assets crawled: 67 PASS, 0 WARN, 0 FAIL, 2 UNRESOLVED dynamic reference(s) ==   (exit 0)
UNRESOLVED /vendor/opencv-4.12.0/opencv.js: fetch(wasmBinaryFile,{credentials:"same-origin"}) is dynamic; ...
UNRESOLVED /js/ui/actions.js: fetch(url) is dynamic; ...
```
The first UNRESOLVED is Emscripten's fallback for `wasmBinaryFile`. The SINGLE_FILE build embeds the Wasm and the browser test
passes with no `.wasm` file present (`Worker + OpenCV.js in Chromium` PASS). The second is `fetchBlob(url)`, whose targets are
listed by `samples/MANIFEST.json` and are crawled.

**Test suite with e2e (`node tests/run.mjs --e2e`, exit 0)**
```
PASS  unit (node --test tests/*.test.mjs)  (24.7 s)
PASS  IndexedDB + PNG labels in Chromium (tests/db.browser.mjs)  (0.8 s)
PASS  Worker + OpenCV.js in Chromium (tests/worker.browser.mjs)  (67.2 s)
PASS  end-to-end (tests/e2e/e2e.mjs)  (15.4 s)
4/4 test groups passed
```
The earlier baseline run before any change: also `4/4 test groups passed`.

**E2E against an origin (`BASE=http://127.0.0.1:8765 node tests/e2e/e2e.mjs`, exit 0):**
`external site (BASE): http://127.0.0.1:8765` then `18/18 scenarios passed; 0 CSP violations; 0 console/network problems`.

**Offline probe (Playwright Chromium, `context.setOffline(true)` after the worker reported `ready`):**
```
"beforeOffline": "ready",
"inSessionMarker": "in-memory-state-survives",
"inSessionStatusAfterOffline": "ready",
"reloadOffline": "FAILED: page.reload: net::ERR_INTERNET_DISCONNECTED",
"newTabOffline": "FAILED: page.goto: net::ERR_INTERNET_DISCONNECTED at http://127.0.0.1:33407/"
```

**Post-deploy script against the local origin (`bash knowledge/netlify-deploy/examples/03-post-deploy-check.sh http://127.0.0.1:8766`, exit 0):**
`== 0 FAIL(s)`; the only WARN is `opencv.js compressed (br/gzip): '<absent>'`, which is expected from the local emulator.

**Repository visibility (`gh api repos/powermath801722/CVFinalExam --jq ...`):** `{"default_branch":"main","private":false,"visibility":"public"}`.

**Secret and e-mail scan:** tracked files: no e-mail addresses; secret-shaped patterns only inside the base64 Wasm of
`vendor/opencv-4.12.0/opencv.js` (random fragments such as `AKIABBABAMQYSYA0H0`, not credentials). Full history: `git log --all -G`
for key patterns returns no commits (excluding `opencv.js`). Commit author addresses: 64 commits use the anthropic noreply
address; one commit uses a personal address (not reproduced here).

**Negative tests:** `check-assets --base` on a site missing `js/missing.js` → exit 6 with `FAIL /js/missing.js status 404`
and `FAIL /workers/vision.worker.js status 404`. `check-headers --base` on a site with a deliberately wrong config → exit 17.

## 3. Owner decisions and items before go-ahead

1. **Publish scope (accepted by this step):** all 364 tracked files are published (16.48 MB), including `tests/`, `tools/`,
   `knowledge/`, `.claude/`, `docs/` and `benchmarks/results/`. Reason: the repository is public on GitHub, `publish = "."`
   with no build is required, and exclusion would need a build step or unverified redirects. Confirm, or ask for exclusions.
2. **Personal e-mail in Git metadata:** one commit's author address is personal. It is already public with the repository.
   Options: leave as is, or rewrite history (destructive; needs your explicit decision).
3. **Stray `.pyc`:** remove from the index in a later commit (item 17).
4. **Absolute paths:** tidy `tests/adversarial/` in a later commit (item 18). Not a blocker.
5. **Netlify documentation re-check:** the [U] list in `docs/17` "Known limits" needs one check against the live Netlify docs
   (wildcard matching, MIME inference, ETag, compression, `.git/` serving, UI labels).
6. **Import compliance checklist (for the owner, before importing):**
   * Repository `powermath801722/CVFinalExam`, branch `main` (`docs/17` "Import steps").
   * Build command empty; publish directory `.`; no environment variables; no secrets.
   * Do not drag-and-drop the folder.
   * After deploy: run `docs/17` section A (`check-headers --base`, `check-assets --base`, `BASE=... e2e`), then section C in a browser.
   * Expect WARN only for compression (if Netlify does not compress) and for `/.git/HEAD` (if it is served).
7. **Instruction compliance (CLAUDE.md standing instructions):**
   * "Push every commit to both the session branch and `main`": `ff029d1` is on `origin/claude/gracious-ritchie-gqj8mp` and `origin/main`.
   * "Do not deploy to Netlify until everything is complete": not deployed; this report asks first.
   * "Commit per step": done for Step 10 (`ff029d1`). Step 11 changes are uncommitted at the time of writing (see section 6).

## 4. Netlify contact and uncommitted changes

* **Netlify:** no deployment, no CLI, no site, no link. One read-only attempt to fetch `https://docs.netlify.com/routing/headers/`
  and `https://docs.netlify.com/configure-builds/file-based-configuration/` failed with `ENOTFOUND` (the session cannot resolve
  that host). That is the only contact with a Netlify host, and it was a documentation read, not a deployment action.
* **GitHub (read-only):** `gh api repos/powermath801722/CVFinalExam` for visibility. `gh repo view` was refused for GraphQL
  and nothing else was changed on GitHub.
* **Step 10 changes:** all committed in `ff029d1` (README, docs/17, the two knowledge examples, netlify.toml, tests/e2e/e2e.mjs,
  tools/check-headers.mjs, tools/check-assets.mjs, this report). `tools/serve.mjs` was not changed (it already emulates the rules).

## 5. Next actions

1. Owner reviews sections 1 and 3. Harbor's agent definition names wasm-expert as the independent reviewer of this work;
   that review has not happened yet.
2. Step 10 is committed (`ff029d1`) and on both refs. Step 11 changes (section 6) are not yet committed; commit and push them only on the owner's instruction.
3. Only after the owner's explicit go-ahead: import the repository into Netlify as in `docs/17`, then run the post-deploy
   checks against the production URL and record the results in this file (items 12 and 19 become PASS or FAIL).

## 6. Step 11 results (after Forge's review N1-N7 and decision D19)

Changes: vendor folder moved to `vendor/opencv-4.12.0/` (D19, `git mv`); worker CSP `default-src 'none'; script-src 'self'
'wasm-unsafe-eval' 'unsafe-eval'; base-uri 'none'` (N1), exact-matched (N6); `img-src blob:` removed from the page CSP (N3);
SHA-256 pin check in `check-headers` and `check-assets` (N5). Generators re-run: `gen_agents.py` (one `.claude` line changed),
`gen_brains.py`, `gen_knowledge_index.py` (one line), `check_team.py`.

| Check | Verdict | Evidence |
|---|---|---|
| Header assertions, local | PASS | `node tools/check-headers.mjs` → `== 57 PASS, 0 WARN, 0 FAIL ==`, exit 0. Includes `PASS /vendor/opencv-4.12.0/opencv.js sha256 bd0c3e6448043de0... equals vendor/opencv-4.12.0/SHA256`, and `PASS /workers/vision.worker.js content-security-policy ... [exact worker CSP]`. |
| Header assertions, fixture | PASS | `node tools/check-headers.mjs --fixture` → `== 111 PASS, 0 WARN, 0 FAIL ==`, exit 0. |
| Asset crawl | PASS | `node tools/check-assets.mjs` → `== 67 assets crawled: 67 PASS, 0 WARN, 0 FAIL, 2 UNRESOLVED dynamic reference(s) ==`, exit 0. |
| Full suite with e2e | PASS | `node tests/run.mjs --e2e`: `# pass 138 / # fail 0`; worker `28 passed, 0 failed (Chromium 158.0.8127.36)`; `30/30 checks passed`; e2e `18/18 scenarios passed; 0 CSP violations; 0 console/network problems`; `4/4 test groups passed`, exit 0. |
| Worker CSP probe (N1) | PASS | `node tests/adversarial/probe-worker-csp.mjs` (exit 0; the script prints INFO rows, no pass/fail counter): D2 config `init ok 4.12.0, analyze ok count 18, qc ok, afterRestart ok, cspConsole []`; `serve.mjs worker CSP header :: default-src 'none'; script-src 'self' 'wasm-unsafe-eval' 'unsafe-eval'; base-uri 'none'`; real netlify.toml headers `i: ok 4.12.0, a: ok count 1, csp: []`. |
| Negative: corrupted vendor file | PASS (guard works) | Copy of the site with a byte appended to `opencv.js`, served: `FAIL /vendor/opencv-4.12.0/opencv.js sha256 01f67e02c48a62d3... DIFFERS from ...SHA256`; `check-assets` same FAIL; exit 1. |
| Negative: widened worker CSP | PASS (guard works) | Copy with `default-src 'self' https:`: `FAIL /workers/vision.worker.js content-security-policy ... [exact worker CSP (N1/N6, D2)]`. |
| N3 (no blob in img-src) | PASS | No `<img>`, `new Image` or `.src =` in `js/`, `workers/` or `index.html`. The only `createObjectURL` is `js/ui/dom.js` `download()` (`<a download>`). e2e `export then import round-trip verifies hashes` PASS. |
| Team roster | PASS | `python3 tools/check_team.py` → `TEAM CHECK PASS`, exit 0. |
| Path grep | PARTIAL | `grep -rn "vendor/opencv/" --include=* . \| grep -v handoff-log` → one match, `CLAUDE.md:10`, which is intentionally not edited (reported to the coordinator). `.git` contains no match in its files. |

Files changed for Step 11 (path rewrite, N1/N3/N5/N6, N7, D19): `netlify.toml`, `tools/check-headers.mjs`, `tools/check-assets.mjs`,
`workers/vision.worker.js`, `docs/17-netlify-deployment.md`, `docs/step-10-deployment-readiness.md`, `docs/decision-log.md` (D19 context
sentence reworded), `docs/test-plan.md` (paths and D19 row), `docs/reviews/forge-deploy-config.md` (paths only, findings unchanged),
`docs/audit-report.md`, `docs/13-opencvjs-reference.md`, `docs/00-research-overview.md`, `docs/performance-report.md`, `README.md`,
`benchmarks/bench.mjs`, `benchmarks/mem-peak.mjs`, `knowledge/_shared/load-opencv.cjs`, `knowledge/README.md`,
`knowledge/orchestrator/examples/03-decision-log-entry.md`, `knowledge/netlify-deploy/examples/02-header-server.mjs`,
`knowledge/netlify-deploy/examples/03-post-deploy-check.sh`, `knowledge/netlify-deploy/docs/02-caching-mime-csp.md`,
`knowledge/opencv-expert/docs/01-loading-and-readiness.md`, `tools/skills_content.py`, `tools/gen_knowledge_index.py`,
`tests/adversarial/wren/t8.mjs`, `.claude/skills/opencv-js/SKILL.md` (generated), and `vendor/opencv-4.12.0/` (moved).
Not changed: `CLAUDE.md` (restored to its original text; line 10 still names `vendor/opencv/opencv.js`, for the owner to decide).

Commit state: at the time of this section, Step 11 changes are in the shared working tree and partly included in other agents'
snapshot commits on the same branch (for example `85eef9a`, `dc9f539`). This report did not commit or push anything.
