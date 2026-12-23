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

local function tern_bin(): string
	return tern.getenv("TERN_EXE") or "tern"
end

-- Headless test panes run with a scratch HOME; the window VM knows the real
-- one. Passing it to the CLI is a no-op in a normal window and lets the ACP
-- command find the user's Tern settings there.
local function tern_cli(): string
	local home = tern.getenv("HOME")
	if home and home ~= "" then
		return "HOME=" .. shq(home) .. " " .. shq(tern_bin())
	end
	return shq(tern_bin())
end

local function acp_command(extra: { string }?): string
	local parts = { tern_cli(), "acp", "hermes" }
	for _, a in ipairs(extra or {}) do
		table.insert(parts, shq(a))
	end
	return table.concat(parts, " ")
end

local function open_chat_tab(cx: WindowCx, extra: { string }?): number?
	local cwd = focused_cwd(cx)
	local ok, res = pcall(function()
		return cx.layout:new_tab({ cwd = cwd, command = acp_command(extra) })
	end)
	if not ok then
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
		return cx.layout:split(target, "right", { cwd = cwd, command = acp_command(extra) })
	end)
	if not ok then
		cx:toast("error", "Hermes", "Could not split chat: " .. tostring(res))
		return nil
	end
	return res
end

local function open_tui_tab(cx: WindowCx)
	local cwd = focused_cwd(cx)
	local cmd = tern_cli() .. " plain hermes chat"
	pcall(function()
		cx.layout:new_tab({ cwd = cwd, command = cmd })
	end)
end

local function open_from_prompt(cx: WindowCx, fresh: WindowCx?, text: string?, how: "tab" | "split")
	if not text or text == "" then
		return
	end
	local context = fresh or cx
	local extra = { "--prompt", text }
	if how == "split" then
		local target = context.session:focused()
		local cwd = focused_cwd(context)
		if target then
			local ok, res = pcall(function()
				return context.layout:split(target, "right", { cwd = cwd, command = acp_command(extra) })
			end)
			if ok then
				return
			end
			context:toast("error", "Hermes", "Could not split chat: " .. tostring(res))
			return
		end
	end
	open_chat_tab(context, extra)
end

local function prompt_and_open(cx: WindowCx, how: "tab" | "split")
	cx:prompt({ placeholder = "Ask Hermes…", icon = "sparkle" }):next(function(text: string?, _err, fresh: WindowCx?)
		open_from_prompt(cx, fresh, text, how)
	end)
end

tern.command({
	id = "chat",
	title = "New Hermes Chat",
	group = "Hermes",
	icon = "sparkle",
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
