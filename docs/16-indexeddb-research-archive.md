# 16 — IndexedDB and research data management

**Sources [D]:** MDN IndexedDB API https://developer.mozilla.org/en-US/docs/Web/API/IndexedDB_API ; Using IndexedDB
https://developer.mozilla.org/en-US/docs/Web/API/IndexedDB_API/Using_IndexedDB ; `IDBOpenDBRequest: blocked`
https://developer.mozilla.org/en-US/docs/Web/API/IDBOpenDBRequest/blocked_event ; Storage quotas and eviction
https://developer.mozilla.org/en-US/docs/Web/API/Storage_API/Storage_quotas_and_eviction_criteria ; `StorageManager.persist()`
https://developer.mozilla.org/en-US/docs/Web/API/StorageManager/persist ; Chrome DevTools IndexedDB
https://developer.chrome.com/docs/devtools/storage/indexeddb .

## Schema (database `microscope-lab`)
| Version | Store (keyPath) | Indexes | Contents |
|---|---|---|---|
| 1 | `projects` (id) | `byCreated` | name, description, created |
| 1 | `images` (id) | `byProject`, `byGroup`, `bySha` | metadata, original Blob (immutable), sha256, width, height |
| 1 | `analyses` (id) | `byImage`, `byConfigHash`, `byCreated` | config, configHash, labels PNG Blob, measurements, qc, versions, outputHash |
| 1 | `settings` (key) | — | preferences |
| 2 | `annotations` (id) | `byImage` | reference mask Blob, source (manual/import), annotator, history |
| 2 | `validations` (id) | `byImage`, `byAnalysis` | metrics |
| 2 | `history` (++auto) | `byTs` | append-only audit trail |
| 3 | `history` | adds `byProject` | export reads only this project's audit entries |
| 4 | `experiments` (id) | `byCreatedAt`, `byImage`, `byProject` | Edge Lab (slide 8, D23): imageBlob, edgesBlob (PNG), both SHA-256, thresholds, edgeFraction, timings, createdAt (ISO), pipelineVersion, opencv |

Migrations are **incremental** in `onupgradeneeded` (`if (oldVersion < 1) …; if (oldVersion < 2) …; if (oldVersion < 3) …; if (oldVersion < 4) …`), so v0, v1, v2 and v3 databases
upgrade to v4 without data loss (tested with hand-built v1, v2 and v3 fixtures that are created without `db.js`; the v4 step only creates the `experiments` store and its three indexes).

## Transactions
* All writes for one analysis (analysis record + history entry) in **one** `readwrite` transaction on both stores —
  atomic: either both commit or neither. The same holds for one experiment (`images` read + `experiments` add + `history` add).
* Never `await` non-IDB promises inside a transaction (it auto-commits when the event loop idles) — Blobs/hashes are
  prepared **before** opening the transaction.
* `tx.oncomplete` resolves, `tx.onerror/onabort` rejects (incl. `QuotaExceededError`).

## Blocked upgrades
When another tab holds an older version open, the new open fires **`blocked`**. Mitigation: every connection sets
`db.onversionchange = () => { db.close(); notify('A newer version opened in another tab — reload'); }`; the opener
shows the banner titled "Database update waiting" with the body "Another tab of this app is keeping an older version of the database open. Close other tabs of the app; this page continues as soon as they are closed." (`js/app.js`) when `blocked` fires.

## Quotas and persistence
Chrome allows an origin up to ~60% of total disk (best-effort, evictable under pressure). `navigator.storage.estimate()`
shows usage/quota; `navigator.storage.persist()` requests persistent mode (Chrome grants heuristically). The app shows usage,
requests persistence on first save, and warns at 80% of quota. **IndexedDB is not an archive** — export packages regularly.

## Integrity
SHA-256 of each original (`crypto.subtle.digest`) stored and re-verified on export, import and on demand ("Verify archive"). Each experiment stores two hashes (`imageSha256`, `edgesSha256`), both re-verified in the same three places.
Analyses are additionally checked for `configHash` (re-derived from `config`) and, where labels are stored, `outputHash`
(re-derived from the decoded label array); see "Import verification" below.

## Backup / restore / reset
Export: JSON package (12). Import: validate schema version + hashes, then write in one transaction per project.
Reset: close connections → `indexedDB.deleteDatabase('microscope-lab')` → handle `blocked` → reload. The UI offers
"Export first" before reset and requires typing `RESET`.

