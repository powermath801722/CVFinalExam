#!/usr/bin/env python3
"""Example 02 - knowledge-folder quality audit (standard library only, read-only).

Usage: python3 02_audit_knowledge.py [KNOWLEDGE_DIR]     (default: <repo>/knowledge)
For every knowledge/<agent>/ folder (folders starting with '_' are shared helpers and skipped):
  FAIL  docs/ missing or without any .md note
  FAIL  a docs note whose first 6 lines contain no '**Sources:**' line, or whose Sources line(s) contain no http(s) link
  FAIL  examples/ missing or empty
  WARN  a docs note with no evidence label ([E], [D], [R], [H], [U] or [measured]) anywhere
  WARN  fewer than 2 docs notes, or more than 4 (the Step-7 brief asks for 2-4 notes and 2-3 examples)
  WARN  agent folder whose name has no matching .claude/agents/<name>.md
Exit code 1 if any FAIL. The Sources block may wrap onto following lines; lines up to the first blank line or heading count.
"""
import os, re, sys

LINK = re.compile(r'https?://\S+')
LABEL = re.compile(r'\[(E|D|R|H|U|measured)\b')

def sources_block(lines):
    """Return the text of the **Sources:** block within the first 6 lines (it may wrap), or None."""
    for i, line in enumerate(lines[:6]):
        if line.lstrip().startswith('**Sources:**') or line.lstrip().startswith('**Sources '):
            block = [line]
            for nxt in lines[i + 1:]:
                if not nxt.strip() or nxt.lstrip().startswith(('#', '*', '|', '-', '1.')):
                    break
                block.append(nxt)
            return ' '.join(block)
    return None

def audit(kdir):
    repo = os.path.dirname(os.path.abspath(kdir))
    fails = warns = 0
    agents = sorted(d for d in os.listdir(kdir) if os.path.isdir(os.path.join(kdir, d)) and not d.startswith(('_', '.')))
    for a in agents:
        res = []
        docs, ex = os.path.join(kdir, a, 'docs'), os.path.join(kdir, a, 'examples')
        notes = sorted(f for f in os.listdir(docs) if f.endswith('.md')) if os.path.isdir(docs) else []
        exs = [f for f in os.listdir(ex) if not f.startswith('.')] if os.path.isdir(ex) else []
        if not notes: res.append('FAIL docs/ has no .md notes')
        if not exs: res.append('FAIL examples/ missing or empty')
        if notes and not 2 <= len(notes) <= 4: res.append(f'WARN {len(notes)} docs notes (brief: 2-4)')
        if exs and not 2 <= len(exs) <= 3: res.append(f'WARN {len(exs)} examples (brief: 2-3)')
        if not os.path.exists(os.path.join(repo, '.claude', 'agents', a + '.md')):
            res.append('WARN no matching .claude/agents/%s.md' % a)
        for n in notes:
            with open(os.path.join(docs, n), encoding='utf-8') as f:
                text = f.read()
            block = sources_block(text.splitlines())
            if block is None: res.append(f'FAIL {n}: no **Sources:** line in first 6 lines')
            elif not LINK.search(block): res.append(f'FAIL {n}: Sources line has no http(s) link')
            if not LABEL.search(text): res.append(f'WARN {n}: no evidence label')
        f_ = sum(r.startswith('FAIL') for r in res); w_ = sum(r.startswith('WARN') for r in res)
        fails += f_; warns += w_
        print(f"{'FAIL' if f_ else 'OK  '} {a:32s} notes={len(notes)} examples={len(exs)}")
        for r in res: print('      ' + r)
    print(f'AUDIT {"FAIL" if fails else "PASS"}: {len(agents)} agent folders, {fails} fail(s), {warns} warning(s)')
    return 1 if fails else 0

if __name__ == '__main__':
    here = os.path.dirname(os.path.abspath(__file__))
    sys.exit(audit(sys.argv[1] if len(sys.argv) > 1 else os.path.normpath(os.path.join(here, '..', '..'))))
