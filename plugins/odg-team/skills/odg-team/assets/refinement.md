# Refinement — <task id>: <task title>

| Field | Value |
| --- | --- |
| Task | <task id> |
| Source | <tracker <reference or URL>, file <path>, or text> |
| Type | <the source's type, or feature/defect inferred> · defect: <yes or no> |
| Source updated | <the source's last-updated value when this run read it; none for a text> |
| Status | <ready, only when the Pending table has no rows; otherwise pending: the open gap ids, joined with `, `> |
| Sessions | <YYYY-MM-DD who answered (refine)>, one entry per run, joined with `; ` |
| odg pass | <done: files read, or skipped: why> |
| QA | <none, light or full> · <the QA agent's model: sonnet for light, opus for full, none for none> · <why; set by who when the person changed it> |

## Coverage

| Key | Category | Status | Note |
| --- | --- | --- | --- |
| goal | Goal and value | <Clear, Partial or Missing> | <what is open, or "not applicable"> |
| scope | Scope and boundaries | | |
| behavior | Current and desired behavior | | |
| rules | Business rules | | |
| data | Data and external contracts | | |
| config | Configuration and environment | | |
| failures | Errors, alerts and logs | | |
| edges | Edge cases and limits | | |
| regression | Behavior that must not change | | |
| acceptance | Acceptance criteria and verification | | |
| dependencies | Dependencies across cards and repositories | | |
| consistency | Terminology, contradictions and placeholders | | |

## Gaps

*Kind* is information for the person answering, never a filter: every gap scoring 4 or more is asked to whoever runs the refinement.

| ID | Category | Kind | I×U | Gap | State |
| --- | --- | --- | --- | --- | --- |
| G1 | <taxonomy key> | <business, technical or contradiction> | <3×3> | <what is open, quoting the card when it says something> | <answered D1, assumed D2, pending, waits G3 or closed: card changed> |

## Decisions

| ID | Gap | Question | Answer | Answered by | Source | Date |
| --- | --- | --- | --- | --- | --- | --- |
| D1 | G1 | <question as asked, or the gap restated as a question> | <final answer> | <who answered, as they said: dev, PO, QA or a name; analyst when found in the card, a comment, the code or a previous decision, or assumed> | <what the answer rests on: own knowledge, confirmed with someone, a document or thread, code `path:line`, card, comment author and date, assumed: score n> | <YYYY-MM-DD> |

## Pending

Every gap still open. The refinement is `ready` only when this table has no rows; until then the development does not start. Running `refine` again, by whoever has the answer, resumes these.

| Gap | Kind | Question | Why it matters | Waiting on |
| --- | --- | --- | --- | --- |
| G2 | <kind> | <the question to ask> | <what the answer changes> | <paused by who: whom they consult, when they said it; G3 when it depends on that gap; or not asked: the run stopped first> |

## odg conflicts

The card asked for something an `odg` rule or a configuration rule forbids. Each row is critical and was fixed in `card.md`; the rule never changes.

| ID | Card said | Rule | Card now says |
| --- | --- | --- | --- |
| C1 | <quote> | <source:line> | <the fixed text> |

## Behavior that must not change

Defects only; other cards write `- not applicable`. One observable behavior per line, checkable like an acceptance criterion, and only what the acceptance criteria do not already state; also listed in `card.md`.

- <flow, input or output that must stay as it is today>

## Touched areas

`check.ts` and `deliver.ts` read *Repository* (a folder of `repos_root`, matched without case; `.` or the root's own name when the session root is the repository); the developer reads *Path*: one code span per target, each a file, a folder, a glob, or a symbol declared under `src/` (`Class`, `Enum.member`, `method()`). Write files with their folder (`src/x/Name.ts`), never a bare `Name.ts`; a file that does not exist yet needs *Change* `new`. *Surface* is for people: the analyst routes the `odg` references from the paths with `route.ts`.

| Repository | Path | Surface | Change | Verified |
| --- | --- | --- | --- | --- |
| <repository> | `<path or glob>` | <odg surface> | <edit, new, delete or unknown> | <yes; from card when the repository was not available to search; or search: what to locate, with its scope gap> |

## Source writes

The clarifications block proposed for the source is the last section of `card.md`. One entry per run, joined with `; `.

<YYYY-MM-DD not written (and why), or YYYY-MM-DD written through card_skill, the connector or the file>
