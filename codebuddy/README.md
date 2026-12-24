# CodeBuddy × Tern Native Integration Plugin

> **Chinese version: [`README.zh-CN.md`](./README.zh-CN.md)**

> This directory is the CodeBuddy subpackage of the [Tern Agent Plugins monorepo](../README.md). For repository-level installation instructions, see [docs/installation.md](../docs/installation.md); for repository structure and maintenance guidelines, see [docs/monorepo.md](../docs/monorepo.md).

Make **CodeBuddy work inside [Tern](https://docs.stencil.so/tern/) just like existing native coding agents (omp / Claude Code / Codex)**: native chat UI, collapsible thinking, tool cards, clickable file line numbers, diff previews, live terminal output, native permission approval cards, model/permission selectors, context usage ring, native session resume, plus Tern pane orchestration and TSP native views.

## What It Looks Like (Real `codebuddy` Backend + Tern Native Rendering)

| Native welcome and input box | Native permission approval card |
| --- | --- |
| ![Native welcome screen](docs/screenshots/01-native-welcome.png) | ![Permission approval card](docs/screenshots/02-native-permission.png) |

| Completed state: Worked for collapse, diff stats, and context ring | TSP native Canvas view |
| --- | --- |
| ![Completed conversation](docs/screenshots/03-native-completed.png) | ![TSP native view](docs/screenshots/04-tsp-canvas.png) |

## Why Not Just Run `codebuddy --acp` or the TUI Directly

In practice, Tern's built-in ACP channel combined with CodeBuddy's built-in `codebuddy --acp` has two experience-impacting issues:

1. `codebuddy --acp` returns a non-empty `authMethods` even when local login credentials already exist, so Tern pops up a login selection page first; after bypassing login, the default model may still return `Authentication required`.
2. Its built-in ACP tool calls mostly use text/generic cards and do not fully leverage Tern's native Diff, `tool` steps, terminal, and Plan rendering.

This project's adapter, **`codebuddy-tern`**, follows the architecture of [`@agentclientprotocol/claude-agent-acp`](https://www.npmjs.com/package/@agentclientprotocol/claude-agent-acp) officially used by Tern (mapping high-quality ACP from the Agent SDK event stream rather than pass-through thin CLI output):

- Drives the locally logged-in `codebuddy` CLI directly via CodeBuddy's **stream-json control protocol** (`--input-format=stream-json --output-format=stream-json --include-partial-messages`), reusing `~/.codebuddy` credentials, models, skills, plugins, and MCP configuration; `authMethods: []` avoids extra login pages.
- **Streaming messages and thinking**: `text_delta` / `thinking_delta` map in real time to `agent_message_chunk` / `agent_thought_chunk`, with deduplication of merged `assistant` messages.
- **Native tool cards**: provides `kind`, `title`, and `locations` (`path` + line number, clickable to jump) per tool type; `Edit` / `MultiEdit` / `Write` produce real ACP `diff` content blocks (reading the original file before execution to compute the modified content).
- **Native terminal output**: when the client declares `_meta.terminal_output` (Tern does), Bash tools render as embedded terminals via `_meta.terminal_info` + `terminal_output` + `terminal_exit`, automatically stripping CodeBuddy's text wrapper headers `Stdout:/Stderr:/Exit Code:`.
- **Native permission approvals**: intercepts `can_use_tool` control requests and converts them into ACP `session/request_permission`, with command or diff previews in the approval card, supporting `Allow` / `Always allow` (session-scoped rule matching) / `Reject`; `ExitPlanMode` maps to a plan approval card; `AskUserQuestion` maps to per-question multiple-choice prompts.
- **Plan lists**: `TodoWrite` / `TaskCreate` / `TaskUpdate` map to ACP `plan` entries rather than verbose JSON tool cards.
- **Models, modes, slash commands, and context ring**: full 23-model `configOptions` (`category: model`) + `modes` (permission modes) + `available_commands_update` (150+ slash commands from CodeBuddy) + `usage_update` (exact `contextUsed` and `contextWindow`).
- **Session persistence**: `session/list` (reads the local `~/.codebuddy/projects` session index), `session/load` (replays history and continues chatting), `session/resume`, `session/fork`, and `session/close` allow conversations to continue even after the adapter process restarts.
- **Automatic Tern MCP tool mounting**: native ACP sessions inject the `tern` MCP server by default (tool names like `mcp__tern__split`, `mcp__tern__open_files`, `mcp__tern__show`); set environment variable `CODEBUDDY_TERN_MCP=0` to disable.

## Directory Layout (All Inside This `codebuddy/` Directory)

```text
.codebuddy-plugin/
  plugin.json          # CodeBuddy 插件清单（Mod hooks、MCP、skills、commands、userConfig）
  marketplace.json     # 本地插件市场清单（支持 codebuddy plugin marketplace add）
hooks/
  hooks.json           # Mod 入口声明
  register.ts          # CodeBuddy Mod：OSC 7501 状态上报 + Tern 原生编辑器环境变量
src/
  adapter.ts           # ACP stdio 服务入口（@agentclientprotocol/sdk 1.9）
  acp-agent.ts         # ACP Agent 实现：会话生命周期、流式事件、权限、工具与用量
  stream-client.ts     # CodeBuddy stream-json 子进程传输与控制协议客户端
  tool-mapper.ts       # CodeBuddy 工具 → ACP Diff/终端/kind/locations/plan 映射
  mcp-server.ts        # MCP stdio 服务：14 个 Tern 编排与原生视图工具
  surface-host.ts      # 在 Tern 窗格内运行的 TSP 画布宿主（通过 Unix socket 接收视图）
  tsp-view.ts          # JSON 视图描述 → Tern TSP 节点（含 table/diff 属性归一化）
  cli-locator.ts       # 定位 tern 与 codebuddy 可执行文件（支持 GUI 稀疏 PATH 回退）
bin/
  cb-tern-osc          # 写 OSC 序列到 /dev/tty 的轻量脚本（供沙箱内 Mod 调用）
  cb-tern-editor       # EDITOR 包装：tern open --wait，失败回退系统编辑器
tern-plugin/
  plugin.toml          # Tern 插件清单（id = codebuddy）
  window.luau          # Tern 窗口半：7 个原生命令
skills/tern/SKILL.md   # CodeBuddy 原生 Tern 技能
commands/              # /tern:split、/tern:open、/tern:show、/tern:agents
scripts/               # 构建、安装、卸载与全部测试脚本
dist/                  # esbuild 打包产物（自包含，无运行时 npm 依赖）
tests/                 # Node 单测与 CodeBuddy Mod 测试源
```

## Installation

Prerequisites: Tern (macOS/Linux/Windows) and the CodeBuddy Code CLI (`codebuddy`) are installed, and you have completed local CodeBuddy login; building requires Node.js ≥ 20 (verified on Node 24).

```sh
cd codebuddy
npm install
npm run setup          # 等价于 node scripts/install.mjs
```

`scripts/install.mjs` performs four steps in sequence (all reversible, backing up before changing configuration):

1. Builds `dist/codebuddy-acp.mjs`, `dist/mcp-server.mjs`, and `dist/surface-host.mjs` with esbuild (single self-contained files that do not need `node_modules` at runtime).
2. Registers `id = "codebuddy"` in `agents.custom` of Tern's `settings.json` (`command` is the absolute path to the current `node`, `args` points to the adapter; the original config is backed up as `settings.json.codebuddy-tern.bak`, and installation state is recorded in `codebuddy-tern-install.json` for precise restoration on uninstall).
3. Runs `tern plugin link <this directory>/tern-plugin` to link the Tern companion plugin.
4. Installs the plugin via CodeBuddy's official local marketplace: `codebuddy plugin marketplace add <this directory>` → `codebuddy plugin install tern@codebuddy-tern` (default `--scope user`; specify scope with `npm run setup -- --scope project`; re-running refreshes the marketplace and tries `plugin update`).

Optional flags:

- `--shell-hook`: writes a `codebuddy` shell wrapper function marked with `# >>> codebuddy-tern acp >>>` into `~/.zshrc` / `~/.bashrc`. Once enabled, typing `codebuddy` directly inside a Tern shell also opens a Tern native ACP chat just like `claude`/`codex`; it automatically falls back to the real CLI in these cases: explicit bypass via `command codebuddy`, `CODEBUDDY_TERN_TUI=1`, `--version`/`--help`, `-p`/`--print`, and `--acp`.
- `--skip-codebuddy`: configures only the Tern side without touching CodeBuddy plugin installation.
- `--skip-build`: skips the build.

### Install-Free Development Mode (Live Changes)

```sh
codebuddy --plugin-dir /path/to/codebuddy
```

After modifying source code, run `npm run build` and then run `/reload-plugins` inside CodeBuddy; note that marketplace-installed plugins materialize into the immutable cache at `~/.codebuddy/plugins/cache/...`, so after changing code you must re-run `npm run setup` (or bump `version` and run `plugin update`) to sync into the cache—prefer `--plugin-dir` during development.

### Uninstall

```sh
npm run uninstall                # 解除 Tern 插件链接、移除自定义 agent 与 shell 包装并恢复先前配置
node scripts/uninstall.mjs --codebuddy   # 额外卸载 CodeBuddy 侧的 tern@codebuddy-tern 插件
```

## Usage

### 1. Use CodeBuddy Natively in Tern (Recommended, Comparable to Claude / omp)

Once installed and linked, Tern immediately gains:

| Entry point | Behavior |
| --- | --- |
| Command palette `New CodeBuddy Chat` | Opens a CodeBuddy native ACP chat in a new tab |
| `CodeBuddy Chat in Split` | Opens a native chat in a split to the right of the current pane |
| `Ask CodeBuddy…` / `Ask CodeBuddy in Split…` | Pops up a Tern input box to collect a prompt first, then opens chat with `--prompt` |
| `Continue Last CodeBuddy Chat` | `tern acp codebuddy --continue` continues the most recent session |
| `Resume CodeBuddy Session…` | `tern acp codebuddy --sessions` opens Tern's native session picker (using our `session/list`) |
| `CodeBuddy Terminal UI (TUI)` | `tern plain codebuddy` opens the classic terminal TUI (also benefiting from the OSC 7501 status bridge) |
| Shell command | `tern acp codebuddy [--prompt "…"] [--model hy4flash-free] [--effort high] [--resume <id>]` |

On the Tern side, you can directly choose the custom agent `CodeBuddy` under Settings › Agents › Default, so that `⇧⌘A` (New agent block), Workplane, and Send selection to agent run CodeBuddy by default.

### 2. CodeBuddy Plugin Capabilities (Inside Terminal TUI or Agent)

- **Slash commands**: `/tern:split <command>`, `/tern:open <file:line>`, `/tern:show <content>`, `/tern:agents`.
- **Skill**: `tern` (automatically consulted by the model when working with Tern splits, native blocks, and TSP views).
- **MCP tools** (when plugin name is `tern` and server name is `tern`, tool names look like `mcp__plugin_tern_tern__*`):
  `context`, `open_files`, `split`, `new_tab`, `run_command`, `send_input`, `capture`, `wait`, `focus`, `close`, `rename`, `list_agents`, `wait_agent`, `show`.
- **Mod native status bridge (OSC 7501 Program Status)**: when the CodeBuddy **terminal TUI runs interactively inside a Tern terminal pane**:
  - `session.start` → `idle`, `turn.start` → `working` (with prompt summary), during permission requests → `blocked` (`kind=permission`), back to `working` after permission finishes, turn end → `done` / `error`, interruption → `idle`.
  - Sequences are written to `/dev/tty` (not stdout, never polluting ACP or non-interactive output); completely inactive when `TERM_PROGRAM` is not `tern` or the terminal is non-interactive. Tern uses this to show tab status, progress bars, inbox notifications, and prevent accidental pane closing while busy.
  - Automatically sets `EDITOR` / `VISUAL` / `GIT_EDITOR` to the plugin's `bin/cb-tern-editor` (`tern open --wait`), routing git commits / external editors straight into Tern native file blocks.
  - Can be disabled in CodeBuddy `pluginConfigs` / `userConfig`: `statusReports: false` or `nativeEditor: false`.

## Testing and Verification

```sh
cd codebuddy
npm run typecheck      # tsc --noEmit（严格模式）
npm run validate       # codebuddy plugin validate（plugin.json + marketplace.json）
npm test               # 一键跑全部 5 套自动化测试
```

`npm test` includes:

1. `test:unit`: 13 Node unit tests (OSC 7501 encoding and protocol limits, base64, tool Diff/terminal/plan mapping, TSP attribute normalization and `plain` fallback, fake-subprocess tests for the bidirectional stream-json control protocol).
2. `test:mod`: runs 4 Mod tests via official `codebuddy plugin test` in an isolated temp directory (verifying sandbox compatibility, inside/outside Tern branches, `idle → working → blocked → working → done` status sequences, `aborted/error` branches, `userConfig` toggles).
3. `test:mcp`: performs a real handshake over stdio JSON-RPC against the bundled MCP server, `tools/list` (verifying 14 tools), and a `context` call.
4. `test:tern`: launches an isolated headless `tern serve` loading `tern-plugin`, asserts all 7 palette commands are present, and executes the `plugin.codebuddy.chat` action to verify it opens the native CodeBuddy chat UI (never touching the user's existing windows).

Additionally verified manually:
- Real `codebuddy` default model `hy4std` completed Write + Bash tool calls, permission approvals, diff display, and accurate summarization inside Tern native chat (screenshots in `docs/screenshots/`).
- After cross-process `session/load` restoration, the model accurately recalled a code phrase set in the previous turn; `session/list` returned real local sessions.
- `surface-host` rendered stat cards, badges, Markdown, tables, and Diff natively with TSP inside a Tern pane.
- Real `codebuddy -p --plugin-dir` calling `mcp__plugin_tern_tern__context` returned `inTern: true`.

## Troubleshooting

- **Custom agent not found / `tern acp codebuddy` reports unknown agent**: re-run `npm run setup` and confirm `agents.custom` in `~/Library/Application Support/Tern/settings.json` (or `$TERN_CONFIG_DIR/settings.json`) contains `id: "codebuddy"`.
- **CodeBuddy model reports `Authentication required`**: confirm `codebuddy` is logged in inside a regular local terminal; if a Tern remote/headless sandbox points `HOME` to a temp directory, start it in an environment that can read the real `~/.codebuddy`.
- **View ACP debug logs**: set environment variable `CODEBUDDY_TERN_DEBUG=/tmp/cb-tern-acp.jsonl` for the adapter process; it logs `initialize`, `session/new`, `session/set_config_option`, `session/prompt`, and CLI `result` line by line (includes local paths and prompt text—mind privacy and delete when done).
- **Check plugin load status**: `tern plugin list` should show `codebuddy ... 窗口 就绪`; `codebuddy plugin list` should show `tern@codebuddy-tern` as `enabled`.
