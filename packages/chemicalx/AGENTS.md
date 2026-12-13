## @odg/chemical-x - Consumer Guide

## 🎯 Purpose

- TypeScript framework for web automation (scraping, crawling): abstraction over Puppeteer/Playwright, retry with lifecycle hooks, and a decorator-based DSL.
- Utility helpers (`retry`, `sleep`, `timeout`, `throwIf`) for async flow control with typed error handling.
- Page/Handler architecture: Pages act by **intent** (not by URL); Handlers validate transitions and declare solutions or exceptions.

## 🚀 Quick Start

```typescript
// Helpers — no browser driver needed
import { retry, sleep, timeout, throwIf, RetryAction } from "@odg/chemical-x";

const result = await retry({
    times: 3,
    sleep: 1000,
    callback: async (attempt) => { /* retriable operation */ },
});

// Crawler — requires Puppeteer or Playwright installed
import { BrowserManager, BasePage, BaseHandler, Container } from "@odg/chemical-x";
```

## 📜 Quick API Reference

**Helpers** — async flow control:

| Function | Purpose |
|---|---|
| `retry(options)` | Retries a callback N times with sleep, abort signal, and a `when` callback that picks the action per attempt |
| `sleep(ms, options?)` | Async pause with `AbortSignal` support |
| `timeout(options)` | Wraps a callback with a time limit; throws `TimeoutException` when exceeded |
| `throwIf(condition, exception)` | Throws conditionally; typed `never` when `condition: true` |

📖 See also: [docs/helpers.md](docs/helpers.md)

**Decorators** — class DSL:

| Decorator | Purpose |
|---|---|
| `@ODGDecorators.attemptableFlow()` | Class-level retry with lifecycle hooks (`attempt`, `sleep`, `success`, `failure`, `retrying`, `finish`). **Required reading before editing:** [docs/attemptable-flow.md](docs/attemptable-flow.md) |
| `@ODGDecorators.getterAccess()` | Proxy that routes every property access through `__get(key, value)` |
| `@ODGDecorators.injectable(name, scope?)` | Registers the class for the Container (Inversify) |
| `@ODGDecorators.registerListener(event, container, options)` | Registers an event listener for a Container EventEmitter |

📖 See also: [docs/decorators.md](docs/decorators.md)

**Crawler** — web automation:

| Class | Purpose |
|---|---|
| `BrowserManager` | Orchestrator: creates Browser and Context instances through injected factories |
| `Browser` | `@ODGDecorators.getterAccess()` wrapper over the browser engine; manages Contexts |
| `Context` | Wrapper over the browser context; manages Pages |
| `Page` | Wrapper over the browser page, with access to the parent Context |
| `BasePage` (abstract) | Defines one page per intent; implements `execute()` + `attempt()` + selectors `$s`/`$$s` |
| `BaseHandler` (abstract) | Validates transitions; implements `waitForHandler()` + `attempt()`; declares a Solution or an Exception |

📖 See also: [docs/crawlers.md](docs/crawlers.md)

**Support** — typed utilities:

| Class | Purpose |
|---|---|
| `Str` | String handling: money extraction (`money()`, `moneys()`), `onlyNumbers()`, `ucFirst()`, `isJson()`, `formatUnicorn()` |
| `Num` | Number wrapper with `toNative()` and `clone()` |
| `Arr<Type>` | Array wrapper with `random(length?)` and `clone()` |
| `File` | File existence check via `exists()`. Node/Bun only: not in `@odg/chemical-x/portable` |
| `UserAgent` | Browser identity: `toString()` (UA string), `brands()`, `fullVersionList()`, `headers()`, `acceptLanguageHeader()`, `metadata()`, `cdpParams()` |

**Enums:**

