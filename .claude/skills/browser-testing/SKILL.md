---
name: browser-testing
description: Node unit tests, Playwright in Chromium, fixtures, leak and responsiveness tests. Use when writing or running tests.
---

# browser-testing

**Shared by:** orchestrator, qa-engineer

## When to use
Writing or running tests.

## Procedure
Everything: `node tests/run.mjs` (unit `tests/*.test.mjs`, IndexedDB and worker in Chromium); add `--e2e` for `tests/e2e/e2e.mjs` (Playwright Chromium, local server with Netlify headers). Record the command and output in the hand-off or report (docs/test-results.md does not exist).

## Mathematical definitions
—

## Scientific considerations
Synthetic fixtures are labelled.

## Implementation standards
Each failing test → root cause, owner, fix, retest.

## Common mistakes
Claiming pass without output; flaky timing assertions.

## Verification
CI-like single command exits 0.

## Sources
https://playwright.dev/docs/intro

## Examples
tests/
