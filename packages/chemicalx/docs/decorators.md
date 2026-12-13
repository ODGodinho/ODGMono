## Chemical-X Decorators - @ODGDecorators.attemptableFlow, @ODGDecorators.getterAccess, @ODGDecorators.injectable

Decorator-based DSL for retry with lifecycle, access interception and DI registration.

```typescript
import { ODGDecorators } from "@odg/chemical-x";
```

---

### `@ODGDecorators.attemptableFlow()`

Class decorator that adds retry with a full lifecycle. It replaces the class with a subclass that overrides **`execute()` and nothing else**, based on `AttemptableInterface`.

> 📖 **Before touching anything involving `@attemptableFlow`, read [attemptable-flow.md](./attemptable-flow.md)** — surface contract (`execute()` is the only door into the flow), lifecycle order, `currentAttempt`, and the decorator's traps. Hook signatures, optionality and purpose live in `dist/Interfaces/AttemptableFlow.d.ts`.

**Usage:**

```typescript
@ODGDecorators.attemptableFlow()
class MyPage extends BasePage<PageEngine> {
    // ...
}
```

**Example:**

```typescript
@ODGDecorators.attemptableFlow()
class LoginPage extends BasePage<PuppeteerPage> {
    readonly $s = { form: "form#login" };
    readonly $$s = {
        username: "input[name=username]",
        password: "input[name=password]",
        submit: "button[type=submit]",
    };

    async attempt(): Promise<number> {
        return 3;
    }

    async execute(): Promise<void> {
        await this.page!.type(this.$$s.username, "user@example.com");
        await this.page!.type(this.$$s.password, "password123");
        await this.page!.click(this.$$s.submit);
    }

    async sleep(): Promise<number> {
        return 2000; // 2s between attempts
    }

    async success(): Promise<void> {
        console.log("Login successful");
    }

    async failure(exception: Exception): Promise<void> {
        console.error("Login failed after all attempts:", exception.message);
    }

    async retrying(exception: Exception, attempt: number): Promise<RetryAction> {
        if (exception instanceof BrowserException) return RetryAction.Throw;
        return RetryAction.Default;
    }
}
```

See also: [attemptable-flow.md](./attemptable-flow.md) for the full contract, and `tests/vitest/Pages/` (package repo only, not shipped) for Pages with `@attemptableFlow`.

---

### `@ODGDecorators.getterAccess()`

Class decorator that creates a Proxy intercepting **every** property/method access through `__get(key, value)`.

**Usage:**

```typescript
@ODGDecorators.getterAccess()
class MyWrapper implements GetterAccessInterface {
    __get(key: PropertyKey, value: unknown): unknown {
        // Intercepts every access
        return value;
    }
}
```

**Proxy behavior:**

- **Every** property access (read) goes through `__get(key, value)`, where:
  - `key` = name of the accessed property
  - `value` = original value of the property (if any)
- Enables: transparent delegation to the engine, validation, lazy-load, tracking, logging

**Internal use in Chemical-X:**

`Browser`, `Context` and `Page` use `@getterAccess` to delegate to the native engine:

```typescript
@ODGDecorators.getterAccess()
class Browser<BrowserClassEngine, ...> implements GetterAccessInterface {
    $browserInstance: BrowserClassEngine;

    __get(key: PropertyKey): unknown {
        // Own members first (newContext, contexts, ...)
        if (key in this) return Reflect.get(this, key);

        // Otherwise delegate to the native engine (Puppeteer/Playwright); methods are bound to it
        const property = (this.$browserInstance as Record<PropertyKey, unknown>)[key];
        return typeof property === "function"
            ? property.bind(this.$browserInstance)
            : Reflect.get(this.$browserInstance, key);
    }
}
```

This allows:
```typescript
const browser = await manager.newBrowser(() => puppeteer.launch());
// Call native Puppeteer methods directly on the wrapper:
await browser.close(); // Delegated via __get → puppeteerBrowser.close()
```

See also: `tests/vitest/puppeteer/` and `tests/vitest/playwright/` (package repo only) for usage with real drivers.

---

