// Shared helpers for installing Hermes as a native Tern ACP agent.
// Kept dependency-free and importable from tests.

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'

export const AGENT_ID = 'hermes'
export const AGENT_NAME = 'Hermes'
export const PLUGIN_ID = 'hermes'
export const STATE_FILE = 'hermes-tern-install.json'
export const BACKUP_SUFFIX = '.hermes-tern.bak'
export const SHELL_BEGIN = '# >>> hermes-tern acp >>>'
export const SHELL_END = '# <<< hermes-tern acp <<<'
export const DEFAULT_AGENT_COMMAND = 'tern acp hermes'

function shellQuote(value) {
  return "'" + String(value).replace(/'/g, "'\\''") + "'"
}

export function defaultAgentCommand(env = process.env) {
  const configDir = env.TERN_CONFIG_DIR && String(env.TERN_CONFIG_DIR).trim()
  return configDir ? `TERN_CONFIG_DIR=${shellQuote(configDir)} ${DEFAULT_AGENT_COMMAND}` : DEFAULT_AGENT_COMMAND
}

// Spliced AFTER `hermes_bootstrap` (which syncs the runtime for the root HERMES_HOME) and BEFORE the
// bridge script runs (mirrors hermes_cli.main._apply_profile_override ordering). Flat top-level statements only.
const PROFILE_HOME_POSTLUDE = [
  "from pathlib import Path as _P",
  "_argv = sys.argv[1:]",
  "_pi = next((_i for _i, _a in enumerate(_argv) if _a in ('-p', '--profile') or _a.startswith('--profile=')), -1)",
  "_p = (None if _pi < 0 else (_argv[_pi + 1] if _argv[_pi] in ('-p', '--profile') and _pi + 1 < len(_argv) else _argv[_pi].split('=', 1)[1]))",
  "_env_home = os.environ.get('HERMES_HOME', '').strip()",
  "_root = (_P(_env_home).parent.parent if _P(_env_home).parent.name == 'profiles' else _P(_env_home)) if _env_home else (_P.home() / '.hermes')",
  "_ap = _root / 'active_profile'",
  "_sticky = (_ap.read_bytes().decode('utf-8-sig', 'ignore').strip() if _ap.is_file() else '')",
  "_prof = _p if _p is not None else _sticky",
  "_prof_dir = (_root / 'profiles' / _prof) if _prof and _prof != 'default' else _root",
  "os.environ['HERMES_HOME'] = str(_prof_dir) if _prof_dir.is_dir() else str(_root)"
].join('\n')

export function buildBridgeCommand(runtimeCommand, bridgePath) {
  if (!Array.isArray(runtimeCommand)) return null
  const cIndex = runtimeCommand.indexOf('-c')
  if (cIndex < 1 || typeof runtimeCommand[cIndex + 1] !== 'string' || typeof runtimeCommand[0] !== 'string') return null
  let code = runtimeCommand[cIndex + 1]
  const moduleCall = /runpy\.run_module\([^()]*\)/
  if (!moduleCall.test(code) || !/\bimport hermes_bootstrap\b/.test(code)) return null
  code = code.replace(moduleCall, `${PROFILE_HOME_POSTLUDE}\nrunpy.run_path(${JSON.stringify(bridgePath)}, run_name='__main__')`)
  const flags = runtimeCommand.slice(1, cIndex).filter(f => f !== '-B')
  return {
    command: runtimeCommand[0],
    args: [...flags, '-B', '-c', code]
  }
}

export function hermesRootHome(env = process.env) {
  const homeDir = env.HOME || os.homedir()
  const raw = String(env.HERMES_HOME ?? '').trim()
  const expanded = raw.startsWith('~/') ? path.join(homeDir, raw.slice(2)) : raw
  const resolved = expanded ? path.resolve(expanded) : path.join(homeDir, '.hermes')
  return path.basename(path.dirname(resolved)) === 'profiles' ? path.dirname(path.dirname(resolved)) : resolved
}

export function resolveHermesAcpLaunch(hermesBin, bridgePath, { run = spawnSync, env = process.env } = {}) {
  const fallback = { command: hermesBin, args: ['acp'], bridge: false }
  if (!hermesBin || !bridgePath || !fs.existsSync(bridgePath)) return fallback
  const result = run(hermesBin, ['--print-runtime-command', '--module', 'acp_adapter.entry'], {
    encoding: 'utf8',
    timeout: 30_000,
    env: { ...env, PYTHONDONTWRITEBYTECODE: '1' }
  })
  if (result.status !== 0) return fallback
  try {
    const parsed = JSON.parse(String(result.stdout ?? '').trim())
    const launch = buildBridgeCommand(parsed, bridgePath)
    // Pin the root data home for hermes_bootstrap (its runtime venv belongs to the root home, not a
    // profile dir or a scratch HOME). The postlude then switches HERMES_HOME to the active profile.
    return launch ? { ...launch, env: { HERMES_HOME: hermesRootHome(env) }, bridge: true } : fallback
  } catch {
    return fallback
  }
}

export function checkHermesBridge(launch, run = spawnSync) {
  const result = run(launch.command, [...launch.args, '--check'], { encoding: 'utf8', timeout: 30_000 })
  const output = [String(result.stdout ?? ''), String(result.stderr ?? '')].filter(Boolean).join('\n').trim()
  return { ok: result.status === 0, output }
}

function isExecutable(file) {
  if (typeof file !== 'string' || file.trim() === '') return false
  try {
    const stat = fs.statSync(file)
    if (!stat.isFile()) return false
    fs.accessSync(file, fs.constants.X_OK)
    return true
  } catch {
    return false
  }
}

export function findExecutable(name, env = process.env) {
  const dirs = String(env.PATH ?? '')
    .split(path.delimiter)
    .filter(Boolean)
  const suffixes = process.platform === 'win32' ? ['', '.exe', '.cmd', '.bat'] : ['']
  for (const dir of dirs) {
    for (const suffix of suffixes) {
      const candidate = path.join(dir, name + suffix)
      if (isExecutable(candidate)) return candidate
    }
  }
  return undefined
}

export function resolveTernBin(env = process.env, platform = process.platform) {
  if (env.TERN_EXE && isExecutable(env.TERN_EXE)) return env.TERN_EXE
  const onPath = findExecutable('tern', env)
  if (onPath) return onPath
  if (platform === 'darwin') {
    const appBin = '/Applications/Tern.app/Contents/MacOS/tern'
    if (isExecutable(appBin)) return appBin
  }
  return undefined
}

export function resolveHermesBin(explicit, env = process.env) {
  const home = env.HOME || os.homedir()
  const candidates = [explicit, env.HERMES_BIN]
  const onPath = findExecutable('hermes', env)
  if (onPath) candidates.push(onPath)
  candidates.push(
    path.join(home, '.local', 'bin', 'hermes'),
    path.join(home, '.hermes', 'hermes-agent', '.hermes', 'bin', 'hermes')
  )
  for (const candidate of candidates) {
    if (!candidate) continue
    const expanded = candidate.startsWith('~/') ? path.join(home, candidate.slice(2)) : candidate
    if (isExecutable(expanded)) return expanded
  }
  return undefined
}

export function defaultConfigDir(env = process.env, platform = process.platform) {
  const home = env.HOME || os.homedir()
  if (platform === 'darwin') return path.join(home, 'Library', 'Application Support', 'Tern')
  const configHome = env.XDG_CONFIG_HOME || path.join(home, '.config')
  return path.join(configHome, platform === 'win32' ? 'Tern' : 'tern')
}

export function ternConfigDir({ ternBin, env = process.env, platform = process.platform, run = spawnSync } = {}) {
  if (env.TERN_CONFIG_DIR) return env.TERN_CONFIG_DIR
  if (ternBin) {
    const result = run(ternBin, ['plugin', 'dir'], { encoding: 'utf8', timeout: 15_000 })
    const out = String(result.stdout ?? '')
      .trim()
      .split('\n')
      .map(line => line.trim())
      .filter(Boolean)
      .pop()
    if (result.status === 0 && out) return path.dirname(out)
  }
  return defaultConfigDir(env, platform)
}

export function loadSettings(settingsPath) {
  if (!fs.existsSync(settingsPath)) return {}
  let value
  try {
    value = JSON.parse(fs.readFileSync(settingsPath, 'utf8'))
  } catch (error) {
    throw new Error(`cannot parse ${settingsPath}: ${error instanceof Error ? error.message : String(error)}`)
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error(`${settingsPath} is not a JSON object`)
  }
  return value
}

export function writeSettings(settingsPath, settings, { backup = false } = {}) {
  fs.mkdirSync(path.dirname(settingsPath), { recursive: true })
  if (backup && fs.existsSync(settingsPath)) {
    fs.copyFileSync(settingsPath, settingsPath + BACKUP_SUFFIX)
  }
  const tmp = `${settingsPath}.tmp-${process.pid}`
  fs.writeFileSync(tmp, JSON.stringify(settings, null, 2) + '\n', 'utf8')
  fs.renameSync(tmp, settingsPath)
}

export function registerAgent(settings, hermesLaunch) {
  const next = structuredClone(settings)
  const agents = next.agents && typeof next.agents === 'object' && !Array.isArray(next.agents) ? { ...next.agents } : {}
  const custom = Array.isArray(agents.custom)
    ? agents.custom.filter(entry => !(entry && typeof entry === 'object' && entry.id === AGENT_ID))
    : []
  const entry = typeof hermesLaunch === 'string'
    ? { id: AGENT_ID, name: AGENT_NAME, command: hermesLaunch, args: ['acp'] }
    : { id: AGENT_ID, name: AGENT_NAME, command: hermesLaunch.command, args: [...hermesLaunch.args] }
  if (typeof hermesLaunch === 'object' && hermesLaunch.env && Object.keys(hermesLaunch.env).length > 0) {
    entry.env = { ...hermesLaunch.env }
  }
  custom.push(entry)
  agents.custom = custom
  next.agents = agents
  return next
}

export function registerDefaultAgent(settings, agentCommand = DEFAULT_AGENT_COMMAND) {
  const next = structuredClone(settings)
  next.agent_command = agentCommand
  return next
}

export function removeDefaultAgent(settings, state = {}) {
  const next = structuredClone(settings)
  if (!state.appliedAgentCommand || next.agent_command !== state.appliedAgentCommand) return next
  if (state.previousHadAgentCommand && state.previousAgentCommand !== undefined) {
    next.agent_command = state.previousAgentCommand
  } else {
    delete next.agent_command
  }
  return next
}

export function removeAgent(settings, previousAgent = null) {
  const next = structuredClone(settings)
  if (!next.agents || typeof next.agents !== 'object' || Array.isArray(next.agents)) return next
  const custom = Array.isArray(next.agents.custom)
    ? next.agents.custom.filter(entry => !(entry && typeof entry === 'object' && entry.id === AGENT_ID))
    : []
  if (previousAgent && typeof previousAgent === 'object' && !custom.some(entry => entry && entry.id === AGENT_ID)) {
    custom.push(previousAgent)
  }
  next.agents = { ...next.agents, custom }
  return next
}

export function checkHermesAcp(hermesBin, run = spawnSync) {
  const result = run(hermesBin, ['acp', '--check'], { encoding: 'utf8', timeout: 30_000 })
  const output = [String(result.stdout ?? ''), String(result.stderr ?? '')].filter(Boolean).join('\n').trim()
  return { ok: result.status === 0, output }
}

export function shellBlock() {
  return `${SHELL_BEGIN}
hermes() {
  if [ "\${TERM_PROGRAM:-}" = "tern" ] && [ "\${HERMES_TERN_TUI:-0}" != "1" ] && [ "$#" -eq 0 ]; then
    command "\${TERN_EXE:-tern}" acp hermes
  else
    command hermes "$@"
  fi
}
${SHELL_END}`
}

function markerPattern() {
  const escape = value => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return new RegExp(`${escape(SHELL_BEGIN)}[\\s\\S]*?${escape(SHELL_END)}`)
}

export function installShellHook(files) {
  const changed = []
  const block = shellBlock()
  for (const file of files) {
    if (!fs.existsSync(file)) continue
    const body = fs.readFileSync(file, 'utf8')
    const pattern = markerPattern()
    const next = pattern.test(body)
      ? body.replace(pattern, block)
      : `${body.trimEnd()}\n\n${block}\n`
    if (next !== body) {
      fs.writeFileSync(file, next, 'utf8')
      changed.push(file)
    }
  }
  return changed
}

export function uninstallShellHook(files) {
  const changed = []
  const pattern = markerPattern()
  for (const file of files) {
    if (!fs.existsSync(file)) continue
    const body = fs.readFileSync(file, 'utf8')
    if (!pattern.test(body)) continue
    const next = body.replace(pattern, '').replace(/\n{3,}/g, '\n\n').trimEnd() + '\n'
    fs.writeFileSync(file, next, 'utf8')
    changed.push(file)
  }
  return changed
}

export function resolveShellFiles(env = process.env) {
  const home = env.HOME || os.homedir()
  return [path.join(home, '.zshrc'), path.join(home, '.bashrc')].filter(file => fs.existsSync(file))
}
