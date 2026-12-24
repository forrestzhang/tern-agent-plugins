#!/usr/bin/env node
// Remove the Hermes native Tern integration installed by scripts/install.mjs.

import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import { dirname, join } from 'node:path'

import {
  PLUGIN_ID,
  STATE_FILE,
  loadSettings,
  removeAgent,
  removeDefaultAgent,
  resolveTernBin,
  ternConfigDir,
  uninstallShellHook,
  writeSettings
} from './lib.mjs'

const ternBin = resolveTernBin()
const configDir = ternConfigDir({ ternBin })
const settingsPath = join(configDir, 'settings.json')
const statePath = join(configDir, STATE_FILE)

let state = { previousCustomAgent: null, shellFiles: [] }
if (fs.existsSync(statePath)) {
  try {
    state = { ...state, ...JSON.parse(fs.readFileSync(statePath, 'utf8')) }
  } catch {
    // ignore corrupt state; still remove the agent
  }
}

if (fs.existsSync(settingsPath)) {
  const settings = loadSettings(settingsPath)
  const next = removeDefaultAgent(removeAgent(settings, state.previousCustomAgent), state)
  writeSettings(settingsPath, next, { backup: false })
  if (ternBin) spawnSync(ternBin, ['ctl', 'plugins', 'run', 'reload_config'], { encoding: 'utf8', timeout: 8000, stdio: ['ignore', 'pipe', 'pipe'] })
  console.log(`[tern] Removed custom agent "hermes" from ${settingsPath}`)
  if (next.agent_command !== settings.agent_command) {
    console.log('[tern] Restored previous agent_command')
  }
}

if (ternBin) {
  const unlink = spawnSync(ternBin, ['plugin', 'unlink', PLUGIN_ID], {
    encoding: 'utf8',
    timeout: 15_000,
    stdio: ['ignore', 'pipe', 'pipe']
  })
  if (unlink.status === 0) console.log(`[tern] Companion plugin unlinked (${PLUGIN_ID})`)
  else {
    const pathFile = join(configDir, 'plugins', `${PLUGIN_ID}.path`)
    if (fs.existsSync(pathFile)) {
      fs.rmSync(pathFile, { force: true })
      console.log(`[tern] Removed plugin link ${pathFile}`)
    }
  }
}

// Only remove wrappers from rc files recorded when this install added them.
const shellFiles = [...new Set(state.shellFiles ?? [])]
const changed = uninstallShellHook(shellFiles)
for (const file of changed) console.log(`[shell] Removed Tern-only hermes() wrapper from ${file}`)

if (fs.existsSync(statePath)) {
  fs.rmSync(statePath, { force: true })
  console.log('[tern] Removed install state')
}

console.log('Uninstalled Hermes for Tern. Tern settings backup is left at settings.json' + '.hermes-tern.bak')
