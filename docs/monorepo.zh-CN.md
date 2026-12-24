# 在 GitHub 上维护本仓库：目录结构、发版与扩展规范

> **English version: [`monorepo.md`](./monorepo.md)**

本文回答三个问题：
1. CodeBuddy、Hermes 以及以后的其它 Coding Agent 插件放在同一个 GitHub 仓库里时，目录应该怎么组织？
2. 仓库推上 GitHub 后，用户怎么靠各平台**官方包管理器**或**一键脚本**安装？
3. 日常开发、版本号、预构建产物、CI 和新增一个 Agent 插件应该怎么做？

## 1. 为什么选 Monorepo（单仓多包），而不是每个 Agent 拆一个仓库

我们专门核对过三个宿主（Tern、CodeBuddy、Hermes）官方的安装实现，它们**原生支持从同一个 GitHub 仓库的子目录安装**：

| 宿主 | 子目录安装机制 | 对本仓库的实际命令（`owner/repo` 换成真实值） |
| --- | --- | --- |
| **Tern** 伴侣插件 | `tern plugin install` 官方支持 `github.com/OWNER/REPO/PATH`，克隆时使用 partial + sparse checkout，只拉取 `PATH` 子目录和根目录文件 | `tern plugin install github.com/<OWNER>/<REPO>/codebuddy/tern-plugin` |
| **CodeBuddy** 插件 | `codebuddy plugin marketplace add <owner>/<repo>` 支持 GitHub `owner/repo` 简写并整仓浅克隆；根目录 `.codebuddy-plugin/marketplace.json` 里每个插件的 `source` 字段可以是相对子目录（如 `"./codebuddy"`） | `codebuddy plugin marketplace add <OWNER>/<REPO>` → `codebuddy plugin install tern@codebuddy-tern` |
| **Hermes** 插件 | `hermes plugins install` 官方源码支持 `owner/repo/subdir`、`owner/repo#subdir`、`https://github.com/OWNER/REPO/tree/REF/SUBDIR` 子目录安装 | `hermes plugins install <OWNER>/<REPO>/hermes`（当前 Hermes 方案走 ACP，主用 `hermes/scripts/install.mjs`） |

Monorepo 的好处：

- **复用 Tern 侧的公共经验与配置**：注册自定义 Agent、OSC 7501 状态上报、命令面板设计、截图风格都能互相参照；改一处公共约定时只提一个 PR。
- **一次 clone 就能并行开发和交叉联调**：CodeBuddy 和 Hermes 各自保持独立构建、独立测试、独立卸载，目录之间零耦合。
- **用户端无需 monorepo 感知**：纯官方包管理器按子目录稀疏/局部安装，用户不会被迫把别人的插件装进自己的 Agent。

> **不建议的做法**：把所有 Agent 的文件平铺到仓库根目录。那样根目录会出现多个 `plugin.json` / `plugin.yaml` / `plugin.toml` 争抢位置，而且任何按子目录安装的官方机制都会失效。

## 2. 顶层目录约定

采用 **`<agent>/` 平铺在仓库根目录**（即现在的 `codebuddy/`、`hermes/`），暂不额外套一层 `packages/`：

```text
<repo-root>/
├── .codebuddy-plugin/
│   └── marketplace.json          # 根级 CodeBuddy 市场：所有 CodeBuddy 插件都登记在这里
├── .github/workflows/ci.yml      # 按子目录拆 job 的 CI
├── codebuddy/                    # Agent 1（名字就是 kebab-case 小写：codebuddy、hermes、codex…）
├── hermes/                       # Agent 2
├── docs/
│   ├── installation.zh-CN.md     # 面向用户的安装文档
│   └── monorepo.md               # 本文（面向维护者）
├── scripts/
│   ├── install.mjs               # 统一安装入口（本地代理 + --from-github 远程模式）
│   ├── uninstall.mjs             # 统一卸载入口
│   └── check.mjs                 # 仓库一致性自检（CI 必跑）
├── README.md
├── CONTRIBUTING.md
└── LICENSE
```