| Enum | Values |
|---|---|
| `RetryAction` | `Retry` (force a retry), `Throw` (throw), `Resolve` (resolve with `undefined`), `Default` (follow `times`) |
| `UserAgentPlatform` | `Windows`, `MacOS`, `Linux`, `Android`, `ChromeOS` — `Sec-CH-UA-Platform` tokens |
| `UserAgentVersionType` | `Major` (`Sec-CH-UA`), `Full` (`Sec-CH-UA-Full-Version-List`) |

**Container:**

- `Container<T>` extends `TypedContainer` (Inversify); adds `getOptional(name)`, which returns `undefined` when the name is not bound.

## 🚦 Key Rules

1. **`@attemptableFlow` — required reading**: **WHEN** a task writes, reviews, or debugs anything involving `@attemptableFlow` — the decorated class, its hooks (`attempt`, `sleep`, `retrying`, `finish`, `success`, `failure`), `currentAttempt`, or a caller of `execute()` on a decorated class — the agent **MUST** read [docs/attemptable-flow.md](docs/attemptable-flow.md) **before** editing. The decorator overrides **only** `execute()`, and the consequences do not follow from the signature: `execute()` is the only door into the flow, declaring `failure()` removes the rethrow, `sleep()` is read once, `RetryAction.Retry` ignores `times`.
   📖 See also: [docs/attemptable-flow.md](docs/attemptable-flow.md)

2. **`@attemptableFlow` vs `retry()`**: Use `@attemptableFlow` for class-level retry with the full lifecycle (attempt, success, failure, retrying, finish, sleep). Use `retry()` to retry one isolated callback.
   📖 See also: [docs/decorators.md](docs/decorators.md)

3. **`@getterAccess` — full Proxy**: Every property/method access goes through `__get(key, value)`. The Browser, Context and Page implementations use it to delegate to the underlying engine.
   📖 See also: [docs/decorators.md](docs/decorators.md)

4. **Page Intent Design**: Pages are grouped by **intent**, not by URL. One URL can have several Pages (e.g. `LoginPage` to authenticate, `HomeVerificationPage` to validate content).
   📖 See also: [docs/crawlers.md](docs/crawlers.md)

5. **Handler Validation Contract**: Handlers **validate**, they do not execute. `waitForHandler()` returns an `Exception` or `() => Promise<HandlerSolutionType>`. The handler declares a Solution (resolving to `RetryAction.Resolve`, `RetryAction.Retry` or an `Exception`) or an Exception. It never fails silently.
   📖 See also: [docs/crawlers.md](docs/crawlers.md)

6. **`ODGDecorators.loadModule(container)` is required**: Classes with `@ODGDecorators.injectable` are bound only after `ODGDecorators.loadModule(container)` runs, before execution. DI binding is the consumer's responsibility.
   📖 See also: [docs/crawlers.md](docs/crawlers.md)

7. **`retry()` with a `when` callback**: `when(exception, attempt)` returns a `RetryAction` to decide per attempt: `Retry` (force), `Throw` (stop), `Resolve` (resolve with `undefined`), `Default` (follow the `times` count).
   📖 See also: [docs/helpers.md](docs/helpers.md)

8. **Selectors `$s` and `$$s` in Pages/Handlers**: both are `SelectorType` (`Record<string, …>`) maps; leaves are `string`, `RegExp`, `RegExp[]` or a nested map. `$s` holds the page's own selectors; `$$s` the selector map it reads from. `BasePage` declares both as `abstract readonly` and optional; `BaseHandler` declares only `$$s`, as required `abstract readonly`.
   📖 See also: [docs/crawlers.md](docs/crawlers.md)

9. **`AttemptableInterface` — base contract**: `BasePage` and `BaseHandler` both implement `AttemptableInterface`. Optional hooks: `success()`, `failure(exception)`, `retrying(exception, attempt)`, `finish(exception?)`, `sleep()`. Required: `execute()`, `attempt()`.
   📖 See also: [docs/decorators.md](docs/decorators.md)

