# make:exception

Purpose:

- Generate an exception scaffold.

Syntax:

```bash
yarn odg make:exception <exceptionName>
```

Flags:

- `-u, --isUnknown` → generate unknown exception variant (`<Name>UnknownException`). Default: `false`
- `-p, --path` → output path for exceptions. Default: `./src/Exceptions/`

No registration: `make:exception` writes no enum, interface or `--register` barrel entry (only the folder `index.ts`
append described in [AGENTS.md](../AGENTS.md) → *Integration Pitfalls*).

Examples:

```bash
# Default exception
# Output file: src/Exceptions/LoginException.ts
yarn odg make:exception Login

# Unknown exception (for unanticipated errors)
# Output file: src/Exceptions/RequestFailureUnknownException.ts
yarn odg make:exception RequestFailure --isUnknown
```
