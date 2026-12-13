# ODG Architecture — Universal Shape

The part of an ODG project that is **identical in every runtime**. Read this for any task touching behavior, wiring, or review, then read the one runtime file that matches the project.

Do **NOT** re-derive the project shape by reading source. Trust this map and open source only for the concrete logic you change.

## The model — three rings

Dependencies point **inward only**.

```text
  ENTRY ─────▶ APP ─────▶ CORE
  varies       identical   identical
```

| Ring | Owns | Varies by runtime? |
| --- | --- | --- |
| **ENTRY** | Adapters that wake the process up: DOM steps, HTTP routes, queue consumers, IPC handlers, React trees | **Yes** — the only ring that changes |
| **APP** | Composition + orchestration: `Container`, `Enums`, `Services`, `Listeners`, `Providers` | No |
| **CORE** | Contracts and pure logic: `Interfaces`, `Validators`, `Exceptions`, `Configs`, `Kernel` | No |

**An ENTRY artifact MUST NOT contain business logic.** A Page, an HTTP controller, a queue consumer and an `ipcMain.handle` callback are the same thing — a different way to invoke the application. They translate an external event into a Service call and translate the result back. Nothing else.

Read exactly one: [crawler](./runtimes/crawler.md) · [electron](./runtimes/electron.md) · [frontend](./runtimes/frontend.md) · [api](./runtimes/api.md).

## Universal spine

Source root is `src/`. `@types/` sits at the project root.

```text
src/ or $$PROJECT_ROOT
    Kernel/
        Kernel.ts               boot/init/shutdown lifecycle + application creation
        ProcessKernel.ts        process events (SIGINT, SIGTERM, unhandledRejection, uncaughtException)
        index.ts                barrel
    Configs/
        Config.ts               configValidator (zod) + ConfigType
        index.ts                barrel
    Interfaces/
        <Name>Interface.ts      shared contracts (zod.infer<>, see "Validators" below)
    Validators/
        CustomValidator.ts      reusable zod *helper* functions
        <Name>Validator.ts      zod schema for a domain/service/integration
    Exceptions/
        <Name>Exception.ts
    Instructions/               static text the program carries (AI prompts, templates)
        <Name>.ts               one coherent unit per file — see "Text as data" below
        index.ts                barrel
    database/                   only in projects that own a schema — see runtimes/api.md
        DatabaseSeeder.ts       registry of seeders (ordered runUp / reversed runDown)
        Seeders/<Name>Seeder.ts idempotent, minimum initial data, no logging
    app/
        Container.ts            composition root — manual bindings (or Kernel.ts for a lazy bind)
        ContainerInject.ts      typed @$inject / @$multiInject (wraps inversify)
        Enums/                  name SSOTs: ContainerName · EventName · ConfigName (+ barrel)
        Dtos/<Name>Dto.ts       payload data built with `new` — see "DTO" below
        Services/               orchestration: dispatch events, drive handlers (usually Singleton)
        Listeners/
            <Name>EventListener.ts
        Providers/              EventServiceProvider — registers Listeners on boot

@types/
    ContainerInterface.d.ts     mirror of every binding (id → type)
    EventsInterface.d.ts        event → payload contract
```

`ContainerInject.ts` lives in `src/app/` (as shown above) and is imported through the `#app/*` alias (`#app/ContainerInject.js`).

### `index.ts`

A barrel: re-exports only, no declarations. **Every** sibling in the folder is exported — base classes and sub-folders with their own barrel included. A forgotten sibling is not a type error: the decorated class is never evaluated and its binding silently does not exist at runtime.

`Configs/Config.ts` holds `configValidator` and its inferred type together — the type is `zod.infer<typeof configValidator>`, not an independent contract, so it stays with the schema. A project needing more than one schema names each scope explicitly: `Configs/MainConfig.ts`, `Configs/RendererConfig.ts`.

## The alias contract

