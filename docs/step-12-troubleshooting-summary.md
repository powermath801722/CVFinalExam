# Step 12 — Troubleshooting and recovery: summary

Assignment: [notes/step-12-assignment.md](notes/step-12-assignment.md). Hand-offs: [handoff-log.md](handoff-log.md) rows 96–104.

| Requirement | Where | Evidence |
|---|---|---|
| 18 failure categories × (symptoms, causes, safe reproduction, DevTools, responsible agent, recovery, prevention, verification) | [troubleshooting.md](troubleshooting.md) | Scribe; link check 265 links, 0 broken |
| DevTools: Console, Application, IndexedDB, Storage, Network, Worker, Memory, clearing site data, reload/restore | troubleshooting.md general sections | panel names [U] — verify in Chrome |
| Each category tested | `node tests/troubleshooting.browser.mjs` (`--only <n>`, `--only R`) | 29 pass, 1 skip (cat 15 real Netlify failure; local misconfiguration covered) |
| Reset processing worker / Cancel current operation | Archive › Recovery, status pill, engine banner | troubleshooting cats 3, 6; E2E |
| Clear temporary processing resources | Archive › Recovery (js/ui/recovery.js) | heap 1024 → 128 MB after a 4096² job; IndexedDB byte-identical (SHA-256 snapshot) |
| Export before destructive resets | Reset, delete project, delete image dialogs | E2E downloads re-import with hashes verified |
| Reset IndexedDB with explicit confirmation | Typed `RESET` (exact, case-sensitive) | troubleshooting R; E2E |
| Recover interrupted analysis | Banner + Archive › Recovery (Re-run / Discard) | real reload mid-job; Re-run restores config and completes |
| Never delete originals/annotations without explicit consent | every delete path is a confirm dialog (Juno audit, row 97) | delete-image now always confirmed |
| Linked from the app | Troubleshooting page, Archive › Recovery, error/interrupted banners; served as text/markdown | E2E scenario resolves HTTP 200 |

Final verification (Atlas, 2026-12-04): `node tests/run.mjs --e2e` → 5/5 groups (unit 138, IndexedDB, worker 30/30, E2E 23/23, troubleshooting 29+1 skip); check-headers 57/0/0; check-assets 68 PASS; contrast 191/191; TEAM CHECK PASS. One earlier unit-group failure under concurrent load recorded as K18.

Not deployed.
