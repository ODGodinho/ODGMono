# ODG CLI Recipes

This file governs the execution phase. For planning rules, see [./plan.md](./plan.md).
Treat @odg/command as a CLI contract. Choose commands from the real artifact being created.

- Full CLI Guide: [@odg/command/AGENTS.md]($$PROJECT_ROOT/node_modules/@odg/command/AGENTS.md)

## Global Rules

- Commands **MUST** be executed from the project root unless a custom path is explicitly required.
- The positional input **MUST** represent the base resource name and **MUST NOT** include the suffix.
  - `Login` not `LoginPage`
  - `Login` not `LoginHandler`
  - `Login` not `LoginEventListener`
  - `Login` not `LoginSelector`
  - `Login` not `LoginService`
- Examples **SHOULD** be derived from the official CLI help via `$$PM odg --help` or `$$PM odg make:* --help`.
- If path-flag behavior is ambiguous, developers **MUST** verify the CLI help output before suggesting any split-command workaround.

## Available Scaffold Commands

```bash
$$PM odg make:page <Name> [flags]       # Creates Page class
$$PM odg make:handler <Name> [flags]    # Creates Handler class
$$PM odg make:event <Name> [flags]      # Creates EventName enum entry + payload type
$$PM odg make:listener <Name> [flags]   # Creates Listener class
$$PM odg make:selector <Name> [flags]   # Creates Selector file
$$PM odg make:config <Name> [flags]     # Mutates config wiring (no standalone file created)
$$PM odg remove:config <KEY...> [flags] # Removes keys from enum, validator, test defaults, .env.example, .env; refuses while code reads them
$$PM odg make:service <Name> [--request]                       # Service + enum (// Services) + ContainerInterface + barrel + test
$$PM odg make:route <feature> [--service] [--method] [--path]  # API: procedures-only route + validator + interface + barrels + router line + test
$$PM odg make:middleware <Name>                                # API: MiddlewareInterface class + barrel + test (not wired)
```

### API commands (Stanley-API layout)

- They always wire (no `--register`) and never overwrite: if any file they would create exists, they abort before writing anything. Re-running never duplicates an enum entry, a barrel line or a router line.
- `make:service` is `"Singleton"` by default. Pass `--request` when the class injects anything the `RequestContainer` binds (`Request`, `RequestId`, `Server`): it is generated without scope, and `Container.warm()` fails the boot if such a class is left `"Singleton"`.
- `make:route <feature> --service` is the whole feature in one command; the procedure is named by method (GET `show`, POST `store`, PUT/PATCH `update`, DELETE `destroy`). The HTTP path stays in the route file; move it to `src/Http/paths.ts` only when a second file needs it.
- `make:middleware` does **not** edit `HttpServer.create()`: the position in the array is the composer's decision (above `ErrorBoundaryMiddleware` it sees every response, errors included; below it, only what reaches the transports). The command prints the line and the criterion — add it by hand.

## One `make:page` per step

`make:page` takes `--path`, `--selectorPath`, `--listenersPath` and `--handlerPath` for the artifacts it generates alongside the page, and `--event <Name>` needs its value. Registration (enums, interfaces, barrels) is on by default, so `--register` is not needed; `--register=false` or `--no-register` turns it off. Prefer one `make:page` command with explicit path flags when the whole step belongs together; fall back to separate commands only when one artifact is generated on its own.

```bash
$$PM odg make:page Search --path src/Pages/Google --selectors --selectorPath src/Selectors/Google --event Search --listeners --listenersPath src/app/Listeners/Search
```
