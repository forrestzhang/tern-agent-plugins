--!strict
-- Window half: first-class Hermes agent tabs over Tern's native ACP chat runtime.
-- Hermes ships an ACP adapter (`hermes acp`); Tern's native chat owns the UI.

local function shq(s: string): string
	return "'" .. string.gsub(s, "'", "'\\''") .. "'"
end

local function focused_cwd(cx: WindowCx): string?
	local id = cx.session:focused()
	if id then
		local p = cx.session:pane(id)
		if p and p.cwd and p.cwd ~= "" then
			return p.cwd
		end
	end
	return nil
end

local function local_tern_config_dir(): string?
	local env_dir = tern.getenv("TERN_CONFIG_DIR")
	if env_dir and env_dir ~= "" then
		return env_dir
	end
	local home = tern.getenv("HOME")
	if not home or home == "" then
		return nil
	end
	local candidates = {}
	local xdg = tern.getenv("XDG_CONFIG_HOME")
	if xdg and xdg ~= "" then
		table.insert(candidates, xdg .. "/tern")
	end
	table.insert(candidates, home .. "/.config/tern")
	table.insert(candidates, home .. "/Library/Application Support/Tern")
	local has_fs = type(tern.fs) == "table" and type(tern.fs.exists) == "function"
	if has_fs then
		for _, dir in ipairs(candidates) do
			if tern.fs.exists(dir .. "/settings.json") then
				return dir
			end
		end
	end
	return candidates[1]
end

-- Window halves run on the client machine; commands run in the pane's host shell.
-- Local sessions (including headless test panes with scratch HOME/XDG_CONFIG_HOME)
-- point TERN_CONFIG_DIR at the window's config dir via `env`. Remote sessions run
-- plain `tern acp hermes` on the remote host's PATH and HOME (never the client's
-- HOME, TERN_EXE or Tern.app binary path).
local function is_local_session(cx: WindowCx): boolean
	local ok_id, local_id = pcall(function()
		local hosts = cx.hosts and cx.hosts:list() or nil
		if type(hosts) == "table" then
			for _, h in ipairs(hosts) do
				if type(h) == "table" and h.kind == "local" then
					return h.id
				end
			end
		end
		return nil
	end)
	if not ok_id or local_id == nil then
		return true
	end
	local ok_s, sess = pcall(function()
		return cx.sessions and cx.sessions:current() or nil
	end)
	if not ok_s or type(sess) ~= "table" or sess.host == nil then
		return true
	end
	return sess.host == local_id
end

local function tern_command(cx: WindowCx, args: string): string
	if is_local_session(cx) then
		local dir = local_tern_config_dir()
		if dir and dir ~= "" then
			return "env TERN_CONFIG_DIR=" .. shq(dir) .. " tern " .. args
		end
	end
	return "tern " .. args
end

local function acp_command(cx: WindowCx, extra: { string }?): string
	local parts = { "acp", "hermes" }
	for _, a in ipairs(extra or {}) do
		table.insert(parts, shq(a))
	end
	return tern_command(cx, table.concat(parts, " "))
end

local function open_chat_tab(cx: WindowCx, extra: { string }?): number?
	local cwd = focused_cwd(cx)
	local ok, res = pcall(function()
		return cx.layout:new_tab({ cwd = cwd, command = acp_command(cx, extra) })
	end)
	if not ok or res == nil then
		cx:toast("error", "Hermes", "Could not open agent chat: " .. tostring(res))
		return nil
	end
	return res
end

local function open_chat_split(cx: WindowCx, extra: { string }?): number?
	local target = cx.session:focused()
	local cwd = focused_cwd(cx)
	if not target then
		return open_chat_tab(cx, extra)
	end
	local ok, res = pcall(function()
		return cx.layout:split(target, "right", { cwd = cwd, command = acp_command(cx, extra) })
	end)
	if not ok or res == nil then
		cx:toast("error", "Hermes", "Could not split chat: " .. tostring(res))
		return nil
	end
	return res
end

local function open_tui_tab(cx: WindowCx): number?
	local cwd = focused_cwd(cx)
	local cmd = tern_command(cx, "plain hermes chat")
	local ok, res = pcall(function()
		return cx.layout:new_tab({ cwd = cwd, command = cmd })
	end)
	if not ok or res == nil then
		cx:toast("error", "Hermes", "Could not open terminal UI: " .. tostring(res))
		return nil
	end
	return res
end

local function open_from_prompt(cx: WindowCx, fresh: WindowCx?, text: string?, how: "tab" | "split")
	if not text or text == "" then
		return
	end
	local context = fresh or cx
	local extra = { "--prompt", text }
	if how == "split" then
		open_chat_split(context, extra)
	else
		open_chat_tab(context, extra)
	end
end

local function prompt_and_open(cx: WindowCx, how: "tab" | "split")
	cx:prompt({ placeholder = "Ask Hermes…", icon = "sparkle" }):next(function(text: string?, _err, fresh: WindowCx?)
		open_from_prompt(cx, fresh, text, how)
	end)
end

tern.command({
	id = "chat",
	title = "New Hermes Chat",
	description = "Open a new native Hermes ACP chat tab",
	group = "Hermes",
	icon = "sparkle",
	keys = { "ctrl+alt+h" },
	run = function(cx)
		open_chat_tab(cx, nil)
	end,
})

tern.command({
	id = "chat_split",
	title = "Hermes Chat in Split",
	group = "Hermes",
	icon = "terminal",
	run = function(cx)
		open_chat_split(cx, nil)
	end,
})

tern.command({
	id = "ask",
	title = "Ask Hermes…",
	group = "Hermes",
	icon = "sparkle",
	run = function(cx)
		prompt_and_open(cx, "tab")
	end,
})

tern.command({
	id = "ask_split",
	title = "Ask Hermes in Split…",
	group = "Hermes",
	icon = "sparkle",
	run = function(cx)
		prompt_and_open(cx, "split")
	end,
})

tern.command({
	id = "continue",
	title = "Continue Last Hermes Chat",
	group = "Hermes",
	icon = "clock",
	run = function(cx)
		open_chat_tab(cx, { "--continue" })
	end,
})

tern.command({
	id = "sessions",
	title = "Resume Hermes Session…",
	group = "Hermes",
	icon = "history",
	run = function(cx)
		open_chat_tab(cx, { "--sessions" })
	end,
})

tern.command({
	id = "tui",
	title = "Hermes Terminal UI (TUI)",
	group = "Hermes",
	icon = "terminal",
	run = function(cx)
		open_tui_tab(cx)
	end,
})
