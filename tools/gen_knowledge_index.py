"""Builds knowledge/README.md (index) and knowledge/SOURCES.md (source registry) from the knowledge folders."""
import os, re, collections
root=os.path.join(os.path.dirname(__file__),"..","knowledge")
agents=sorted(d for d in os.listdir(root) if os.path.isdir(os.path.join(root,d)) and not d.startswith("_"))
idx=["# Knowledge libraries","","Every agent reads its folder before answering (see the *Before you answer* section of each `.claude/agents/<id>.md`).",
"Each folder: `docs/` = reference notes with source links; `examples/` = worked examples (executable ones were run — outputs recorded in the notes or file headers).",
"Shared helper: `_shared/load-opencv.cjs` (loads `vendor/opencv-4.12.0/opencv.js` in Node). Source registry: [SOURCES.md](SOURCES.md).","",
"| Agent | Notes | Examples |","|---|---|---|"]
src=collections.defaultdict(set)
for a in agents:
    d=[f for f in sorted(os.listdir(os.path.join(root,a,"docs"))) if f.endswith(".md")] if os.path.isdir(os.path.join(root,a,"docs")) else []
    e=sorted(os.listdir(os.path.join(root,a,"examples"))) if os.path.isdir(os.path.join(root,a,"examples")) else []
    idx.append(f"| `{a}` | "+"<br>".join(f"[{f}]({a}/docs/{f})" for f in d)+" | "+"<br>".join(f"[{f}]({a}/examples/{f})" for f in e)+" |")
    for f in d:
        for u in re.findall(r"https?://[^\s)\]>|`'\"]+",open(os.path.join(root,a,"docs",f)).read()):
            u=u.rstrip(".,;")
            if u in ("https://doi.org/","http://www.w3.org/2000/svg"): continue  # syntax examples, not sources
            src[u].add(a)
def kind(u):
    if "doi.org" in u: return "Peer-reviewed (DOI) [E]"
    if any(k in u for k in ("developer.mozilla","docs.opencv","webassembly.org","docs.netlify","developer.chrome","developer.apple","w3.org","code.claude.com","playwright.dev","nodejs.org","onnxruntime")): return "Official documentation [D]"
    return "Other authoritative / dataset / vendor [D/R]"
S=["# Source registry","","All URLs cited in `knowledge/*/docs`, grouped by evidence type, with the agents that use them.",
"Peer-reviewed items were verified against Crossref/publisher pages (see `docs/19b-citation-verification-log.md`).",""]
for k in ["Peer-reviewed (DOI) [E]","Official documentation [D]","Other authoritative / dataset / vendor [D/R]"]:
    S+=[f"## {k}","","| URL | Used by |","|---|---|"]+[f"| <{u}> | {', '.join(sorted(src[u]))} |" for u in sorted(src) if kind(u)==k]+[""]
open(os.path.join(root,"README.md"),"w").write("\n".join(idx)+"\n"); open(os.path.join(root,"SOURCES.md"),"w").write("\n".join(S)+"\n")
print(len(agents),"agents,",len(src),"unique sources")
