# Hermes × Tern 原生集成

> **English version: [`README.md`](./README.md)**

让 Hermes Agent 像 omp / Claude Code / Codex 一样，以 **Tern 原生 ACP 聊天界面**运行：原生欢迎页与输入框、流式 Markdown、思考折叠、工具卡片、模型/模式/思考强度选择、上下文用量环、原生会话恢复与历史回放。

核心思路：Hermes 1.x 自带网关版 ACP 服务（`GatewayACPAgent`），Tern 1.x 自己渲染原生 ACP 聊天界面。本插件不重造聊天 UI，而是让 Hermes 自己的 `GatewayACPAgent` 跑在随附的小型 **ACP 桥接器**（`tern-plugin/acp_bridge.py`）里，专门补齐 Tern 需要的会话列表与技能斜杠命令分发，并提供 Tern 侧注册、快捷键/命令面板入口、安装/卸载与自动化测试。

![原生欢迎界面](docs/images/native-welcome.png)

| 原生对话（思考折叠、工具卡、上下文环） | 原生会话选择器 |
| --- | --- |
| ![原生对话](docs/images/native-reply.png) | ![原生会话选择器](docs/images/native-sessions.png) |

## 前置条件

- **Tern** 1.0.2（已在 macOS 与 Linux 验证，包括 macOS 客户端窗口连接 Linux 远程主机的场景）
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
- `--no-default`：不修改 Tern 默认 `agent_command`（默认会设为 `tern acp hermes`）
- `--skip-check`：跳过 `hermes acp --check` 与桥接器预检
- `--skip-link`：不执行 `tern plugin link`

安装脚本会（幂等、可逆）：

1. 在 Tern `settings.json` 的 `agents.custom` 注册 `hermes`，使用 `hermes --print-runtime-command` 解析出的 Hermes 自带 Python 运行时来运行 `tern-plugin/acp_bridge.py`。`env` 中固定根 `HERMES_HOME` 供 bootstrap 复用已有运行时，桥接器在 bootstrap 之后、运行前按 `active_profile`（或 `-p <name>`）切换到活动 profile。若运行时桥接不可用，会告警并回退为 `{"command": "<hermes>", "args": ["acp"]}`（回退模式不具备跨来源会话列表与技能斜杠分发能力）。
2. 默认把顶层 `agent_command` 设为 `tern acp hermes`（可用 `--no-default` 关闭），让 **New agent block** 快捷键（`Ctrl+Shift+A` / `⇧⌘A`）直接打开 Hermes 原生 ACP 聊天，而不是默认的 `omp`。
3. 写入前备份为 `settings.json.hermes-tern.bak`，在 `hermes-tern-install.json` 记录原 `agents.custom` 条目、原 `agent_command` 与 shell 文件改动；不动 `codebuddy` 等其他 agent。
4. 执行 `tern plugin link tern-plugin`（`tern plugin list` 应显示 `hermes 0.3.0 … 就绪`）并尽力重载插件。若本机窗口已打开但未生效，在命令面板执行一次 **Reload settings**。
5. 可选 shell 包装：仅在 `TERM_PROGRAM=tern`、零参数且 `HERMES_TERN_TUI` 不为 `1` 时把裸 `hermes` 转为 `tern acp hermes`；其余参数原样传给真实 `hermes`。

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

`New Hermes Chat` 默认绑定快捷键 **`ctrl+alt+h`**（可在 Settings › Keyboard 中按 `plugin.hermes.chat` 重新绑定）。

### 3. 默认快捷键（`Ctrl+Shift+A` / `⇧⌘A`）与远程窗口

`New agent block` 通过 pane 所在主机的登录 shell 执行窗口设置 **`agent_command`**。Tern 1.0.2 的 **Settings › Agents › Default › Agent** 下拉框只列出已安装的内置 Agent 加 **`Custom command…`**，**不会**把 `agents.custom` 的 `id`（如 `hermes`）列进去：

- 安装脚本已在它运行的机器上把 `agent_command` 设为 `tern acp hermes`。手工在 GUI 设置时选 `Custom command…` 并输入 `tern acp hermes`。
- **不要**把 `agent_command` 设为裸 `hermes`（会在终端 pane 里开 TUI，而不是原生聊天）或 `hermes acp`（在终端 pane 里裸跑 ACP stdio 服务，没有界面接管）。必须是 `tern acp hermes`。