## As implemented (Step 9, Ledger)
* v2 adds `byProject` indexes on `analyses`, `annotations`, `validations`; v1 analysis records get `projectId` back-filled from their image.
* `history`: keyPath `seq` (autoIncrement), index `byTs`. v2 migration lifts legacy top-level `group` into `metadata.group` and marks `migratedFrom: 1`.
* `outputHash` = SHA-256 of the raw Int32 label array (encoder-independent); `labelsSha256` = hash of the stored PNG Blob.
* v3 adds `history.byProject` (incremental migration; existing entries already carry `projectId`, so the new index covers them). `exportProject` uses it instead of scanning the whole audit trail.
* `configHash` is **always derived** by `saveAnalysis` (`sha256(canonicalJSON(config))`); a caller-supplied value is ignored. `config` is required (plain object). If `labelsBlob` and `outputHash` are both supplied, `outputHash` must equal the SHA-256 of the decoded Int32 label array (`IntegrityError` otherwise), so every saved analysis survives export → import.
* Write validation (names non-empty after trim and stored trimmed, positive-integer width/height, `umPerPixel`/`na` finite > 0 or null, `setSetting(key, undefined)` deletes, by-parent lists throw `TypeError` on a falsy or present-but-empty id) — see docs/architecture.md §4.

## Experiments (v4, Edge Lab) — as implemented
* `saveExperiment` validates before opening the transaction (Blob types, PNG signature of `edgesBlob`, the five threshold keys and ranges, `edgeFraction` 0–1, `timings`), computes both SHA-256 values, then writes history + experiment in one transaction; `projectId`, `id`, `createdAt` and the hashes are always assigned here. `createdAt` is made strictly increasing within a page, so two saves in the same millisecond still sort deterministically.
* `listExperiments({projectId}|{imageId})` walks `byCreatedAt` with a `prev` cursor (newest first) and filters; `deleteImage` and `deleteProject` delete the experiments of the image/project in their transaction.
* Export writes `experiments[]` with `image`/`edges` base64 blobs (package `schemaVersion` 4). Import accepts `schemaVersion` 1–4, rejects experiments in a package older than 4, re-hashes both blobs, requires `edges` to be a PNG, assigns new ids with a per-kind map and remaps imported history entries.
* D26: `imageBlob` is a PNG **preview** of the processed input (longer side ≤ 512 px, ≤ 2 MB), hashed as `imagePreviewSha256`; `imageSha256` is the archived original's SHA-256 (taken from `images`, verified on save, export, import and `verifyArchive`). An experiment therefore adds only its edge PNG + preview (regression test N16: 5 experiments on a 4 MB original added ≈ 11 KB to the package and ≈ 12 KB to `storage.estimate()`; synthetic data, Chromium). Legacy v4 records with a full copy in `imageBlob` still verify/export/import. `scale`/`maxSide`/`inputWidth`/`inputHeight` are optional; when all are present `scale` must match `max(w,h)/min(maxSide,max(w,h))` within 2 %.
* `listExperiments` with a filter reads the `byImage`/`byProject` index (cost ∝ result); the export-too-large message names experiments when they are ≥ 20 % of the blob bytes.
* **Storage meter caveat (S3):** after deleting experiments, images or projects, `navigator.storage.estimate()` may stay high for a while — Chromium removes blob files lazily [H; Forge's review measured usage still ~26.7 MB above baseline right after a cascade delete; timing U]. A meter that does not drop at once is not a failed delete.
* Edge maps are clues about intensity gradients, not biological structure; stored thresholds are what makes a saved edge map reproducible.
* Backup caveat unchanged: "Refresh survives ≠ permanent backup" — IndexedDB is evictable; use the export.

## Import verification (what `importProject` checks)

- Analysis `count`: null or a non-negative safe integer (same rule as `saveAnalysis`).
- Validation `metrics`: plain object with known keys only (`METRIC_NUMBER_KEYS` from js/db.js — the `evaluate()` output); numeric keys finite or null, `empty` ∈ both|pred|ref|none, `matched` = array of {p, r, iou}. A new metric in js/validation.js must also be added to `METRIC_NUMBER_KEYS`.
In order, before anything is written (one transaction at the end; any failure = nothing written; errors are `ImportError`, messages start with `import:`):
1. Size: Blob/text above `LIMITS.maxPackageBytes` → `ImportTooLargeError`. JSON parse; own `__proto__`/`constructor`/`prototype` keys are removed recursively (count stored in the import history entry as `strippedKeys`).
2. Format `msrl`, `schemaVersion` 1..4, project is an object with a non-empty string name, `images` array; record counts ≤ `LIMITS.maxRecords` (history ≤ `LIMITS.maxHistory`); every non-blob string ≤ `LIMITS.maxStringChars`; nesting ≤ `LIMITS.maxDepth`.
3. Every record is an object with a unique string id **per entity kind**; references are resolved with per-kind maps (a validation's `analysisId` must be an analysis, `annotationId` an annotation, both of the validation's image); metadata is a plain object; width/height positive integers; calibration values valid; annotations carry labels.
4. SHA-256 of **every original**, **every labels blob** and **both blobs of every experiment** (`edges` must also be a PNG; thresholds, `edgeFraction`, `timings`, `createdAt` re-validated); for **every analysis** `configHash` re-derived from `config` (an analysis without a `config` object, or with a missing/different `configHash`, is rejected); `outputHash`, where labels are present, re-derived from the decoded label array and compared.
5. New ids are assigned, history entries are flagged `imported` and remapped per entity kind. Original `image/*` types are kept; any other declared type becomes `application/octet-stream`.
`exportProject` applies the same integrity checks before writing, so this app never produces a package it would refuse; if stored data fails a check (e.g. a legacy record), export throws `IntegrityError` naming the record and `verifyArchive()` lists the same problems.

## Package size limit
A package is one JSON string (base64 is 4/3 of the bytes). V8 caps strings at about 536 M characters, so `LIMITS.maxPackageBytes` is **400 MiB** of package text, i.e. about **300 MB of originals + label PNGs** per project. `exportProject` computes the estimate (base64 length + the JSON of every record) *before* encoding anything and throws `ExportTooLargeError { estimatedBytes, limitBytes, blobBytes }` — nothing is written or logged. `importProject` refuses larger input with `ImportTooLargeError`. Workaround: split the data over several projects and export each. Larger projects stay safe in IndexedDB; the limit only concerns `.msrl.json` export/import. (Chromium measured 2026-12 with the probe: a 500 MB export previously failed with `RangeError: Invalid string length`.)

## PNG label import
`pngBlobToLabels` parses the PNG itself (IHDR → chunks with CRC check → `DecompressionStream('deflate')` → unfilter, incl. Adam7) instead of using `createImageBitmap`/canvas, because those silently convert 16-bit to 8-bit, expand palettes and premultiply alpha. Mapping: grey 8/16-bit → value as id (up to 65535; Cellpose/StarDist/Fiji 16-bit exports work); grey 1/2/4-bit → scaled to 8-bit as the PNG spec defines (0/1 → 0/255); **indexed → the palette index** (palette colours ignored); RGB/RGBA 8-bit → grey mask when R=G=B everywhere, else the 24-bit encoding (R + 256·G + 65536·B); alpha 0 = background. Rejected with a named error: RGBA / grey+alpha with alpha 1–254 and 16-bit RGB/RGBA (`UnsupportedPngError`), corrupt/truncated/non-PNG data, decompression bombs, > 2^27 pixels (`InvalidPngError` / `UnsupportedPngError`). `tRNS` and colour-management chunks are ignored (the stored sample is the id). Our own 24-bit RGBA, A=255 encoding round-trips bit-exactly. JPEG/TIFF/BMP reference masks are not accepted (convert to PNG first).

## Verification status (2026-12, Chromium 158 / Node 22 only; Firefox and Safari untested)
* `node tests/db.browser.mjs` → 36 passed, 0 failed (incl. v1→v4, v2→v4 and v3→v4 migrations from hand-built fixtures, experiments save/list order, rollback, export/import round trip and tamper rejection for experiments, cascade delete, blocked upgrade, rollback, tamper rejection, crafted-PNG decoding, size limits, import validation).
* `node --test tests/provenance.test.mjs` → 21 passed, 0 failed (canonicalJSON edge cases; PNG decoder on crafted 1/2/4/8/16-bit grey, indexed, grey+alpha, RGB(A), filters 0–4, Adam7, corrupt/bomb inputs).
* Measured with the Probe scripts (Chromium, synthetic random images): a 500 MB export now fails in ~0.3 s with `ExportTooLargeError`; 58 × 5 MB (387 MB package) exports in ~5.9 s and re-imports in ~4.4 s.
