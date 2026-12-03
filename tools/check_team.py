"""Meta-agent consistency check: agents ↔ roster ↔ skills ↔ knowledge folders."""
import os, re, sys
sys.path.insert(0, os.path.dirname(__file__)); import team_data as T
root=os.path.join(os.path.dirname(__file__),".."); ok=True
for a in T.AGENTS:
    p=os.path.join(root,".claude/agents",a['id']+".md"); t=open(p).read()
    fm=t.split("---")[1]
    if f"name: {a['id']}" not in fm: print("bad name",a['id']); ok=False
    sk=re.findall(r"^  - (\S+)$",fm,re.M)
    if sk!=a['skills']: print("skills mismatch",a['id']); ok=False
    for s in sk:
        if not os.path.exists(os.path.join(root,".claude/skills",s,"SKILL.md")): print("missing skill",s); ok=False
    m=re.search(r"^model: (\w+)$",fm,re.M)
    if m and m.group(1)!=a['model']: print("model mismatch",a['id']); ok=False
    kd=os.path.join(root,"knowledge",a['id'])
    if os.path.isdir(kd):
        for sub in ("docs","examples"):
            if not os.listdir(os.path.join(kd,sub)): print("empty",kd,sub); ok=False
for s in T.SKILLS:
    t=open(os.path.join(root,".claude/skills",s,"SKILL.md")).read()
    if f"name: {s}" not in t.split("---")[1]: print("bad skill name",s); ok=False
print("TEAM CHECK", "PASS" if ok else "FAIL"); sys.exit(0 if ok else 1)
