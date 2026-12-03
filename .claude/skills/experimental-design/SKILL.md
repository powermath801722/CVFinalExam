---
name: experimental-design
description: Replicates, experimental units, batch effects, blinding, pseudoreplication. Use when setting up groups, replicates, metadata, comparisons.
---

# experimental-design

**Shared by:** statistics-expert

## When to use
Setting up groups, replicates, metadata, comparisons.

## Procedure
Require group, bioReplicate, batch per image; one config per comparison; blind mode for annotation; confounding checklist.

## Mathematical definitions
—

## Scientific considerations
Batch confounded with group makes effects uninterpretable.

## Implementation standards
Metadata form fields in docs/11.

## Common mistakes
All controls imaged on one day; analysing groups with different parameters.

## Verification
App warns when configs differ within a comparison.

## Sources
docs/11; Jost & Waters 2019

## Examples
knowledge/statistics-expert/examples/
