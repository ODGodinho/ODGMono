## Chemical-X Exceptions - Reference Guide

Full reference of every public exception. All extend `Exception` from `@odg/exception`.

```typescript
import {
    BrowserException,
    BrowserInstanceException,
    RetryException,
    TimeoutException,
    InvalidArgumentException,
    MoneyNotFoundException,
    MoneyMultipleResultException,
} from "@odg/chemical-x";
```

---

### Exception Reference

#### `BrowserException`

| | |
|---|---|
| **Trigger** | Browser operation failure at runtime (crash, lost connection, invalid operation) |
| **When** | Never thrown by chemical-x itself: `Browser`/`Context`/`Page` delegate to the engine without wrapping, so a failed click, type or goto propagates the driver's own error. Exported for the consumer to throw or return (e.g. from `waitForHandler()`) |
| **Extends** | `Exception` (`@odg/exception`) |
| **Handling** | Catch and retry (via `@attemptableFlow`) or fallback |

```typescript
try {
    await page.execute();
} catch (exception) {
    if (exception instanceof BrowserException) {
        // Browser crashed or connection lost — retry or fallback
    }
}
```

---

#### `BrowserInstanceException`

| | |
|---|---|
| **Trigger** | Failure to create/initialize a browser instance |
| **When** | Never thrown by chemical-x itself: `BrowserManager.newBrowser()` and `BrowserManager.newPersistentContext()` propagate the factory's error as is. Exported for the consumer to signal init failures |
| **Extends** | `BrowserException` |
| **Handling** | Check the driver setup (Puppeteer/Playwright installed?), retry init |

```typescript
try {
    const browser = await manager.newBrowser(() => puppeteer.launch());
} catch (exception) {
    if (exception instanceof BrowserInstanceException) {
        // Driver not found or failed to start — check the installation
    }
}
```

---

#### `RetryException`

| | |
|---|---|
| **Trigger** | `retry()` received a `times` that is not a number (or `NaN`): `RetryException("Attempt is not a number")` — the only site that throws it |
| **When** | `retry({ times: undefined, ... })`, or an `attempt()` that does not return a number. **Not** thrown when attempts run out: then the last exception propagates (the same instance if it is an `Exception`, an `UnknownException` wrapper otherwise) |
| **Extends** | `Exception` (`@odg/exception`) |
| **Handling** | Fix `times`/`attempt()`; on exhaustion, handle the domain exception instead |

```typescript
try {
    await retry({ times: 3, callback: async () => { /* ... */ } });
} catch (exception) {
    if (exception instanceof RetryException) {
        // `times` was not a number — programming error
    }
    // Attempts exhausted: `exception` is the last error thrown by the callback
}
```

---

#### `TimeoutException`

| | |
|---|---|
| **Trigger** | The operation exceeds the time limit set in `timeout()` |
| **When** | `timeout({ timeout: ms, callback })` when the callback does not complete in time |
| **Extends** | `Exception` (`@odg/exception`) |
| **Handling** | Catch and handle the timeout; raise the limit if the operation is legitimately slow |

```typescript
try {
    await timeout({
        name: "loadPage",
        timeout: 5000,
        callback: async () => await page.goto(url),
    });
} catch (exception) {
    if (exception instanceof TimeoutException) {
        // Operation "loadPage" exceeded 5000ms — retry or raise the limit
    }
}
```

---

#### `InvalidArgumentException`

| | |
|---|---|
| **Trigger** | Invalid arguments passed to the API |
| **When** | `timeout()` without a numeric `timeout` (`"Timeout is not a number"`); `Arr.random()` on an empty array or with `length` outside `1..array length`; `UserAgent` with a version without leading digits or invalid `languages`. `retry({ times: 0 })` does **not** throw it: it runs a single attempt |
| **Extends** | `Exception` (`@odg/exception`) |
| **Handling** | Validate inputs before calling the API; this is a programming error |

```typescript
// This error means a bug in the consumer code:
try {
    await timeout({ callback: async () => {} });
} catch (exception) {
    if (exception instanceof InvalidArgumentException) {
        // Fix: pass a numeric `timeout`
    }
}
```

---

#### `MoneyNotFoundException`

| | |
|---|---|
| **Trigger** | `Str.money()` finds no money value in the string |
| **When** | `new Str("text without a value").money()` |
| **Extends** | `Exception` (`@odg/exception`) |
| **Handling** | Check the string format first; use try-catch or validate the content |

```typescript
try {
    const value = new Str(rawText).money();
} catch (exception) {
    if (exception instanceof MoneyNotFoundException) {
        // The string holds no recognizable money value
    }
}
```

---

#### `MoneyMultipleResultException`

| | |
|---|---|
| **Trigger** | `Str.money()` finds several money values in the string |
| **When** | `new Str("R$ 10,00 e R$ 20,00").money()` — use `moneys()` |
| **Extends** | `Exception` (`@odg/exception`) |
| **Handling** | Use `Str.moneys()` to extract every value; `money()` expects exactly one |

```typescript
try {
    const value = new Str("R$ 10,00 e R$ 20,00").money();
} catch (exception) {
    if (exception instanceof MoneyMultipleResultException) {
        // Several values found — use moneys() instead of money()
        const values = new Str("R$ 10,00 e R$ 20,00").moneys();
    }
}
```

---

### Handler Exception/Solution Contract

`BaseHandler.waitForHandler()` returns a `HandlerFunction`:

```typescript
type HandlerSolutionType = Exception | Exclude<RetryAction, RetryAction.Default | RetryAction.Throw>;
type HandlerFunction = Exception | (() => Promise<HandlerSolutionType>);
```

**Contract:**

1. The handler **must** return an `Exception` (failure) or `() => Promise<HandlerSolutionType>` (solution)
2. The handler **never** fails silently (returning `void`/`undefined` is not allowed)
3. The solution function returns:
   - `RetryAction.Resolve` — success (via `successSolution()`)
   - `RetryAction.Retry` — retry
   - `Exception` — specific failure detected during validation

**Example — Handler with the full contract:**

```typescript
async waitForHandler(): Promise<HandlerFunction> {
    // Wait for the selectors and decide
    const errorVisible = await this.page!.$(this.$$s.error);
    if (errorVisible) {
        return new BrowserException("Login failed: error message visible");
    }

    const dashboardVisible = await this.page!.$(this.$$s.dashboard);
    if (dashboardVisible) {
        return async () => this.successSolution(); // RetryAction.Resolve
    }

    // Intermediate state — retry
    return async () => RetryAction.Retry;
}
```

See also: `tests/vitest/Exceptions/` and `tests/vitest/Handlers/` (package repo only, not shipped) for test examples.
