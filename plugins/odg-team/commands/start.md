---
allowed-tools:
  - Read(/${CLAUDE_PLUGIN_ROOT}/**)
  - Read(~/.agents/skills/odg/**)
  - Read(~/.claude/skills/odg/**)
  - Read(.odg/**)
  - Edit(.odg/**)
  - Write(.odg/**)
  - Bash(bun "${CLAUDE_PLUGIN_ROOT}/skills/odg-team/scripts/route.ts":*)
  - Bash(bun "${CLAUDE_PLUGIN_ROOT}/skills/odg-team/scripts/check.ts":*)
argument-hint: <task id> [instruction]
description: Develop a task already refined with /odg-team:refine, with clean-context QA and review and the fixes, ending in a report
disable-model-invocation: true
---

Develop the task `$ARGUMENTS` with odg-team. Talk to the person in Portuguese. The session root is the current working directory.

When `$ARGUMENTS` is blank, reply with the usage `/odg-team:start <id da tarefa> [instrução]` and stop.

## Check the refinement

The first word of `$ARGUMENTS` is the task id; the rest, when present, is the person's instruction for this run. Look only at the *Status* row of `.odg/<task id>/refinement.md` (a search for the line starting with `| Status |`, never a read of the whole file; a bare `.odg/<task id>/` folder may be another tool's, such as the `odg` skill's review).

- **No such file, or *Status* not exactly `ready`:** say the task is not refined (or what is pending) and that `/odg-team:refine <task id, tracker key or URL, file path or text>` comes first, then `/odg-team:start <task id>` in a new chat. Stop: this command never refines.
- ***Status* `ready`:** this chat is the card's developer. Go on below.

## Develop and review

It writes the code and its tests, has the criteria proven by the `odg-team:qa` agent (unless the refinement's QA level is `none`) and the change reviewed by the `odg-team:reviewer` agent, both in clean contexts, applies what they find and ends with a report. Nobody is asked anything and nothing waits for an answer before the report: the person reviews and tests the result afterwards.

1. Read `.odg/<task id>/card.md`, `.odg/<task id>/refinement.md` and `${CLAUDE_PLUGIN_ROOT}/skills/odg-team/references/roles/developer.md`, load the `odg` skill with the Skill tool, and follow the developer role to the end.
2. The person's instruction after the task id (a reviewer or QA model, a repository to leave out, a step to skip) outranks the role's defaults.
3. Running `start` again on a card in progress resumes it: the branches, `.odg/<task id>/decisions.md`, `answers.md`, `qa/`, `review/` and `summary.md` show where it stopped.