### `@ODGDecorators.injectable(name, scope?)`

Registers the class for the Container (Inversify) with `@injectable()` and `@injectFromHierarchy()`.

**Usage:**

```typescript
@ODGDecorators.injectable("LoginPage")
@ODGDecorators.attemptableFlow()
class LoginPage extends BasePage<PageEngine> {
    // ...
}
```

**Rules:**

1. Defines DI metadata — **does not bind into the Container by itself**
2. The consumer **must** call `ODGDecorators.loadModule(container)` to apply the bindings
3. Combined with `@attemptableFlow` on Pages. Not on Handlers: `BaseHandler.execute()` already runs its own flow ([crawlers.md](./crawlers.md) → *BaseHandler (Abstract)*)
4. `name` is the binding identifier in the Container
5. Must always sit above every other decorator (e.g. `@attemptableFlow`): decorators apply bottom-up, so the class is registered after the other decorators have processed it

---

### `@registerListener(eventName, containerName, options)`

Registers an event listener for a Container EventEmitter via metadata.

**Usage:**

```typescript
@ODGDecorators.registerListener("page:loaded", "PageEventEmitter", { once: true })
class PageLoadedListener {
    // ...
}
```

---

### Comparison - When to Use

| Scenario | Tool | Reason |
|---|---|---|
| Simple callback retry | `retry()` | Isolated function, no lifecycle, no state |
| Whole-class retry with hooks | `@ODGDecorators.attemptableFlow` | Full lifecycle: attempt, success, failure, retrying, finish, sleep |
| Intercept properties | `@ODGDecorators.getterAccess` | Transparent proxy for delegation/validation |
| Register in the Container | `@ODGDecorators.injectable` | DI via Inversify with hierarchy |
| Callback with a timeout | `timeout()` | No retry, only a time limit |
| Retriable class with a timeout | `@ODGDecorators.attemptableFlow` + `timeout()` inside `execute()` | Combine both for retry + timeout |

**Rule of thumb:**
- Use `retry()` to retry **a function**
- Use `@ODGDecorators.attemptableFlow` to retry **a class behavior** with state and lifecycle
- Variable backoff between attempts requires calling `retry()` directly — the decorator's `sleep()` is read only once ([attemptable-flow.md](./attemptable-flow.md))

---

### Common Patterns

**Handler with a solution** (no `@attemptableFlow`: `BaseHandler` runs its own flow):

```typescript
@ODGDecorators.injectable("LoginHandler")
class LoginHandler extends BaseHandler<PuppeteerPage> {
    readonly $$s = {
        errorMsg: ".error-message",
        dashboard: "#dashboard",
        twoFa: "#two-fa-form",
    };

    async attempt(): Promise<number> {
        return 5;
    }

    async waitForHandler(): Promise<HandlerFunction> {
        // Wait for one of the selectors to appear on the page
        const found = await this.page!.waitForSelector(
            [this.$$s.errorMsg, this.$$s.dashboard, this.$$s.twoFa].join(", "),
        );

        const matches = async (selector: string): Promise<boolean> =>
            await found?.evaluate((element, css) => element.matches(css), selector) ?? false;

        if (await matches(this.$$s.errorMsg)) {
            return new BrowserException("Login failed");
        }

        if (await matches(this.$$s.twoFa)) {
            return async () => RetryAction.Retry; // Needs a retry (2FA page)
        }

        return async () => this.successSolution(); // RetryAction.Resolve
    }
}
```

**@ODGDecorators.getterAccess for a custom wrapper:**

```typescript
@ODGDecorators.getterAccess()
class CachedPage implements GetterAccessInterface {
    private cache = new Map<PropertyKey, unknown>();
    private wrapped: SomeEngine;

    __get(key: PropertyKey, value: unknown): unknown {
        if (this.cache.has(key)) return this.cache.get(key);
        const result = (this.wrapped as Record<PropertyKey, unknown>)[key];
        this.cache.set(key, result);
        return result;
    }
}
```

See also: `tests/vitest/Handlers/` and `tests/vitest/Listeners/` (package repo only) for real examples.
