---
description: Run a command in a new Tern split pane, wait for it, and summarize the output
argument-hint: "[--right|--down] <command>"
---

Use the `tern` MCP tools to run this in Tern: $ARGUMENTS

1. Call `context` to confirm we are connected to a Tern window.
2. Parse optional direction (`--right` or `--down`; default `down` for long logs, `right` for short commands). Use `split` with `cwd` set to the current workspace, `keepOpen: true`, and `command` as an argv array when straightforward (or open a shell split then `run_command` for complex shell pipelines).
3. Call `wait` on the returned block id (`until: "exit"`, `timeoutSeconds: 120`), then `capture` the block with `tailLines: 150` and `surfaces: true`.
4. Report exit status and a concise summary of the result. Leave the split open for the user unless it failed to start.