10. **`UserAgent` — the seed is always the major**: The GREASE brand derives from the declared major version, never from `Math.random()`. The brand then rotates once per release and stays stable within the cycle, like native Chromium — a brand that does not match the declared major is itself an automation signal. Apply everything at once with `Emulation.setUserAgentOverride` and `cdpParams()`, so the UA string and the client hints tell the same story.

11. **`UserAgent` — the two CDP `platform` fields are different values**: `userAgentMetadata.platform` is the `Sec-CH-UA-Platform` token (`Windows`, `macOS`, `Chrome OS`); the top-level `platform` is what `navigator.platform` will report, frozen by Chromium to only four values (`Win32`, `MacIntel`, `Linux x86_64`, `Linux armv81`). Sending the hint token there exposes the override, because no real browser reports `Windows` in `navigator.platform`. `cdpParams()` already resolves both — do not build the payload by hand.

12. **`UserAgent` — `cdpParams().acceptLanguage` is CDP input, not a header**: `languages` is the native `intl.accept_languages` pref (list without weights). The HTTP request header is `acceptLanguageHeader()`. The CDP override does not reach Workers: they keep the browser's own list (in an incognito context, `language::GetIncognitoLanguageList`, e.g. pt-BR → `pt-BR,pt,en-US,en`), so send the same `cdpParams()` to `worker`/`service_worker` targets. In an incognito context, `languages` must be Chrome's incognito list for the first language (pt-BR → `pt-BR,pt,en-US,en`), because the override on the targets does not cover the service worker script request. The lib requires the list already expanded the way Chrome does it (`pt-BR,pt,en-US,en`) and throws `InvalidArgumentException` otherwise: empty list, more than 10 tags, malformed tag (comma, `q=`, space) or a list that is not expanded. Nothing is cut or corrected.

## 💥 Critical Exceptions

