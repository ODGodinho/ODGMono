# Card taxonomy

The analyst scans every card against these categories, in this order, and marks each one:

- **Clear**: the card states it in text a developer can act on without asking.
- **Partial**: the card touches it, but leaves a reading open, relies on an image or link, or uses a placeholder.
- **Missing**: the card is silent where this card needs it.

A category the card does not need (no configuration involved, no external contract) is **Clear** with the note "not applicable". Only Partial and Missing become gaps.

| Key | Category | Clear when the card states | Typical gaps | Usual kind |
| --- | --- | --- | --- | --- |
| `goal` | Goal and value | The problem and who gains from solving it, in one or two sentences | Only the solution is described; the "so that" is missing, so trade-offs cannot be judged | business |
| `scope` | Scope and boundaries | Repositories, surfaces and files to change, and what is out of scope | Repository implied by the title only; no "out of scope"; a path written as a guess | technical (files), business (what is in or out) |
| `behavior` | Current and desired behavior | Both states in text: what happens today and what must happen after | A state shown only in a screenshot, video or link; "fix it" with no expected result | business |
| `rules` | Business rules | Every condition, priority, threshold and exception that decides the outcome | "When applicable", "the usual rule", a case the card's own example does not cover | business |
| `data` | Data and external contracts | Payload fields, formats, examples, the external page or API and the version that changes | A field named without its format; an example missing; a contract owned by another team not linked | technical, business when the field's meaning is a product decision |
| `config` | Configuration and environment | Every new or changed setting, environment variable or toggle, with its default per environment | A new setting with no default; "configurable" with no owner of the value; secrets without a source | technical |
| `failures` | Errors, alerts and logs | What happens on failure: the message or alert the operation sees, retry limits, what must be logged | No failure path; "handle the error" with no outcome; a fallback or degradation implied but not asked for | business (what the operation sees), technical (retry boundary, logs) |
| `edges` | Edge cases and limits | Empty, many, duplicated, concurrent and out-of-range inputs, timeouts, the limits the card relies on | A limit (ceiling, minimum, timeout) used but not stated; a list with no rule for zero or for more than expected | business (the rule), technical (the mechanism) |
| `regression` | Behavior that must not change | Neighbouring flows and outputs that must keep working, named | Only a generic "no regression"; for a defect, no list of what stays as is | business |
| `acceptance` | Acceptance criteria and verification | Observable criteria, one per item, each checkable by a command, test, log, payload or screen; how to verify the delivery | A criterion that needs judgement ("works well"); no verification command; test data missing | business (criteria), technical (verification) |
| `dependencies` | Dependencies across cards and repositories | Cards, repositories, packages or deploys this one waits on or blocks, and their order | Another repository changed but not named; a package release needed first; a blocking card not linked | technical |
| `consistency` | Terminology, contradictions and placeholders | One name per concept; title, description, criteria and test instructions agree; no placeholder left | Two names for one thing; a criterion that contradicts the description; `TODO`, `<...>`, "to be defined" | contradiction |

## Gap kinds

Every Partial or Missing category yields one or more gaps. Each gap has exactly one kind. The kind is information for the person answering: it says who usually knows the answer, and never decides who is asked. Every gap scoring 4 or more is asked to whoever runs the refinement, who answers it or pauses it to consult someone.

- **business**: what must happen, for whom, which rule wins. The PO usually knows it.
- **technical**: where, how, which mechanism, which command verifies it. A developer usually knows it, and the code often answers it: with the repository available, the analyst looks it up before asking.
- **contradiction**: two parts of the card, the card and a linked source, or the card and a written rule say different things. Whoever owns the conflicting facts usually settles it: the PO for business facts, a developer otherwise.

A gap that is both kinds is split in two: the business half is asked first, because its answer can remove the technical half.

## Priority

Score every gap as impact × uncertainty, each from 1 to 3.

| Score | Impact | Uncertainty |
| --- | --- | --- |
| 3 | Changes what is built, which acceptance criteria exist, or a contract another system reads | The card is silent or self-contradicting, and nothing in the card's links answers it |
| 2 | Changes part of the implementation or of the tests | The card hints at an answer, but two readings stay plausible |
| 1 | Changes wording or a local detail with no effect on the result | One reading is clearly the intended one |

- A score of 4 or more makes the gap a question. Dependencies between questions decide the round it is asked in (analyst step 6); inside a round, the highest score comes first, ties go to contradictions, then follow the category order above.
- A score under 4 is never asked. The analyst records the conservative reading as an assumption (the reading that changes least: it keeps today's behavior and adds no option), visible in the decisions and in the clarifications block, so anyone can object.
