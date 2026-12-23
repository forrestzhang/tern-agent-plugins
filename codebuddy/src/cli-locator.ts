import { accessSync, constants, existsSync, readdirSync, realpathSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { delimiter, dirname, join, resolve } from 'node:path';
import { execFileSync } from 'node:child_process';

export interface CodebuddyLaunch {
  /** Binary path on disk (may be a node shebang script). */
  binPath: string;
  /** Command to spawn for headless stream-json sessions (prefers current node + headless bundle). */
  command: string;
  prefixArgs: string[];
}

export interface TernLaunch {
  binPath: string;
  found: boolean;
}

function isExecutable(p: string): boolean {
  try {
    accessSync(p, constants.X_OK);
    return statSync(p).isFile();
  } catch {
    return false;
  }
}

export function whichInPath(name: string, env: NodeJS.ProcessEnv = process.env): string | undefined {
  const pathEnv = env.PATH || '';
  for (const dir of pathEnv.split(delimiter)) {
    if (!dir) continue;
    const candidate = join(dir, name);
    if (isExecutable(candidate)) return candidate;
  }
  return undefined;
}

let cachedTern: TernLaunch | undefined;

export function findTern(env: NodeJS.ProcessEnv = process.env, fresh = false): TernLaunch {
  if (cachedTern && !fresh && env === process.env) return cachedTern;
  const explicit = env.TERN_EXE;
  const candidates = [
    explicit && isExecutable(explicit) ? explicit : undefined,
    whichInPath('tern', env),
    '/Applications/Tern.app/Contents/MacOS/tern',
    join(homedir(), 'Applications', 'Tern.app', 'Contents', 'MacOS', 'tern'),
    '/usr/local/bin/tern',
  ].filter((x): x is string => Boolean(x));

  const binPath = candidates[0] ?? 'tern';
  const result: TernLaunch = { binPath, found: candidates.length > 0 };
  if (env === process.env) cachedTern = result;
  return result;
}

function toLaunch(binPath: string): CodebuddyLaunch {
  try {
    const real = realpathSync(binPath);
    // Installed npm package layout: <pkg>/bin/codebuddy -> <pkg>/dist/codebuddy-headless.js
    const sibling = resolve(dirname(real), '..', 'dist', 'codebuddy-headless.js');
    if (existsSync(sibling)) {
      return { binPath: real, command: process.execPath, prefixArgs: [sibling] };
    }
    if (real.endsWith('.js') || real.endsWith('.mjs')) {
      return { binPath: real, command: process.execPath, prefixArgs: [real] };
    }
    return { binPath: real, command: real, prefixArgs: [] };
  } catch {
    return { binPath, command: binPath, prefixArgs: [] };
  }
}

let cachedCodebuddy: CodebuddyLaunch | undefined;

export function findCodebuddy(env: NodeJS.ProcessEnv = process.env): CodebuddyLaunch {
  if (cachedCodebuddy && env === process.env) return cachedCodebuddy;
  const explicit = env.CODEBUDDY_CLI_PATH || env.CODEBUDDY_CODE_PATH;
  if (explicit && existsSync(explicit)) {
    const launch = toLaunch(explicit);
    if (env === process.env) cachedCodebuddy = launch;
    return launch;
  }

  const onPath = whichInPath('codebuddy', env);
  if (onPath) {
    const launch = toLaunch(onPath);
    if (env === process.env) cachedCodebuddy = launch;
    return launch;
  }

  // GUI apps on macOS inherit a sparse PATH: ask the login shell.
  try {
    const shell = env.SHELL || '/bin/zsh';
    const out = execFileSync(shell, ['-lc', 'command -v codebuddy'], {
      encoding: 'utf8',
      timeout: 4000,
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim().split('\n').pop();
    if (out && isExecutable(out.trim())) {
      const launch = toLaunch(out.trim());
      if (env === process.env) cachedCodebuddy = launch;
      return launch;
    }
  } catch { /* fall through to well-known paths */ }

  const nvmDir = join(homedir(), '.nvm', 'versions', 'node');
  const nvmCandidates: string[] = [];
  try {
    for (const ver of readdirSync(nvmDir).sort().reverse()) {
      nvmCandidates.push(join(nvmDir, ver, 'bin', 'codebuddy'));
    }
  } catch { /* no nvm */ }
  for (const p of [join(homedir(), '.local', 'bin', 'codebuddy'), '/usr/local/bin/codebuddy', '/opt/homebrew/bin/codebuddy', ...nvmCandidates]) {
    if (isExecutable(p)) {
      const launch = toLaunch(p);
      if (env === process.env) cachedCodebuddy = launch;
      return launch;
    }
  }
  return { binPath: 'codebuddy', command: 'codebuddy', prefixArgs: [] };
}
