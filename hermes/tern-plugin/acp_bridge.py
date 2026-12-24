"""Hermes ACP stdio server tuned for Tern's native ACP chat.

Wraps Hermes's own ``GatewayACPAgent`` (the server behind ``hermes acp``) and adjusts only the
three places where stock ACP behavior breaks Tern's native UI:

1. ``session/list``: stock Hermes lists only ``source='acp'`` rows, hiding sessions started in the
   TUI, CLI, or Desktop (and leaving ``--sessions`` / ``--continue`` / ``/sessions`` empty).
   This bridge lists all interactive sessions of the active profile via Hermes's read-only
   ``SessionQuery`` (children/archived/empty excluded, compression tips projected, logical owners
   deduplicated), sorted by last activity, filtered by ``cwd`` when the client supplies one.
2. Slash commands: Tern's native chat owns ``agent, model, mode, config, sessions, new, rewind,
   agents, copy, log, help, quit, exit`` client-side. Stock Hermes also forwards retired names
   (``/session``) or unknown words into the model and never dispatches skills.
   - Commands Hermes ACP already recognizes keep going to ``super()._run_slash`` unchanged.
   - Retired commands answer with a rename hint (and point session navigation at Tern's
     native ``/sessions`` picker) without running a model turn.
   - Skill / plugin / quick / bundle commands are dispatched on Hermes's own gateway via
     ``command.dispatch``. ``skill`` / ``send`` replies become the turn prompt (exact upstream
     expansion); ``exec`` / read replies are shown to the user without a model turn.
   - Anything else (e.g. ``/tmp/x`` paths or unknown words) falls through to the model, matching
     Hermes's ACP contract.
3. ``available_commands_update``: adds the gateway's live interactive skill catalog to Hermes's
   base commands so Tern's ``/`` menu surfaces them, skipping Tern's built-in command names.

Entry point is launched by Tern via ``hermes --print-runtime-command``'s Python runtime with
``HERMES_HOME`` already resolved to the active profile before ``hermes_bootstrap`` runs.
"""

from __future__ import annotations

import asyncio
from datetime import datetime, timezone
import json
import logging
import os
from pathlib import Path
import sys

sys.dont_write_bytecode = True

logger = logging.getLogger("hermes_tern.acp_bridge")

# Built-in slash commands handled locally by Tern's native ACP composer (never sent to the agent).
TERN_BUILTIN_SLASH = frozenset({
    "agent", "model", "mode", "config", "sessions", "new", "rewind", "agents",
    "copy", "log", "help", "quit", "exit",
})
PAGE_SIZE = 100
CATALOG_SCAN_LIMIT = 2000


def _iso_from_ts(value) -> str | None:
    if not isinstance(value, (int, float)) or value <= 0:
        return None
    try:
        return datetime.fromtimestamp(value, timezone.utc).isoformat()
    except (OSError, OverflowError, ValueError):
        return None


