# Web Workers, transferables, OffscreenCanvas
**Sources:** [D] MDN Web Workers API https://developer.mozilla.org/en-US/docs/Web/API/Web_Workers_API ; Using Web Workers
https://developer.mozilla.org/en-US/docs/Web/API/Web_Workers_API/Using_web_workers ; Transferable objects
https://developer.mozilla.org/en-US/docs/Web/API/Web_Workers_API/Transferable_objects ; OffscreenCanvas https://developer.mozilla.org/en-US/docs/Web/API/OffscreenCanvas ;
ImageBitmap https://developer.mozilla.org/en-US/docs/Web/API/ImageBitmap ; `Worker.terminate()` https://developer.mozilla.org/en-US/docs/Web/API/Worker/terminate .
* `postMessage(msg, [transferables])` moves ArrayBuffer/ImageBitmap ownership (sender's buffer becomes length 0) — zero copy.
* `terminate()` kills the worker immediately, including a long synchronous Wasm call — the only way to interrupt one.
* OffscreenCanvas('2d') in workers: `ctx.drawImage(bitmap,0,0); ctx.getImageData(...)`.
* Error channels: `error` event (uncaught), `messageerror` (deserialisation). Pending promises must be rejected on both.
