#!/usr/bin/env node
/**
 * Monorepo unified installer for Tern coding-agent integrations.
 *
 * Usage:
 *   node scripts/install.mjs <codebuddy|hermes> [agent-flags...]
 *   node scripts/install.mjs <codebuddy|hermes> --from-github <owner>/<repo> [--shell-hook]
 * Options (--skip-check, --hermes <path>, --skip-codebuddy, --skip-build) match the
 * per-agent local installers; see --help.
 *
 * Local mode (default): delegates to <agent>/scripts/install.mjs in this checkout.
 * --from-github mode (no clone needed): installs the Tern companion plugin directly
 * from github.com/<owner>/<repo>/<agent>/tern-plugin via `tern plugin install`,
 * (for CodeBuddy) installs the CodeBuddy plugin from its GitHub marketplace, and
 * registers the custom agent entry in Tern settings.json.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const argv = process.argv.slice(2);

function usage() {
  console.log(`Usage: node scripts/install.mjs <codebuddy|hermes> [options]

Modes:
  default                     Run <agent>/scripts/install.mjs from this checkout
  --from-github <owner>/<repo> Install Tern plugin (and CodeBuddy marketplace plugin)
                              straight from GitHub without cloning this repo

Shared options:
  --shell-hook                Wrap bare \`<agent>\` inside Tern shells to open native chat
  --scope <user|project>      CodeBuddy plugin install scope (default: user)
  --no-default                (hermes) Do not set agent_command for New agent block shortcuts
  --skip-codebuddy            (local mode; remote skips CLI install but still needs
                              a cached adapter) Skip CodeBuddy plugin install
  --skip-build                (local codebuddy) Do not rebuild dist/
  --skip-check                (hermes) Skip 'hermes acp --check'
  --hermes <path>             (hermes) Hermes launcher path to register
  --skip-plugin-install       (remote mode / tests) Skip tern plugin install
  -h, --help                  Show this help

Examples:
  node scripts/install.mjs codebuddy
  node scripts/install.mjs hermes --shell-hook
  node scripts/install.mjs codebuddy --from-github your-org/tern-plugins
  node scripts/install.mjs hermes --from-github your-org/tern-plugins`);
}

const target = argv[0];
if (!target || target === '-h' || target === '--help') {
  usage();
  process.exit(target ? 0 : 1);
}
if (target !== 'codebuddy' && target !== 'hermes') {
  console.error(`Unknown agent "${target}". Expected "codebuddy" or "hermes".`);
  process.exit(1);
}

const args = argv.slice(1);
const has = (flag) => args.includes(flag);
const valueOf = (flag, def) => {
  const i = args.indexOf(flag);
  return i >= 0 && args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : def;
};

const remoteRepo = valueOf('--from-github', null);

if (!remoteRepo) {
  const sub = path.join(repoRoot, target, 'scripts', 'install.mjs');
  if (!fs.existsSync(sub)) {
    console.error(`Sub-plugin installer not found: ${sub}`);
    process.exit(1);
  }
  const r = spawnSync(process.execPath, [sub, ...args], { stdio: 'inherit' });
  process.exit(r.status ?? 1);
}

if (!/^[\w.-]+\/[\w.-]+$/.test(remoteRepo)) {
  console.error(`Invalid --from-github value "${remoteRepo}". Expected owner/repo.`);
  process.exit(1);
}

const skipPluginInstall = has('--skip-plugin-install');
const shellHook = has('--shell-hook');
const scope = valueOf('--scope', 'user');
const HOME = os.homedir();

function run(cmd, cmdArgs, { quiet = false, allowFail = false } = {}) {
  const r = spawnSync(cmd, cmdArgs, { encoding: 'utf8', stdio: quiet ? ['ignore', 'pipe', 'pipe'] : 'inherit', timeout: 120000 });
  const ok = r.status === 0;
  const out = `${r.stdout ?? ''}${r.stderr ?? ''}`.trim();
  if (!ok && !allowFail) {
    console.error(`Command failed: ${cmd} ${cmdArgs.join(' ')}\n${out}`);
    process.exit(r.status || 1);
  }
  return { ok, out };
}

function which(name) {
  try { return execFileSync('/usr/bin/env', ['which', name], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim() || null; }
  catch { return null; }
}

function resolveTernBin() {
  if (process.env.TERN_EXE && fs.existsSync(process.env.TERN_EXE)) return process.env.TERN_EXE;
  const w = which('tern');
  if (w) return w;
  const mac = '/Applications/Tern.app/Contents/MacOS/tern';
  return fs.existsSync(mac) ? mac : null;
}

function resolveCodebuddyBin() {
  return which('codebuddy') || 'codebuddy';
}

function resolveHermesBin(explicit) {
  if (explicit) {
    const p = explicit.startsWith('~/') ? path.join(HOME, explicit.slice(2)) : explicit;
    if (fs.existsSync(p)) return p;
  }
  const w = which('hermes');
  if (w) return w;
  for (const p of [path.join(HOME, '.local', 'bin', 'hermes'), path.join(HOME, '.hermes', 'hermes-agent', '.hermes', 'bin', 'hermes')]) {
    if (fs.existsSync(p)) return p;
  }
  return 'hermes';
}

function ternConfigDir(ternBin) {
  if (process.env.TERN_CONFIG_DIR) return process.env.TERN_CONFIG_DIR;
  const r = spawnSync(ternBin, ['plugin', 'dir'], { encoding: 'utf8', timeout: 15000 });
  const line = String(r.stdout ?? '').trim().split('\n').map((s) => s.trim()).filter(Boolean).pop();
  if (r.status === 0 && line) return path.dirname(line);
  if (process.platform === 'darwin') return path.join(HOME, 'Library', 'Application Support', 'Tern');
  const cfg = process.env.XDG_CONFIG_HOME || path.join(HOME, '.config');
  return path.join(cfg, process.platform === 'win32' ? 'Tern' : 'tern');
}

// Derive Tern plugin version from CodeBuddy's own X.Y.Z -> X.Y.(Z+100) (patch offset keeps it distinct).
function syncTernPluginVersionFromCodebuddy(cbBin, ternBin, cfgDir, allowRunCli) {
  let raw;
  try {
    const real = fs.realpathSync(cbBin);
    const pkgPath = path.resolve(path.dirname(real), '..', 'package.json');
    if (fs.existsSync(pkgPath)) {
      const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
      if (typeof pkg.version === 'string' && /\d+\.\d+\.\d+/.test(pkg.version)) raw = pkg.version;
    }
  } catch { /* fall through to --version when allowed */ }
  if (!raw && allowRunCli) {
    const cbOut = run(cbBin, ['--version'], { quiet: true, allowFail: true });
    const m = cbOut.ok ? /(\d+\.\d+\.\d+)/.exec(cbOut.out) : null;
    if (m) raw = m[0];
  }
  const dm = raw ? /(\d+)\.(\d+)\.(\d+)/.exec(raw) : null;
  if (!dm) return;
  const derived = `${dm[1]}.${dm[2]}.${Number(dm[3]) + 100}`;
  const manifest = path.join(cfgDir, 'plugins', 'codebuddy', 'plugin.toml');
  if (!fs.existsSync(manifest)) return;
  const text = fs.readFileSync(manifest, 'utf8');
  if (!/^version\s*=\s*"[^"]*"/m.test(text)) return;
  const next = text.replace(/^version\s*=\s*"[^"]*"/m, `version = "${derived}"`);
  if (next !== text) {
    fs.writeFileSync(manifest, next, 'utf8');
    run(ternBin, ['plugin', 'reload', 'codebuddy'], { quiet: true, allowFail: true });
  }
  console.log(`[tern] Companion plugin version synced from CodeBuddy: ${derived}`);
}

