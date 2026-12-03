# Hand-offs, peer review and conflict resolution
**Sources:** [D] docs/team-protocol.md §2.4–2.6, §4–5 ; [D] docs/responsibility-matrix.md ; [D] Claude Code subagents
https://code.claude.com/docs/en/sub-agents (subagents return results to the main conversation; chaining) ; [measured] knowledge/netlify-deploy/docs/02 (worked conflict).

## Hand-off log (`docs/handoff-log.md`) [D protocol §2.4]
Every transfer of a deliverable between experts goes through Atlas and gets one row:
`| # | from → to | artifact | purpose | outcome |`. Rules [R]: append-only; numbered sequentially; `artifact` is a path (+ commit or
hash when relevant); `purpose` says what the receiver must do; `outcome` is filled when the receiver reports (accepted / changes
requested / blocked + reason). Review requests and review results are hand-offs too. Format: examples/02.

## What a hand-off message contains [D protocol §2.4]
What was done; file paths; open questions; evidence level of each claim ([E]/[D]/[R]/[H]/[U]/[measured]); how to reproduce
(commands). Atlas strips nothing that the receiver needs — the receiver has no shared memory with the sender.

## Peer review [D protocol §2.5, §4]
* Reviewers come from the responsibility matrix (a reviewer is never the owner) and run **in parallel**, independently.
* Findings are **blocking** or **non-blocking**, each with evidence (test output, measurement, citation).
* Mandatory review areas: scientific methodology, segmentation algorithms, formulas, statistics, Wasm memory, IndexedDB integrity,
  validation, performance, security/privacy, UX.

## Conflict resolution order [D protocol §2.6]
1. **Measured results in this repo** (reproducible command + output)
2. **Peer-reviewed evidence** (docs/19 entries)
3. **Official documentation**
4. **Expert judgement**
Procedure: ask each side for evidence → rank by the order above → decide → record in `docs/decision-log.md` with the trade-off →
inform both experts → if an architecture invariant changes, update CLAUDE.md through a decision-log entry (protocol §6).

### Worked conflict (real, 2026-12-03)
docs/17 (official-docs reasoning) says CSP `'wasm-unsafe-eval'` suffices for OpenCV.js. Harbor's Chromium measurement shows the
vendored build throws `EvalError` without `'unsafe-eval'` (Embind `new Function`), and loads when `'unsafe-eval'` is granted on
the worker-script response only. **Measured beats documentation** → adopt the worker-only policy, update docs/17 and risk R14,
reviewers Forge + Probe re-verify on a Deploy Preview.

## Escalation [D protocol §5]
Blocked experts report the block with evidence; Atlas re-plans or records it in docs/known-issues.md. No silent workaround that adds
a server, CDN dependency or external API.
