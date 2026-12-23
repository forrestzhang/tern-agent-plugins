import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, it } from 'node:test'

import {
  AGENT_ID,
  BACKUP_SUFFIX,
  SHELL_BEGIN,
  SHELL_END,
  checkHermesAcp,
  findExecutable,
  installShellHook,
  loadSettings,
  registerAgent,
  removeAgent,
  resolveHermesBin,
  ternConfigDir,
  uninstallShellHook,
  writeSettings
} from '../scripts/lib.mjs'

function tempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'hermes-tern-install-'))
}

function makeExecutable(file, body = '#!/bin/sh\nexit 0\n') {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, body, 'utf8')
  fs.chmodSync(file, 0o755)
  return file
}

describe('custom agent registration', () => {
  it('adds hermes while preserving other custom agents and settings', () => {
    const settings = {
      theme: 'dark',
      agents: {
        auto_acp: true,
        custom: [
          { id: 'codebuddy', name: 'CodeBuddy', command: '/bin/node', args: ['/tmp/cb.mjs'] },
          { id: 'hermes', name: 'Old Hermes', command: '/old/hermes', args: [] }
        ]
      }
    }
    const next = registerAgent(settings, '/Users/me/.local/bin/hermes')
    assert.equal(next.theme, 'dark')
    assert.equal(next.agents.auto_acp, true)
    const hermes = next.agents.custom.filter(entry => entry.id === AGENT_ID)
    assert.equal(hermes.length, 1)
    assert.deepEqual(hermes[0], {
      id: 'hermes',
      name: 'Hermes',
      command: '/Users/me/.local/bin/hermes',
      args: ['acp']
    })
    assert.ok(next.agents.custom.some(entry => entry.id === 'codebuddy'))
    // original object is untouched
    assert.equal(settings.agents.custom[1].command, '/old/hermes')
  })

  it('creates agents.custom when missing', () => {
    const next = registerAgent({}, '/bin/hermes')
    assert.deepEqual(next.agents.custom, [
      { id: 'hermes', name: 'Hermes', command: '/bin/hermes', args: ['acp'] }
    ])
  })

  it('removes only hermes and restores a previous entry', () => {
    const previous = { id: 'hermes', name: 'Custom Hermes', command: '/custom/hermes', args: ['acp', '--yolo'] }
    const settings = {
      agents: {
        custom: [
          { id: 'codebuddy', name: 'CodeBuddy', command: '/bin/node', args: [] },
          { id: 'hermes', name: 'Hermes', command: '/bin/hermes', args: ['acp'] }
        ]
      }
    }
    const removed = removeAgent(settings, null)
    assert.deepEqual(removed.agents.custom.map(entry => entry.id), ['codebuddy'])
    const restored = removeAgent(settings, previous)
    assert.deepEqual(restored.agents.custom.map(entry => entry.id), ['codebuddy', 'hermes'])
    assert.equal(restored.agents.custom[1].command, '/custom/hermes')
  })
})

describe('executable discovery', () => {
  it('finds an executable on PATH and ignores non-executable files', () => {
    const dir = tempDir()
    const bin = path.join(dir, 'hermes')
    makeExecutable(bin)
    fs.writeFileSync(path.join(dir, 'not-here'), 'x', 'utf8')
    const env = { PATH: dir }
    assert.equal(findExecutable('hermes', env), bin)
    assert.equal(findExecutable('not-here', env), undefined)
  })

  it('resolves explicit, HERMES_BIN and common locations', () => {
    const dir = tempDir()
    const explicit = makeExecutable(path.join(dir, 'explicit-hermes'))
    const envBin = makeExecutable(path.join(dir, 'env-hermes'))
    const home = path.join(dir, 'home')
    const defaultBin = makeExecutable(path.join(home, '.local', 'bin', 'hermes'))
    assert.equal(resolveHermesBin(explicit, { HOME: home, PATH: '' }), explicit)
    assert.equal(resolveHermesBin(undefined, { HOME: home, PATH: '', HERMES_BIN: envBin }), envBin)
    assert.equal(resolveHermesBin(undefined, { HOME: home, PATH: '' }), defaultBin)
    assert.equal(resolveHermesBin(undefined, { HOME: path.join(dir, 'empty'), PATH: '' }), undefined)
  })

  it('checks the ACP extra with `hermes acp --check`', () => {
    const missing = checkHermesAcp('/bin/hermes', () => ({ status: 1, stdout: '', stderr: 'no acp' }))
    assert.equal(missing.ok, false)
    assert.equal(missing.output, 'no acp')
    const ok = checkHermesAcp('/bin/hermes', () => ({ status: 0, stdout: 'Hermes ACP check OK', stderr: '' }))
    assert.equal(ok.ok, true)
  })
})

