## Chemical-X Crawler API - Pages, Handlers, BrowserManager

Web automation architecture over Puppeteer/Playwright. Requires a browser driver installed separately.

```typescript
import { BrowserManager, BasePage, BaseHandler, Browser, Context, Page, Container } from "@odg/chemical-x";
```

---

### BrowserManager

Central orchestrator that creates Browser and Context instances through factories injected by the consumer.

**Signature:**

```typescript
class BrowserManager<BrowserClassEngine, ContextClassEngine, PageClassEngine> {
    constructor(
        $newBrowser: CreateBrowserFactoryType<BrowserClassEngine, ContextClassEngine, PageClassEngine>,
        $newContext: CreateContextFactoryType<ContextClassEngine, PageClassEngine>,
        $newPage: CreatePageFactoryType<ContextChemicalXInterface<ContextClassEngine>, PageClassEngine>,
    )

    async newBrowser(
        browser: () => Promise<BrowserClassEngine>,
    ): Promise<BrowserChemicalXInterface<...> & BrowserClassEngine>

    async newPersistentContext(
        context: () => Promise<ContextClassEngine>,
    ): Promise<ContextChemicalXInterface<...> & ContextClassEngine>
}
```

**Responsibilities:**

- Creates `Browser` instances via `newBrowser()` — takes a factory that returns the browser engine
- Creates persistent contexts via `newPersistentContext()` — takes a factory that returns the context engine
- **Does not auto-select the driver**: the consumer sets Puppeteer or Playwright through the injected factory
- Returns objects that combine the Chemical-X interface with the native engine (via the `@getterAccess` proxy)

**Lifecycle:**

1. The consumer instantiates `BrowserManager` with the factories (usually via Container/DI)
2. `newBrowser(() => puppeteer.launch())` → returns a `Browser` proxying Puppeteer
3. `browser.newContext(options?)` → returns a proxied `Context`
4. `context.newPage()` → returns a proxied `Page`

---

### Browser, Context, Page (Wrappers)

`@getterAccess` wrappers that delegate access to the native engine transparently.

**Browser:**

```typescript
@ODGDecorators.getterAccess()
class Browser<BrowserClassEngine, ContextClassEngine, PageClassEngine>
    implements GetterAccessInterface, BrowserChemicalXInterface<...> {

    $browserInstance: BrowserClassEngine;
    async defaultContextOptions(): Promise<ContextOptionsLibraryInterface>;
    async newContext(options?): Promise<ContextChemicalXInterface<...> & ContextClassEngine>;
    contexts(): Array<ContextChemicalXInterface<...> & ContextClassEngine>;
    __get(key: PropertyKey): unknown;
}
```

**Context:**

```typescript
@ODGDecorators.getterAccess()
class Context<ContextClassEngine, PageClassEngine>
    implements GetterAccessInterface, ContextChemicalXInterface<...> {

    $contextInstance: ContextClassEngine;
    async defaultPageOptions(): Promise<PageOptionsLibraryInterface>;
    async newPage(options?): Promise<PageChemicalXInterface<...> & PageClassEngine>;
    pages(): Array<PageChemicalXInterface<...> & PageClassEngine>;
    __get(key: PropertyKey): unknown;
}
```

**Page:**

```typescript
@ODGDecorators.getterAccess()
class Page<ContextClassEngine, PageClassEngine>
    implements GetterAccessInterface, PageChemicalXInterface<...> {

    $pageInstance: PageClassEngine;
    context(): ContextChemicalXInterface<...> & ContextClassEngine;
    __get(key: PropertyKey): unknown;
}
```

All three use `@getterAccess` to delegate property/method access to the underlying engine: `__get` returns the wrapper's own member when it exists, otherwise the engine's (methods bound to the engine). This lets you call native Puppeteer/Playwright methods directly on the wrapper.

---

### Module augmentation (Playwright)

The consumer declares `@types/ExtraBrowser.d.ts`, extending **every** native driver type — not only `Page`:

```typescript
import type { Browser as BrowserBase, Context as ContextBase, Page as PageBase } from "../src/Browser";

declare module "playwright" {
    interface Page extends PageBase { }
    interface Frame extends PageBase { }
    interface BrowserContext extends ContextBase { }
    interface Browser extends BrowserBase { }
}
```

**Why all three levels?** `Page.context()` returns `ContextChemicalXInterface & BrowserContext`. If only `Page` is augmented, the native `BrowserContext` lacks `$contextInstance` and `tsc` breaks. Extending `BrowserContext` with the consumer's `Context` class makes the native type include `$contextInstance`, `defaultPageOptions()`, etc.

**Rules:**

- Use `declare module "playwright"` (not `playwright-core`)
- Keep the file in `@types/` with `typeRoots` in `tsconfig.json`
- Consumer classes (`Browser`, `Context`, `Page`) stay minimal — only overrides such as `defaultContextOptions()`
- `PageClassEngine = Page` in `engine.ts` already brings the custom methods into `BasePage`

