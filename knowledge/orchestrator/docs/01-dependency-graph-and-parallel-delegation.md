# Planning as a dependency graph and delegating in parallel
**Sources:** [D] Claude Code subagents https://code.claude.com/docs/en/sub-agents ("Run parallel research", "Chain subagents",
"Concurrent subagent limit", nested subagents) ; [D] docs/team-protocol.md §2 ; [D] docs/responsibility-matrix.md ; CLAUDE.md "Agent organisation".

## 1. Build the graph before delegating [R]
* **Node = task** with: owner (one agent, from the responsibility matrix), inputs (files/decisions it needs), outputs (files),
  acceptance criteria (doc 03), reviewers.
* **Edge = real data dependency**: B needs a file or decision A produces. "Would be nice to see first" is not an edge.
* Compute **stages** by topological order: stage k = every task whose inputs are all produced by stages < k. Everything in a stage
  is launched together. Interface contracts (function signatures, message formats, schema) are made explicit early so that
  implementers can work in parallel against the contract instead of waiting for the implementation.
* Keep the critical path visible (longest chain); put the best reviewers on it and keep it free of optional work.

## 2. Parallel delegation mechanics [D → R]
* Claude Code supports spawning several subagents for independent work and synthesising their results, and chaining subagents
  where one's output feeds the next [D]. Protocol §2.3: **all ready experts are launched in the same turn — multiple Agent
  tool calls in one message**; dependent tasks wait only for their inputs.
* Each subagent starts **without the conversation history** [D]. The delegation message must be self-contained: goal, files to read
  (CLAUDE.md, roster, relevant docs and knowledge folder), exact deliverables and paths, acceptance criteria, evidence rules, what
  NOT to touch (other owners' files), and how to report (files + run results).
* Limits [D]: at least 20 concurrent subagents by default; nesting up to 3 layers by default. Our widest stage has 7–8 experts, well
  within the default. Experts should not spawn their own subagents for owned deliverables (keeps hand-offs visible to Atlas).
* Experts have no `AskUserQuestion` tool in subagent context [D] → questions come back to Atlas, who asks the user if needed.
* Results return into Atlas's context; ask for **concise reports** (paths, pass/fail, key numbers, open questions) to save context.

## 3. Avoiding collisions [R]
* One owner per file; parallel experts write to disjoint paths (e.g. each writes only `knowledge/<own-id>/`).
* Shared modules (e.g. `js/vision/pipeline.js`) have one owner; others propose changes via Atlas.
* No `git commit` from experts during a parallel stage; Atlas commits once the stage is accepted.
* For risky parallel code edits, `isolation: worktree` in a subagent definition gives each its own git worktree [D].
