# Markdown and link hygiene
**Sources:** [D] CommonMark spec 0.31.2 https://spec.commonmark.org/0.31.2/ ;
[D] GitHub "Basic writing and formatting syntax" (relative links, section links) https://docs.github.com/en/get-started/writing-on-github/getting-started-with-writing-and-formatting-on-github/basic-writing-and-formatting-syntax ;
[measured] example 02 run on docs/ (2026-12-03).

## Rules [R unless marked]
1. **Relative links between repo files** — `[validation protocol](23-validation-protocol.md)`, never an absolute
   `github.com/.../blob/main/...` URL: relative links keep working on branches, forks, Deploy Previews and offline clones [D GitHub].
2. **Link text says where it goes** ("validation protocol", not "here"). Screen readers list links out of context.
3. **Section links** use GitHub's generated anchors: lower-case, punctuation removed, spaces → `-`, duplicates get `-1`, `-2` [D GitHub].
   Renaming a heading breaks inbound anchors → run the link checker after every heading edit.
4. **External links**: prefer DOIs (`https://doi.org/...`) and official documentation over blogs; record redirects (Netlify docs moved
   from `/routing/headers/` to `/manage/routing/headers/`; old links still redirect (checked 2026-12-03)).
5. **One H1 per file**, numbered docs keep their numeric prefix (`17-netlify-deployment.md`) — other docs and the in-app Resources
   page link to those names.
6. **Tables** need a header row and the delimiter row (`|---|`) [D CommonMark/GFM]; keep cells short, move prose below the table.
7. **Code**: fenced blocks with a language tag; commands must be copy-pasteable and actually run (record output when claiming a result).
8. **Images/figures**: alt text that states the finding, not "figure 1"; synthetic images are labelled synthetic in the caption.
9. **No secrets, no personal data** in docs or screenshots (CLAUDE.md data-privacy rule).

## Checking
* `python3 knowledge/docs-writer/examples/02_check_links.py [dir ...]` — checks relative file links and `#anchors` in `*.md`;
  skips http(s) links (no network in CI or the sandbox). Exit code 1 if anything is broken.
* Measured on `docs/` (32 Markdown files): **33 relative links, 0 broken**. External links are not checked by this script;
  check them manually or with a networked tool before release, and record results in docs/19b for citations.
* Limitation: the slug function approximates GitHub's (e.g. emoji and some Unicode punctuation may differ) — treat a
  "missing anchor" report as a prompt to look, not as proof.
