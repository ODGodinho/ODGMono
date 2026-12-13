## @odg/axios - Consumer Guide

## 🎯 Purpose

- Implements `MessageInterface` over `axios` (`AxiosInstance`); responses are `MessageResponse` (`@odg/message`).
- Explicit conversion between Axios config and messages through exported static parsers.
- Importing the package makes typical Axios request errors (`AxiosError`) surface as `MessageException` (`@odg/message`) in the application's error flow (side effect of loading the module).

## 📜 Contracts

**Exported by the entrypoint (`main` / `types`):** `AxiosMessage`, `AxiosInterceptor` (abstract), `AxiosInterceptorRequest`, `AxiosInterceptorResponse`, `AxiosRequestParser`, `AxiosResponseParser`, and the type `AxiosRequestConfigExtra`.

- **`AxiosMessage<RequestData, ResponseData, Options>`:** `request(options)` → `Promise<MessageResponse<...>>`; `interceptors.request` / `interceptors.response`; `setDefaultOptions` / `getDefaultOptions`; the constructor takes `Options` (default `RequestOptionsParametersInterface<RequestData>`; subclasses such as `TlsMessage` pass their own type). Defaults follow the rule in `@odg/message/AGENTS.md`: stored on the instance and merged after the request interceptors, before calling axios.
- **`AxiosInterceptorRequest`:** `use(onFulfilled?, onRejected?)` — stores the request interceptors, which `AxiosMessage` runs before axios (`options`/`synchronous` do not apply).
- **`AxiosInterceptorResponse`:** `use(onFulfilled?, onRejected?, _options?)` — the third parameter is not passed to Axios (ignored by the implementation).
- **`AxiosRequestParser` / `AxiosResponseParser`:** only `static` methods `parseMessageToLibrary` / `parseLibraryToMessage` (two-way mapping).
- Request/response domain types come from **`@odg/message`**; Axios shapes come from **`axios`** in the inferred signatures. `AxiosRequestConfigExtra` is a type-only export, usually used indirectly through the classes above.

## Rules

- Don't use `AxiosError`; use `MessageException`, `MessageUnknownException`.
- **`AxiosMessage.request`:** when the HTTP call fails, the `await` usually throws **`MessageException`** (unless an interceptor recovers — see below).
- Option keys starting with `$` are kept in the objects the parsers build (intentional extension behavior).
- Request interceptors run in `AxiosMessage`, before axios and the defaults, in axios order (last registered runs first); `onRejected` only handles errors from earlier interceptors. Response interceptors run in axios. As in axios, a request-interceptor error that no `onRejected` resolved skips the HTTP call and goes through the response `onRejected` handlers (e.g. a logger).

**Request interceptor (`AxiosInterceptorRequest`):**

- **`onFulfilled`:** receives **`RequestInterface<RequestData>`** with only what the request sent (no defaults) and must **return `RequestInterface<RequestData>`**; the return value is merged over the current request (`{ ...config, ...returned }`).
- **`onRejected`:** receives an already normalized **`Exception`** (**`MessageException`** / **`MessageUnknownException`**). For the error to **reach the application** in `AxiosMessage.request()`, the handler must **`throw`** it (or another exception). If it **returns** a request, that request goes to the next interceptor.

**Response interceptor (`AxiosInterceptorResponse`):**

- **`onFulfilled`:** receives **`MessageResponse<RequestData, ResponseData>`** and must **return the same type** `MessageResponse<RequestData, ResponseData>` (the response that continues down the chain / to `request()`).
- **`onRejected`:** receives an **`Exception`** (**`MessageException`** / **`MessageUnknownException`**). To **reject** `AxiosMessage.request()`, the handler must **`throw`**. If it **returns** a **`MessageResponse<RequestData, ResponseData>`** instead, the error is **ignored** as a failure: the `AxiosMessage.request()` promise **resolves** with that response **without** throwing — Axios recovery behavior after conversion to the internal response.

**No `onRejected` in the interceptor:** the error reaches `AxiosMessage.request()`, which throws the exception normalized by `Exception.parse`. In the response chain, the lib throws the normalized exception, or `MessageUnknownException` ("Axios Message empty error") when there is no recognizable error.

## 💥 Exceptions

- **Request error (`AxiosMessage.request`):** when the call fails, the consumer gets **`MessageException`** or **`MessageUnknownException`** (`@odg/message`); defined in `packages/message/src/messages/MessageException.ts` and `packages/message/src/messages/MessageUnknownException.ts` (exported by that package).
- **Interceptor error branch:** **`MessageException`** / **`MessageUnknownException`** when the lib **throws** (no `onRejected`) or when **`onRejected` `throw`s**. If a response `onRejected` **returns** `MessageResponse<...>`, **`AxiosMessage.request()` does not fail** — it resolves with that response.
- **Importing `@odg/axios`:** Axios errors in the global pipeline tend to appear as **`MessageException`** (the instance may expose a non-enumerable `isAxiosError` — details in `@odg/message`).

## ⚠️ Integration Pitfalls

- **`@odg/exception` and `@odg/message` are runtime dependencies** of `AxiosMessage` and of the Axios error registration; they are regular dependencies, also declared as peers so the app shares one copy with its own.
- **Any `import '@odg/axios'`** changes the process-wide normalization of Axios errors to `MessageException`.
- **Response interceptor:** options are not passed via `_options` (parameter ignored).
- **`getDefaultOptions()`** returns only the instance defaults (without `ODGMessage.defaultOptions` and without axios's internal defaults).
