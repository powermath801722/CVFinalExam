---
name: cellular-morphometry
description: Area, perimeter, circularity, moments, solidity, units and grid biases. Use when computing per-object measurements.
---

# cellular-morphometry

**Shared by:** opencv-expert, morphology-expert

## When to use
Computing per-object measurements.

## Procedure
Per label: area (pixel count), contour (RETR_EXTERNAL, CHAIN_APPROX_NONE), perimeter (arcLength closed), hull area (pixel count of the rasterised convex hull, D10), moments ellipse, bbox, centroid, border flag, mean intensity on original channel.
Scale: area × s², lengths × s, and × downsample factor.

## Mathematical definitions
Eq. diameter √(4A/π); circularity 4πA/P²; solidity A/A_hull (pixel/pixel, clamped ≤ 1, D10); eccentricity √(1−λ2/λ1).

## Scientific considerations
Shape ≠ biological state.

## Implementation standards
Flag objects < 30 px² as 'too small for shape descriptors'.

## Common mistakes
Mixing units; circularity > 1 not explained; including border objects in size stats.

## Verification
tests/morphometry: disc r=20 area within 2% of πr².

## Sources
docs/07; CellProfiler docs

## Examples
knowledge/morphology-expert/examples/
