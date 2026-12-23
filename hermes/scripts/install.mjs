#!/usr/bin/env node
// Install Hermes as a native Tern ACP agent:
//   1. registers custom agent "hermes" -> `<hermes> acp` in Tern settings.json
//   2. links this package's Tern companion plugin (`tern plugin link`)
//   3. optional --shell-hook: bare `hermes` in a Tern shell opens native ACP chat.

import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import {
  AGENT_ID,
  BACKUP_SUFFIX,
  STATE_FILE,
  checkHermesAcp,
  installShellHook,
  loadSettings,
  registerAgent,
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
  --skip-check      Skip \`hermes acp --check\`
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

writeSettings(settingsPath, registerAgent(settings, hermesBin), { backup: true })
run(ternBin, ['ctl', 'plugins', 'run', 'reload_config'], { quiet: true, timeout: 8000 })
fs.writeFileSync(statePath, JSON.stringify(state, null, 2) + '\n', 'utf8')
console.log(`[tern] Registered custom agent "hermes" -> ${hermesBin} acp`)
console.log(`[tern] Settings: ${settingsPath} (backup: ${settingsPath}${BACKUP_SUFFIX})`)

if (!has('--skip-link')) {
  const link = run(ternBin, ['plugin', 'link', join(root, 'tern-plugin')], { quiet: true })
  const text = `${link.stdout}${link.stderr}`.trim()
  if (link.ok) console.log(`[tern] Companion plugin linked: ${text.split('\n').pop() || 'ok'}`)
  else console.warn(`[tern] Could not link companion plugin: ${text || 'unknown error'}`)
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
Done. Open Tern:
  - Run \`tern acp hermes\` in a Tern pane
  - Or use the command palette: "New Hermes Chat", "Ask Hermes…", "Continue Last Hermes Chat", "Resume Hermes Session…"
  - Or inside Tern shell: tern acp hermes [--prompt "…"] [--continue] [--sessions]
  - Classic TUI: tern plain hermes chat
Uninstall: node scripts/uninstall.mjs
`)