The alias — not the physical folder — is the import surface. `#services` means the same thing in a crawler, an API and an Electron main process. Code imports through aliases; physical paths **MUST NOT** appear in `import` statements outside a folder's own siblings.

`package.json#imports` + `tsconfig.json#paths` are the **only** source of truth for which aliases exist — one `#name` per top-level folder in the spine above. This document does not restate that list; it drifts.

- An alias **MUST** be declared in **both** `package.json#imports` and `tsconfig.json#paths`, pointing at the same target.
- An alias **MUST NOT** be declared for a folder that does not exist.
- A project **MUST NOT** carry an alias for a ring it does not have (no `#pages` in an API).
- Every project **MUST** extend `@odg/tsconfig`.

### Monorepo exception — `paths` shadows across packages

`tsconfig#paths` is **global to a compilation**, while `package.json#imports` is **per package**. So in a
monorepo where package B imports package A's TypeScript source (a shared contract type, for example),
B's `paths` also apply while the compiler reads A's files — and identically named aliases (`#enums`,
`#kernel`) silently resolve to **B's** folders inside A's code. The symptom is nonsense: `Property 'X'
does not exist on type 'typeof ContainerName'` pointing at a file where that member plainly exists.

Therefore: when two workspaces would declare the same alias name and one imports the other's source,
the **importing** package **MUST NOT** declare `paths` for those aliases — `package.json#imports`
resolves them correctly on its own under `moduleResolution` `nodenext` or `bundler`. Record the
exception in the project `AGENTS.md`.

The `extends` target **MUST** be a relative path (`../../node_modules/@odg/tsconfig/tsconfig.node.json`),
never the package specifier — why: [diagnostics.md](./diagnostics.md) → *missing metadata*.

> Nothing checks the two files against each other automatically. When a task touches either file, diff the two maps key by key.

## Wiring contract (add X → you MUST also touch Y)

Two paths, decided by layer. **Use the official CLI (`odg make:*`) to scaffold — never hand-create these files.**

- **Domain class (Service, Listener, and every managed class of the runtime ring)** — `@ODGDecorators.injectable(...)` + `loadModule` auto-registers it, so you wire only its *identity*:
  1. `src/app/Enums/ContainerName.ts` — add the key, in the correct section.
  2. `@types/ContainerInterface.d.ts` — add `[ContainerName.X]: Type;` **and** its `import type`.
  3. The folder's `index.ts` barrel — export the new file.
- **Infra / factory / lib (Config, Logger, EventBus, Requester, dynamic values)** — no decorator; **manually bind** in `src/app/Container.ts` (or `Kernel.ts` for a lazy bind), plus the same enum + `ContainerInterface` entries.
- **Event** adds a parallel chain: `EventName` key + payload in `@types/EventsInterface.d.ts` + the Listener. See [events.md](./events.md).
- **Config key**: `ConfigName` + `configValidator` + `.env.example` + test default. See [configs.md](./configs.md).

`ContainerName` dotted suffixes (`.page`, `.handler`, `.event.listener`, `.service`) are **load-bearing, not cosmetic** — instance tests discover classes by filtering on them.

TSC/wiring failures (missing `ContainerInterface` entry, section drift, barrel gaps) → [diagnostics.md](./diagnostics.md).

### Registration & decorators

| Artifact | Registered via | Decorator |
| --- | --- | --- |
| Service | decorator (auto) | `@ODGDecorators.injectable(ContainerName.X, "Singleton")` |
| Listener | decorator (auto) | `@ODGDecorators.injectable(ContainerName.X, "Singleton")` + `@registerListener(EventName.X, ContainerName.X, {})` |
| Runtime-ring managed class | decorator (auto) | see the runtime file — usually `@injectable(ContainerName.X)` with no singleton |
| `Kernel`, `ProcessKernel`, seeders, HTTP adapter | decorator (auto) | `@ODGDecorators.injectable(ContainerName.X, "Singleton")`; the barrel is imported for side-effect in `Container.ts` |
| Config, Logger, EventBus, Requester, DB handle, external SDK clients, factories | **manual** in `Container.ts` (or `Kernel.ts` for a lazy bind) | `toDynamicValue` / `toConstantValue` |

