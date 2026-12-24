# 安装文档（CodeBuddy / Hermes）

> **English version: [`installation.md`](./installation.md)**

本文说明如何把 **CodeBuddy 插件** 和 **Hermes 插件** 安装到本机的 Tern 与对应 Agent 中，以及如何启动、升级、卸载和排查问题。

## 0. 前置条件与路径占位符

通用依赖：

1. **Tern** 已安装，命令行 `tern` 可用（macOS App 内自带 `/Applications/Tern.app/Contents/MacOS/tern`；安装脚本在 GUI 稀疏 PATH 下会自动回退找到它）。安装文档：https://docs.stencil.so/tern/
2. **`git`** 可用（Tern 和 CodeBuddy 从 GitHub 安装插件都用浅克隆）。
3. **Node.js ≥ 20**（本仓库已在 Node 24 验证；仅跑安装脚本时不需要 `npm install`）。
4. 下文命令里的 GitHub 坐标直接使用本仓库实际的 **`forrestzhang/tern-agent-plugins`**，复制即可执行。如果你是 Fork 后部署，把命令中的 `forrestzhang/tern-agent-plugins` 替换为你自己的 `<owner>/<repo>`；尚未推送 GitHub 时直接用「方式一：克隆仓库本地安装」即可，效果完全一致。

两种入口的区别（理解这一点对选择安装方式很有帮助）：

| 组成部分 | 装在哪里 | 单独装它能得到什么 |
| --- | --- | --- |
| **Agent 插件本体**（如 CodeBuddy 的 `tern` 插件） | Agent 自己的插件目录（如 `~/.codebuddy/plugins/...`） | 给 Agent 增加工具（MCP）、状态上报（OSC 7501 Mod）、Skill 和斜杠命令；**不会**自动往 Tern 的 `settings.json` 写配置 |
| **Tern 伴侣插件**（`<agent>/tern-plugin/`） | Tern 插件目录（`tern plugin dir` 指向的位置） | 给 Tern 命令面板增加 `New CodeBuddy Chat`、`Chat in Split`、`Ask …` 等 7 个原生命令 |
| **Tern 自定义 Agent 条目**（`agents.custom`） | Tern 的 `settings.json`（`tern acp codebuddy` / `tern acp hermes` 依赖它） | 让 Tern 的 ACP 聊天运行时知道怎么拉起 `codebuddy` 或 `hermes acp`，并出现在 `Settings › Agents › Default` 里 |

Tern 内置的 ACP Agent 只有 `omp` / `claude` / `codex` / `copilot` / `agy` / `vibe`；`codebuddy` 和 `hermes` 都需要注册自定义 Agent 条目后，`tern acp <id>` 才能识别。本仓库的一键脚本会同时完成这三件事。

---

## 1. 安装 CodeBuddy 插件

需要已安装 `codebuddy` CLI 并已完成本机登录（终端执行 `codebuddy` 能正常对话）。

### 方式一：克隆仓库本地一键安装（推荐，完整体验）

```sh
git clone https://github.com/forrestzhang/tern-agent-plugins.git
cd <REPO>

# 一条命令装齐三部分：CodeBuddy 官方插件 + Tern 伴侣插件 + Tern 自定义 Agent 注册
node scripts/install.mjs codebuddy
# 或直接运行子目录脚本（完全等价）：
# node codebuddy/scripts/install.mjs
```

可选参数：

- `--shell-hook`：在 `~/.zshrc` / `~/.bashrc` 写入带标记的 `codebuddy` shell 包装函数（仅当终端在 Tern 内、且无 `-p`/`--help`/`--version` 等非交互参数时才打开原生聊天）。开启后直接在 Tern 终端敲 `codebuddy` 也会进 Tern 原生聊天。
- `--scope user` / `--scope project`：CodeBuddy 插件安装作用域（默认 `user`）。
- `--skip-codebuddy`：只配置 Tern 侧，不改 CodeBuddy 的插件安装。
- `--skip-build`：不重新构建，直接用仓库里已提交的 `codebuddy/dist/`。

