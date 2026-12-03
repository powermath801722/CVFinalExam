"""Step 8 generator: docs/agent-brains.md from tools/team_data.py."""
import sys, os; sys.path.insert(0, os.path.dirname(__file__)); import team_data as T
EVID={"opus":"Weighs measured repo evidence > peer-reviewed > official docs; challenges other experts' claims; states uncertainty.",
"sonnet":"Follows official docs and the research library; flags conflicts to Atlas rather than resolving scientific disputes alone.",
"haiku":"Uses only reviewed project documents; never introduces new scientific claims."}
L=["# Agent brains — models, names, personalities","",
"## Model allocation strategy",
"* **opus (8 agents)** — the orchestrator and every role where a subtle error silently corrupts scientific results or crashes the app:",
"  OpenCV.js pipeline, Wasm memory/workers, microscopy/segmentation choice, morphology mathematics, validation, statistics.",
"* **sonnet (6 agents)** — substantial engineering and design with established guidance: IndexedDB, frontend, UI, UX, QA, ML evaluation, meta-agent.",
"* **haiku (2 agents)** — bounded, reviewed jobs: Netlify configuration (reviewed by Forge) and documentation upkeep (reviewed by Verity/Atlas).",
"* No model was downgraded on cost grounds where reasoning risk is high. A model choice does **not** guarantee correctness — every",
"  deliverable is still peer-reviewed and tested (docs/team-protocol.md).",
"* To change a brain: edit `model:` in `tools/team_data.py`, run `python3 tools/gen_agents.py && python3 tools/gen_brains.py && python3 tools/check_team.py`.","",
"| Agent | Name | Model | Why this model | Personality | Knowledge folder |","|---|---|---|---|---|---|"]
for a in T.AGENTS:
    L.append(f"| `{a['id']}` | {a['name']} | **{a['model']}** | {a['why']} | {a['personality']} | [knowledge/{a['id']}/](../knowledge/{a['id']}/) |")
L+=["","## Risk, research depth and evidence evaluation","","| Name | Responsibility risk | Expected research depth | How it evaluates evidence |","|---|---|---|---|"]
from gen_agents import DEPTH
for a in T.AGENTS: L.append(f"| {a['name']} | {a['risk']} | {DEPTH[a['model']]} | {EVID[a['model']]} |")
c={m:sum(a['model']==m for a in T.AGENTS) for m in ("opus","sonnet","haiku")}
L[3]=L[3].replace("(8 agents)",f"({c['opus']} agents)"); L[5]=L[5].replace("(6 agents)",f"({c['sonnet']} agents)"); L[6]=L[6].replace("(2 agents)",f"({c['haiku']} agents)")
open(os.path.join(os.path.dirname(__file__),"..","docs","agent-brains.md"),"w").write("\n".join(L)+"\n"); print(c)
