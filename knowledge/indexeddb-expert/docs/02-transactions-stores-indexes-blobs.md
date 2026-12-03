# Transactions, object stores, indexes, Blobs
**Sources:** [D] MDN `IDBTransaction` https://developer.mozilla.org/en-US/docs/Web/API/IDBTransaction ; `IDBObjectStore.createIndex`
https://developer.mozilla.org/en-US/docs/Web/API/IDBObjectStore/createIndex ; structured clone (Blobs storable)
https://developer.mozilla.org/en-US/docs/Web/API/Web_Workers_API/Structured_clone_algorithm .
* Transactions auto-commit when no requests are pending at the end of a task — **do not await other promises** inside one.
* A transaction across several stores is atomic: `db.transaction(['analyses','history'],'readwrite')`.
* Blobs/Files are stored by structured clone (Chrome stores large ones as files on disk).
* Indexes: `store.createIndex('byImage','imageId')`; query with `index.getAll(key)`.
* Errors: `QuotaExceededError`, `ConstraintError` (duplicate key with `add`), `AbortError` → handle via `tx.onabort`.
