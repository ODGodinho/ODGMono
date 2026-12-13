## @odg/events - Consumer Guide

## 🎯 Purpose

- TypeScript contracts for a typed, IoC-friendly event bus (`EventBusInterface`).
- Ready implementation (`EventEmitterBus`) on top of `eventemitter2`.
- Abstract class (`EventServiceProvider`) to register and remove listeners declaratively (`boot` / `shutdown`).

## 📜 Contracts

- `EventNameType`: `string | symbol` (event name).
- `EventObjectType`: map `event → payload type` (base for the `Events` generic).
- `HandlerEventCallback<P>`: `(argument: P) => void | Promise<void>`.
- `EventOptions`: `{ once?: boolean }` — `once: true` removes the listener after its first run.
- `EventBusInterface<Events>`: `subscribe`, `unsubscribe`, `dispatch` (all return `Promise<void>`).
- `EventListenerInterface<Events, EventName>`: method `handler(argument: Events[EventName])`.
- `EventEmitterBus<Events>`: concrete implementation of `EventBusInterface`.
- `EventServiceProvider<Events>`: `protected abstract bus: EventBusInterface<Events>`; `protected abstract listeners: EventListener<Events>`; methods `boot()` and `shutdown()`.
- `EventListenerOptions<Events, EventName>`: `{ listener: EventListenerInterface<...>; options: EventOptions }`.
- `EventListener<Events>`: for each event key, an array of `EventListenerOptions`.
- `EventListenerNotation<Events>`: variant with `containerName: string` and partial fields (useful when registration comes from external config/metadata).

## 🚦 Rules (Usage)

- Define an `EventObjectType` (or an interface extending it) with every event key and its payload.
- Use the same `Events` generic in `EventBusInterface`, listeners and provider so payloads stay aligned with names.
- `subscribe` before `dispatch` for the same event (otherwise nobody receives the payload).
- For `unsubscribe`, pass the **same function reference** used in `subscribe` (a new arrow ≠ same reference).
- `EventListenerInterface.handler` may be `async`; errors in async handlers depend on the bus runtime behavior (`emitAsync` chaining).
- `EventServiceProvider` subclasses must set `bus` and `listeners`, and call `await super.boot()` / `await super.shutdown()` if they override those methods.

## 💥 Exceptions

- The entrypoint **does not export** exception classes from this package.
- No specific public-API error is documented as a thrown contract; handle handler failures per your app's policy.

## ⚠️ Integration Pitfalls

- `EventServiceProvider.boot` uses `Reflect.ownKeys(this.listeners)`: it covers **own** string and `symbol` keys; it does not enumerate properties inherited from the `listeners` object's prototype.
