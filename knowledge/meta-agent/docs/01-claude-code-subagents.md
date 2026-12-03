# Claude Code subagents — definition files, scopes, preloaded skills
**Sources:** [D] Create custom subagents https://code.claude.com/docs/en/sub-agents (read 2026-12-03 via Firecrawl) ;
[D] Skills https://code.claude.com/docs/en/skills ; repo `.claude/agents/*.md`, `tools/check_team.py`.

## File format [D]
A subagent is a Markdown file: YAML frontmatter between `---` markers (the opening `---` must be the **first line**), then the
body, which becomes the subagent's **system prompt**. Subagents receive that prompt plus basic environment details (e.g. working
directory), **not** the full Claude Code system prompt. Only `name` and `description` are required.

| Field | Notes (from the docs) |
|---|---|
| `name` | Unique id (≤ 256 chars, no `:` — reserved for plugin-scoped ids). Filename need not match. Hooks see it as `agent_type`. |
| `description` | When Claude should delegate to it. Claude auto-delegates based on this; "use proactively" encourages it. Keep short (combined descriptions over ~15,000 tokens trigger a startup warning). |
| `tools` | Comma-separated string or YAML list. **Omitted → inherits all tools available to subagents.** Use `skills`, not `Skill`, to preload skills. |
| `disallowedTools` | Removed from the inherited/listed pool; applied before `tools`. |
| `model` | `sonnet`, `opus`, `haiku`, `fable`, a full model id, or `inherit`; default: same model as the conversation that starts it. |
| `skills` | Skills whose **full content is injected at startup** (first 32 distinct names). Does not restrict access: unlisted skills can still be invoked via the Skill tool unless `Skill` is removed from tools. Skills with `disable-model-invocation: true` cannot be preloaded. |
| others | `permissionMode`, `maxTurns`, `mcpServers`, `hooks`, `memory` (`user`/`project`/`local`), `background`, `effort`, `isolation: worktree`, `color`, `initialPrompt`, `omitClaudeMd`, … |
* Field names are **camelCase** and must match exactly; unknown fields are **ignored silently** (check `claude --debug` logs).
* Files are skipped (with a debug-log entry) if: no `name` (treated as documentation), `name` without `description`, invalid
  `name`, unparsable YAML, or the `---` is not the first line.

## Scopes and precedence [D]
| Priority | Location | Scope |
|---|---|---|
| 1 | Managed settings | Organisation |
| 2 | `--agents` CLI JSON | Current session only |
| 3 | `.claude/agents/` | Project (check into git — our 16 agents live here) |
| 4 | `~/.claude/agents/` | All the user's projects |
| 5 | Plugin `agents/` | Where the plugin is enabled (no `hooks`/`mcpServers`/`permissionMode`) |
Same `name` in two places → the higher-priority location wins. Project agents are discovered walking up from the working directory.
Claude Code watches `.claude/agents/` and picks up edits within seconds (restart still needed for `--add-dir` folders). CLAUDE.md's
note "agents defined in a session are loaded at the start of the next session" is therefore conservative [U: depends on version].

## Delegation behaviour relevant to Atlas [D]
* Explicit invocation: name the subagent in natural language, `@`-mention it, or run the whole session as it (`--agent`).
* **Parallel research pattern:** spawn several subagents for independent investigations; Claude synthesises their results.
  **Chain pattern:** run subagents in sequence, passing relevant context from one result to the next.
* A subagent starts **without the conversation history** (unless it is a fork) — the delegation message must carry everything needed.
* Subagents can spawn subagents up to 3 layers deep by default; at least 20 can run concurrently by default (configurable).
* Background subagents get a narrower built-in tool set; `AskUserQuestion` is removed from every subagent → experts cannot ask the
  user, which matches our protocol (only Atlas talks to the user).

## How this repo uses it [measured]
Each `.claude/agents/<id>.md` has `name`, `description` and a `skills:` YAML list (no `tools`, so tools are inherited);
`tools/check_team.py` verifies name, skills list vs `tools/team_data.py`, skill files, optional `model`, and non-empty knowledge folders.
