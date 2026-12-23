#!/usr/bin/env node
/**
 * One-command installer for CodeBuddy's native Tern integration:
 *  1. Builds bundled adapter + MCP server (dist/*.mjs, zero runtime npm deps).
 *  2. Registers Tern custom ACP agent "codebuddy" in Tern's settings.json (with backup & state).
 *  3. Links the Tern companion plugin (`tern plugin link`).
 *  4. Installs the CodeBuddy plugin through CodeBuddy's official local marketplace
 *     (`codebuddy plugin marketplace add` + `plugin install tern@codebuddy-tern`), unless --skip-codebuddy.
 *  5. Optional --shell-hook: wraps `codebuddy` in zsh/bash inside Tern to open native ACP chat,
 *     falling back to real CLI for --version/--help/-p/--print/--acp or CODEBUDDY_TERN_TUI=1.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { detectCodebuddyVersion, deriveCodebuddyVersion, syncPluginTomlVersion } from './sync-tern-version.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const has = (flag) => args.includes(flag);
const valueOf = (flag, def) => {
  const i = args.indexOf(flag);
  return i >= 0 && args[i + 1] ? args[i + 1] : def;
};

if (has('--help')) {
  console.log(`Usage: node scripts/install.mjs [--scope user|project|local] [--shell-hook] [--skip-codebuddy] [--skip-build]`);
  process.exit(0);
}

function run(cmd, cmdArgs, opts = {}) {
  const r = spawnSync(cmd, cmdArgs, { encoding: 'utf8', stdio: opts.quiet ? 'pipe' : 'inherit', timeout: 60000, ...opts });
  return { ok: r.status === 0, status: r.status, stdout: r.stdout || '', stderr: r.stderr || '' };
}

// 1. Build
const prebuilt = ['codebuddy-acp.mjs', 'mcp-server.mjs', 'surface-host.mjs'].map((f) => join(root, 'dist', f));
const hasPrebuilt = prebuilt.every((p) => fs.existsSync(p));
const hasModules = fs.existsSync(join(root, 'node_modules', 'esbuild'));
if (!has('--skip-build')) {
  if (!hasModules && hasPrebuilt) {
    console.log('[build] Using committed prebuilt dist/ (no local build step needed). To build from source, run npm install first.');
  } else {
    const b = spawnSync(process.execPath, [join(root, 'scripts', 'build.mjs')], { cwd: root, stdio: 'inherit' });
    if (b.status !== 0) {
      console.error('Build failed. Run `npm install` in the codebuddy directory first (or omit src changes and use the committed dist/ with --skip-build).');
      process.exit(b.status || 1);
    }
  }
}
if (!prebuilt.every((p) => fs.existsSync(p))) {
  console.error('dist/ artifacts missing. Run npm install && npm run build inside codebuddy/ first.');
  process.exit(1);
}

// Locate tern binary
const which = (name) => {
  try { return execFileSync('/usr/bin/env', ['which', name], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); } catch { return undefined; }
};
const ternBin = process.env.TERN_EXE && fs.existsSync(process.env.TERN_EXE)
  ? process.env.TERN_EXE
  : (which('tern') || (fs.existsSync('/Applications/Tern.app/Contents/MacOS/tern') ? '/Applications/Tern.app/Contents/MacOS/tern' : 'tern'));

if (which('tern') === undefined && !fs.existsSync(ternBin)) {
  console.error('Tern CLI was not found on PATH or /Applications/Tern.app. Install Tern first: https://docs.stencil.so/tern/');
  process.exit(1);
}

// Tern config dir from `tern plugin dir` (its parent is Tern's settings directory)
let ternConfigDir = process.env.TERN_CONFIG_DIR;
if (!ternConfigDir) {
  const pd = run(ternBin, ['plugin', 'dir'], { quiet: true });
  const out = pd.stdout.trim().split('\n').pop();
  if (pd.ok && out && fs.existsSync(out)) ternConfigDir = dirname(out);
}
if (!ternConfigDir) {
  const home = homedir();
  ternConfigDir = process.platform === 'darwin'
    ? join(home, 'Library', 'Application Support', 'Tern')
    : (process.env.XDG_CONFIG_HOME ? join(process.env.XDG_CONFIG_HOME, 'tern') : join(home, '.config', 'tern'));
}
fs.mkdirSync(ternConfigDir, { recursive: true });
const settingsPath = join(ternConfigDir, 'settings.json');
const statePath = join(ternConfigDir, 'codebuddy-tern-install.json');

let settings = {};
if (fs.existsSync(settingsPath)) {
  try { settings = JSON.parse(fs.readFileSync(settingsPath, 'utf8')); }
  catch (e) {
    console.error(`Cannot parse ${settingsPath}: ${e.message}. Fix it or back it up before running setup.`);
    process.exit(1);
  }
}
if (fs.existsSync(settingsPath)) {
  fs.copyFileSync(settingsPath, `${settingsPath}.codebuddy-tern.bak`);
}
// Save previous custom agent entry for clean uninstall
let priorState = { previousCustomAgent: null, shellFiles: [] };
try { priorState = JSON.parse(fs.readFileSync(statePath, 'utf8')); } catch { /* first install */ }
if (!priorState.previousCustomAgent) {
  const existing = Array.isArray(settings?.agents?.custom) ? settings.agents.custom.find((a) => a && a.id === 'codebuddy') : undefined;
  priorState.previousCustomAgent = existing ?? null;
}

