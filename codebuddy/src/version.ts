import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { version as pkgVersion } from '../package.json';
import type { CodebuddyLaunch } from './cli-locator';
import { findCodebuddy } from './cli-locator';

/**
 * Derive the version shown for CodeBuddy from CodeBuddy's own version (`X.Y.Z`).
 * Major/minor follow CodeBuddy and the patch carries a +100 offset (`X.Y.(Z+100)`)
 * so it always changes when CodeBuddy changes yet never equals CodeBuddy's patch.
 */
export function deriveCodebuddyVersion(rawVersion: string | undefined | null): string | undefined {
  if (!rawVersion) return undefined;
  const m = /(\d+)\.(\d+)\.(\d+)/.exec(rawVersion);
  if (!m) return undefined;
  return `${m[1]}.${m[2]}.${Number(m[3]) + 100}`;
}

const detectedCache = new Map<string, string | undefined>();

function readPackageVersion(pkgJsonPath: string): string | undefined {
  try {
    if (!existsSync(pkgJsonPath)) return undefined;
    const data = JSON.parse(readFileSync(pkgJsonPath, 'utf8')) as { name?: unknown; version?: unknown };
    if (typeof data.name === 'string' && data.name.includes('codebuddy') && typeof data.version === 'string' && /\d+\.\d+\.\d+/.test(data.version)) {
      return data.version;
    }
  } catch { /* ignore unreadable/invalid package.json */ }
  return undefined;
}

export function detectCodebuddyVersion(launch?: CodebuddyLaunch, fresh = false): string | undefined {
  const resolved = launch ?? findCodebuddy();
  const key = `${resolved.binPath}|${resolved.command}|${resolved.prefixArgs.join(' ')}`;
  if (!fresh && detectedCache.has(key)) return detectedCache.get(key);

  let found: string | undefined;
  const candidates = new Set<string>();
  try {
    const real = existsSync(resolved.binPath) ? realpathSync(resolved.binPath) : resolved.binPath;
    const dir = dirname(real);
    candidates.add(resolve(dir, '..', 'package.json'));
    candidates.add(resolve(dir, 'package.json'));
  } catch { /* ignore */ }
  for (const arg of resolved.prefixArgs) {
    if (/\.[cm]?js$/.test(arg)) {
      candidates.add(resolve(dirname(arg), '..', 'package.json'));
      candidates.add(resolve(dirname(arg), 'package.json'));
    }
  }
  for (const p of candidates) {
    const v = readPackageVersion(p);
    if (v) { found = v; break; }
  }

  if (!found) {
    const attempts: Array<[string, string[]]> = [[resolved.binPath || 'codebuddy', ['--version']]];
    if (resolved.command && (resolved.command !== resolved.binPath || resolved.prefixArgs.length)) {
      attempts.push([resolved.command, [...resolved.prefixArgs, '--version']]);
    }
    for (const [cmd, args] of attempts) {
      try {
        const out = execFileSync(cmd, args, { encoding: 'utf8', timeout: 4000, stdio: ['ignore', 'pipe', 'ignore'] });
        const m = /(\d+\.\d+\.\d+)/.exec(out);
        if (m) { found = m[0]; break; }
      } catch { /* try next */ }
    }
  }

  detectedCache.set(key, found);
  return found;
}

export function getCodebuddyDisplayVersion(launch?: CodebuddyLaunch, fresh = false): string {
  return deriveCodebuddyVersion(detectCodebuddyVersion(launch, fresh)) ?? pkgVersion;
}

export function getCodebuddyRawVersion(launch?: CodebuddyLaunch): string | undefined {
  return detectCodebuddyVersion(launch);
}
