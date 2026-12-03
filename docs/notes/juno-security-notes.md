# UI security notes for Juno (from Probe review, handoff row 30)

- Project/image names and descriptions are unbounded arbitrary strings (tested: 50 MB, U+202E RTL override, NUL, lone surrogates, `<script>`). Render with `textContent` only, truncate visually, use `dir="auto"` or `<bdi>`.
- Sanitise download filenames derived from project names.
- Imported image blobs may carry `type: text/html`: never navigate to / `window.open` an object URL of a stored blob; decode only via `createImageBitmap` or `<img>`.
- Treat loaded records as untrusted: copy with spread or `structuredClone`, never `Object.assign` or naive deep-merge (own `__proto__` keys hazard, N4).
- Surface named errors to the user: export too large (N1) and unsupported mask format (B1).
