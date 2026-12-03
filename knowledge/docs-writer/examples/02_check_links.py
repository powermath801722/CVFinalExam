#!/usr/bin/env python3
"""Example 02 - relative-link checker for Markdown docs (standard library only).

Usage:  python3 02_check_links.py [DOCS_DIR ...]      (default: <repo>/docs)
Checks every inline link/image `[text](target)` and reference definition `[id]: target` in *.md files:
  * http(s)/mailto/data links are SKIPPED (not checked: no network access is assumed);
  * relative file targets must exist (resolved against the linking file's folder);
  * `#fragment` parts are checked against GitHub-style heading slugs of the target .md file (approximation).
Text inside fenced code blocks and inline code spans is ignored.
Exit code 1 if anything is broken, else 0. Read-only: it never edits files.
Sources: [D] CommonMark links https://spec.commonmark.org/0.31.2/#links ;
         [D] GitHub relative links / section links (basic writing and formatting syntax docs).
"""
import os, re, sys
from urllib.parse import unquote

INLINE = re.compile(r'!?\[(?:[^\]\\]|\\.)*\]\(\s*<?([^)\s>]+)>?(?:\s+"[^"]*")?\s*\)')
REFDEF = re.compile(r'^\s{0,3}\[[^\]]+\]:\s*<?(\S+?)>?(?:\s+.*)?$', re.M)
FENCE = re.compile(r'^(```|~~~).*?^\1\s*$', re.M | re.S)
CODESPAN = re.compile(r'`[^`\n]*`')
HEADING = re.compile(r'^\s{0,3}#{1,6}\s+(.*?)\s*#*\s*$', re.M)
SKIP = ('http://', 'https://', 'mailto:', 'data:', 'ftp://')

def strip_code(text):
    return CODESPAN.sub('', FENCE.sub('', text))

def slug(heading):
    """GitHub-like anchor: lower-case, drop punctuation except - and _, spaces -> '-'."""
    h = re.sub(r'<[^>]+>', '', heading).strip().lower()
    h = re.sub(r'[^\w\- ]', '', h)          # \w is Unicode-aware, so letters like 'é' and digits survive
    return h.replace(' ', '-')

_anchor_cache = {}
def anchors(path):
    if path not in _anchor_cache:
        seen, out = {}, set()
        with open(path, encoding='utf-8') as f:
            for h in HEADING.findall(strip_code(f.read())):
                s = slug(h); n = seen.get(s, 0); seen[s] = n + 1
                out.add(s if n == 0 else f'{s}-{n}')
        _anchor_cache[path] = out
    return _anchor_cache[path]

def check_file(md):
    problems, n = [], 0
    with open(md, encoding='utf-8') as f:
        text = strip_code(f.read())
    targets = INLINE.findall(text) + REFDEF.findall(text)
    for t in targets:
        if t.lower().startswith(SKIP):
            continue
        n += 1
        path_part, _, frag = t.partition('#')
        dest = md if path_part == '' else os.path.normpath(os.path.join(os.path.dirname(md), unquote(path_part)))
        if not os.path.exists(dest):
            problems.append(f'missing file   {t}')
        elif frag and dest.endswith('.md') and unquote(frag).lower() not in anchors(dest):
            problems.append(f'missing anchor {t}')
    return n, problems

def main(dirs):
    total, broken = 0, 0
    files = sorted(os.path.join(d, x) for d in dirs for x in os.listdir(d) if x.endswith('.md'))
    for md in files:
        n, probs = check_file(md); total += n; broken += len(probs)
        for p in probs:
            print(f'BROKEN  {os.path.relpath(md)}: {p}')
    print(f'Checked {len(files)} files, {total} relative links; {broken} broken.')
    return 1 if broken else 0

if __name__ == '__main__':
    here = os.path.dirname(os.path.abspath(__file__))
    default = os.path.normpath(os.path.join(here, '..', '..', '..', 'docs'))
    sys.exit(main(sys.argv[1:] or [default]))