Domain classes are discovered by `ODGDecorators.loadModule` (invoked in `setUp`); their barrels are imported for side-effect in `Container.ts`. Only infra/factories/libs are bound by hand.

### Two-phase binding

`Container.setUp()` has phases, and the split is load-bearing:

```typescript
await ODGDecorators.loadModule(this);
await this.bindKernel();                       // only what the Kernel itself needs
await this.get(ContainerName.Kernel).init();   // ← the Kernel is CONSTRUCTED here
await this.bindApp();                          // everything that needs an initialized Config
```

A class resolved in phase 2 **MUST NOT** inject a binding registered in phase 3, or boot fails with
`No matching bindings found`. It receives the late value as an argument from the caller that already
holds it (a resolver function when the value is needed later), and it never injects the Container to
call `get()` inside a method: that hides the real dependency, and the test has to fake the Container.
The constraint is stated in the class docblock in one sentence.

### Typing a binding in `ContainerInterface`

A binding **MUST NOT** be typed as a union of an implementation and its interface
(`Logger | LoggerInterface`). A union collapses to its narrowest member at every injection site, so
consumers lose the concrete API and are forced to re-resolve the binding from the Container just to
reach it. Declare the concrete type when the app depends on its methods (`Logger` already satisfies
`LoggerInterface`); declare the interface when it is genuinely swappable.

The same holds for parameters and payload interfaces: a parameter typed `Proxy | ProxyConfigInterface`
(class or its JSON) forces a conversion at every call. Accept one form.

## Managed artifacts

A managed artifact is any class the Container registers and the framework drives: Service, Listener,
Page, Component, Handler, Window, IPC handler. The framework only ever sees the interface, so the
conventional entrypoint — `execute()`, or `handler()` for a Listener — is the class's whole contract,
and the attemptable flow wrapped around it belongs to `@odg/chemical-x`.

**WHEN** a task writes, reviews, or debugs an artifact's entrypoint, its retry or error behavior, or a
caller of it, read `@odg/chemical-x`'s `AGENTS.md` and follow it to `docs/attemptable-flow.md` first.
That document owns the public-surface contract, the lifecycle order, and the decorator's traps — this
skill does not restate them.

**WHEN** the diff changes the exception an entrypoint throws — its type, its message, or its base
class — read the base's `retrying()` and `failure()` before judging it: the retry decision is made
there, keyed on the exception, not at the throw site. An exception the base does not retry turns a
retry into a terminal failure, so the change is a flow change even when it compiles.

## Container rules

- Manual bindings **MUST** live only in `src/app/Container.ts` or `Kernel.ts` if lazy bind.
- An injected primitive (`Logger`, `Config`, requester, `EventBus`) **MUST** be used directly at the call site. **MUST NOT** wrap it in a bespoke function or class that only forwards to it without adding behavior.
- An SDK client (S3, Redis, a TLS requester) is built in the composition root and injected; it is never constructed in a static field or at module load.
- A binding that an opt-in feature needs is registered only when that feature's config exists. A consumer that did not opt in keeps its old boot.

## Helper classes

