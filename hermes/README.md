# Hermes × Tern 原生集成

让 Hermes Agent 像 omp / Claude Code / Codex 一样，以 **Tern 原生 ACP 聊天界面**运行：原生欢迎页与输入框、流式 Markdown、思考折叠、工具卡片、模型/模式/思考强度选择、上下文用量环、原生会话恢复与历史回放。

核心思路：Hermes 1.x 已内置完整 ACP 适配器（`hermes acp`），Tern 1.x 原生支持自定义 ACP agent（`settings.json` 的 `agents.custom` + `tern acp <id>`）。本插件不重造聊天 UI，只提供 Tern 侧注册、命令面板入口、安装/卸载与自动化测试。

![原生欢迎界面](docs/images/native-welcome.png)

| 原生对话（思考折叠、工具卡、上下文环） | 原生会话选择器 |
| --- | --- |
| ![原生对话](docs/images/native-reply.png) | ![原生会话选择器](docs/images/native-sessions.png) |

## 前置条件

- **Tern** 1.0.2（已验证；macOS）
- **Hermes Agent** 1.0.8，且 ACP 依赖可用：`hermes acp --check` 输出 `Hermes ACP check OK`
  - 若缺少 ACP extra：
    ```sh
    cd ~/.hermes/hermes-agent && python -c "import pm; pm.sync_venv(['acp'], explicit=True)"
    ```
- **Node.js ≥ 20**（仅安装脚本与测试需要；运行时不依赖 Node 项目）

## 安装

在本目录执行：

```sh
node scripts/install.mjs               # 或 npm run setup
node scripts/install.mjs --shell-hook  # 可选：在 Tern shell 中直接输入 hermes 打开原生聊天
```

可选参数：

- `--hermes <path>`：指定 Hermes 启动器（默认 `HERMES_BIN`、`PATH`、`~/.local/bin/hermes`）
- `--shell-hook`：向 `~/.zshrc` / `~/.bashrc` 写入带标记的 `hermes()` 包装函数
- `--skip-check`：跳过 `hermes acp --check`
- `--skip-link`：不执行 `tern plugin link`

安装脚本会（幂等、可逆）：

1. 在 Tern 的 `settings.json` 注册自定义 ACP agent：
   ```json
   { "id": "hermes", "name": "Hermes", "command": "/Users/…/.local/bin/hermes", "args": ["acp"] }
   ```
   写入前备份为 `settings.json.hermes-tern.bak`，安装状态记录在 `hermes-tern-install.json`；不会动已有的 `codebuddy` 等其他 agent。
2. 执行 `tern plugin link tern-plugin` 链接伴侣插件（`tern plugin list` 应显示 `hermes 0.2.0 … 就绪`）。
3. 可选写入 shell 包装：仅在 `TERM_PROGRAM=tern`、无参数、且未设置 `HERMES_TERN_TUI=1` 时把 `hermes` 转成 `tern acp hermes`；其余参数原样传给真实 `hermes`。

## 使用

### 1. Tern 原生 ACP 聊天

在 Tern 的 pane / shell 中：

```sh
tern acp hermes
tern acp hermes --prompt "概括这个仓库"     # 打开并发送首条消息
tern acp hermes --continue                 # 继续最近会话（回放历史）
tern acp hermes --sessions                 # 打开 Tern 原生会话选择器
```

打开后就是 Tern 的原生 agent 界面：顶部欢迎/模型版本、原生输入框、模型与模式选择器、上下文环（如 `2% / 1M`）；对话中展示 `Worked for …` 折叠、思考、工具卡、最终回复。

### 2. 命令面板（Tern 伴侣插件）

| 命令 | 行为 |
| --- | --- |
| `New Hermes Chat` | 新标签页打开 `tern acp hermes` |
| `Hermes Chat in Split` | 在当前 pane 右侧分屏打开原生聊天 |
| `Ask Hermes…` | 弹出输入框收集问题，再带 `--prompt` 打开新标签页 |
| `Ask Hermes in Split…` | 同上，但在右侧分屏 |
| `Continue Last Hermes Chat` | `tern acp hermes --continue` |
| `Resume Hermes Session…` | `tern acp hermes --sessions` 打开 Tern 原生会话选择器（含搜索） |
| `Hermes Terminal UI (TUI)` | `tern plain hermes chat` 打开经典终端 TUI |

