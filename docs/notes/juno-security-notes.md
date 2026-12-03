# UI security notes for Juno (from Probe review, handoff row 30)

- Project/image names and descriptions are unbounded arbitrary strings (tested: 50 MB, U+202E RTL override, NUL, lone surrogates, `<script>`). Render with `textContent` only, truncate visually, use `dir="auto"` or `<bdi>`.
- Sanitise download filenames derived from project names.
- Imported image blobs may carry `type: text/html`: never navigate to / `window.open` an object URL of a stored blob; decode only via `createImageBitmap` or `<img>`.
- Treat loaded records as untrusted: copy with spread or `structuredClone`, never `Object.assign` or naive deep-merge (own `__proto__` keys hazard, N4).
- Surface named errors to the user: export too large (N1) and unsupported mask format (B1).

## Persistence API changes (Ledger, handoff row 41)
1. `saveAnalysis` requires `config` (plain object); `configHash` is always derived. Pass `outputHash = sha256Hex(result.labels)` — the same Int32 array (analysis resolution) that is encoded in the labels PNG; mismatch → `IntegrityError`.
2. Reference masks must be PNG (8/16-bit grey, palette, RGB(A) with A=255). JPEG/TIFF/BMP and partial alpha are rejected → tell the user "convert to PNG (lossless)".
3. Named errors to surface: `ExportTooLargeError` (≈ 300 MB originals+labels limit), `ImportTooLargeError`, `ImportError`, `IntegrityError` (offer "Verify archive"), `UnsupportedPngError`, `InvalidPngError`, `NotFoundError`.
4. `exportProject` may refuse (IntegrityError) — point the user to Archive → Verify.
5. All id arguments must be non-empty strings (TypeError otherwise); names trimmed and non-empty; `umPerPixel`/`na` finite > 0 or null.
