# Tern Agent Plugins

> **English README: [`README.md`](./README.md)** · **English installation guide: [`docs/installation.md`](./docs/installation.md)**

让主流 Coding Agent 在 **[Tern](https://docs.stencil.so/tern/)** 里获得**原生 coding agent 体验**（对标 Tern 内置的 omp / Claude Code / Codex 聊天界面）的插件合集。

本仓库是一个 **monorepo**：每个 Coding Agent 一个顶层目录，目录内包含该 Agent 的扩展插件、Tern 伴侣插件（Tern 原生命令面板入口）以及一键安装/卸载脚本。

## 支持矩阵

| 子目录 | 目标 Agent | Tern 原生聊天 | Agent 插件能力 | Tern 伴侣插件 |
| --- | --- | --- | --- | --- |
| [`codebuddy/`](./codebuddy/) | CodeBuddy Code CLI | ACP 适配器 `dist/codebuddy-acp.mjs`（原生 Diff/终端/审批卡/模型选择/上下文环/会话恢复） | CodeBuddy 官方插件 `tern`（14 个 Tern MCP 工具 + OSC 7501 状态 Mod + Skill + 4 个斜杠命令） | `codebuddy/tern-plugin`（插件 id：`codebuddy`） |
| [`hermes/`](./hermes/) | Hermes Agent | Hermes 自带 `hermes acp` + Tern 原生 ACP 聊天（思考/工具卡、模型/思考强度/模式选择、上下文环、原生会话恢复） | Hermes 原生 TUI 自带 OSC 7501 状态上报（安装注册脚本与命令入口见 [`hermes/README.zh-CN.md`](./hermes/README.zh-CN.md)） | `hermes/tern-plugin`（插件 id：`hermes`） |

## 快速安装（完整说明见 [安装文档](./docs/installation.zh-CN.md)）

> 本仓库 GitHub 地址为 `forrestzhang/tern-agent-plugins`。如果你是 Fork 后部署，请把下面命令中的 `forrestzhang/tern-agent-plugins` 换成你自己的 `<owner>/<repo>`。

### 从 GitHub 直接安装（免克隆仓库）

```sh
# 下载统一安装脚本（或 clone 仓库后直接用本地脚本）
curl -fsSL https://raw.githubusercontent.com/forrestzhang/tern-agent-plugins/main/scripts/install.mjs -o /tmp/tern-install.mjs

# 安装 CodeBuddy（CodeBuddy 插件 + Tern 原生命令插件 + Tern 自定义 ACP Agent 注册）
node /tmp/tern-install.mjs codebuddy --from-github forrestzhang/tern-agent-plugins

# 安装 Hermes（Tern 原生命令插件 + Tern 自定义 ACP Agent 注册）
node /tmp/tern-install.mjs hermes --from-github forrestzhang/tern-agent-plugins
```

也可只用各宿主官方包管理器分步安装（比如只要 CodeBuddy 插件的 MCP 工具，不要 Tern 聊天侧）：

```sh
# 1) CodeBuddy 官方插件（MCP 工具、OSC 7501 状态上报、Skill、斜杠命令）
codebuddy plugin marketplace add forrestzhang/tern-agent-plugins
codebuddy plugin install tern@codebuddy-tern

# 2) 任意 Tern 伴侣插件（Tern 支持 github.com/OWNER/REPO/子目录 稀疏安装）
tern plugin install github.com/forrestzhang/tern-agent-plugins/codebuddy/tern-plugin
tern plugin install github.com/forrestzhang/tern-agent-plugins/hermes/tern-plugin
```

### 克隆仓库本地一键安装（开发者推荐）

```sh
git clone https://github.com/forrestzhang/tern-agent-plugins.git
cd <REPO>

node scripts/install.mjs codebuddy        # 可加 --shell-hook（在 Tern shell 里直接敲 codebuddy 也走原生聊天）
node scripts/install.mjs hermes
```

### 启动

- **Tern 命令面板（`⌘P`）**：搜索 `CodeBuddy` 或 `Hermes` → 选 `New … Chat`（或 `Chat in Split`、`Ask …`）。
- **Tern 终端**：`tern acp codebuddy` 或 `tern acp hermes`（可加 `--prompt "…"`、`--sessions`、`--continue`）。
- **默认 Agent / 快捷键（`⇧⌘A`、`Ctrl+Shift+A`）**：New agent block 执行窗口的 `agent_command`。Hermes 安装脚本会把它运行所在机器的 `agent_command` 设为 `tern acp hermes`（可加 `--no-default` 关闭）。在 `Settings › Agents › Default` 下拉框里自定义 agent 不会单独成行——选 `Custom command…` 并输入 `tern acp hermes`（CodeBuddy 同理填 `tern acp codebuddy`）。加载了 Hermes 插件的窗口中 `New Hermes Chat` 默认快捷键为 `ctrl+alt+h`。
- **远程窗口**（窗口在另一台电脑、pane 在本机）：Tern 从**窗口（客户端）机器**读取 `window.luau` 和 `agent_command`，从**主机**读取 `agents.custom`。因此需在客户端设置 `agent_command` 为 `tern acp hermes` 和/或在客户端安装 `hermes/tern-plugin`。详见 [`hermes/README.zh-CN.md`](./hermes/README.zh-CN.md#3-默认快捷键ctrlshifta--a与远程窗口)。

## 仓库结构

```text
tern-agent-plugins/
├── .codebuddy-plugin/
│   └── marketplace.json          # CodeBuddy 根级市场清单（plugins[].source 指向 ./codebuddy）
├── .github/workflows/ci.yml      # CI：一致性检查、各子插件测试与预构建产物新鲜度校验
├── codebuddy/                    # CodeBuddy 集成（独立 npm 包，构建、测试自包含）
│   ├── .codebuddy-plugin/        #   CodeBuddy plugin.json（name: "tern"）
│   ├── src/                      #   ACP 适配器、stream-json 客户端、工具映射、MCP 服务
│   ├── hooks/                    #   OSC 7501 状态桥 Mod
│   ├── dist/                     #   预构建产物（提交到 Git，GitHub 安装免构建）
│   ├── tern-plugin/              #   Tern 原生插件（plugin.toml + window.luau）
│   └── scripts/                  #   build / install / uninstall / 测试
├── hermes/                       # Hermes 集成（自包含子包）
│   ├── tern-plugin/              #   Tern 原生插件（plugin.toml + window.luau）
│   ├── scripts/                  #   install.mjs / uninstall.mjs
│   └── tests/                    #   安装逻辑单元测试
├── docs/
│   ├── installation.md           # 完整安装、升级、卸载与排错文档（CodeBuddy + Hermes）
│   └── monorepo.md               # 在 GitHub 上维护本 monorepo 的结构规范与发版流程
├── scripts/
│   ├── install.mjs               # 根级统一安装入口（本地模式 + --from-github 免克隆模式）
│   ├── uninstall.mjs             # 根级统一卸载入口
│   └── check.mjs                 # 仓库一致性自检
└── CONTRIBUTING.md               # 贡献与发版约定
```

## 维护文档

- 为什么用 monorepo 而不是每个 Agent 拆一个仓库、目录如何演进、如何提交预构建产物、如何发版、如何接入第 3 个 Agent：见 **[`docs/monorepo.zh-CN.md`](./docs/monorepo.zh-CN.md)**。

## License

[MIT](./LICENSE)
