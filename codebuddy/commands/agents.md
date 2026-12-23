---
description: List Tern native agent blocks and their current state
argument-hint: "[--wait <agent>]"
---

Use the `tern` MCP tools to inspect Tern native agent blocks:
- Call `list_agents` (`allWindows: true` if `$ARGUMENTS` asks for all windows) and summarize each agent's title/command, cwd, state (`working`, `waiting_input`, `idle`, `exited`), and last message.
- If `$ARGUMENTS` specifies waiting for an agent, call `wait_agent` for it and report its final reply.
