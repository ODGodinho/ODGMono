# Configuration

Every fact about a team or a project (tracker, fields, VCS host and access, repository folder, branch pattern, check commands, team rules) lives in configuration files, never in the plugin.

## Levels

| Level | File | Holds |
| --- | --- | --- |
| Team (optional) | `<repository top level>/odg.json` | Versioned facts the whole team shares for that project: check commands, branch pattern, project rules (see *Team file* below) |
| Root | `<session root>/.claude/odg-team.local.md` | Facts shared by every project under the folder where the session opens: tracker, VCS, repository folder, card skill, team rules |
| Repository | `<repository top level>/.claude/odg-team.local.md` | Facts of that project only: check commands, branch pattern, project rules |

- When the session opens inside a single repository, root and repository are the same folder and one file serves both.
- Precedence, key by key, the later wins: `odg.json` → root `.local.md` → repository `.local.md`. A key left empty (`""`) in a local file does not hide a value set before it.
- Rules add up: the `team.rules` of `odg.json`, then the root body, then the body of each repository the card touches.
- A missing file is not an error; a required key that is missing or empty is, and the command that needs it stops and names it.
- Both `.local.md` files are local: keep `.claude/*.local.md` out of version control.

## Team file (`odg.json`)

Optional. Without it everything works as before: the local files and the defaults below apply, and its absence is never an error. An `odg.json` that is not valid JSON is an error naming the file.

```json
{ "$schema": "https://cdn.jsdelivr.net/npm/@odg/tsconfig/odg.schema.json", "command": {}, "team": { "check": { "tsc": "", "lint": "", "test": "", "smoke": "" }, "branch": "{{ card }}", "rules": [] } }
```

- `team.check.<name>` fills `check_<name>`; `team.branch` fills `branch`; `team.rules` (one rule per item, each ending with its `Ruling` or source) adds to the bodies. Unset or empty values are ignored.
- `team.check.smoke` fills `check_smoke`: run by the QA agent at level `full`, never by `check.ts`.
- `command` is reserved for `@odg/command`, which reads no configuration file today.
- It is versioned: it never holds a secret, token, `vcs_env`, tracker access or local path (`repos_root`, `odg_skill`, an absolute `vcs_cli`). Those stay only in `.local.md`.

Schema: `odg.schema.json` of `@odg/tsconfig` (`https://cdn.jsdelivr.net/npm/@odg/tsconfig/odg.schema.json`); template: `../assets/odg.json`.

## Value format

The frontmatter is a flat YAML subset, so a shell script and a Node script read it without a YAML parser:

- A value is a scalar on the same line: a plain string, a number, `true`/`false`, or a quoted string when YAML needs quotes (`"{{ card }}"`, a value ending in `:`).
- A list is a block list: the key alone on its line, then one `  - item` per line. An empty list is `[]`.
- No nested mappings: a group of related values shares a key prefix (`tracker_field_test_instructions`, `tracker_field_test_instructions_format`).
- Keys are sorted alphabetically and comments start with an uppercase letter, as the repository's YAML lint requires.
- The body (after the closing `---`) is Markdown: one rule per bullet, each ending with the `Ruling` or source that created it.

## Keys

| Key | Level | Meaning | Default |
| --- | --- | --- | --- |
| `tracker` | root | Tracker kind (`jira`, `gitlab`, `github`, `trello`…), for people; optional | none |
| `tracker_connector` | root | Optional. Prefix of the MCP tools that reach the tracker; without it, a task given as a tracker reference is read through whatever connector serves it, and a file or a text needs no tracker. A block list when one connector has a different prefix per host (the desktop app and the terminal name the same account connector differently): the first prefix whose tools exist in the session is used | — |
| `tracker_site` | root | Site or tenant id the connector needs, when it needs one | none |
| `tracker_project` | root | Project key of the cards | none |
| `tracker_description_format` | root | Format the card description is written in (`html`, `markdown`, `adf`) | `markdown` |
| `tracker_field_test_instructions` | root | Custom field holding the card's test instructions | none |
| `tracker_field_test_instructions_format` | root | Format of that field (`adf`, `text`) | `text` |
| `card_skill` | root | Skill that writes cards in the team's standard; the analyst hands every tracker write to it | none: the analyst writes through the connector |
| `question_skill` | root | Skill whose interview method the analyst follows to ask (design tree, rounds) | none: the analyst uses the method written in its role |
| `vcs` | both | VCS kind: `gitlab`, `github` | — (required for `deliver`) |
| `vcs_cli` | both | Program `deliver` runs to list and open merge requests, in the argument dialect of `vcs` (`glab` options for `gitlab`, `gh` for `github`): a name on the `PATH` or an absolute path | `glab` for `gitlab`, `gh` for `github` |
| `vcs_env` | both | Block list of `NAME=value` exported before every git and CLI call `deliver` makes (`ls-remote`, push, merge requests) | `[]` |
| `vcs_remote` | both | Remote `deliver` pushes to; its HEAD is the merge request's target branch. The CLI finds the project from the repository on its own, so this remote must be the project the CLI uses | `origin` |
| `vcs_target_branch` | both | Branch merge requests target, when it is not the remote's HEAD | the remote's HEAD |
| `repos_root` | root | Folder holding the project checkouts | the session root |
| `odg_skill` | root | Absolute path of the `odg` skill, when not found by its own fallback order. `route.ts` needs a version with `scripts/route.sh` | `./.claude/skills/odg`, `./skills/odg`, `$HOME/.agents/skills/odg`, `$HOME/.claude/skills/odg` |
| `learn_target` | root | Absolute path of the checkout `/odg-team:learn` edits when the person approves a change to the `odg` skill or the lint configuration (the source of the skill, not its installed copy). Without it, an approved change is written as a patch under `.odg/learn/proposals/` | none |
| `branch` | both | Branch name pattern; `{{ card }}` (the `Str.formatUnicorn` syntax of `@odg/chemicalx`, spaces optional) is replaced by the task id; the legacy `{card}` still works | `{{ card }}` |
| `check_tsc` | repository | Command that type-checks the whole repository; any error fails, pre-existing ones included | `bun run tsc:check`, else `bun run typecheck`, else `bunx --bun tsc --noEmit` |
| `check_lint` | repository | Command that lints; `check.ts` appends the files the card changed (since the merge-base with `vcs_target_branch` on `vcs_remote`, else that remote's HEAD, plus uncommitted and untracked ones), so only they are judged; when it fails, each problem is marked `(new)` or `(on base)` by linting the same files at the merge-base | `bun run lint`, else `bunx --bun eslint` |
| `check_smoke` | repository | Command that starts the real app and drives it through the card's criteria; the QA agent runs it at level `full` instead of improvising a smoke; `check.ts` never runs it (too slow for every check) | none: the QA agent writes its own smoke |
| `check_test` | repository | Command that runs the whole test suite; when it fails, `check.ts` reruns the failed files (with the paths appended), then the ones still failing at the merge-base, and only a `(new)` failure fails the check; with no test command the check fails, unless the refinement's QA level is `none` | `bun run test` |

Without the key, the package.json script runs with `bun run`; without the script, the tool installed in the repository's `node_modules` runs through `bunx --bun`; with neither, the check is skipped and reported, except `test`, which fails unless the QA level is `none`.

Templates: `../assets/odg-team.root.local.md` and `../assets/odg-team.repo.local.md`.
