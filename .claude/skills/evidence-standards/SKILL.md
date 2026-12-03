---
name: evidence-standards
description: Evidence labels [E]/[D]/[R]/[H], citation rules, never fabricate sources or results. Use when before writing any claim, citation, result, or report.
---

# evidence-standards

**Shared by:** orchestrator, opencv-expert, wasm-expert, indexeddb-expert, microscopy-segmentation-expert, morphology-expert, validation-expert, statistics-expert, ml-evaluation-expert, frontend-engineer, ux-designer-apple-hig, ui-designer-apple-liquid-glass, qa-engineer, docs-writer, netlify-deploy, meta-agent

## When to use
Before writing any claim, citation, result, or report.

## Procedure
1. Label each claim: [E] peer-reviewed/consensus, [D] official docs, [R] engineering recommendation, [H] hypothesis, [U] uncertain.
2. Cite only sources listed in `docs/19-literature-review.md`, `knowledge/SOURCES.md`, or ones you opened in this session.
3. Numbers (timings, accuracies) must come from a command you ran; include the command and environment.
4. Label synthetic data and results as **synthetic**.
5. If a source is unreachable, say so and state the fallback (e.g. "measured directly in the vendored build").

## Mathematical definitions
—

## Scientific considerations
A metric is evidence about a method, not about biology. Counts are algorithm hypotheses until validated.

## Implementation standards
Use the exact citation form in docs/19. Never write a DOI from memory.

## Common mistakes
Fabricated DOIs; 'tested' code that was never run; pixel units presented as µm; cell-level n presented as replicates.

## Verification
Reviewer re-runs at least one cited command or follows one link per document.

## Sources
docs/19b-citation-verification-log.md; docs/team-protocol.md

## Examples
`Otsu (1979) [E] maximises between-class variance; measured threshold on sample A = 87 (node tests/vision.test.mjs).`
