## @odg/http - Consumer Guide

## 🎯 Purpose

- The ready-made stages of an ODG API's ENTRY ring — error contract, CORS, alias, oRPC/REST
  transports, OpenAPI document — with **nothing** turned on by itself.
- The template decides what the API runs, and in what order: an array of middlewares. A feature
  left out of the array does not exist at runtime and has no option to "turn it off".
- Speaks **only** web `Request`/`Response`: no runtime API, no socket. The application opens the
  server — port, hostname, body limit and drain semantics are deploy decisions, not package ones.

## 🚀 Quick Start

```typescript
import {
    CorsMiddleware, ErrorBoundaryMiddleware, ExceptionSerializer,
    HttpPipeline, OpenApiDocumentMiddleware, OpenApiMiddleware, RpcMiddleware,
} from "@odg/http";

const serializer = new ExceptionSerializer(environment === "development");

const pipeline = new HttpPipeline({
    logger,
    middlewares: [
        new AccessLogMiddleware(logger, probePaths),          // app class, above the boundary
        new ErrorBoundaryMiddleware({ logger, serializer }),
        new CorsMiddleware({ origins }),                      // list or ["*"]; no browser client, delete the line
        auth,                                                 // app class with handle()
        new OpenApiDocumentMiddleware(router, { path: "/api/openapi", title: appName }),
        new RpcMiddleware(router, { context, prefix: "/rpc" }),
        new OpenApiMiddleware(router, { context, prefix: "/api", serializer }),
    ],
});

// The application owns the runtime; the package only provides the function.
Bun.serve({ fetch: async (request) => pipeline.fetch(request), port });
```

## 📜 Quick API Reference

| Class | Question it answers |
|---|---|
| `HttpPipeline` | "who answers, and with which id" — correlation, final 404, last resort |
| `ErrorBoundaryMiddleware` | "how a throw becomes a response" |
| `CorsMiddleware` | "which origin headers this response carries" |
| `AliasMiddleware` | "which old addresses still answer" |
| `RpcMiddleware` | "native oRPC protocol, for the typed client" |
| `OpenApiMiddleware` | "REST/OpenAPI, for the external consumer" |
| `OpenApiDocumentMiddleware` | "where the spec is published" |
| `ExceptionSerializer` | "what an error body is" |
| `statusInterceptor()` | "the exception's `statusCode` survives the oRPC transport" |

`HttpPipeline.requestIdHeader` (`x-request-id`) is the correlation header — public because the
consumer's test suite asserts on it.

## 🚦 Key Rules

1. **Array order is the nesting.** An earlier entry wraps every later one. What a stage runs
   **after** `await next(context)` is its response phase, and sees everything the stages below it
   produced.
2. **There is one concept.** `MiddlewareInterface` with `handle(context, next)`. No separate
   response interface, no "mountable handler": everything is a stage, app classes included.
3. **`HttpPipeline` guarantees three things and nothing more:** a `requestId` on every request and
   every response, a 404 at the end of the chain, and a status (no body) if nothing caught the
   throw. Everything else — the error contract included — is the array.
4. **Where `ErrorBoundaryMiddleware` sits changes what the rest sees.** Above it, a stage receives
   the error response as the return of its own `next`; below it, the `throw` passes over it. Logs
   and metrics go **above**.
5. **One `ExceptionSerializer`, shared** between the boundary and `OpenApiMiddleware` — otherwise
   the API answers two contracts depending on where the exception was raised.
6. **`statusInterceptor()` is on by default** in both oRPC transports: without it, a 422 thrown
   inside a procedure reaches the client as 500. `interceptors: []` removes it, and that is a
   deliberate decision, not a default. The `code` comes from oRPC's own table
   (`COMMON_ORPC_ERROR_DEFS`), not from a map of ours: 422 is `UNPROCESSABLE_CONTENT`, which is what
   the typed client matches, not the `UNPROCESSABLE_ENTITY` of HTTP reason-phrase tables.
