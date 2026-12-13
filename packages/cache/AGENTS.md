## @odg/cache - Consumer Guide
## 🎯 Purpose
- Cache typed by a generic "schema", with TTL and fallback
- Multiple handlers with a fallback order
- Ready-to-use `keyv` handler (Redis/SQL/memory/etc. adapters via Keyv)

## 📜 Contracts
- `Cache<CacheType extends object>`: main facade for reads/writes
- `CacheManager<CacheType extends object>`: manages handlers and the default TTL (used internally, but exported)
- `CacheInterface<CacheType>`: high-level contract (cache methods)
- `CacheHandlerInterface<CacheType>`: contract for writing your own handler
- `KeyvCacheHandler<CacheType>`: `keyv`-based handler (opt-in, requires `keyv` installed); import it from `@odg/cache/KeyvCacheHandler` (not exported by `@odg/cache`)
- `CacheHandlerException`: handler selection/registration error

## 🚦 Rules (Usage)
- Import from the public API: `@odg/cache` and `@odg/cache/KeyvCacheHandler` (avoid internal paths)
- Define a `CacheType` with known keys to get strong typing in `get/set/...`
- Register handlers before using `drive(name)`; `name` comes from `handler.name`
- TTL is in **milliseconds**
- `ttl`:
  - `undefined`: uses the `Cache`/`CacheManager` default TTL (no expiry if the default is `undefined`)
  - `Infinity`: no expiry ("forever")
  - `0`: expires immediately (`KeyvCacheHandler` turns it into a delete)
- `remember(key, cb, ttl)`: `cb` runs only on a miss; the result is stored with the effective TTL
- `rememberForever(key, cb)`: same as `remember(..., Infinity)`
- `increment/decrement` only accept keys whose type in `CacheType` is `number`
- `setMany(values, ttl)`: `values` is a partial schema; returns `boolean[]` per key (in `Object.entries(values)` order)

## 💥 Exceptions
- `CacheHandlerException`
  - When: `drive(name)` names a missing handler; `Cache` is created with a missing `handlerName`; `addHandler` with a duplicate name; forced selection without `handlerName`
  - Handling: treat as a config/boot error; register handlers correctly or fix the `name`
- Iteration: there is no `CacheIteratorException`. Iterating `KeyvCacheHandler` calls `keyv.iterator()`; with `keyv@6`, a store without `iterator` yields no entries and throws nothing
  - Handling: don't iterate, or pass a `keyv` instance whose adapter implements `iterator`

## ⚠️ Integration Pitfalls
- `keyv` is an optional `peerDependency`: to use `KeyvCacheHandler`, install `keyv@^6.1.0`
- With no handler registered, `get` always returns `undefined`, `set/delete` return `false` and `flush` does nothing
- `drive(name)` creates a cache scoped to that handler; no fallback (only the selected handler)
- `has(key)` is `get(key) !== undefined`: it can't tell "stored value = undefined" from a miss
- `setMany` aggregates results across handlers: a key is `true` only if every handler wrote it, so it can be `false` even when another handler wrote it
