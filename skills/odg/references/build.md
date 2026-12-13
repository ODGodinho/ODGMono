# Build, hooks and dependencies

Rules for `package.json` scripts and dependencies, `.husky/**`, lint-staged, the lockfile, the `Dockerfile` and `.gitlab-ci.yml`. These files run on every developer's machine and in every build: a mistake here breaks the team, not one card.

## Dependencies

- `package.json` and the lockfile never contain `portal:` or `link:` paths to a developer's disk.
- No `resolutions`/`overrides` that repeat a range already in `dependencies`; a published library's `resolutions` never reach its consumers.
- A package the deployed runtime never imports at execution time (`eslint`, `typescript`, `prettier`, `vitest`, `jest`, `tsc-alias`, `husky`, `concurrently`, `lint-staged`, `@types/*`, build orchestrators) is a devDependency, never under `dependencies`.
- A file the deployed runtime reads at execution time (a `tsconfig.json` that Bun or `ts-node` loads, the package its `extends` names, a config loaded by path) is in the image, and that package is under `dependencies`; an image change is proven by running the image's start command once, not by the build alone.
- A new package **MUST** be secure, widely adopted, maintained, and not rival an installed one unless worth the migration.
- `scripts` keep alphabetical order.

## Hooks and CI

- `lint-staged` uses `"*": "$$PM lint:fix"`, never `"*.{ts,tsx,js}"`, so `@odg/eslint-config` reaches config, CI, `.env.example` and style files.
- A step that runs lint, tsc or tests leaves a hook or CI (or becomes `allow_failure`) only when the card asks for it and another step still blocks the same check; otherwise it is a finding naming the check nobody runs now.
- When `.gitlab-ci.yml` or deployment manifests maintain an explicit `VARIABLES:` allowlist, every new required env key lands there in the same change.

Lint-bound: most bullets above leave this file when the lint rules ship.
