import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import { join } from 'node:path';

const {
  deriveCodebuddyVersion,
  detectCodebuddyVersion,
  getCodebuddyDisplayVersion,
} = await import(join(process.env.TEST_LIB_DIR, 'version.mjs'));
const {
  register,
  deriveCodebuddyVersion: hookDeriveVersion,
} = await import(join(process.env.TEST_LIB_DIR, 'register.mjs'));

test('deriveCodebuddyVersion tracks X.Y.Z and offsets patch by +100 (distinct from CodeBuddy patch)', () => {
  assert.equal(deriveCodebuddyVersion('2.191.6'), '2.191.106');
  assert.equal(deriveCodebuddyVersion('2.191.7'), '2.191.107');
  assert.equal(deriveCodebuddyVersion('2.192.0'), '2.192.100');
  assert.equal(deriveCodebuddyVersion('2.192.0-dev.20261223.t101500.sha1234'), '2.192.100');
  assert.equal(deriveCodebuddyVersion('unknown'), undefined);
  assert.equal(deriveCodebuddyVersion(''), undefined);
  assert.equal(hookDeriveVersion('2.191.6'), '2.191.106');
  assert.equal(hookDeriveVersion('3.1.9-beta'), '3.1.109');
});

test('detectCodebuddyVersion / getCodebuddyDisplayVersion read installed CLI package.json and follow upgrades', (t) => {
  const dir = fs.mkdtempSync(join(os.tmpdir(), 'cb-ver-pkg-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const binDir = join(dir, 'bin');
  fs.mkdirSync(binDir, { recursive: true });
  const binPath = join(binDir, 'codebuddy');
  fs.writeFileSync(binPath, '#!/usr/bin/env node\n', { mode: 0o755 });
  const pkgPath = join(dir, 'package.json');
  fs.writeFileSync(pkgPath, JSON.stringify({ name: '@tencent-ai/codebuddy-code', version: '2.191.6' }));

  const launch = { binPath, command: process.execPath, prefixArgs: [join(dir, 'dist', 'codebuddy-headless.js')] };
  assert.equal(detectCodebuddyVersion(launch, true), '2.191.6');
  assert.equal(getCodebuddyDisplayVersion(launch, true), '2.191.106');

  fs.writeFileSync(pkgPath, JSON.stringify({ name: '@tencent-ai/codebuddy-code', version: '2.191.7' }));
  assert.equal(getCodebuddyDisplayVersion(launch, true), '2.191.107', 'patch upgrade must auto-change derived version');

  fs.writeFileSync(pkgPath, JSON.stringify({ name: '@tencent-ai/codebuddy-code', version: '2.192.0' }));
  assert.equal(getCodebuddyDisplayVersion(launch, true), '2.192.100', 'minor upgrade must auto-change derived version');
});

test('getCodebuddyDisplayVersion falls back to `<bin> --version` when package.json is unavailable', (t) => {
  const dir = fs.mkdtempSync(join(os.tmpdir(), 'cb-ver-bin-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const binPath = join(dir, 'fake-cb');
  fs.writeFileSync(binPath, '#!/bin/sh\necho "2.200.9 (codebuddy)"\n', { mode: 0o755 });
  const launch = { binPath, command: binPath, prefixArgs: [] };
  assert.equal(getCodebuddyDisplayVersion(launch, true), '2.200.109');
});

function makeHostMock({ cbVersion = '2.191.6', env = {}, files = {} } = {}) {
  const store = new Map(Object.entries(files));
  const calls = { version: 0, writes: [], run: [] };
  const $ = {
    plugin: { root: '/plugin/root' },
    env: { get: async (name) => env[name] },
    session: {
      version: async () => {
        calls.version++;
        return { version: cbVersion, base: cbVersion };
      },
    },
    fs: {
      exists: async (p) => store.has(p) || p === '/fake/tern',
      read: async (p) => {
        if (!store.has(p)) throw new Error(`ENOENT: ${p}`);
        return store.get(p);
      },
      write: async (p, text) => { store.set(p, text); calls.writes.push([p, text]); },
    },
    process: {
      run: async (argv) => { calls.run.push(argv); return { exitCode: 0, stdout: '', stderr: '' }; },
    },
  };
  return { $, store, calls };
}

function startHandlerFor() {
  const handlers = {};
  register((ev, fn) => { handlers[ev] = fn; }, {});
  return handlers['session.start'];
}

test('session.start hook auto-syncs installed Tern plugin.toml version and reloads plugin once per process', async () => {
  const manifest = '/tern-cfg/plugins/codebuddy/plugin.toml';
  const initial = 'schema = 1\nid = "codebuddy"\nname = "CodeBuddy"\nversion = "0.1.2"\n';
  const h1 = makeHostMock({
    cbVersion: '2.191.6',
    env: { TERN_CONFIG_DIR: '/tern-cfg', TERN_EXE: '/fake/tern' },
    files: { [manifest]: initial },
  });
  const start = startHandlerFor();
  await start(h1.$, { isInteractive: true, surface: 'terminal' }, (x) => x);

  assert.match(h1.store.get(manifest), /^version = "2\.191\.106"$/m);
  assert.ok(h1.calls.run.some((argv) => argv[0] === '/fake/tern' && argv.slice(1).join(' ') === 'plugin reload codebuddy'));

  // Second session in the same engine process does not re-run version lookup or rewrite files.
  await start(h1.$, { isInteractive: true, surface: 'terminal' }, (x) => x);
  assert.equal(h1.calls.version, 1);
  assert.equal(h1.calls.writes.length, 1);

  // New CodeBuddy process after CLI upgrade auto-derives the new version.
  const h2 = makeHostMock({
    cbVersion: '2.191.7',
    env: { TERN_CONFIG_DIR: '/tern-cfg', TERN_EXE: '/fake/tern' },
    files: { [manifest]: h1.store.get(manifest) },
  });
  await startHandlerFor()(h2.$, { isInteractive: false, surface: 'headless' }, (x) => x);
  assert.match(h2.store.get(manifest), /^version = "2\.191\.107"$/m);
});

test('session.start hook follows codebuddy.path link and never touches foreign plugin manifests', async () => {
  const linkedManifest = '/repo/codebuddy/tern-plugin/plugin.toml';
  const foreignManifest = '/tern-cfg/plugins/codebuddy/plugin.toml';
  const h = makeHostMock({
    cbVersion: '3.5.8',
    env: { TERN_CONFIG_DIR: '/tern-cfg', TERN_EXE: '/fake/tern' },
    files: {
      '/tern-cfg/plugins/codebuddy.path': '/repo/codebuddy/tern-plugin\n',
      [linkedManifest]: 'schema = 1\nid = "codebuddy"\nversion = "9.9.9"\n',
      [foreignManifest]: 'schema = 1\nid = "other-plugin"\nversion = "1.0.0"\n',
    },
  });
  await startHandlerFor()(h.$, { isInteractive: true, surface: 'terminal' }, (x) => x);
  assert.match(h.store.get(linkedManifest), /^version = "3\.5\.108"$/m);
  assert.match(h.store.get(foreignManifest), /^version = "1\.0\.0"$/m, 'manifest with mismatched id must not be overwritten');
});