const customAgents = (Array.isArray(settings.agents?.custom) ? settings.agents.custom : []).filter((a) => !(a && a.id === 'codebuddy'));
const adapterPath = join(root, 'dist', 'codebuddy-acp.mjs');
customAgents.push({
  id: 'codebuddy',
  name: 'CodeBuddy',
  command: process.execPath,
  args: [adapterPath],
});
settings.agents = { ...(settings.agents || {}), custom: customAgents };
fs.writeFileSync(settingsPath, JSON.stringify(settings, null, 2) + '\n');
fs.writeFileSync(statePath, JSON.stringify(priorState, null, 2) + '\n');
run(ternBin, ['ctl', 'plugins', 'run', 'reload_config'], { quiet: true, timeout: 8000 });
console.log(`[tern] Registered custom agent "codebuddy" in ${settingsPath}`);

// Link Tern plugin
const linkRes = run(ternBin, ['plugin', 'link', join(root, 'tern-plugin')], { quiet: true });
console.log(`[tern] plugin link: ${(linkRes.stdout || linkRes.stderr).trim() || (linkRes.ok ? 'ok' : 'failed (will load on next Tern start)')}`);

// Sync Tern plugin version from the installed CodeBuddy version (auto-derived, never hand-maintained)
const derivedTernVersion = deriveCodebuddyVersion(detectCodebuddyVersion(which('codebuddy') || 'codebuddy'));
const syncRes = syncPluginTomlVersion(join(root, 'tern-plugin', 'plugin.toml'), derivedTernVersion);
if (syncRes.updated || linkRes.ok) {
  run(ternBin, ['plugin', 'reload', 'codebuddy'], { quiet: true });
}
if (syncRes.version) {
  console.log(`[tern] Companion plugin version synced from CodeBuddy: ${syncRes.version}`);
}

// Optional shell hook
const SHELL_BEGIN = '# >>> codebuddy-tern acp >>>';
const SHELL_END = '# <<< codebuddy-tern acp <<<';
const shellBlock = `${SHELL_BEGIN}
codebuddy() {
  if [ "\${TERM_PROGRAM:-}" = "tern" ] && [ "\${CODEBUDDY_TERN_TUI:-0}" != "1" ]; then
    case " $* " in
      *" --version "*|*" -V "*|*" -v "*|*" --help "*|*" -h "*|*" -p "*|*" --print "*|*" --acp "*) command codebuddy "$@" ;;
      *) command "\${TERN_EXE:-tern}" acp codebuddy "$@" ;;
    esac
  else
    command codebuddy "$@"
  fi
}
${SHELL_END}`;

if (has('--shell-hook')) {
  const files = new Set();
  for (const rc of [join(homedir(), '.zshrc'), join(homedir(), '.bashrc')]) {
    if (fs.existsSync(rc)) files.add(rc);
  }
  for (const rc of files) {
    let body = fs.readFileSync(rc, 'utf8');
    const re = new RegExp(`${SHELL_BEGIN.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}[\\s\\S]*?${SHELL_END.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`, 'g');
    body = body.includes(SHELL_BEGIN) ? body.replace(re, shellBlock) : `${body.trimEnd()}\n\n${shellBlock}\n`;
    fs.writeFileSync(rc, body);
    if (!priorState.shellFiles.includes(rc)) priorState.shellFiles.push(rc);
    console.log(`[shell] Added CodeBuddy → Tern ACP wrapper in ${rc}`);
  }
  fs.writeFileSync(statePath, JSON.stringify(priorState, null, 2) + '\n');
}

// CodeBuddy plugin via official marketplace
if (!has('--skip-codebuddy')) {
  const cbBin = which('codebuddy') || 'codebuddy';
  const scope = valueOf('--scope', 'user');
  run(cbBin, ['plugin', 'marketplace', 'add', root], { quiet: true });
  run(cbBin, ['plugin', 'marketplace', 'update', 'codebuddy-tern'], { quiet: true });
  let inst = run(cbBin, ['plugin', 'install', 'tern@codebuddy-tern', '--scope', scope], { quiet: true });
  const combined = `${inst.stdout}\n${inst.stderr}`;
  if (!inst.ok || /already installed|already exists|已安装/i.test(combined)) {
    inst = run(cbBin, ['plugin', 'update', 'tern@codebuddy-tern'], { quiet: true });
  }
  if (inst.ok) {
    console.log(`[codebuddy] Installed plugin tern@codebuddy-tern (scope: ${scope}). Run /reload-plugins in CodeBuddy.`);
  } else {
    console.log(`[codebuddy] Marketplace add/install note: ${(inst.stderr || inst.stdout).trim()}`);
    console.log(`           Dev mode: codebuddy --plugin-dir ${root}`);
  }
}

console.log(`
Ready. Ways to open CodeBuddy natively in Tern:
  • Command palette: "New CodeBuddy Chat" (chord: Ctrl+Alt+Shift+C)
  • Shell inside Tern: tern acp codebuddy   (add --prompt "…", --continue or --sessions)
  • Resume picker:    tern acp codebuddy --sessions
  • Classic TUI:      tern plain codebuddy  (gets native OSC 7501 status from the Mod)
`);
