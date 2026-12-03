# Example 02 — hand-off log excerpt (format for `docs/handoff-log.md`)
**Sources:** [D] docs/team-protocol.md §2.4 (columns `#, from → to, artifact, purpose, outcome`) ; [D] Claude Code subagents
https://code.claude.com/docs/en/sub-agents (results return to the orchestrator; chained subagents).

Rows 1–6 below are **illustrative** (they show the format with plan IDs from example 01). Rows 7–8 describe hand-offs that really
happened in Step 7 (knowledge libraries). Every arrow passes through Atlas; "→" names the logical sender and receiver.

| # | from → to | artifact | purpose | outcome |
|---|---|---|---|---|
| 1 | Lumen+Iris → Verity, Iris | docs/algorithm-decisions.md §API (T1) | Review pipeline contract (params, units) | *illustrative* — changes requested: α range must be documented (non-blocking) |
| 2 | Lumen+Iris → Iris, Verity, Euler | docs/algorithm-decisions.md §API v2 | Contract accepted; start T9/T7/T8 | *illustrative* — accepted (S2 launched in one message) |
| 3 | Iris → Forge, Lumen | js/vision/pipeline.js @ <commit>, `node tests/run.mjs` output | Review Mat lifecycle + algorithm choice | *illustrative* — blocking: CLAHE not deleted on error path |
| 4 | Forge → Iris | review note #3 | Fix blocking finding | *illustrative* — fixed; leak test 0 B growth over 50 runs |
| 5 | Iris → Forge | js/vision/pipeline.js @ <commit> | Input for T10b (wire pipeline into worker) | *illustrative* — accepted |
| 6 | Probe → Atlas | docs/test-results.md | Acceptance evidence for S4 | *illustrative* — accepted |
| 7 | Harbor → Atlas → Forge, Probe | knowledge/netlify-deploy/docs/02 + example 02 `--browser` output | Measured CSP conflict with docs/17 (`'unsafe-eval'` needed by Embind) — review & decide | open — decision-log entry pending |
| 8 | Kestrel → Atlas → owners of microscopy-segmentation-expert, statistics-expert, validation-expert | 02_audit_knowledge.py output | Sources lines cite bare `doi:` only; add https://doi.org/ links | open |

## Entry rules [R]
* Append-only; never renumber. Corrections are new rows referencing the old number.
* `artifact` = repo path (+ commit/hash or command output location). No artifact → no hand-off.
* `outcome` ∈ {accepted, changes requested (blocking/non-blocking), blocked: <reason>, open}; update the row when the outcome arrives.
* Label illustrative or synthetic rows as such (as above) — a log that mixes real and invented entries without labels is not evidence.
