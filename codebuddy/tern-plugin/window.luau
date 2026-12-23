--!strict
-- Window half: first-class CodeBuddy agent blocks over Tern's native ACP chat runtime.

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

local function acp_command(extra: { string }?): string
	local tern_bin = tern.getenv("TERN_EXE") or "tern"
	local parts = { shq(tern_bin), "acp", "codebuddy" }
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
	if not ok or res == nil then
		cx:toast("error", "CodeBuddy", "Could not open agent chat: " .. tostring(res))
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
	if not ok or res == nil then
		cx:toast("error", "CodeBuddy", "Could not split chat: " .. tostring(res))
		return nil
	end
	return res
end

local function open_tui_tab(cx: WindowCx): number?
	local cwd = focused_cwd(cx)
	local cmd = shq(tern.getenv("TERN_EXE") or "tern") .. " plain codebuddy"
	local ok, res = pcall(function()
		return cx.layout:new_tab({ cwd = cwd, command = cmd })
	end)
	if not ok or res == nil then
		cx:toast("error", "CodeBuddy", "Could not open terminal UI: " .. tostring(res))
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
	cx:prompt({ placeholder = "Ask CodeBuddy…", icon = "sparkle" }):next(function(text: string?, _err, fresh: WindowCx?)
		open_from_prompt(cx, fresh, text, how)
	end)
end

tern.command({
	id = "chat",
	title = "New CodeBuddy Chat",
	group = "CodeBuddy",
	icon = "sparkle",
	run = function(cx)
		open_chat_tab(cx, nil)
	end,
})

tern.command({
	id = "chat_split",
	title = "CodeBuddy Chat in Split",
	group = "CodeBuddy",
	icon = "terminal",
	run = function(cx)
		open_chat_split(cx, nil)
	end,
})

tern.command({
	id = "ask",
	title = "Ask CodeBuddy…",
	group = "CodeBuddy",
	icon = "sparkle",
	run = function(cx)
		prompt_and_open(cx, "tab")
	end,
})

tern.command({
	id = "ask_split",
	title = "Ask CodeBuddy in Split…",
	group = "CodeBuddy",
	icon = "sparkle",
	run = function(cx)
		prompt_and_open(cx, "split")
	end,
})

tern.command({
	id = "continue",
	title = "Continue Last CodeBuddy Chat",
	group = "CodeBuddy",
	icon = "clock",
	run = function(cx)
		open_chat_tab(cx, { "--continue" })
	end,
})

tern.command({
	id = "sessions",
	title = "Resume CodeBuddy Session…",
	group = "CodeBuddy",
	icon = "history",
	run = function(cx)
		open_chat_tab(cx, { "--sessions" })
	end,
})

tern.command({
	id = "tui",
	title = "CodeBuddy Terminal UI (TUI)",
	group = "CodeBuddy",
	icon = "terminal",
	run = function(cx)
		open_tui_tab(cx)
	end,
})
