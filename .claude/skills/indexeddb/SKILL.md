---
name: indexeddb
description: Versioned schema, migrations, transactions, Blobs, quotas, blocked upgrades, reset. Use when any persistence.
---

# indexeddb

**Shared by:** indexeddb-expert

## When to use
Any persistence.

## Procedure
open('microscope-lab', 4) (schema version 4, js/db.js; v4 adds the masterclass `experiments` store, D23); onupgradeneeded with `if (oldVersion < 1)`, `< 2`, `< 3`, `< 4`; onblocked → banner; db.onversionchange → close.
Prepare Blobs/hashes before the transaction; one readwrite tx across stores for atomicity; resolve on complete.
Quota: navigator.storage.estimate(); persist(). Reset: close → deleteDatabase → handle blocked.

## Mathematical definitions
—

## Scientific considerations
Archive ≠ permanent storage; export.

## Implementation standards
All access through `js/db.js`.

## Common mistakes
Awaiting fetch inside a transaction (auto-commit); forgetting onversionchange.

## Verification
tests/db with fake-indexeddb-free in-browser Playwright test (tests/db.browser.mjs) incl. migrations up to v4.

## Sources
MDN IndexedDB; Chrome DevTools IndexedDB

## Examples
knowledge/indexeddb-expert/examples/
