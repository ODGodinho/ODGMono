## @odg/graylog - Consumer Guide

## 🎯 Purpose

- `LoggerInterface` implementation (`@odg/log`) that sends GELF logs to Graylog via `gelf-pro`.
- Connection options (`GraylogOptionsInterface`) and the concrete logger `GraylogLogger`.
- Package domain error: `GraylogException` (extends `@odg/exception`).

## 📜 Contracts

- `GraylogOptionsInterface`: `host` required; `port?` (default documented in the interface: 12201); `timeout?` (ms); `protocol?` `"udp4" | "udp6"`; `flatDepthLevel?` (field flattening depth, default 3 in the implementation).
- `GraylogLogger`: `constructor(options: GraylogOptionsInterface)`; `init(): Promise<void>` configures `gelf-pro`.
- `log(level, message, context?)` is implemented with `message` typed as `JSONLoggerString` (`@odg/json-log`); the other levels come from `AbstractLogger` and delegate to `log`.
- `GraylogException`: `Exception` subclass with no extra fields.

## 🚦 Rules (Usage)

- Call `await init()` before any log method; otherwise nothing is sent.
- Set `host` (and adjust `port`/`protocol` if the server does not use default UDP).
- When calling `log` directly, structured messages must match the model `JSONLoggerString` expects.
- `flatDepthLevel` limits nesting when flattening the payload sent to Graylog.

## 💥 Exceptions

- `throw new GraylogException("Graylog init not executed")` if `log`/`emergency`/… are called before `init` finished — treat it as a violated precondition (startup flow).
- The promise returned by `log` (and the inherited methods) may **reject** with an `Exception` instance (`Exception.parse` on the GELF error) when the send callback gets an error — treat it as a network/server or configuration failure.

## ⚠️ Integration Pitfalls

- `flat` is a static import, loaded with the module (not in `init`): in restricted environments (bundlers, workers), make sure the `flat` module resolves.
- The log object's `createdAt` and `message` fields are removed before the flattened payload is sent to GELF.
- The GELF title comes from `exception.message`, `request.url` or `util.format(message.message)` — depends on the shape of the `JSONLoggerString`.
