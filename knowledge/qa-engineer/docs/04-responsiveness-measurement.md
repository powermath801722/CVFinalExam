# Measuring main-thread responsiveness: rAF frame gaps and Long Tasks
**Sources:** [D] MDN `requestAnimationFrame` https://developer.mozilla.org/en-US/docs/Web/API/Window/requestAnimationFrame ; [D] MDN
`PerformanceLongTaskTiming` https://developer.mozilla.org/en-US/docs/Web/API/PerformanceLongTaskTiming ; [D] MDN `PerformanceObserver`
https://developer.mozilla.org/en-US/docs/Web/API/PerformanceObserver ; [D] web.dev Optimize long tasks https://web.dev/articles/optimize-long-tasks ;
[D] web.dev Interaction to Next Paint (INP) https://web.dev/articles/inp ; [D] Playwright Page API https://playwright.dev/docs/api/class-page .

## Concepts ([D])
* `requestAnimationFrame(cb)` calls `cb(timestamp)` before the next repaint, typically matching the display refresh (≈ 16.7 ms
  at 60 Hz). While the main thread runs JavaScript, no frame can be produced, so the **gap between consecutive rAF timestamps**
  approximates how long the page was visually frozen.
* A **long task** is any main-thread task ≥ 50 ms; `PerformanceObserver` with `type: 'longtask'` reports them (Chromium-based
  browsers; not universally supported — feature-detect).
* web.dev guidance: break up long tasks / move work off the main thread so input can be handled promptly; INP measures the latency
  of user interactions over the page's life (good ≤ 200 ms at the 75th percentile, per web.dev).

## Method used by Probe ([R])
1. Start a rAF loop recording `performance.now()`-based timestamps; let it settle (300 ms).
2. Trigger the workload (pipeline run, large import, chart render).
3. Keep sampling ≥ 300 ms after completion; compute max gap, median gap, count of gaps > 50 ms; collect Long Tasks.
4. Repeat in a fresh page per condition; ≥ 3 runs; report all runs, not the best one; record Chromium version and that it was headless.
5. Acceptance (proposal, to be agreed with Forge): during a pipeline run in the worker, **max rAF gap < 100 ms and no Long Task
   > 200 ms** on the reference fixture; Cancel button responds (state change visible) within 100 ms of the click.

## Demonstration (measured, `examples/01-worker-vs-main-responsiveness.mjs`, Chromium 158 headless, node v22.23.5, 2026-12-03)
| 1 s busy loop in… | max rAF gap | median gap | gaps > 50 ms | Long Tasks |
|---|---|---|---|---|
| Web Worker | 17 ms (3/3 runs) | 16.7 ms | 0 | none |
| Main thread | 983–1000 ms (3 runs) | 16.7 ms | 1 | one ≈ 1000 ms |
The median is identical — **averages hide freezes; always report the maximum gap.** Synthetic spin loop, headless container:
it demonstrates the mechanism, it is not an app benchmark.

## Pitfalls ([R])
* Background tabs throttle or pause rAF — measure in a visible/foreground page (Playwright's page is foreground).
* Headless Chromium still schedules rAF, but at its own cadence; compare conditions within one environment only.
* Posting very large messages (structured clone of a big ArrayBuffer without transfer) can itself create a main-thread long task
  — measure the *whole* round trip, not just the worker compute.
* GC pauses and Wasm compilation also cause gaps; warm up once (first run excluded and reported separately).
