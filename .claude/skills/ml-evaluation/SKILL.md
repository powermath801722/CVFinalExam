---
name: ml-evaluation
description: When local ML (ONNX Runtime Web) is justified; licences, budgets, acceptance criteria. Use when considering any ML model.
---

# ml-evaluation

**Shared by:** ml-evaluation-expert

## When to use
Considering any ML model.

## Procedure
Check: licence, size, runtime (ONNX Runtime Web), memory < 1 GB, offline, validation on held-out annotated data vs best classical with CIs. Otherwise reject and document.

## Mathematical definitions
Bootstrap CI of F1 difference.

## Scientific considerations
Domain shift; training-data bias.

## Implementation standards
Classical path always works without ML.

## Common mistakes
Adding a model 'to look advanced'.

## Verification
Acceptance criteria in docs/23.

## Sources
docs/21; Stringer 2021; Schmidt 2018; Caicedo 2019

## Examples
docs/21
