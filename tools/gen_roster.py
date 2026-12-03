"""Step 5 generator: docs/expert-roster.md and docs/responsibility-matrix.md from tools/team_data.py."""
import sys, os; sys.path.insert(0, os.path.dirname(__file__)); import team_data as T
A=T.AGENTS
L=["# Expert roster — MicroScope Research Lab","",
"Sixteen agents for a **static, browser-only** scientific application. Required four: **orchestrator**, **opencv-expert**,",
"**wasm-expert**, **indexeddb-expert**. Also required: **meta-agent**, **ui-designer-apple-liquid-glass (Sable)**, **ux-designer-apple-hig (Wren)**.","",
"## Why there is no backend developer, DBA or cloud engineer",
"IndexedDB lives inside the user's browser and Netlify only serves files, so there is no server, no server database and no",
"infrastructure to operate. Persistence, migration and backup are browser concerns owned by **Ledger**; hosting is a static",
"configuration owned by **Harbor**.","",
"## How responsibilities were combined",
"* Computational microscopy + classical segmentation + instance separation → **microscopy-segmentation-expert** (one scientific owner for 'which algorithm when').",
"* Mathematical morphology + morphometry → **morphology-expert** (the mathematics of masks and shapes).",
"* Scientific validation + benchmarking + dataset curation/provenance → **validation-expert** (one independent auditor of accuracy and data).",
"* Statistics + experimental design → **statistics-expert** (both are about the experimental unit).",
"* Frontend + scientific visualization → **frontend-engineer**; accessibility *design* → Wren, accessibility *testing* → Probe.",
"* Performance engineering is split deliberately: Forge designs memory/worker budgets, Probe measures them independently.","",
"## Summary","","| Agent id | Name | Title | One-line job |","|---|---|---|---|"]
for a in A: L.append(f"| `{a['id']}` | {a['name']} | {a['title']} | {a['job']} |")
L+=["","## Agent details",""]
for a in A:
    L+=[f"### {a['name']} — `{a['id']}`",f"*{a['title']}*","",f"**Job:** {a['job']}","","**Core responsibilities:**"]+[f"- {r}" for r in a['resp']]
    L+=["",f"**Specialised knowledge / skills:** "+", ".join(f"`{s}`" for s in a['skills']),
        f"**Required research sources:** "+"; ".join(a['sources']),
        f"**Expected deliverables:** "+"; ".join(a['deliv']),
        f"**Collaborates with:** "+", ".join(a['collab']),
        f"**Reviewed by:** "+", ".join(a['reviewers']),""]
L+=["## Shared skill architecture","","| Skill | What it covers | Agents sharing it |","|---|---|---|"]
for s,d in T.SKILLS.items():
    users=[a['name'] for a in A if s in a['skills']]
    L.append(f"| `{s}` | {d} | {', '.join(users)} |")
L+=["","## Research standards (all agents)",
"Every claim is labelled: **[E]** verified evidence / established consensus (peer-reviewed), **[D]** official documentation,",
"**[R]** engineering recommendation, **[H]** experimental hypothesis, **[U]** uncertain or unsupported. Sources are never invented;",
"untested code is never described as tested; synthetic results are always labelled synthetic."]
open("docs/expert-roster.md","w").write("\n".join(L)+"\n")

subsystems=[
 ("Vision pipeline (js/vision/pipeline.js)","opencv-expert",["microscopy-segmentation-expert","morphology-expert"],["wasm-expert","microscopy-segmentation-expert"]),
 ("Algorithm selection & Method Advisor","microscopy-segmentation-expert",["opencv-expert","validation-expert"],["validation-expert"]),
 ("Morphometry formulas & units","morphology-expert",["opencv-expert"],["statistics-expert","opencv-expert"]),
 ("Worker, memory, cancel, recovery","wasm-expert",["opencv-expert","frontend-engineer"],["opencv-expert","qa-engineer"]),
 ("IndexedDB archive, migrations, export/import, reset","indexeddb-expert",["frontend-engineer"],["wasm-expert","qa-engineer"]),
 ("Validation metrics & synthetic ground truth","validation-expert",["microscopy-segmentation-expert"],["statistics-expert","qa-engineer"]),
 ("Statistics & experimental-design guard-rails","statistics-expert",["frontend-engineer"],["validation-expert","morphology-expert"]),
 ("Optional ML evaluation","ml-evaluation-expert",["validation-expert"],["validation-expert","wasm-expert"]),
 ("Application UI & charts","frontend-engineer",["ui-designer-apple-liquid-glass","ux-designer-apple-hig"],["ux-designer-apple-hig","qa-engineer"]),
 ("UX flows, states, accessibility","ux-designer-apple-hig",["frontend-engineer"],["ui-designer-apple-liquid-glass","qa-engineer"]),
 ("Visual design system","ui-designer-apple-liquid-glass",["frontend-engineer"],["ux-designer-apple-hig"]),
 ("Tests, E2E, performance measurement","qa-engineer",["wasm-expert","validation-expert"],["orchestrator"]),
 ("Docs, in-app pages, Resources","docs-writer",["all"],["validation-expert","orchestrator"]),
 ("netlify.toml & deploy verification","netlify-deploy",["wasm-expert"],["wasm-expert","qa-engineer"]),
 ("Agents, skills, knowledge quality","meta-agent",["orchestrator"],["orchestrator"]),
 ("Integration, acceptance, handoff log","orchestrator",["all"],["meta-agent"]),
]
names={a['id']:a['name'] for a in A}; names['all']='all'
M=["# Responsibility & review matrix","","**O** = owner (accountable), **C** = contributor, **R** = independent reviewer. A reviewer is never the owner.","",
 "| Subsystem | Owner (O) | Contributors (C) | Independent reviewers (R) |","|---|---|---|---|"]
for s,o,c,r in subsystems:
    assert o not in r
    M.append(f"| {s} | {names[o]} (`{o}`) | {', '.join(names[x] for x in c)} | {', '.join(names[x] for x in r)} |")
M+=["","## RACI grid (agents × subsystems)",""]
ids=[a['id'] for a in A]
M.append("| Subsystem | "+" | ".join(names[i] for i in ids)+" |"); M.append("|---|"+"---|"*len(ids))
for s,o,c,r in subsystems:
    row=[]
    for i in ids:
        v="O" if i==o else ("R" if i in r else ("C" if i in c or 'all' in c else ""))
        row.append(v)
    M.append(f"| {s} | "+" | ".join(row)+" |")
open("docs/responsibility-matrix.md","w").write("\n".join(M)+"\n")
print("ok")
