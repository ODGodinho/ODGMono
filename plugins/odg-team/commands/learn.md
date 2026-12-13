---
allowed-tools:
  - Read(/${CLAUDE_PLUGIN_ROOT}/**)
  - Read(~/.agents/skills/odg/**)
  - Read(~/.claude/skills/odg/**)
  - Read(.odg/**)
  - Read(.claude/odg-team.local.md)
  - Grep
  - Glob
  - Edit(.odg/learn/**)
  - Write(.odg/learn/**)
  - Bash(bun "${CLAUDE_PLUGIN_ROOT}/skills/odg-team/scripts/learn.ts":*)
argument-hint: "[--all]"
description: Turn what the delivered cards taught into proposed changes to the odg skill, the lint and the projects' AGENTS.md
disable-model-invocation: true
---

Consolidate what the cards worked with odg-team taught, so the `odg` skill, the lint configuration and each project's `AGENTS.md` get better with every card. Talk to the person in Portuguese. The session root is the current working directory.

Read `${CLAUDE_PLUGIN_ROOT}/skills/odg-team/references/learning.md` first and follow it: it holds the scope of each item, the bar an item must clear to become a proposal, the backlog states and the rule that nothing about a company, a product or a person enters the skill.

## 1. Collect

Run `bun "${CLAUDE_PLUGIN_ROOT}/skills/odg-team/scripts/learn.ts" collect --all --root "<root>"` (always with `--all`: it collects every card folder; a record that already exists keeps its skill version and its `firstCollectedAt`). Then run the digest: `bun "${CLAUDE_PLUGIN_ROOT}/skills/odg-team/scripts/learn.ts" digest --root "<root>"`, and when `$ARGUMENTS` has `--all`, put it on this `digest` command, `digest --all --root "<root>"`: every collected card, consolidated ones included. Without it the digest holds the pending cards: those with a summary or delivered, not consolidated yet or changed since they were (a card still in progress waits). When the digest has 0 cards, say there is nothing new to learn and stop.

## 2. Judge

The digest already counts. Judge only what a number cannot, reading only what the digest points at (its `output.md:line` references and the answer).

The digest's groups (by checklist section, by cited source) are candidates, not causes: the judgment groups by cause. One group can hold several causes, and one cause can span several groups; count the cards per cause, never per group.

1. **Each group the digest lists in two or more cards**, each contested finding, each finding of *Raised again / not applied*, each finding a later review raised on a line the first did not, each QA criterion that failed, each lint rule or type error that two or more cards hit, and the `answers lines not understood` (a developer who did not follow the answers format).
2. For each: its cause in one generic sentence; its scope (`skill`, `lint`, `script`, `project`, `team`, `one-off`); for `skill`, the rule's situation in the `odg` skill — `grep -n` its references before calling anything a gap: missing / exists at `<file:line>` and failed / ambiguous or conflicting.
3. A rule that exists and failed is fixed by moving, automating or disambiguating it, never by adding more text.

## 3. Backlog

Update `<root>/.odg/learn/backlog.md` (create it from `${CLAUDE_PLUGIN_ROOT}/skills/odg-team/assets/learn-backlog.md` the first time): a new cause becomes a row, a known cause gains the cards as occurrences (a card never counts twice). Then check every `done` row against the digest: when its symptom (the section or source it names) shows up again in a card whose `First collected` date is after the row's date, mark it `returned` with the cards: the change did not work. The first collect is the one the delivery ran, so it carries the skill version the card worked with; later collects keep it.

## 4. Propose

List, prioritized (quality first: false positives and missed findings; then how many cards; then measured savings), at most 8 items that cleared the bar, each with: the problem and its evidence (card, `path:line` of the output), the exact change (file of the skill, lint rule, script or `AGENTS.md` and the text), the expected gain, the risk of losing findings and the cost (S/M/L). Ask about each one with AskUserQuestion, `Aplicar (Recomendado)`, `Recusar` and `Deixar em observação`.

- **Applied:** edit the target (`learn_target` of the configuration for the skill and the lint; the repository's `AGENTS.md` for a project fact) and set the row to `done` with today's date and the symptom to watch. With no `learn_target`, write the patch to `<root>/.odg/learn/proposals/<ID>.md` instead and set the row to `approved`.
- **Declined:** `declined` with the reason the person gave; it comes back only with an occurrence after that date.
- **Deixar em observação:** `watching`, with the date; it is listed again when it gains an occurrence.
- **Listed and not decided** (the session ended before the answer): `proposed`; the next learn asks about it again.
- Never commit, stage or push anything.

## 5. Close

Run `bun "${CLAUDE_PLUGIN_ROOT}/skills/odg-team/scripts/learn.ts" done <every card of the digest> --root "<root>"` and reply with the counts per state, what changed and where, and the `returned` rows.
