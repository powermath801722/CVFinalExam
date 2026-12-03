# Acceptance criteria — "it renders" is not acceptance
**Sources:** [D] docs/team-protocol.md §2.7–2.8 ; [D] CLAUDE.md (testing, citation, privacy requirements) ; [D] docs/23-validation-protocol.md ;
[D] Claude Code subagents https://code.claude.com/docs/en/sub-agents ; [E] Maier-Hein 2024 https://doi.org/10.1038/s41592-023-02151-z .

## Principle [D protocol §2.7]
A deliverable is accepted only when every criterion is met **with evidence**: test output, measurement, screenshot, review sign-off.
Atlas writes the criteria **before** delegating, so the expert knows the bar and the reviewer checks against the same list.

## Criterion template [R]
`<ID> <observable condition> — evidence: <command/file/screenshot> — checked by: <reviewer>`. Criteria are binary, observable and
reproducible; "fast", "robust", "accurate" become numbers with a method (e.g. "UI frame gap < 100 ms during a 2048² run, measured
by tests/e2e responsiveness probe").

## Standard criteria by deliverable type
| Type | Must show |
|---|---|
| Vision code | `node tests/run.mjs` output; zero Mat leaks (heap stable over N runs); API calls verified in the vendored build |
| Worker | cancel/terminate/respawn test; watchdog test; main thread responsive (e2e) |
| IndexedDB | migration test v1→v2 on stored data; export→import round-trip hash equality; blocked-upgrade handling |
| Validation/statistics | metric unit tests on known cases; synthetic labelled synthetic; experimental unit stated (Maier-Hein 2024 for metric choice) |
| UI/UX | keyboard path; all states (loading … recovery) screenshotted; no `innerHTML` with user data (grep) |
| Deploy | example-03 checklist 0 FAIL on a Deploy Preview; Console free of CSP errors; worker reports OpenCV 4.12.0 |
| Docs | link checker 0 broken; every citation in docs/19; limitations present; status words correct |
| Knowledge folders | `tools/check_team.py` PASS; `02_audit_knowledge.py` 0 FAIL; examples re-runnable |

## Final acceptance (Atlas) [R]
1. All stage deliverables accepted; all blocking review findings closed.
2. Full test suites run in this session with output captured (never reported from memory).
3. Handoff log complete; decision log has an entry for every invariant change or contested choice.
4. Known issues and limitations listed in docs/known-issues.md and visible in the app.
