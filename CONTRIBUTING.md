# Contributing

> **Chinese version: [`CONTRIBUTING.zh-CN.md`](./CONTRIBUTING.zh-CN.md)**

Issues and PRs are welcome. This repository is a monorepo; each top-level directory (`codebuddy/`, `hermes/`) is an independent plugin package.

## Quick Start

1. Fork and clone the repository locally (cloning to a stable directory is recommended, since local installs reference it).
2. Run the repository self-check:
   ```sh
   node scripts/check.mjs
   ```
3. Develop the `codebuddy` subpackage:
   ```sh
   cd codebuddy
   npm ci
   npm run typecheck
   npm test
   npm run build
   ```
   Before committing, make sure `codebuddy/dist/` is in sync with `src/` (after building, `git diff --exit-code codebuddy/dist` should show no uncommitted changes).
4. Debug subpackage changes locally without cache (without polluting your real installation):
   - CodeBuddy: `codebuddy --plugin-dir "$PWD/codebuddy"`, or run `/reload-plugins` inside a session after installing.
   - Tern companion plugin: link with `tern plugin link <dir>`, then run `tern plugin reload <id>` after edits.
5. Develop the `hermes` subpackage: see `hermes/README.md`; run `node --test hermes/tests/*.test.mjs` before committing.
6. After editing any `*/tern-plugin/window.luau`, run the window behavior tests:
   ```sh
   node scripts/test-window-plugins.mjs          # unit tests (prefers luau on PATH, falls back to local Tern's embedded Luau VM)
   node scripts/test-window-plugins.mjs --e2e    # also runs end-to-end ask / ask_split split and tab checks in headless Tern with a stub ACP
   ```

## Commit Conventions

- Use short imperative commit messages, preferably with a scope prefix: `codebuddy: ...`, `hermes: ...`, `repo: ...`, `docs: ...`.
- Do not commit `node_modules/`, `__pycache__/`, temporary local test-screenshot directories, or secrets.
- When changing install or uninstall behavior, update both English `docs/installation.md` and Chinese `docs/installation.zh-CN.md`.
- Documentation defaults to English (`*.md`), with Chinese versions in `*.zh-CN.md` alongside it.
- Do not change `name: "codebuddy-tern"` in `.codebuddy-plugin/marketplace.json`—the live plugin ID for existing users is `tern@codebuddy-tern`, and renaming the marketplace breaks upgrades and uninstalls for existing installations.

## Releases

See [`docs/monorepo.md`](./docs/monorepo.md#6-versioning-tags-and-github-release-strategy) for tag naming (`<agent>-vX.Y.Z`) and the version-sync checklist.