def _make_agent_class():
    import acp
    from acp.schema import (
        AvailableCommand, AvailableCommandsUpdate, ListSessionsResponse,
        SessionInfo, UnstructuredCommandInput,
    )
    from acp_adapter.catalog import _local_owners, _updated_at_sort_key
    from acp_adapter.gateway_server import GatewayACPAgent, _slash_command
    from acp_adapter.gateway_session_meta import COMMANDS as BASE_COMMANDS
    from acp_adapter.session import _normalize_cwd_for_compare, _parse_model_config
    from hermes_cli.commands import resolve_command, retired_command, retired_command_notice
    from hermes_cli.gateway_client import GatewayRPCError
    from persistence.conversation.sessions import SessionOrder, SessionQuery, SessionWindow
    from persistence_assembly import open_persistence_reader, profile_scope, store_exists

    class TernHermesACPAgent(GatewayACPAgent):
        """GatewayACPAgent with Tern-compatible session catalog and slash dispatch."""

        def _catalog_rows(self, cwd: str | None = None) -> list[dict]:
            home = self._home
            scope = profile_scope(home=Path(home))
            if not store_exists(scope):
                return []
            with open_persistence_reader(scope.profile_dir) as persistence:
                try:
                    owners = _local_owners(persistence)
                except Exception:
                    logger.debug("Could not read local lineage owners; falling back to row ids", exc_info=True)
                    owners = {}
                query = SessionQuery(
                    sources=("acp", "tui", "local", "cli", "desktop", "gui"),
                    min_message_count=1,
                    order=SessionOrder.LAST_ACTIVE,
                )
                entries = persistence.sessions.list_sessions(query, SessionWindow(limit=CATALOG_SCAN_LIMIT))
                raw_rows = [entry.as_list_row() for entry in entries]

            wanted_cwd = _normalize_cwd_for_compare(cwd) if cwd else None
            results: dict[str, dict] = {}
            for row in raw_rows:
                count = int(row.get("message_count") or 0)
                if count <= 0:
                    continue
                model_cfg = _parse_model_config(row.get("model_config"))
                session_cwd = row.get("cwd") or (model_cfg.get("cwd") if isinstance(model_cfg, dict) else None)
                if not session_cwd or not os.path.isabs(session_cwd) or not os.path.isdir(session_cwd):
                    continue
                if wanted_cwd and _normalize_cwd_for_compare(session_cwd) != wanted_cwd:
                    continue
                sid = str(row.get("_lineage_root_id") or row.get("id"))
                sid = str(owners.get(sid, sid))
                preview = str(row.get("preview") or "").strip()
                title = row.get("title") or (preview[:80] if preview else None)
                ts = row.get("last_active") or row.get("started_at")
                updated_at = _iso_from_ts(ts)
                if updated_at is None:
                    continue
                item = {
                    "session_id": sid,
                    "cwd": session_cwd,
                    "title": title or f"Session {sid[:12]}",
                    "updated_at": updated_at,
                    "_sort_key": _updated_at_sort_key(updated_at),
                }
                held = results.get(sid)
                if held is None or item["_sort_key"] > held["_sort_key"]:
                    results[sid] = item
            rows = sorted(results.values(), key=lambda r: r["_sort_key"], reverse=True)
            return rows

        async def list_sessions(self, cursor=None, cwd=None, **kwargs):
            rows = await asyncio.to_thread(self._catalog_rows, cwd)
            if cursor:
                index = next((i for i, row in enumerate(rows) if row["session_id"] == cursor), None)
                rows = [] if index is None else rows[index + 1:]
            chunk = rows[:PAGE_SIZE]
            page = [
                SessionInfo(
                    session_id=row["session_id"],
                    cwd=row["cwd"],
                    title=row["title"],
                    updated_at=row["updated_at"],
                )
                for row in chunk
            ]
            next_cursor = page[-1].session_id if len(rows) > len(chunk) and page else None
            return ListSessionsResponse(sessions=page, next_cursor=next_cursor)

        async def _send_chunk_text(self, editor_session_id: str, text: str) -> None:
            if self._conn and text:
                await self._conn.session_update(
                    session_id=editor_session_id,
                    update=acp.update_agent_message_text(text if text.endswith("\n") else text + "\n"),
                )

        async def _run_slash(self, held_id, session_id, text):
            if _slash_command(text) is not None:
                return await super()._run_slash(held_id, session_id, text)
            if not isinstance(text, str):
                return False, text
            stripped = text.strip()
            if not stripped.startswith("/"):
                return False, text
            parts = stripped.split(None, 1)
            raw = parts[0][1:]
            if not raw or "/" in raw:
                return False, text
            name = raw.lower().replace("_", "-")
            arg = parts[1].strip() if len(parts) > 1 else ""

            retired_target = retired_command(name)
            if retired_target is not None:
                if retired_target == "resume":
                    reply_text = (
                        f"/{name} was renamed to /resume. In Tern chat, use /sessions "
                        "(or \"Resume Hermes Session…\" in the command palette) to open the native session picker."
                    )
                else:
                    reply_text = retired_command_notice(name) or f"/{name} was renamed to /{retired_target}."
                await self._send_chunk_text(held_id, reply_text)
                return True, None

            try:
                client = await self._client()
                reply = await client.rpc("command.dispatch", session_id=session_id, name=name, arg=arg)
            except GatewayRPCError as exc:
                if str(exc) == "unsupported_command":
                    # Not a skill/plugin/quick/bundle command here: ordinary prompt text.
                    return False, text
                detail = exc.data.get("detail") if isinstance(exc.data, dict) else None
                suffix = f": {detail}" if detail else f" ({exc})"
                await self._send_chunk_text(held_id, f"/{name} could not run{suffix}")
                return True, None
            except Exception as exc:
                logger.warning("command.dispatch failed for /%s: %s", name, exc)
                await self._send_chunk_text(held_id, f"Error running /{name}: {exc}")
                return True, None

            kind = reply.get("type") if isinstance(reply, dict) else None
            if kind in ("skill", "send"):
                message = reply.get("message")
                if isinstance(message, str) and message:
                    if reply.get("notice"):
                        await self._send_chunk_text(held_id, str(reply["notice"]))
                    # Submit the expanded prompt through the normal gateway turn pipeline.
                    return False, message
            if isinstance(reply, dict):
                out = reply.get("output") or reply.get("notice") or reply.get("text")
                if out is None:
                    out = json.dumps(reply, ensure_ascii=False)
                await self._send_chunk_text(held_id, str(out))
            return True, None

        async def _after_attach(self, session_id, editor_id):
            await super()._after_attach(session_id, editor_id)
            try:
                client = await self._client()
                catalog = await client.rpc("commands.catalog", session_id=session_id)
                available = self._build_available_commands(catalog)
                if self._conn:
                    await self._conn.session_update(
                        session_id=editor_id,
                        update=AvailableCommandsUpdate(
                            session_update="available_commands_update",
                            available_commands=available,
                        ),
                    )
            except Exception:
                # Base Hermes command update was already sent by super()._after_attach.
                logger.debug("Could not advertise extended slash commands for session %s", editor_id, exc_info=True)

        @staticmethod
        def _build_available_commands(catalog: dict | None):
            available = []
            advertised = set()
            for name, (desc, hint) in BASE_COMMANDS.items():
                available.append(AvailableCommand(
                    name=name,
                    description=desc,
                    input=UnstructuredCommandInput(hint=hint) if hint else None,
                ))
                advertised.add(name)
            skills_map = (catalog or {}).get("skills") or {}
            descriptions = {}
            for pair in (catalog or {}).get("pairs") or []:
                if isinstance(pair, (list, tuple)) and len(pair) >= 2 and isinstance(pair[0], str):
                    descriptions[pair[0]] = str(pair[1] or "")

            added = 0
            for key in sorted(skills_map):
                if added >= 200:
                    break
                slug = str(key).lstrip("/")
                bare = slug.split()[0].lower() if slug else ""
                if not bare or "/" in bare or bare in advertised or bare in TERN_BUILTIN_SLASH:
                    continue
                if resolve_command(bare) is not None:
                    continue
                info = skills_map[key] if isinstance(skills_map[key], dict) else {}
                desc = descriptions.get(key) or f"Run the {info.get('name') or bare} skill"
                usage = info.get("usage")
                hint = usage if isinstance(usage, str) and len(usage) <= 80 else None
                if hint and hint.startswith("/"):
                    hint = hint[len(bare) + 1:].strip() or None
                available.append(AvailableCommand(
                    name=bare,
                    description=desc[:160],
                    input=UnstructuredCommandInput(hint=hint) if hint else None,
                ))
                advertised.add(bare)
                added += 1
            return available

    return TernHermesACPAgent


def _check() -> None:
    import acp  # noqa: F401
    from acp_adapter.gateway_server import GatewayACPAgent  # noqa: F401
    _make_agent_class()
    print("Hermes Tern ACP bridge check OK")


async def _serve() -> None:
    import acp
    from agent.ssl_verify import install_truststore
    from acp_adapter.entry import _load_env, _setup_logging

    _setup_logging()
    _load_env()
    install_truststore()

    agent_class = _make_agent_class()
    agent = agent_class()
    logger.info("Starting Hermes Tern ACP bridge (home=%s)", getattr(agent, "_home", None))

    async def run():
        try:
            await acp.run_agent(agent, use_unstable_protocol=True)
        finally:
            await agent.aclose()

    await run()


def main() -> None:
    if "--check" in sys.argv[1:]:
        _check()
        return
    if "--version" in sys.argv[1:]:
        from hermes_cli.version_info import get_version_info
        print(get_version_info().derived_version)
        return
    try:
        asyncio.run(_serve())
    except KeyboardInterrupt:
        pass
    except Exception:
        logging.getLogger("hermes_tern.acp_bridge").exception("Hermes Tern ACP bridge crashed")
        sys.exit(1)


if __name__ == "__main__":
    main()
