# Claude Code skills — SKILL.md, locations, invocation, preloading
**Sources:** [D] Extend Claude with skills https://code.claude.com/docs/en/skills (read 2026-12-03 via Firecrawl) ;
[D] Subagents → "Preload skills into subagents" https://code.claude.com/docs/en/sub-agents ; repo `.claude/skills/*/SKILL.md`.

## Where skills live [D]
| Location | Path | Loads in |
|---|---|---|
| Enterprise | `.claude/skills/<name>/SKILL.md` in managed settings dir | Whole organisation |
| Personal | `~/.claude/skills/<name>/SKILL.md` | All the user's projects on that machine (not cloud sessions) |
| **Project** | `.claude/skills/<name>/SKILL.md` | Sessions in this repo — commit it (our 24 skills) |
| Nested | `<subdir>/.claude/skills/...` | Sessions started in/below that subdir |
| Plugin | `<plugin>/skills/<name>/SKILL.md` | As `/plugin-name:skill-name` |
Older `.claude/commands/*.md` files still work but lack supporting files; prefer skills.

## Frontmatter [D]
All fields optional; `description` recommended. Field names are lower-case-hyphenated (except `when_to_use`); unknown names are ignored silently.
| Field | Meaning |
|---|---|
| `name` | Command name (defaults to the directory name). |
| `description` (+ `when_to_use`) | What/when; Claude uses it to decide when to load. Combined text truncated at 1,536 chars in the listing — key use case first. |
| `disable-model-invocation: true` | Only the user can run it (`/name`); description not in context; **cannot be preloaded into subagents**. |
| `user-invocable: false` | Only Claude can invoke it (background knowledge). |
| `allowed-tools` | Pre-approves tools for the invoking turn only; does not restrict tools. |
| `context: fork` + `agent` | Run the skill as a task in a subagent of that type (SKILL.md content becomes the task). |
| `model`, `effort`, `paths`, `hooks`, `arguments`, `argument-hint`, `shell`, `metadata`, `license`, `compatibility` | See the docs table. |

## Lifecycle and cost [D]
* In a normal session only **descriptions** are in context; the full SKILL.md loads when invoked and then **stays in context** for the
  rest of the conversation (not re-read) → keep bodies concise; every line is a recurring token cost.
* Subagents with a `skills:` list are different: the **full content is injected at startup**.
* Two directions: subagent + `skills` (subagent's body is the system prompt, skills are reference) vs. skill + `context: fork`
  (skill content is the task, agent type supplies the system prompt). A guideline-only skill with `context: fork` returns nothing useful.

## Audit rules for this repo [R]
1. Every skill named in an agent's `skills:` list exists at `.claude/skills/<name>/SKILL.md` with matching `name` (check_team.py).
2. No preloaded skill sets `disable-model-invocation: true` (it would silently not preload).
3. Descriptions start with the trigger ("Use when …") and stay well under 1,536 chars.
4. Skill bodies hold procedure + pointers; long reference material belongs in `knowledge/<agent>/docs/` (loaded on demand by reading).
5. Shared skills (e.g. `evidence-standards`, used by all 16) must stay short — they are injected into every expert at startup.

## Measured state of `.claude/skills/` (2026-12-03)
24 SKILL.md files; **0** set `disable-model-invocation` (so all can be preloaded); longest `description` = 163 characters (limit 1,536).