**如果你的窗口在另一台电脑上（例如 Mac 上的 Tern 通过远程连接这台 Linux 主机）：**

`window.luau`（面板命令与快捷键）和 `agent_command` 属于**窗口所在机器（客户端）**；`agents.custom` 与 `~/.bashrc` 属于 **pane 运行的主机**。

- 主机安装后立即在远程 pane 可用（执行 `source ~/.bashrc` 或新开 Tern 标签页）：输入 `tern acp hermes`（装了 `--shell-hook` 也可直接输入 `hermes`），原生聊天界面会渲染在你的客户端窗口里。
- 想让客户端上的 `⇧⌘A` / `Ctrl+Shift+A` 直接打开远程主机上的 Hermes：在**客户端**的 `Settings › Agents › Default` 选 `Custom command…` 输入 `tern acp hermes`（或在客户端 `settings.json` 写 `"agent_command": "tern acp hermes"`）。远程会话的 agent block 跑在该主机上，`tern acp hermes` 会在主机启动并在你的窗口里渲染原生聊天。
- 想在客户端获得命令面板命令和 `ctrl+alt+h` 快捷键：需要在**客户端机器**上安装伴侣插件（在客户端上执行 `tern plugin install …`，或把 `hermes/tern-plugin` 复制到客户端后 `tern plugin install <目录>`）。`window.luau` 会判断当前会话所在主机：远程会话在远程主机执行裸 `tern acp hermes`（用远程主机的 PATH 和 HOME）；本地会话用 `env TERN_CONFIG_DIR=<客户端配置目录>`（兼容无头测试的临时 HOME）。

### 4. 原生聊天里的斜杠命令

Tern 的原生 ACP 输入框有 **13 个斜杠命令由客户端本地处理**，不会发给 Hermes：`/agent`、`/model`、`/mode`、`/config`、`/sessions`、`/new`、`/rewind`、`/agents`、`/copy`、`/log`、`/help`、`/quit`、`/exit`。

| 输入 | 在 Tern 原生聊天中的行为 |
| --- | --- |
| `/model` | 打开 Tern 原生模型选择器（数据来自 Hermes 上报的模型列表 / `configOptions`） |
| `/sessions`（或命令面板 `Resume Hermes Session…`） | 打开 Tern 原生会话选择器，由桥接器 `session/list` + `session/load` 提供数据并回放历史 |
| `/session` | 模糊匹配到 `/sessions`：按第一次 Enter 只是把草稿补全为 `/sessions`，需再按一次 Enter（或点击条目 / 按 Tab）才执行。且 `/session` 在 Hermes 中本身是**已废弃别名**（改名为 `/resume`）；万一发到桥接器，桥接器会直接回复此提示而不发起模型对话 |
| 选择器初始为空（`No sessions in this folder`） | 选择器默认按当前 pane 目录过滤。点击 **`All folders`** 即可列出所有目录下的 Hermes 会话（每页最新 100 条） |
| `/quit`、`/exit` | 关闭当前原生聊天（Tern 客户端动作） |
| `/help` | Tern 自带的快捷键与命令帮助（Tern 原生） |
| Hermes 命令：`/tools`、`/context`、`/reset`、`/compress`、`/steer`、`/queue`、`/usage`、`/status`、`/version`、`/title`、`/undo`、`/retry` | 在 `/` 菜单中展示并交给 Hermes 执行（走网关或 ACP 内置路由） |
| **技能斜杠命令**（`/<skill-slug> <参数>`） | 来自活动 profile 网关技能目录的技能会出现在 `/` 菜单中（排除 Tern 内置同名命令）。执行时通过网关 `command.dispatch` 生成 Hermes 官方技能调用正文（含参数与叠加技能展开），再作为本轮 prompt 提交 |
| 未注册的 `/未知词` 或 `/tmp/...` 路径 | 按 Hermes ACP 规则作为普通文本发给模型 |

注意：Hermes 对跨目录重名（ambiguous）技能不会注册裸 `/` 命令，`/resume` 也会被共享网关 `slash.exec` 拒绝，`/session`、`/sessions` 在 Hermes 侧已废弃。因此在 Tern 中用 `/sessions` 浏览恢复会话，从 `/` 菜单选择未被 Tern 占用的技能 slug 执行技能。

