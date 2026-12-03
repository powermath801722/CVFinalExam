# Responsibility & review matrix

**O** = owner (accountable), **C** = contributor, **R** = independent reviewer. A reviewer is never the owner.

| Subsystem | Owner (O) | Contributors (C) | Independent reviewers (R) |
|---|---|---|---|
| Vision pipeline (js/vision/pipeline.js) | Iris (`opencv-expert`) | Lumen, Euler | Forge, Lumen |
| Algorithm selection & Method Advisor | Lumen (`microscopy-segmentation-expert`) | Iris, Verity | Verity |
| Morphometry formulas & units | Euler (`morphology-expert`) | Iris | Quinn, Iris |
| Worker, memory, cancel, recovery | Forge (`wasm-expert`) | Iris, Juno | Iris, Probe |
| IndexedDB archive, migrations, export/import, reset | Ledger (`indexeddb-expert`) | Juno | Forge, Probe |
| Validation metrics & synthetic ground truth | Verity (`validation-expert`) | Lumen | Quinn, Probe |
| Statistics & experimental-design guard-rails | Quinn (`statistics-expert`) | Juno | Verity, Euler |
| Optional ML evaluation | Nova (`ml-evaluation-expert`) | Verity | Verity, Forge |
| Application UI & charts | Juno (`frontend-engineer`) | Sable, Wren | Wren, Probe |
| UX flows, states, accessibility | Wren (`ux-designer-apple-hig`) | Juno | Sable, Probe |
| Visual design system | Sable (`ui-designer-apple-liquid-glass`) | Juno | Wren |
| Tests, E2E, performance measurement | Probe (`qa-engineer`) | Forge, Verity | Atlas |
| Docs, in-app pages, Resources | Scribe (`docs-writer`) | all | Verity, Atlas |
| netlify.toml & deploy verification | Harbor (`netlify-deploy`) | Forge | Forge, Probe |
| Agents, skills, knowledge quality | Kestrel (`meta-agent`) | Atlas | Atlas |
| Integration, acceptance, handoff log | Atlas (`orchestrator`) | all | Kestrel |

## RACI grid (agents × subsystems)

| Subsystem | Atlas | Iris | Forge | Ledger | Lumen | Euler | Verity | Quinn | Nova | Juno | Wren | Sable | Probe | Scribe | Harbor | Kestrel |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Vision pipeline (js/vision/pipeline.js) |  | O | R |  | R | C |  |  |  |  |  |  |  |  |  |  |
| Algorithm selection & Method Advisor |  | C |  |  | O |  | R |  |  |  |  |  |  |  |  |  |
| Morphometry formulas & units |  | R |  |  |  | O |  | R |  |  |  |  |  |  |  |  |
| Worker, memory, cancel, recovery |  | R | O |  |  |  |  |  |  | C |  |  | R |  |  |  |
| IndexedDB archive, migrations, export/import, reset |  |  | R | O |  |  |  |  |  | C |  |  | R |  |  |  |
| Validation metrics & synthetic ground truth |  |  |  |  | C |  | O | R |  |  |  |  | R |  |  |  |
| Statistics & experimental-design guard-rails |  |  |  |  |  | R | R | O |  | C |  |  |  |  |  |  |
| Optional ML evaluation |  |  | R |  |  |  | R |  | O |  |  |  |  |  |  |  |
| Application UI & charts |  |  |  |  |  |  |  |  |  | O | R | C | R |  |  |  |
| UX flows, states, accessibility |  |  |  |  |  |  |  |  |  | C | O | R | R |  |  |  |
| Visual design system |  |  |  |  |  |  |  |  |  | C | R | O |  |  |  |  |
| Tests, E2E, performance measurement | R |  | C |  |  |  | C |  |  |  |  |  | O |  |  |  |
| Docs, in-app pages, Resources | R | C | C | C | C | C | R | C | C | C | C | C | C | O | C | C |
| netlify.toml & deploy verification |  |  | R |  |  |  |  |  |  |  |  |  | R |  | O |  |
| Agents, skills, knowledge quality | R |  |  |  |  |  |  |  |  |  |  |  |  |  |  | O |
| Integration, acceptance, handoff log | O | C | C | C | C | C | C | C | C | C | C | C | C | C | C | R |
