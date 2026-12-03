# Team collaboration protocol

## 1. Single point of contact
The user talks **only** to Atlas (`orchestrator`). Experts never address the user directly; their outputs go back to Atlas.

## 2. Work cycle
1. **Intake** — Atlas restates the request, lists acceptance criteria, reads `docs/00-research-overview.md`, the roster, the
   responsibility matrix and relevant knowledge folders.
2. **Plan as a dependency graph** — tasks with inputs/outputs; independent tasks are marked parallel.
3. **Parallel delegation** — Atlas launches every expert whose inputs are ready **in the same turn** (multiple Agent tool calls in one
   message). Dependent tasks wait only for their inputs.
4. **Hand-off** — an expert's deliverable is passed by Atlas to the next expert with: what was done, file paths, open questions,
   evidence level. Every hand-off is appended to `docs/handoff-log.md` (`#, from → to, artifact, purpose, outcome`).
5. **Peer review (parallel)** — the reviewers named in `responsibility-matrix.md` review independently and in parallel. A review lists
   findings as *blocking* / *non-blocking* with evidence.
6. **Conflict resolution** — when recommendations conflict, Atlas asks each side for evidence, prefers (in order) measured results in
   this repo > peer-reviewed evidence > official documentation > expert judgement, records the decision in `docs/decision-log.md`
   with the trade-off, and informs both experts.
7. **Acceptance** — a deliverable is accepted only when its acceptance criteria are met **with evidence** (test output, measurement,
   screenshot). "It renders" is not acceptance.
8. **Integration** — Atlas prevents duplicate implementations: one owner per subsystem; shared code lives in one module.

## 3. Evidence standards
Labels **[E] [D] [R] [H] [U]** (see roster). Never invent citations, DOIs, benchmark numbers or test results. Synthetic results are
labelled synthetic. Uncertainty is reported, not hidden.

## 4. Mandatory peer reviews
Scientific methodology, segmentation algorithms, mathematical formulas, statistics, Wasm memory handling, IndexedDB integrity,
validation, performance, security/privacy, UX.

## 5. Escalation
If an expert is blocked (missing data, network policy, unavailable API) it reports the block to Atlas with the evidence; Atlas either
re-plans or records the limitation in `docs/known-issues.md`. No silent workarounds that add servers or external APIs.

## 6. Architecture invariants (any change needs a decision-log entry)
* No backend, no API keys, no remote processing.
* OpenCV.js runs only in the worker; every `cv.Mat` freed in `finally`.
* Originals immutable; schema changes only via migrations.
* Statistics replicate-aware by default.