### 5. 可选 shell hook

开启 `--shell-hook` 后，在 Tern 内嵌终端里直接输入 `hermes` 会打开原生 ACP 聊天；`hermes chat`、`hermes --help`、`hermes acp` 等仍走真实 CLI。临时绕过：`HERMES_TERN_TUI=1 hermes`。

## 原生能力来自哪里

| 能力 | 提供方 |
| --- | --- |
| 原生欢迎页、输入框、消息气泡、折叠、工具卡、权限卡、模型/思考强度/模式选择、上下文用量环、会话选择器 | Tern 原生 ACP 聊天运行时 |
| 会话生命周期、工具到 ACP 的映射（Bash/Diff/terminal/plan）、dangerous-command 审批桥、usage、模型目录、`session/load`/`resume` | Hermes `GatewayACPAgent`（上游 `hermes acp` 服务） |
| 跨来源 `session/list`（涵盖 TUI/CLI/local/ACP 会话并按逻辑会话去重）、通过网关 `command.dispatch` 分发技能斜杠命令、扩展 `availableCommands`、废弃命令提示 | 随附 `tern-plugin/acp_bridge.py`（在 Hermes 自己的 Python 运行时中继承 Hermes `GatewayACPAgent`） |
| Tern 自定义 agent 注册、`agent_command` 默认值、命令面板与快捷键、安装/卸载、测试 | 本目录 |

终端 TUI 模式（`tern plain hermes chat`）下，Hermes 本身已发送 OSC 7501 状态（working / blocked / done / error），Tern 会显示标签状态与提醒。

## 测试

```sh
node scripts/test.mjs       # 等价于 npm test
```

`scripts/test.mjs` 依次运行：

1. **单元测试**（`tests/install.test.mjs`，15 项）：agent 注册/移除保留其他 agent、桥接启动参数构造与回退（`buildBridgeCommand` / `resolveHermesAcpLaunch` 与根 `HERMES_HOME` 固定）、`agent_command` 默认设置与恢复、可执行文件解析、Tern 配置目录解析、settings 读写与备份、shell hook 幂等/移除、`hermes acp --check` 封装。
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

移除 `agents.custom` 中的 `hermes`（如安装前有同 id 自定义项则恢复）、当 `agent_command` 仍是安装脚本写入的值时恢复原 `agent_command`（用户后来手改过的值不动）、执行 `tern plugin unlink hermes`、清理 shell hook 与安装状态；保留 `settings.json.hermes-tern.bak` 备份。

## 已知限制

- 原生界面由 Tern 与 Hermes ACP 版本共同决定；已验证组合：Tern 1.0.2 + Hermes 1.0.8（macOS 与 Linux，含真实模型回复、`/version`、`/sessions` 与 `All folders`、`--continue` 历史回放）。
- 桥接脚本路径会写入 `agents.custom`（`runpy.run_path(...)` 指向 `tern-plugin/acp_bridge.py` 或已安装到 Tern 插件目录的副本）。请勿手动删除该目录；移动本地仓库或 Hermes 升级导致 Python 路径变化后，重跑 `scripts/install.mjs` 即可刷新。卸载脚本会清理该条目。
- 桥接器覆写了 Hermes `GatewayACPAgent` 的内部方法（`_run_slash`、`_after_attach`、`_home`），并使用公开 ACP 方法与网关 RPC（`command.dispatch`、`commands.catalog`）。升级 Hermes 后请重跑 `scripts/install.mjs` 和 `npm test`。
- 权限卡依赖 Hermes 的 dangerous-command 审批策略；当前测试环境的配置未触发审批，因此自动 E2E 未覆盖审批交互（Hermes ACP 已实现权限桥，Tern 会以原生权限卡展示）。
- 命令面板命令与 `ctrl+alt+h` 需要 `window.luau` 加载在**窗口所在机器**上；只装在远程主机时只有主机侧入口（`tern acp hermes`、客户端 `agent_command`、shell hook）可用。Linux 与 macOS 已验证，Windows 未验证。
- 插件不保存对话内容或遥测数据；会话存储、模型凭据全部沿用 Hermes 自身配置与状态。
