# Memory profiling, cancellation and recovery
**Sources:** [D] Chrome DevTools Memory https://developer.chrome.com/docs/devtools/memory ; [D] MDN `performance.measureUserAgentSpecificMemory` (cross-origin-isolated only) ;
[measured] heap probe of vendored opencv.js.
* Practical metric: `cv.HEAPU8.length` from inside the worker after each job. Growth after warm-up → leak.
* Chrome Task Manager (Shift+Esc) shows per-worker memory; DevTools → Memory → select the worker's JS context.
* Recovery recipe: reject pending, `terminate()`, new Worker, `init`, emit `recovered`. Watchdog default 60 s.