可在 Tern 的 **Settings › Agents › Default** 选择 `Hermes`，让 `⇧⌘A`（New agent block）/ Workplane / Send selection to agent 默认使用 Hermes。

### 3. 可选 shell hook

开启 `--shell-hook` 后，在 Tern 内嵌终端里直接输入 `hermes` 会打开原生 ACP 聊天；`hermes chat`、`hermes --help`、`hermes acp` 等仍走真实 CLI。临时绕过：`HERMES_TERN_TUI=1 hermes`。

## 原生能力来自哪里

| 能力 | 提供方 |
| --- | --- |
| 原生欢迎页、输入框、消息气泡、折叠、工具卡、权限卡、模型/思考强度/模式选择、上下文用量环、会话选择器 | Tern 原生 ACP 聊天运行时 |
| 会话生命周期、工具到 ACP 的映射（Bash/Diff/terminal/plan）、dangerous-command 审批桥、usage、session list/load/resume/fork/close、模型目录 | Hermes 内置 `acp_adapter`（`hermes acp`） |
| Tern 自定义 agent 注册、命令面板入口、安装/卸载、测试 | 本目录 |

终端 TUI 模式（`tern plain hermes chat`）下，Hermes 本身已发送 OSC 7501 状态（working / blocked / done / error），Tern 会显示标签状态与提醒。

## 测试

```sh
node scripts/test.mjs       # 等价于 npm test
```

`scripts/test.mjs` 依次运行：

1. **单元测试**（`tests/install.test.mjs`，12 项）：agent 注册/移除保留其他 agent、可执行文件解析、Tern 配置目录解析、settings 读写与备份、shell hook 幂等/移除、`hermes acp --check` 封装。
2. **Tern 伴侣插件场景测试**（`tern plugin test tern-plugin`）：加载插件包，执行 `plugin.hermes.chat`，等待原生聊天出现 `Hermes`，浅色/深色各出一张截图。
3. **真实端到端**（无头 Tern + 真实 Hermes ACP + 真实模型）：
   - `tern acp hermes` 打开原生界面（`ph-chat`），截图 `docs/images/native-welcome.png`
   - 发送 `What is 17*23? Reply with just the number.`，等待本轮结束（tab busy=false）且出现 `391`，确认思考/工具卡可见，截图 `docs/images/native-reply.png`
   - 新开无头窗口执行 `tern acp hermes --continue`，确认原生回放历史出现 `391`，截图 `docs/images/native-continue.png`

单独运行：

```sh
node --test tests/install.test.mjs
tern plugin test tern-plugin
node scripts/test.mjs
```

端到端测试需要：已运行 `node scripts/install.mjs`、本机 Tern、可用 Hermes provider（会发起一次真实模型请求）。

## 卸载

```sh
node scripts/uninstall.mjs   # 或 npm run uninstall
```

移除 `agents.custom` 中的 `hermes`（如安装前有同名自定义项则恢复）、`tern plugin unlink hermes`、清理 shell hook 与安装状态；保留 `settings.json.hermes-tern.bak` 备份。

## 已知限制

- 原生界面由 Tern 与 Hermes ACP 版本共同决定；已验证组合：Tern 1.0.2 + Hermes 1.0.8。
- 权限卡依赖 Hermes 的 dangerous-command 审批策略；当前测试环境的配置未触发审批，因此自动 E2E 未覆盖审批交互（Hermes ACP 已实现权限桥，Tern 会以原生权限卡展示）。
- `window.luau` 的命令使用 POSIX shell 引号与 `HOME=` 前缀（兼容 headless 测试与正常窗口）；macOS 已验证，Linux 预期可用，Windows 未验证。
- 插件不保存对话内容或遥测数据；会话存储、模型凭据全部沿用 Hermes 自身配置与状态。
