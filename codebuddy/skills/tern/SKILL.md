---
name: tern
description: Native Tern terminal integration — run CodeBuddy in Tern's native agent chat, control Tern panes/tabs/splits, open files in Tern native file blocks, render native Surface Protocol (TSP) cards/tables/diffs, and monitor Tern agents. Use whenever working inside Tern or when the user mentions Tern panes, splits, native views/cards, or CodeBuddy in Tern.
---

# Native Tern Integration

CodeBuddy integrates with [Tern](https://docs.stencil.so/tern/) at three levels. Pick the lightest level that fits the user's request.

## 1. Native agent chat (CodeBuddy as a first-class Tern agent)

Tern draws the chat UI itself over ACP — the same native agent experience as Claude Code or Codex in Tern:
- Streaming markdown and thought blocks (with Tern's *Fold work* / *Fold thinking* chat styles)
- Native tool cards with clickable file:line locations, syntax-highlighted diffs, and live terminal output
- Native permission approval cards (Allow / Always allow / Reject, plus plan approval and question cards)
- Model picker (all CodeBuddy models), permission mode picker, slash-command completion, `@` file mentions
- Session resume (`session/load`, `session/resume`, `session/fork`, `session/list`), Tern needs-attention inbox and notifications

This is provided by the bundled adapter (`dist/codebuddy-acp.mjs`) registered as Tern's custom ACP agent `codebuddy` via `npm run setup` (`node scripts/install.mjs`).
- Palette commands from the Tern companion plugin: `New CodeBuddy Chat` (keybind `ctrl+alt+shift+c`), `CodeBuddy Chat in Split`, `Ask CodeBuddy…`, `Ask CodeBuddy in Split…`, `Continue Last CodeBuddy Chat`, `Resume CodeBuddy Session…`, `CodeBuddy Terminal UI (TUI)`.

## 2. Pane, session and file orchestration (MCP tools)

The `tern` MCP server provides these tools (tool names follow CodeBuddy's plugin namespace, e.g. `mcp__plugin_tern_tern__split` when loaded as the `tern` plugin, or `mcp__tern__split` when configured directly):

| Tool | Purpose |
| --- | --- |
| `context` | Detect Tern (`inTern`, `paneId`, `windowKey`) and summarize sessions/tabs/blocks |
| `open_files` | Open files (`path:line:col` supported) in native Tern file editor blocks (`beside`/`right`/`down`/`tab`/`preview`) |
| `split` / `new_tab` | Create a split or tab, optionally running an argv command (`command: ["npm","test"]`, no shell quoting issues) |
| `run_command` | Type a shell command into an existing shell block and press Enter |
| `send_input` | Send plain text, bracketed paste, or keys (`["ctrl+c"]`, `["escape"]`) |
| `capture` | Read pane output (`scrollback`, `ansi`, `surfaces` to include TSP surface text; bounded by `tailLines`) |
| `wait` | Wait for `exit`, `prompt`, or `idleMs`; returns exit code (`124` = timeout) |
| `focus` / `close` / `rename` | Manage panes and tabs |
| `list_agents` / `wait_agent` | List Tern native agent blocks and wait for one to finish its turn, returning its last reply |
| `show` | Render a native TSP view in a reusable side pane (`CodeBuddy Canvas`) |

### Workflow: run a command in parallel and report
1. `context` to confirm `inTern` and find the current block id.
2. `split` with `direction: "down"` or `"right"`, `cwd`, `command: [...]`, `keepOpen: true` (or omit `command` for an interactive shell then `run_command`).
3. `wait` on the new block (`until: "exit"` or `idleMs: 2000`, `timeoutSeconds: 120`).
4. `capture` the block with `surfaces: true` and `tailLines: 120` to read results. Summarize for the user — do not dump raw logs unless asked.

### Workflow: open a file at a specific line
Call `open_files` with `paths: ["src/foo.ts:42"]` and `placement: "right"`. Prefer native Tern file blocks over printing file contents in chat when the user wants to inspect or edit a file.

### Workflow: show rich native UI (`show`)
Call `show` with a `view` node tree `{ kind, props?, children? }` (strings in `children` become text nodes) or a plain markdown string.
Canonical TSP props (the `show` tool also normalizes common shorthands like `columns` or `oldText/newText`):
- `card`: `{ head: "Title", status?: "running"|"done"|"error"|"pending", icon?: "doc" }`, children in body
- `md` / `text`: `{ text: "markdown or text" }`
- `diff`: `{ path: "src/a.ts", text: "--- a/src/a.ts\n+++ b/src/a.ts\n@@ -1 +1 @@\n-old\n+new\n" }` — or shorthand `{ path, oldText, newText }` which is converted to unified diff
- `table`: `{ cols: [{ id: "name", head: "Name", grow: 1 }, { id: "n", head: "Count", align: "end", mono: true }], rows: [{ id: "r1", cells: { name: "alpha", n: "3" } }] }` — cells can be strings, `{ text, tone }` or `{ badge: { text, tone } }`
- `stats`: `{ items: [{ label: "Passed", value: "42", tone: "success" }] }` (place directly on a page, not inside a card)
- `badge`: `{ text: "ok", tone: "success" }`; `code`: `{ text, lang? }`; layout containers: `col`, `row` (`{ gap: "sm"|"md"|"lg" }`)
Keep one clear primary purpose per view; use `tone` (`info`, `success`, `warning`, `error`) for meaning, never custom colors. Subsequent `show` calls update the same pane in place.
Example:
```json
{
  "view": {
    "kind": "col",
    "props": { "gap": "md" },
    "children": [
      { "kind": "stats", "props": { "items": [{ "label": "Passed", "value": "42", "tone": "success" }] } },
      { "kind": "card", "props": { "head": "Build #18", "status": "done" }, "children": [
        { "kind": "table", "props": { "cols": [{ "id": "pkg", "head": "Package", "grow": 1 }, { "id": "t", "head": "Time", "align": "end", "mono": true }], "rows": [{ "id": "a", "cells": { "pkg": "core", "t": "1.2s" } }] } }
      ] }
    ]
  }
}
```

## 3. Terminal TUI mode (CodeBuddy TUI inside a Tern terminal pane)

When CodeBuddy's own terminal UI runs in a Tern terminal pane:
- The plugin's Mod reports **OSC 7501 Program Status** (`app=codebuddy`): `working` during turns, `blocked` while waiting on permission approval, `done`/`error` on turn completion. Tern shows this on the tab, progress bar, needs-attention inbox, and protects busy panes on close.
- `EDITOR`, `VISUAL`, and `GIT_EDITOR` point to `bin/cb-tern-editor` (`tern open --wait`), so git commits and external-editor prompts open in native Tern file blocks.
- Outside Tern none of this activates.

## Safety rules
- Never close, kill, or rename the user's existing panes without being asked; only clean up blocks you created for the task.
- Do not send `ctrl+c` to a pane you do not own.
- If `inTern` is false and `context` shows Tern is unavailable, fall back to normal tools instead of retrying Tern calls in a loop.
