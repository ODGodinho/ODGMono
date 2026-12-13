# Crawler scaffolding

`make:page`, `make:selector`, `make:handler`, `make:event` and `make:listener`. Read [AGENTS.md](../AGENTS.md)
first: its *Registration* section applies to every command here.

## Rules

- use `--handler` for a default `<pageName>Handler`, or `--handler-from` and/or `--handler-to` for transition handlers
- use `make:event` then `make:listener` (or `make:page --event <name>` / `--listeners`) so event contracts exist before
  listener scaffolds; prefer `make:page` with flags when page + wiring should stay aligned
- `make:page` registration can mutate multiple files transitively if `--selectors`, `--event`, `--listeners`,
  `--handler`, or transition handler flags are also enabled, because registration options propagate to generated
  add-ons

## Naming Rules

### Event and listener input

- Pass the **base** name to `make:event` (`Login` → `LoginEvent` in `EventName`).
- Pass the listener **base** name to `make:listener` (`LoginSave` → class `LoginSaveEventListener`); pass `--event` as
  the **base** of the existing event (`Login` → listens to `LoginEvent`).

### Handler naming

- If the handler validates a result, use `ExampleHandler`.
- If the handler validates a transition, use `ExampleToDestinationHandler`.
- Do not name a handler only by the next service step.

### Selector naming

- Follow the naming convention already used in the selector namespace.
- Do not mix prefixed and non-prefixed selectors in the same domain without explicit reason.

## make:page

Purpose:

- Generate a new crawler page scaffold.

Syntax:

```bash
yarn odg make:page <pageName>
```

Flags:

- `-p, --path` → output path for the page. Default: `./src/Pages/`
- `-s, --selectors` → also generate selectors for the page. Default: `false`
- `--selectorPath` → custom selector output path. Default: `./src/Selectors/`
- `-e, --event <eventBaseName>` → event **base** name for this page (`Login` → `EventName.LoginEvent` +
  `EventsInterface` entry; enum/interface updates are idempotent if the member already exists). When `--listeners` is
  set, the listener subscribes to this event; if the flag is omitted, the listener uses `<pageName>Event`
- `--listeners` → scaffold `<pageName>EventListener` (event binding: `--event` or `<pageName>`). Default: `false`
- `--listenersPath` → folder for listener `.ts` when `--listeners` is set. Default: `./src/app/Listeners/`
- `--handlerPath` → custom handler output path when generating a handler alongside the page. Default:
  `./src/Handlers/`
- `--handler` → also generate default `<pageName>Handler` (non-transition). Default: `false`
- `--handler-from` → generate handler using `<from>To<to>Handler` convention
- `--handler-to` → generate handler using `<from>To<to>Handler` convention
- `--register` → post-scaffold registration. Default: `true`; `--register=false` or `--no-register` turns it off (see [AGENTS.md](../AGENTS.md) → *Registration*)
- `--containerEnumPath` → custom ContainerName enum path. Default: `./src/app/Enums/ContainerName.ts`
- `--eventEnumPath` → custom EventName enum path. Default: `./src/app/Enums/EventName.ts`
- `--configEnumPath` → custom ConfigName enum path. Default: `./src/app/Enums/ConfigName.ts`. Page registration writes
  nothing there; it is only a `--typeImport` target
- `--containerInterfacePath` → custom ContainerInterface path. Default: `./@types/ContainerInterface.d.ts`
- `--eventsInterfacePath` → custom EventsInterface path. Default: `./@types/EventsInterface.d.ts`
- `--pagesIndexPath` → custom pages barrel path. Default: `./src/Pages/index.ts`
- `--selectorsIndexPath` → custom selectors barrel path. Default: `./src/Selectors/index.ts`
- `--handlersIndexPath` → custom handlers barrel path. Default: `./src/Handlers/index.ts`
- `--listenersIndexPath` → custom listeners barrel path. Default: `./src/app/Listeners/index.ts`
- `--envExamplePath` → custom `.env.example` path. Default: `./.env.example`. Accepted, but `make:page` writes nothing
  there
- `--typeImport <statement>` → explicit top-level import statement to inject. Repeatable.
- `--eventPayloadType <type>` → explicit EventsInterface payload type. Default: `EventBrowserParameters`

Registration writes: `ContainerName.<Name>Page = "<dot.lower>"` (`GoogleLoginPage` → `"google.login.page"`), the
pages barrel export, and in `ContainerInterface` the `[ContainerName.<Name>Page]: <Name>Page;` property plus
`<Name>Page` in the `import { ... } from "@pages"`. Each add-on registers as its own command below.

Operational notes:

- `make:page` triggers handler generation if `handlerPath` is set (the CLI always sets it) and any of `--handler`,
  `--handler-from`, or `--handler-to` is provided (`--handler` scaffolds `<pageName>Handler`; from/to scaffolds a
  transition handler).
- The command input is the base page name, not the final class name with `Page` suffix.
- `--listeners` requires `--listenersPath` (or rely on the CLI default); if the path is omitted in programmatic calls,
  no listener file is created.
- Registration flags are forwarded to the selector/event/listener/handler add-ons generated by the same `make:page`
  command.
- Prefer explicit registration flags instead of assuming app structure when the target project differs from the
  default ODG layout.
- The page file is written first, then each add-on: if an add-on's file already exists, the command stops there and
  the files written before it stay.

Examples:

```bash
# Generate only page
# Output file: src/Pages/SearchPage.ts
yarn odg make:page Search

# Generate Page + selector
# output file: src/Pages/LoginPage.ts  &  src/Selectors/LoginSelector.ts
yarn odg make:page Login --selectors

# Generate Page + event contract for Login (EventName + EventsInterface)
yarn odg make:page Login --event Login

# Generate Page + listener class (default: listens to LoginEvent, runs LoginPage)
# output: src/Pages/LoginPage.ts & src/app/Listeners/LoginEventListener.ts
yarn odg make:page Login --listeners

# Page listener bound to another event (CheckoutEvent / CheckoutPage)
yarn odg make:page Login --listeners --event Checkout

# Generate Page + selector + event + listener
yarn odg make:page Login --selectors --event Login --listeners

# Generate Page + default handler (same base name as the page)
# output files: src/Pages/LoginPage.ts & src/Handlers/LoginHandler.ts
yarn odg make:page Login --handler

# Generate Page + transition handler (requires at least one of --handler-from/--handler-to)
# output files: src/Pages/LoginPage.ts  &  src/Handlers/Auth/LoginToSearchHandler.ts
yarn odg make:page Login --handler-to Search --handlerPath src/Handlers/Auth

# Generate Page + transition handler (requires --handler-from/--handler-to)
# output files: src/Pages/LoginPage.ts  &  src/Handlers/HomeToLoginHandler.ts
yarn odg make:page Login --handler-from Home --handlerPath src/Handlers
```

## make:selector

Purpose:

- Generate a selector object HTML scaffold.

Syntax:

```bash
yarn odg make:selector <selectorName>
```

Flags:

- `-p, --path` → output path for selectors. Default: `./src/Selectors/`
- `--register` → post-scaffold registration. Default: `true`; `--register=false` or `--no-register` turns it off (see [AGENTS.md](../AGENTS.md) → *Registration*)
- `--selectorsIndexPath` → custom selectors barrel path. Default: `./src/Selectors/index.ts`
- `--typeImport <statement>` → explicit top-level import statement to inject. Repeatable.

Registration writes: the selectors barrel export only (no `ContainerName` entry).

Operational notes:

- The command input is the base selector name.
- Preserve the naming convention already used by the selector namespace.

Examples:

```bash
# Generate selector in default path
# Output file: src/Selectors/SearchSelector.ts
yarn odg make:selector Search

# Generate selector in specific subdirectory
# Output file: src/Selectors/Auth/GoogleLoginSelector.ts
yarn odg make:selector GoogleLogin -p src/Selectors/Auth
```

## make:handler

Purpose:

- Generate a handler scaffold.

Syntax:

```bash
yarn odg make:handler <handlerName>
```

Flags:

- `--handler-from` → origin name for `FromTo` handler generation
- `--handler-to` → destination name for `FromTo` handler generation
- `-p, --path` → output path for handlers. Default: `./src/Handlers/`
- `--register` → post-scaffold registration. Default: `true`; `--register=false` or `--no-register` turns it off (see [AGENTS.md](../AGENTS.md) → *Registration*)
- `--containerEnumPath` → custom ContainerName enum path. Default: `./src/app/Enums/ContainerName.ts`
- `--containerInterfacePath` → custom ContainerInterface path. Default: `./@types/ContainerInterface.d.ts`
- `--handlersIndexPath` → custom handlers barrel path. Default: `./src/Handlers/index.ts`
- `--typeImport <statement>` → explicit top-level import statement to inject. Repeatable.

Generated naming:

- Without `--handler-from` and `--handler-to` → `<HandlerName>Handler`
- With either flag → `<From>To<To>Handler`; the side not given is the positional name

