-- Pure-Luau behavioral tests for */tern-plugin/window.luau.
-- Expects `__SOURCES` (agent -> window.luau source string) and `__emit` (result -> ()).
-- Runs unchanged inside standalone `luau` and Tern's embedded window Luau VM.

local passed = 0
local failed = 0
local lines = {}

local function check(cond, msg)
	if not cond then
		error(msg or "assertion failed", 2)
	end
end

local function eq(actual, expected, label)
	if actual ~= expected then
		error(string.format("%s: expected %s, got %s", label or "value", tostring(expected), tostring(actual)), 2)
	end
end

local function load_commands(src, env_vars)
	local chunk, load_err = loadstring("local tern = ...\n" .. src, "window.luau")
	check(chunk ~= nil, "loadstring failed: " .. tostring(load_err))
	local cmds = {}
	local mock_tern = {
		getenv = function(name)
			return (env_vars or {})[name]
		end,
		fs = {
			exists = function(p)
				local want = (env_vars or {}).__settings_in
				return type(want) == "string" and p == (want .. "/settings.json")
			end,
		},
		command = function(def)
			check(type(def.id) == "string" and type(def.run) == "function", "command needs string id and run fn")
			cmds[def.id] = def
		end,
	}
	local ok, err = pcall(chunk, mock_tern)
	check(ok, "window.luau execution failed: " .. tostring(err))
	return cmds
end

local function make_cx(opts)
	opts = opts or {}
	local calls = { new_tab = {}, split = {}, toasts = {}, prompts = {} }
	local self_cx = nil
	local function focused_cx_cwd()
		if opts.cwd == nil then
			return nil
		end
		return opts.cwd
	end

	local cx = {
		session = {
			focused = function()
				if opts.no_focus then
					return nil
				end
				return opts.focused or 11
			end,
			pane = function()
				return { cwd = focused_cx_cwd() }
			end,
		},
		layout = {
			new_tab = function(_, spec)
				table.insert(calls.new_tab, spec)
				if opts.new_tab_error then
					error(opts.new_tab_error, 0)
				end
				if opts.new_tab_nil then
					return nil
				end
				return 101
			end,
			split = function(_, target, dir, spec)
				table.insert(calls.split, { target = target, dir = dir, spec = spec })
				if opts.split_error then
					error(opts.split_error, 0)
				end
				if opts.split_nil then
					return nil
				end
				return 202
			end,
		},
		toast = function(_, level, title, sub)
			table.insert(calls.toasts, { level = level, title = title, sub = sub })
		end,
		prompt = function(_, def)
			table.insert(calls.prompts, def)
			return {
				next = function(_, cb)
					local fresh = opts.fresh_cx or self_cx
					cb(opts.prompt_text, opts.prompt_err, fresh)
				end,
			}
		end,
	}
	if opts.session_host ~= nil or opts.local_host_id ~= nil then
		local local_id = opts.local_host_id or 0
		cx.hosts = {
			list = function()
				return { { id = local_id, kind = "local" }, { id = 99, kind = "remote" } }
			end,
		}
		cx.sessions = {
			current = function()
				return { host = opts.session_host or local_id }
			end,
		}
	end
	self_cx = cx
	return cx, calls
end

local function register_case(agent, src, label, opts, run)
	local name = agent .. "." .. label
	local cmds = load_commands(src, opts.env or { TERN_EXE = "/usr/local/bin/tern", HOME = "/home/tester" })
	check(type(cmds[opts.cmd]) == "table", "missing registered command: " .. opts.cmd)
	local cx, calls = make_cx(opts)
	if opts.build_fresh then
		local fresh, fresh_calls = make_cx(opts.build_fresh)
		opts.fresh_cx = fresh
		opts.fresh_calls = fresh_calls
	end
	cmds[opts.cmd].run(cx)
	local ok, err = pcall(run, cx, calls, cmds, opts)
	if not ok then
		failed += 1
		table.insert(lines, "not ok - " .. name .. ": " .. tostring(err))
	else
		passed += 1
		table.insert(lines, "ok - " .. name)
	end
end

local AGENTS = {
	{ id = "codebuddy", tui_cmd = "plain codebuddy" },
	{ id = "hermes", tui_cmd = "plain hermes chat" },
}

