---
name: odg-team
description: Team protocol of the odg-team plugin (roles, the flow and the .odg/ artifacts), not loaded at runtime; its commands (/odg-team:refine, /odg-team:start, /odg-team:status, /odg-team:deliver, /odg-team:learn) and its qa and reviewer agents read references/ and scripts/ by path. It is not for general code review or ODG questions, which belong to the odg skill.
version: 0.2.0
user-invocable: false
---

# odg-team

Protocol of an agent team that takes one task (a tracker card, a file or a plain text; no tracker required) from refinement to a merge request ready for the lead. The `odg` skill stays the source of every code rule; this skill decides who runs, with which context, and what has to be true before the next step.

The design goal is the speed of a person running two plain chats with the `odg` skill (one develops, one reviews), with the review loop automated: no context is built ahead of time, every role reads on demand, and nobody waits for a person between the start and the report.

## Roles

| Role | Runs as | Delivers |
| --- | --- | --- |
| Analyst | `refine`, in the person's own chat | Every gap scoring 4 or more asked to whoever runs it, its kind (business, technical, contradiction) shown as information; `card.md` with the final card, each criterion with how it is proven; `refinement.md` with decisions (who answered, and the source), pending gaps, touched areas and the QA level |
| Developer | The chat that runs `start` once the refinement is ready (`references/roles/developer.md`) | Code and its unit tests on the card's branch in the normal checkout, staged and not committed; checks passing; an answer to every finding; `summary.md` |
| QA | The `qa` agent (`agents/qa.md`): a new instance per call, clean context, the `odg` skill preloaded; Sonnet at level `light`, Opus at `full` | Reusable tests in the repository (tests only, never production code), the evidence of each criterion, the run against the base (on a defect, and always at `full`), at `full` the smoke of the real app, and the manual script, under `.odg/<card>/qa/` |
| Reviewer | The `reviewer` agent: a new instance per review, clean context, the `odg` skill preloaded, Opus with effort high | The review of the developer's code and the QA agent's tests in the `odg` output format, under `.odg/<card>/review/<N>/<repository>/` |

Commands: `refine` runs only the analyst, for the PO, a developer or anyone; every question can be paused ("vou consultar e volto") and running it again resumes what is open. Once `refinement.md` is `ready`, `refine` offers a new chat whose first message is `start`; `start` checks the *Status* row, refuses anything not `ready`, and the chat becomes the developer; running it again resumes. Commands never invoke one another: they share scripts.

## Flow

