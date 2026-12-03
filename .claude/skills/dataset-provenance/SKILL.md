---
name: dataset-provenance
description: Dataset licensing, synthetic ground truth, provenance of every sample. Use when adding any image or dataset to the repo or app.
---

# dataset-provenance

**Shared by:** indexeddb-expert, validation-expert

## When to use
Adding any image or dataset to the repo or app.

## Procedure
Record source, licence, URL, retrieval date, SHA-256, generator + seed (synthetic). Bundle only licence-compatible data.

## Mathematical definitions
SHA-256 integrity.

## Scientific considerations
Selection of images is part of the method.

## Implementation standards
`samples/MANIFEST.json` lists every sample.

## Common mistakes
Bundling data with unknown licence; losing the generator seed.

## Verification
`python3 tests/fixtures/generate.py --check samples/MANIFEST.json` → 0 problems (hashes match manifest).

## Sources
docs/20; BBBC pages

## Examples
samples/MANIFEST.json