const ternBin = resolveTernBin();
if (!ternBin) {
  console.error('Tern CLI not found. Install Tern first: https://docs.stencil.so/tern/');
  process.exit(1);
}

const SHELL_BEGIN = `# >>> ${target}-tern acp >>>`;
const SHELL_END = `# <<< ${target}-tern acp <<<`;

function upsertShellHook(file, block) {
  const body = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
  const re = new RegExp(`\\n?# >>> ${target}-tern acp >>>[\\s\\S]*?# <<< ${target}-tern acp <<<\\n?`, 'g');
  const clean = body.replace(re, '\n').replace(/\n{3,}/g, '\n\n');
  fs.writeFileSync(file, `${clean.replace(/\s*$/, '')}\n\n${block}\n`, 'utf8');
}

function applyShellHook() {
  const block = target === 'hermes'
    ? `${SHELL_BEGIN}
hermes() {
  if [ "\${TERM_PROGRAM:-}" = "tern" ] && [ "\${HERMES_TERN_TUI:-0}" != "1" ] && [ "$#" -eq 0 ]; then
    command "${ternBin}" acp hermes
  else
    command hermes "$@"
  fi
}
${SHELL_END}`
    : `${SHELL_BEGIN}
codebuddy() {
  if [ "\${TERM_PROGRAM:-}" = "tern" ] && [ "\${CODEBUDDY_TERN_TUI:-0}" != "1" ]; then
    case " $* " in
      *" --version "*|*" -V "*|*" -v "*|*" --help "*|*" -h "*|*" -p "*|*" --print "*|*" --acp "*) command codebuddy "$@" ;;
      *) command "${ternBin}" acp codebuddy "$@" ;;
    esac
  else
    command codebuddy "$@"
  fi
}
${SHELL_END}`;
  const changed = [];
  for (const rc of [path.join(HOME, '.zshrc'), path.join(HOME, '.bashrc')]) {
    if (fs.existsSync(rc)) {
      upsertShellHook(rc, block);
      changed.push(rc);
      console.log(`[shell] Added ${target} wrapper to ${rc}`);
    }
  }
  return changed;
}

