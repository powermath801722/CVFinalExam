---
name: scientific-reproducibility
description: Config hashing, versions, output hashes, re-run, audit trail, export packages. Use when saving, exporting, re-running analyses.
---

# scientific-reproducibility

**Shared by:** orchestrator, indexeddb-expert, validation-expert, meta-agent

## When to use
Saving, exporting, re-running analyses.

## Procedure
Canonical JSON (sorted keys) → SHA-256 config hash; store app version, OpenCV version, schema version, original hash, output hash; Reproduce = re-run + compare hash.

## Mathematical definitions
SHA-256.

## Scientific considerations
Determinism holds per build/platform; state the environment.

## Implementation standards
Export `.msrl.json` verified on import.

## Common mistakes
Non-canonical JSON → different hashes for identical configs; unseeded randomness.

## Verification
tests: same input+config twice → identical label hash.

## Sources
docs/12; Wilkinson 2016

## Examples
knowledge/indexeddb-expert/examples/
