#!/usr/bin/env node
/**
 * Tests the Luau window halves (codebuddy/tern-plugin/window.luau and hermes/tern-plugin/window.luau).
 *
 * Stage 1 (always): unit tests window.luau against mocked WindowCx / tern globals, exercising all 7
 * palette commands, error paths and prompt flows. Runs inside either:
 *   - standalone `luau` binary (from `--luau`, `LUAU_EXE` env var, or PATH), or
 *   - Tern's own embedded Luau VM in an isolated headless `tern serve` (automatic fallback).
 *
 * Stage 2 (`--e2e`): runs a real `tern serve` with a stub ACP stdio server (zero model tokens spent),
 * drives `ask` and `ask_split` via control commands and asserts the exact tab/split layout produced.
 *
 * Usage:
 *   node scripts/test-window-plugins.mjs [--agent codebuddy|hermes] [--luau /path/to/luau] [--e2e]
 */
import { spawn, spawnSync, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const argValue = (flag) => {
  const i = args.indexOf(flag);
  return i >= 0 ? args[i + 1] : undefined;
};
const onlyAgent = argValue('--agent');
const e2e = args.includes('--e2e');

const agents = [
  { id: 'codebuddy', dir: 'codebuddy/tern-plugin' },
  { id: 'hermes', dir: 'hermes/tern-plugin' },
].filter((a) => !onlyAgent || a.id === onlyAgent);

if (!agents.length) {
  console.error(`Unknown --agent ${onlyAgent}`);
  process.exit(2);
}

const ternBin = process.env.TERN_EXE && fs.existsSync(process.env.TERN_EXE)
  ? process.env.TERN_EXE
  : (fs.existsSync('/Applications/Tern.app/Contents/MacOS/tern') ? '/Applications/Tern.app/Contents/MacOS/tern' : 'tern');

function luaString(s) {
  return JSON.stringify(s).replace(/\\u([0-9a-f]{4})/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
}

function buildSuiteChunk(emitLua) {
  const entries = agents.map((a) => {
    const src = fs.readFileSync(path.join(root, a.dir, 'window.luau'), 'utf8');
    const sep = '===';
    return `[${luaString(a.id)}] = [${sep}[${src}]${sep}]`;
  });
  const suite = fs.readFileSync(path.join(root, 'tests/window-plugins/suite.lua'), 'utf8');
  return `local __SOURCES = {\n${entries.join(',\n')}\n}\nlocal __emit = function(s) ${emitLua}(s) end\nlocal __ok, __err = xpcall(function()\n${suite}\nend, function(e) return tostring(e) end)\nif not __ok then __emit("HARNESS ERROR: " .. tostring(__err) .. "\\nSUMMARY 0 passed, 1 failed\\n") end\n`;
}

function resolveLuau() {
  const explicit = argValue('--luau') || process.env.LUAU_EXE;
  if (explicit) return explicit;
  try {
    execFileSync('luau', ['--help'], { stdio: 'ignore' });
    return 'luau';
  } catch (err) {
    if (err.code !== 'ENOENT') return 'luau';
    return null;
  }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function runWithLuauBinary(luauExe, tmp) {
  const scriptPath = path.join(tmp, 'run.luau');
  fs.writeFileSync(scriptPath, buildSuiteChunk('print'));
  const r = spawnSync(luauExe, [scriptPath], { encoding: 'utf8', timeout: 60000 });
  if (r.status !== 0 && !r.stdout) {
    throw new Error(`luau exited with ${r.status}: ${r.stderr}`);
  }
  return r.stdout || '';
}

async function runWithTernVm(tmp) {
  const configDir = path.join(tmp, 'config');
  const plugDir = path.join(tmp, 'runner-plugin');
  const outFile = path.join(tmp, 'suite-results.txt');
  fs.mkdirSync(configDir, { recursive: true });
  fs.mkdirSync(plugDir, { recursive: true });
  fs.writeFileSync(path.join(plugDir, 'plugin.toml'), [
    'schema = 1',
    'id = "windowtestunit"',
    'name = "WindowTestUnit"',
    'version = "0.1.0"',
    'window = "window.luau"',
    '',
  ].join('\n'));
  fs.writeFileSync(path.join(plugDir, 'window.luau'), buildSuiteChunk(`(function() local p = ${luaString(outFile)} return function(s) tern.fs.write(p, s) end end)()`));

  const sock = path.join(tmp, 'ctl.sock');
  const logFd = fs.openSync(path.join(tmp, 'serve.log'), 'w');
  const srv = spawn(ternBin, ['serve', '--control', sock], {
    env: { ...process.env, TERN_CONFIG_DIR: configDir },
    stdio: ['ignore', logFd, logFd],
  });
  const ctl = (ctlArgs) => JSON.parse(execFileSync(ternBin, ['ctl', '--control', sock, ...ctlArgs], { encoding: 'utf8', timeout: 15000 }).trim());
  try {
    for (let i = 0; i < 80 && !fs.existsSync(sock); i++) await sleep(200);
    const res = ctl(['plugins', 'load', plugDir]);
    if (!res.ok) throw new Error(`plugins load failed: ${JSON.stringify(res)}`);
    for (let i = 0; i < 100 && !fs.existsSync(outFile); i++) await sleep(150);
    if (!fs.existsSync(outFile)) throw new Error(`Luau suite produced no result file (see ${path.join(tmp, 'serve.log')})`);
    return fs.readFileSync(outFile, 'utf8');
  } finally {
    try { ctl(['quit']); } catch { /* ignore */ }
    await sleep(300);
    srv.kill('SIGKILL');
    fs.closeSync(logFd);
  }
}

function runE2eStubAcp() {
  // Minimal ACP agent over stdio so `tern acp <agent>` opens a native chat without any model call.
  return `import readline from 'node:readline';
const rl = readline.createInterface({ input: process.stdin });
rl.on('line', (line) => {
  if (!line.trim()) return;
  let msg; try { msg = JSON.parse(line); } catch { return; }
  if (msg.id === undefined || !msg.method) return;
  let result = {};
  if (msg.method === 'initialize') {
    result = { protocolVersion: 1, agentInfo: { name: 'stub', title: 'Stub Agent', version: '1.0.0' }, authMethods: [], agentCapabilities: { promptCapabilities: { image: false } } };
  } else if (msg.method === 'session/new') {
    result = { sessionId: 'stub-session-' + Date.now() };
  } else if (msg.method === 'session/prompt') {
    result = { stopReason: 'end_turn' };
  }
  process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result }) + '\\n');
});
`;
}

async function runRealTernE2E(tmp) {
  const configDir = path.join(tmp, 'e2e-config');
  fs.mkdirSync(configDir, { recursive: true });
  const stubPath = path.join(tmp, 'stub-acp.mjs');
  fs.writeFileSync(stubPath, runE2eStubAcp());
  fs.writeFileSync(path.join(configDir, 'settings.json'), JSON.stringify({
    agents: {
      custom: agents.map((a) => ({ id: a.id, name: a.id === 'codebuddy' ? 'CodeBuddy' : 'Hermes', command: process.execPath, args: [stubPath] })),
    },
  }, null, 2));

  const sock = path.join(tmp, 'e2e.sock');
  const logFd = fs.openSync(path.join(tmp, 'e2e-serve.log'), 'w');
  const srv = spawn(ternBin, ['serve', '--control', sock], {
    env: { ...process.env, TERN_CONFIG_DIR: configDir },
    stdio: ['ignore', logFd, logFd],
  });
  const ctl = (ctlArgs) => {
    try {
      return JSON.parse(execFileSync(ternBin, ['ctl', '--control', sock, ...ctlArgs], { encoding: 'utf8', timeout: 15000 }).trim());
    } catch (err) {
      return { ok: false, error: err.message };
    }
  };
  const totalPanes = (st) => (st.tabs || []).reduce((sum, t) => sum + (typeof t.panes === 'number' ? t.panes : 1), 0);

  const results = [];
  try {
    for (let i = 0; i < 80 && !fs.existsSync(sock); i++) await sleep(200);
    ctl(['size', '1280', '860']);

    for (const a of agents) {
      const load = ctl(['plugins', 'load', path.join(root, a.dir)]);
      if (!load.ok) throw new Error(`e2e load ${a.id} failed: ${JSON.stringify(load)}`);
      await sleep(300);

      // 1. ask_split must split in place: tab count unchanged, total panes +1.
      const beforeSplit = ctl(['state']);
      const tabsBefore = beforeSplit.tabs.length;
      const panesBefore = totalPanes(beforeSplit);
      const activePanesBefore = (beforeSplit.tabs || []).find((t) => t.active)?.panes ?? 1;
      ctl(['plugins', 'run', `plugin.${a.id}.ask_split`]);
      await sleep(350);
      ctl(['type "e2e split prompt"']);
      ctl(['key Enter']);

      let splitOk = false;
      let lastState = null;
      for (let i = 0; i < 60; i++) {
        await sleep(250);
        lastState = ctl(['state']);
        const activeTab = (lastState.tabs || []).find((t) => t.active);
        if (totalPanes(lastState) >= panesBefore + 1) {
          splitOk = lastState.tabs.length === tabsBefore && activeTab && activeTab.panes === activePanesBefore + 1 && activeTab.panes > 1;
          // Extra time to catch a delayed erroneous tab open.
          await sleep(800);
          lastState = ctl(['state']);
          const activeNow = (lastState.tabs || []).find((t) => t.active);
          splitOk = splitOk && lastState.tabs.length === tabsBefore && activeNow && activeNow.panes === activePanesBefore + 1;
          break;
        }
      }
      if (!splitOk) {
        results.push(`not ok - e2e ${a.id}.ask_split (tabs ${tabsBefore} -> ${lastState?.tabs?.length}, detail ${JSON.stringify(lastState?.tabs)})`);
      } else {
        results.push(`ok - e2e ${a.id}.ask_split opens only a right split in the same tab`);
      }

      // 2. ask (tab mode) must add exactly one tab.
      const beforeTab = ctl(['state']);
      const tabsBeforeAsk = beforeTab.tabs.length;
      const panesBeforeAsk = totalPanes(beforeTab);
      ctl(['plugins', 'run', `plugin.${a.id}.ask`]);
      await sleep(350);
      ctl(['type "e2e tab prompt"']);
      ctl(['key Enter']);
      let tabOk = false;
      let lastTabState = null;
      for (let i = 0; i < 60; i++) {
        await sleep(250);
        lastTabState = ctl(['state']);
        if (totalPanes(lastTabState) >= panesBeforeAsk + 1) {
          await sleep(600);
          lastTabState = ctl(['state']);
          tabOk = lastTabState.tabs.length === tabsBeforeAsk + 1 && totalPanes(lastTabState) === panesBeforeAsk + 1;
          break;
        }
      }
      if (!tabOk) {
        results.push(`not ok - e2e ${a.id}.ask (tabs ${tabsBeforeAsk} -> ${lastTabState?.tabs?.length})`);
      } else {
        results.push(`ok - e2e ${a.id}.ask opens a single new tab`);
      }
    }
  } finally {
    try { ctl(['quit']); } catch { /* ignore */ }
    await sleep(300);
    srv.kill('SIGKILL');
    fs.closeSync(logFd);
  }
  return results.join('\n');
}

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tern-window-plugins-test-'));
let failed = false;
try {
  const luauExe = resolveLuau();
  const mode = luauExe ? `standalone luau (${luauExe})` : 'Tern embedded Luau VM (tern serve)';
  console.log(`Running window.luau unit tests in ${mode}`);
  const out = luauExe ? await runWithLuauBinary(luauExe, tmp) : await runWithTernVm(tmp);
  console.log(out.trim());
  const m = out.match(/SUMMARY (\d+) passed, (\d+) failed/);
  if (!m || Number(m[2]) > 0) {
    failed = true;
    console.error('window.luau unit tests FAILED');
  } else {
    console.log(`window.luau unit tests passed (${m[1]} cases).`);
  }

  if (e2e) {
    console.log('\nRunning real Tern end-to-end ask / ask_split checks (stub ACP server)…');
    const e2eOut = await runRealTernE2E(tmp);
    console.log(e2eOut);
    if (e2eOut.includes('not ok') || !e2eOut.includes('ok - e2e')) failed = true;
  }
} catch (err) {
  failed = true;
  console.error('Test harness error:', err.message);
} finally {
  if (!process.env.KEEP_TEST_TMP) fs.rmSync(tmp, { recursive: true, force: true });
}
process.exit(failed ? 1 : 0);
