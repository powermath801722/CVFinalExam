# 24 — Risk register and failure analysis (browser-only architecture)

| # | Risk / failure | Likelihood | Impact | Detection | Mitigation | Owner |
|---|---|---|---|---|---|---|
| R1 | opencv.js fails to download/parse | M | H | worker init timeout 45 s, `error` event | retry button, explicit error state, Console hint | Wasm expert |
| R2 | Wasm OOM on large image | M | H | numeric exception / abort | size cap, downsampling, heap telemetry, worker restart | Wasm + Perf |
| R3 | Mat leak → heap growth | M | M | heap after repeated jobs | `track()` scopes, leak test in CI | OpenCV + Wasm |
| R4 | Worker hangs (long synchronous Wasm call) | M | M | watchdog | terminate + respawn; cancel button | Wasm |
| R5 | Blocked DB upgrade (other tab) | M | M | `blocked` event | `onversionchange` close + banner | IndexedDB |
| R6 | Quota exceeded | L | H | `QuotaExceededError` | storage meter, warnings, export | IndexedDB |
| R7 | Eviction of best-effort storage | L | H | data missing | `persist()`, export reminders | IndexedDB |
| R8 | Corrupted / partial records | L | M | hash verify, schema check | atomic transactions, verify-archive tool | IndexedDB |
| R9 | Stale cached app after deploy | M | M | version mismatch banner | `must-revalidate` on app files, version check | Deploy |
| R10 | Misleading µm values (wrong calibration) | M | H | n/a (user input) | px default, calibration source required, flag | Morphometry |
| R11 | Pseudoreplication in statistics | H | H | replicate ids missing | replicate-level stats by default; warnings | Statistics |
| R12 | Over-trust in segmentation counts | H | H | — | validation lab, wording, limitations page | Validation |
| R13 | Unsupported formats (TIFF) | H | L | decode failure | explicit message listing supported types | Frontend |
| R14 | CSP blocks Wasm compile | M | H | Console CSP error | worker-scoped CSP with `'wasm-unsafe-eval' 'unsafe-eval'` (measured: Embind needs `new Function`); page CSP stays strict; tested in Chromium | Deploy |
| R15 | Malicious import package | L | M | schema/hash validation | strict validation, no HTML injection (textContent only) | IndexedDB + Frontend |
| R16 | JPEG artifacts bias measurements | M | M | format shown | warning on JPEG import | Microscopy |
