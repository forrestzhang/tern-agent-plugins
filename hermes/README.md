# Hermes × Tern Native Integration

> **Chinese version: [`README.zh-CN.md`](./README.zh-CN.md)**

Run Hermes Agent inside the **Tern native ACP chat interface**, just like omp / Claude Code / Codex: native welcome screen and input box, streaming Markdown, collapsible thinking, tool cards, model/mode/reasoning-effort selectors, context usage ring, and native session resume and history replay.

Core idea: Hermes 1.x ships a gateway-backed ACP adapter (`GatewayACPAgent`), and Tern 1.x draws the native ACP chat UI itself over ACP. This plugin does not rebuild a chat UI. It runs Hermes's own `GatewayACPAgent` through a small bundled **ACP bridge** (`tern-plugin/acp_bridge.py`) that fixes session listing and skill slash dispatch for Tern, and provides Tern-side registration, shortcut/palette entries, install/uninstall, and automated tests.

![Native welcome screen](docs/images/native-welcome.png)

| Native conversation (thinking collapse, tool cards, context ring) | Native session picker |
| --- | --- |
| ![Native conversation](docs/images/native-reply.png) | ![Native session picker](docs/images/native-sessions.png) |

## Prerequisites

- **Tern** 1.0.2 (verified on macOS and Linux, including a macOS client window attached to a Linux remote host)
- **Hermes Agent** 1.0.8, with ACP dependencies available: `hermes acp --check` prints `Hermes ACP check OK`
  - If the ACP extra is missing:
    ```sh
    cd ~/.hermes/hermes-agent && python -c "import pm; pm.sync_venv(['acp'], explicit=True)"
    ```
- **Node.js ≥ 20** (only needed for the install script and tests; runtime does not depend on a Node project)

## Installation

Run in this directory:

```sh
node scripts/install.mjs               # or npm run setup
node scripts/install.mjs --shell-hook  # optional: type hermes directly in a Tern shell to open native chat
```

Optional flags:

- `--hermes <path>`: specify the Hermes launcher (defaults to `HERMES_BIN`, `PATH`, `~/.local/bin/hermes`)
- `--shell-hook`: write a marked `hermes()` wrapper function into `~/.zshrc` / `~/.bashrc`
- `--no-default`: do not set Tern's default `agent_command` (otherwise set to `tern acp hermes`)
- `--skip-check`: skip `hermes acp --check` and the bridge preflight check
- `--skip-link`: do not run `tern plugin link`

The install script (idempotently and reversibly):

1. Registers custom ACP agent `hermes` in Tern's `settings.json` using Hermes's own Python runtime (resolved via `hermes --print-runtime-command`) to run `tern-plugin/acp_bridge.py`. It pins root `HERMES_HOME` in `env` for bootstrap and resolves the sticky active profile (`active_profile`, or `-p <name>`) before starting the bridge. If the bridge runtime is unavailable it falls back to plain `{ "command": "<hermes>", "args": ["acp"] }` with a warning (fallback does not fix session listing or skill slash dispatch).
2. Sets top-level `agent_command` to `tern acp hermes` (unless `--no-default`) so Tern's **New agent block** shortcut (`Ctrl+Shift+A` / `⇧⌘A`) opens Hermes native ACP chat instead of `omp`.
3. Backs up `settings.json` to `settings.json.hermes-tern.bak` and records prior `agents.custom` entry, prior `agent_command`, and shell rc changes in `hermes-tern-install.json`; other agents such as `codebuddy` are left untouched.
4. Runs `tern plugin link tern-plugin` (`tern plugin list` shows `hermes 0.3.0 … ready`) and reloads plugins best-effort. In an already-open local window, run **Reload settings** from the palette if external `settings.json` edits are not yet visible.
5. Optionally writes the shell wrapper: it only turns bare `hermes` into `tern acp hermes` when `TERM_PROGRAM=tern`, no arguments are passed, and `HERMES_TERN_TUI` is not `1`; all other arguments go unchanged to the real `hermes`.

## Usage

### 1. Tern Native ACP Chat

In a Tern pane / shell:

```sh
tern acp hermes
tern acp hermes --prompt "Summarize this repository"  # open and send the first message
tern acp hermes --continue                            # continue the most recent session (replays history)
tern acp hermes --sessions                            # open the Tern native session picker
```

Once opened, you get Tern's native agent interface: welcome/model version at the top, native input box, model and mode selectors, context ring (e.g. `2% / 1M`); the conversation shows `Worked for …` collapses, thinking, tool cards, and the final reply.

### 2. Command Palette (Tern Companion Plugin)

