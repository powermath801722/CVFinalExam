# Node.js built-in test runner (node:test) and assertions
**Sources:** [D] Node.js Test runner https://nodejs.org/api/test.html ; [D] Node.js Assert https://nodejs.org/api/assert.html ;
[D] Node.js CLI `--test` options https://nodejs.org/api/cli.html .

## Essentials ([D])
* `import { test, describe, it, before, after, beforeEach, afterEach, mock } from 'node:test'` — no dependency to install.
* Run: `node --test` (discovers test files such as `**/*.test.{js,mjs,cjs}`, `**/*-test.*`, `**/*_test.*`, files in `test/`
  directories) when run with no arguments, or `node --test path/to/file.test.mjs` / a quoted glob `node --test "tests/**/*.test.mjs"`.
  **Measured (node v22.23.5):** passing a directory (`node --test tests/`) fails with "Cannot find module" — use a glob.
  A plain `node file.mjs` also runs the `test()` calls in that file.
* A test fails if its function throws or its returned Promise rejects. Async tests: `async () => { … }`.
* `describe`/`it` are aliases for suite/test structure; `it.skip`, `it.todo`, `{ only: true }` + `--test-only`,
  `--test-name-pattern="regex"` for filtering.
* Hooks: `before`/`after` (once per suite), `beforeEach`/`afterEach`.
* `mock.fn()` spies (`.mock.calls`, `.mock.callCount()`), `mock.method(obj, 'name')`, `mock.timers.enable({ apis: ['setTimeout'] })`
  + `mock.timers.tick(ms)` for deterministic timer tests (e.g. watchdog). `mock.restoreAll()` between tests.
* Reporters: `--test-reporter=spec|tap|dot|junit`, `--test-reporter-destination=file`. Coverage: `--experimental-test-coverage`.
* Use `node:assert/strict` (`assert.equal` = `===`, `deepEqual` = deepStrictEqual). For floats compare with a tolerance:
  `assert.ok(Math.abs(a - b) < tol)` — never `equal` on computed floating-point values.

## How tests are organised here ([R])
* `node tests/run.mjs` is the single entry point (CLAUDE.md); suites: vision, morphometry, validation, stats, reproducibility, leaks.
* Unit tests cover **pure** functions (pipeline, statistics, validation metrics) in Node — fast, deterministic, no browser.
* Every test with numbers documents where the expected value comes from: analytic (circle circularity = 1), hand calculation,
  or a published reference value — never "whatever the code returned last time" without review.
* Fixtures are synthetic and labelled (seeded generators); real images only with licence/provenance (dataset-provenance skill).
* Every fixed bug gets a regression test named with its bug id.
* Template: `examples/02-node-test-template.test.mjs`.
