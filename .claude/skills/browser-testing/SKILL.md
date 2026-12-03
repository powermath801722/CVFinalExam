---
name: browser-testing
description: Node unit tests, Playwright in Chromium, fixtures, leak and responsiveness tests. Use when writing or running tests.
---

# browser-testing

**Shared by:** orchestrator, qa-engineer

## When to use
Writing or running tests.

## Procedure
Node: `node tests/run.mjs` (vision, morphometry, validation, stats). Browser: `node tests/e2e/e2e.mjs` (Playwright Chromium, local server with Netlify headers). Record output in docs/test-results.md.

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
