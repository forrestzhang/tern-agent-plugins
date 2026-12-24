#!/usr/bin/env node
// End-to-end tests for the native Hermes × Tern integration.
//
// 1. Unit tests for installer helpers (tests/install.test.mjs)
// 2. Tern companion plugin scenario tests (`tern plugin test tern-plugin`)
// 3. Headless Tern with the real Hermes ACP agent:
//      native welcome -> streamed reply + tool/thought -> --continue history
//
// Requires: Tern on PATH, Hermes with ACP extra, and `node scripts/install.mjs`
// already run (agent registered in Tern settings + companion plugin linked).

import { spawn, spawnSync } from 'node:child_process'
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { AGENT_ID, loadSettings, resolveTernBin, ternConfigDir } from './lib.mjs'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const docsImages = join(root, 'docs', 'images')

function sleep(ms) {
  const { promise, resolve: done } = Promise.withResolvers()
  setTimeout(done, ms)
  return promise
}

function assert(condition, message) {
  if (!condition) throw new Error(`assertion failed: ${message}`)
}

function step(title) {
  process.stdout.write(`\n▶ ${title}\n`)
}

async function waitFor(predicate, description, timeoutMs = 20_000, intervalMs = 120) {
  const deadline = Date.now() + timeoutMs
  let lastError = ''
  while (Date.now() < deadline) {
    try {
      if (await predicate()) return
    } catch (error) {
      lastError = error instanceof Error ? error.message : String(error)
    }
    await sleep(intervalMs)
  }
  throw new Error(`timed out waiting for ${description}${lastError ? ` (${lastError})` : ''}`)
}

function runInherit(cmd, args, options = {}) {
  const result = spawnSync(cmd, args, { stdio: 'inherit', timeout: 120_000, ...options })
  if (result.status !== 0) throw new Error(`${cmd} ${args.join(' ')} exited with ${result.status}`)
}

function startHeadlessTern(ternBin, tmp, name, shotsDir) {
  const socket = join(tmp, `${name}.sock`)
  const output = []
  const child = spawn(ternBin, ['serve', '--control', socket, '--out', shotsDir], {
    cwd: root,
    env: { ...process.env, HOME: process.env.HOME ?? '' },
    stdio: ['ignore', 'pipe', 'pipe']
  })
  child.stdout.on('data', chunk => output.push(String(chunk)))
  child.stderr.on('data', chunk => output.push(String(chunk)))

  const ctl = (...args) => {
    const result = spawnSync(ternBin, ['ctl', '--control', socket, ...args], {
      encoding: 'utf8',
      timeout: 20_000
    })
    const lines = String(result.stdout ?? '')
      .trim()
      .split('\n')
      .filter(Boolean)
    for (const line of lines) {
      try {
        const reply = JSON.parse(line)
        if (reply && typeof reply === 'object' && 'ok' in reply) return reply
      } catch {
        // skip debug lines
      }
    }
    throw new Error(`tern ctl ${args.join(' ')} failed: ${String(result.stderr ?? '').trim() || String(result.stdout ?? '').trim()}`)
  }
  const typeLine = text => ctl(`type ${JSON.stringify(text)}`)
  const key = combo => ctl(`key ${combo}`)
  const treeRaw = () => JSON.stringify(ctl('tree'))
  const idle = () => {
    const state = ctl('state')
    const tabs = Array.isArray(state.tabs) ? state.tabs : []
    const active = tabs.find(tab => tab && tab.active) ?? tabs[tabs.length - 1]
    return !active || active.busy === false
  }
  const shot = name => {
    const reply = ctl(`shot ${name}`)
    return typeof reply.png === 'string' ? reply.png : ''
  }
  const stop = async () => {
    try {
      ctl('quit')
    } catch {
      // already gone
    }
    await sleep(200)
    if (child.exitCode === null) child.kill('SIGTERM')
  }
  return { socket, output, ctl, typeLine, key, treeRaw, idle, shot, stop, waitReady: () => waitFor(() => existsSync(socket), 'tern serve socket') }
}

