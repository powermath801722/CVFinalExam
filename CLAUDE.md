# CLAUDE.md — MicroScope Research Lab

## Objective
A browser-only computational-microscopy and quantitative cellular image-analysis **research workbench**: import microscopy
images, preprocess, segment and separate cells/nuclei, measure morphology, assess image quality, compare methods, validate
against reference masks, run replicate-aware statistics, and preserve reproducible analyses. Research/education only — **not**
a diagnostic tool; never claim biological or clinical conclusions from image-derived numbers.

## Architecture (invariants)
* **OpenCV.js** (`vendor/opencv-4.12.0/opencv.js`, OpenCV 4.12.0, Wasm embedded, single-threaded) runs **only in the Web Worker**
  (`workers/vision.worker.js`). Shared pure pipeline: `js/vision/pipeline.js` (also used by Node tests/benchmarks).
* **WebAssembly + Worker**: one persistent worker, promise RPC (`js/worker-client.js`), watchdog, cancel = terminate+respawn.
* **IndexedDB** (`js/db.js`, database `microscope-lab`): versioned schema with migrations; originals immutable + SHA-256.
* **Netlify**: static files, `publish = "."`, no build, no env vars, no backend, no API keys, no remote processing.

## Scientific limitations (must stay visible in app + docs)
8-bit analysis only; synthetic validation in the bundle; pixel units unless the user supplies calibration; morphology ≠ biology;
statistics exclude segmentation uncertainty; IndexedDB is evictable — export.

## Agent organisation
16 project subagents in `.claude/agents/`, 24 shared skills in `.claude/skills/`, knowledge in `knowledge/<agent>/`.
See `docs/expert-roster.md`, `docs/responsibility-matrix.md`, `docs/team-protocol.md`, `docs/agent-brains.md`.

* **The user talks only to the orchestrator (Atlas)**: `@agent-orchestrator <request>`.
* **The orchestrator runs experts in parallel**: every expert whose inputs are ready is launched in the same turn; it waits only on
  real dependencies.
* **Agents hand work to each other through the orchestrator**, which logs each hand-off in `docs/handoff-log.md`.
* **Peer review**: each deliverable is reviewed independently (and in parallel) by the reviewers in the responsibility matrix.
* Note: agents defined in a session are loaded by Claude Code at the start of the next session.

## Coding standards
ES modules, no framework, no build step, relative paths. No `innerHTML` with user data. Every `cv.Mat`/`MatVector`/`CLAHE` deleted
in `finally`. Pure, testable functions for vision, statistics and validation.

## Testing requirements
`node tests/run.mjs` (unit: vision, morphometry, validation, stats, reproducibility, leaks) and `node tests/e2e/e2e.mjs`
(Playwright Chromium against `tools/serve.mjs`, which emulates Netlify headers). Never report a pass without output.

## Citation requirements
Use `docs/19-literature-review.md` / `knowledge/SOURCES.md`; label claims [E]/[D]/[R]/[H]/[U]; never fabricate DOIs, results or
benchmarks; label synthetic data.

## Data privacy
All data stays in the browser. No analytics or third-party requests. Export packages may contain metadata — warn users.

## Deployment
`netlify.toml` sets headers (vendor caching, CSP with `'wasm-unsafe-eval'`, nosniff). Verify with the checklist in `docs/17`.

## Git
Work on the session's feature branch; the final submission must be merged to `main`. Commit per step with clear messages.

## User instructions on deployment (standing)
* Push every commit to both the session branch and `main`.
* **Do not deploy to Netlify until everything is complete.** Then first ask the user whether anything needs to be addressed and offer an
  instruction-by-instruction compliance checklist before they import the repo into Netlify.

## User instructions on requirements (standing)
* The work must satisfy **both** the owner's initial upgraded prompt (MicroScope Research Lab, Steps 1 and 4–13) **and** the CAI 2840
  masterclass slides "The Browser Is the Computer" (`docs/notes/masterclass-slides.md`). Partial alignment with the slides does not count.