为什么不加 `packages/` 这一层？

1. 现有 `codebuddy/`、`hermes/` 已经在根下，脚本内部都用 `import.meta.url` 定位自身 `..`，移动一层纯属噪音 diff。
2. GitHub URL 更短：`github.com/OWNER/REPO/codebuddy/tern-plugin` 比 `.../packages/codebuddy/tern-plugin` 好读好写。
3. 单个 Agent 目录内可以有自己独立的技术栈（CodeBuddy 是 TypeScript + esbuild + Node；Hermes 当前脚本是纯 `.mjs` 无外部依赖），互不强制统一 `package.json`。

## 3. 每个 `<agent>/` 子包内部的推荐模板

新增 Agent 插件时，沿用 `codebuddy/`（ACP 自研适配器型）或 `hermes/`（原生 ACP 复用型）的结构：

```text
<agent>/
├── README.md                     # 本插件独立说明（功能截图、配置项、开发调试）
├── tern-plugin/                  # 【必备】Tern 伴侣插件（Tern 官方子目录安装的目标）
│   ├── plugin.toml               #   schema = 1；id 建议等于 <agent>（例如 "codebuddy"、"hermes"）
│   └── window.luau               #   注册 tern.command（内部调用 `tern acp <agent>`）
├── scripts/
│   ├── install.mjs               # 【必备】本地一键安装：注册 agents.custom + tern plugin link tern-plugin
│   └── uninstall.mjs             # 【必备】干净卸载：精确恢复原 settings，移除脚本写入的 shell hook
├── tests/                        # 测试（node --test 或语言自带测试框架）
└── ...                           # 如果 Agent 本身有官方插件生态，再加插件本体：
                                  #   - CodeBuddy: .codebuddy-plugin/plugin.json + hooks/ + mcp.json + src/ + dist/
                                  #   - Claude Code: .claude-plugin/plugin.json
                                  #   - Hermes 原生插件: plugin.yaml + __init__.py
```

### 关键工程约束

1. **脚本内部路径只用 `import.meta.url` 相对推导，绝不硬编码绝对路径**。这样不管用户把仓库克隆到哪里、`scripts/install.mjs` 被放在哪里调用，都正常工作。
2. **`agents.custom` 的写入要“可逆”**：
   - 写 `settings.json` 前先生成 `.bak` 备份。
   - 把安装前的同名 custom agent 存进 `<config>/` 下的状态 JSON（CodeBuddy 用 `codebuddy-tern-install.json`，Hermes 用 `hermes-tern-install.json`），卸载时精确放回。注意多 Agent 共存时状态文件名**必须不同**（现在两者文件名不同，互不覆盖）。
   - shell hook 用唯一的开始/结束标记注释包裹（如 `# >>> codebuddy-tern acp >>>`），重复安装先替换旧块，卸载只删自己的块。
3. **Tern 伴侣插件 `plugin.toml` 的 `id` 全局唯一**：当前 `codebuddy/tern-plugin` 是 `id = "codebuddy"`，`hermes/tern-plugin` 是 `id = "hermes"`。两个插件可以在同一台机器同时安装、互不冲突。

## 4. 预构建产物策略（重要！）

各宿主的 GitHub 包管理器安装**只会克隆/复制文件，不会替你跑 `npm install` 或 `npm run build`**：

- **CodeBuddy 插件**：`mcp.json` 直接指向 `dist/mcp-server.mjs`，Tern 的 `agents.custom` 也指向 `dist/codebuddy-acp.mjs`。
  因此 **`codebuddy/dist/` 必须提交到 Git 仓库**（根 `.gitignore` 特意没有忽略 `dist/`）。这是为了让用户执行 `codebuddy plugin marketplace add <owner>/<repo>` 后零构建直接可用。
