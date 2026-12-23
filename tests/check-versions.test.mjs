import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const checkScript = path.join(root, 'scripts', 'check.mjs');

function copyInto(srcRel, dstRoot) {
  const dst = path.join(dstRoot, srcRel);
  fs.mkdirSync(path.dirname(dst), { recursive: true });
  fs.copyFileSync(path.join(root, srcRel), dst);
}

function makeCheckTree(mutate) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'check-versions-test-'));
  for (const f of [
    'scripts/check.mjs',
    '.codebuddy-plugin/marketplace.json',
    'codebuddy/.codebuddy-plugin/marketplace.json',
    'codebuddy/.codebuddy-plugin/plugin.json',
    'codebuddy/package.json',
    'codebuddy/tern-plugin/plugin.toml',
    'hermes/package.json',
    'hermes/tern-plugin/plugin.toml',
    'README.md',
    'INSTALL.md',
    'LICENSE',
    'docs/installation.md',
    'codebuddy/dist/codebuddy-acp.mjs',
    'codebuddy/dist/mcp-server.mjs',
    'codebuddy/dist/surface-host.mjs',
  ]) copyInto(f, dir);
  mutate?.(dir);
  return dir;
}

function runCheck(cwd) {
  return spawnSync(process.execPath, [path.join(cwd, 'scripts', 'check.mjs')], { encoding: 'utf8' });
}

test('check.mjs passes on current repository versions', () => {
  const r = spawnSync(process.execPath, [checkScript], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
});

test('check.mjs rejects package.json version drift from plugin.json', () => {
  const dir = makeCheckTree((d) => {
    const pkgPath = path.join(d, 'codebuddy', 'package.json');
    const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
    pkg.version = '9.9.9';
    fs.writeFileSync(pkgPath, JSON.stringify(pkg));
  });
  try {
    const r = runCheck(dir);
    assert.notEqual(r.status, 0);
    assert.match(r.stderr, /package\.json version 9\.9\.9 != plugin\.json version/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('codebuddy plugin.toml version is CodeBuddy-derived, independent of plugin.json, with distinct patch offset', () => {
  // Independent from plugin.json (0.1.4) and different from repo default is fine as long as patch >= 100.
  const okDir = makeCheckTree((d) => {
    const p = path.join(d, 'codebuddy', 'tern-plugin', 'plugin.toml');
    fs.writeFileSync(p, fs.readFileSync(p, 'utf8').replace(/version = "[^"]+"/, 'version = "2.192.107"'));
  });
  try {
    const r = runCheck(okDir);
    assert.equal(r.status, 0, r.stderr);
  } finally {
    fs.rmSync(okDir, { recursive: true, force: true });
  }

  // Raw CodeBuddy patch number (e.g. 2.191.6) must be rejected because patch < 100 is not distinct.
  const badDir = makeCheckTree((d) => {
    const p = path.join(d, 'codebuddy', 'tern-plugin', 'plugin.toml');
    fs.writeFileSync(p, fs.readFileSync(p, 'utf8').replace(/version = "[^"]+"/, 'version = "2.191.6"'));
  });
  try {
    const r = runCheck(badDir);
    assert.notEqual(r.status, 0);
    assert.match(r.stderr, /tern-plugin\/plugin\.toml version 2\.191\.6/);
    assert.match(r.stderr, /patch \+ 100/);
  } finally {
    fs.rmSync(badDir, { recursive: true, force: true });
  }
});