- `CustomValidator` is a class of reusable validation **helper** functions, not a data schema. It **MUST NOT** be treated as, or replaced by, a `zod`/`yup` schema.
- A `Helpers/` folder holds **pure functions only**. A class that is `@injectable` is a Service, not a helper, and belongs in `Services/`.
- A helper file **MUST** expose exactly **one** helper. A factory that closes over state and returns an object whose properties are methods (`return { decorate, preflight }`) is an object simulated with closures — it **MUST** be a `class` with `public` and `private` methods. Convert when **either** holds: the factory returns **2+** callables, or the entry point needs auxiliary functions that exist only to serve it in the same file. Those auxiliaries are private methods, not module functions.
- A function called from **2+** places is a genuine helper: it stays a function and **MUST** live where every call site imports the **same** one. Copying it, or burying it in the single file that happens to use it today, is the violation.
- **Not covered by the rule above:** a factory returning a **single** callable, or a third-party handle it only configures (`createDatabase`, `createAuth`) — nothing is being simulated.
- **Several helpers of one subject become one class.** The trigger is the **count per subject**, not the shape of each helper: when **2+** loose functions, constants or types exist to serve a single subject (auth, login, billing), they **MUST** become one class that centralizes it — even if each one alone would be a legitimate exception above. The decisive signal is **one fact repeated in two places that nothing forces to agree** (an env var read in `Container` and again in the server; a base path imported only to re-implement a match its owner could answer). The class exposes the questions (`canHandle`, `handle`), not the pieces.

## Validators

Data that crosses the process boundary, in either direction, goes through a zod schema. Input: a payload from outside (HTTP request or response, error body, intercepted response, message, env, file) has an unknown shape until its schema parses it. Output: data built here to be sent somewhere (request body, route response, message, event to another service, file written) is parsed by its schema before it leaves, so a wrong shape fails here and not in the receiver.

- **Parse before reading.** Read an external payload only through its validator's `parse`/`safeParse`. Never narrow it with `typeof`/`in`, and never cast `response.data` or `await response.json()` with `as`: a cast also hides this consumer from whoever removes a field later.
- **Return the parsed value.** A method that validates returns the parsed result. Validating and then returning the raw response is a violation.
- **Types are inferred.** The type of a payload is `zod.infer<typeof schema>`: never a hand-written interface, never `zod.input`. Before creating a type, find the existing `infer` of the same schema and reuse it.
- **One pair of files per subject.** `Validators/<Subject>Validator.ts` exports `namespace <Subject>Validator` with every schema of that integration; `Interfaces/<Subject>Interface.ts` exports `namespace <Subject>Interface` with the inferred type of each of those schemas. Both files have the same shape: when the subject has several areas, each area is a nested namespace with the same name on both sides (`<Subject>Validator.Search.productValidator` ↔ `<Subject>Interface.Search.Product`). Never one file per schema, never a loose exported type outside the namespace, never a schema declared in a Service or Page.
- **Coerce in the schema.** A number an external API sends as a string is converted in the schema (`CustomValidator.zodStringToNumber()`); consumers receive `number`, never `number | string` converted at the call site.
- **Strict, never silent.** The schema states every limit the contract has (`.min()`, `.max()`, `.length()`, required fields), and data outside it fails the parse. **MUST NOT** make data fit without saying so: cutting a list to its limit (`.slice(0, 10)` for a maximum of 10), clamping a number, dropping the items that do not fit, or filling a missing required value with a default. The caller that sent 11 items must learn that 11 is not accepted; quietly handling 10 hides the bug on both sides.
  - The same holds for repairing a value: stripping the punctuation of a document number, prefixing a phone with an area or country code it came without, trimming or re-casing an identifier. The schema states the one accepted format and the sender delivers the value complete and correct; the receiver does not guess what was meant. *Coerce in the schema* above converts a type (a number sent as a string), it does not repair content.
  - Only the card task ask for a reduction or a repair ("read every phone of the user, send the first 2"). Then the reduction is one explicit line, and the schema still states the rest of the contract: what happens with 0 or 1 is part of it.
  - When the task does not say whether a minimum, a maximum or a field is required, **MUST NOT** pick one in silence. Ask, or choose the stricter reading and state it in the final answer as an assumption to confirm.