// State written in the exact schema each sub-plugin's uninstaller expects.
const stateSpec = target === 'codebuddy'
  ? { file: 'codebuddy-tern-install.json', bak: '.codebuddy-tern.bak' }
  : { file: 'hermes-tern-install.json', bak: '.hermes-tern.bak' };

const configDir = ternConfigDir(ternBin);

// Mirrors hermes/scripts/lib.mjs buildBridgeCommand for self-contained --from-github installs.
const BRIDGE_PROFILE_POSTLUDE = [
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
].join('\n');

function findInstalledHermesBridge(cfgDir) {
  const pluginsDir = path.join(cfgDir, 'plugins');
  const candidates = [path.join(pluginsDir, 'hermes', 'acp_bridge.py')];
  try {
    for (const name of fs.readdirSync(pluginsDir)) {
      candidates.push(path.join(pluginsDir, name, 'acp_bridge.py'));
    }
  } catch { /* none */ }
  return candidates.find((p) => fs.existsSync(p)) || null;
}

function resolveHermesLaunch(hBin, cfgDir, skipChecks) {
  const fallback = { command: hBin, args: ['acp'], bridge: false };
  const bridgePath = findInstalledHermesBridge(cfgDir);
  if (!bridgePath) return fallback;
  const rt = spawnSync(hBin, ['--print-runtime-command', '--module', 'acp_adapter.entry'], { encoding: 'utf8', timeout: 30000 });
  if (rt.status !== 0) return fallback;
  let parsed;
  try { parsed = JSON.parse(String(rt.stdout || '').trim()); } catch { return fallback; }
  if (!Array.isArray(parsed)) return fallback;
  const cIdx = parsed.indexOf('-c');
  if (cIdx < 1 || typeof parsed[cIdx + 1] !== 'string') return fallback;
  let code = parsed[cIdx + 1];
  const modCall = /runpy\.run_module\([^()]*\)/;
  if (!modCall.test(code) || !/\bimport hermes_bootstrap\b/.test(code)) return fallback;
  code = code.replace(modCall, `${BRIDGE_PROFILE_POSTLUDE}\nrunpy.run_path(${JSON.stringify(bridgePath)}, run_name='__main__')`);
  const flags = parsed.slice(1, cIdx).filter((f) => f !== '-B');
  const rawHome = String(process.env.HERMES_HOME || '').trim();
  const homeBase = process.env.HOME || HOME;
  const expHome = rawHome.startsWith('~/') ? path.join(homeBase, rawHome.slice(2)) : rawHome;
  let rootHome = expHome ? path.resolve(expHome) : path.join(homeBase, '.hermes');
  if (path.basename(path.dirname(rootHome)) === 'profiles') rootHome = path.dirname(path.dirname(rootHome));
  const launch = { command: parsed[0], args: [...flags, '-B', '-c', code], env: { HERMES_HOME: rootHome }, bridge: true };
  if (!skipChecks) {
    const chk = spawnSync(launch.command, [...launch.args, '--check'], { encoding: 'utf8', timeout: 30000 });
    if (chk.status !== 0) {
      console.warn(`[hermes] ACP bridge preflight failed; falling back to plain hermes acp: ${String(chk.stderr || chk.stdout || '').trim()}`);
      return fallback;
    }
  }
  return launch;
}

