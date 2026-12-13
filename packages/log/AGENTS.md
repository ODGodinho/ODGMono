# @odg/log - Consumer Guide

## 🎯 Purpose

- IoC/DI contracts for loggers with pluggable handlers and processors.
- Base class `AbstractLogger`, and helpers `NullLogger`, `ConsoleLogger`, composite `Logger` (handlers + processors).

## 📜 Contracts

- `LogLevel` / `LogLevelType`: levels `emergency` … `debug` (strings).
- `LoggerInterface`: one method per level + `log(level, message, context?)`; `ContextType` = `Record<string, unknown>` (exported; `context` is optional).
- `LoggerAwareInterface`: `logger?` and `setLogger(LoggerInterface)`.
- `LoggerPluginInterface`: `parser(data: LoggerParserInterface)` → `Promise<Omit<LoggerParserInterface, "original">>`; `LoggerParserInterface` has `original`, `level`, `message`, `context?`.
- `AbstractLogger`: implements `LoggerInterface` with the same signatures (`context?: ContextType`).
- `Logger`: `pushHandler` / `getHandlers`, `pushProcessor` / `getProcessor`; `log` delegates to every handler after the processors.
- `Logger(options?)`: `new Logger()` as always; `new Logger({ scopes })` takes an `AsyncLocalStorage` (typed as `LoggerScopeStorageInterface`, so the package never imports `node:`) and binds the context per unit of work.
- `Logger.withContext(context)`: like Laravel's `Log::withContext` — merged into the `context` (third parameter) of every later call, before the processors and handlers. Inside a `scope` it applies to that scope only; outside any scope (boot, browser, robot without `scopes`) it applies to the whole logger. Calling again merges; a key passed in the call itself wins. `getContext()` returns the context the next call would carry. With nothing added, `context` reaches the handlers exactly as the call passed it.
- `Logger.scope(callback)`: opens a unit of work (request, job). What `withContext` adds inside it, and inside everything it awaits, is gone when it ends — no cleanup needed. A nested scope inherits the outer one, and what it adds does not flow back out. Throws `Exception` if the logger was built without `scopes`.
- `NullLogger`: empty `log`.
- `ConsoleLogger`: writes to the console with a per-level label; if `isJSONLogFormattable(message)`, formats the content differently.
- `JSONLogFormattable`: optional fields `request`, `exception`; `type` is `LogLevel`.

## Rules

- Prefer `await` on every log call (the whole API is `Promise<void>`).
- When extending `AbstractLogger`, implement only `log(level, message, context?)`.
- In `Logger`, register handlers before emitting; the `pushProcessor` order defines the pipeline.
- Processors must satisfy `LoggerPluginInterface`: async return without the `original` field, chainable with each other and with the registered handlers.

## 💥 Exceptions

- `Logger.scope` throws `Exception` when the logger was built without `scopes`. No other method throws a documented exception; failures come from dependencies or from consumer code in custom plugins/handlers.

## ⚠️ Integration Pitfalls

- `isJSONLogFormattable` only checks that `index` and `message` are strings and that `request` is an object or absent; it does not check `type`, `instance`, `createdAt` or sub-structures — don't assume a complete payload from the guard alone.
- `Logger.log` runs handlers in parallel (`Promise.all`); one failing handler rejects the whole promise.
- `ConsoleLogger` depends on `console.log` and on `ansis` for colors; fit for dev, not for production policies without your own assessment.
- `ConsoleLogger` ignores `context`, including what comes from `withContext`: context only shows up in handlers that use it (`GraylogLogger` sends it as message fields).
- A server handling several requests at once needs `new Logger({ scopes: new AsyncLocalStorage() })` and one `scope()` per request at the entry point; without it, `withContext` called in one request applies to every later one.
- The scope follows the async chain: a callback of a shared `EventEmitter` runs in the emitter's scope, and code born outside any request (a timer created at boot) has no scope. Work the request leaves pending (a `setInterval`, a promise that never resolves) holds its context until it ends.