- **Optionality mirrors the producer.** `.optional()` when the producer omits the field, `.nullable()` only when it sends `null`. A field the producer always sends is required (`.min(1)` for strings). Decide it from the producer's code (where it writes the field) or from one real sample (a fixture, a log, a recorded response), never from the consumer's type: a hand-written `?:` for a field the producer sends as `null` is the violation.

```typescript
// src/Validators/CatalogValidator.ts
import * as zod from "zod";

export namespace CatalogValidator {

    export namespace Search {

        export const productValidator = zod.looseObject({
            id: zod.string().trim().min(1),
            price: zod.number(),
        });

        export const searchResponseValidator = zod.looseObject({
            products: zod.array(productValidator),
        });
    }
}
```

```typescript
// src/Interfaces/CatalogInterface.ts
import type * as zod from "zod";

import type { CatalogValidator } from "#validators";

export namespace CatalogInterface {

    export namespace Search {
        export type Product = zod.infer<typeof CatalogValidator.Search.productValidator>;

        export type SearchResponse = zod.infer<typeof CatalogValidator.Search.searchResponseValidator>;
    }
}
```

## Async construction

Construction that needs `await` is **`new` + a lifecycle method**, never `static async create()`. The constructor is `public` and does everything synchronous; the awaited part goes to a method the host calls on the next line — the pattern of `Container.setUp()`, `Kernel.init()` and `ProcessKernel.register()`.

- A `private` constructor **MUST NOT** be used: it closes the class to the Container and to the test.
- **Better still is not needing it:** compute on demand instead of in a warm-up step. The API ENTRY ring has no `init()` at all — `HttpServer.create()` is a plain instance method that builds the pipeline when asked, and the OpenAPI document is generated on the first request that asks for it.

## One class, one job

A class **MUST** answer one question. **WHEN** a stable class starts carrying a subsystem that grows on its own axis, that subsystem **MUST** move to its own class — **even when the host class is still short**. Line count is not the trigger. These are:

- **A different question.** Owning a resource's lifecycle, deciding which collaborator handles an input, and deciding what is safe to record afterwards are three questions, so three classes.
- **Its own vocabulary.** A method that needs module constants nobody else reads has brought its own domain in with it.
- **A different growth rate.** Lifecycle code is written once and rarely touched; a dispatch table grows with every feature. **MUST NOT** tie a stable thing to a growing one.
- **Its own auxiliaries.** **2+** private methods serving one public method is a class waiting to be named.

The host **constructs and composes** the extracted classes; it **MUST NOT** reach inside them.

**Counter-rule (do NOT split):** a method **MUST NOT** be extracted only because a file is long. One class of 200 lines doing one job is healthier than four files that must be read together to follow one path.

## DTO

A DTO is the data a flow carries, in object form: created with `new`, filled by whoever owns the flow, rendering its external shape (`toJson()`). The Container decides, not the shape — a class under `Services/` that is **not** `@injectable` is a DTO and **MUST** move to `src/app/Dtos/<Name>Dto.ts`. (The inverse, an injectable DTO, is lint-enforced.) A DTO **MUST NOT** read infrastructure it was never handed (Config, the Container, a requester): whoever builds it passes the values in.

## Text as data

Long text the program *carries* — AI prompts and agent instructions, message templates, static domain lists — is **data**, and `Instructions/` is its folder. Only projects that carry such text have it; it is not part of the minimum spine.

- **One coherent unit per file**, named for what it is (`DevelopmentProcess.ts`, `Workspace.ts`, `Adjustment.ts`), exported through the barrel.
- A unit **MAY** be a function whose entire body is one template literal — the parameter fills a slot in the text. It is still data, not logic.
- The consuming Service **composes** named units and **MUST NOT** author fragments inline:

```typescript
const sections = [
    developmentProcess,
    workspaceInstruction(request.repos),
    request.adjustmentComments.length > 0 ? adjustmentInstruction(request.adjustmentComments) : null,
    cardInstruction(request.card),
];

return sections.filter(Boolean).join("\n\n");
```
