# CodeBuddy × Tern 原生集成插件

> **English version: [`README.md`](./README.md)**

> 本目录是 [Tern Agent Plugins monorepo](../README.zh-CN.md) 的 CodeBuddy 子包。仓库根级安装文档见 [docs/installation.zh-CN.md](../docs/installation.zh-CN.md)，仓库结构与维护规范见 [docs/monorepo.zh-CN.md](../docs/monorepo.zh-CN.md)。

让 **CodeBuddy 在 [Tern](https://docs.stencil.so/tern/) 里像已有的原生 coding agent（omp / Claude Code / Codex）一样工作**：原生聊天界面、思考折叠、工具卡片、可点击文件行号、Diff 预览、实时终端输出、原生权限审批卡、模型/权限选择器、上下文用量环、原生会话恢复，以及 Tern 窗格编排和 TSP 原生视图。

## 实际效果（真实 `codebuddy` 后端 + Tern 原生渲染）

| 原生欢迎与输入框 | 原生权限审批卡 |
| --- | --- |
| ![原生欢迎界面](docs/screenshots/01-native-welcome.png) | ![权限审批卡](docs/screenshots/02-native-permission.png) |

| 完成态：Worked for 折叠、Diff 统计与上下文环 | TSP 原生 Canvas 视图 |
| --- | --- |
| ![完成态对话](docs/screenshots/03-native-completed.png) | ![TSP 原生视图](docs/screenshots/04-tsp-canvas.png) |

## 为什么不只是直接跑 `codebuddy --acp` 或 TUI

实测 Tern 自带 ACP 通道 + CodeBuddy 内置 `codebuddy --acp` 有两个影响体验的问题：

1. `codebuddy --acp` 即使在本地已有登录凭据时也返回非空 `authMethods`，Tern 因此先弹出登录选择页；绕过登录后默认模型还可能收到 `Authentication required`。
2. 其内置 ACP 工具调用多为文本/泛型卡片，未充分发挥 Tern 的原生 Diff、`tool` 步骤、终端和 Plan 渲染。

本项目的适配器 **`codebuddy-tern`** 参考 Tern 官方使用的 [`@agentclientprotocol/claude-agent-acp`](https://www.npmjs.com/package/@agentclientprotocol/claude-agent-acp) 架构（以 Agent SDK 事件流做高质量 ACP 映射，而不是透传薄 CLI 输出）：

- 直接通过 CodeBuddy 的 **stream-json 控制协议**（`--input-format=stream-json --output-format=stream-json --include-partial-messages`）驱动本机已登录的 `codebuddy` CLI，复用 `~/.codebuddy` 凭据、模型、技能、插件与 MCP 配置；`authMethods: []` 不弹多余登录页。
- **流式消息与思考**：`text_delta` / `thinking_delta` 实时映射为 `agent_message_chunk` / `agent_thought_chunk`，去重合并后的 `assistant` 消息。
- **原生工具卡片**：按工具类型给出 `kind`、`title`、`locations`（`path` + 行号，可点击跳转）；`Edit` / `MultiEdit` / `Write` 生成真实 ACP `diff` 内容块（执行前读取原文件计算修改后内容）。
- **原生终端输出**：当客户端声明 `_meta.terminal_output`（Tern 已声明）时，Bash 工具以 `_meta.terminal_info` + `terminal_output` + `terminal_exit` 渲染为内嵌终端，自动剥掉 CodeBuddy 文本包装的 `Stdout:/Stderr:/Exit Code:` 头。
- **原生权限审批**：拦截 `can_use_tool` 控制请求并转成 ACP `session/request_permission`，审批卡里带命令或 Diff 预览，支持 `Allow` / `Always allow`（会话内规则匹配）/ `Reject`；`ExitPlanMode` 映射为计划审批卡；`AskUserQuestion` 映射为逐项问答选择。
- **Plan 列表**：`TodoWrite` / `TaskCreate` / `TaskUpdate` 映射为 ACP `plan` 清单而非冗长 JSON 工具卡。
- **模型、模式、斜杠命令与上下文环**：完整 23 个模型 `configOptions`（`category: model`）+ `modes`（权限模式）+ `available_commands_update`（来自 CodeBuddy 的 150+ 斜杠命令）+ `usage_update`（精确 `contextUsed` 与 `contextWindow`）。
- **会话持久化**：`session/list`（读取本地 `~/.codebuddy/projects` 会话索引）、`session/load`（回放历史并续聊）、`session/resume`、`session/fork`、`session/close`，适配器进程重启后也能继续对话。
- **自动挂载 Tern MCP 工具**：原生 ACP 会话默认注入 `tern` MCP 服务（工具名形如 `mcp__tern__split`、`mcp__tern__open_files`、`mcp__tern__show`），可用环境变量 `CODEBUDDY_TERN_MCP=0` 关闭。

## 目录组成（全部位于本 `codebuddy/` 目录内）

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

## 安装

前置条件：已安装 Tern（macOS/Linux/Windows）和 CodeBuddy Code CLI（`codebuddy`），并完成 CodeBuddy 本机登录；构建需要 Node.js ≥ 20（已在 Node 24 验证）。

```sh
cd codebuddy
npm install
npm run setup          # 等价于 node scripts/install.mjs
```

`scripts/install.mjs` 会依次做四件事（全部可逆，改配置前先备份）：

1. 用 esbuild 构建 `dist/codebuddy-acp.mjs`、`dist/mcp-server.mjs`、`dist/surface-host.mjs`（单文件自包含，运行不需要 `node_modules`）。
2. 在 Tern `settings.json` 的 `agents.custom` 中注册 `id = "codebuddy"`（`command` 为当前 `node` 绝对路径，`args` 指向适配器；原配置备份为 `settings.json.codebuddy-tern.bak`，安装状态记录于 `codebuddy-tern-install.json`，供卸载精确恢复）。
3. 执行 `tern plugin link <本目录>/tern-plugin` 链接 Tern 伴侣插件。
4. 通过 CodeBuddy 官方本地市场安装插件：`codebuddy plugin marketplace add <本目录>` → `codebuddy plugin install tern@codebuddy-tern`（默认 `--scope user`，可用 `npm run setup -- --scope project` 指定作用域；重复运行会刷新市场并尝试 `plugin update`）。

可选参数：

- `--shell-hook`：在 `~/.zshrc` / `~/.bashrc` 写入带 `# >>> codebuddy-tern acp >>>` 标记的 `codebuddy` shell 包装函数。开启后，在 Tern shell 里直接输入 `codebuddy` 也会像 `claude`/`codex` 一样打开 Tern 原生 ACP 聊天；以下场景自动回落到真正的 CLI：`command codebuddy` 显式绕过、`CODEBUDDY_TERN_TUI=1`、`--version`/`--help`、`-p`/`--print`、`--acp`。
- `--skip-codebuddy`：只配置 Tern 侧，不动 CodeBuddy 插件安装。
- `--skip-build`：跳过构建。

### 开发模式免安装（实时改动）

```sh
codebuddy --plugin-dir /path/to/codebuddy
```

修改源码后运行 `npm run build`，然后在 CodeBuddy 内执行 `/reload-plugins`；注意市场安装后的插件会物化到 `~/.codebuddy/plugins/cache/...` 不可变缓存，改代码后需重新运行 `npm run setup`（或升 `version` 后 `plugin update`）才能同步到缓存，开发时优先用 `--plugin-dir`。

### 卸载

```sh
npm run uninstall                # 解除 Tern 插件链接、移除自定义 agent 与 shell 包装并恢复先前配置
node scripts/uninstall.mjs --codebuddy   # 额外卸载 CodeBuddy 侧的 tern@codebuddy-tern 插件
```

## 使用方式

### 1. 在 Tern 中原生使用 CodeBuddy（推荐，对标 Claude / omp）

安装并链接后，Tern 里立即获得：

| 入口 | 行为 |
| --- | --- |
| 命令面板 `New CodeBuddy Chat` | 新标签页打开 CodeBuddy 原生 ACP 聊天 |
| `CodeBuddy Chat in Split` | 在当前窗格右侧分屏打开原生聊天 |
| `Ask CodeBuddy…` / `Ask CodeBuddy in Split…` | 先弹出 Tern 输入框收集问题，再带 `--prompt` 打开聊天 |
| `Continue Last CodeBuddy Chat` | `tern acp codebuddy --continue` 继续最近会话 |
| `Resume CodeBuddy Session…` | `tern acp codebuddy --sessions` 打开 Tern 原生会话选择器（走我们的 `session/list`） |
| `CodeBuddy Terminal UI (TUI)` | `tern plain codebuddy` 打开经典终端 TUI（同时享受 OSC 7501 状态桥） |
| Shell 命令 | `tern acp codebuddy [--prompt "…"] [--model hy4flash-free] [--effort high] [--resume <id>]` |

Tern 侧可直接在 Settings › Agents › Default 选择自定义 agent `CodeBuddy`，这样 `⇧⌘A`（New agent block）、Workplane 和 Send selection to agent 默认就跑 CodeBuddy。

### 2. CodeBuddy 插件能力（终端 TUI 或 Agent 内使用）

- **Slash 命令**：`/tern:split <命令>`、`/tern:open <文件:行号>`、`/tern:show <内容>`、`/tern:agents`。
- **Skill**：`tern`（模型在涉及 Tern 分屏、原生块、TSP 视图时自动参考）。
- **MCP 工具**（插件名为 `tern`、服务名为 `tern` 时工具名形如 `mcp__plugin_tern_tern__*`）：
  `context`、`open_files`、`split`、`new_tab`、`run_command`、`send_input`、`capture`、`wait`、`focus`、`close`、`rename`、`list_agents`、`wait_agent`、`show`。
- **Mod 原生状态桥（OSC 7501 Program Status）**：当 CodeBuddy **终端 TUI 以交互模式运行在 Tern 终端窗格内**时：
  - `session.start` → `idle`，`turn.start` → `working`（附提示词摘要），权限请求期间 → `blocked`（`kind=permission`），权限结束后恢复 `working`，回合结束 → `done` / `error`，中断 → `idle`。
  - 序列写到 `/dev/tty`（不经过 stdout，绝不污染 ACP 或非交互输出）；`TERM_PROGRAM` 非 `tern` 或非交互终端时完全不激活。Tern 借此显示标签状态、进度条、收件箱提醒，并在忙碌时阻止误关窗格。
  - 自动把 `EDITOR` / `VISUAL` / `GIT_EDITOR` 设为插件的 `bin/cb-tern-editor`（`tern open --wait`），git commit / 外部编辑器直接进 Tern 原生文件块。
  - 可在 CodeBuddy `pluginConfigs` / `userConfig` 关闭：`statusReports: false` 或 `nativeEditor: false`。

## 测试与验证

```sh
cd codebuddy
npm run typecheck      # tsc --noEmit（严格模式）
npm run validate       # codebuddy plugin validate（plugin.json + marketplace.json）
npm test               # 一键跑全部 5 套自动化测试
```

`npm test` 包含：

1. `test:unit`：13 个 Node 单元测试（OSC 7501 编码与协议限制、base64、工具 Diff/终端/plan 映射、TSP 属性归一化与 `plain` 回退、stream-json 双向控制协议假子进程测试）。
2. `test:mod`：用官方 `codebuddy plugin test` 在隔离临时目录运行 4 个 Mod 测试（验证沙箱兼容、Tern 内外分支、`idle → working → blocked → working → done` 状态序列、`aborted/error` 分支、`userConfig` 开关）。
3. `test:mcp`：通过 stdio JSON-RPC 对打包后的 MCP 服务做真实握手、`tools/list`（校验 14 个工具）和 `context` 调用。
4. `test:tern`：启动隔离无头 `tern serve` 加载 `tern-plugin`，断言调色板 7 个命令齐全，并执行 `plugin.codebuddy.chat` 动作验证其打开原生 CodeBuddy 聊天界面（绝不触碰用户已有窗口）。

此外已手动实测通过：
- 真实 `codebuddy` 默认模型 `hy4std` 在 Tern 原生聊天内完成 Write + Bash 工具调用、权限审批、Diff 展示并正确总结（截图见 `docs/screenshots/`）。
- 跨进程 `session/load` 恢复后模型准确回忆上一轮设定的暗号；`session/list` 返回真实本地会话。
- `surface-host` 在 Tern 窗格内用 TSP 原生绘制统计卡、徽章、Markdown、表格与 Diff。
- 真实 `codebuddy -p --plugin-dir` 调用 `mcp__plugin_tern_tern__context` 返回 `inTern: true`。

## 故障排查

- **找不到自定义 agent / `tern acp codebuddy` 报未知 agent**：重新运行 `npm run setup` 并确认 `~/Library/Application Support/Tern/settings.json`（或 `$TERN_CONFIG_DIR/settings.json`）`agents.custom` 里有 `id: "codebuddy"`。
- **CodeBuddy 模型报 `Authentication required`**：确认本机普通终端里 `codebuddy` 已登录；若是 Tern 远程/无头沙箱把 `HOME` 指向临时目录，需在能读取真实 `~/.codebuddy` 的环境里启动。
- **查看 ACP 调试日志**：给适配器进程设置环境变量 `CODEBUDDY_TERN_DEBUG=/tmp/cb-tern-acp.jsonl`，会逐行记录 `initialize`、`session/new`、`session/set_config_option`、`session/prompt` 和 CLI `result`（含本地路径和提示词文本，请注意隐私，用完即删）。
- **查看插件加载状态**：`tern plugin list` 应显示 `codebuddy ... 窗口 就绪`；`codebuddy plugin list` 应显示 `tern@codebuddy-tern` 为 `enabled`。
