# Playwright (library mode) for Chromium end-to-end tests
**Sources:** [D] Playwright — Installation/intro https://playwright.dev/docs/intro ; [D] Page API https://playwright.dev/docs/api/class-page ;
[D] BrowserType API (launch) https://playwright.dev/docs/api/class-browsertype ; [D] BrowserContext API https://playwright.dev/docs/api/class-browsercontext ;
[D] Library mode https://playwright.dev/docs/library ; [D] Evaluating JavaScript https://playwright.dev/docs/evaluating .

## Two ways to use Playwright ([D])
* **Playwright Test** (`@playwright/test`, `npx playwright test`) — runner with fixtures, `expect` auto-retrying assertions, reporters.
* **Library** (`playwright` package) — you launch browsers yourself and use any runner/asserts. This repo uses library mode from
  plain Node scripts (`tests/e2e/e2e.mjs`) because there is no npm install step: Playwright and Chromium are pre-installed globally.
  From ESM: `import { createRequire } from 'node:module'; const { chromium } = createRequire(import.meta.url)('playwright');`
  then `await chromium.launch()` (no options). **Do not** run `playwright install` here.

## Core API we rely on ([D] class-page / class-browsertype / class-browsercontext)
| Call | Use |
|---|---|
| `chromium.launch()` → `Browser`; `browser.newContext()` / `browser.newPage()` | A **new context** = fresh profile: empty IndexedDB, storage, cookies. One context per test → isolation. |
| `page.goto(url)` | Navigate; waits for the `load` event by default. Use `http://localhost:<port>` (module scripts, workers and IndexedDB need a real origin). |
| `page.evaluate(fn, arg)` | Run `fn` in the page; `arg` and the return value must be serialisable; returned Promises are awaited. |
| `page.waitForFunction(fn, arg)` | Poll until a page predicate is truthy — use for async UI (e.g. `<dialog>` `close` events, worker replies). |
| `page.locator(sel)`, `.click()`, `.fill()`, `page.keyboard.press('Escape')` | User-level interaction with auto-waiting for actionability. |
| `page.on('console' / 'pageerror')` | Collect console messages and uncaught exceptions; **fail the test on any `pageerror`**. |
| `page.emulateMedia({ colorScheme, reducedMotion })` | Test dark mode and reduced motion paths. |
| `page.setViewportSize({ width, height })` | Reflow checks at 320 CSS px (WCAG 1.4.10). |
| `page.screenshot({ path })` | Visual evidence for reports. |
| `context.tracing.start/stop` | Trace for debugging flaky failures. |

## Patterns ([R], from running examples in this repo)
* **Never sleep**; wait on a condition (`waitForFunction`, locator auto-wait). Found in practice: `<dialog>`'s `close` event is
  async — reading state right after `Escape` failed; waiting fixed it (`knowledge/ux-designer-apple-hig/examples/03-check-in-chromium.mjs`).
* Serve the app with `tools/serve.mjs` (emulates Netlify headers, so CSP problems show up in tests, not in production).
* Always `try { … } finally { await browser.close(); server.close(); }` so a failing assertion doesn't leave Chromium running.
* Report the Chromium version (`browser.version()`) with every result — read it **before** `close()`.
* Headless timing is not user timing: performance numbers from CI are relative comparisons, labelled with the environment.