| Command | Behavior |
| --- | --- |
| `New Hermes Chat` | Opens `tern acp hermes` in a new tab |
| `Hermes Chat in Split` | Opens native chat in a split to the right of the current pane |
| `Ask Hermes…` | Pops up an input box to collect a question, then opens a new tab with `--prompt` |
| `Ask Hermes in Split…` | Same, but in a split on the right |
| `Continue Last Hermes Chat` | `tern acp hermes --continue` |
| `Resume Hermes Session…` | `tern acp hermes --sessions` opens the Tern native session picker (with search) |
| `Hermes Terminal UI (TUI)` | `tern plain hermes chat` opens the classic terminal TUI |

`New Hermes Chat` also has default shortcut **`ctrl+alt+h`** (rebindable as `plugin.hermes.chat` under Settings › Keyboard).

### 3. Default Shortcut (`Ctrl+Shift+A` / `⇧⌘A`) and Remote Windows

`New agent block` runs the window's **`agent_command`** setting through the pane host's login shell. In Tern 1.0.2 the **Settings › Agents › Default › Agent** dropdown lists installed built-in agents plus **`Custom command…`** — it does **not** list `agents.custom` ids like `hermes`:

- The installer sets `agent_command` to `tern acp hermes` on the machine where it runs. Choose `Custom command…` and enter `tern acp hermes` manually if you prefer GUI settings.
- Do **not** set `agent_command` to plain `hermes` (opens the TUI in a terminal pane, not native chat) or `hermes acp` (runs a raw ACP stdio server in a terminal pane with no ACP UI attached). It must be `tern acp hermes`.

**If your window runs on another computer (e.g. Tern on Mac attached to this Linux host over remote):**

Window halves (`window.luau` palette commands, keybinds) and `agent_command` belong to the **window machine (client)**; `agents.custom` and `~/.bashrc` belong to the **host machine** where panes run.

- Works on the host immediately after host install (run `source ~/.bashrc` or open a new Tern tab): type `tern acp hermes` (or bare `hermes` if `--shell-hook` was enabled). Native chat renders in your client window.
- To make `⇧⌘A` / `Ctrl+Shift+A` on the client open Hermes on the remote host: set the client's `Settings › Agents › Default` → `Custom command…` to `tern acp hermes` (or `"agent_command": "tern acp hermes"` in the client's `settings.json`). Agent blocks on a remote session run on that host, so `tern acp hermes` starts on the host and renders native chat in your window.
- To get palette commands and `ctrl+alt+h` on the client, install the companion plugin **on the client machine** (from its own Tern CLI, or copy `hermes/tern-plugin` to the client and run `tern plugin install <dir>`). `window.luau` checks the current session's host: on remote sessions it runs plain `tern acp hermes` on the remote host's PATH and HOME; on local sessions it passes `env TERN_CONFIG_DIR=<client config dir>` so local/headless panes find settings.

### 4. Slash Commands in Native Chat

Tern's native ACP composer handles 13 slash commands **locally on the client** and does not send them to Hermes: `/agent`, `/model`, `/mode`, `/config`, `/sessions`, `/new`, `/rewind`, `/agents`, `/copy`, `/log`, `/help`, `/quit`, `/exit`.

| Input | What happens in Tern native chat |
| --- | --- |
| `/model` | Tern's native model picker (populated from Hermes's advertised models / `configOptions`) |
| `/sessions` (or `Resume Hermes Session…`) | Tern's native session picker backed by our bridge's `session/list` + `session/load` (replays history) |
| `/session` | Fuzzy-matches `/sessions`: pressing Enter once autocompletes the text to `/sessions`; press Enter again (or click the row / press Tab) to run it. `/session` is also a **retired** name in Hermes (renamed `/resume`); if it ever reaches the bridge it replies with this hint instead of running a model turn |
| Session picker initially empty (`No sessions in this folder`) | Picker opens filtered to the pane's current directory. Click **`All folders`** to list Hermes sessions from every directory (up to 100 newest per page) |
| `/quit`, `/exit` | Leave and close the native chat (Tern client action) |
| `/help` | Tern's keys-and-commands help (Tern native) |
| Hermes commands: `/tools`, `/context`, `/reset`, `/compress`, `/steer`, `/queue`, `/usage`, `/status`, `/version`, `/title`, `/undo`, `/retry` | Advertised in `/` menu and handled by Hermes ACP (`ROUTES` / gateway `slash.exec`) per Hermes command semantics |
| **Skill slash commands** (`/<skill-slug> <args>`) | Advertised from the active profile's gateway skill catalog (excluding Tern's built-in names). Executed via gateway `command.dispatch`, which builds Hermes's official skill invocation message (with arguments and stacked skills) and submits it as the turn prompt |
| Unknown `/words` (or `/tmp/...` paths) not registered as Hermes commands or skills | Passed through to the model as normal prompt text, matching Hermes's ACP rule |

Note: Hermes itself does not register an interactive `/` slug for skills whose names are ambiguous across duplicate skill directories, nor retired names like `/session` or `/resume` via `slash.exec` (`/resume` is refused on the shared gateway). Use `/sessions` in Tern for session browsing, and unambiguous skill slugs from the `/` menu for skills.

