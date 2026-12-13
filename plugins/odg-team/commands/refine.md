---
allowed-tools:
  - Read(/${CLAUDE_PLUGIN_ROOT}/**)
  - Read(~/.agents/skills/odg/**)
  - Read(~/.claude/skills/odg/**)
  - Read(.odg/**)
  - Edit(.odg/**)
  - Write(.odg/**)
  - Bash(bun "${CLAUDE_PLUGIN_ROOT}/skills/odg-team/scripts/route.ts":*)
argument-hint: <task id | tracker key or URL | file path | task text>
description: Refine a task (tracker card, file or plain text), asking every open question to whoever runs it (PO, dev or anyone)
disable-model-invocation: true
---

Run the odg-team analyst for the task `$ARGUMENTS`: the id of an earlier run, a tracker key or URL, a file path, or the task's text itself. No tracker is required.

When nothing was given (the task above is blank), reply in Portuguese with the usage `/odg-team:refine <id, chave/URL do tracker, caminho de arquivo ou o texto da tarefa>` and stop.

1. Read `${CLAUDE_PLUGIN_ROOT}/skills/odg-team/references/roles/analyst.md` and follow it with that task; it resolves the source and the task id. The session root is the current working directory.
2. Claude Code specifics:
   - Account connectors' tools are deferred: only when the task is a tracker reference, load the tools that read one item and its comments with a single ToolSearch call (the `tracker_connector` prefix when set, else the host or tracker name).
   - Load `question_skill` with the Skill tool when it is set.
   - Run the analyst's `route.ts` with Bash exactly as `bun "${CLAUDE_PLUGIN_ROOT}/skills/odg-team/scripts/route.ts" --root "<repository folder>" <paths>`, from the session root, quotes included and with no `cd` or other command before it: the pre-approved rule matches that form.
   - Ask each round with AskUserQuestion, up to 4 questions per call (a larger round takes consecutive calls): label = the short answer, description = its consequence (plus the reason, for the recommended one). Put the recommended option first with ` (Recomendado)` at the end of its label, and the pause option last, labelled `Vou consultar e volto` with the description `Fica pendente; rodar o comando de novo retoma daqui`. Keep each header under 12 characters, and never add an "Other" option: the tool adds it.
   - When AskUserQuestion is not available, ask the round in one message, numbered, each question ending with the pause option, and end the turn: the next message holds the answers.
   - The source question of the analyst's step 9 is an AskUserQuestion call too.
3. End as the analyst's step 10 says, after the answer to its step 9 question, never in the same message. When `refinement.md` is `ready`, the development runs in a clean chat (the refinement conversation would weigh on every step of the developer); never start it from this command:
   - **Desktop app** (this session has `start_session`; load it with ToolSearch when it is deferred): ask with AskUserQuestion "Posso abrir um chat novo para desenvolver?", options `Abrir chat novo (Recomendado)` and `Depois`. On yes, call it with `initiation: "user_asked"`, `context: "fresh"`, `effort: "low"` (higher costs more and measured no better), `use_worktree: false` (`.odg/` lives in this checkout), `prompt` exactly `/odg-team:start <task id>`, and as `background` one sentence saying the session develops that task with odg-team, whose refinement is ready. On `Depois`, say to run `/odg-team:start <task id>` as the first message of a new session.
   - **Terminal** (no such tool): print `claude --effort low "/odg-team:start <task id>"` in its own `bash` block for a new tab, and mention that `/clear` followed by `/odg-team:start <task id>` in the same tab works too.
