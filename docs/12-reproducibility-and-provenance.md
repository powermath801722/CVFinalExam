# 12 — Scientific reproducibility and provenance

**Sources:** Wilkinson et al. 2016 (FAIR principles); W3C PROV overview https://www.w3.org/TR/prov-overview/ ;
OME model https://docs.openmicroscopy.org/ome-model/ ; Schindelin 2012 / Carpenter 2006 (pipelines as saved configs). See 19.

## What must be captured for an analysis to be re-runnable
| Item | Stored as | Why |
|---|---|---|
| Original image bytes | Blob + SHA-256 | Detect any change; originals never overwritten |
| Analysis channel, downsampling factor | config | Changes all numbers |
| Every pipeline step + parameters | `config.steps[]` (JSON, canonical key order) | Re-execution |
| Config hash | SHA-256 of canonical JSON | Identity of "the same analysis" |
| Software versions | app version, OpenCV build string (`cv.getBuildInformation()` version line), schema version | Algorithm changes |
| Outputs | label mask (PNG Blob), measurements (JSON), QC metrics | Audit |
| Output hash | SHA-256 of label mask bytes | Determinism check |
| Timestamps, user notes | ISO 8601 | Audit trail |
| Manual edits | annotation layer with history | Separate human from algorithm |

## Determinism [R]
OpenCV classical operations on identical input with identical parameters are deterministic within one build
and platform (no randomness, single thread here). The app's **Reproduce** button re-runs a saved configuration on
the stored original and compares the new label-mask hash with the stored one — "bit-identical" or a pixel
difference count. Bootstrap CIs use a seeded PRNG (mulberry32) whose seed is stored.

Caveat: different browsers or OpenCV builds can differ by rounding (e.g. `GaussianBlur` fixed-point paths); the
report states the environment.

## Export format (FAIR-inspired)
`.msrl.json` research package: manifest (schema version, app version, created), project, images (metadata + base64
original), analyses (config, outputs, hashes), annotations, validations, history. Import verifies every hash
before accepting: SHA-256 of every original and labels blob, `configHash` re-derived from each analysis's `config`, and
`outputHash` re-derived from the decoded label array wherever labels are present (details: docs/16 "Import verification").
The `configHash` is always computed by the app from the canonical JSON of `config` — never taken from the caller — and
`canonicalJSON` refuses objects without a canonical form (Map, Set, Blob, class instances …) rather than hashing them as `{}`.
Packages are limited to about 300 MB of originals + labels (docs/16 "Package size limit"). JSON is self-describing and readable without the app (Interoperable, Reusable).

## Audit trail
Append-only `history` store: `{ts, action, entity, entityId, detail}` for import, analyse, annotate, delete, reset,
export. Shown in the Archive view.
