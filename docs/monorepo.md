# Maintaining This Repository on GitHub: Directory Structure, Releases, and Extension Guidelines

> **Chinese version: [`monorepo.zh-CN.md`](./monorepo.zh-CN.md)**

This document answers three questions:
1. When CodeBuddy, Hermes, and future Coding Agent plugins live in the same GitHub repository, how should the directories be organized?
2. Once the repository is pushed to GitHub, how do users install via each platform's **official package manager** or **one-click script**?
3. How should day-to-day development, version numbers, prebuilt artifacts, CI, and adding a new Agent plugin be handled?

## 1. Why Choose a Monorepo Instead of a Separate Repository per Agent

We specifically checked the official installation implementations of the three hosts (Tern, CodeBuddy, and Hermes); they **natively support installing from a subdirectory of the same GitHub repository**:

| Host | Subdirectory installation mechanism | Actual command for this repo (replace `owner/repo` with real values) |
| --- | --- | --- |
| **Tern** companion plugin | `tern plugin install` officially supports `github.com/OWNER/REPO/PATH`, using partial + sparse checkout when cloning so it only pulls the `PATH` subdirectory and root-level files | `tern plugin install github.com/<OWNER>/<REPO>/codebuddy/tern-plugin` |
| **CodeBuddy** plugin | `codebuddy plugin marketplace add <owner>/<repo>` supports the GitHub `owner/repo` shorthand and shallow-clones the whole repo; each plugin's `source` field in root `.codebuddy-plugin/marketplace.json` can be a relative subdirectory (e.g., `"./codebuddy"`) | `codebuddy plugin marketplace add <OWNER>/<REPO>` → `codebuddy plugin install tern@codebuddy-tern` |
| **Hermes** plugin | Official source of `hermes plugins install` supports subdirectory installation via `owner/repo/subdir`, `owner/repo#subdir`, and `https://github.com/OWNER/REPO/tree/REF/SUBDIR` | `hermes plugins install <OWNER>/<REPO>/hermes` (the current Hermes solution uses ACP, mainly via `hermes/scripts/install.mjs`) |

Benefits of a monorepo:

- **Reuse shared Tern-side experience and configuration**: registering custom agents, OSC 7501 status reporting, command palette design, and screenshot style can all reference one another; changing a shared convention takes only one PR.
- **Clone once for parallel development and cross-integration testing**: CodeBuddy and Hermes keep independent builds, independent tests, and independent uninstallation, with zero coupling between directories.
- **No monorepo awareness required on the user side**: official package managers install sparsely/partially by subdirectory, so users are never forced to install other people's plugins into their own Agent.

> **Not recommended**: flattening all agents' files into the repository root. That would put multiple `plugin.json` / `plugin.yaml` / `plugin.toml` files competing for space in the root, and break every official subdirectory-install mechanism.

## 2. Top-Level Directory Conventions

Use **`<agent>/` directories directly at the repository root** (currently `codebuddy/` and `hermes/`), without an extra `packages/` wrapper layer for now:

```text
<repo-root>/
├── .codebuddy-plugin/
│   └── marketplace.json          # Root-level CodeBuddy marketplace: all CodeBuddy plugins are registered here
├── .github/workflows/ci.yml      # CI with jobs split by subdirectory
├── codebuddy/                    # Agent 1 (name is lowercase kebab-case: codebuddy, hermes, codex…)
├── hermes/                       # Agent 2
├── docs/
│   ├── installation.md           # User-facing installation docs
│   └── monorepo.md               # This document (for maintainers)
├── scripts/
│   ├── install.mjs               # Unified install entry point (local agent + --from-github remote mode)
│   ├── uninstall.mjs             # Unified uninstall entry point
│   └── check.mjs                 # Repository consistency self-check (required in CI)
├── README.md
├── CONTRIBUTING.md
└── LICENSE
```

Why not add a `packages/` layer?

1. Existing `codebuddy/` and `hermes/` are already at the root, and scripts internally locate their `..` via `import.meta.url`; moving them a level deeper would be pure noise diff.
2. Shorter GitHub URLs: `github.com/OWNER/REPO/codebuddy/tern-plugin` is easier to read and write than `.../packages/codebuddy/tern-plugin`.
3. Each Agent directory can have its own independent tech stack (CodeBuddy uses TypeScript + esbuild + Node; the current Hermes scripts are pure `.mjs` with no external dependencies) without forcing a shared `package.json` setup.

## 3. Recommended Template Inside Each `<agent>/` Subpackage

When adding a new Agent plugin, follow the structure of `codebuddy/` (custom ACP adapter type) or `hermes/` (native ACP reuse type):

