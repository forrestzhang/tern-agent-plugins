#!/usr/bin/env node
/**
 * Derive the Tern companion plugin's displayed version from CodeBuddy's own version:
 *   CodeBuddy X.Y.Z -> plugin.toml version X.Y.(Z+100)
 * so major/minor/patch all track CodeBuddy automatically while the patch number
 * stays distinct from CodeBuddy's official patch number.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export function deriveCodebuddyVersion(rawVersion) {
  if (!rawVersion) return undefined;
  const m = /(\d+)\.(\d+)\.(\d+)/.exec(String(rawVersion));
  if (!m) return undefined;
  return `${m[1]}.${m[2]}.${Number(m[3]) + 100}`;
}

export function detectCodebuddyVersion(codebuddyBin = 'codebuddy') {
  try {
    const real = fs.realpathSync(codebuddyBin);
    const pkgPath = path.resolve(path.dirname(real), '..', 'package.json');
    if (fs.existsSync(pkgPath)) {
      const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
      if (typeof pkg.version === 'string' && /\d+\.\d+\.\d+/.test(pkg.version)) return pkg.version;
    }
  } catch { /* fall back to --version */ }
  try {
    return execFileSync(codebuddyBin, ['--version'], { encoding: 'utf8', timeout: 8000, stdio: ['ignore', 'pipe', 'ignore'] }).trim() || undefined;
  } catch {
    return undefined;
  }
}

export function syncPluginTomlVersion(manifestPath, derivedVersion) {
  if (!derivedVersion || !fs.existsSync(manifestPath)) return { updated: false, version: derivedVersion };
  const text = fs.readFileSync(manifestPath, 'utf8');
  if (!/^version\s*=\s*"[^"]*"/m.test(text)) return { updated: false, version: derivedVersion };
  const next = text.replace(/^version\s*=\s*"[^"]*"/m, `version = "${derivedVersion}"`);
  if (next === text) return { updated: false, version: derivedVersion };
  fs.writeFileSync(manifestPath, next, 'utf8');
  return { updated: true, version: derivedVersion };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const target = process.argv[2] || path.join(root, 'tern-plugin', 'plugin.toml');
  const cbBin = process.argv[3] || 'codebuddy';
  const derived = deriveCodebuddyVersion(detectCodebuddyVersion(cbBin));
  const res = syncPluginTomlVersion(target, derived);
  console.log(res.version ? `${target}: version ${res.version} (${res.updated ? 'updated' : 'unchanged'})` : `${target}: CodeBuddy version not detected, skipped`);
}
