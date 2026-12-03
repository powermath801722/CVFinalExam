---
name: browser-performance
description: Memory budgets, size caps, main-thread responsiveness, benchmarking. Use when large images, slow jobs, memory warnings, benchmarks.
---

# browser-performance

**Shared by:** wasm-expert, ml-evaluation-expert, qa-engineer

## When to use
Large images, slow jobs, memory warnings, benchmarks.

## Procedure
Cap longest side (2048 interactive / 4096 full); downsample with INTER_AREA and record factor; measure per-stage timings; rAF heartbeat for responsiveness.

## Mathematical definitions
Peak ≈ 6.8 MiB + 5·W·H + ≤43.4·w·h bytes (W×H original, w×h analysis; measured sbrk high-water mark).

## Scientific considerations
—

## Implementation standards
Report median of 5 runs + environment.

## Common mistakes
Benchmarking first (cold) run only.

## Verification
benchmarks/bench.mjs output committed in performance report.

## Sources
docs/15; web.dev long tasks

## Examples
benchmarks/
