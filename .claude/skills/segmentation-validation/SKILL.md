---
name: segmentation-validation
description: Dice, IoU, object matching, DSB AP, merges/splits, validation protocol. Use when comparing predicted masks with reference masks.
---

# segmentation-validation

**Shared by:** validation-expert, ml-evaluation-expert, qa-engineer

## When to use
Comparing predicted masks with reference masks.

## Procedure
1. Pixel: TP/FP/FN → Dice, IoU, precision, recall.
2. Object: IoU matrix via label co-occurrence (one pass over pixels), match IoU strictly > 0.5 (D3; `>=` double-matches a merged blob) → TP/FP/FN, F1; DSB AP over τ 0.5..0.95.
3. Merges/splits counts; count error.
4. Macro and micro aggregation; report n images.

## Mathematical definitions
Dice = 2TP/(2TP+FP+FN); IoU = TP/(TP+FP+FN); Dice = 2J/(1+J).

## Scientific considerations
Reference annotations have their own error (Coelho 2009).

## Implementation standards
Freeze configs before test evaluation.

## Common mistakes
Tuning on test set; reporting only pixel Dice for counting tasks.

## Verification
tests/validation: identical masks → all metrics 1; shifted disc known IoU.

## Sources
docs/09, docs/23; Maier-Hein 2024; Caicedo 2019

## Examples
knowledge/validation-expert/examples/
