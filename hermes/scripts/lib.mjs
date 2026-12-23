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

export function registerAgent(settings, hermesBin) {
  const next = structuredClone(settings)
  const agents = next.agents && typeof next.agents === 'object' && !Array.isArray(next.agents) ? { ...next.agents } : {}
  const custom = Array.isArray(agents.custom)
    ? agents.custom.filter(entry => !(entry && typeof entry === 'object' && entry.id === AGENT_ID))
    : []
  custom.push({ id: AGENT_ID, name: AGENT_NAME, command: hermesBin, args: ['acp'] })
  agents.custom = custom
  next.agents = agents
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
