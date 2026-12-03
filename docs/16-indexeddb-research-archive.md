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

Migrations are **incremental** in `onupgradeneeded` (`if (oldVersion < 1) …; if (oldVersion < 2) …`), so a v1 database
upgrades to v2 without data loss (tested with a fixture that creates v1 first).

## Transactions
* All writes for one analysis (analysis record + history entry) in **one** `readwrite` transaction on both stores —
  atomic: either both commit or neither.
* Never `await` non-IDB promises inside a transaction (it auto-commits when the event loop idles) — Blobs/hashes are
  prepared **before** opening the transaction.
* `tx.oncomplete` resolves, `tx.onerror/onabort` rejects (incl. `QuotaExceededError`).

## Blocked upgrades
When another tab holds an older version open, the new open fires **`blocked`**. Mitigation: every connection sets
`db.onversionchange = () => { db.close(); notify('A newer version opened in another tab — reload'); }`; the opener
shows "Close other tabs of the app" if `blocked` fires.

## Quotas and persistence
Chrome allows an origin up to ~60% of total disk (best-effort, evictable under pressure). `navigator.storage.estimate()`
shows usage/quota; `navigator.storage.persist()` requests persistent mode (Chrome grants heuristically). The app shows usage,
requests persistence on first save, and warns at 80% of quota. **IndexedDB is not an archive** — export packages regularly.

## Integrity
SHA-256 of each original (`crypto.subtle.digest`) stored and re-verified on export, import and on demand ("Verify archive").

## Backup / restore / reset
Export: JSON package (12). Import: validate schema version + hashes, then write in one transaction per project.
Reset: close connections → `indexedDB.deleteDatabase('microscope-lab')` → handle `blocked` → reload. The UI offers
"Export first" before reset and requires typing `RESET`.

## As implemented (Step 9, Ledger)
* v2 adds `byProject` indexes on `analyses`, `annotations`, `validations`; v1 analysis records get `projectId` back-filled from their image.
* `history`: keyPath `seq` (autoIncrement), index `byTs`. v2 migration lifts legacy top-level `group` into `metadata.group` and marks `migratedFrom: 1`.
* `outputHash` = SHA-256 of the raw Int32 label array (encoder-independent); `labelsSha256` = hash of the stored PNG Blob.
* Export refuses to package an original that fails its hash; import assigns new ids and verifies every hash before writing.
* Tested in Chromium 158 only (15/15, incl. rollback, blocked upgrade, tamper rejection); Firefox/Safari untested.
