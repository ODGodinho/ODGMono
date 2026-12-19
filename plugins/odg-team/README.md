<h1 align="center">
    <a href="https://github.com/ODGodinho">
        <img
            src="https://raw.githubusercontent.com/ODGodinho/Stanley-TheTemplate/main/public/images/Stanley.jpg"
            alt="Stanley Imagem" width="500"
        />
    </a>
    <br />
    ODG Team By Dragons Gamers
    <br />
</h1>

<h4 align="center">An agent team for Claude Code that takes a card from refinement to a merge request ready for the lead 🤖</h4>
<h5 align="center">Analyst · Developer · QA · Reviewer</h5>

<p align="center">

[![Claude Code plugin](https://img.shields.io/badge/Claude%20Code-plugin-D97757)](https://code.claude.com/docs/en/plugins)
[![Marketplace](https://img.shields.io/badge/marketplace-odg-blueviolet)](../../.claude-plugin/marketplace.json)
[![Version](https://img.shields.io/badge/version-0.2.0-blue)](.claude-plugin/plugin.json)
[![Stargazers](https://img.shields.io/github/stars/ODGodinho/ODGMono?color=F430A4)](https://github.com/ODGodinho/ODGMono/stargazers)
[![Made by ODGodinho](https://img.shields.io/badge/made%20by-ODGodinho-%2304A361)](https://www.linkedin.com/in/victor-alves-odgodinho/)
[![License](https://img.shields.io/badge/license-MIT-brightgreen)](https://opensource.org/licenses/MIT)

</p>

# Table of Contents

- [🎇 Benefits](#-benefits)
- [🧭 How It Works](#-how-it-works)
  - [👥 The Team](#-the-team)
  - [🔁 The Flow](#-the-flow)
- [📁 Dependencies](#-dependencies)
- [⏩ Get Started](#-get-started)
  - [🧠 Install the odg Skill](#-install-the-odg-skill)
  - [💻 Install in the Terminal](#-install-in-the-terminal)
  - [🖥️ Install in the Desktop App](#️-install-in-the-desktop-app)
  - [🔄 Update](#-update)
  - [🗑️ Uninstall](#️-uninstall)
- [⚙️ Configuration](#️-configuration)
  - [🏠 Root File](#-root-file)
  - [📦 Repository File](#-repository-file)
  - [🚀 Recommended Settings](#-recommended-settings)
- [📰 Usage](#-usage)
  - [⌨️ Commands](#️-commands)
  - [🍰 Your First Card](#-your-first-card)
  - [🗂️ Artifacts](#️-artifacts)
- [🔐 Permissions and Hooks](#-permissions-and-hooks)
- [❓ Troubleshooting](#-troubleshooting)
- [🛠️ Prepare to Develop](#️-prepare-to-develop)

---

## 🎇 Benefits

- 🔎 **Cards ready before coding**: the analyst finds the gaps, looks the code up before asking, and asks every question that matters to whoever runs it (PO, developer or anyone), who can pause any of them to consult someone. The cycle starts only when nothing is pending, and every decision records who answered and on what grounds.
- ⚡ **A plain chat, not a machine**: the developer is the chat that runs `start`. It reads what the task needs when it needs it, like you would with the `odg` skill, and never stops to ask: it decides, records why, and lists its questions in the summary.
- ✅ **Criteria proven by running them**: each acceptance criterion says how it is proven. A QA agent with none of the developer's reasoning checks the developer's tests against the card, writes the missing ones (tests only, kept in the repository), and for risky cards starts the real app and proves its tests fail on the old code. What only a person can check becomes a short manual script, and the delivery waits for its results. A simple card (docs, a rename) skips QA and costs what it cost before.
- ⚖️ **An unbiased reviewer**: a fresh reviewer agent (Opus, effort high) with the [`odg` skill](../../skills/odg/SKILL.md) and none of the developer's reasoning reviews the change; it reviews the QA agent's tests too, and later ones check only the fixes and what they can affect.
- 📝 **One summary to review**: the change stays staged, with `summary.md` listing what changed, how each criterion was proven, the review counts, the decisions taken alone and the questions for the PO or the lead.
- 🚚 **Delivery with a human in the loop**: commit, push and merge request, one confirmed step at a time, plus a final report. The tracker is never touched.
- 🧩 **Generic by design**: everything about your team (tracker, VCS, folders, rules) lives in a local configuration file, never in the plugin.

## 🧭 How It Works

### 👥 The Team

| Role | Runs as | Delivers |
| --- | --- | --- |
| 🕵️ **Analyst** | `refine`, in your own chat | Every gap that matters, asked and answered (its kind, business, technical or contradiction, is shown as information); the refined card in `card.md` and the record in `refinement.md` |
| 👩‍💻 **Developer** | The chat that runs `start` once the card is ready | Code and unit tests on the card's branch, checks passing, one answer per finding, `summary.md` |
| ✅ **QA** | The `odg-team:qa` agent, new for each call, clean context; Sonnet at level `light`, Opus at `full` | Tests for the criteria the developer's tests do not prove, their evidence, the run against the old code (on a defect, and always at `full`), at `full` the smoke of the real app, and the manual script |
| 🔍 **Reviewer** | The `odg-team:reviewer` agent, new for each review, clean context | The review of the code and the QA tests in the `odg` output format |

### 🔁 The Flow

```mermaid
flowchart LR
    REF["/odg-team:refine<br/>PO, developer or anyone"] --> R[(refinement.md)]
    R -->|pending: run refine again| REF
    R -->|ready: new chat| S2["/odg-team:start<br/>👩‍💻 developer"]
    S2 --> C["check.ts<br/>tsc · lint · tests"]
    C -->|QA level light or full| Q["✅ QA<br/>tests · smoke · base"]
    C -->|QA level none| V1
    Q --> V1["🔍 review 1<br/>full"]
    V1 -->|❌ or ⚠️ changed code| V2["🔍 reviews 2 and 3<br/>delta"]
    V1 --> SUM[(summary.md<br/>change staged)]
    V2 --> SUM
    SUM --> M["you: qa/manual.md<br/>passou · falhou"]
    M --> L["/odg-team:deliver<br/>commit · push · MR · report"]
```

1. **Refine.** `refine` scans the task (a tracker card, a file or plain text), looks the code up when the repository is checked out, and asks every open question that matters, in rounds, to whoever runs it. Any question can be paused with "Vou consultar e volto"; running the command again resumes what is open. `refinement.md` is `ready` only when nothing is pending. The source (tracker or file) is only updated after you confirm; a text task has nothing to update.
   Each acceptance criterion ends with how it is proven (unit, integration, smoke or manual), and the refinement records the QA level with its reason: `none` (no effect at run time), `light` (QA checks and completes the tests; on a defect, runs them on the old code too) or `full` (a criterion only the real app proves, runtime dependencies, packaging, UI). You can change either.
2. **Develop.** When the refinement is ready, `refine` offers to open a new chat whose first message is `/odg-team:start <card>`; `start` refuses a card that is not `ready`. That chat is the developer: it plans, implements with unit tests (for a defect, the test that reproduces first), runs `check.ts` and reviews its own change. A project with no tests gets a test setup from the [reference projects](../../skills/odg/SKILL.md#reference-projects).
3. **QA.** Unless the level is `none`, the QA agent proves each criterion: it writes the tests that are missing (never production code), on a defect it runs the tests on the old code, where the test that reproduces must fail, and at `full` it also starts the real app and runs every card's tests on the old code. The developer fixes what it finds; it never edits a QA test, it contests it, and a contested test the QA keeps goes to you.
4. **Review.** Review 1 covers the whole change, the QA tests included. The developer fixes or contests each ❌ and ⚠️ with evidence, decides strategy changes alone (recorded in `decisions.md`), and answers each finding in `answers.md`. Reviews 2 and 3 run only when the review before made it change code, and cover only the delta and what it can affect. There is no fourth review: what is left goes to the summary.
5. **Deliver.** You run the manual script in `.odg/<card>/qa/manual.md` and write `passou` or `falhou` after each step, review the staged diff and `summary.md`, then `/odg-team:deliver` commits, pushes and opens the merge request of each repository, asking before each step. It waits while a manual step has no result.
6. **Learn.** Every few cards, `/odg-team:learn` reads what the cards recorded (findings contested or raised again, sections and references cited in many cards, QA failures, lint rules the developer broke) and proposes the changes that cleared the bar in [`references/learning.md`](skills/odg-team/references/learning.md). You approve each one; the trend per skill version shows whether the reviews get cleaner.

## 📁 Dependencies

- [Claude Code](https://code.claude.com/docs) 2.1.302 or later (terminal or desktop app)
- [Bun](https://bun.sh): the scripts are TypeScript run directly by Bun, with nothing to install
- [Git](https://git-scm.com/) and Bash
- The [`odg` skill](../../skills/odg/SKILL.md), installed for Claude Code (see below)
- Optional: an MCP connector for your tracker (Jira, GitLab, GitHub, Trello…), only to read tasks given as a tracker key or URL. Without one, give `refine` a file path or the task text
- The CLI of your VCS ([`glab`](https://gitlab.com/gitlab-org/cli) or [`gh`](https://cli.github.com/)), only for `/odg-team:deliver`

## ⏩ Get Started

---

### 🧠 Install the odg Skill

The developer and the reviewer load the `odg` skill. Install only that skill from this repository with the [`skills`](https://skills.sh) CLI:

```bash
bunx skills add ODGodinho/ODGMono -g -s odg
```

> [!IMPORTANT]
> Keep `-s odg`. Without it the CLI also offers `odg-team`, the plugin's internal protocol, which must not be installed as a standalone skill.

Make sure Claude Code is among the selected agents. The skill must end up in `~/.claude/skills/odg` (or `<project>/.claude/skills/odg`), the only places the reviewer agent's `skills: [odg]` looks.

### 💻 Install in the Terminal

```bash
claude plugin marketplace add ODGodinho/ODGMono
claude plugin install odg-team@odg
```

Or, inside a Claude Code session:

```text
/plugin marketplace add ODGodinho/ODGMono
/plugin install odg-team@odg
```

Check it:

```bash
claude plugin details odg-team@odg
```

### 🖥️ Install in the Desktop App

The desktop app and the terminal share the same user settings (`~/.claude`). Install once with the commands above, then open a **new** session in the desktop app: the `/odg-team:*` commands and the `odg-team:reviewer` agent are already there.

### 🔄 Update

```bash
claude plugin marketplace update odg
claude plugin update odg-team@odg
bunx skills add ODGodinho/ODGMono -g -s odg
```

Start a new session after updating: commands, agents and hooks register when a session opens.

### 🗑️ Uninstall

```bash
claude plugin uninstall odg-team@odg
claude plugin marketplace remove odg
```

## ⚙️ Configuration

Your team's facts never live in the plugin. They come from `.claude/odg-team.local.md` at two levels. Both are local files: keep `.claude/*.local.md` and `.odg/` out of version control.

### 🏠 Root File

Where the session opens, shared by every project under that folder: tracker, connector, VCS, repository folder, card skill and team rules. Copy the [root template](skills/odg-team/assets/odg-team.root.local.md) to `<session root>/.claude/odg-team.local.md`:

```markdown
---
branch: "{{ card }}"
card_skill: my-card-skill
repos_root: /path/to/projects
tracker: jira
tracker_connector: mcp__my_jira_connector__
tracker_project: ABC
tracker_site: my-company.atlassian.net
vcs: gitlab
vcs_cli: glab
vcs_env: []
vcs_remote: origin
---

# Team rules

- One rule per bullet, ending with the Ruling that created it.
```

### 📦 Repository File

At a repository's top level, only what differs for that project, such as check commands. Copy the [repository template](skills/odg-team/assets/odg-team.repo.local.md) to `<repository>/.claude/odg-team.local.md`. Its keys override the root's, and its rules add to the root's.

### Team file (optional)

A repository may version an `odg.json` at its top level with what the whole team shares: check commands (`tsc`, `lint`, `test`, `smoke`), branch pattern and rules. Copy the [template](skills/odg-team/assets/odg.json); it follows the [schema](../../packages/tsconfig/odg.schema.json), published in `@odg/tsconfig` at `https://cdn.jsdelivr.net/npm/@odg/tsconfig/odg.schema.json`. Without it nothing changes. The local files override it key by key and its rules add to theirs. Never put secrets, tokens, `vcs_env` or local paths in it: those stay in `.local.md`.

> [!TIP]
> Every key, default and the value format (flat keys, block lists, sorted alphabetically) are in [`references/config.md`](skills/odg-team/references/config.md). When the session opens inside a single repository, one file serves both levels.

### 🚀 Recommended Settings

Keep agent teams off (`CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS` unset): while they are on, the reviewer agent launches as a teammate.

## 📰 Usage

### ⌨️ Commands

| Command | Who runs it | What it does |
| --- | --- | --- |
| `/odg-team:refine <task>` | PO, developer or anyone | Analyst only: asks every open question, each one can be paused; running it again resumes what is open |
| `/odg-team:start <card> [instruction]` | Developer | In a new chat, for a card whose refinement is `ready`: develops it, has it reviewed, applies the findings and writes the summary; safe to run again. Text after the id (a reviewer model, a repository to leave out) outranks the defaults |
| `/odg-team:status <card>` | Anyone | Refinement status, review counts and whether the summary is written |
| `/odg-team:deliver <card>` | Developer | Commit, push and merge request per repository, each confirmed; final report; records what the card taught |
| `/odg-team:learn [--all]` | Lead, every few cards | Counts what repeated across the delivered cards and proposes, item by item, the changes to the `odg` skill, the lint or a project's `AGENTS.md` |

### 🍰 Your First Card

1. 🕵️ **Refine.** Run `/odg-team:refine ABC-123` (or `/odg-team:refine docs/spec.md`, or `/odg-team:refine Adicionar retry na busca da Azul quando…`; the analyst names the task id, such as `spec` or `retry-busca-azul`, used by every later command) and answer the questions. When you cannot answer one, pick **Vou consultar e volto**: it stays pending and the rest goes on. Accept the source update at the end, so whoever has the answer sees the pending list in the card and can run `/odg-team:refine ABC-123` (the PO, for instance). Run `refine` again whenever you like: it resumes what is open.
2. 👩‍💻 **Develop.** When nothing is pending, `refine` opens the development in a new chat whose first message is `/odg-team:start ABC-123`:
   - **Desktop app:** it asks "Posso abrir um chat novo para desenvolver?" and opens a new session whose first message is the command.
   - **Terminal:** it prints `claude --effort low "/odg-team:start ABC-123"` for a new tab; `/clear` and then the command in the same tab works too.
3. ☕ **Wait.** The developer works in your normal checkout, on the card's branch, and asks you nothing. `/odg-team:status ABC-123` shows where it stands.
4. 🔎 **Review the result.** Read `.odg/ABC-123/summary.md`: confirm the decisions it took alone, answer its questions, decide any QA test still contested, run the steps of `.odg/ABC-123/qa/manual.md` marking each `passou` or `falhou`, and review the staged diff.
5. 🚚 **Deliver.** Run `/odg-team:deliver ABC-123`, confirm each commit, push and merge request, and read `.odg/ABC-123/report.md`.

> [!TIP]
> Always run `start` in a clean chat. If you type it in the chat that refined, it cannot tell, and the developer carries the whole refinement conversation on every step.

### 🗂️ Artifacts

Everything the team writes lives under `<session root>/.odg/<card>/`. When the session root is itself a repository, `.odg/` is left out of the check, the tree snapshot and the commit; add it to `.gitignore` there.

| File | Written by | Holds |
| --- | --- | --- |
| `card.md` | Analyst | The card as it must read after the refinement |
| `refinement.md` | Analyst | Status, gaps, decisions with who answered and the source, pending gaps with what they wait on, touched areas |
| `decisions.md` · `answers.md` | Developer | Choices taken alone (why, cost if wrong) and the answer to each QA and review finding |
| `qa/<repo>/` | QA agent | What it expected before running, each criterion's result and evidence, the tests it wrote, what it needs from the developer; `base.log` of the run on the old code |
| `qa/manual.md` | QA agent, then you | The steps only a person can verify; you write `passou` or `falhou` after each `resultado:` |
| `review/<N>/<repo>/` | Reviewer | Each review's diff parts and `output.md` |
| `repos/<repo>/` | `check.ts` | The last check record and log, and `history.jsonl` with the problems of every check |
| `summary.md` | Developer | What changed, how each criterion was proven, reviews, decisions, questions and what is open |
| `delivery.json` · `mr.md` · `report.md` | `deliver` | What was delivered, the merge request body and the final report |
| `../learn/cards/<card>.json` | `deliver`, `/odg-team:learn` (`learn.ts collect`) | What the card taught: each finding with its rule, answer and verdict, QA results, check problems, the skill version |
| `../learn/backlog.md` · `proposals/` | `/odg-team:learn` | Each recurring cause, its occurrences and state; approved patches when there is no `learn_target` |

## 🔐 Permissions and Hooks

The developer runs over many turns, where a command's pre-approved tools no longer apply. The plugin ships two hooks:

| Hook | Event | What it does |
| --- | --- | --- |
| `script-approval` | PreToolUse | Approves the plugin's own scripts (`check.ts`, `qa-base.ts`, `route.ts`, and `deliver.ts` only for `plan` and `report`) and the `odg` review scripts (`review.sh` and `review-check.sh` working under `.odg/`), only when called alone (no pipe, substitution, escape or redirect, inside double quotes too); it starts only for `bun` and `bash` calls. Approving `check.ts` runs, without a prompt, the `check_*` commands and the `tsc:check`/`typecheck`, `lint` and `test` scripts of the repositories the card touches: it trusts their configuration and `package.json`. Your deny rules still win |
| `agent-guard` | PreToolUse | Keeps the reviewer agent's writes inside `.odg/`, and the QA agent's to tests, `.odg/` and temporary files, with no package install or Git change. It starts Bun only for those agents, and refuses their call when it fails or times out |

The developer's edits and commits, and your repositories' own commands, follow your session's permission rules. To avoid approving them one by one, allow them in the session root's settings, for example:

```json
{ "permissions": { "allow": [ "Bash(git commit:*)", "Bash(yarn run:*)" ] } }
```

`/odg-team:deliver` asks before each commit, push and merge request. `commit`, `push` and `mr` also follow your permission rules, so a permission prompt may appear after you answer yes. They refuse when the repository changed since the plan you saw, and they never force a push.

## ❓ Troubleshooting

| Symptom | Fix |
| --- | --- |
| `/odg-team:*` commands are missing | Open a new session after installing; check `claude plugin list` shows `odg-team@odg` enabled |
| `deliver` says a repository is `blocked` by manual steps | Run each step of `.odg/<card>/qa/manual.md` and write `passou` or `falhou` after its `resultado:`, then run `deliver` again |
| The check fails with `no test command` | The project has no tests: let the developer create the setup (the odg skill's reference projects), or set the *QA* row of `refinement.md` to `none` when the card has no effect at run time |
| The reviewer or the QA agent answers `BLOCKED: odg skill not loaded` | Install the `odg` skill for Claude Code so it lands in `~/.claude/skills/odg` |
| `route.ts` exits 3: no odg skill with `scripts/route.sh` | Update the `odg` skill: `bunx skills add ODGodinho/ODGMono -g -s odg` |
| `start` says the card is not refined | Something is still pending (*Status* `pending: …` in `.odg/<card>/refinement.md`): answer it, or let whoever has the answer run `/odg-team:refine <card>` |
| The development chat still holds the refinement conversation | Run `/odg-team:start <card>` in a new chat ([Your First Card](#-your-first-card)) |
| The new desktop session did not run the command | Type `/odg-team:start <card>` as its first message |
| The analyst says a key is missing | Add it to `.claude/odg-team.local.md` in the session root; see [`config.md`](skills/odg-team/references/config.md) |
| The tracker connector is not found | `tracker_connector` accepts a block list: the same account's connector may have one name in the desktop app and another in the terminal |

## 🛠️ Prepare to Develop

Clone [ODGMono](https://github.com/ODGodinho/ODGMono), install its dependencies with `bun install`, and point Claude Code at your checkout:

```bash
claude plugin marketplace add /path/to/ODGMono
claude plugin install odg-team@odg
```

A marketplace added from a local folder reads the plugin straight from the checkout: your edits apply to the next session, with no reinstall. For a one-off run, use `claude --plugin-dir /path/to/ODGMono/plugins/odg-team`.

Before you commit:

```bash
node_modules/.bin/odg-lint --max-warnings 0 .claude-plugin plugins
packages/tsconfig/node_modules/.bin/tsc -p plugins/tsconfig.json
claude plugin validate plugins/odg-team
skills/odg/scripts/check-skill.sh
```

Files under `plugins/` and `.claude-plugin/` are outside the turbo workspaces; the pre-commit hook lints them with `odg-lint --fix`. Bump `version` in [`plugin.json`](.claude-plugin/plugin.json) on every release so `claude plugin update` picks it up.

Claude Code specifics verified for this plugin (reviewer agent, cache TTL, hook fields, opening the development chat, measuring a run) are in [`references/claude-code.md`](skills/odg-team/references/claude-code.md).

---

<p align="center">Made with 💜 by <a href="https://github.com/ODGodinho">Dragons Gamers</a> · MIT License</p>
