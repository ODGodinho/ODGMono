## @odg/tls - Consumer Guide

## 🎯 Purpose

- HTTP client (Axios) that routes calls through a TLS/PopTLS server: proxy base URL in `tls.url`, real target in the request's `url`/`baseURL`.
- Response (`TlsMessageResponse`) and failure (`TlsMessageException`) typing aligned with `@odg/message`.
- Importing the package registers a parser in `@odg/exception` (side effect of loading the module).

## 📜 Contracts

- `TlsMessage<RequestData, ResponseData>`: extends `AxiosMessage`; `constructor(config: TlsOptionsConstructorInterface<RequestData>)`; `request(options)` → `Promise<TlsMessageResponse<...>>`; `setDefaultOptions` / `getDefaultOptions`; `interceptors` (same contract as `@odg/message`); statics `isMessageError` and `isAxiosMessageToTlsError` (type guards for `TlsMessageException`).
- `TlsMessageResponse<RequestData, ResponseData>`: `request: TlsRequestInterface<RequestData>`; `response: ResponseInterface<ResponseData>` (`@odg/message`).
- `TlsMessageException<RequestData, ResponseData>`: extends `MessageUnknownException`; fields `message`, `code?`, `request?`, `response?` (request/response in ODG vocabulary); constructor `(message, preview?, code?, request?, response?)`, where `preview` becomes the previous exception (`getPrevious()`).
- `TlsRequestInterface`: `RequestInterface` + `tls?: { url?: string; allowRedirect?: boolean }`.
- `TlsOptionsConstructorInterface`: `RequestOptionsParametersInterface` + `tls: { url: string; allowRedirect?: boolean }` (required in the base configuration).
- `TlsAxiosRequestConfigExtra<RequestData>`: extends `AxiosRequestConfigExtra` with `$tlsOptions` (Axios shape; only useful when integrating with raw Axios configs).

## 🚦 Rules (Usage)

- `axios`, `@odg/axios`, `@odg/exception` and `@odg/message` are regular dependencies, also declared as peers so the app shares one copy with its own.
- Constructor: always provide `tls.url` (TLS/PopTLS service endpoint).
- `request()`: the base config (constructor/`setDefaultOptions`) is applied after the interceptors, as in `AxiosMessage`. `tls` in the request replaces the whole base `tls` (shallow merge): if you pass `tls`, include `url`.
- Guards: `TlsMessage.isMessageError` requires a truthy `request.tls`; `isAxiosMessageToTlsError` requires `request.$tlsOptions` (error still in the internal Axios shape). Pick by where the value comes from.

## 💥 Exceptions

- `TlsMessage.request` propagates failures via `Exception.parse` (`@odg/exception`): in Axios/TLS flows the global parser may replace them with `TlsMessageException` (string `code`; `getPrevious()` holds the exception before the TLS conversion).
- Other types returned by `Exception.parse` without TLS conversion: handle as in the rest of the ODG stack (not specific to this lib).
- `TlsMessageException` is not thrown by the exported classes' constructors; it typically comes from a network/HTTP failure after `request`.

## ⚠️ Integration Pitfalls

- Without importing `@odg/tls`, the TLS exception parser does not run; errors keep their pre-parse format.
- `poptls-*` headers are a transport detail; don't duplicate or override them manually without reason.
- The call to the TLS server uses `maxRedirects: 0`: the TLS server follows redirects (`poptls-allowredirect`). With `allowRedirect: false`, the site's 3xx comes back as the response, and axios does not follow `location` (which would go straight to the site, bypassing TLS).
- Without `timeout` on the request or the instance, `ODGMessage.defaultOptions` applies (60 s → `poptls-timeout: 60`). `timeout: 0` means "no timeout": no `poptls-timeout` is sent.
- `TlsAxiosRequestConfigExtra` depends on `AxiosRequestConfigExtra` exported from the `@odg/axios` root; `@odg/*/dist/...` imports are not supported (blocked by `exports`).
- The README shows a local proxy example; validate the URL and `allowRedirect` against the real TLS server in each environment.
