# hermes-tern 开发计划（v0.2 原生 ACP 集成）

> **状态（2026-12-24）：v0.3.0 已发布并通过全部验证（详见 `README.zh-CN.md`）。**

## v0.3.0 增量修复（针对快捷键无法启动、斜杠命令不可用）

实测 Tern 1.0.2 + Hermes 1.0.8（含 macOS 客户端远程连接 Linux 主机）发现 v0.2 三个根因，本版本修复：

1. **快捷键入口**：
   - Tern `New agent block`（`Ctrl+Shift+A` / `⇧⌘A`）执行窗口的 `agent_command`（默认 `omp`），Settings › Agents › Default 下拉框只列内置 agent 与 `Custom command…`，不列自定义 id。安装器默认写 `agent_command = "tern acp hermes"`（`--no-default` 可关），卸载在未被别人改动时恢复原值。
   - `window.luau` 运行在**窗口机器**、按本机插件目录加载；只链接在远程主机上不会让远程客户端出现 `plugin.hermes.*` 命令或键位。`New Hermes Chat` 现带默认键位 `ctrl+alt+h`，`window.luau` 按 `session.host` 是否为本地主机区分：本地会话传 `env TERN_CONFIG_DIR=<窗口配置目录>`，远程会话在远程主机执行裸 `tern acp hermes`（不用客户端 `HOME` / `TERN_EXE`）。
2. **会话列表为空**（`/sessions`、`--sessions`、`--continue` 失效）：上游 `acp_adapter/catalog.py` 的 `session/list` 只查 `source='acp'` 行。新增随附 `tern-plugin/acp_bridge.py`（在 Hermes 自带 Python 运行时中继承 `GatewayACPAgent`），用只读 `SessionQuery` 汇总交互来源（tui/local/cli/acp/desktop/gui）、去重逻辑会话、支持 `cwd` 过滤与游标分页；`session/load` 沿用上游历史回放。`--from-github` 模式从已安装插件目录定位 `acp_bridge.py`。
3. **斜杠命令失效**：
   - Tern 客户端本地接管 13 个斜杠命令（`model`、`sessions`、`new`、`help`、`quit` 等）；`/session` 模糊匹配 `/sessions` 时第一次 Enter 只补全草稿，且 `/session` 在 Hermes 已废弃（`session`/`sessions` → `resume`），`/resume` 又被共享网关 `slash.exec` 拒绝。
   - Hermes `GatewayACPAgent._slash_command` 只认注册表内置命令，技能 `/slug` 会被当普通文本发给模型。桥接器覆写 `_run_slash`：内置命令交 `super()`；废弃名本地回提示；其余经网关 `command.dispatch` 分发技能/插件/quick/bundle（`skill`/`send` 展开后作为本轮 prompt 提交，`exec` 输出直接回显）；未知 `/词` 仍透传给模型。`_after_attach` 追加网关技能目录到 `available_commands_update`（剔除 Tern 内置名）。
   - 启动入口通过 `hermes --print-runtime-command` 取得官方运行时，bootstrap 之后才切 `HERMES_HOME` 到 profile 目录（避免 bootstrap 把 profile 目录当新 data root 重新装依赖），并在 `CustomAgent.env` 固定根 `HERMES_HOME`。

验证：15 项安装器单测、根 `remote-install` / `check.mjs` / 版本检查、43 项 `window.luau` 单测、`tern plugin test`、`node hermes/scripts/test.mjs` 全通过；另实测了 `/sessions` + `All folders` 列出真实历史会话、桥接 `session/load` 回放、`/version`、`17*23=391` 模型回合、`block agent` 打开原生 Hermes 聊天，以及技能 `command.dispatch` 展开与 `cwd` 过滤/去重（零模型额外开销）。

---

> 以下为 v0.2.0 历史计划与验证记录（部分非目标与已知限制已被上面 v0.3.0 更新取代）。

## 背景与方向修正

v0.1 通过 Tern Surface Protocol 自绘了一套聊天界面（`hermes tern`）。实测这不是用户期望的“Tern 原生界面”：Tern 对 coding agent 的原生界面由 **ACP chat runtime** 提供（与 omp / Claude Code / Codex / CodeBuddy 一致）。

