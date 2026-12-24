#!/usr/bin/env node
/**
 * Monorepo unified uninstaller.
 *
 *   node scripts/uninstall.mjs <codebuddy|hermes> [sub-uninstaller flags]
 *   node scripts/uninstall.mjs <codebuddy|hermes> --remote [--codebuddy-package]
 *
 * Local mode (default) delegates to <agent>/scripts/uninstall.mjs.
 * --remote mode undoes `scripts/install.mjs --from-github` (removes Tern plugin
 * copy, restores prior custom agent entry from settings state, removes shell hook).
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const target = args[0];
const has = (f) => args.includes(f);

if (!target || target === '-h' || target === '--help' || (target !== 'codebuddy' && target !== 'hermes')) {
  console.log('Usage: node scripts/uninstall.mjs <codebuddy|hermes> [--codebuddy] [--remote]');
  process.exit(target && target !== '-h' && target !== '--help' ? 1 : 0);
}

if (!has('--remote')) {
  const sub = path.join(repoRoot, target, 'scripts', 'uninstall.mjs');
  if (fs.existsSync(sub)) {
    const r = spawnSync(process.execPath, [sub, ...args.slice(1)], { stdio: 'inherit' });
    process.exit(r.status ?? 0);
  }
}

function run(cmd, a) {
  const r = spawnSync(cmd, a, { encoding: 'utf8' });
  return `${r.stdout ?? ''}${r.stderr ?? ''}`.trim();
}

const HOME = os.homedir();
let ternBin = run('/usr/bin/env', ['which', 'tern']) || 'tern';
if (process.env.TERN_EXE) ternBin = process.env.TERN_EXE;
const out = run(ternBin, ['plugin', 'dir']);
let configDir = process.env.TERN_CONFIG_DIR;
if (!configDir && out) configDir = path.dirname(out.trim().split('\n').pop());
if (!configDir) configDir = process.platform === 'darwin' ? path.join(HOME, 'Library', 'Application Support', 'Tern') : path.join(HOME, '.config', 'tern');

// Remove copy-installed Tern plugin (unlink for safety is no-op on copy-installed plugins).
run(ternBin, ['plugin', 'remove', target]);
run(ternBin, ['plugin', 'unlink', target]);

const stateSpec = target === 'codebuddy'
  ? { file: 'codebuddy-tern-install.json' }
  : { file: 'hermes-tern-install.json' };
const settingsPath = path.join(configDir, 'settings.json');
const statePath = path.join(configDir, stateSpec.file);
let state = {};
if (fs.existsSync(statePath)) {
  try { state = JSON.parse(fs.readFileSync(statePath, 'utf8')) || {}; } catch { state = {}; }
}
if (fs.existsSync(settingsPath)) {
  const settings = JSON.parse(fs.readFileSync(settingsPath, 'utf8'));
  const rest = (Array.isArray(settings.agents?.custom) ? settings.agents.custom : []).filter((a) => !(a && a.id === target));
  if (state.previousCustomAgent) rest.push(state.previousCustomAgent);
  settings.agents = { ...(settings.agents || {}), custom: rest };
  if (target === 'hermes' && state.appliedAgentCommand && settings.agent_command === state.appliedAgentCommand) {
    if (state.previousHadAgentCommand && state.previousAgentCommand !== undefined) settings.agent_command = state.previousAgentCommand;
    else delete settings.agent_command;
  }
  fs.writeFileSync(settingsPath, JSON.stringify(settings, null, 2) + '\n');
  spawnSync(ternBin, ['ctl', 'plugins', 'run', 'reload_config'], { stdio: 'ignore', timeout: 8000 });
  console.log(`[tern] Removed custom agent "${target}" from ${settingsPath}`);
}
try { fs.unlinkSync(statePath); } catch { /* none */ }

const begin = `# >>> ${target}-tern acp >>>`;
const end = `# <<< ${target}-tern acp <<<`;
// Only clean shell files this install recorded in state.shellFiles; never strip
// wrappers that another install (or the user) placed in rc files.
const ownedShellFiles = Array.isArray(state.shellFiles) ? state.shellFiles : [];
for (const rc of [...new Set(ownedShellFiles)]) {
  if (typeof rc !== 'string' || !rc.startsWith(HOME + path.sep)) continue;
  if (!fs.existsSync(rc)) continue;
  const body = fs.readFileSync(rc, 'utf8');
  if (!body.includes(begin)) continue;
  const clean = body.replace(new RegExp(`\\n*${begin}[\\s\\S]*?${end}\\n*`, 'g'), '\n').replace(/\n{3,}/g, '\n\n').replace(/^\n+/, '').replace(/\s+$/, '');
  fs.writeFileSync(rc, clean ? `${clean}\n` : '');
  console.log(`[shell] Removed wrapper from ${rc}`);
}

if (target === 'codebuddy' && (has('--codebuddy') || has('--codebuddy-package'))) {
  console.log(run('codebuddy', ['plugin', 'uninstall', 'tern@codebuddy-tern']));
}
