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

# Reviewer sets: docs/responsibility-matrix.md is canonical (audit M10); team_data, agent files and roster must match it.
names={a['id']:a['name'] for a in T.AGENTS}; by_name={v:k for k,v in names.items()}
mat=open(os.path.join(root,"docs/responsibility-matrix.md")).read().split("## RACI")[0]
matrix={}
for row in re.findall(r"^\| (?!Subsystem|---)(.+) \|$",mat,re.M):
    c=[x.strip() for x in row.split(" | ")]
    owner=re.search(r"`([\w-]+)`",c[1]).group(1)
    matrix[owner]=sorted(by_name[n.strip()] for n in c[3].split(","))
for a in T.AGENTS:
    exp=matrix.get(a['id'])
    if exp is None: print("not in matrix",a['id']); ok=False; continue
    if sorted(a['reviewers'])!=exp: print("reviewers differ from matrix",a['id'],sorted(a['reviewers']),"!=",exp); ok=False
    af=open(os.path.join(root,".claude/agents",a['id']+".md")).read()
    m=re.search(r"independently reviewed by: (.+?)\.",af)
    got=sorted(x.strip() for x in m.group(1).split(",")) if m else None
    if got!=sorted(a['reviewers']) and got!=sorted(names[r] for r in a['reviewers']) and got!=sorted(names[r]+" ("+r+")" for r in a['reviewers']): print("agent file reviewer line differs",a['id'],got); ok=False
if len(matrix)!=len(T.AGENTS): print("matrix rows",len(matrix),"!= agents",len(T.AGENTS)); ok=False
print("TEAM CHECK", "PASS" if ok else "FAIL"); sys.exit(0 if ok else 1)