> **免构建说明**：`codebuddy/dist/` 已提交进仓库，且 `install.mjs` 在检测到没有 `node_modules` 但有完整 `dist/` 时会自动跳过构建。只有修改了 `codebuddy/src/` 源码的开发者才需要 `cd codebuddy && npm install && npm run build` 重新打包。
>
> **保留克隆目录**：本地模式注册的适配器路径指向 `<clone>/codebuddy/dist/codebuddy-acp.mjs` 并链接 `<clone>/codebuddy/tern-plugin`，所以请把这个目录放在固定位置，不要放在临时下载文件夹里删掉。

### 方式二：免克隆，直接从 GitHub 安装

#### 2A. 完整安装（推荐，用统一脚本的 `--from-github` 模式）

```sh
# 先获取根目录安装脚本（只有一个自包含 .mjs 文件，无外部依赖）
curl -fsSL https://raw.githubusercontent.com/forrestzhang/tern-agent-plugins/main/scripts/install.mjs -o /tmp/tern-install.mjs

node /tmp/tern-install.mjs codebuddy --from-github forrestzhang/tern-agent-plugins
```

这一条命令会自动：

1. `codebuddy plugin marketplace add forrestzhang/tern-agent-plugins` 并 `codebuddy plugin install tern@codebuddy-tern`（仓库根目录 `.codebuddy-plugin/marketplace.json` 指向 `./codebuddy` 子目录）。
2. `tern plugin install github.com/forrestzhang/tern-agent-plugins/codebuddy/tern-plugin --force`（把 Tern 伴侣插件**复制安装**进 Tern 插件目录，不依赖本地克隆目录）。
3. 在 CodeBuddy 插件缓存里找到已提交的 `dist/codebuddy-acp.mjs` 绝对路径，注册 Tern `agents.custom` 的 `codebuddy` 条目。
4. 可选加 `--shell-hook` 写入 shell 包装。

#### 2B. 只用官方 CLI 手动分步装

只想要 **CodeBuddy 插件能力**（在任意 CodeBuddy 会话里使用 `/tern:split`、`/tern:open`、`/tern:show`、`/tern:agents` 和 `mcp__plugin_tern_tern__*` 工具）：

```sh
codebuddy plugin marketplace add forrestzhang/tern-agent-plugins
codebuddy plugin install tern@codebuddy-tern
# 已打开的 CodeBuddy 会话里执行：/reload-plugins（新开会话会自动加载）
```

还想要 **Tern 原生命令面板入口**，再执行：

```sh
tern plugin install github.com/forrestzhang/tern-agent-plugins/codebuddy/tern-plugin
```

此时如果也想用 `tern acp codebuddy` 或设置默认 Agent，需要让 `settings.json` 里存在指向适配器的 `agents.custom` 条目——最省事的做法是直接运行上面的 `install.mjs --from-github`（它会补齐这一步），或者在 Tern `Settings › Agents › Custom agents` 里添加：

- `id`: `codebuddy`，`name`: `CodeBuddy`
- `command`: `node` 的绝对路径（`which node` 的输出）
- `args`: 指向插件缓存里的适配器路径，可在安装后运行以下命令查看准确路径：

  ```sh
  ls ~/.codebuddy/plugins/cache/codebuddy-tern/tern/*/dist/codebuddy-acp.mjs
  ```

### 安装后验证与启动

```sh
tern plugin list          # 应包含 codebuddy 0.1.2，状态“就绪”
codebuddy plugin list     # 应包含 tern@codebuddy-tern，Status: enabled
```

启动方式（三选一）：

1. Tern 命令面板 `⌘P` → 输入 `CodeBuddy` → `New CodeBuddy Chat`。
2. Tern 终端里运行 `tern acp codebuddy`（或 `tern acp codebuddy --prompt "帮我跑通测试"`）。
3. 打开 `Settings › Agents › Default` 选 `CodeBuddy`，然后按 `⇧⌘A`（New agent block）随时拉起。

### 升级与卸载