for _, a in ipairs(AGENTS) do
	local src = __SOURCES[a.id]
	if type(src) == "string" then

	register_case(a.id, src, "chat opens one ACP tab in focused cwd", { cmd = "chat", cwd = "/work/proj" }, function(_, calls)
		eq(#calls.new_tab, 1, "new_tab count")
		eq(#calls.split, 0, "split count")
		eq(#calls.toasts, 0, "toast count")
		eq(calls.new_tab[1].cwd, "/work/proj", "launch cwd")
		check(string.find(calls.new_tab[1].command, "acp " .. a.id, 1, true) ~= nil, "command should contain acp " .. a.id)
	end)

	register_case(a.id, src, "chat reports new_tab error via toast", { cmd = "chat", new_tab_error = "boom" }, function(_, calls)
		eq(#calls.toasts, 1, "toast count")
		eq(calls.toasts[1].level, "error", "toast level")
	end)

	register_case(a.id, src, "chat reports nil new_tab result via toast", { cmd = "chat", new_tab_nil = true }, function(_, calls)
		eq(#calls.toasts, 1, "toast count for nil new_tab")
		eq(calls.toasts[1].level, "error", "toast level")
	end)

	register_case(a.id, src, "chat_split splits right of focused pane", { cmd = "chat_split", focused = 33, cwd = "/cwd" }, function(_, calls)
		eq(#calls.split, 1, "split count")
		eq(calls.split[1].target, 33, "split target")
		eq(calls.split[1].dir, "right", "split dir")
		eq(calls.split[1].spec.cwd, "/cwd", "split cwd")
		eq(#calls.new_tab, 0, "new_tab count")
	end)

	register_case(a.id, src, "chat_split reports nil split result via toast", { cmd = "chat_split", split_nil = true }, function(_, calls)
		eq(#calls.split, 1, "split count")
		eq(#calls.new_tab, 0, "new_tab count")
		eq(#calls.toasts, 1, "toast count")
		eq(calls.toasts[1].level, "error", "toast level")
	end)

	register_case(a.id, src, "chat_split falls back to tab without focus", { cmd = "chat_split", no_focus = true }, function(_, calls)
		eq(#calls.split, 0, "split count")
		eq(#calls.new_tab, 1, "new_tab count")
		eq(#calls.toasts, 0, "toast count")
	end)

	register_case(a.id, src, "ask prompts then opens one tab with --prompt", { cmd = "ask", prompt_text = "fix bug" }, function(_, calls)
		eq(#calls.prompts, 1, "prompt count")
		eq(#calls.new_tab, 1, "new_tab count")
		eq(#calls.split, 0, "split count")
		check(string.find(calls.new_tab[1].command, "--prompt", 1, true) ~= nil and string.find(calls.new_tab[1].command, "fix bug", 1, true) ~= nil, "missing --prompt argument: " .. calls.new_tab[1].command)
	end)

	register_case(a.id, src, "ask ignores empty prompt input", { cmd = "ask", prompt_text = "" }, function(_, calls)
		eq(#calls.new_tab, 0, "new_tab count")
		eq(#calls.split, 0, "split count")
	end)

	register_case(a.id, src, "ask ignores cancelled prompt (nil)", { cmd = "ask", prompt_text = nil }, function(_, calls)
		eq(#calls.new_tab, 0, "new_tab count")
		eq(#calls.split, 0, "split count")
	end)

	register_case(a.id, src, "ask shell-quotes single quotes in prompt", { cmd = "ask", prompt_text = "it's broken" }, function(_, calls)
		eq(#calls.new_tab, 1, "new_tab count")
		check(string.find(calls.new_tab[1].command, "'it'\\''s broken'", 1, true) ~= nil, "bad quoting: " .. calls.new_tab[1].command)
	end)

	register_case(a.id, src, "ask_split opens ONLY a split and no extra tab", { cmd = "ask_split", prompt_text = "review this", focused = 21 }, function(_, calls)
		eq(#calls.prompts, 1, "prompt count")
		eq(#calls.split, 1, "split count")
		eq(calls.split[1].target, 21, "split target")
		eq(calls.split[1].dir, "right", "split dir")
		eq(#calls.new_tab, 0, "new_tab count (must not also open a tab)")
		eq(#calls.toasts, 0, "toast count")
		check(string.find(calls.split[1].spec.command, "--prompt", 1, true) ~= nil and string.find(calls.split[1].spec.command, "review this", 1, true) ~= nil, "missing --prompt in split command: " .. calls.split[1].spec.command)
	end)

	register_case(a.id, src, "ask_split surfaces split error without opening fallback tab", { cmd = "ask_split", prompt_text = "hi", split_error = "no room" }, function(_, calls)
		eq(#calls.split, 1, "split count")
		eq(#calls.new_tab, 0, "new_tab count")
		eq(#calls.toasts, 1, "toast count")
		eq(calls.toasts[1].level, "error", "toast level")
	end)

	register_case(a.id, src, "ask_split surfaces nil split result without opening fallback tab", { cmd = "ask_split", prompt_text = "hi", split_nil = true }, function(_, calls)
		eq(#calls.split, 1, "split count")
		eq(#calls.new_tab, 0, "new_tab count")
		eq(#calls.toasts, 1, "toast count")
		eq(calls.toasts[1].level, "error", "toast level")
	end)

	register_case(a.id, src, "ask_split falls back to tab when prompt context has no focused pane", { cmd = "ask_split", prompt_text = "hi", no_focus = true }, function(_, calls)
		eq(#calls.split, 0, "split count")
		eq(#calls.new_tab, 1, "new_tab count")
		eq(#calls.toasts, 0, "toast count")
	end)

	register_case(a.id, src, "ask_split uses fresh prompt context for focus", { cmd = "ask_split", prompt_text = "hi", build_fresh = { focused = 77 } }, function(_, calls, _, opts)
		eq(#calls.split, 0, "original cx split count")
		eq(#calls.new_tab, 0, "original cx new_tab count")
		eq(#opts.fresh_calls.split, 1, "fresh cx split count")
		eq(opts.fresh_calls.split[1].target, 77, "fresh cx split target")
		eq(#opts.fresh_calls.new_tab, 0, "fresh cx new_tab count")
	end)

	register_case(a.id, src, "continue passes --continue", { cmd = "continue" }, function(_, calls)
		eq(#calls.new_tab, 1, "new_tab count")
		check(string.find(calls.new_tab[1].command, "--continue", 1, true) ~= nil, "missing --continue")
	end)

	register_case(a.id, src, "sessions passes --sessions", { cmd = "sessions" }, function(_, calls)
		eq(#calls.new_tab, 1, "new_tab count")
		check(string.find(calls.new_tab[1].command, "--sessions", 1, true) ~= nil, "missing --sessions")
	end)

	register_case(a.id, src, "tui opens plain terminal tab", { cmd = "tui", cwd = "/work" }, function(_, calls)
		eq(#calls.new_tab, 1, "new_tab count")
		eq(#calls.toasts, 0, "toast count")
		check(string.find(calls.new_tab[1].command, a.tui_cmd, 1, true) ~= nil, "missing TUI command: " .. calls.new_tab[1].command)
	end)

	register_case(a.id, src, "tui reports new_tab error via toast", { cmd = "tui", new_tab_error = "tui boom" }, function(_, calls)
		eq(#calls.toasts, 1, "toast count for tui error")
		eq(calls.toasts[1].level, "error", "toast level")
	end)

	register_case(a.id, src, "tui reports nil new_tab result via toast", { cmd = "tui", new_tab_nil = true }, function(_, calls)
		eq(#calls.toasts, 1, "toast count for tui nil new_tab")
		eq(calls.toasts[1].level, "error", "toast level")
	end)
	end
end

if type(__SOURCES.hermes) == "string" then
	register_case("hermes", __SOURCES.hermes, "remote chat runs plain host tern without client HOME or TERN_EXE", {
		cmd = "chat",
		cwd = "/work/proj",
		session_host = 99,
		local_host_id = 0,
		env = { TERN_EXE = "/Applications/Tern.app/Contents/MacOS/tern", HOME = "/Users/mac-client" },
	}, function(_, calls, cmds)
		eq(calls.new_tab[1].command, "tern acp hermes", "remote chat command")
		check(type(cmds.chat.keys) == "table" and #cmds.chat.keys >= 1, "chat should have a default key chord")
	end)

	register_case("hermes", __SOURCES.hermes, "remote tui runs plain host tern without client HOME or TERN_EXE", {
		cmd = "tui",
		cwd = "/work",
		session_host = 99,
		local_host_id = 0,
		env = { TERN_EXE = "/Applications/Tern.app/Contents/MacOS/tern", HOME = "/Users/mac-client" },
	}, function(_, calls)
		eq(calls.new_tab[1].command, "tern plain hermes chat", "remote tui command")
	end)

	register_case("hermes", __SOURCES.hermes, "local chat points TERN_CONFIG_DIR at window config and uses host tern on PATH", {
		cmd = "chat",
		cwd = "/work/proj",
		session_host = 0,
		local_host_id = 0,
		env = { TERN_EXE = "/Applications/Tern.app/Contents/MacOS/tern", HOME = "/Users/me", __settings_in = "/Users/me/Library/Application Support/Tern" },
	}, function(_, calls)
		eq(calls.new_tab[1].command, "env TERN_CONFIG_DIR='/Users/me/Library/Application Support/Tern' tern acp hermes", "local chat command")
	end)
end

table.insert(lines, string.format("SUMMARY %d passed, %d failed", passed, failed))
__emit(table.concat(lines, "\n") .. "\n")
