# Claude Code specifics

The only reference of this skill that depends on Claude Code. Verified on 2026-12-01/02 with Claude Code 2.1.33x (terminal and desktop app); re-check after a major upgrade.

## Reviewer agent

- Plugin agents accept `name`, `description`, `model`, `effort`, `tools`, `disallowedTools`, `skills`, `color`, `maxTurns`, `memory`, `background`, `isolation` and `experimental.cacheTtl`; `hooks`, `mcpServers`, `permissionMode` and `initialPrompt` are ignored.
- `skills: [odg]` preloads the skill only when it is found in `~/.claude/skills/` or `<project>/.claude/skills/`; otherwise Claude Code logs a warning and the agent runs without it (the reviewer then replies `BLOCKED`).
- A fresh reviewer starts at about 9k tokens (system prompt, tools, the `odg` skill). An agent installed while a session runs is offered in that session without a restart.
- Launched with defaults, the Agent tool may run the reviewer in the background (seen on 2.1.334, `requestShape: background`, while the previous run got the foreground). In `claude -p` the main turn then ends and the reviewer is interrupted about 10 minutes later. The developer passes `run_in_background: false`, and the agent sets `background: false`.
- Cost is mostly cache reads: every turn reads the whole context again, so a review of 49 sequential turns growing to 178k cost about US$3 (2026-12-02). Parallel tool calls in one turn are the lever.

## QA agent

- `agents/qa.md` declares `model: sonnet` (level `light`); the developer passes `model: "opus"` on the Agent call at level `full`: the Agent tool's `model` outranks the agent's frontmatter.
- Its hooks see `agent_type` `odg-team:qa`; `scripts/agent-guard.ts` keeps its writes to tests, `.odg/` and temporary files, and refuses package installs and Git changes.
- Measured on a one-repository defect (2026-12-13, `claude -p`, same card): level `none` US$4.34 in 11 min (developer and two reviews); level `full` US$5.20 in 16 min, of which the QA call (Opus, 44 turns) was US$1.93 and it spared the second review. A `light` call is not measured yet.

## Prompt cache

- Main conversation: `promptCacheTtl` (or `CLAUDE_CODE_PROMPT_CACHE_TTL`); unset is 1 hour on a subscription within its limits, 5 minutes on an API key.
- Subagents: `subagentPromptCacheTtl` (or `CLAUDE_CODE_SUBAGENT_PROMPT_CACHE_TTL`); unset is 5 minutes. A plugin agent may set `experimental.cacheTtl`, used only when neither is set.
- The developer waits for the reviewer in the foreground; a review longer than the main TTL makes the developer's next call write its context again.

## Hooks

- A hook fired inside a subagent receives `agent_id` and `agent_type` (`odg-team:reviewer` for the reviewer); in the main conversation both are absent. Plugin hooks live in `hooks/hooks.json`; a plugin agent's own `hooks` key is ignored.
- Plugins cannot ship allow rules. `scripts/script-approval.ts` (PreToolUse) returns `allow` only for the calls its header lists; deny rules still win, and everything else the developer runs follows the session's rules.
- `scripts/agent-guard.ts` (PreToolUse) denies the reviewer's writes outside `.odg/` and the QA agent's writes outside tests, `.odg/` and temporary files; `scripts/agent-guard.sh` starts it only for those agents.
- A PreToolUse hook that times out or exits non-zero lets the call run unless the handler sets `"onFailure": "block"` (verified on 2.1.353); the guard sets it. Under memory pressure a 10 s timeout took minutes to fire (2026-12-18). `if` (one permission rule per handler, such as `Bash(bun *)`) keeps a hook from starting for other calls.

## Commands

- The commands read files by path through `${CLAUDE_PLUGIN_ROOT}`, which is expanded in command bodies only, not in files read later. For a marketplace added from a local directory it is the checkout (`<repo>/plugins/odg-team`): files read by path change as soon as they are saved.
- The task (an id, a tracker key or URL, a file path or the task text) arrives as `$ARGUMENTS`; a `$1` with a single argument stays literal.
- A command's `allowed-tools` pre-approve, they do not restrict, and only during the turn the command runs. `Edit(.odg/**)` is relative to the working directory and also covers Write; `Read(/${CLAUDE_PLUGIN_ROOT}/**)` is an absolute rule. Reads outside the working directory (the plugin, `~/.agents/skills/odg`) are denied in a headless run without one.
- `start` decides its path from the *Status* row of `refinement.md` alone (one search, not a read). The session may have no Grep or Glob tool; the model then uses `grep` and `ls` through Bash.
- Questions go through `AskUserQuestion`, up to 4 per call; the tool adds the free-text option. Headless runs (`claude -p`) have no `AskUserQuestion`: the analyst asks in a message and ends the turn, and `claude -p --resume <session> "<answer>"` continues it.
- Account connectors' tools are deferred and their prefix differs per host (`mcp__<uuid>__` in the desktop app, `mcp__claude_ai_<Name>__` in the terminal): list both in `tracker_connector`, load them with one ToolSearch call. Without `tracker_connector`, the analyst finds the connector by the host or tracker name with ToolSearch, only when the task is a tracker reference.

## Opening the development chat

`refine` opens it (the call is in `commands/refine.md`).

- **Desktop:** `start_session` needs a one-sentence `background` in a fresh session. Verified on 2.1.331 that the command runs as the first message; not re-verified since `background` became required; `effort: "low"` not verified.
- **Terminal:** a session cannot open another terminal session.

## Measuring a run

- Headless: `claude -p "/odg-team:start <card>" --permission-mode auto --output-format stream-json --verbose`. The final `result` event's `total_cost_usd` and `modelUsage` include the subagents. `total_cost_usd` of a resumed run is the session's running total.
- `CLAUDE_CODE_DISABLE_AUTO_MEMORY=1` keeps the user's auto-memory out of a test run. `--bare` would also skip plugins and hooks.

## Not to use

- A fork of the developer for the work, or a pre-built base file: measured on 2026-12-02, a 124k-token base carried on every call made a card cost US$27 and take 71 min; a plain chat reading on demand did the same card for about US$8 in 29 min.
- Agent teams (`CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS`): while teams are on, a named subagent launches as a teammate. Keep it off.