function shqLocal(s) {
  return "'" + String(s).replace(/'/g, "'\\''") + "'";
}
fs.mkdirSync(configDir, { recursive: true });
const settingsPath = path.join(configDir, 'settings.json');
const statePath = path.join(configDir, stateSpec.file);

const skipCodebuddy = has('--skip-codebuddy');
let entry;
let hermesAgentCmd = null;
if (target === 'hermes') {
  const hermesBin = resolveHermesBin(valueOf('--hermes', null));
  if (!skipPluginInstall && !has('--skip-check')) {
    run(hermesBin, ['acp', '--check'], { allowFail: false });
  }
  if (!skipPluginInstall) {
    run(ternBin, ['plugin', 'install', `github.com/${remoteRepo}/hermes/tern-plugin`, '--force']);
  }
  const launch = resolveHermesLaunch(hermesBin, configDir, has('--skip-check'));
  if (!launch.bridge) {
    console.warn('[hermes] ACP bridge runtime unavailable; registered plain hermes acp.');
  }
  entry = { id: 'hermes', name: 'Hermes', command: launch.command, args: launch.args };
  if (launch.env) entry.env = { ...launch.env };
  if (!has('--no-default')) {
    const cfgEnv = process.env.TERN_CONFIG_DIR && String(process.env.TERN_CONFIG_DIR).trim();
    hermesAgentCmd = cfgEnv ? `TERN_CONFIG_DIR=${shqLocal(cfgEnv)} tern acp hermes` : 'tern acp hermes';
  }
} else {
  const cb = resolveCodebuddyBin();
  if (!skipPluginInstall) {
    if (!skipCodebuddy) {
      // marketplace add/update must succeed so we never silently reuse a stale checkout.
      run(cb, ['plugin', 'marketplace', 'add', remoteRepo], { quiet: true });
      run(cb, ['plugin', 'marketplace', 'update', 'codebuddy-tern'], { quiet: true });
      const inst = run(cb, ['plugin', 'install', 'tern@codebuddy-tern', '--scope', scope], { quiet: true, allowFail: true });
      if (!inst.ok) run(cb, ['plugin', 'update', 'tern@codebuddy-tern'], { quiet: true });
    }
    run(ternBin, ['plugin', 'install', `github.com/${remoteRepo}/codebuddy/tern-plugin`, '--force']);
    syncTernPluginVersionFromCodebuddy(cb, ternBin, configDir, !skipCodebuddy);
  }
  // Locate committed prebuilt adapter inside CodeBuddy's immutable plugin cache.
  const cbConfig = process.env.CODEBUDDY_CONFIG_DIR || path.join(HOME, '.codebuddy');
  const cacheRoot = path.join(cbConfig, 'plugins', 'cache', 'codebuddy-tern', 'tern');
  let adapter = null;
  if (fs.existsSync(cacheRoot)) {
    const versions = fs.readdirSync(cacheRoot).filter((v) => {
      try {
        const dir = path.join(cacheRoot, v);
        if (fs.existsSync(path.join(dir, '.orphaned_at'))) return false;
        return fs.statSync(path.join(dir, 'dist', 'codebuddy-acp.mjs')).isFile();
      } catch { return false; }
    });
    versions.sort((a, b) => fs.statSync(path.join(cacheRoot, a, 'dist', 'codebuddy-acp.mjs')).mtimeMs - fs.statSync(path.join(cacheRoot, b, 'dist', 'codebuddy-acp.mjs')).mtimeMs);
    if (versions.length) adapter = path.join(cacheRoot, versions[versions.length - 1], 'dist', 'codebuddy-acp.mjs');
  }
  if (!adapter) {
    console.error(`Could not locate installed codebuddy-acp.mjs under ${cacheRoot}. Run codebuddy plugin install tern@codebuddy-tern first.`);
    process.exit(1);
  }
  entry = { id: 'codebuddy', name: 'CodeBuddy', command: process.execPath, args: [adapter] };
}

const settings = fs.existsSync(settingsPath) ? JSON.parse(fs.readFileSync(settingsPath, 'utf8')) : {};
const custom = Array.isArray(settings.agents?.custom) ? settings.agents.custom : [];
const existing = custom.find((a) => a && a.id === entry.id) ?? null;
let prior = { previousCustomAgent: existing, shellFiles: [] };
try {
  const prev = JSON.parse(fs.readFileSync(statePath, 'utf8'));
  if (prev && Object.prototype.hasOwnProperty.call(prev, 'previousCustomAgent')) prior.previousCustomAgent = prev.previousCustomAgent;
  if (prev && typeof prev.previousHadAgentCommand === 'boolean') {
    prior.previousHadAgentCommand = prev.previousHadAgentCommand;
    prior.previousAgentCommand = prev.previousAgentCommand ?? null;
    prior.appliedAgentCommand = prev.appliedAgentCommand ?? null;
  }
} catch { /* first install */ }
if (target === 'hermes') {
  if (typeof prior.previousHadAgentCommand !== 'boolean') {
    prior.previousHadAgentCommand = Object.prototype.hasOwnProperty.call(settings, 'agent_command');
    prior.previousAgentCommand = settings.agent_command ?? null;
  }
  if (hermesAgentCmd) prior.appliedAgentCommand = hermesAgentCmd;
}

if (fs.existsSync(settingsPath)) fs.copyFileSync(settingsPath, settingsPath + stateSpec.bak);
const nextCustom = custom.filter((a) => !(a && a.id === entry.id));
nextCustom.push(entry);
settings.agents = { ...(settings.agents || {}), custom: nextCustom };
if (hermesAgentCmd) settings.agent_command = hermesAgentCmd;
fs.writeFileSync(settingsPath, JSON.stringify(settings, null, 2) + '\n');

if (shellHook) {
  const added = applyShellHook();
  const known = Array.isArray(prior.shellFiles) ? prior.shellFiles : [];
  prior.shellFiles = [...new Set([...known, ...added])];
}
fs.writeFileSync(statePath, JSON.stringify(prior, null, 2) + '\n');

// Reload running Tern settings so its in-memory model includes agents.custom (prevents Settings UI saves from clobbering it).
run(ternBin, ['ctl', 'plugins', 'run', 'reload_config'], { quiet: true, allowFail: true });
console.log(`[tern] Registered custom agent "${entry.id}" in ${settingsPath}`);

console.log(`
Ready! Open Tern and try:
  - In a Tern shell on this machine: tern acp ${target}
${target === 'hermes' ? `  - New agent block (Ctrl+Shift+A / ⇧⌘A) uses \`tern acp hermes\` when set in the window's agent_command
  - For a remote window (e.g. Tern on Mac attached to this Linux host), the window half loads from the
    window machine's plugins folder. On that machine run:
    tern plugin install github.com/${remoteRepo}/hermes/tern-plugin
    and/or set agent_command on that machine to "tern acp hermes".` : `  - Command palette: New ${entry.name} Chat`}
`);
