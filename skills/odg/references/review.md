# ODG Code Review

Placeholders (`$$SKILL_DIR`, `$$GIT_BRANCH`) are defined in [SKILL.md](../SKILL.md#alias-convention).

## Scope

`$$MODE` defaults to `all`; `staged` and `commits` only when the request says **only**, and `delta` only for another review of a branch already reviewed (*Re-review*).

| Request says | `$$MODE` | Diff |
| --- | --- | --- |
| "review", "revisa", nothing specific | `all` | merge-base with the remote default branch → working tree, index and untracked included |
| "só o que está em stage" | `staged` | `HEAD` → index |
| "só os commits", "a branch", "unpushed" | `commits` | merge-base with the remote default branch → `HEAD` |
| "revisa de novo", "novo review", "nova revisão", with `.odg/$$GIT_BRANCH/review/state` on disk | `delta` | the tree the previous review saw → working tree, untracked included |

`REVIEW_BASE=<ref>` overrides the base when the request names one ("desde o commit X").

## Process

1. From the project root run `$$SKILL_DIR/scripts/review.sh .odg/$$GIT_BRANCH/review $$MODE`. Its output is the only diff source: never run `git diff`, `git show`, `git log -p` or `git blame`, except the `git show` a marker prints.
2. Read `index.md` and every part it lists. Read each `_NEW FILE CREATED_` in full before judging it; a `_FILE DELETED_` only when a finding depends on the old body; open the rest of a file only for a symbol the changed lines read or write.
3. Read the references [checklist.md](./review/checklist.md) names before its first section, then the `AGENTS.md` of each package a changed line calls — `index.md` lists the candidates under "Package References Required". Nothing else.
4. Evaluate [checklist.md](./review/checklist.md): **Always**, then **Declaration** and **Contract** whenever the diff changes source code, then every other section whose trigger the diff shows, at least those `index.md` lists under **Checklist Sections Triggered**. Repo-wide searches use the Grep tool, or `grep -rn` with quoted globs.
5. Write the output to `.odg/$$GIT_BRANCH/review/output.md`, run `$$SKILL_DIR/scripts/review-check.sh --apply < .odg/$$GIT_BRANCH/review/output.md` (prefixed with `REVIEW_LINKS=.odg/$$GIT_BRANCH/review/links` when that file exists: the task's own library, built by `review-task.sh`), fix what it prints until it exits 0. Its last line is a receipt of what ran. Exit 3 means the 💡 were not validated: fix the environment and run it again, or, when that is not possible, say so in the Review Summary (*Output*). `--apply` applies every 💡 `suggestion` or `diff` block to a scratch copy of the tree and runs the project's eslint and tsc there, reporting only what the 💡 introduce; it is the only lint and tsc the review runs. Before printing, when the review read `discussions.md` or the branch has an MR, run `$$SKILL_DIR/scripts/review-task.sh --fresh` with the same targets (`--local <repo-path>` for a local review). Exit 1 lists a checkout or branch that moved, or threads that changed: re-review the moved repo in `delta` and classify the new threads (*Existing comments*) before delivering. Then print only the path of `output.md` and the count of findings per icon (❌, ⚠️, 💬); do not reprint the file.

The card gives the intent; the diff gives the facts. Ask the tracker only for the fields the review needs — summary, description, status, comments, and the test-instructions field when the project's `AGENTS.md` names one. A card comment that changes a criterion or records a decision is a criterion too. Derive every finding from the diff and the references, never from session memory.

## Existing comments

Only when the request names a card or an MR/PR that already has discussion; run it before step 4. Read the MR threads from `discussions.md` in the output directory: `review-task.sh` writes it per MR (open threads, author replies, resolved state), also for a single repo given as one `<repo-path>:<branch>`. Do not work out how to query GitLab; when the file is missing (no `glab`), read the threads through the tracker the request names. Every review comment ends **applied** or **answered**. Read every thread, open and resolved, and classify each request in it (a thread that asks for three things gets three classes):

- **applied** — the code does what it asked;
- **applied with a new problem** — applied, and the applied code breaks another rule: that rule is a new finding that cites the thread;
- **answered** — not applied, with a reply that justifies it: not raised again;
- **contested** — a premise of the comment or of its reply is contradicted by the code or the repo (evidence as `path:line`): may become a finding. It wins over **pending**: an open thread with no reply whose premise the code contradicts is **contested**;
- **pending** — still open, not applied, no reply: the thread is visible in the MR and already asks for it, whatever was pushed since. Not a finding;
- **unanswered** — marked resolved, neither applied nor answered: raised again as a finding;
- **stale** — the file or line is gone, or another change solved the problem.

When the contradicted premise is the lead's, in the comment or in the reply, it stays **contested** in the evaluation, with no finding and no 💡. Every finding that touches a thread cites it.

## Re-review

**WHEN** `$$MODE` is `delta`. Every run of `review.sh` writes `.odg/$$GIT_BRANCH/review/state` with the tree that review saw, so a new chat re-reviews as well as the same one: everything it needs is on disk.

1. Step 1 runs in `delta` mode; for a task with MRs, `review-task.sh --delta` updates each checkout first. The diff is exactly what changed since the previous review, untracked files included. A `delta` with no `state` stops with an error: run a full review instead.
2. Read the previous output (`index.md` → **Previous Review**, or the path the request names) before writing the new one, and give each of its findings a status from *Existing comments*, read from the current code and its thread, if any. An **unanswered** one, a **contested** one that becomes a finding, or one that was never posted (no thread) and is still not applied, is emitted again at its current line; the others live only in this section. A thread deleted since the previous review is not "never posted": the finding keeps its status with `thread deleted` and is not emitted again.
3. Review the delta with the full checklist: **Always**, **Declaration**, **Contract** and every section whose trigger the delta shows. **Review-fix code** names where second-round problems come from.
4. Code the delta does not touch is not reviewed again; the previous review owns it. Exception: when the delta changes behavior that untouched code depends on (a caller, a contract, a shared value), follow it there with the **Cross-file trace pass**.
5. Output: a `### Previous findings` section before `### GitLab Comments`, one line per previous finding (`` - `path:LINE` — status — why ``), then the new findings and the re-emitted ones in the usual format.

### Against a findings table

**WHEN** the request hands over a table of open findings with ids (a review round of an agent team, `REVIEW_PREV_STATE=<file>` pointing at the previous round's `state`). It replaces steps 2 and 5 above:

- `### Previous findings` holds one line per open finding, by id: `` - F3 — <VERDICT> — why, with `path:LINE` ``. Verdicts: `ADDRESSED` (the rule now holds), `NOT ADDRESSED` (it does not; for a contested finding, why the evidence does not hold), `ADDRESSED WITH NEW PROBLEM` (the fix breaks another rule, which is also a new finding on its delta line), `WITHDRAWN` (the author's contest is right; name the evidence).
- An open finding is never repeated as a comment block: its verdict line is its only entry. Findings on the table's do-not-reopen list, and anything that contradicts a lead decision listed with it, are not raised again.
- New findings only on lines the delta changed. A problem on code the delta did not touch goes under `### Observations` (`` - `path:LINE` — note ``), which starts no new round.

## Multi-repo task

A card that touches 2+ repos is reviewed as one task, even before its MRs exist:

- MRs open: `$$SKILL_DIR/scripts/review-task.sh [--discard] [--delta] <repo-path>:<branch>...` checks out every branch and runs step 1 per repo in `commits` mode, use only if the dev is not on the branch local.
- Before the push: `$$SKILL_DIR/scripts/review-task.sh --local [--delta] <repo-path>...` reviews each repo's working tree in `all` mode, without checking anything out.
- `--delta` runs step 1 in `delta` mode instead, per repo, after the checkout (*Re-review*); a repo without `state` gets the full mode and a warning.
- Dependencies: after the checkout the script installs from the lockfile (`--local` only warns, unless `--install`). Read the `Dependencies` section of `index.md` before trusting lint or tsc; when it says not installed, failed or behind the lockfile, an error there is the environment, not the diff.
- Task library: when one repo of the task is a package another one depends on, the script builds it in its checkout and writes the consumer's `links` (step 5, `REVIEW_LINKS`). The build rewrites that checkout's `dist/`, so `--local` builds only with `--build`; without it the consumer's tsc sees the installed version, and a 💡 that uses what the library adds fails there for the environment, not the diff.

Review each repo into its own output, then make **one** pass over all of them. That pass is where rules duplicated between repos and shared changes are found; a single-repo review cannot see them:

- **Repeated rule** — a rule that appears in 2+ repos is stated once, in the repo whose `AGENTS.md` owns it, and only cited in the others.
- **Shared change** — when the diff of a shared package changes an export in a way that can break its consumers (removed or renamed member, changed signature, return type or thrown error, changed default), report it once, on that change: name the export and what a consumer must adapt. If the checklist **Cross-file trace pass** shows that export used in another repo, list those `path:line` in the same finding. Do not check pinned versions or lockfiles; release order is not a finding. When a line of the card asks for that exact change (cite it as `card.md:LINE`) and every consumer in the task is already adapted, it goes only in the **Multi-repo** section (with the `path:LINE`), with no comment block: the author has nothing to do. Without such a card line, report it as above.
- **Shared logic** — checklist **Shared-layer first**, applied across the repos of the task.

## Output

A finding about an acceptance criterion or a refinement decision of the card cites `(Card fulfillment | card.md:LINE)` (or `refinement.md:LINE`). The card files live outside the repository: pass them to the check as `--card <file>[:<file>...]` (or `REVIEW_CARD=`), which verifies that the cited line exists; `--root <project>` runs the check for a project other than the current folder.

Markdown only, no conversational filler, in the language of the project's `AGENTS.md`, else Portuguese.

### Review Summary

One or two sentences: what the change implements and whether its architecture is sound. Last line, fixed: `Lint e tsc: rodados só sobre os 💡; testes não executados pela review.` When no 💡 carries a `suggestion` or `diff` block, nothing ran, and the line reads `Lint e tsc: não rodados, nenhum 💡 com código; testes não executados pela review.` When `review-check.sh` exited 3, or its receipt says eslint or tsc did not run, the line says which one and why (`Lint e tsc: não rodados (<motivo do recibo>); testes não executados pela review.`); never the default line.

### GitLab Comments

No violation → exactly `No issues found. The code adheres to the project standards.` Otherwise one block per violation, with no cap and no severity filter — a trivial violation is reported like a structural one:

```text
- `path/to/file.ts:LINE` — `(Rule Name | source:line)`
  - [ICON] Description of the violation.
    - 💡 Correction in 1–x lines.
```

- **Rule Name**: the name of the rule the finding violates, verbatim, without its trailing parenthetical: the bold item of [checklist.md](./review/checklist.md); or, for a rule that a skill reference, an `AGENTS.md` or a package doc states and no checklist item names, the heading or bold lead that names it in that file, with its line in **source:line**; a bullet with no bold lead is cited by the heading above it. `Agent Found` is a finding of the agent's own, which nothing in the skill, the `AGENTS.md` files or the code prescribes; it needs no **source:line**.
- **source:line**: pipe-separated: a repo `path:line`, a skill reference (`conventions.md:81`), the project or a package `AGENTS.md:LINE` or doc, by its path from the project root (`node_modules/@odg/chemical-x/docs/helpers.md:40`). Required when the Rule Name comes from one of those files; optional otherwise. Never a checklist line, never a whole file.
- **Anchor**: an MR/PR line comment anchors to `path/to/file.ts:LINE`; a card comment with no line anchors to the `path` alone or to the symbol.
- **ICON**: one per block. ❌ structural error or ODG pattern violation · ⚠️ side effect, infinite loop, DI edge case, or a design change beyond the card (any item of *Strategy change* below) · 💬 style, naming, trivial rule.
- **💡**: the final code, not a direction; it passes the project's lint and tsc and every skill or `AGENTS.md` rule.
  - When the fix replaces the commented lines, write it as a GitLab suggestion block, indented under the 💡: a fence opened with ```` ```suggestion:-N+M ```` (N and M count the lines replaced above and below `LINE`; `-0+0` for `LINE` alone) holding the exact lines after the fix. The author applies it with one click, and step 5 applies it to a scratch copy and runs eslint and tsc on the result. A fix that also changes other lines or other files is written as one ```` ```diff ```` block in unified format instead: a `--- a/<path>` and `+++ b/<path>` header per file, then its hunks (a new file starts from `--- /dev/null`); step 5 applies it the same way. Any other 💡 names the exact code or library symbol to use.
  - Before writing a 💡, evaluate it as new code against the checklist sections it triggers: a 💡 that adds a log meets **Duplicate logging** and **Log content**, one that adds a catch meets **Error boundary placement**, one that adds a comment meets **Comments and docblocks**, one that adds a function meets **Unjustified abstraction**. A 💡 that would itself be a finding is wrong.
  - Overlapping findings: when 2+ findings fall on the same lines or the same method, each rule keeps its own block; the first block that is not a *Strategy change* carries the code fixing the others, whose 💡 reads `Corrigido pelo 💡 de path:LINE`; a *Strategy change* keeps its `Decisão`. Never fold a second rule into another rule's block. One defect that several rules name is reported once, under the most specific rule, Task Scope last.
  - Layer first: when the commented code sits in the wrong layer (a Page validating the next page's transition, a Component that only classifies a response), the finding reports the layer violation; a 💡 that polishes code that must move or be deleted is wrong. The layer finding suspends only those 💡: the lines the card asks for, and code that stays wherever the layer lands, keep every other rule (package `AGENTS.md` rules included), each in its own block.
  - Never `confirmar com`, `decidir entre/com`, `avaliar se`, `ver com o time`, `alinhar com`.
- **Strategy change.** A finding whose fix changes any of the following ends with `Decisão: <A> vs <B>`, each option (the partial ones included) with what it costs and the criterion it leaves uncovered, and carries **no** 💡 code. A fix that is right under every option is not part of the decision: it gets its own block, with its 💡. The cases:
  - which class reports a step's success or failure;
  - when and how a process or a browser ends;
  - the retry or attempt policy;
  - a mechanism the card did not ask for (lock, cache, toggle, fallback, idle timeout, retry wrapper) that the 💡 would add; taking out one that the diff added without the card asking is an ordinary finding with its 💡;
  - a required value or field made optional;
  - a class split or merged;
  - code moved between repos or into a shared package;
  - the type contract of a payload.

  Why: applied as code, a 💡 of this kind starts the longest chains of findings in this team's review history. The author builds it, the lead undoes it, and every finding raised on the intermediate code is wasted work.

Footer, the last lines of *GitLab Comments* (before the next `###`): `_Emitted N comments._` then `Gatilhos ausentes: <checklist sections whose trigger the diff does not show>`; a section `index.md` lists under **Checklist Sections Triggered** is never absent.

### Multi-repo

Only for a multi-repo task. One line per cross-repo item — repeated rule, shared change (the `path:LINE` of its finding), shared logic to move. Omit the section for a single repo.

### Avaliação dos comentários existentes

Only when *Existing comments* ran. One line per comment read, except threads listed under *Previous findings*, **applied** ones, and **unanswered** ones (already a finding) — `path:LINE` — its class from *Existing comments* — one sentence on why; a **pending** thread adds the rule it falls under, when the comment does not name one. No icon, no 💡.

### New Rule Suggestions (optional)

A pattern worth a new lint or skill rule, e.g. "X repeats; a rule in `@odg/eslint-config` forbidding Y without Z".
