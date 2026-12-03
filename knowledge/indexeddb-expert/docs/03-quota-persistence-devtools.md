# Storage quotas, persistence, DevTools
**Sources:** [D] MDN Storage quotas and eviction https://developer.mozilla.org/en-US/docs/Web/API/Storage_API/Storage_quotas_and_eviction_criteria ;
`StorageManager.estimate` https://developer.mozilla.org/en-US/docs/Web/API/StorageManager/estimate ; `persist` https://developer.mozilla.org/en-US/docs/Web/API/StorageManager/persist ;
[D] Chrome DevTools: View and change IndexedDB data https://developer.chrome.com/docs/devtools/storage/indexeddb .
* Chrome: an origin may use up to 60% of total disk; best-effort data can be evicted (LRU by origin) under storage pressure. `persist()` may be granted.
* DevTools → Application → Storage → IndexedDB → database → store: view entries, **Refresh** (not live), delete entries, *Delete database*.
* Application → Storage (top) → *Clear site data* with IndexedDB ticked → full reset.
