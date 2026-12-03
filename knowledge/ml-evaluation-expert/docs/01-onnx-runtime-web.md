# ONNX Runtime Web — what it offers and what it would cost this app
**Sources:** [D] ORT Web overview https://onnxruntime.ai/docs/tutorials/web/ ; [D] env flags & session options https://onnxruntime.ai/docs/tutorials/web/env-flags-and-session-options.html ;
[D] large models https://onnxruntime.ai/docs/tutorials/web/large-models.html ; [D] deploying ORT Web https://onnxruntime.ai/docs/tutorials/web/deploy.html ;
[D] MDN SharedArrayBuffer (cross-origin isolation) https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/SharedArrayBuffer ;
[measured] knowledge/netlify-deploy example 02 `--browser` (CSP).

## Facts from the official overview [D]
* In-browser inference uses the `onnxruntime-web` package; motivations listed: lower latency for small models, privacy (data
  never leaves the device), offline use, lower serving cost. Server-side alternatives (`onnxruntime-node`) are **out of scope**
  for us (no backend).
* Execution providers: `wasm` (alias `cpu`) and `webnn` (CPU) for CPU; `webgl`, `webgpu`, `webnn` (GPU) for GPU.
  **All ONNX operators are supported by WASM; only a subset by WebGL, WebGPU and WebNN.** → CPU/Wasm is the only EP we can
  assume works for an arbitrary exported model.
* Models must be ONNX (or ORT format); conversion from PyTorch/TensorFlow is the usual path. Optimisation levers: ORT-format
  models (smaller binary, faster init, lower peak memory), custom ORT builds with only the needed operators, session options and EPs.

## Consequences for MicroScope Research Lab [R]
* **Where it would run:** inside the existing vision worker (or a second worker), never on the main thread.
* **Threads:** multi-threaded Wasm needs `SharedArrayBuffer`, which requires cross-origin isolation (COOP/COEP) [D MDN]. Our
  deployment deliberately sets no COOP/COEP (docs/17) → plan for **single-threaded** inference unless a decision-log entry changes that.
* **CSP:** ORT Web's Wasm needs `'wasm-unsafe-eval'`. Measured for OpenCV.js: Embind glue also needed `'unsafe-eval'` on the
  worker response; ORT Web's own requirement is **unverified here [U]** — test on a Deploy Preview before claiming it works.
* **Download:** ORT Web Wasm binaries are several MB (docs/21 §C estimates ~10 MB [U, not measured here]) on top of OpenCV.js
  (10.9 MB measured) and the model. All must be vendored (no CDN at runtime), cached `immutable`, licences copied.
* **Memory:** the model's weights + activations live in Wasm linear memory alongside OpenCV's heap. Wasm32 memory is capped
  at 4 GB and browsers may refuse far less; our budget is **< 1 GB peak** for the worker (checklist row 5). Tile large images.
* **Pre/post-processing** (normalisation, tiling, StarDist polygon NMS or Cellpose flow-following) is model-specific JavaScript
  we would have to write and validate; it is often the larger engineering cost than the inference call itself.

## Minimal API shape (for orientation; not executed in this repo)
```js
// in a worker, after importScripts('../vendor/onnxruntime-web/ort.wasm.min.js')  — path hypothetical
const session = await ort.InferenceSession.create(modelArrayBuffer, { executionProviders: ['wasm'] });
const input = new ort.Tensor('float32', data, [1, 1, H, W]);
const out = await session.run({ [session.inputNames[0]]: input });
```
Label: **[D]-shaped but untested here** — no ORT Web build is vendored in this repository.