关键发现：

- Hermes Agent 1.0.8 已内置完整 ACP 适配器：`hermes acp`（`acp_adapter/`：会话管理、工具/思考/回复事件桥、权限桥、Diff/terminal 工具映射、模型目录、usage、session list/load/resume/fork/close）。`hermes acp --check` 通过。
- Tern 1.0.2 支持自定义 ACP agent：`settings.json` 的 `agents.custom` + `tern acp <id>`，自带原生欢迎页、输入框、折叠、工具卡、权限卡、模型/模式/思考强度选择、上下文环、会话选择器。
- 因而 v0.2 做**干净切换**：删除 v0.1 的自绘 TSP 前端、Hermes Python 插件（`hermes tern`/viewer RPC/session env）及旧测试；改为薄而正确的 Tern 侧集成，界面本身由 Tern 原生渲染。

## 目标

1. 一条命令把 Hermes 注册为 Tern 自定义 ACP agent（`id=hermes`, `command=<hermes>`, `args=["acp"]`），带备份、状态记录、可逆卸载。
2. 提供 Tern 伴侣插件（`tern-plugin/`）：命令面板入口 `New Hermes Chat` / 分屏 / `Ask Hermes…` / `Continue` / `Resume Session…` / TUI。
3. 可选 shell hook：Tern 内嵌终端里裸 `hermes` 进入原生 ACP 聊天，其余参数原样透传。
4. 完整测试：安装器单元测试、Tern 插件场景测试（`tern plugin test`）、无头 Tern + 真实 Hermes ACP 的端到端测试（含会话历史回放）。
5. 文档与截图（原生欢迎、原生对话、会话选择器）。

## 非目标（v0.2）

- 不重写 ACP 适配器或聊天 UI；不维护与 Hermes 内部协议（`hermes-gateway-v1`）的重复客户端。
- 不默认劫持 `hermes` 命令（仅在 `--shell-hook` 时且仅在 Tern 内裸命令生效）。
- 不改 Hermes 的 provider/模型配置；不保存会话或凭据。
- 不追求 Windows 兼容（macOS 验证，Linux 预期可用，Windows 未验证）。

## 架构

```mermaid
flowchart LR
  U["用户"] --> P["Tern 命令面板 / tern acp hermes"]
  P --> T["Tern 原生 ACP 聊天运行时"]
  T -->|"stdio ACP (JSON-RPC)"| H["hermes acp"]
  H -->|"Hermes 配置/凭据/技能/工具"| M["Hermes 模型与工具"]
  T --> UI["原生界面：欢迎/输入/思考折叠/工具卡/权限卡/模型选择/上下文环/会话选择器"]
  I["scripts/install.mjs"] --> S["Tern settings.json: agents.custom"]
  I --> L["tern plugin link tern-plugin"]
  L --> C["window.luau 命令"]
  C --> P
```

### 目录

```text
hermes/
  PLAN.md                   本计划与验证记录
  README.md                 安装、使用、测试、故障排查
  package.json              setup / uninstall / test 脚本
  tern-plugin/
    plugin.toml             Tern 插件清单（id=hermes, window=window.luau）
    window.luau             7 个命令：新标签/分屏/提问/继续/会话选择/TUI
    tests/commands.txt      tern plugin test 场景
  scripts/
    lib.mjs                 设置读写/备份、agent 注册/移除、路径解析、shell hook、ACP 检查
    install.mjs             注册 agent + 链接插件 + 可选 shell hook
    uninstall.mjs           精准移除并恢复
    test.mjs                单元测试 + 插件场景 + 真实原生 E2E
  tests/install.test.mjs    安装器 12 项单元测试
  docs/images/              native-welcome / native-reply / native-continue / native-sessions
```

### 关键设计决策

