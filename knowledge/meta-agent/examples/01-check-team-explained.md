# Example 01 — what `tools/check_team.py` checks, and recorded runs
**Sources:** [D] Claude Code subagents (frontmatter `name`, `skills`, `model`) https://code.claude.com/docs/en/sub-agents ;
[D] skills (`.claude/skills/<name>/SKILL.md`, `name` field) https://code.claude.com/docs/en/skills ; repo `tools/check_team.py`, `tools/team_data.py`.

Run: `python3 tools/check_team.py` (exit 0 = PASS, 1 = FAIL). `tools/team_data.py` is the single source of truth (16 agents, 24 skills).

## Line-by-line meaning
| Check in the script | Why it matters [D/R] |
|---|---|
| `.claude/agents/<id>.md` frontmatter contains `name: <id>` | `name` is required; a file without it is treated as documentation and **not loaded** [D]. |
| The `skills:` YAML list (`^  - name$` lines) equals `team_data` skills, **in order** | Preloaded skills are injected in full at startup [D]; a drift means an expert silently lacks (or gains) knowledge. |
| Each listed skill has `.claude/skills/<s>/SKILL.md` | A missing skill cannot be preloaded. |
| If `model:` is present it equals `team_data` model | Prevents a hand-edited file from running on an unintended model. Absent → inherits the parent's model [D]. |
| If `knowledge/<id>/` exists, `docs/` and `examples/` are non-empty | Catches half-built knowledge folders (Step 7). |
| Every skill's SKILL.md frontmatter has `name: <s>` | Keeps `/name` and preloading names aligned. |

## Known blind spots (Kestrel review, not fixed here) [R]
* `os.listdir(knowledge/<id>/docs)` raises `FileNotFoundError` if an agent folder exists without a `docs/` or `examples/` subfolder
  (crash instead of a clean FAIL).
* `fm = t.split("---")[1]` assumes the opening `---` is the first line; Claude Code itself requires that too [D], but the script
  does not report it explicitly.
* It does not check `description` (required by Claude Code [D]), Sources lines, or evidence labels → see example 02.
* The `skills` regex expects exactly two-space indentation; a valid YAML list indented differently would be reported as a mismatch.

## Recorded runs (2026-12-03)
**Run 1** — while the meta-agent and orchestrator folders had just been created (empty):
```
empty /home/user/CVFinalExam/tools/../knowledge/orchestrator docs
empty /home/user/CVFinalExam/tools/../knowledge/orchestrator examples
empty /home/user/CVFinalExam/tools/../knowledge/meta-agent docs
empty /home/user/CVFinalExam/tools/../knowledge/meta-agent examples
TEAM CHECK FAIL
```
exit=1 — expected: the folders were being built in this step.

**Run 2** — after the five Step-7 folders (netlify-deploy, ml-evaluation-expert, docs-writer, meta-agent, orchestrator) were written:
```
TEAM CHECK PASS
```
exit=0.
