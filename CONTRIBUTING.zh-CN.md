# Contributing

> **English version: [`CONTRIBUTING.md`](./CONTRIBUTING.md)**

欢迎提交 Issue / PR。本仓库是 monorepo，每个子目录（`codebuddy/`、`hermes/`）是一个独立的插件包。

## 快速上手

1. Fork 并克隆仓库到本地（建议克隆到固定目录，本地安装会引用它）。
2. 仓库自检：
   ```sh
   node scripts/check.mjs
   ```
3. 开发 `codebuddy` 子包：
   ```sh
   cd codebuddy
   npm ci
   npm run typecheck
   npm test
   npm run build
   ```
   提交前务必确认 `codebuddy/dist/` 与 `src/` 同步（`git diff --exit-code codebuddy/dist` 在构建后应无新增未提交变更）。
4. 本地免缓存调试子包改动（不污染正式安装）：
   - CodeBuddy：`codebuddy --plugin-dir "$PWD/codebuddy"`，或安装后在会话内 `/reload-plugins`。
   - Tern 伴侣插件：用 `tern plugin link <目录>` 链接，改完执行 `tern plugin reload <id>`。
5. 开发 `hermes` 子包：见 `hermes/README.zh-CN.md`，提交前跑 `node --test hermes/tests/*.test.mjs`。
6. 修改任意 `*/tern-plugin/window.luau` 后跑窗口行为测试：
   ```sh
   node scripts/test-window-plugins.mjs          # 单元测试（优先用 PATH 上的 luau，否则自动用本机 Tern 内嵌 Luau VM）
   node scripts/test-window-plugins.mjs --e2e    # 额外用桩 ACP 在无头 Tern 里端到端验证 ask / ask_split 的分屏与开标签行为
   ```

## 提交约定

- 提交信息使用简短祈使句，建议带作用域前缀：`codebuddy: ...`、`hermes: ...`、`repo: ...`、`docs: ...`。
- 不要提交 `node_modules/`、`__pycache__/`、本地测试截图临时目录或密钥。
- 改动了安装或卸载行为时，同步更新英文 `docs/installation.md` 和中文 `docs/installation.zh-CN.md`。
- 文档默认使用英文（`*.md`），中文版本放在同目录的 `*.zh-CN.md`。
- 不要把 `.codebuddy-plugin/marketplace.json` 中的 `name: "codebuddy-tern"` 改掉——线上用户的插件 ID 是 `tern@codebuddy-tern`，改市场名会让旧安装的升级和卸载失效。

## 发版

参见 [`docs/monorepo.zh-CN.md`](./docs/monorepo.zh-CN.md#6-版本tag-与-github-release-策略) 中的 Tag 命名（`<agent>-vX.Y.Z`）与版本同步清单。