- **升级**（`--from-github` 安装）：
  ```sh
  codebuddy plugin marketplace update codebuddy-tern
  codebuddy plugin update tern@codebuddy-tern
  tern plugin install github.com/forrestzhang/tern-agent-plugins/codebuddy/tern-plugin --force
  ```
  更推荐直接重新下载并运行最新 `install.mjs`：`node scripts/install.mjs codebuddy --from-github forrestzhang/tern-agent-plugins`，它会刷新市场与 Tern 插件（`--force`），并把 `settings.json` 指向最新的非孤儿缓存适配器路径；若 `marketplace add` / `update` 或 `plugin install`（含回退 `update`）失败会直接报错退出、不改 `settings.json`，不会悄悄沿用旧缓存。
  - **注意版本号规则**：CodeBuddy 插件缓存按 `version` 不可变存放。只有 `version` 递增时，缓存里的 `codebuddy-acp.mjs` / `mcp-server.mjs` / `hooks/` 等才会真正刷新；只推代码不升版本号时，重跑脚本（或手动 `codebuddy plugin update`）只会更新 Tern 伴侣插件的 `window.luau`，**不会**更新 CodeBuddy 缓存里的适配器和 MCP/Mod 代码。本地克隆安装则无此限制（`settings.json` 直接指向工作区 `codebuddy/dist/codebuddy-acp.mjs`）。
- **卸载**：
  - 本地克隆安装：`node scripts/uninstall.mjs codebuddy --codebuddy`（`--codebuddy` 表示同时卸载 CodeBuddy 侧的 `tern@codebuddy-tern` 插件，不加则只清理 Tern 侧）。
  - `--from-github` 安装：
    ```sh
    node scripts/uninstall.mjs codebuddy --remote --codebuddy
    # 若手头只有 /tmp/tern-install.mjs，用仓库内脚本或手动：
    # tern plugin remove codebuddy
    # codebuddy plugin uninstall tern@codebuddy-tern
    ```

---

## 2. 安装 Hermes 插件

Hermes 目录（`hermes/`）提供随附 ACP 桥接器（`tern-plugin/acp_bridge.py`）、Tern 伴侣插件与一键安装脚本，让 Hermes 的网关 ACP 服务在 Tern 原生聊天界面运行，并补齐跨来源会话列表与技能斜杠命令分发。

### 前置条件：启用 Hermes 的 ACP 支持

Hermes 的 ACP 适配器依赖 ACP Python extra。先运行检查：

```sh
hermes acp --check
```

若提示 ACP extra 未安装，按官方安装提示执行（Hermes 自带虚拟环境内同步 `acp` 依赖）：

```sh
cd ~/.hermes/hermes-agent && python -c "import pm; pm.sync_venv(['acp'], explicit=True)"
```

然后再次运行 `hermes acp --check` 确认通过。

### 方式一：克隆仓库本地一键安装（推荐）

```sh
git clone https://github.com/forrestzhang/tern-agent-plugins.git
cd <REPO>

node scripts/install.mjs hermes
# 等价于：node hermes/scripts/install.mjs
```

这个脚本（与 Hermes 子目录自带的脚本完全兼容）会：

1. 检查 `hermes acp --check`（可用 `--skip-check` 跳过，同时跳过桥接器预检）。
2. 在 `agents.custom` 注册 `hermes`，用 `hermes --print-runtime-command` 解析出的 Hermes 自带 Python 运行 `tern-plugin/acp_bridge.py`（`env` 固定根 `HERMES_HOME`，运行前按 `active_profile` 解析活动 profile）。运行时桥接不可用时告警并回退为 `<hermes> acp`。原配置备份为 `settings.json.hermes-tern.bak`，原值记入 `hermes-tern-install.json`。
3. 默认把顶层 `agent_command` 设为 `tern acp hermes`（可用 `--no-default` 关闭），使 `Ctrl+Shift+A` / `⇧⌘A` 新建 agent block 直接打开 Hermes 原生聊天。
4. 执行 `tern plugin link <本目录>/hermes/tern-plugin` 链接 Tern 伴侣插件（插件 id 为 `hermes`，版本 `0.3.0`）。
5. 可选 `--shell-hook`：在 Tern shell 中直接敲 `hermes` 打开原生 ACP 聊天，敲 `hermes chat` 等子命令不拦截，`HERMES_TERN_TUI=1` 可临时绕过。

### 方式二：免克隆，从 GitHub 安装

用统一根脚本的 `--from-github` 模式（无需克隆仓库）：