Registration writes: `ContainerName.<Class> = "<dot.lower>"` (`BuyToPaymentHandler` → `"buy.to.payment.handler"`),
the handlers barrel export, and in `ContainerInterface` the `[ContainerName.<Class>]: <Class>;` property plus
`<Class>` in the `import { ... } from "@handlers"`.

Operational notes:

- Use `ExampleHandler` when the handler validates a result.
- Use `ExampleToDestinationHandler` only when the handler validates a specific transition.
- If the validation responsibility is unclear, ask before choosing the name.
- The positional name always names the selector bundle the stub reads: `this.$$s.<positionalCamel>Selector`.

Examples:

```bash
# Generate handler — check a result (without transition)
# Output file: src/Handlers/LoginHandler.ts
yarn odg make:handler Login

# Transition handler — validate transition from Buy to Payment
# Output file: src/Handlers/BuyToPaymentHandler.ts
yarn odg make:handler Buy --handler-to Payment

# Transition handler with explicit from and to in custom path
# The positional argument (Flow) is not in the class name when both --handler-from and --handler-to are used;
# it still names the selector bundle ($$s.flowSelector)
# Output file: src/Handlers/Checkout/BuyToPaymentHandler.ts
yarn odg make:handler Flow --handler-from Buy --handler-to Payment -p src/Handlers/Checkout
```

## make:event

Purpose:

- Register a new **event contract**: `EventName.<Name>Event` and `[EventName.<Name>Event]: <payloadType>` in the
  EventsInterface file. Does **not** create a listener file.

Syntax:

```bash
yarn odg make:event <eventName>
```

Flags:

- `-p, --path` → EventName enum file path. Default: `./src/app/Enums/EventName.ts`
- `--register` → registration (enums + `EventsInterface`). Default: `true`; `--register=false` or `--no-register` turns it off (see [AGENTS.md](../AGENTS.md) →
  *Registration*)
- `--eventsInterfacePath` → custom EventsInterface path. Default: `./@types/EventsInterface.d.ts`
- `--containerEnumPath`, `--containerInterfacePath` → accepted (same defaults as the other `make:*` commands); the event
  writes nothing there, they are only `--typeImport` targets
- `--typeImport <statement>` → explicit top-level import statement to inject. Repeatable.
- `--eventPayloadType <type>` → explicit EventsInterface payload type. Default: `EventBrowserParameters`

Registration writes: `EventName.<Name>Event = "<Name>Event"` and the `[EventName.<Name>Event]: <payloadType>;`
property of the `EventBaseInterface` interface inside the EventsInterface file (not an interface named
`EventsInterface`).

Operational notes:

- Input is the **base** name (`Login` → enum member `LoginEvent`). Use `-p` for the EventName enum file path; use
  `make:listener` for listener class files.
- With registration, you still need `--eventPayloadType` (or default) so `EventsInterface` can be updated safely.

Examples:

```bash
# Add LoginEvent to EventName + EventsInterface (with registration)
yarn odg make:event Login --register

yarn odg make:event Search --register --eventPayloadType EventBrowserParameters
```

## make:listener

Purpose:

- Scaffold `<listenerName>EventListener` that listens to an **existing** `EventName.<event>Event` and injects the
  matching `<event>Page`.

Syntax:

```bash
yarn odg make:listener <listenerName> --event <eventBase>
```

Flags:

- `--event <eventBase>` → **required**. Base name of the event (`Login` → `EventName.LoginEvent`, injects `LoginPage`).
- `-p, --path` → folder for the new listener `.ts`. Default: `./src/app/Listeners/`
- `--register` → registers the event contract first (if missing), then the listeners barrel, ContainerName and
  `ContainerInterface` for the listener. Default: `true`; `--register=false` or `--no-register` turns it off (see [AGENTS.md](../AGENTS.md) → *Registration*)
- `--eventEnumPath`, `--eventsInterfacePath`, `--eventPayloadType` → same semantics as `make:event` (used when
  registration ensures the event exists)
- `--containerEnumPath`, `--containerInterfacePath`, `--listenersIndexPath`, `--typeImport` → same semantics as other
  `make:*` commands.

Registration writes: the `make:event` entries for `--event`, then the listeners barrel export,
`ContainerName.<Name>EventListener = "<dot.lower>"` (`LoginSaveEventListener` →
`"login.save.event.listener"`), and in `ContainerInterface` the
`[ContainerName.<Name>EventListener]: <Name>EventListener;` property plus `<Name>EventListener` in the
`import type { ... } from "@listeners"`.

Examples:

```bash
# After: yarn odg make:event Login --register
# Creates LoginSaveEventListener → EventName.LoginEvent, uses LoginPage in handler
yarn odg make:listener LoginSave --event Login --register
```
