---
name: web-workers
description: Worker RPC protocol, transferables, OffscreenCanvas, watchdog, cancel, restart. Use when running OpenCV off the main thread.
---

# web-workers

**Shared by:** wasm-expert

## When to use
Running OpenCV off the main thread.

## Procedure
Promise RPC with request ids; every request → exactly one result|error; progress messages; transfer ImageBitmap/ArrayBuffers; watchdog → terminate + respawn; cancel = terminate.

## Mathematical definitions
—

## Scientific considerations
—

## Implementation standards
`js/worker-client.js` is the only code that touches the Worker object.

## Common mistakes
Lost promises after a crash; copying large buffers instead of transferring.

## Verification
E2E: cancel mid-job → state 'Cancelled', next job succeeds.

## Sources
MDN Web Workers; MDN Transferable objects

## Examples
knowledge/wasm-expert/examples/