Reference: [Stanley-Crawler-Event](https://github.com/ODGodinho/Stanley-Crawler-Event) (`@types/ExtraBrowser.d.ts`).

---

### BasePage (Abstract)

Defines one page per **intent**, not per URL. Implements `AttemptableInterface`, with lifecycle hooks for retry via `@attemptableFlow`.

**Signature:**

```typescript
abstract class BasePage<PageClassEngine> implements PageInterface {
    currentAttempt: number = 0;
    page?: PageClassEngine;

    abstract readonly $s?: SelectorType;  // This page's own selectors
    abstract readonly $$s?: SelectorType; // Selector map (leaves, bundles or cascade)

    setPage(page: PageClassEngine): this;

    // Required (abstract)
    abstract execute(): Promise<void>;    // The page's main action
    abstract attempt(): Promise<number>;  // Returns the number of attempts

    // Optional hooks (@attemptableFlow lifecycle)
    success?(): Promise<void>;
    failure?(exception: Exception): Promise<void>;
    retrying?(exception: Exception, attempt: number): Promise<RetryAction>;
    finish?(exception?: Exception): Promise<void>;
    sleep?(): Promise<number>;
}
```

**Page Intent Design:**

> Pages are grouped by **INTENT**, not by URL. One URL can have several Pages.

Examples:
- `LoginPage` (intent: authenticate) — URL: `/login`
- `LoginVerificationPage` (intent: check the login worked) — URL: `/login` or `/dashboard`
- `HomeContentPage` (intent: extract content) — URL: `/`
- `HomeAdPage` (intent: extract ads) — URL: `/`

**Lifecycle** (with `@attemptableFlow`; full order in [attemptable-flow.md](./attemptable-flow.md)):

1. `setPage(page)` — injects the browser page instance
2. `execute()` — runs the action (navigate, fill, click)
3. On failure → `retrying(exception, attempt)` decides whether to retry
4. Always, first → `finish(exception?)`
5. On success → `success()`
6. On final failure → `failure(exception)` (or rethrow when `failure()` is not declared)

---

### BaseHandler (Abstract)

Validates page transitions and results. **Handlers validate, they do not perform actions.**

**Signature:**

```typescript
abstract class BaseHandler<PageClassEngine> implements HandlerInterface {
    currentAttempt: number = 0;
    page?: PageClassEngine;

    abstract readonly $$s: SelectorType;

    setPage(page: PageClassEngine): this;

    // Concrete
    async execute(): Promise<void>;
    async successSolution(): Promise<HandlerSolutionType>; // Returns RetryAction.Resolve

    // Required (abstract)
    abstract waitForHandler(): Promise<HandlerFunction>;   // Returns an Exception or a solution function
    abstract attempt(): Promise<number>;

    // Optional hooks
    success?(): Promise<void>;
    failure?(exception: Exception): Promise<void>;
    retrying?(exception: Exception, attempt: number): Promise<RetryAction>;
    finish?(exception?: Exception): Promise<void>;
    sleep?(): Promise<number>;
}
```

`execute()` is concrete: it runs its own `retry()` loop over `waitForHandler()` and the solution, then the same hooks in the same order as `@attemptableFlow` (`finish()` first, then `success()` or `failure()`/rethrow). Do not add `@attemptableFlow` to a Handler: it would wrap that loop in a second one and run every hook twice.

**Handler return types:**

```typescript
type HandlerSolutionType = Exception | Exclude<RetryAction, RetryAction.Default | RetryAction.Throw>;
type HandlerFunction = Exception | (() => Promise<HandlerSolutionType>);
```

**Handler Pattern:**

> "Pages execute. Handlers validate. Handlers declare a Solution or an Exception."

- `waitForHandler()` returns an `Exception` → failure detected; no further retries
- `waitForHandler()` returns `() => Promise<HandlerSolutionType>` → a solution is available
- The solution may be: `RetryAction.Resolve` (success), `RetryAction.Retry` (try again: restarts the whole handler with a fresh `retry()` count and skips `retrying()`; `currentAttempt` is not reset and keeps counting across the restart)
- A **thrown** exception goes through the normal retry (`retrying()`, `attempt()` count)
- A Handler **NEVER** interacts with the page directly
- A Handler **NEVER** calls other Pages to solve problems
- A Handler **NEVER** fails silently

---

### Container / DI

Chemical-X uses Inversify for DI. `@ODGDecorators.injectable(name)` registers metadata; the consumer must call `ODGDecorators.loadModule(container)`.

**Rules:**

1. `ODGDecorators.loadModule(container)` is **required** before running any registered Page/Handler
2. DI binding is the **consumer's responsibility** — Chemical-X does not auto-wire
3. `Container.getOptional(name)` returns `undefined` when the service is not bound (`get()` throws)
4. Puppeteer/Playwright must be injected via the Container or passed to the `BrowserManager` constructor

---

### Workflow Example

Full flow: site login with 2FA handling.

```
1. Create LoginPage (intent: authenticate)
   → setPage(page) → execute() (navigate, fill credentials, click login)

2. Create LoginHandler (intent: validate the login result)
   → setPage(page) → waitForHandler()
   → Detects 2FA required → return a solution function (it resolves to a HandlerSolutionType, never a Page)
   → Detects login error → return new InvalidCredentialsException()
   → Detects success → return successSolution() (RetryAction.Resolve)

3. If 2FA was required:
   → Create TwoFaPage (intent: solve 2FA)
   → setPage(page) → execute() (fill the 2FA code)

4. Create DashboardHandler (intent: check the dashboard was reached)
   → setPage(page) → waitForHandler()
   → Checks URL/content → return successSolution()
```

See also: `tests/vitest/Handlers/` and `tests/vitest/Pages/` (package repo only, not shipped) for real implementation examples.
