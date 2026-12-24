#!/usr/bin/env node
// Install Hermes as a native Tern ACP agent:
//   1. registers custom agent "hermes" in Tern settings.json (via the bundled Tern ACP bridge when supported)
//   2. sets Tern's default agent command (`agent_command`) to `tern acp hermes` unless --no-default
//   3. links this package's Tern companion plugin (`tern plugin link`)
//   4. optional --shell-hook: bare `hermes` in a Tern shell opens native ACP chat.

import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import {
  AGENT_ID,
  BACKUP_SUFFIX,
  STATE_FILE,
  checkHermesAcp,
  checkHermesBridge,
  defaultAgentCommand,
  installShellHook,
  loadSettings,
  registerAgent,
  registerDefaultAgent,
  resolveHermesAcpLaunch,
  resolveHermesBin,
  resolveShellFiles,
  resolveTernBin,
  ternConfigDir,
  writeSettings
} from './lib.mjs'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const args = process.argv.slice(2)
const has = flag => args.includes(flag)
const valueOf = (flag, fallback) => {
  const index = args.indexOf(flag)
  return index >= 0 && args[index + 1] ? args[index + 1] : fallback
}

if (has('--help') || has('-h')) {
  console.log(`Usage: node scripts/install.mjs [options]

Options:
  --hermes <path>   Hermes launcher to register (default: HERMES_BIN, PATH, ~/.local/bin/hermes)
  --shell-hook      Add a Tern-only \`hermes\` shell wrapper to ~/.zshrc and ~/.bashrc
  --no-default      Do not set Tern's default agent command (agent_command) for Ctrl+Shift+A / ⇧⌘A
  --skip-check      Skip \`hermes acp --check\` and bridge preflight checks
  --skip-link       Do not run \`tern plugin link\`
  -h, --help        Show this help`)
  process.exit(0)
}

function run(cmd, cmdArgs, options = {}) {
  const result = spawnSync(cmd, cmdArgs, {
    encoding: 'utf8',
    timeout: 60_000,
    ...options,
    stdio: options.quiet ? ['ignore', 'pipe', 'pipe'] : 'inherit'
  })
  return { ok: result.status === 0, status: result.status, stdout: result.stdout ?? '', stderr: result.stderr ?? '' }
}

const ternBin = resolveTernBin()
if (!ternBin) {
  console.error('Tern CLI was not found on PATH or /Applications/Tern.app. Install Tern first: https://docs.stencil.so/tern/')
  process.exit(1)
}

const hermesBin = resolveHermesBin(valueOf('--hermes'))
if (!hermesBin) {
  console.error('Hermes launcher was not found. Install Hermes, or pass --hermes /path/to/hermes.')
  process.exit(1)
}

if (!has('--skip-check')) {
  const check = checkHermesAcp(hermesBin)
  if (!check.ok) {
    console.error(`${hermesBin} acp --check failed:`)
    console.error(check.output || '(no output)')
    console.error(
      'Enable the ACP extra first:\n  cd ~/.hermes/hermes-agent && python -c "import pm; pm.sync_venv([\'acp\'], explicit=True)"'
    )
    process.exit(1)
  }
}

const bridgePath = join(root, 'tern-plugin', 'acp_bridge.py')
let launch = resolveHermesAcpLaunch(hermesBin, bridgePath)
if (launch.bridge && !has('--skip-check')) {
  const bridgeCheck = checkHermesBridge(launch)
  if (!bridgeCheck.ok) {
    console.warn('[hermes] ACP bridge preflight failed; falling back to plain `hermes acp`:')
    console.warn(bridgeCheck.output || '(no output)')
    launch = { command: hermesBin, args: ['acp'], bridge: false }
  }
}
if (!launch.bridge) {
  console.warn('[hermes] ACP bridge runtime unavailable; registered plain `hermes acp` (cross-surface session list and skill slash dispatch need the bridge).')
}

const configDir = ternConfigDir({ ternBin })
fs.mkdirSync(configDir, { recursive: true })
const settingsPath = join(configDir, 'settings.json')
const statePath = join(configDir, STATE_FILE)