```text
<agent>/
├── README.md                     # Standalone plugin docs (feature screenshots, config options, dev debugging)
├── tern-plugin/                  # [Required] Tern companion plugin (target of Tern official subdirectory install)
│   ├── plugin.toml               #   schema = 1; id is recommended to equal <agent> (e.g. "codebuddy", "hermes")
│   └── window.luau               #   Registers tern.command (internally calls `tern acp <agent>`)
├── scripts/
│   ├── install.mjs               # [Required] Local one-click install: register agents.custom + tern plugin link tern-plugin
│   └── uninstall.mjs             # [Required] Clean uninstall: restore original settings exactly, remove script-added shell hooks
├── tests/                        # Tests (node --test or the language's built-in test framework)
└── ...                           # If the Agent itself has an official plugin ecosystem, add the plugin body too:
                                  #   - CodeBuddy: .codebuddy-plugin/plugin.json + hooks/ + mcp.json + src/ + dist/
                                  #   - Claude Code: .claude-plugin/plugin.json
                                  #   - Hermes native plugin: plugin.yaml + __init__.py
```

### Key Engineering Constraints

1. **Paths inside scripts are derived relatively using only `import.meta.url`; never hardcode absolute paths.** This works no matter where users clone the repository or from where `scripts/install.mjs` is invoked.
2. **Writes to `agents.custom` must be reversible**:
   - Generate a `.bak` backup before writing `settings.json`.
   - Save any pre-existing custom agent of the same name into a state JSON under `<config>/` (`codebuddy-tern-install.json` for CodeBuddy, `hermes-tern-install.json` for Hermes), and restore it exactly on uninstall. Note that with multiple agents coexisting, the state filenames **must be different** (currently the two have different filenames and do not overwrite each other).
   - Wrap shell hooks in unique start/end marker comments (e.g., `# >>> codebuddy-tern acp >>>`); repeated installs replace the old block first, and uninstall removes only its own block.
3. **The `id` in the Tern companion plugin's `plugin.toml` is globally unique**: currently `codebuddy/tern-plugin` has `id = "codebuddy"` and `hermes/tern-plugin` has `id = "hermes"`. Both plugins can be installed on the same machine simultaneously without conflict.

## 4. Prebuilt Artifacts Strategy (Important!)

Each host's GitHub package manager installation **only clones/copies files; it does not run `npm install` or `npm run build` for you**:

- **CodeBuddy plugin**: `mcp.json` points directly to `dist/mcp-server.mjs`, and Tern's `agents.custom` points to `dist/codebuddy-acp.mjs`.
  Therefore, **`codebuddy/dist/` must be committed to the Git repository** (the root `.gitignore` deliberately does not ignore `dist/`). This ensures that after a user runs `codebuddy plugin marketplace add <owner>/<repo>`, it works immediately with zero build steps.
- **Tern companion plugin**: pure `.luau` source package; no build needed, and Tern copies it as-is on install.
- **CI guarantees fresh artifacts**: `.github/workflows/ci.yml` includes a check running `git diff --exit-code -- codebuddy/dist/` after `npm run build` — if someone modifies `src/` but forgets to rebuild and commit `dist/`, the PR fails immediately.

Run this before committing in day-to-day development:

```sh
cd codebuddy
npm install
npm run build
cd ..
git add codebuddy/dist
```

## 5. Two-Layer `marketplace.json` Design for the CodeBuddy Marketplace

There are two `marketplace.json` files in the repo, both **intentionally named `codebuddy-tern`**:

| File | Purpose |
| --- | --- |
| `<repo>/.codebuddy-plugin/marketplace.json` | **Root-level marketplace**: when a user runs `codebuddy plugin marketplace add <owner>/<repo>`, CodeBuddy automatically finds it in `.codebuddy-plugin/` of the cloned root directory. Plugin `source` inside is `"./codebuddy"` |
| `<repo>/codebuddy/.codebuddy-plugin/marketplace.json` | **Subdirectory marketplace**: works when a user points CodeBuddy at just the subdirectory (or when local `npm run setup` runs `marketplace add <absolute path>` inside `codebuddy/`). `source` inside is `"./"` |

Because both have `name` equal to `codebuddy-tern` and plugin `name` equal to `tern`, the resulting installed plugin ID is **unified as `tern@codebuddy-tern`**, and the cache path is uniformly `~/.codebuddy/plugins/cache/codebuddy-tern/tern/<version>/` — whichever installation path a user takes, scripts locate the cached adapter path the same way.

If you later add a second plugin for CodeBuddy (for example, one focused on terminal tools), just append an entry to the `plugins` array in root `.codebuddy-plugin/marketplace.json` with `source` pointing to the new subdirectory; keep the new plugin's `version` consistent with `version` in `plugin.json` (`node scripts/check.mjs` checks that they are equal).

## 6. Versioning, Tags, and GitHub Release Strategy

The two sub-plugins evolve their versions independently:

- Subpackage release version numbers are maintained in each `package.json` and official plugin `plugin.json` (Hermes's `plugin.toml` is the release version, kept consistent with `package.json`).
- **The CodeBuddy display version dynamically follows CodeBuddy's own version and is never hardcoded**:
  - CodeBuddy's official plugin cache uses immutable cache directories keyed by `version` from `plugin.json` / `package.json` / both `marketplace.json` files (the integration plugin's own release version, e.g., `0.1.4`), so these release versions stay equal and increment with plugin releases.
  - For the Tern companion plugin `codebuddy/tern-plugin/plugin.toml`, `id = "codebuddy"` and `name = "CodeBuddy"`; `tern plugin list` and preferences display it directly as CodeBuddy's version, so its `version` is **dynamically derived from the local CodeBuddy version** by the rule: CodeBuddy `X.Y.Z` → `X.Y.(Z+100)` (for example, CodeBuddy `2.191.6` → `2.191.106`, upgrading CodeBuddy to `2.191.7` automatically becomes `2.191.107`, upgrading to `2.192.0` automatically becomes `2.192.100`). The `+100` patch offset ensures the patch number is always distinct from official CodeBuddy patch numbers.
  - Automatic sync timing (no manual edits to `plugin.toml` needed):
    1. ACP `agentInfo.version` (`src/acp-agent.ts`) and MCP server `version` (`src/mcp-server.ts`) compute in real time at runtime via `src/version.ts`, which automatically detects the installed CodeBuddy CLI version (preferring `package.json` next to the CLI, falling back to `--version`, caching the result per process).
    2. `codebuddy/tern-plugin/plugin.toml` is automatically rewritten on install (`codebuddy/scripts/install.mjs`, remote mode of `scripts/install.mjs`) to the local CodeBuddy-derived version; and in the Mod hook `session.start`, it gets the current engine version via `$.session.version()`, and if the `plugin.toml` version of an installed or linked `codebuddy` plugin in local Tern doesn't match, automatically writes it and runs `tern plugin reload codebuddy` (syncs at most once per engine process, and each process only syncs its own CodeBuddy version).
  - `scripts/check.mjs` **only validates `X.Y.Z` format with patch number `>= 100`** for `codebuddy/tern-plugin/plugin.toml` (ensuring distinction from official CodeBuddy patch numbers) and **no longer requires it to equal `plugin.json`** — after a local CodeBuddy upgrade, `plugin.toml` being automatically rewritten is normal; do not manually revert it to a fixed value.
- **Git tags use a subpackage prefix**: `codebuddy-v0.1.4` (corresponding to the `plugin.json` release version), `hermes-v0.2.0`. This lets the GitHub Releases page clearly distinguish which Agent a release belongs to, without crowding each other's semantic versioning lines.
- Release procedure for each release:
  1. Update the release version number and CHANGELOG (if any) in the corresponding subdirectory. CodeBuddy's `plugin.toml` display version needs no manual maintenance; keeping the baseline committed to the repo in valid format (`patch >= 100`) is enough.
  2. For CodeBuddy, synchronously update the following release version fields (`node scripts/check.mjs` verifies consistency): `codebuddy/.codebuddy-plugin/plugin.json`, `codebuddy/package.json` and `package-lock.json`, `codebuddy/.codebuddy-plugin/marketplace.json`, and root `.codebuddy-plugin/marketplace.json` (including entry `version`), and rebuild and commit `dist/` with `npm run build`. Note `codebuddy/tern-plugin/plugin.toml` is not on this list; it is driven automatically by the CodeBuddy version.
     > Why `plugin.json` release `version` must be bumped: CodeBuddy plugin cache directories are immutable per version number. Re-running `--from-github` replaces on the Tern side via `--force`, but CodeBuddy-side `dist/codebuddy-acp.mjs` / `mcp-server.mjs` / Mod hooks only get a new cache directory (which the installer switches to) when the release `version` changes; not bumping the version causes remote users to update only `window.luau` while continuing to run the old adapter.
  3. Run `node scripts/check.mjs` and the subpackage's `npm test` (tests do not depend on the specific version numbers in `plugin.toml`, so they still pass when a local CodeBuddy upgrade causes it to be rewritten).
  4. Tag `git tag codebuddy-vX.Y.Z` (e.g., `codebuddy-v0.1.4`, corresponding to the `plugin.json` release version) and push; optionally create a GitHub Release describing the changes.
  5. Remind users of the upgrade commands (`codebuddy plugin marketplace update` + `codebuddy plugin update`, and for Tern `tern plugin install ... --force` or re-running `install.mjs`).

## 7. Checklist for Integrating a 3rd Agent in the Future (e.g., Codex / Gemini CLI)

1. Create a new top-level directory `codex/` (alongside `codebuddy/` and `hermes/`).
2. Add `tern-plugin/` (`id = "codex"`), `scripts/install.mjs`, `scripts/uninstall.mjs`, `tests/`, and `README.md`.
3. Decide the Tern-side entry point: if the Agent ships high-quality ACP itself, prefer reusing `agents.custom` pointing to it (like Hermes); otherwise write a dedicated ACP adapter similar to `codebuddy/src/acp-agent.ts` and commit the bundled `dist/`.
4. If the Agent has its own official plugin format (such as Codex/Claude plugins or MCP servers), register it in root `marketplace.json` (if applicable) and add a dedicated section in `docs/installation.md`.
5. Update the support matrix table and directory tree in root `README.md`.
6. Add an `<agent>` job in `.github/workflows/ci.yml` and ensure `node scripts/check.mjs` passes.