```sh
curl -fsSL https://raw.githubusercontent.com/forrestzhang/tern-agent-plugins/main/scripts/install.mjs -o /tmp/tern-install.mjs
node /tmp/tern-install.mjs hermes --from-github forrestzhang/tern-agent-plugins
```

它会：

1. 执行 `tern plugin install github.com/forrestzhang/tern-agent-plugins/hermes/tern-plugin --force`（复制安装 Tern 伴侣插件到 Tern 插件目录，包含 `acp_bridge.py`）。
2. 检查 `hermes acp --check` 并注册 Tern 自定义 Agent `hermes`：指向已安装插件副本中的 `acp_bridge.py`（若桥接不可用或 `--skip-plugin-install` 未装副本，回退为 `<hermes> acp`）。默认同时设置 `agent_command` 为 `tern acp hermes`（`--no-default` 关闭）。支持参数 `--shell-hook`、`--no-default`、`--skip-check`、`--hermes <path>`、`--skip-plugin-install`。

也可以完全只用 Tern 自带 CLI 安装伴侣插件部分：

```sh
tern plugin install github.com/forrestzhang/tern-agent-plugins/hermes/tern-plugin
```

> 注意：单独执行 `tern plugin install` 后，窗口命令面板里会出现 Hermes 命令，但它们内部调用的是 `tern acp hermes`，仍需要**窗口对应主机**的 `settings.json` 中有 `id = "hermes"` 的自定义 Agent 条目。补齐该条目的最简单办法就是运行上面的 `install.mjs hermes --from-github ...`（手动添加裸 `command=<hermes>`、`args=["acp"]` 也能开聊天，但没有桥接器的跨来源会话列表与技能分发能力）。
>
> **远程窗口（窗口在一台电脑、pane 在另一台电脑）**：Tern 从**窗口（客户端）机器**加载 `window.luau` 与 `agent_command`，`agents.custom` 则由在 pane 主机上运行的 `tern acp` 读取。只在远程 Linux 主机链接插件，不会让 Mac 客户端出现 `New Hermes Chat` 或 `ctrl+alt+h`。在客户端上：把 `agent_command` 设为 `tern acp hermes`（`Settings › Agents › Default` → `Custom command…`），和/或在客户端本地 `tern plugin install` 安装该伴侣插件。插件在远程会话里会在远程主机执行裸 `tern acp hermes`（不继承客户端 HOME 或 `Tern.app` 路径）。

### 安装后验证与启动

```sh
tern plugin list          # 应包含 hermes 0.3.0，状态“就绪”
```

- 命令面板 `⌘P` → 搜索 `Hermes`，可选 `New Hermes Chat`（默认快捷键 `ctrl+alt+h`，可在 Settings › Keyboard 改绑）、`Hermes Chat in Split`、`Ask Hermes…`、`Ask Hermes in Split…`、`Continue Last Hermes Chat`、`Resume Hermes Session…`、`Hermes Terminal UI (TUI)` 共 7 个原生命令。
- Tern 终端里运行 `tern acp hermes`（可带 `--prompt "…"`、`--sessions`、`--continue`）。
- `⇧⌘A` / `Ctrl+Shift+A` 新建 agent block：由窗口的 `agent_command` 决定，安装脚本已设为 `tern acp hermes`。手工在 GUI 改时，`Settings › Agents › Default` 下拉框选 `Custom command…` 填 `tern acp hermes`（自定义 agent id 不会直接出现在下拉框里；也不要填裸 `hermes` 或 `hermes acp`）。
- 斜杠命令：Tern 客户端本地接管 `/model`、`/sessions`、`/new`、`/help`、`/quit` 等 13 个命令。`/session` 会模糊匹配到 `/sessions`（第一次 Enter 只补全文本，再按一次 Enter 或点击条目执行）。选择器默认只看当前目录会话，点 **`All folders`** 可列出全部目录的历史会话。`/tools`、`/status`、`/version` 等 Hermes 命令以及网关里可用的技能斜杠命令由桥接器支持。完整对照表见 `hermes/README.zh-CN.md`。

### 升级与卸载

