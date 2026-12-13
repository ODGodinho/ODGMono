# Learning

Every card leaves, in `.odg/<card>/`, what the team got right and wrong: the review findings and the rule each cites, the developer's answer to each, the next review's verdict on that answer, the QA agent's criteria results, the decisions taken alone and the check problems. `learn.ts` reads them with no model; `/odg-team:learn` judges what repeats and turns it into changes, one approved item at a time. Nothing changes on its own.

## Where it lives

| Path | Written by | Holds |
| --- | --- | --- |
| `.odg/learn/cards/<card>.json` | `learn.ts collect` (also run by `deliver.ts report`) | The card's record: findings with section, cited sources, outcome and verdict; QA results; decisions; check problems; the `odg` skill version (a digest of its text) and `firstCollectedAt`, both kept from the first collect |
| `.odg/learn/consolidated.json` | `learn.ts done` | The cards a learn already went through, with the date and the record's signature (findings, reviews, delivered); a card whose record changes after it is pending again |
| `.odg/learn/backlog.md` | `/odg-team:learn` | One row per cause, its occurrences, state and decision |
| `.odg/learn/proposals/<ID>.md` | `/odg-team:learn` | An approved patch, when there is no `learn_target` |

## Signals

Each signal comes from an artifact, never from the developer's memory of the work:

| Signal | Source | Reads as |
| --- | --- | --- |
| Finding contested, and the next review accepted the answer | `answers.md` `contested` + verdict `answered` | False positive: a review rule too strong or missing an exception |
| Finding fixed or contested, and the next review raised it again or said it was not applied | verdict `not-applied` / `raised-again` (digest: *Raised again / not applied*) | A missed finding: the developer side did not apply a rule; it rises on the `skill` bar with one occurrence |
| Finding in review 2+ on a line review 1 did not raise | review rounds | Review 1 missed it, or the fix introduced it |
| Same checklist section or reference in many cards | finding `section` / `sources` | A recurring mistake the developer side could avoid before review |
| QA criterion `FAIL` | `qa/<repo>/output.md` | A criterion the developer's tests did not prove |
| QA test contested | `answers.md` `- qa … contested` | The QA agent read the card differently: a criterion with two readings, or a QA rule |
| Lint rule or type error in the check | `repos/<repo>/history.jsonl` (every check; `check.json`, the last one, when there is no history); `(on base)` problems left out | A pattern the developer writes and the lint rejects: a skill example to fix, or guidance to add |
| Manual step `falhou` | `qa/manual.md` | Something nobody proved automatically |

## Scope

- **skill**: holds for any project with the same architecture (ODG, Stanley, robots, the review process). It never names a company, product, airline, internal service, person or card.
- **lint**: a pattern a rule can detect; the target is the eslint configuration.
- **script**: a fact a script can deliver instead of the model finding it (a list, a version, a diff); the target is the skill's or the plugin's scripts.
- **project**: a stable fact of one repository the work had to discover; the target is that repository's `AGENTS.md`, never the skill.
- **team**: a rule of the odg-team protocol itself (the roles, the QA, the reviewer, the answers format); the target is the plugin's `references/roles/` or `agents/`, never the odg skill.
- **one-off**: only this card; it stays under watch.

## The bar

Until it clears the bar an item stays `watching`, with its occurrences counted.

- **skill**: one false positive emitted or finding missed (a finding *not applied* or *raised again* counts as missed), or the same cause in 2 cards.
- **lint**: seen in 2 cards, or it let a real defect through.
- **script**: the same manual fact-finding in 2 cards.
- **project**: cost a discovery in 2 cards of that repository, or caused one wrong finding.
- **team**: the same protocol slip in 2 cards, or one that cost a review round.
- **one-off**: only rises when it repeats; then it is judged again.
- **declined**: only comes back with an occurrence after the decline date.

## States

`watching` → `proposed` → `approved` → `done`, or `declined`. `proposed` is an item listed to the person and not decided yet; *Deixar em observação* keeps it `watching`. A `done` row names the symptom to watch (a checklist section, a reference, a lint rule); when that symptom appears in a card first collected (`firstCollectedAt`) after the row's date, the row becomes `returned`: the change did not work and is judged again.

## Is it getting better

`learn.ts digest` ends with the trend per skill version: ❌ and ⚠️ per card, reviews per card and the share of contested findings. A change that works lowers its own symptom first; the trend shows whether the whole moves.
