# Bug report template (Probe)
**Sources:** [D] Node.js test runner https://nodejs.org/api/test.html ; [D] Playwright Page API https://playwright.dev/docs/api/class-page ;
team protocol `docs/team-protocol.md` and owners in `docs/responsibility-matrix.md` (routing goes through the orchestrator, Atlas).

Rules: one bug per report; evidence is **real command output** (never paraphrased "it fails"); the owner agent is chosen from the
responsibility matrix, not by who found it; a bug is closed only after the retest output is attached and a regression test exists.

```markdown
## BUG-<yyyymmdd>-<nn>: <one-line symptom, user-visible terms>
Severity: blocker | major | minor | cosmetic        Area: vision | worker | db | ui | a11y | stats | deploy | docs
Found by: <agent> on <date>  ·  Build/commit: <git short sha>  ·  Env: node vX, Chromium vY (Playwright), OS

### Steps to reproduce (minimal)
1. <exact command or UI steps>
2. …
### Expected  (cite the requirement: test plan id, WCAG SC, CLAUDE.md invariant, doc section)
### Actual    (paste the real output / screenshot path / console error)
### Root cause (after investigation — the mechanism, not the symptom; label [measured]/[hypothesis])
### Owner agent  (from docs/responsibility-matrix.md)  ·  Reviewers
### Fix  (what changed, files, why this fixes the root cause)
### Regression test  (file + test name that fails before the fix and passes after)
### Retest  (command + real output, date, environment)   Status: open | fixed-awaiting-retest | closed | won't-fix (reason)
```

---

## Worked example (real — found while building these knowledge folders, 2026-12-03)

## BUG-20261203-01: Light-theme control borders too faint against the page background
Severity: major (accessibility, WCAG 2.2 AA failure)  Area: a11y / design tokens
Found by: contrast gate `knowledge/ui-designer-apple-liquid-glass/examples/03-contrast-check.mjs` · Env: node v22.23.5

### Steps to reproduce
1. `node knowledge/ui-designer-apple-liquid-glass/examples/03-contrast-check.mjs` with `--border-strong: #8e8e93` in the light block.
### Expected
Non-text UI boundaries ≥ 3:1 against adjacent colours — WCAG 2.2 SC 1.4.11 Non-text Contrast (Level AA).
### Actual
```
FAIL  light border-strong vs bg (non-text)              2.99:1 (min 3)
51/52 pairs pass            (exit code 1)
```
### Root cause [measured]
`#8e8e93` (an Apple-like mid grey) was picked by eye. It passes against `--surface` (#ffffff, 3.26:1), but controls also sit
directly on `--bg` (#f5f5f7); its lower luminance difference drops the ratio to 2.99:1 — just under 3:1 (no rounding up).
### Owner agent
ui-designer-apple-liquid-glass (Sable) — owns colour tokens. Reviewer: ux-designer-apple-hig (Wren); retest: qa-engineer (Probe).
### Fix
Light `--border-strong` → `#7c7c80`; dark value unchanged (5.22:1 / 6.44:1). Token values are now chosen by running the gate,
not by eye.
### Regression test
The contrast script itself is the gate (exit code 1 on any FAIL); its `NONTEXT_PAIRS` includes `['border-strong', 'bg']`.
### Retest
```
PASS  light border-strong vs surface (non-text)         4.16:1 (min 3)
PASS  light border-strong vs bg (non-text)              3.82:1 (min 3)
52/52 pairs pass            (exit code 0)
```
Status: closed (2026-12-03).
