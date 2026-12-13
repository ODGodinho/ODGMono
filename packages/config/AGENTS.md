## @odg/config - Consumer Guide

## 🎯 Purpose
- Typed configuration abstraction: read, write, list keys and reload through validation
- Exported implementation: `JsonConfig`, plus the contracts `ConfigInterface` and `ValidatorInterface`
- Use it instead of `process.env`; `process.env` should only be used to load the configuration

## 📜 Contracts
- **Public entry**: `import` from `@odg/config` → types in `interfaces` + class `JsonConfig`
- **`ConfigInterface<ConfigTypes>`**: `ConfigTypes extends Record<number | string | symbol, unknown>` — methods `has`, `get` (`$default` callback returning a value or a `Promise`), `all`, `set`, `init`
- **`ValidatorInterface<ValidatedData>`**: `parse(unknown): ValidatedData` (required); `safeParse?(unknown): { success: boolean; data?: ValidatedData }` (optional, Zod style)
- **`JsonConfig`**: constructor `(data, validator)` with `data: ConfigTypes | Record<string, unknown>`; implements `ConfigInterface`

## 🚦 Rules (Usage)
- Provide a validator whose `parse` matches the expected `ConfigTypes` shape
- With `safeParse`, the constructor: on success, may fill the internal state; on failure, does not call `parse` — call `init()` for strict validation and a full load
- `get`: a key with no value (`undefined`) uses `$default` (sync or async); a present value (incl. `null`) skips the default
- Keys are looked up with `$key.toString()` in the "defined" check

## 💥 Exceptions
- **`validator.parse` in `init()`**: propagates any validator exception (type and message set by the implementation, e.g. schema-style validation errors)
- **Constructor with `safeParse` missing or failing**: the library does not throw; state may stay incomplete until `init()`
- **`has` / `get` / `set` with undefined internal state**: throw a runtime `TypeError` when accessing the empty structure (`all` returns `{}`) — ensure `init()` or a successful `safeParse` before use

## ⚠️ Integration Pitfalls
- No Zod dependency: only the `parse` / optional `safeParse` shape must be respected
- Without `safeParse`, the constructor neither validates nor fills `configs` until `init()`