### 5. Optional Shell Hook

With `--shell-hook` enabled, typing `hermes` directly inside Tern's embedded terminal opens the native ACP chat; `hermes chat`, `hermes --help`, `hermes acp`, etc. still go to the real CLI. Temporary bypass: `HERMES_TERN_TUI=1 hermes`.

## Where Native Capabilities Come From

| Capability | Provider |
| --- | --- |
| Native welcome screen, input box, message bubbles, collapses, tool cards, permission cards, model/reasoning-effort/mode selectors, context usage ring, session picker | Tern native ACP chat runtime |
| Session lifecycle, tool-to-ACP mapping (Bash/Diff/terminal/plan), dangerous-command approval bridge, usage, model catalog, `session/load`/`resume` | Hermes `GatewayACPAgent` (upstream `hermes acp` server) |
| Cross-surface `session/list` (TUI/CLI/local/ACP sessions, deduplicated), skill slash dispatch via gateway `command.dispatch`, extended `availableCommands`, retired-name hints | Bundled `tern-plugin/acp_bridge.py` (subclasses Hermes `GatewayACPAgent`, running in Hermes's own Python runtime) |
| Tern custom agent registration, `agent_command` default, command palette entries and shortcut, install/uninstall, tests | This directory |

In terminal TUI mode (`tern plain hermes chat`), Hermes itself already emits OSC 7501 status (working / blocked / done / error), and Tern displays tab status and notifications.

## Testing

```sh
node scripts/test.mjs       # equivalent to npm test
```

`scripts/test.mjs` runs in order:

1. **Unit tests** (`tests/install.test.mjs`, 15 cases): agent registration/removal and bridge launch resolution (`buildBridgeCommand` / `resolveHermesAcpLaunch` fallback and root `HERMES_HOME` pin), `agent_command` default set/restore, executable resolution, Tern config directory resolution, settings read/write and backup, shell hook idempotency/removal, `hermes acp --check` wrapper.
2. **Tern companion plugin scenario test** (`tern plugin test tern-plugin`): loads the plugin package, executes `plugin.hermes.chat`, waits for `Hermes` to appear in native chat, and captures one screenshot each in light and dark modes.
3. **Real end-to-end** (headless Tern + real Hermes ACP + real model):
   - `tern acp hermes` opens the native interface (`ph-chat`), screenshot `docs/images/native-welcome.png`
   - Sends `What is 17*23? Reply with just the number.`, waits for the turn to finish (tab busy=false) and `391` to appear, confirms thinking/tool cards are visible, screenshot `docs/images/native-reply.png`
   - Opens a new headless window running `tern acp hermes --continue`, confirms native history replay shows `391`, screenshot `docs/images/native-continue.png`

Run individually:

```sh
node --test tests/install.test.mjs
tern plugin test tern-plugin
node scripts/test.mjs
```

End-to-end tests require: `node scripts/install.mjs` has been run, local Tern, and a working Hermes provider (a real model request is made).

## Uninstall

```sh
node scripts/uninstall.mjs   # or npm run uninstall
```

Removes `hermes` from `agents.custom` (restoring a pre-existing custom entry with the same id if any), restores the previous `agent_command` when it is still the one set by the installer (leaving later manual edits alone), runs `tern plugin unlink hermes`, cleans up the shell hook and install state, and keeps the `settings.json.hermes-tern.bak` backup.

## Known Limitations

- The native interface is determined jointly by Tern and Hermes ACP versions; verified combinations: Tern 1.0.2 + Hermes 1.0.8 on macOS and Linux (including real model turns, `/version`, `/sessions` + `All folders`, and `--continue`).
- The bridge script path is embedded in `agents.custom` (`runpy.run_path(...)` pointing to `tern-plugin/acp_bridge.py`, or the copy installed under Tern's plugins folder). Keep that package directory in place (local clones stay linked); re-run `scripts/install.mjs` after moving a clone or a Hermes runtime upgrade changes Python paths. Uninstall removes the entry cleanly.
- Bridge overrides use Hermes `GatewayACPAgent` internals (`_run_slash`, `_after_attach`, `_home`) plus public ACP methods and gateway RPC (`command.dispatch`, `commands.catalog`). On Hermes upgrades, re-run `scripts/install.mjs` and `npm test`.
- Permission cards depend on Hermes's dangerous-command approval policy; the current test environment's configuration did not trigger approval, so automated E2E did not cover approval interaction (Hermes ACP implements the permission bridge, and Tern displays it as native permission cards).
- Palette commands and `ctrl+alt+h` require `window.luau` loaded on the **window machine**; when only linked/installed on a remote host, only host-side entry points (`tern acp hermes`, `agent_command` on the client, shell hook) are available. Windows on Linux and macOS verified; Windows unverified.
- The plugin does not store conversation content or telemetry data; session storage and model credentials all follow Hermes's own configuration and state.
