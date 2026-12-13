## Chemical-X Helpers - Detailed Guide

Utility functions for async flow control with typed error handling. No browser driver needed.

```typescript
import { retry, sleep, timeout, throwIf, RetryAction } from "@odg/chemical-x";
```

---

### `retry(options)`

Retries a callback N times with fine control over sleep, abort and the per-attempt decision.

**Signature:**

```typescript
// When `when` returns Default | Retry | Throw (or is not given): returns ReturnType
async function retry<ReturnType>(options: {
    times: number;
    sleep?: number;
    signal?: AbortSignal;
    callback(attempt: number, signal?: AbortSignal): Promise<ReturnType> | ReturnType;
    when?(exception: Exception, attempt: number): Promise<RetryAction.Default | RetryAction.Retry | RetryAction.Throw>
        | RetryAction.Default | RetryAction.Retry | RetryAction.Throw;
}): Promise<ReturnType>;

// When `when` may return Resolve: the return includes undefined
async function retry<ReturnType>(options: {
    times: number;
    sleep?: number;
    signal?: AbortSignal;
    callback(attempt: number, signal?: AbortSignal): Promise<ReturnType> | ReturnType;
    when?(exception: Exception, attempt: number): Promise<RetryAction> | RetryAction;
}): Promise<ReturnType | undefined>;
```

**Parameters:**

| Parameter | Type | Required | Description |
|---|---|---|---|
| `times` | `number` | Yes | Total number of attempts. `0` or `1` = a single attempt, no retry. Not a number (or `NaN`) → `RetryException("Attempt is not a number")` |
| `sleep` | `number` | No | Milliseconds between attempts. Fixed for the whole run |
| `signal` | `AbortSignal` | No | Abort signal that cancels the retries |
| `callback` | `(attempt, signal?) => T` | Yes | Function to retry. Receives the current attempt number (starts at 1) |
| `when` | `(exception, attempt) => RetryAction` | No | Picks the action per attempt: `Retry`, `Throw`, `Resolve`, `Default` |

**Behavior:**

1. Runs `callback(attempt, signal)` up to `times` attempts
2. Callback succeeds → returns its result
3. Callback fails and `when` is defined → calls `when(exception, attempt)` (`attempt` = the failed attempt, starting at 1), also on the last attempt:
   - `RetryAction.Retry` → retries (ignores `times`)
   - `RetryAction.Throw` → throws the exception immediately
   - `RetryAction.Resolve` → resolves with `undefined`
   - `RetryAction.Default` → follows the normal `times` count
4. All attempts exhausted → throws the **last exception** (not a `RetryException`). An `Exception` propagates as the same instance; a non-`Exception` throw arrives wrapped in `UnknownException`
5. Between attempts (including after `Retry`), waits `sleep` ms (if set)

**A reação à falha mora no `when`:** what changes between attempts because of a failure (renewing the session, switching the proxy) is done inside `when`, which receives the exception. Do not duplicate that reaction with a `.catch` or a helper around the operation inside `callback`: both would run for the same failure. In a class with `@attemptableFlow`, `when` is `retrying()` ([attemptable-flow.md](./attemptable-flow.md)).

**Example:**

```typescript
const data = await retry({
    times: 3,
    sleep: 1000,
    callback: async (attempt) => {
        return await fetchData(attempt);
    },
    when: (exception, attempt) => {
        if (exception instanceof FatalError) return RetryAction.Throw;
        return RetryAction.Default;
    },
});
```

See also: `tests/vitest/helpers/retry.test.ts` (package repo only, not shipped) for complete retry patterns.

---

### `sleep(milliseconds, options?)`

Async pause, cancellable through an `AbortSignal`.

**Signature:**

```typescript
async function sleep(milliseconds: number, options?: { signal?: AbortSignal }): Promise<void>
```

**Parameters:**

| Parameter | Type | Required | Description |
|---|---|---|---|
| `milliseconds` | `number` | Yes | Pause length in milliseconds |
| `options.signal` | `AbortSignal` | No | Signal that ends the sleep early (it resolves, it does not throw) |

**Example:**

```typescript
await sleep(2000); // Pause 2 seconds

// With abort
const controller = new AbortController();
await sleep(5000, { signal: controller.signal });
```

---

### `timeout(options)`

Wraps an async operation with a time limit. Throws `TimeoutException` when exceeded.

**Signature:**

```typescript
async function timeout<ReturnType>(options: {
    name?: string;
    timeout?: number;
    callback(): Promise<ReturnType> | ReturnType;
}): Promise<ReturnType>
```

**Parameters:**

| Parameter | Type | Required | Description |
|---|---|---|---|
| `name` | `string` | No | Operation name (included in the `TimeoutException` message) |
| `timeout` | `number` | Optional in the type, required at runtime | Limit in milliseconds. Not a number (or `NaN`) → `InvalidArgumentException("Timeout is not a number")` |
| `callback` | `() => T` | Yes | Operation to run under the time limit |

**Behavior:**

- Callback completes before the limit → returns its result
- Limit exceeded → throws `TimeoutException` with the operation name (`"<name> - Timeout <ms>ms exceeded"`; `Default` when no name is given)

**Example:**

```typescript
const result = await timeout({
    name: "fetchData",
    timeout: 5000,
    callback: async () => {
        return await longRunningOperation();
    },
});
```

See also: `tests/vitest/helpers/timeout.test.ts` (package repo only) for timeout examples.

---

### `throwIf(condition, exception)`

Throws conditionally with strict typing — `never` when `condition` is the literal `true`.

**Signature:**

```typescript
function throwIf(condition: true, exception: () => Exception): never;
function throwIf(condition: false, exception: () => Exception): void;
function throwIf(condition: boolean, exception: () => Exception): never | void;
```

**Parameters:**

| Parameter | Type | Required | Description |
|---|---|---|---|
| `condition` | `boolean` | Yes | When `true`, throws the exception |
| `exception` | `() => Exception` | Yes | Factory that creates the exception (lazy — only called when `condition: true`) |

**Example:**

```typescript
throwIf(!user, () => new InvalidArgumentException("User is required"));
// Not an assertion function: with a `boolean` condition, TypeScript does NOT narrow `user` after this line

throwIf(amount < 0, () => new InvalidArgumentException("Amount must be positive"));
```

See also: `tests/vitest/helpers/throw-if.test.ts` (package repo only) for validation patterns.

---

### Common Patterns

**Retry with exponential backoff** (`sleep` is fixed, so wait inside `callback`):

```typescript
const result = await retry({
    times: 5,
    callback: async (attempt) => {
        if (attempt > 1) await sleep(500 * Math.pow(2, attempt - 2)); // 500, 1000, 2000, 4000
        return await unstableApi();
    },
});
```

**Retry with a per-attempt timeout:**

```typescript
const result = await retry({
    times: 3,
    sleep: 1000,
    callback: async (attempt) => {
        return await timeout({
            name: `attempt-${attempt}`,
            timeout: 5000,
            callback: () => fetchData(),
        });
    },
});
```

**Validation with chained throwIf:**

```typescript
throwIf(!config.url, () => new InvalidArgumentException("URL is required"));
throwIf(config.timeout < 0, () => new InvalidArgumentException("Timeout must be positive"));
// config is validated at runtime; types are not narrowed
```

See also: `tests/vitest/helpers/` (package repo only) for all helper tests.
