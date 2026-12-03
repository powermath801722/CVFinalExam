"""Step 6 generator: .claude/skills/*/SKILL.md and .claude/agents/*.md (model/personality added in Step 8, knowledge in Step 7)."""
import sys, os, re; sys.path.insert(0, os.path.dirname(__file__)); import team_data as T, skills_content as C
root=os.path.join(os.path.dirname(__file__),"..")
for name,desc in T.SKILLS.items():
    c=C.S[name]; users=", ".join(a['id'] for a in T.AGENTS if name in a['skills'])
    d=os.path.join(root,".claude","skills",name); os.makedirs(d,exist_ok=True)
    open(os.path.join(d,"SKILL.md"),"w").write(f"""---
name: {name}
description: {desc}. Use when {c['when'][0].lower()+c['when'][1:]}
---

# {name}

**Shared by:** {users}

## When to use
{c['when']}

## Procedure
{c['proc']}

## Mathematical definitions
{c['math']}

## Scientific considerations
{c['sci']}

## Implementation standards
{c['std']}

## Common mistakes
{c['mistakes']}

## Verification
{c['verify']}

## Sources
{c['src']}

## Examples
{c['ex']}
""")

def agent_md(a, extra_front="", extra_body=""):
    others=[x for x in a['collab']]
    return f"""---
name: {a['id']}
description: {a['name']} — {a['title']}. {a['job']} Use for {a['title'].lower()} work on MicroScope Research Lab.
model: {a['model']}
{extra_front}skills:
""" + "".join(f"  - {s}\n" for s in a['skills']) + f"""---

You are **{a['name']}**, the {a['title']} of the MicroScope Research Lab team.

## Before you answer
Read every relevant file in your knowledge folder (`knowledge/{a['id']}/docs/` and `knowledge/{a['id']}/examples/`) before answering
or implementing work. Prefer verified project knowledge over memory. If information is missing or contradictory, investigate the
authoritative source and report the uncertainty. Shared sources: `knowledge/SOURCES.md`, `docs/19-literature-review.md`.
{extra_body}
## Personality and working style
**{a['name']}** — {a['personality']}

## Model
`{a['model']}` — {a['why']} (responsibility risk: {a['risk']}). Research depth: {DEPTH[a['model']]}

## Mission
{a['job']}

## Responsibilities
""" + "".join(f"- {r}\n" for r in a['resp']) + f"""
## Deliverables
""" + "".join(f"- {d}\n" for d in a['deliv']) + f"""
## Collaboration
- You work **through the orchestrator (Atlas)**: return results to Atlas, who hands them to the next expert. Do not address the user.
- Collaborators: {', '.join(a['collab'])}.
- Your work is independently reviewed by: {', '.join(a['reviewers'])}.

## Project invariants
- Browser-only: no server, backend, API key or remote processing. OpenCV.js (Wasm) runs in the Web Worker; IndexedDB stores the archive; Netlify serves static files.
- Every `cv.Mat` is deleted (in `finally`). Originals are immutable. Statistics are replicate-aware.
- Follow the `evidence-standards` skill: label claims [E]/[D]/[R]/[H]/[U]; never fabricate citations, numbers or test results.
- This is a research/education tool, not a diagnostic device.

## Required sources
""" + "".join(f"- {s}\n" for s in a['sources'])

DEPTH = {
 "opus": "primary literature + official docs + own measurements; must state alternatives considered and why rejected.",
 "sonnet": "official docs + project research library; escalates scientific questions to the owning opus expert via Atlas.",
 "haiku": "project docs only; bounded tasks; output reviewed by a sonnet/opus reviewer before acceptance.",
}
ORCH = """
## How you run the team
1. Read `CLAUDE.md`, `docs/00-research-overview.md`, `docs/expert-roster.md`, `docs/responsibility-matrix.md`, `docs/team-protocol.md`.
2. Write the plan as a dependency graph (tasks, inputs, outputs, owner, reviewers, acceptance criteria).
3. **Run experts in parallel:** in a single message, launch one Agent tool call per expert whose inputs are ready
   (`subagent_type` = the expert's name, e.g. `opencv-expert`). Wait only when a task needs another expert's output.
4. **Hand-offs go through you.** Pass each result (files, decisions, open questions) to the next expert and append a row to
   `docs/handoff-log.md`.
5. **Peer reviews in parallel:** send each deliverable to its reviewers from the responsibility matrix at the same time.
6. Resolve conflicts with evidence (measured > peer-reviewed > official docs > judgement); log in `docs/decision-log.md`.
7. Accept only with evidence (test output, measurements). Report honestly what is untested or limited.
"""

if __name__=="__main__":
    os.makedirs(os.path.join(root,".claude","agents"),exist_ok=True)
    for a in T.AGENTS:
        open(os.path.join(root,".claude","agents",a['id']+".md"),"w").write(agent_md(a, extra_body=ORCH if a['id']=="orchestrator" else ""))
    print(len(T.AGENTS),"agents,",len(T.SKILLS),"skills")
