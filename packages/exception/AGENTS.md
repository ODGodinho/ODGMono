## @odg/exception - Consumer Guide

## 🎯 Purpose

- Typed `Error` base class with chaining (internal `previous`), optional `code` and `original` metadata.
- Normalizes arbitrary values into `Exception` instances via `parse` / `parseOrDefault`.
- Global registry of post-processors (`$parsers`) that adjust the result of `parse`, turning Errors into Exceptions.
- Ready subclasses: `UnknownException`, `AbortException` (detected on objects by `name === "AbortError"`), `InvalidArgumentException`.
- Centralizes all application errors in a single class.
- Ensures all errors are handled consistently.
- Eases handling for error auditing and monitoring.

## 📜 Contracts

- `ParserException`: `(newException: Exception, original: unknown) => Exception`.
- `Exception`: `message: string`; `code?: number | string`; `original?: unknown`; `name` set in the constructor to `constructor.name`.
- Constructor: `new Exception(message, previous?, code?)` — `previous` goes through `Exception.parse` and becomes the chain read by `getPrevious()`.
- `Exception.$parsers`: `Set<ParserException>` shared by every `parse` call.
- `Exception.parse(exception?)`: `undefined` for empty (falsy) input; returns an existing `Exception` without cloning; otherwise creates an instance (via internal heuristics) and applies each parser in `$parsers`.
- `Exception.parseOrDefault(exception, message)`: `parse(exception) ?? new UnknownException(message, exception)`.
- `getPrevious()`: `Exception | undefined`.

## 🚦 Rules (Usage)

- Extend `Exception` (or use `UnknownException` / `InvalidArgumentException`) for domain errors with a stable `name`.
- Pass `previous` to keep the cause; read it with `getPrevious()`.
- Use `parse` on `unknown` values from external APIs before logging or rethrowing.
- Use `parseOrDefault` when you need an instance even for empty/unexpected input (the second parameter becomes the message of the fallback `UnknownException`).
- Register only deterministic transforms in `$parsers`; the `Set` iteration order matters.

## 💥 Exceptions

- The static API declares no `throw` in its contract; failures can escape if a `$parsers` callback throws.
- `throw new Exception(...)` / subclasses: usual `Error` behavior in the JS/TS runtime.

## ⚠️ Integration Pitfalls

- `$parsers` is process-global state: it affects every consumer of the package in the same runtime (parallel tests, several apps in one process).
- `parse` on a plain object copies its own enumerable keys (`for...in` + `Object.hasOwn`) during internal normalization; don't expect 1:1 fidelity for every value type.
