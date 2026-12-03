# 14 — WebAssembly architecture and Web Workers

**Sources [D]:** https://webassembly.org/ ; MDN WebAssembly https://developer.mozilla.org/en-US/docs/WebAssembly ;
MDN `WebAssembly.instantiateStreaming` https://developer.mozilla.org/en-US/docs/WebAssembly/Reference/JavaScript_interface/instantiateStreaming_static ;
MDN `WebAssembly.Memory` https://developer.mozilla.org/en-US/docs/WebAssembly/Reference/JavaScript_interface/Memory ;
MDN Web Workers https://developer.mozilla.org/en-US/docs/Web/API/Web_Workers_API ; MDN Transferable objects
https://developer.mozilla.org/en-US/docs/Web/API/Web_Workers_API/Transferable_objects . **[E]** Haas et al. 2017 (PLDI); Jangda et al. 2019 (USENIX ATC).

## 1. What WebAssembly is
A compact, typed, stack-machine binary format, validated before execution, compiled by the browser to machine code
and run in the same sandbox as JS (Haas 2017). Emscripten compiles OpenCV's C++ to Wasm + JS glue.

## 2. Performance: realistic expectations [E]
Jangda et al. (2019) measured SPEC CPU benchmarks compiled to Wasm running on average ~1.45× (Firefox) to ~1.55× (Chrome)
slower than native — "near-native", not native. Our build is additionally **single-threaded** and (as far as the build
string shows) not using Wasm SIMD flags, so large images cost real time; this is why work runs in a worker and why
images are size-capped. Measured numbers in `docs/performance-report.md`.

## 3. Linear memory
One resizable `ArrayBuffer` (`WebAssembly.Memory`), grown in 64 KiB pages; **never shrinks**. JS GC does not see
C++ objects inside it → `cv.Mat.delete()` is manual freeing. Growth detaches old views (`HEAPU8` must be re-read).
Measured in our build: initial 128 MB, growth up to ~1 GB then OOM.

## 4. Loading
* Separate `.wasm`: `WebAssembly.instantiateStreaming(fetch(url))` compiles while downloading; **requires the server to send
  `Content-Type: application/wasm`**.
* SINGLE_FILE (our build): Wasm is base64 inside the JS — no MIME requirement, but ~33% larger before compression and decoded
  at startup. Trade-off accepted for deployment simplicity; documented in 17.

## 5. Worker architecture (implemented in `scanner.worker.js` → `workers/vision.worker.js`)
```
main ──{id,type:'init'}──────────────► worker: importScripts(opencv.js), await ready → {type:'ready', build}
main ──{id,type:'analyze',bitmap,config} [bitmap transferred] ─► worker: OffscreenCanvas → ImageData → pipeline
worker ──{id,type:'progress',stage,pct}──► main  (after each stage)
worker ──{id,type:'result',labels,overlay,measurements,qc,timings,heap} [buffers transferred]──► main
worker ──{id,type:'error',message,stage}──► main   (every request gets exactly one result OR error)
```
* **Transferables:** `ImageBitmap`, `ArrayBuffer` move ownership with zero copy.
* **OffscreenCanvas** in the worker converts ImageBitmap → ImageData (`getContext('2d').drawImage`).
* **Cancellation:** Wasm calls are synchronous and cannot be interrupted mid-call. Cancellation therefore =
  (a) cooperative check between stages via a `SharedArrayBuffer`-free method: the worker yields with `await 0`
  between stages and checks a cancelled-id set — messages are only processed between stages, so (b) **hard cancel =
  `worker.terminate()` + restart** (re-starting OpenCV takes a machine-dependent time, not benchmarked in this release). The app uses (b) for the Cancel button and for the
  watchdog timeout (default 60 s).
* **Recovery:** on `error` event, timeout or `messageerror`, the client rejects all pending promises, terminates,
  re-spawns, re-initialises, and reports "Recovered".
* **Memory telemetry:** worker reports `cv.HEAPU8.buffer.byteLength` after every job; UI shows heap and warns > 768 MB.

## 6. Threads
Wasm threads need `SharedArrayBuffer`, which needs cross-origin isolation (COOP `same-origin` + COEP `require-corp`).
Our build is non-threaded → **not required**. A threaded build is listed as future work (25).

## 7. Concurrency
`navigator.hardwareConcurrency` workers could process images in parallel, but each holds its own ~128 MB+ heap and
~11 MB parse. The app uses **one** worker by default (batch mode processes sequentially); a pool of 2 is optional.