| Exception | When it is thrown | Handling |
|---|---|---|
| `BrowserException` | Never thrown by the lib: wrappers delegate to the engine without wrapping, so driver errors propagate as the driver's own errors. Exported for the consumer to throw/return on browser failures (crash, lost connection) | Catch and retry, or fallback |
| `BrowserInstanceException` | Never thrown by the lib (`newBrowser()`/`newPersistentContext()` propagate the factory's error as is). Exported for the consumer to signal browser create/init failures (extends `BrowserException`) | Check the driver setup, retry init |
| `RetryException` | `times` is not a number (`RetryException("Attempt is not a number")`) — the **only** site that throws it. When attempts run out, what propagates is the **original exception**, not a `RetryException` | Validate `times`/`attempt()`; on exhaustion, handle the domain exception |
| `TimeoutException` | The operation exceeds the `timeout()` limit | Catch and handle the timeout; raise the limit if the operation is legitimately slow |
| `InvalidArgumentException` | Invalid arguments: `timeout()` without a numeric `timeout`, `Arr.random()` on an empty array or with `length` out of range, `UserAgent` version without leading digits or invalid `languages`. Not thrown by `retry()` (`times < 1` runs a single attempt) | Validate inputs before calling the API |
| `MoneyNotFoundException` | `Str.money()` finds no money value in the string | Check the string format first |
| `MoneyMultipleResultException` | `Str.money()` finds several values; use `Str.moneys()` | Use `moneys()` for several values |

📖 See also: [docs/exceptions.md](docs/exceptions.md) for the full reference with try-catch examples.

## ⚠️ Integration Pitfalls

1. **Node 26+ (or Bun) required** for the main entry; earlier versions are not supported. The `/portable` entry also runs
   outside Node (see *Entry Points*).
2. **Puppeteer/Playwright NOT included**: Crawler APIs need a browser driver, which the consumer **must install separately**. Helpers and Decorators work without a driver.
3. **DI is the consumer's responsibility**: Chemical-X uses Inversify but **does not auto-wire**. The consumer must register bindings and call `ODGDecorators.loadModule(container)`.
4. **The driver is not auto-selected**: The consumer picks the driver through a Container binding or the `BrowserManager` constructor. Puppeteer and Playwright are interchangeable through configuration.
5. **`ODGDecorators.loadModule(container)` before executing**: Without this call, classes registered with `@ODGDecorators.injectable` are not available in the container.
6. **Pages by intent, not by URL**: Do not assume 1:1 between URL and Page. Model Pages by the desired responsibility/action.
7. **Handlers validate, they do not act**: A Handler never interacts with the page directly nor calls other Pages. It declares a Solution or an Exception.
8. **Runtime dependencies**: `@odg/exception` and `inversify` are required at runtime.
9. **Decorator order**: `@ODGDecorators.injectable()` must be the first decorator, above all the others, so the container never gets the class without the other decorators applied.

## 📖 Detailed Documentation

| Document | Content |
|---|---|
| [docs/attemptable-flow.md](docs/attemptable-flow.md) | **`@attemptableFlow` in depth** — `execute()` as the only door into the flow, exact lifecycle order, traps (`failure()` removes the rethrow, `sleep()` read once, `Retry` ignores `times`). Required reading when touching the decorator |
| [docs/helpers.md](docs/helpers.md) | Full guide to `retry()`, `sleep()`, `timeout()`, `throwIf()` with usage patterns |
| [docs/crawlers.md](docs/crawlers.md) | Crawler architecture: BrowserManager, Pages, Handlers, Container/DI, workflow examples |
| [docs/decorators.md](docs/decorators.md) | `@ODGDecorators.attemptableFlow`, `@ODGDecorators.getterAccess`, `@ODGDecorators.injectable` with lifecycle and examples |
| [docs/exceptions.md](docs/exceptions.md) | Full exception reference with trigger, handling and examples |

## 🔗 Public Interfaces

| Interface | Purpose |
|---|---|
| `AttemptableInterface` | Base contract for Pages and Handlers: `execute()`, `attempt()`, optional hooks |
| `PageInterface` | Extends `AttemptableInterface`; contract for `BasePage` |
| `HandlerInterface` | Extends `AttemptableInterface`; adds `waitForHandler()` |
| `GetterAccessInterface` | Defines `__get(key, value)` for classes with `@getterAccess` |
| `CloneableInterface` | Defines `clone()` for Support utilities (`Str`, `Num`, `Arr`) |
| `NativeInterface<Type>` | Defines `toNative()` for conversion to the primitive type |
| `RetryOptionsInterface` | `retry()` parameters: `times`, `sleep`, `callback`, `signal` |
| `TimeoutOptionsInterface` | `timeout()` parameters: `name`, `timeout`, `callback` |
| `UserAgentOptionsInterface` | `UserAgent` parameters: only `version` is required; the rest falls back to the platform profile |
| `UserAgentBrandInterface` | `brand` + `version` pair of one brand list entry |
| `UserAgentMetadataInterface` | CDP `userAgentMetadata` (`brands`, `fullVersionList`, `platform`, `mobile`, ...) |
| `UserAgentOverrideInterface` | Full `Emulation.setUserAgentOverride` payload (`platform` = frozen `navigator.platform`) |
| `UserAgentHeadersInterface` | `Sec-CH-UA-*` headers, already serialized |

## 🔍 Entry Points

- **Main**: `import { retry, sleep, BrowserManager, BasePage, ... } from "@odg/chemical-x"`
- **Container only**: `import { Container } from "@odg/chemical-x/container"`
- **Portable**: `import { ODGDecorators, detach } from "@odg/chemical-x/portable"` — everything except `File`, with
  no `node:*` anywhere in its import graph, types included. For code that also runs outside Node/Bun (React Native,
  browser). `Arr.random` needs a global `crypto.getRandomValues`: on React Native load a
  polyfill (`react-native-get-random-values`) before the first import. The decorator registry lives in `Reflect`
  metadata, so the two entries share it.