const settings = loadSettings(settingsPath)
const existing = Array.isArray(settings.agents?.custom)
  ? settings.agents.custom.find(entry => entry && entry.id === AGENT_ID) ?? null
  : null

let state = null
if (fs.existsSync(statePath)) {
  try {
    state = JSON.parse(fs.readFileSync(statePath, 'utf8'))
  } catch {
    state = null
  }
}
if (!state || typeof state !== 'object') {
  state = { previousCustomAgent: existing, shellFiles: [] }
}
if (state.previousCustomAgent === undefined) state.previousCustomAgent = existing
if (!Array.isArray(state.shellFiles)) state.shellFiles = []
if (typeof state.previousHadAgentCommand !== 'boolean') {
  state.previousHadAgentCommand = Object.prototype.hasOwnProperty.call(settings, 'agent_command')
  state.previousAgentCommand = settings.agent_command ?? null
}

let nextSettings = registerAgent(settings, { command: launch.command, args: launch.args, env: launch.env })
const agentCommand = defaultAgentCommand()
if (!has('--no-default')) {
  nextSettings = registerDefaultAgent(nextSettings, agentCommand)
  state.appliedAgentCommand = agentCommand
}

writeSettings(settingsPath, nextSettings, { backup: true })
run(ternBin, ['ctl', 'plugins', 'run', 'reload_config'], { quiet: true, timeout: 8000 })
fs.writeFileSync(statePath, JSON.stringify(state, null, 2) + '\n', 'utf8')
console.log(`[tern] Registered custom agent "hermes" (${launch.bridge ? 'Tern ACP bridge' : 'plain hermes acp'}) in ${settingsPath}`)
console.log(`[tern] Backup: ${settingsPath}${BACKUP_SUFFIX}`)
if (!has('--no-default')) {
  console.log(`[tern] Default agent command: ${agentCommand} (Ctrl+Shift+A / ⇧⌘A opens Hermes ACP chat)`)
}

if (!has('--skip-link')) {
  const link = run(ternBin, ['plugin', 'link', join(root, 'tern-plugin')], { quiet: true })
  const text = `${link.stdout}${link.stderr}`.trim()
  if (link.ok) {
    console.log(`[tern] Companion plugin linked: ${text.split('\n').pop() || 'ok'}`)
    run(ternBin, ['plugin', 'reload', 'hermes'], { quiet: true, timeout: 15_000 })
  } else console.warn(`[tern] Could not link companion plugin: ${text || 'unknown error'}`)
}

if (has('--shell-hook')) {
  const files = resolveShellFiles()
  const changed = installShellHook(files)
  for (const file of changed) {
    if (!state.shellFiles.includes(file)) state.shellFiles.push(file)
    console.log(`[shell] Added Tern-only hermes() wrapper in ${file}`)
  }
  if (changed.length === 0 && files.length === 0) {
    console.warn('[shell] No ~/.zshrc or ~/.bashrc found; shell hook not installed')
  }
  fs.writeFileSync(statePath, JSON.stringify(state, null, 2) + '\n', 'utf8')
}

console.log(`
Done. In a Tern pane on this machine:
  - \`tern acp hermes\` (also \`--prompt "…"\`, \`--continue\`, \`--sessions\`)
  - Ctrl+Shift+A / ⇧⌘A (New agent block) opens Hermes when agent_command is set in this window's settings
  - Palette commands "New Hermes Chat" (default chord ctrl+alt+h), "Ask Hermes…", "Continue Last Hermes Chat", "Resume Hermes Session…"
    load in windows on THIS machine. If you connect from another computer (remote host),
    run on the window machine: tern plugin install <path-to-this-repo>/hermes/tern-plugin
    or add to the window machine's settings.json: "agent_command": "tern acp hermes"
  - Slash tips: /sessions opens Tern's native picker (click "All folders" for sessions in other
    directories); /model, /new, /help, /quit are Tern native; Hermes skills (e.g. /sc-search) run directly.

Uninstall: node scripts/uninstall.mjs
`)
