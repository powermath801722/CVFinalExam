# Knowledge-library quality audit (Kestrel)
**Sources:** [D] Claude Code subagents https://code.claude.com/docs/en/sub-agents ; [D] skills https://code.claude.com/docs/en/skills ;
[D] docs/team-protocol.md §3 (evidence standards) ; [D] docs/expert-roster.md "Research standards" ; [measured] examples 01–02.

## What a good `knowledge/<agent>/` folder contains (Step-7 brief) [R]
* `docs/`: 2–4 reference notes. Each starts with `# Title` then a `**Sources:**` line with **resolvable links** (DOI as
  `https://doi.org/...`, official docs URLs) and evidence labels **[E] [D] [R] [H] [U]** or **[measured]** on claims.
* `examples/`: 2–3 small worked examples that **were actually run**; their output is recorded in a doc note ("Measured lessons").
* Notes state conflicts with other docs instead of silently diverging (e.g. Harbor's CSP measurement vs docs/17).

## Audit checklist (automated part → example 02; manual part → reviewer)
| # | Check | How |
|---|---|---|
| A1 | docs/ has ≥ 1 note; examples/ non-empty | `02_audit_knowledge.py` (FAIL) |
| A2 | Every note has `**Sources:**` with ≥ 1 http(s) link in its first lines | script (FAIL). Bare `doi:10.…` without `https://doi.org/` fails by design — make it clickable. |
| A3 | Evidence labels present | script (WARN) |
| A4 | 2–4 notes / 2–3 examples | script (WARN) |
| A5 | Folder name matches an agent in `.claude/agents/` | script (WARN) + `tools/check_team.py` |
| M1 | Every citation is in docs/19 (or official docs) — no DOIs from memory | reviewer spot-checks 3 per folder against docs/19b |
| M2 | Every "measured"/"PASS" claim has a runnable example and recorded output | reviewer re-runs one example per folder |
| M3 | Synthetic data labelled synthetic | grep `synthetic` near numbers |
| M4 | No contradiction with CLAUDE.md invariants (no backend, Mat deletion, etc.) | reviewer |

## Measured audit results (2026-12-03, during Step 7 — other folders still being written in parallel)
* `tools/check_team.py` first run: `TEAM CHECK FAIL` — `knowledge/orchestrator` and `knowledge/meta-agent` docs/examples empty
  (folders created, notes not yet written). Final run recorded in example 01.
* `02_audit_knowledge.py` first run: 14 agent folders, 6 FAIL. Besides the two empty folders above, three notes in other agents'
  folders (microscopy-segmentation-expert 02, statistics-expert 01, validation-expert 01) cite only bare `doi:` identifiers
  (no http link) — reported to Atlas for the owners to fix; Kestrel does not edit other agents' folders.
* Final runs (after the five Step-7 folders were written): `check_team.py` → `TEAM CHECK PASS`; `02_audit_knowledge.py` → 15 agent
  folders, **3 FAIL** (the three bare-`doi:` notes above), 3 WARN (example counts outside 2–3 in frontend-engineer, ux-designer-apple-hig,
  validation-expert). Other folders were still being written in parallel — re-run before acceptance.

## Process rules [R]
* Audit after every knowledge step and before final acceptance; Atlas routes FAILs to the folder owner via the hand-off log.
* A folder passes only with 0 FAIL from both scripts **and** a reviewer's M1–M4 sign-off.