- **Tern 伴侣插件**：纯 `.luau` 源码包，不需要构建，Tern 安装时原样复制。
- **CI 保证产物新鲜**：`.github/workflows/ci.yml` 里加了 `npm run build` 后 `git diff --exit-code -- codebuddy/dist/` 的检查——如果有人改了 `src/` 却忘了重新构建并提交 `dist/`，PR 会直接红掉。

开发者日常提交前跑一遍：

```sh
cd codebuddy
npm install
npm run build
cd ..
git add codebuddy/dist
```

## 5. CodeBuddy 市场的双层 `marketplace.json` 设计

仓库里有两个 `marketplace.json`，**名字都叫 `codebuddy-tern`**，是有意为之：

| 文件 | 作用 |
| --- | --- |
| `<repo>/.codebuddy-plugin/marketplace.json` | **根级市场**，用户执行 `codebuddy plugin marketplace add <owner>/<repo>` 时 CodeBuddy 自动在克隆下来的根目录 `.codebuddy-plugin/` 找到它。里面的插件 `source` 写 `"./codebuddy"` |
| `<repo>/codebuddy/.codebuddy-plugin/marketplace.json` | **子目录市场**，让用户单独把子目录指给 CodeBuddy（或本地 `npm run setup` 在 `codebuddy/` 目录内执行 `marketplace add <绝对路径>`）时也能用。里面的 `source` 写 `"./"` |

因为两者的 `name` 都是 `codebuddy-tern`、插件 `name` 都是 `tern`，最终安装出来的插件 ID **统一是 `tern@codebuddy-tern`**，缓存路径统一是 `~/.codebuddy/plugins/cache/codebuddy-tern/tern/<version>/`——不管用户走哪条路径安装，脚本定位缓存适配器路径的方法都一样。

以后如果要加第二个给 CodeBuddy 的插件（例如一个偏终端工具的插件），在根 `.codebuddy-plugin/marketplace.json` 的 `plugins` 数组里追加一项，`source` 指向新子目录即可；新插件的 `version` 和 `plugin.json` 里的 `version` 保持一致（`node scripts/check.mjs` 会检查两者相等）。

## 6. 版本、Tag 与 GitHub Release 策略

两个子插件版本独立演进：

- 子包发布版本号在各自的 `package.json` 及官方插件 `plugin.json` 中维护（Hermes 的 `plugin.toml` 是发布版本，与 `package.json` 保持一致）。
- **CodeBuddy 展示版本动态跟随 CodeBuddy 自身版本，绝不写死**：
  - CodeBuddy 官方插件缓存按 `plugin.json` / `package.json` / 两个 `marketplace.json` 的 `version`（集成插件自身发布版本，如 `0.1.4`）做不可变缓存目录，因此这几个发布版本保持相等、按插件发版递增。
  - Tern 伴侣插件 `codebuddy/tern-plugin/plugin.toml` 的 `id = "codebuddy"`、`name = "CodeBuddy"`，`tern plugin list` 和偏好设置直接把它显示为 CodeBuddy 的版本，所以它的 `version` **动态推导自本机 CodeBuddy 自身版本**，规则为：CodeBuddy `X.Y.Z` → `X.Y.(Z+100)`（例如 CodeBuddy `2.191.6` → `2.191.106`，CodeBuddy 升级到 `2.191.7` 自动变为 `2.191.107`，升级到 `2.192.0` 自动变为 `2.192.100`）。`+100` 补丁偏移保证补丁号始终与 CodeBuddy 官方补丁号区分。
  - 自动同步时机（无需手工改 `plugin.toml`）：
    1. ACP `agentInfo.version`（`src/acp-agent.ts`）与 MCP server `version`（`src/mcp-server.ts`）在运行时通过 `src/version.ts` 自动探测已安装 CodeBuddy CLI 版本（优先读 CLI 旁 `package.json`，回退 `--version`，结果按进程缓存）实时计算。
    2. `codebuddy/tern-plugin/plugin.toml` 在安装时（`codebuddy/scripts/install.mjs`、`scripts/install.mjs` 远程模式）自动改写为本机 CodeBuddy 派生版本；并在 Mod hook `session.start` 时通过 `$.session.version()` 获取当前引擎版本，发现本机 Tern 中已安装或链接的 `codebuddy` 插件 `plugin.toml` 版本不一致时自动写入并执行 `tern plugin reload codebuddy`（每个引擎进程最多同步一次，每个进程只会同步该进程自己的 CodeBuddy 版本）。
  - `scripts/check.mjs` 对 `codebuddy/tern-plugin/plugin.toml` **只校验 `X.Y.Z` 格式且补丁号 `>= 100`**（保证与 CodeBuddy 官方补丁号区分），**不再要求它与 `plugin.json` 相等**——本地 CodeBuddy 升级后 `plugin.toml` 被自动改写是正常状态，不要手工改回固定值。