function shellQuote(s) {
  return `'${String(s).replace(/'/g, `'\\''`)}'`
}

async function nativeChatFlow(ternBin, tmp, name, configDir) {
  const shotsDir = join(tmp, `${name}-shots`)
  mkdirSync(shotsDir, { recursive: true })
  const tern = startHeadlessTern(ternBin, tmp, name, shotsDir)
  try {
    await tern.waitReady()
    step(`${name}: open native Hermes ACP chat`)
    tern.typeLine(`env TERN_CONFIG_DIR=${shellQuote(configDir)} tern acp hermes`)
    tern.key('Enter')
    await waitFor(
      () => {
        const tree = tern.treeRaw()
        return tree.includes('ph-chat') && tree.includes('Hermes')
      },
      'native ACP chat surface',
      40_000
    )
    await sleep(600)
    const welcomeShot = tern.shot('native-welcome')

    step(`${name}: send prompt and stream a native reply`)
    tern.typeLine('What is 17*23? Reply with just the number.')
    tern.key('Enter')
    await waitFor(
      () => {
        const tree = tern.treeRaw()
        return tree.includes('391') && tern.idle()
      },
      'completed native reply containing 391',
      150_000,
      250
    )
    await sleep(500)
    const replyTree = tern.treeRaw()
    assert(replyTree.includes('391'), 'reply text stays rendered')
    assert(replyTree.includes('ph-chat'), 'native chat layout persists')
    const replyShot = tern.shot('native-reply')
    return { welcomeShot, replyShot, replyTree }
  } finally {
    await tern.stop()
  }
}

async function continueHistoryFlow(ternBin, tmp, name, configDir) {
  const shotsDir = join(tmp, `${name}-shots`)
  mkdirSync(shotsDir, { recursive: true })
  const tern = startHeadlessTern(ternBin, tmp, name, shotsDir)
  try {
    await tern.waitReady()
    step(`${name}: continue latest session natively`)
    tern.typeLine(`env TERN_CONFIG_DIR=${shellQuote(configDir)} tern acp hermes --continue`)
    tern.key('Enter')
    await waitFor(
      () => {
        const tree = tern.treeRaw()
        return tree.includes('ph-chat') && tree.includes('391')
      },
      'continued session history',
      40_000,
      250
    )
    await sleep(400)
    return { continueShot: tern.shot('native-continue') }
  } finally {
    await tern.stop()
  }
}

async function main() {
  step('unit tests')
  runInherit(process.execPath, ['--test', join(root, 'tests', 'install.test.mjs')])

  const ternBin = resolveTernBin()
  if (!ternBin) throw new Error('Tern CLI not found')

  const configDir = ternConfigDir({ ternBin })
  const settings = loadSettings(join(configDir, 'settings.json'))
  const registered = Array.isArray(settings.agents?.custom)
    ? settings.agents.custom.find(entry => entry && entry.id === AGENT_ID)
    : undefined
  if (!registered) {
    throw new Error('Hermes custom agent is not registered. Run `node scripts/install.mjs` first.')
  }

  step('Tern companion plugin scenario test')
  const pluginTestOut = join(mkdtempSync(join(tmpdir(), 'hermes-tern-plugin-')), 'out')
  try {
    runInherit(ternBin, ['plugin', 'test', join(root, 'tern-plugin'), '--out', pluginTestOut])
  } finally {
    rmSync(dirname(pluginTestOut), { recursive: true, force: true })
  }

  const tmp = mkdtempSync(join(tmpdir(), 'hermes-tern-e2e-'))
  try {
    const first = await nativeChatFlow(ternBin, tmp, 'hermes', configDir)
    const continued = await continueHistoryFlow(ternBin, tmp, 'hermes-continue', configDir)
    if (first.welcomeShot && existsSync(first.welcomeShot)) {
      copyFileSync(first.welcomeShot, join(docsImages, 'native-welcome.png'))
    }
    if (first.replyShot && existsSync(first.replyShot)) {
      copyFileSync(first.replyShot, join(docsImages, 'native-reply.png'))
    }
    if (continued.continueShot && existsSync(continued.continueShot)) {
      copyFileSync(continued.continueShot, join(docsImages, 'native-continue.png'))
    }
    const hasWorkUi = /execute_code|Bash|terminal|Worked for/.test(first.replyTree)
    console.log(`native work/thought UI observed: ${hasWorkUi}`)
    console.log(`welcome screenshot: ${first.welcomeShot}`)
    console.log(`reply screenshot:   ${first.replyShot}`)
    console.log(`continue shot:      ${continued.continueShot}`)
    console.log('\n✔ all native Hermes × Tern tests passed')
  } finally {
    rmSync(tmp, { recursive: true, force: true })
  }
}

main().catch(error => {
  console.error('\n✘ tests failed:', error)
  process.exit(1)
})
