# Example 01 — worked build plan as a dependency graph (DAG) with parallel stages
**Sources:** [D] docs/team-protocol.md §2.2–2.3 ; [D] docs/expert-roster.md (deliverables) ; [D] docs/responsibility-matrix.md (reviewers) ;
[D] Claude Code subagents https://code.claude.com/docs/en/sub-agents (parallel + chained subagents).

Illustrative plan for building the app (Steps 8–10). Task IDs are referenced by the hand-off log (example 02).

## Tasks
| ID | Task | Owner | Inputs (edges) | Outputs |
|---|---|---|---|---|
| T1 | Pipeline API contract (function signatures, params, units) | Lumen + Iris | docs/05, 06, 21 | docs/algorithm-decisions.md §API |
| T2 | Worker RPC contract (messages, progress, errors, cancel) | Forge | — | docs/14 §protocol |
| T3 | DB schema v1→v2 contract | Ledger | — | docs/16 §schema |
| T4 | UX flows + state model | Wren | roster, docs/18 | docs/ux-flows.md |
| T5 | Visual tokens | Sable | — | css/app.css tokens, docs/ui-design-system.md |
| T6 | netlify.toml + tools/serve.mjs | Harbor | knowledge/netlify-deploy | netlify.toml, tools/serve.mjs |
| T7 | Synthetic generator spec + metrics | Verity | T1 | tests/fixtures/generate.py, js/validation.js |
| T8 | Morphometry formulas + tests | Euler | T1 | docs/22, tests/morphometry.test.mjs |
| T9 | Vision pipeline | Iris | T1 | js/vision/pipeline.js, tests/vision.test.mjs |
| T10 | Worker + client | Forge | T2, T9 (load path only) | workers/vision.worker.js, js/worker-client.js |
| T11 | IndexedDB module | Ledger | T3 | js/db.js, tests/db.test.mjs |
| T12 | Statistics module | Quinn | T8 (feature list) | js/stats.js, tests/stats.test.mjs |
| T13 | SPA views + charts | Juno | T4, T5, T2, T3 contracts | index.html, js/app.js, js/ui/* |
| T14 | ML feasibility note | Nova | T1, T7 | docs/21 §C update |
| T15 | Integration E2E + perf | Probe | T6, T9–T13 | tests/e2e, docs/performance-report.md |
| T16 | README + in-app pages | Scribe | T9–T15 reports | README.md, js/ui/pages.js |
| T17 | Deploy Preview verification | Harbor | T6, T15 | checklist output |
| T18 | Final audit | Kestrel | all | check_team + knowledge audit output |

## Stages (topological order) — everything in a row is launched in ONE message
| Stage | Launched together (parallel) | Waits for | Reviews launched in parallel at end of stage |
|---|---|---|---|
| S1 | T1, T2, T3, T4, T5, T6 | nothing | T1←Verity,Iris · T2←Iris,Probe · T3←Forge,Probe · T4←Sable,Probe · T5←Wren · T6←Forge,Probe |
| S2 | T7, T8, T9, T11, T13 (against contracts), T14 (desk research part) | S1 contracts accepted | T9←Forge,Lumen · T8←Quinn,Iris · T7←Quinn,Lumen · T11←Forge,Probe |
| S3 | T10, T12, T14 (evaluation part) | T9 (T10), T8 (T12), T7 (T14) | T10←Iris,Probe · T12←Verity,Euler · T14←Verity,Forge |
| S4 | T15 | T6, T9–T13 | T15←Atlas,Verity |
| S5 | T16, T17 | T15 | T16←Verity,Atlas · T17←Forge,Probe |
| S6 | T18 | all | T18←Atlas |

**Critical path:** T1 → T9 → T10 → T15 → T17 (contract → pipeline → worker → integration → deploy check).
**Why T13 can start in S2:** Juno codes against the T2/T3 contracts with stub responses; integration happens in T15.
**Why T10 waits for T9 only partially:** worker loading/RPC can start in S2 with a stub pipeline; the edge is only "call
`pipeline.run`", so a split T10a (loader, RPC, cancel) in S2 and T10b (wire pipeline) in S3 would shorten the critical path [R].
