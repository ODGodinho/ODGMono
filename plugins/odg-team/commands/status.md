---
allowed-tools:
  - Read(.odg/**)
  - Bash(ls .odg/*)
argument-hint: <task id>
description: Show where a task stands in odg-team (refinement, reviews, decisions, report)
disable-model-invocation: true
---

Show where the task `$ARGUMENTS` stands in odg-team. When no task id was given, reply in Portuguese with the usage `/odg-team:status <task id>` and stop.

Look only under `.odg/<task id>/` of the current working directory, never at code, the tracker or the VCS:

- no `refinement.md`: the task was never refined here; say so.
- `refinement.md`: its *Status* and *Source* rows (`ready`, or what is pending; where the task came from).
- `summary.md`: it exists, the development ended; relay its summary in a few lines and its path. When it says the work is blocked (`BLOCKED`, `bloqueado`), say it is blocked and why, not done, and that `/odg-team:start <task id>` resumes it once the cause is fixed.
- otherwise: the reviews done (`review/<N>/<repository>/output.md`, with the count of ❌, ⚠️ and 💬 in each), how many lines `decisions.md` and `answers.md` have, and that `/odg-team:start <task id>` resumes the work.
- in every case once `refinement.md` exists: its *QA* row (level, model, reason); each `qa/<repository>/output.md`, with the count of ❌ and ⚠️ and the criteria marked `PASS`, `FAIL` and `MANUAL`; and `qa/manual.md`, with how many steps have no `resultado:` (`result:`) marked yet, since `/odg-team:deliver` waits for them.

Use the Read tool on each file (no compound Bash command, no glob the shell may not expand). Answer in Portuguese, in a few lines.
