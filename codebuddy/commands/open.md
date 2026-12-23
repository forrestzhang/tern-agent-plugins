---
description: Open file paths (optionally with :line:col) in native Tern file blocks
argument-hint: "<file>[:line[:col]] [...] [--right|--down|--tab|--preview]"
---

Open these targets in Tern native file editor blocks: $ARGUMENTS

Use the `tern` MCP `open_files` tool (`placement` mapped from any `--right`, `--down`, `--tab`, `--preview` flag, otherwise `beside`). Resolve relative paths against the current working directory. Confirm which files and lines you opened.
