# Installation Guide (CodeBuddy & Hermes for Tern)

> **Chinese version: [`installation.zh-CN.md`](./installation.zh-CN.md)**

English guide to installing, verifying, upgrading, and uninstalling the Tern integrations in this monorepo.

Each integration has up to three independent pieces. The one-command installers (`scripts/install.mjs`) set up all three together:

| Piece | Where it lives | What it gives you |
| --- | --- | --- |
| **Agent plugin** (CodeBuddy `tern` plugin) | CodeBuddy's plugin directory and immutable cache (`~/.codebuddy/plugins/...`, respects `CODEBUDDY_CONFIG_DIR`) | 14 Tern MCP orchestration/view tools, OSC 7501 status reporting (Mod), the `tern` skill, and 4 slash commands (`/tern:split`, `/tern:open`, `/tern:show`, `/tern:agents`). Does **not** edit Tern's `settings.json`. Hermes has no equivalent agent plugin in this repo—its OSC 7501 status is built into the Hermes TUI. |
| **Tern companion plugin** (`<agent>/tern-plugin/`) | Tern's plugin directory (`tern plugin dir`; linked in local mode, copied in `--from-github` mode) | 7 native commands in Tern's Command Palette (`New … Chat`, `Chat in Split`, `Ask …`, etc.) |
| **Tern custom agent entry** (`agents.custom` in Tern's `settings.json`) | Tern's settings directory (macOS default: `~/Library/Application Support/Tern/settings.json`) | Tells Tern's ACP chat runtime how to launch `codebuddy` or `hermes acp`. Required by `tern acp codebuddy` / `tern acp hermes`, Command Palette chat commands, and `Settings › Agents › Default`. |

Tern's built-in ACP agents (`omp`, `claude`, `codex`, `copilot`, `agy`, `vibe`) do not include `codebuddy` or `hermes`, so the custom agent entry is mandatory for native ACP chat.

---

## 1. Prerequisites

Common requirements:

1. **Tern** installed, with the `tern` CLI available. On macOS the installer automatically falls back to `/Applications/Tern.app/Contents/MacOS/tern` when `tern` is not on a GUI shell's `PATH`. Docs: https://docs.stencil.so/tern/
2. **`git`** on `PATH` (used by Tern's and CodeBuddy's GitHub plugin installers).
3. **Node.js ≥ 20** (verified on Node 24). You do **not** need to run `npm install` just to run the installers: `codebuddy/dist/` bundles are prebuilt and committed to the repository.

Agent-specific requirements:

- **CodeBuddy**: `codebuddy` CLI installed and logged in (`codebuddy` in a regular terminal opens an interactive session that can chat).
- **Hermes**: Hermes Agent installed with its ACP Python extra enabled. Check with:
  ```sh
  hermes acp --check
  # Expected: Hermes ACP check OK
  ```
  If it reports a missing `acp` extra, sync it into Hermes's managed environment and re-check:
  ```sh
  cd ~/.hermes/hermes-agent && python -c "import pm; pm.sync_venv(['acp'], explicit=True)"
  hermes acp --check
  ```

### GitHub coordinates and fork note

Examples below use **`forrestzhang/tern-agent-plugins`**, matching this repository's `origin`. Replace it with `<owner>/<repo>` if you deploy from a fork.

> **Important**: `--from-github` installs, `codebuddy plugin marketplace add <owner>/<repo>`, and `tern plugin install github.com/<owner>/<repo>/...` all fetch the pushed GitHub repository (default branch). They only work **after** the repository is committed and pushed to GitHub.

> **Network / HTTPS proxy note**: both `tern plugin install` and `codebuddy plugin marketplace add` clone from GitHub over **HTTPS** (`https://github.com/...`), never SSH. If `github.com:443` is not directly reachable from your network and you use a local HTTP proxy, export `HTTPS_PROXY` / `HTTP_PROXY` (or configure git's `http.proxy` for `https://github.com`) in the shell before running `--from-github`; otherwise `git clone` can hang until the installer's 120 s per-command timeout:
> ```sh
> export HTTPS_PROXY=http://127.0.0.1:10808 HTTP_PROXY=http://127.0.0.1:10808
> # or persist for GitHub only in git (used by git-based clones):
> # git config --global http.https://github.com.proxy http://127.0.0.1:10808
> ```

### Settings backups and state files

Both local and `--from-github` installers are idempotent and reversible:

- Before editing `settings.json`, they copy it to `settings.json.codebuddy-tern.bak` or `settings.json.hermes-tern.bak` in Tern's settings directory.
- After writing `settings.json`, they run Tern's `Reload settings` action (`tern ctl plugins run reload_config`, best-effort when Tern is running) so a live Tern window picks up `agents.custom` immediately **and does not overwrite it from stale in-memory settings the next time you change a preference in Settings › …**. (If you hand-edit `settings.json` yourself while Tern is running, run the palette command **Reload settings** before changing settings in the GUI.) If you change `thought_level` (thinking effort) in a CodeBuddy ACP chat—via the effort chip next to the model name or `⇧Tab`—the adapter passes it to CodeBuddy per session via `set_config` (`thoughtLevel`) with session-scoped options matching the current model.
- They write install state (`codebuddy-tern-install.json` or `hermes-tern-install.json`) recording the previous custom agent entry (if any) and modified shell rc files, so uninstall restores your prior configuration without disturbing other agents.

---

## 2. Option A — Local clone install (recommended)

Best for first-time setup, offline use, and development. Keep the cloned directory in a **permanent location**: the registered ACP adapter path points inside `<clone>/codebuddy/dist/codebuddy-acp.mjs` and the Tern plugin is linked to `<clone>/codebuddy/tern-plugin` (or `<clone>/hermes/tern-plugin`). Deleting the clone breaks the installation until you reinstall.

```sh
git clone https://github.com/forrestzhang/tern-agent-plugins.git
cd tern-agent-plugins
```

### CodeBuddy

```sh
node scripts/install.mjs codebuddy
# Equivalent to running the subpackage installer directly:
# node codebuddy/scripts/install.mjs
```

What it does:

1. Uses the committed prebuilt bundles in `codebuddy/dist/` (automatically skips building when `node_modules` is absent and all three bundles exist). If `node_modules` is present—or you pass `--skip-build`—it respects that choice; run `cd codebuddy && npm install && npm run build` only after modifying `codebuddy/src/`.
2. Registers `{ id: "codebuddy", name: "CodeBuddy", command: "<absolute node path>", args: ["<clone>/codebuddy/dist/codebuddy-acp.mjs"] }` in `agents.custom` (preserving other custom agents).
3. Links the companion plugin with `tern plugin link <clone>/codebuddy/tern-plugin` (plugin id: `codebuddy`).
4. Installs the CodeBuddy plugin via its official local marketplace (`codebuddy plugin marketplace add <clone>/codebuddy` then `codebuddy plugin install tern@codebuddy-tern`), or refreshes/updates an existing install.

Optional flags:

| Flag | Effect |
| --- | --- |
| `--shell-hook` | Adds a marked `codebuddy()` wrapper to existing `~/.zshrc` and `~/.bashrc` files. Inside Tern shells, bare `codebuddy` opens native ACP chat instead of the TUI. |
| `--scope <user\|project>` | Scope passed to `codebuddy plugin install` (default: `user`). |
| `--skip-codebuddy` | Configure only the Tern side (custom agent + companion plugin); do not touch CodeBuddy's plugin installation. |
| `--skip-build` | Never rebuild `dist/`; require committed bundles to exist. |

### Hermes

```sh
node scripts/install.mjs hermes
# Equivalent to:
# node hermes/scripts/install.mjs
```

What it does:

1. Runs `hermes acp --check` (unless `--skip-check` is given).
2. Registers `hermes` in `agents.custom` running the bundled ACP bridge (`hermes/tern-plugin/acp_bridge.py`) via Hermes's own Python runtime (resolved with `hermes --print-runtime-command`), with root `HERMES_HOME` pinned in `env` and the sticky active profile applied after bootstrap. Falls back to `{ command: "<hermes>", args: ["acp"] }` with a warning if the bridge runtime is unavailable. The bridge fixes cross-surface `session/list` and dispatches skill slash commands via gateway `command.dispatch` (see `hermes/README.md` for slash-command behavior and Tern's built-in slash commands).
3. Sets top-level `agent_command` to `tern acp hermes` (unless `--no-default`) so `Ctrl+Shift+A` / `⇧⌘A` (New agent block) opens Hermes native ACP chat. Backup written to `settings.json.hermes-tern.bak`, prior state in `hermes-tern-install.json`.
4. Links `hermes/tern-plugin` via `tern plugin link` (plugin id: `hermes`, version `0.3.0`).

Optional flags:

| Flag | Effect |
| --- | --- |
| `--shell-hook` | Adds a marked `hermes()` wrapper to existing `~/.zshrc` and `~/.bashrc`. Only **bare** `hermes` (zero arguments) inside a Tern shell opens native chat. |
| `--hermes <path>` | Explicit path to the Hermes launcher (default search order: `--hermes`, `HERMES_BIN`, `PATH`, `~/.local/bin/hermes`, `~/.hermes/hermes-agent/.hermes/bin/hermes`). |
| `--no-default` | Do not set `agent_command` to `tern acp hermes`. |
| `--skip-check` | Skip the `hermes acp --check` and bridge preflight checks (e.g., offline troubleshooting). |
| `--skip-link` | Skip `tern plugin link` for the companion plugin. |

---

## 3. Option B — Direct GitHub install (`--from-github`, no clone)

Installs straight from GitHub without keeping a clone on disk. The root installer is a single self-contained `.mjs` file with no npm dependencies:

```sh
curl -fsSL https://raw.githubusercontent.com/forrestzhang/tern-agent-plugins/main/scripts/install.mjs -o /tmp/tern-install.mjs
```

### CodeBuddy

```sh
node /tmp/tern-install.mjs codebuddy --from-github forrestzhang/tern-agent-plugins
```

Steps performed:

1. `codebuddy plugin marketplace add forrestzhang/tern-agent-plugins` and `codebuddy plugin marketplace update codebuddy-tern`, then `codebuddy plugin install tern@codebuddy-tern --scope user` (falls back to `codebuddy plugin update` if already installed).
2. `tern plugin install github.com/forrestzhang/tern-agent-plugins/codebuddy/tern-plugin --force` (copies the companion plugin into Tern's plugin directory—no symlink back to `/tmp` or a clone).
3. Finds the prebuilt adapter inside CodeBuddy's immutable plugin cache (`~/.codebuddy/plugins/cache/codebuddy-tern/tern/<version>/dist/codebuddy-acp.mjs`, newest by modification time; respects `CODEBUDDY_CONFIG_DIR`) and registers `agents.custom` entry `codebuddy` with `command: <node path>` and `args: [<adapter path>]`.
4. If `--shell-hook` is given, writes the same shell wrapper as local mode.

Supported remote flags: `--shell-hook`, `--scope <user|project>`, and `--skip-codebuddy` (skips `codebuddy plugin` CLI calls; you must already have a cached adapter from a prior plugin install, or the script exits with a clear message).

### Hermes

```sh
node /tmp/tern-install.mjs hermes --from-github forrestzhang/tern-agent-plugins
```

Steps performed:

1. Runs `hermes acp --check` (unless `--skip-check` is given).
2. `tern plugin install github.com/forrestzhang/tern-agent-plugins/hermes/tern-plugin --force` (copied into Tern's plugin directory, including `acp_bridge.py`).
3. Registers `agents.custom` entry `hermes` pointing at that installed `acp_bridge.py` via Hermes's runtime Python (falls back to plain `<hermes> acp` if the bridge is unavailable or `--skip-plugin-install` omitted the plugin copy), and sets `agent_command` to `tern acp hermes` unless `--no-default`. Same backup/state files as local mode. Pass `--hermes <path>` to pin a specific launcher.

Supported remote flags: `--shell-hook`, `--no-default`, `--skip-check`, `--hermes <path>`, and `--skip-plugin-install` (skips both `hermes acp --check` and `tern plugin install`, useful for tests; still writes the custom agent entry).

---

## 4. Option C — Official CLIs only (partial/manual install)

Use this if you only want a subset of the integration (for example, only the CodeBuddy MCP tools, with no Tern chat side).

### CodeBuddy plugin only (tools, Mod status, skill, slash commands)

From GitHub (requires the repo pushed to GitHub):

```sh
codebuddy plugin marketplace add forrestzhang/tern-agent-plugins
codebuddy plugin install tern@codebuddy-tern
```

Or from a local clone (works offline, uses `codebuddy/.codebuddy-plugin/marketplace.json`):

```sh
codebuddy plugin marketplace add /path/to/tern-agent-plugins/codebuddy
codebuddy plugin install tern@codebuddy-tern
```

In any already-open CodeBuddy session run `/reload-plugins` (new sessions load it automatically).

### Tern companion plugin only

Tern's `plugin install` supports `github.com/OWNER/REPO/SUBDIR` via partial sparse checkout:

```sh
tern plugin install github.com/forrestzhang/tern-agent-plugins/codebuddy/tern-plugin
tern plugin install github.com/forrestzhang/tern-agent-plugins/hermes/tern-plugin
```

> **Note**: The palette commands in these plugins invoke `tern acp codebuddy` / `tern acp hermes`, which **still require** the matching `agents.custom` entry in Tern's `settings.json`. To add that entry without re-running the full installer, open Tern **Settings › Agents › Custom agents** (or edit `settings.json` with Tern closed):
>
> - **CodeBuddy** (`command` = output of `which node`):
>   - `id`: `codebuddy`, `name`: `CodeBuddy`
>   - `args`: `["/Users/you/.codebuddy/plugins/cache/codebuddy-tern/tern/<version>/dist/codebuddy-acp.mjs"]` (find exact path with `ls ~/.codebuddy/plugins/cache/codebuddy-tern/tern/*/dist/codebuddy-acp.mjs`), or point to `<clone>/codebuddy/dist/codebuddy-acp.mjs` for a local clone.
> - **Hermes**:
>   - Manual minimal entry (plain ACP, without bridge session/skill fixes): `id`: `hermes`, `name`: `Hermes`, `command`: absolute `hermes` path (output of `which hermes`), `args`: `["acp"]`
>   - Recommended full integration (bridge + `agent_command` + tests): run `scripts/install.mjs hermes` so the bridge runtime bootstrap and `env.HERMES_HOME` pin are generated correctly.
>
> **Remote windows (window on one machine, panes on another):** `window.luau` and `agent_command` are read from the **window (client) machine**, while `agents.custom` is read on the **host machine** by `tern acp` running in the pane. Installing/linking `hermes/tern-plugin` only on a remote host does not add palette commands or `ctrl+alt+h` to a client window. On the client, set `agent_command` to `tern acp hermes` (`Settings › Agents › Default` → `Custom command…`) and/or install `hermes/tern-plugin` into the client's plugins folder. On remote sessions `window.luau` runs plain `tern acp hermes` on the remote host (never the client's `HOME` or `Tern.app` binary).

---

## 5. Verify and launch

### Checks

```sh
tern plugin list        # Expect codebuddy and/or hermes 0.3.0, window status ready ("就绪")
codebuddy plugin list   # Expect tern@codebuddy-tern, Status: enabled (if CodeBuddy plugin installed)
hermes acp --check      # Hermes only: Hermes ACP check OK
```

Confirm `agents.custom` in Tern's `settings.json` (`~/Library/Application Support/Tern/settings.json` on macOS, or `$(dirname "$(tern plugin dir)")/settings.json`) contains an entry with `id` equal to `codebuddy` and/or `hermes`. Restart or reload Tern if it was already open and does not pick up external settings changes immediately.

### Ways to start a session

- **Command Palette (`⌘P`)**: type `CodeBuddy` or `Hermes` and pick one of 7 commands:
  - `New CodeBuddy Chat` / `New Hermes Chat`
  - `CodeBuddy Chat in Split` / `Hermes Chat in Split`
  - `Ask CodeBuddy…` / `Ask Hermes…`
  - `Ask CodeBuddy in Split…` / `Ask Hermes in Split…`
  - `Continue Last CodeBuddy Chat` / `Continue Last Hermes Chat` (`tern acp <agent> --continue`)
  - `Resume CodeBuddy Session…` / `Resume Hermes Session…` (`tern acp <agent> --sessions`, native session picker)
  - `CodeBuddy Terminal UI (TUI)` (`tern plain codebuddy`) / `Hermes Terminal UI (TUI)` (`tern plain hermes chat`)
- **Tern terminal shell**:
  ```sh
  tern acp codebuddy
  tern acp codebuddy --prompt "Run the test suite and summarize failures"
  tern acp hermes --sessions
  tern acp codebuddy --continue
  ```
  (Note: `tern acp` itself takes options like `--prompt`, `--continue`, and `--sessions`; it does not accept a bare `--help` flag. Model, effort, and permission mode can be changed in the native chat selectors.)
- **Default agent**: `New agent block` (`⇧⌘A` / `Ctrl+Shift+A`) runs the window's `agent_command`. The Hermes installer sets `agent_command` to `tern acp hermes` on its host (`--no-default` skips). In **Settings › Agents › Default › Agent**, custom `agents.custom` ids are not dropdown options—choose `Custom command…` and enter `tern acp hermes` (or `tern acp codebuddy`). `New Hermes Chat` has default chord `ctrl+alt+h` in windows with the plugin loaded. Do not use plain `hermes` or `hermes acp` as `agent_command` (those open a terminal TUI or an unattached stdio server).
- **Slash commands in Hermes native chat**: Tern handles `/model`, `/sessions`, `/new`, `/help`, `/quit` and 8 other commands client-side. Use `/sessions` (press Enter twice if typing `/session`, which first autocompletes to `/sessions`, or click the row) and **`All folders`** in the picker for sessions outside the current folder. Hermes skills advertised in `/` run through Hermes's gateway `command.dispatch`. See `hermes/README.md` for the full table.

### Shell hook behavior (optional)

When installed with `--shell-hook` (or `--shell-hook` appended to `scripts/install.mjs`):

- Only active when `TERM_PROGRAM=tern` (running inside a Tern terminal pane).
- **CodeBuddy**: falls back to the real CLI for `--version`/`-V`/`-v`, `--help`/`-h`, `-p`/`--print`, or `--acp` arguments, and whenever `CODEBUDDY_TERN_TUI=1` is set. Run `command codebuddy ...` to bypass the function explicitly.
- **Hermes**: only intercepts bare `hermes` with **no arguments**. `hermes chat`, `hermes --help`, `hermes acp`, etc. always call the real CLI; `HERMES_TERN_TUI=1 hermes` also bypasses the wrapper.
- After editing `.zshrc`/`.bashrc`, open a new Tern terminal or run `source ~/.zshrc`.

---

## 6. Upgrading

### Local clone installs

Pull the latest repository and re-run the installer. This refreshes the linked companion plugin, rebuilds `dist/` if dependencies are installed, and updates the registered adapter path and CodeBuddy plugin cache copy:

```sh
cd /path/to/tern-agent-plugins
git pull
node scripts/install.mjs codebuddy   # and/or: node scripts/install.mjs hermes
```

> Note: CodeBuddy materializes marketplace plugins into an immutable cache directory. Editing source files and running `npm run build` alone is not enough—re-run `node codebuddy/scripts/install.mjs` (or run `codebuddy --plugin-dir /path/to/codebuddy/codebuddy` during development).

### `--from-github` installs

```sh
curl -fsSL https://raw.githubusercontent.com/forrestzhang/tern-agent-plugins/main/scripts/install.mjs -o /tmp/tern-install.mjs
node /tmp/tern-install.mjs codebuddy --from-github forrestzhang/tern-agent-plugins
node /tmp/tern-install.mjs hermes --from-github forrestzhang/tern-agent-plugins
```

What re-running updates—and what it cannot update without a version bump:

- **Always updated**: the Tern companion plugin (`tern plugin install ... --force` replaces the copied directory, so palette `window.luau` changes apply immediately), the CodeBuddy marketplace checkout (`marketplace update`), and the `agents.custom.codebuddy` adapter path in `settings.json` (re-pointed to the newest non-orphaned cache directory that contains `dist/codebuddy-acp.mjs`).
- **Updated only when `version` is bumped**: the CodeBuddy plugin payload itself (`dist/codebuddy-acp.mjs` adapter, `dist/mcp-server.mjs`, Mod `hooks/`, skills, slash commands). CodeBuddy stores plugin files in an **immutable cache keyed by `version`**. If commits on GitHub keep the same `version`, re-running `--from-github`—and even a manual `codebuddy plugin update`—reports success but **leaves the cached `0.x.y` files unchanged**. You can end up with a new `window.luau` paired with an old adapter/MCP if you push CodeBuddy code changes without bumping `version`. For every CodeBuddy code change meant for `--from-github` users, bump `version` consistently in `codebuddy/.codebuddy-plugin/plugin.json`, `codebuddy/.codebuddy-plugin/marketplace.json`, root `.codebuddy-plugin/marketplace.json`, `codebuddy/package.json` (+ lockfile), `codebuddy/tern-plugin/plugin.toml`, and rebuild `dist/` (`node scripts/check.mjs` enforces version consistency).
- **Fail-fast behavior**: `--from-github` CodeBuddy mode aborts with a non-zero exit and prints the underlying CLI error if `marketplace add`, `marketplace update`, or both `plugin install` and fallback `plugin update` fail—it never silently falls back to an old cache or reports `Ready!`. `settings.json` is not modified on such failures. (`--skip-codebuddy` explicitly opts out of CodeBuddy CLI calls and reuses an existing non-orphaned cache.)

To update only the official CLI pieces manually (still subject to the version-keyed cache rule above):

```sh
codebuddy plugin marketplace update codebuddy-tern
codebuddy plugin update tern@codebuddy-tern
tern plugin install github.com/forrestzhang/tern-agent-plugins/codebuddy/tern-plugin --force
# Then re-run install.mjs --from-github so settings.json points at the new non-orphaned cache version path.
```

---

## 7. Uninstalling

Always use `--remote` for uninstall if you installed with `--from-github` (and local mode if you installed from a clone). `scripts/uninstall.mjs` is also standalone for `--remote` runs, so you can download it directly if you don't have a clone:

```sh
curl -fsSL https://raw.githubusercontent.com/forrestzhang/tern-agent-plugins/main/scripts/uninstall.mjs -o /tmp/tern-uninstall.mjs
```

### CodeBuddy

From a local clone (`--codebuddy` also uninstalls the CodeBuddy-side plugin; omit it to keep the CodeBuddy tools):

```sh
node scripts/uninstall.mjs codebuddy --codebuddy
# Local uninstall delegates to codebuddy/scripts/uninstall.mjs:
# unlinks Tern plugin, removes custom agent (restoring any prior one), removes shell hook.
```

From `--from-github` install:

```sh
node scripts/uninstall.mjs codebuddy --remote --codebuddy
# or with a downloaded standalone script:
# node /tmp/tern-uninstall.mjs codebuddy --remote --codebuddy
```

`--remote` removes the copied Tern plugin (`tern plugin remove` + `unlink`), restores `settings.json` `agents.custom` from `codebuddy-tern-install.json` (and deletes the state file), strips the managed shell hook from `.zshrc`/`.bashrc`, and—with `--codebuddy` (or `--codebuddy-package`)—runs `codebuddy plugin uninstall tern@codebuddy-tern`.

### Hermes

From a local clone (equivalent to `node hermes/scripts/uninstall.mjs`):

```sh
node scripts/uninstall.mjs hermes
```

From `--from-github` install:

```sh
node scripts/uninstall.mjs hermes --remote
# or:
# node /tmp/tern-uninstall.mjs hermes --remote
```

Uninstall removes the `hermes` custom agent from `settings.json` (restoring `previousCustomAgent` if one existed before install), unlinks/removes the companion plugin, cleans the `hermes()` shell hook, and removes `hermes-tern-install.json`. The `settings.json.hermes-tern.bak` backup file is intentionally left on disk.

### Manual cleanup (if scripts are unavailable)

```sh
tern plugin remove codebuddy; tern plugin unlink codebuddy
tern plugin remove hermes; tern plugin unlink hermes
codebuddy plugin uninstall tern@codebuddy-tern   # optional
```

Then quit Tern and remove the `codebuddy` / `hermes` entries from `agents.custom` in `settings.json`, or restore a backup (`cp settings.json.codebuddy-tern.bak settings.json` / `cp settings.json.hermes-tern.bak settings.json`). Delete the `# >>> codebuddy-tern acp >>> … # <<<` and `# >>> hermes-tern acp >>> … # <<<` blocks from your shell rc files if you used `--shell-hook`.

---

## 8. Troubleshooting

1. **`tern acp codebuddy` or `tern acp hermes` says unknown agent**
   Check that `settings.json` in Tern's settings directory contains `agents.custom` with the matching `id`. Find the exact directory with `dirname "$(tern plugin dir)"` (macOS default: `~/Library/Application Support/Tern`). If you only installed via `codebuddy plugin install` or `tern plugin install`, run `scripts/install.mjs` (or add the custom agent entry manually in `Settings › Agents › Custom agents`).

2. **Rolling back a broken `settings.json`**
   Close Tern, then restore the timestamped-at-install backup:
   - CodeBuddy: `settings.json.codebuddy-tern.bak`
   - Hermes: `settings.json.hermes-tern.bak`
   Both sit next to `settings.json` in Tern's settings directory.

3. **CodeBuddy MCP tools or slash commands missing inside CodeBuddy**
   Run `/reload-plugins` inside CodeBuddy or start a fresh session. Verify `codebuddy plugin list` shows `tern@codebuddy-tern` with `Status: enabled`, and check that `dist/mcp-server.mjs` exists under `~/.codebuddy/plugins/cache/codebuddy-tern/tern/<version>/` (or `<clone>/codebuddy/dist/` in local mode).

4. **CodeBuddy chat in Tern shows `Authentication required`**
   Log in by running `codebuddy` in a normal terminal first—the adapter reuses `~/.codebuddy` credentials. Avoid launching it in remote/headless sandboxes where `HOME` points to a temporary directory without your `~/.codebuddy` credentials.

5. **`hermes acp --check` fails and blocks Hermes installation**
   Sync the ACP extra as shown in [Prerequisites](#1-prerequisites), or pass `--skip-check` (supported in both local and `--from-github` modes) if you know ACP works in your environment.

6. **Command Palette Hermes commands exist, but open an error / unknown agent**
   You installed only `tern/tern-plugin` without the custom agent entry. Run `node scripts/install.mjs hermes` (or `--from-github` mode) to register `id: "hermes"`.

7. **Debug logs for the CodeBuddy ACP adapter**
   Set `CODEBUDDY_TERN_DEBUG=/tmp/cb-tern-acp.jsonl` in the environment launching the adapter (e.g. Tern) to log ACP `initialize`, `session/new`, `session/prompt` and CLI `result` frames as JSONL. Logs contain local paths and prompt text—delete them when done.

8. **`--from-github` hangs on `git clone` or times out after 120 s**
   `tern plugin install` and `codebuddy plugin marketplace add` use HTTPS to `github.com:443`, not SSH. Set `HTTPS_PROXY` / `HTTP_PROXY` (or `git config http.https://github.com.proxy`) for a network that requires a proxy—see the network note in [Prerequisites](#github-coordinates-and-fork-note).

9. **Re-ran `--from-github` but CodeBuddy adapter/MCP changes did not appear, or install says `Command failed: ... codebuddy plugin ...`**
   If you pushed changes without bumping `version`, CodeBuddy's version-keyed cache was not replaced—bump `version` and re-run `--from-github`. If `--from-github` exited non-zero with a `Command failed` message from a `codebuddy plugin` step, the marketplace or plugin fetch failed (often network/proxy related); `settings.json` was left untouched. Fix network/proxy settings (and make sure no `codebuddy-tern` marketplace pointing at a different local path is shadowing it via `codebuddy plugin marketplace list`) and re-run.

---

## 9. Verifying a checkout before or after install (developers)

From the repository root:

```sh
node scripts/check.mjs                              # manifests, version consistency, prebuilt bundles
node --test tests/remote-install.test.mjs tests/check-versions.test.mjs  # remote install / version sync tests (stub CLIs)
node --test hermes/tests/install.test.mjs           # Hermes installer unit tests

cd codebuddy
npm ci                                              # only needed for typecheck/build/unit tests
npm run typecheck
codebuddy plugin validate .
npm run test:unit
npm run test:mod
npm run test:mcp
npm run test:tern                                   # isolated headless `tern serve`, never touches your windows
```

For Hermes, `tern plugin test hermes/tern-plugin` (run from the repo root) runs the companion plugin scenario in an isolated Tern instance. `cd hermes && npm test` runs unit + plugin scenario + a real end-to-end model prompt; it requires `hermes` installed, `node hermes/scripts/install.mjs` already run (the E2E types `tern acp hermes` against your user `settings.json`), and a working model provider, and it overwrites screenshots under `hermes/docs/images/`.