- **Git Tag 用子包前缀**：`codebuddy-v0.1.4`（对应 `plugin.json` 发布版本）、`hermes-v0.2.0`。这样 GitHub Releases 页面能清楚区分某次 release 属于哪个 Agent，互不挤占语义化版本线。
- 每次发版流程：
  1. 更新对应子目录的发布版本号和 CHANGELOG（如有）。CodeBuddy 的 `plugin.toml` 展示版本无需手工维护，提交仓库里的基线值保持合法格式（`patch >= 100`）即可。
  2. 若是 CodeBuddy，同步更新以下发布版本字段（`node scripts/check.mjs` 会校验一致性）：`codebuddy/.codebuddy-plugin/plugin.json`、`codebuddy/package.json` 与 `package-lock.json`、`codebuddy/.codebuddy-plugin/marketplace.json`、根 `.codebuddy-plugin/marketplace.json`（含条目 `version`），并重新 `npm run build` 提交 `dist/`。注意 `codebuddy/tern-plugin/plugin.toml` 不在此列，它由 CodeBuddy 版本自动驱动。
     > 为什么必须升 `plugin.json` 发布 `version`：CodeBuddy 插件缓存目录按版本号不可变保存。`--from-github` 重跑对 Tern 侧是 `--force` 替换，但 CodeBuddy 侧的 `dist/codebuddy-acp.mjs` / `mcp-server.mjs` / Mod hooks 只有在发布 `version` 变化时才生成新缓存目录并被安装器切换过去；不升版本号会导致远程用户只更新 `window.luau` 而继续运行旧适配器。
  3. 跑 `node scripts/check.mjs` 和对应子包的 `npm test`（测试不依赖 `plugin.toml` 的具体版本数字，本地 CodeBuddy 升级导致它被自动改写也能通过）。
  4. 打 Tag `git tag codebuddy-vX.Y.Z`（如 `codebuddy-v0.1.4`，对应 `plugin.json` 发布版本）推送；可选在 GitHub 建 Release 说明变更。
  5. 提醒用户升级命令（`codebuddy plugin marketplace update` + `codebuddy plugin update`，Tern 用 `tern plugin install ... --force` 或重跑 `install.mjs`）。

## 7. 未来接入第 3 个 Agent（例如 Codex / Gemini CLI）的 Checklist

1. 新建顶层目录 `codex/`（与 `codebuddy/`、`hermes/` 平级）。
2. 放入 `tern-plugin/`（`id = "codex"`）、`scripts/install.mjs`、`scripts/uninstall.mjs`、`tests/`、`README.md`。
3. 决定 Tern 侧入口：如果该 Agent 自带高质量 ACP，优先复用 `agents.custom` 指向它（类似 Hermes）；否则编写类似 `codebuddy/src/acp-agent.ts` 的专用 ACP 适配器并提交打包后的 `dist/`。
4. 若有 Agent 自身的官方插件格式（如 Codex/Claude 插件、MCP 服务），登记到根 `marketplace.json`（如适用）并在 `docs/installation.zh-CN.md` 新增独立一节。
5. 更新根 `README.md` 的「支持矩阵」表格与目录树。
6. 在 `.github/workflows/ci.yml` 增加 `<agent>` job，确保 `node scripts/check.mjs` 通过。