1. Analyst (`references/roles/analyst.md`) → `card.md` and `refinement.md`. This is the step allowed to take time: it weighs the impact and the right way to do the card. Each criterion gets its proof (unit, integration, smoke or manual) and the card its QA level: `none` (no effect at run time: QA does not run), `light` (QA checks the developer's tests against the criteria and writes the missing ones; on a defect, also runs them against the base) or `full` (a criterion only the real app proves, runtime dependencies, packaging, UI: also the smoke of the real app and the tests against the base). `refinement.md` is `ready` only with nothing pending.
2. Developer, in a new chat: reads the card and the refinement, loads the `odg` skill, and reads code and references on demand (`route.sh` for the paths it touches). It implements with unit tests (in a defect or pure logic, the test that reproduces first), runs `scripts/check.ts`, and self-reviews with the `odg` checklist.
3. QA, unless the level is `none`: the developer fixes what it finds and does what it needs (a dependency, a script); it never edits a QA test, it contests it. The check now runs the QA tests too.
4. Review 1 (full), of the developer's code and the QA tests in one pass → the developer applies the findings and decides alone what a person would decide (a strategy change, an ambiguity), writing each decision to `decisions.md` and each answer to `answers.md`. A finding on a QA test, a contested QA test or a changed criterion calls the QA once more.
5. Reviews 2 and 3 (delta), each only when the review before it had a ❌ or ⚠️ that changed code, the developer's or the QA tests. There is no fourth review.
6. Report: the change, the QA tests included, is staged in each repository and `summary.md` lists what changed, how each criterion is proven, the QA and the reviews, the decisions taken alone, the questions with the assumption taken, and what is open. The person runs the manual script (`qa/manual.md`), marks each step, reviews and tests from there.
7. Delivery (`/odg-team:deliver`): per repository, commit, push and merge request, each step confirmed by the person; it waits while a manual step has no result. Its report also records what the card taught under `.odg/learn/`.
8. Learning (`/odg-team:learn`), every few cards: `scripts/learn.ts` counts what repeats across the cards (contested findings, findings raised again, sections and references cited, QA failures, lint rules) and the person approves, item by item, the changes to the `odg` skill, the lint or a project's `AGENTS.md`. Read `references/learning.md`.

## Findings

- A finding is fixed, contested with evidence (a test, a command's output, a `path:line`), or decided (a *Strategy change*, recorded with why and the cost if wrong). The card and the refinement decisions outrank a finding.
- Only results travel between roles: the QA agent and the reviewer get the card files, the repositories and their inputs, never the developer's reasoning; the developer reads their outputs.

## Artifacts

Everything lives under the session root's `.odg/<card>/`, kept out of version control.

```
<root>/.odg/<card>/      card.md · refinement.md · decisions.md · answers.md · summary.md (developer)
                         mr.md · report.md · delivery.json (deliver)
  qa/                    manual.md (the QA agent writes the steps, the person marks each result)
  qa/<repo>/             expected.md · output.md · logs and screenshots (the QA agent) · base.log (qa-base.ts)
  review/<N>/<repo>/     index.md · part-N.md · state (review.sh) · output.md (the reviewer)
  repos/<repo>/          check.json · check.log · history.jsonl (check.ts)
<root>/.odg/learn/       cards/<card>.json (deliver.ts report, learn.ts collect) · consolidated.json · backlog.md · proposals/ (/odg-team:learn)
```

Lint runs only on the files the card changed; tsc and the tests run on the whole project, and every error or failure fails, pre-existing ones included. A repository with no test command fails, unless the QA level is `none`.

## Configuration

Project facts (tracker when there is one, fields, VCS host, repository folder, card skill) never live in this plugin. They come from `.claude/odg-team.local.md` at two levels, the session root and each repository, over an optional versioned `odg.json` at a repository's top level (team checks, branch, rules; never secrets or local paths). Without `odg.json` nothing changes. Read `references/config.md` for the keys, the precedence and the value format.

## Additional resources

- **`references/roles/analyst.md`** — the analyst: scan, questions, the pass against the `odg` skill, `card.md` and `refinement.md`, the source update (tracker or file).
- **`references/roles/developer.md`** — the developer: branch, order of work, the QA and reviewer calls, the report.
- **`../../agents/qa.md`** — the QA agent: what it may change, the process per level, its output.
- **`references/taxonomy.md`** — the categories a card is scanned against, gap kinds and priority.
- **`references/config.md`** — configuration levels, keys, precedence and value format.
- **`references/claude-code.md`** — verified Claude Code behavior.
- **`scripts/route.ts`** — runs the `odg` skill's `route.sh` so a command pre-approves one fixed path; the analyst fills *Surface* with it.
- **`scripts/check.ts`** — type check, lint and tests per repository (`check_*` keys), recorded against the working tree.
- **`scripts/agent-guard.ts`** — PreToolUse hook, started by `agent-guard.sh`, which refuses the call when it fails: the reviewer agent writes only under `.odg/`; the QA agent writes only tests, `.odg/` and temporary files, and installs nothing.
- **`scripts/qa-base.ts`** — runs the card's test files on a copy of the merge-base, for the QA agent at level `full` and, on a defect, at `light`.
- **`scripts/deliver.ts`** — the delivery: `plan`, then `commit`, `push` and `mr` one confirmed step at a time, and `report`.
- **`scripts/script-approval.ts`** — PreToolUse hook: the plugin's own scripts (and the `odg` review check) run without a prompt when called alone.
- **`assets/refinement.md`** — template of `.odg/<card>/refinement.md`.
- **`assets/odg-team.root.local.md`** — template for the session root configuration.
- **`assets/odg-team.repo.local.md`** — template for a repository configuration.
- **`assets/odg.json`** — template of the optional versioned team file; its schema is `odg.schema.json` of `@odg/tsconfig`.
