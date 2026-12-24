# Tern Agent Plugins

> **中文说明（可选）: [`README.zh-CN.md`](./README.zh-CN.md)** · **Installation guide: [`docs/installation.md`](./docs/installation.md)** ([中文](./docs/installation.zh-CN.md))

Plugins that give mainstream coding agents a **native coding-agent experience** in **[Tern](https://docs.stencil.so/tern/)** (on par with Tern's built-in omp / Claude Code / Codex chat interfaces).

This repository is a **monorepo**: one top-level directory per coding agent, containing that agent's extension plugin, Tern companion plugin (Tern Command Palette entries), and one-command install/uninstall scripts.

## Support Matrix

| Directory | Target Agent | Native Tern Chat | Agent Plugin Capabilities | Tern Companion Plugin |
| --- | --- | --- | --- | --- |
| [`codebuddy/`](./codebuddy/) | CodeBuddy Code CLI | ACP adapter `dist/codebuddy-acp.mjs` (native Diff/terminal/approval cards, model picker, context ring, session resume) | Official CodeBuddy plugin `tern` (14 Tern MCP tools + OSC 7501 status Mod + Skill + 4 slash commands) | `codebuddy/tern-plugin` (plugin id: `codebuddy`) |
| [`hermes/`](./hermes/) | Hermes Agent | Hermes built-in `hermes acp` + native Tern ACP chat (thinking/tool cards, model/thinking-effort/mode pickers, context ring, native session resume) | Hermes native TUI has built-in OSC 7501 status reporting (see [`hermes/README.md`](./hermes/README.md) for registration scripts and command entries) | `hermes/tern-plugin` (plugin id: `hermes`) |

## Quick Install (full details in the [Installation Guide](./docs/installation.md))

> The GitHub repository is `forrestzhang/tern-agent-plugins`. If you deploy from a fork, replace `forrestzhang/tern-agent-plugins` below with your own `<owner>/<repo>`.

### Install Directly from GitHub (no clone required)

```sh
# Download the unified installer (or clone the repo and use the local script)
curl -fsSL https://raw.githubusercontent.com/forrestzhang/tern-agent-plugins/main/scripts/install.mjs -o /tmp/tern-install.mjs

# Install CodeBuddy (CodeBuddy plugin + Tern companion plugin + Tern custom ACP agent registration)
node /tmp/tern-install.mjs codebuddy --from-github forrestzhang/tern-agent-plugins

# Install Hermes (Tern companion plugin + Tern custom ACP agent registration)
node /tmp/tern-install.mjs hermes --from-github forrestzhang/tern-agent-plugins
```

You can also install step by step with each host's official package manager (for example, if you only want the CodeBuddy plugin's MCP tools without the Tern chat side):

```sh
# 1) Official CodeBuddy plugin (MCP tools, OSC 7501 status reporting, Skill, slash commands)
codebuddy plugin marketplace add forrestzhang/tern-agent-plugins
codebuddy plugin install tern@codebuddy-tern

# 2) Any Tern companion plugin (Tern supports sparse install from github.com/OWNER/REPO/subdir)
tern plugin install github.com/forrestzhang/tern-agent-plugins/codebuddy/tern-plugin
tern plugin install github.com/forrestzhang/tern-agent-plugins/hermes/tern-plugin
```

### Local One-Command Install from a Clone (recommended for developers)

```sh
git clone https://github.com/forrestzhang/tern-agent-plugins.git
cd <REPO>

node scripts/install.mjs codebuddy        # optional --shell-hook (typing codebuddy inside a Tern shell also opens native chat)
node scripts/install.mjs hermes
```

### Launching

- **Tern Command Palette (`⌘P`)**: search `CodeBuddy` or `Hermes` → pick `New … Chat` (or `Chat in Split`, `Ask …`).
- **Tern terminal**: `tern acp codebuddy` or `tern acp hermes` (optional `--prompt "…"`, `--sessions`, `--continue`).
- **Default agent / shortcut (`⇧⌘A`, `Ctrl+Shift+A`)**: `New agent block` runs the window's `agent_command`. The Hermes installer sets `agent_command` to `tern acp hermes` on the machine where it runs (`--no-default` to skip). In `Settings › Agents › Default` custom agents are not dropdown rows—pick `Custom command…` and enter `tern acp hermes` (or `tern acp codebuddy` for CodeBuddy). `New Hermes Chat` also has default chord `ctrl+alt+h` in windows that load the Hermes plugin.
- **Remote windows** (window on another machine, panes on this host): Tern loads `window.luau` and `agent_command` from the **window (client) machine**, and `agents.custom` from the **host machine**. Set `agent_command` to `tern acp hermes` on the client and/or install `hermes/tern-plugin` on the client. See [`hermes/README.md`](./hermes/README.md#3-default-shortcut-ctrlshifta--a-and-remote-windows).

## Repository Layout

```text
tern-agent-plugins/
├── .codebuddy-plugin/
│   └── marketplace.json          # CodeBuddy root marketplace manifest (plugins[].source points to ./codebuddy)
├── .github/workflows/ci.yml      # CI: consistency checks, sub-plugin tests, prebuilt bundle freshness checks
├── codebuddy/                    # CodeBuddy integration (self-contained npm package with its own build and tests)
│   ├── .codebuddy-plugin/        #   CodeBuddy plugin.json (name: "tern")
│   ├── src/                      #   ACP adapter, stream-json client, tool mapping, MCP server
│   ├── hooks/                    #   OSC 7501 status bridge Mod
│   ├── dist/                     #   Prebuilt bundles (committed to Git so GitHub installs need no build)
│   ├── tern-plugin/              #   Tern native plugin (plugin.toml + window.luau)
│   └── scripts/                  #   build / install / uninstall / tests
├── hermes/                       # Hermes integration (self-contained subpackage)
│   ├── tern-plugin/              #   Tern native plugin (plugin.toml + window.luau)
│   ├── scripts/                  #   install.mjs / uninstall.mjs
│   └── tests/                    #   Unit tests for install logic
├── docs/
│   ├── installation.md           # Full installation, upgrade, uninstall, and troubleshooting guide (plus installation.zh-CN.md)
│   └── monorepo.md               # Structure conventions and release workflow for maintaining this monorepo
├── scripts/
│   ├── install.mjs               # Root unified installer (local mode + --from-github clone-free mode)
│   ├── uninstall.mjs             # Root unified uninstaller
│   └── check.mjs                 # Repository consistency check
└── CONTRIBUTING.md               # Contribution and release conventions
```

## Maintenance Docs

- Why a monorepo instead of one repo per agent, how directories evolve, how prebuilt bundles are committed, how releases are cut, and how to add a third agent: see **[`docs/monorepo.md`](./docs/monorepo.md)**.

## License

[MIT](./LICENSE)
