# @odg/command - Proposed Agent Guidance

## Purpose

- `@odg/command` is a CLI-first package.
- Agents MUST treat it as a scaffolding tool consumed through `yarn odg <command>`.
- Do not describe or use it as a library-first API.

## Core Rule

- Always reason from the real CLI contract: command, positional input, flags, defaults and generated files.
- Before proposing manual file creation, check whether `yarn odg` already covers the artifact.
- If the correct command or naming is still unclear after checking the contract, ask the user.
- Read the doc of the command you run (table below): it holds the syntax, every flag with its default, the generated
  files, the examples and the command's own rules.

## Commands

| Command | Purpose | Doc |
|---|---|---|
| `make:page` | Crawler Page; with flags also its selector, event, listener and handler | [docs/crawler.md](docs/crawler.md) |
| `make:selector` | Selector object for a Page | [docs/crawler.md](docs/crawler.md) |
| `make:handler` | Handler that validates a result (`<Name>Handler`) or a transition (`<From>To<To>Handler`) | [docs/crawler.md](docs/crawler.md) |
| `make:event` | Event contract: `EventName` entry + EventsInterface payload; no file | [docs/crawler.md](docs/crawler.md) |
| `make:listener` | `<Name>EventListener` for an existing event, injecting its Page | [docs/crawler.md](docs/crawler.md) |
| `make:config` | Config key in `ConfigName`, `configValidator` and `.env.example`; no file | [docs/config.md](docs/config.md) |
| `remove:config` | Removes config keys from every place the wiring keeps them; refuses while code reads them | [docs/config.md](docs/config.md) |
| `make:exception` | Exception class (`<Name>Exception` or `<Name>UnknownException`) | [docs/exception.md](docs/exception.md) |
| `make:service` | API Service + `// Services` wiring + barrel + unit test | [docs/api.md](docs/api.md) |
| `make:route` | API oRPC feature: procedures-only route + validator + interface + barrels + router line + test | [docs/api.md](docs/api.md) |
| `make:middleware` | API pipeline middleware + barrel + test; not added to `HttpServer` | [docs/api.md](docs/api.md) |

## 🚦 Rules (Usage)

- The positional input is the **base** name, without the suffix (`Login`, not `LoginPage`).
- Prefer examples derived from `yarn odg --help` and `yarn odg make:* --help`.
- execute in **root app** where default paths and stubs are expected; otherwise, use `-p` to specify custom paths
- when registration runs, prefer explicit path flags over assumptions if the app does not match the default ODG folder
  layout
- `--typeImport` is repeatable and intended for explicit imports required before mutating enums/interfaces/barrels

## Registration

Applies to `make:page`, `make:selector`, `make:handler`, `make:event`, `make:listener` and `make:config` (the API
commands always wire; `make:exception` never does).

- Registration is **on by default** from the CLI: every `yarn odg` run of these commands mutates enums, interfaces and
  barrels. `--register=false` or `--no-register` skips it; any other value of `--register` is refused.
- Each mutation is idempotent: an enum member, interface property, import or barrel export that already exists is left
  as is.
- A barrel or `.env.example` that does not exist is created; an enum, interface or `configValidator` that is not found
  in its file throws (see *Exceptions*).
- `--typeImport <statement>` is inserted at the top of every enum, interface and barrel path the command has
  (defaults included), unless the file already contains that text.

## 💥 Exceptions

- `InvalidArgumentException` (`@odg/exception`): if file already exists - message error `The {name} already exists.`
  (API commands: `Nothing was written, already exists: <paths>`)
- Handling: do not create again with the same name in the same path; delete/rename the existing file or change
  `-p`/name
- Registration also throws `InvalidArgumentException` when its target is missing: `Enum "<Name>" not found in <path>`,
  `Interface "<Name>" not found in <path>`, `Const "configValidator" not found in <path>`, or a missing event payload
  type (`pass --eventPayloadType`)
- Node I/O failures (reading stub, writing, mkdir) may propagate native error not encapsulated in package-specific type

## ⚠️ Integration Pitfalls

- Paths default to `./src/...` structure; if the app has a different structure, the agent must use `-p` to specify
  correct paths.
- Registration is not opt-in: see *Registration*.
- `make:page`, `make:selector` and `make:handler` write their file before registering: a registration error leaves the generated file behind. `make:listener` registers the event contract first (an error there writes nothing) and wires the listener after writing it; `make:event` writes no file.
- If `index.ts` exists in the target directory, the generator **appends** `export * from "./{FileName}";` (with or
  without registration). It is skipped when that exact line is already there, so no duplicate, but the line always goes
  at the end — risk of undesired export order
- Stubs in `./stubs` in the CWD **override** package stubs for that `.stub` file name
- `main`/`types` point to `dist/` of runtime CLI; do not expect public API types beyond what the package exports in
  `package.json` (currently: focus on bin + assets)