7. **Authorization/tenancy rules are not middlewares from here.** A stage here sees bytes and
   headers. Anything that needs the typed context and the input schema is oRPC middleware
   (`base.use(...)`).
8. **No file here touches the runtime.** No `Bun`, `node:http`, socket or port — if a PR needs
   that, the piece belongs to the application.

## 💥 Critical Exceptions

| Exception | When thrown | Handling |
|---|---|---|
| `NotFoundException` | No stage answered | Becomes 404 in `ErrorBoundaryMiddleware`; without it, a 404 with no body |
| `HttpException` (abstract) | Base for an app exception that already knows its status (`statusCode`) | Extend in the project's `src/Exceptions/` |

`ExceptionSerializer` and `statusInterceptor` read `statusCode` from **anything** thrown
(`statusOf`); whatever lacks it becomes 500.

## ⚠️ Integration Pitfalls

1. **Observability belongs to the app.** The package ships no access log: what to log, what is
   noise and what is secret is project vocabulary. Write the class in the template and put it above
   the boundary.
2. **`OpenApiDocumentMiddleware` goes before `OpenApiMiddleware`.** `/api/openapi` is under `/api`,
   so the transport would claim the path first and answer 404.
3. **An own surface (an auth SDK, a webhook) is an app class** implementing `MiddlewareInterface`
   that decides by itself whether the path is its own. There is no `prefix` to pass from outside —
   that is what keeps the mount point and the SDK config from diverging.
4. **The `router` must be built with the same `Context`** that the `context()` factory returns —
   `os.$context<HttpContext>()` in the app is what ties the two together.
5. **`/rpc` keeps oRPC's native error frame** on purpose: it is what the typed client rebuilds as
   `ORPCError`. Only `/api` uses the structured contract.
6. **A path under a prefix that matches no procedure falls through to the next stage**, not a
   transport 404 — that is what allows mounting another surface after `/api`.
7. **`@orpc/*` is a `peerDependency` (`^1.16.6`).** The package does `instanceof ORPCError` and
   receives the app's `router`. An own dependency would install a second copy of the class: the
   `instanceof` is false and an `ORPCError` thrown in a route comes back as 500 instead of its
   status (401, 422, …). The application installs the `@orpc/*` packages; when properly installed,
   the package uses that copy. With `bun link` resolution walks up from the monorepo's real
   directory, so both ends still need the same installed version (both declare `^1.16.6`).
8. **Body limit and drain belong to the application.** `Bun.serve` accepts 128 MB by default, and
   `stop()` drains while `stop(true)` aborts in-flight requests.

## 🔗 Public Interfaces

| Interface | Purpose |
|---|---|
| `MiddlewareInterface` | The only extension point: `handle(context, next)` |
| `HttpRequestInterface` | A request as the pipeline carries it: `request` + `requestId` |
| `HttpDispatchType` | Hands the request to the next stage |
| `HttpPipelineOptionsInterface` | `middlewares`, `requestIdHeader?`, `logger?` |
| `ErrorBoundaryOptionsInterface` | `serializer`, `logger` |
| `CorsOptionsInterface` | `origins` (list echoed with credentials, or `["*"]` without credentials), `methods?`, `maxAgeSeconds?` |
| `OrpcTransportOptionsInterface` | `context`, `prefix?`, `interceptors?` |
| `OpenApiOptionsInterface` | The above, plus `serializer` |
| `OpenApiDocumentOptionsInterface` | `path`, `title`, `version?`, `schemaConverters?` |
| `StatusInterceptorOptionsInterface` | `infrastructureStatus?` |
| `HttpPathType` | Mount point — `` `/${string}` `` |

## 🔍 Entry Points

- **Main**: `import { HttpPipeline, CorsMiddleware, ErrorBoundaryMiddleware, ... } from "@odg/http"`