- **升级**：重新执行 `install.mjs`（本地模式会自动重链最新仓库内容；`--from-github` 模式会 `--force` 重新拉取 GitHub 最新副本）。脚本更新本身有改动时，先重新拉取最新 `scripts/install.mjs` 再运行。
- **卸载**：
  - 本地安装：`node scripts/uninstall.mjs hermes`（等价于 `node hermes/scripts/uninstall.mjs`），会精确恢复安装前的自定义 Agent 配置、解除链接并清理 shell 钩子。
  - `--from-github` 安装：在克隆目录内运行 `node scripts/uninstall.mjs hermes --remote`，或手动执行：
    ```sh
    tern plugin remove hermes
    ```
    并在 Tern `Settings › Agents › Custom agents` 删除 `hermes` 条目（若安装前已有同名配置，从 `settings.json.hermes-tern.bak` 恢复）。

---

## 3. 通用排错与恢复

1. **`tern acp codebuddy` / `tern acp hermes` 提示未知 agent**
   检查 Tern `settings.json` 的 `agents.custom` 数组是否包含对应 `id`（用 `cat "$(dirname "$(tern plugin dir)")/settings.json"` 查看；macOS 默认路径为 `~/Library/Application Support/Tern/settings.json`）。
2. **恢复误改的 Tern 设置**
   安装脚本每次写 `settings.json` 前都会备份：CodeBuddy 对应 `settings.json.codebuddy-tern.bak`，Hermes 对应 `settings.json.hermes-tern.bak`。Tern 关闭时把对应 `.bak` 拷回 `settings.json` 即可完全回滚。
   安装/卸载脚本在写入 `settings.json` 后会自动调用 Tern 的 `Reload settings`（`tern ctl plugins run reload_config`），让运行中的 Tern 立即加载新的 `agents.custom`，避免之后在 `Settings › …` 界面改任何偏好时用旧内存配置覆盖掉 `custom` 条目。若你**手工**编辑了 `settings.json` 且 Tern 正在运行，请先在命令面板运行一次 **Reload settings**，再去设置界面操作。
   思考强度（Reasoning/thinking）：CodeBuddy 原生 ACP 聊天支持通过输入框旁的思考强度图标（点击循环）或 `⇧Tab` 切换；适配器以标准 `thought_level` 配置项（选项按当前模型 `supportedEfforts` 过滤）经 `set_config` 的 `thoughtLevel` 按会话下发给 CodeBuddy CLI，不会写入全局配置。切换模型时若原强度不被新模型支持，会自动重置为该模型的默认强度。
3. **CodeBuddy 插件已装但 MCP 工具没出现**
   在 CodeBuddy 会话内执行 `/reload-plugins` 或重启会话；`codebuddy plugin list` 确认 `tern@codebuddy-tern` 为 `enabled`；确认缓存目录下 `dist/mcp-server.mjs` 存在。
4. **`hermes acp --check` 失败导致 Hermes 安装中止**
   按输出提示同步 Hermes 的 ACP extra 后重试；如果只是想临时跳过检查（例如离线环境），给脚本加 `--skip-check`（本地与 `--from-github` 模式均支持）。详见 `hermes/README.zh-CN.md`。
5. **`--from-github` 卡在 git clone 或 120 秒超时**
   `tern plugin install` 与 `codebuddy plugin marketplace add` 都通过 **HTTPS**（`https://github.com/...`）克隆 GitHub，不走 SSH。若网络环境直连 `github.com:443` 需要走本地 HTTP 代理，请先设置代理环境变量再运行（`export HTTPS_PROXY=http://127.0.0.1:10808 HTTP_PROXY=http://127.0.0.1:10808`），或在 git 中为 GitHub 配置代理：`git config --global http.https://github.com.proxy http://127.0.0.1:10808`。
6. **远程安装报 `Command failed: ... codebuddy plugin ...` 或提示 `marketplace` 已存在异常**
   新版远程安装器在 `codebuddy` 市场/插件拉取失败时会直接中止且不写 `settings.json`。先运行 `codebuddy plugin marketplace list` 检查是否已有 `codebuddy-tern` 市场指向了其他旧本地路径；若有，用 `codebuddy plugin marketplace remove codebuddy-tern` 移除后再重跑 `--from-github`。