describe('Tern config location', () => {
  it('prefers TERN_CONFIG_DIR and parses `tern plugin dir` output', () => {
    assert.equal(ternConfigDir({ env: { TERN_CONFIG_DIR: '/tmp/custom' } }), '/tmp/custom')
    const dir = ternConfigDir({
      ternBin: '/Applications/Tern.app/Contents/MacOS/tern',
      env: { HOME: '/tmp/empty' },
      run: () => ({ status: 0, stdout: '/Users/me/Library/Application Support/Tern/plugins\n' })
    })
    assert.equal(dir, '/Users/me/Library/Application Support/Tern')
  })

  it('falls back to the platform config directory', () => {
    const mac = ternConfigDir({ env: { HOME: '/Users/me' }, platform: 'darwin', run: () => ({ status: 1, stdout: '' }) })
    assert.equal(mac, '/Users/me/Library/Application Support/Tern')
    const linux = ternConfigDir({
      env: { HOME: '/home/me', XDG_CONFIG_HOME: '/home/me/.xdg' },
      platform: 'linux',
      run: () => ({ status: 1, stdout: '' })
    })
    assert.equal(linux, '/home/me/.xdg/tern')
  })
})

describe('settings io', () => {
  it('reads and writes JSON with an optional backup', () => {
    const dir = tempDir()
    const settingsPath = path.join(dir, 'settings.json')
    fs.writeFileSync(settingsPath, '{"a":1}\n', 'utf8')
    assert.deepEqual(loadSettings(settingsPath), { a: 1 })
    writeSettings(settingsPath, { a: 2 }, { backup: true })
    assert.deepEqual(loadSettings(settingsPath), { a: 2 })
    assert.equal(fs.readFileSync(settingsPath + BACKUP_SUFFIX, 'utf8'), '{"a":1}\n')
    assert.ok(fs.readFileSync(settingsPath, 'utf8').endsWith('\n'))
    assert.equal(loadSettings(path.join(dir, 'missing.json')).constructor, Object)
  })

  it('rejects invalid settings files', () => {
    const dir = tempDir()
    const broken = path.join(dir, 'settings.json')
    fs.writeFileSync(broken, '{ not json', 'utf8')
    assert.throws(() => loadSettings(broken), /cannot parse/)
  })
})

describe('shell hook', () => {
  it('appends, replaces idempotently and removes the Tern-only wrapper', () => {
    const dir = tempDir()
    const rc = path.join(dir, '.zshrc')
    fs.writeFileSync(rc, 'export PATH=/bin:$PATH\n', 'utf8')

    const first = installShellHook([rc])
    assert.deepEqual(first, [rc])
    const body = fs.readFileSync(rc, 'utf8')
    assert.ok(body.includes(SHELL_BEGIN))
    assert.ok(body.includes(SHELL_END))
    assert.ok(body.includes('acp hermes'))
    assert.ok(body.includes('TERM_PROGRAM:-}" = "tern"'))
    assert.ok(body.includes('"$#" -eq 0'))

    const second = installShellHook([rc])
    assert.deepEqual(second, [])
    assert.equal(fs.readFileSync(rc, 'utf8'), body)
    assert.equal(body.split(SHELL_BEGIN).length, 2)

    const removed = uninstallShellHook([rc])
    assert.deepEqual(removed, [rc])
    const after = fs.readFileSync(rc, 'utf8')
    assert.ok(!after.includes(SHELL_BEGIN))
    assert.ok(after.includes('export PATH=/bin:$PATH'))
  })

  it('skips missing rc files', () => {
    const dir = tempDir()
    assert.deepEqual(installShellHook([path.join(dir, 'missing')]), [])
  })
})
