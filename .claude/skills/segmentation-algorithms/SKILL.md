---
name: segmentation-algorithms
description: Global/Otsu/Triangle/adaptive thresholds, connected components, DT watershed. Use when turning an image into a foreground mask and labelled instances.
---

# segmentation-algorithms

**Shared by:** opencv-expert, microscopy-segmentation-expert

## When to use
Turning an image into a foreground mask and labelled instances.

## Procedure
1. Foreground: global | Otsu | Triangle | adaptive mean/Gaussian (block > object diameter, odd).
2. Clean: opening (remove specks), hole fill (flood fill from border), min-area filter.
3. Instances: connected components (8-conn) or DT-watershed (pipeline 1.1.0: markers = D ≥ α·globalMax, components without a marker get D ≥ α·their own max (D11); in-mask hierarchical-queue flood, not `cv.watershed` (D12)).
4. Remove/flag border-touching objects.
5. Save config + threshold value used.

## Mathematical definitions
Otsu σ_B² = ω0ω1(μ0−μ1)²; adaptive T = mean_W − C.

## Scientific considerations
No method fits all modalities (Meijering 2012).

## Implementation standards
Every method registered in `METHODS` with param schema and defaults.

## Common mistakes
Otsu on sparse images; adaptive window smaller than objects (hollow masks).

## Verification
Object F1 on synthetic sweep; DT-watershed splits touching pairs test.

## Sources
docs/05, docs/06, docs/21

## Examples
knowledge/microscopy-segmentation-expert/examples/