1. **用 Hermes 自带 `acp_adapter`，不写前端**：Hermes 的 ACP 已经覆盖工具、思考、Diff/terminal、权限、usage、session 生命周期；本插件只做 Tern 注册与入口，避免重复实现和协议漂移。
2. **安装可逆**：写 `settings.json` 前备份为 `.hermes-tern.bak`，状态存 `hermes-tern-install.json`（记录安装前的 `hermes` 自定义 agent 与 shell 文件）；卸载只移除自己的条目，不影响 CodeBuddy 等其他 agent。
3. **`window.luau` 传递真实 `HOME`**：无头 Tern 测试的 pane shell 使用临时 `HOME`，窗口 VM 的 `HOME` 才是真实用户目录；命令前缀 `HOME=<real>` 让 `tern acp hermes` 在真实窗口与无头测试中都能读到已注册的 agent，而正常窗口下等同于无操作。
4. **命令入口与用户默认 agent 解耦**：不擅自修改 `agents.default`；文档说明可在 Settings › Agents › Default 选 Hermes。
5. **测试分层**：纯函数单元测试（毫秒级）→ 插件包场景测试（无头 Tern，校验插件加载、Lua 执行、原生聊天出现）→ 真实端到端（真实模型一轮对话 + `--continue` 历史回放 + 截图）。

## 里程碑与完成情况

| 阶段 | 内容 | 状态 |
| --- | --- | --- |
| M0 调研 | 对比 hermes-tern / hermes-for-tern；发现 Hermes 内置 ACP 与 Tern `agents.custom` | ✅ |
| M1 安装器 | 路径解析、ACP 检查、settings 注册/备份/状态、卸载、shell hook | ✅ |
| M2 Tern 伴侣插件 | `plugin.toml` + `window.luau` 7 个命令；真实 Tern 中打开原生聊天 | ✅ |
| M3 测试 | 12 项单元测试；`tern plugin test` 场景；真实 E2E（聊天 + `--continue`） | ✅ |
| M4 文档与截图 | README、PLAN、4 张原生截图 | ✅ |

## 验证记录（最后一次修改后）

| 检查 | 结果 |
| --- | --- |
| `hermes acp --check` | `Hermes ACP check OK`（Hermes 1.0.8） |
| `node --test tests/install.test.mjs` | 12 tests pass（agent 注册/移除、可执行解析、配置目录、settings 读写备份、shell hook 幂等/移除、ACP 检查） |
| `tern plugin test tern-plugin` | 通过；浅色/深色场景均执行 `plugin.hermes.chat` 并等到原生聊天出现 `Hermes`（918 elements） |
| `node scripts/test.mjs` | 通过：原生欢迎 → 发送 `What is 17*23?` → tab busy=false 且出现 `391`（思考/Bash 工具可见）→ `--continue` 新窗口回放历史 `391`；耗时约 13s |
| 手动 `tern acp hermes --sessions` | 打开 Tern 原生会话选择器，列出 Hermes 会话（截图 `native-sessions.png`） |
| 手动 `tern acp hermes --prompt "…"` | 打开并自动发送首条消息，正常回复（`Calculate 2+2` → `4`） |
| 安装器脚本 | `node scripts/install.mjs` 注册 `hermes`、链接插件（`tern plugin list` 显示 `hermes 0.2.0 … 就绪`）；`node scripts/uninstall.mjs` 恢复设置并取消链接（单元测试 + 手动验证） |
| 设置清理验证 | 卸载后 `settings.json` 保留 `codebuddy`，`hermes` 条目移除；保留 `settings.json.hermes-tern.bak` |

## 风险与后续

- **版本漂移**：Tern 原生 ACP UI 与 Hermes `acp_adapter` 都由上游演进；升级后重跑 `node scripts/test.mjs`。
- **权限卡 E2E**：当前本机 Hermes 审批策略未触发危险命令审批，故自动测试未覆盖原生权限卡；Hermes ACP 已实现权限桥，开启审批策略后可人工验证并补充场景。
- **跨平台**：`window.luau` 使用 POSIX 引号与 `HOME=` 前缀；如需 Windows 支持，改为按平台生成命令。
- **会话环境变量**：v0.1 的 `TERN_*` 注入依赖自绘前端；v0.2 中 Hermes ACP 的终端工具使用 agent 进程环境，如需 pane 级 `TERN_PANE` 注入可后续在 Hermes 插件/ACP 侧补一小段，不影响原生界面本身。
- **可选增强**：命令面板增加 `Hermes Chat in New Window`；`--model`/`--effort` 参数的预设命令；将本插件提交到 Tern 插件目录或 Hermes 插件目录。
