---
allowed-tools:
  - Edit(.odg/*/mr.md)
  - Bash(bun "${CLAUDE_PLUGIN_ROOT}/skills/odg-team/scripts/deliver.ts" plan:*)
  - Bash(bun "${CLAUDE_PLUGIN_ROOT}/skills/odg-team/scripts/deliver.ts" report:*)
  - Bash(bun "${CLAUDE_PLUGIN_ROOT}/skills/odg-team/scripts/check.ts":*)
argument-hint: <task id>
description: Commit, push and open the MR of the card's staged change, each step confirmed; write the report
disable-model-invocation: true
---

Deliver the card `$ARGUMENTS`: commit, push and merge request for each of its repositories, one step at a time, each confirmed by the person, then the final report. When no task id was given, reply in Portuguese with the usage `/odg-team:deliver <task id>` and stop.

Every git and VCS call goes through `deliver.ts`, which takes the commands and their environment from the configuration (`vcs`, `vcs_cli`, `vcs_env`, `vcs_remote`, `vcs_target_branch`). Never run git, the VCS CLI or a tracker tool yourself, never move the card or fill a tracker field, and never edit code or any `.odg/` file other than `mr.md`: a problem in the code goes back to `/odg-team:start`. Run every script exactly as written below, quotes included, with nothing before it; `<root>` is the current working directory and `<repository>` the name after `repository` in the plan output. `commit`, `push` and `mr` are not pre-approved: after the person's yes, the session may also show its own permission prompt for that exact command.

Every stop after step 1 starts — a no, a refusal that does not clear, a failing check — ends in step 3.

## 1. Plan

Run `bun "${CLAUDE_PLUGIN_ROOT}/skills/odg-team/scripts/deliver.ts" plan <task id> --root "<root>"`.

- Exit 2 (no repository found for the card): show its message in Portuguese and stop.
- Exit 1: show the problem (a missing `vcs` key, for example) and stop.
- Exit 0: it prints the `summary:` line (the developer's `summary.md`), one `reviews:` line per review with its counts, the `qa:` level, the `manual:` line (the QA agent's manual steps: how many are marked `falhou` and how many have no result), then each repository with its facts and `next:` (`blocked`, `commit`, `push`, `mr` or `done`). Relay them in Portuguese, briefly, with the path of `report.md`.

When `summary:` is `missing` (the development did not reach its report), ask first with AskUserQuestion whether to deliver anyway; the first option, `Parar e terminar antes (Recomendado)`, stops. Otherwise mention the summary's open items and questions, if any, without asking. Deliver only on an explicit yes.

A repository with `next: blocked` has `problem:` lines (detached HEAD, on the target branch, unknown target, the remote or the VCS CLI unreachable, manual steps with no result). Relay them with what the person can do (check out the card's branch, set `vcs_target_branch` or the remote's HEAD, log in to the CLI, run each step of `qa/manual.md` and write `passou` or `falhou` after its `resultado:`), skip that repository, and run `plan` again only when the person says it is fixed. Never mark a manual step yourself. When every repository is `done`, go to step 3.

When the `manual:` line counts a step marked `falhou`, ask first with AskUserQuestion whether to deliver anyway; the first option, `Parar e voltar ao /odg-team:start (Recomendado)`, stops.

## 2. Steps

Go through the repositories in the order `plan` printed and, in each, through its `next` step until it is `done`. Each step is one AskUserQuestion — one question, the yes option first with ` (Recomendado)`, `Não, parar aqui` second — followed by one script call. No step runs without its own yes, and a yes covers only that step in that repository. When the person types a correction instead of choosing, it is not a yes: apply it and ask again.

- **Check first.** When the repository's `check:` line is not `passed on the current working tree`, run `bun "${CLAUDE_PLUGIN_ROOT}/skills/odg-team/scripts/check.ts" <task id> --repo <repository> --root "<root>"` with a Bash timeout of 600000 ms (it runs the whole test suite and stops itself at 570 s), then `plan` again. When it still fails, show the failing checks and stop: the developer fixes them, not the delivery. When it exits 2 (no repository found), say the check cannot run. In both cases offer, as its own AskUserQuestion with stopping first, to deliver that repository without a passing check; only a yes to that question adds `--unchecked`, to each remaining step of that repository, and every step still asks its own question.
- **commit** (staged files): propose a one-line message in [Conventional Commits](https://www.conventionalcommits.org/) form, `<type>(<scope>): <subject>` (`feat`, `fix`, `refactor`, `test`, `docs`, `chore`…; `!` after the scope for a breaking change), with the subject in the language of the `recent commit subjects` and no final period. The scope is the tracker key when the task id is one (`fix(ABC-123): …`), else the main area the change touches, or none; and show the staged and the not-staged lists. The commit takes only the staged files: point out a staged one that does not look like part of the card (an `.env`, a local configuration file, a build output) and a not-staged one that does; the person stages or unstages it and you run `plan` again. On yes, run `bun "${CLAUDE_PLUGIN_ROOT}/skills/odg-team/scripts/deliver.ts" commit <task id> --repo <repository> --message "<message>" --root "<root>"`.
- **push**: ask showing the branch, the remote and the commits ahead of the target. When the branch line says `(the configured pattern gives …)`, say in the question that the branch does not follow the configured pattern. On yes, run `bun "${CLAUDE_PLUGIN_ROOT}/skills/odg-team/scripts/deliver.ts" push <task id> --repo <repository> --root "<root>"`.
- **mr**: read `.odg/<task id>/mr.md` and show it with a title in the same Conventional Commits form as the commit (the `plan` suggestion gives the task's title, led by the tracker key only when the task id is one). When `plan` said the body was edited by the person and kept, and its Review line no longer matches the `reviews:` lines, say so and offer to update it. When the person asks for changes, edit `mr.md` or the title and show them again. The target branch comes from the configuration or the remote's HEAD and cannot be changed here. On yes, run `bun "${CLAUDE_PLUGIN_ROOT}/skills/odg-team/scripts/deliver.ts" mr <task id> --repo <repository> --title "<title>" --root "<root>"`.

A commit message or title goes inside double quotes, so it must not contain `"`, `$`, a backtick or a backslash: when the text the person confirmed has one, replace it and ask again.

Each step prints the repository's new facts and `next:`. When a step refuses because the repository changed since the last plan, run `plan` again and ask again. Any other refusal or failure (a rejected or failed push, an authentication error, a missing CLI, nothing to commit) is shown as printed and ends the delivery of that repository: never pull, rebase, force or retry with other flags.

## 3. Report

Run `bun "${CLAUDE_PLUGIN_ROOT}/skills/odg-team/scripts/deliver.ts" report <task id> --root "<root>"` and read the *Development summary* section of `.odg/<task id>/report.md`. Reply in Portuguese with: what was done per repository (commit, push, merge request link) and what was not, the path of `report.md`, and what goes up to the lead as the summary lists it: the decisions taken alone, the questions for the PO or the lead, the QA agent's tests still contested, what is still open and the manual steps with the results the person marked. Moving the card and filling its fields stay with the people.

The `report` output ends with a `learn:` line: the card's record was written to `.odg/learn/cards/` for `/odg-team:learn` (or `not collected`, which never fails the report). When it counts 3 or more cards waiting, end the reply with one line suggesting `/odg-team:learn` to turn them into improvements of the skill.
