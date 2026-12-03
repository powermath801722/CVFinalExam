# Opening, versions, onupgradeneeded, blocked
**Sources:** [D] MDN IndexedDB API https://developer.mozilla.org/en-US/docs/Web/API/IndexedDB_API ; Using IndexedDB
https://developer.mozilla.org/en-US/docs/Web/API/IndexedDB_API/Using_IndexedDB ; `IDBFactory.open`
https://developer.mozilla.org/en-US/docs/Web/API/IDBFactory/open ; `blocked` event https://developer.mozilla.org/en-US/docs/Web/API/IDBOpenDBRequest/blocked_event ;
`versionchange` https://developer.mozilla.org/en-US/docs/Web/API/IDBDatabase/versionchange_event .
* `indexedDB.open(name, version)`; version is a positive integer; schema changes only inside `onupgradeneeded` (a `versionchange` transaction).
* Write migrations incrementally by `event.oldVersion` so v0→v2 and v1→v2 both work.
* If another connection is open on the old version, it receives `versionchange`; if it does not close, the opener gets `blocked` and waits.
* Always: `db.onversionchange = () => db.close()` plus a UI message.
