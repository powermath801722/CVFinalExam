---
name: webassembly
description: Linear memory, instantiation, SINGLE_FILE builds, OOM behaviour, threads/COOP-COEP. Use when loading, memory, performance and threading questions about Wasm.
---

# webassembly

**Shared by:** wasm-expert

## When to use
Loading, memory, performance and threading questions about Wasm.

## Procedure
Know the build: SINGLE_FILE, no pthreads, heap 128 MB → ~1 GB max (measured). Report heap after jobs. Never assume memory shrinks.

## Mathematical definitions
Measured peak ≈ 6.8 MiB + 5·W·H + ≤43.4·w·h bytes (≤63.4 with gaussianDivide); heap max 1024 MiB (docs/performance-report.md, D15 amendment 2).

## Scientific considerations
—

## Implementation standards
Separate .wasm files need `application/wasm` for streaming compile.

## Common mistakes
Reading stale HEAP views after growth; expecting GC to free Mats.

## Verification
Heap stable after 20 repeated jobs.

## Sources
https://webassembly.org ; MDN WebAssembly; Haas 2017; Jangda 2019

## Examples
knowledge/wasm-expert/examples/
