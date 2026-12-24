import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const installer = path.join(root, 'scripts', 'install.mjs');
const uninstaller = path.join(root, 'scripts', 'uninstall.mjs');

function writeStub(binDir, name, scriptBody) {
  const p = path.join(binDir, name);
  fs.writeFileSync(p, `#!/usr/bin/env node\nconst fs = require('node:fs');\nconst path = require('node:path');\n${scriptBody}\n`, { mode: 0o755 });
}

function makeSandbox({ cacheVersions = [], orphanedVersions = [], failSteps = [], cbCacheVersion = '0.1.1', cbVersion = '', settings } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tern-remote-install-test-'));
  const home = path.join(dir, 'home');
  const binDir = path.join(dir, 'bin');
  const ternCfg = path.join(dir, 'tern-cfg');
  const cbCfg = path.join(dir, 'cb-cfg');
  const callsLog = path.join(dir, 'calls.jsonl');
  for (const d of [home, binDir, ternCfg, cbCfg]) fs.mkdirSync(d, { recursive: true });
  fs.writeFileSync(path.join(home, '.zshrc'), 'export KEEP_ME=1\n');

  for (const v of cacheVersions) {
    const cacheDir = path.join(cbCfg, 'plugins', 'cache', 'codebuddy-tern', 'tern', v);
    fs.mkdirSync(path.join(cacheDir, 'dist'), { recursive: true });
    fs.writeFileSync(path.join(cacheDir, 'dist', 'codebuddy-acp.mjs'), `// cached adapter ${v}\n`);
    if (orphanedVersions.includes(v)) {
      fs.writeFileSync(path.join(cacheDir, '.orphaned_at'), '1234567890');
    }
  }
  if (settings) {
    fs.writeFileSync(path.join(ternCfg, 'settings.json'), JSON.stringify(settings, null, 2));
  }

  const failList = JSON.stringify(failSteps);
  writeStub(binDir, 'tern', `
const args = process.argv.slice(2);
fs.appendFileSync(${JSON.stringify(callsLog)}, JSON.stringify({ bin: 'tern', args }) + '\\n');
if (args[0] === 'plugin' && args[1] === 'dir') {
  const pd = path.join(process.env.TERN_CONFIG_DIR, 'plugins');
  fs.mkdirSync(pd, { recursive: true });
  console.log(pd);
  process.exit(0);
}
if (args[0] === 'plugin' && args[1] === 'install') {
  if (${failList}.includes('tern-plugin-install')) {
    console.error('simulated tern plugin install failure');
    process.exit(1);
  }
  const url = args[2] || '';
  const name = url.includes('/hermes/') ? 'hermes' : 'codebuddy';
  const dst = path.join(process.env.TERN_CONFIG_DIR, 'plugins', name);
  fs.mkdirSync(dst, { recursive: true });
  fs.writeFileSync(path.join(dst, 'plugin.toml'), name === 'codebuddy' ? 'schema = 1\\nid = "codebuddy"\\nversion = "0.0.0"\\n' : 'schema = 1\\n');
  process.exit(0);
}
process.exit(0);
`);
  writeStub(binDir, 'codebuddy', `
const args = process.argv.slice(2);
fs.appendFileSync(${JSON.stringify(callsLog)}, JSON.stringify({ bin: 'codebuddy', args }) + '\\n');
if (args.length === 1 && args[0] === '--version') {
  if (process.env.FAKE_CB_VERSION) console.log(process.env.FAKE_CB_VERSION);
  process.exit(0);
}
let step = null;
if (args[0] === 'plugin' && args[1] === 'marketplace' && args[2] === 'add') step = 'marketplace-add';
else if (args[0] === 'plugin' && args[1] === 'marketplace' && args[2] === 'update') step = 'marketplace-update';
else if (args[0] === 'plugin' && args[1] === 'install') step = 'install';
else if (args[0] === 'plugin' && args[1] === 'update') step = 'update';
if (step && ${failList}.includes(step)) {
  console.error('simulated ' + step + ' failure');
  process.exit(1);
}
if ((step === 'install' || step === 'update') && process.env.FAKE_CB_CACHE_VERSION) {
  const v = process.env.FAKE_CB_CACHE_VERSION;
  const dst = path.join(process.env.CODEBUDDY_CONFIG_DIR, 'plugins', 'cache', 'codebuddy-tern', 'tern', v, 'dist');
  fs.mkdirSync(dst, { recursive: true });
  fs.writeFileSync(path.join(dst, 'codebuddy-acp.mjs'), '// fresh adapter ' + v + '\\n');
}
process.exit(0);
`);
  writeStub(binDir, 'hermes', `
const args = process.argv.slice(2);
fs.appendFileSync(${JSON.stringify(callsLog)}, JSON.stringify({ bin: 'hermes', args }) + '\\n');
if (args[0] === 'acp' && args[1] === '--check') console.log('Hermes ACP check OK');
process.exit(0);
`);

  const env = {
    ...process.env,
    HOME: home,
    PATH: `${binDir}${path.delimiter}${process.env.PATH}`,
    TERN_EXE: path.join(binDir, 'tern'),
    TERN_CONFIG_DIR: ternCfg,
    CODEBUDDY_CONFIG_DIR: cbCfg,
    FAKE_CB_CACHE_VERSION: cbCacheVersion,
    FAKE_CB_VERSION: cbVersion,
    NO_PROXY: '*',
    HTTPS_PROXY: '',
    HTTP_PROXY: '',
  };

  const runInstall = (target, extraArgs = []) => spawnSync(process.execPath, [installer, target, ...extraArgs], { env, encoding: 'utf8', timeout: 20000 });
  const runUninstall = (target, extraArgs = []) => spawnSync(process.execPath, [uninstaller, target, '--remote', ...extraArgs], { env, encoding: 'utf8', timeout: 20000 });
  const readSettings = () => JSON.parse(fs.readFileSync(path.join(ternCfg, 'settings.json'), 'utf8'));
  const readCalls = () => (fs.existsSync(callsLog) ? fs.readFileSync(callsLog, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);

  return { dir, ternCfg, cbCfg, home, runInstall, runUninstall, readSettings, readCalls };
}

test('remote CodeBuddy install registers the freshly cached adapter and installs Tern plugin', () => {
  const sb = makeSandbox({ cbCacheVersion: '0.1.1' });
  try {
    const r = sb.runInstall('codebuddy', ['--from-github', 'acme/plugins', '--shell-hook']);
    assert.equal(r.status, 0, `expected success: ${r.stdout}\n${r.stderr}`);
    const s = sb.readSettings();
    const cb = s.agents.custom.find((a) => a.id === 'codebuddy');
    assert.ok(cb.args[0].endsWith('/0.1.1/dist/codebuddy-acp.mjs'), `unexpected adapter path: ${cb.args[0]}`);
    assert.ok(fs.existsSync(cb.args[0]));
    const calls = sb.readCalls();
    assert.ok(calls.some((c) => c.bin === 'codebuddy' && c.args.join(' ') === 'plugin marketplace add acme/plugins'));
    assert.ok(calls.some((c) => c.bin === 'codebuddy' && c.args.join(' ') === 'plugin marketplace update codebuddy-tern'));
    assert.ok(calls.some((c) => c.bin === 'codebuddy' && c.args.join(' ') === 'plugin install tern@codebuddy-tern --scope user'));
    assert.ok(calls.some((c) => c.bin === 'tern' && c.args.includes('github.com/acme/plugins/codebuddy/tern-plugin') && c.args.includes('--force')));
    assert.ok(calls.some((c) => c.bin === 'tern' && c.args.join(' ') === 'ctl plugins run reload_config'), 'must trigger Tern reload_config after writing settings.json');
    assert.ok(fs.readFileSync(path.join(sb.home, '.zshrc'), 'utf8').includes('# >>> codebuddy-tern acp >>>'));
  } finally {
    fs.rmSync(sb.dir, { recursive: true, force: true });
  }
});

test('remote CodeBuddy install fails loudly on marketplace update failure instead of using stale cache', () => {
  const sb = makeSandbox({
    cacheVersions: ['0.1.0'],
    failSteps: ['marketplace-update'],
    settings: { agents: { custom: [{ id: 'codebuddy', name: 'PriorAgent', command: '/prior/adapter.mjs', args: [] }] } },
  });
  try {
    const r = sb.runInstall('codebuddy', ['--from-github', 'acme/plugins']);
    assert.notEqual(r.status, 0, `must not exit 0 when marketplace update fails and stale cache exists:\n${r.stdout}`);
    assert.ok(!(r.stdout || '').includes('Ready!'), 'must not print Ready! on failed marketplace update');
    assert.ok((r.stderr || '').includes('simulated marketplace-update failure'), `stderr should surface underlying cause: ${r.stderr}`);
    assert.equal(sb.readSettings().agents.custom[0].name, 'PriorAgent', 'settings.json must remain untouched on failure');
    assert.ok(!fs.existsSync(path.join(sb.ternCfg, 'plugins', 'codebuddy')), 'Tern plugin must not be installed when marketplace step failed');
  } finally {
    fs.rmSync(sb.dir, { recursive: true, force: true });
  }
});

test('remote CodeBuddy install fails loudly when both plugin install and update fail despite old cache', () => {
  const sb = makeSandbox({
    cacheVersions: ['0.1.0'],
    failSteps: ['install', 'update'],
  });
  try {
    const r = sb.runInstall('codebuddy', ['--from-github', 'acme/plugins']);
    assert.notEqual(r.status, 0, `must not fall back to stale cache silently:\n${r.stdout}`);
    assert.ok(!(r.stdout || '').includes('Ready!'));
    assert.ok(!sb.readCalls().some((c) => c.args.join(' ') === 'ctl plugins run reload_config'), 'must not reload settings when settings.json was not written');
  } finally {
    fs.rmSync(sb.dir, { recursive: true, force: true });
  }
});

test('remote CodeBuddy install falls back to plugin update when plugin install fails and update succeeds', () => {
  const sb = makeSandbox({ failSteps: ['install'], cbCacheVersion: '0.1.2' });
  try {
    const r = sb.runInstall('codebuddy', ['--from-github', 'acme/plugins']);
    assert.equal(r.status, 0, `expected update fallback to succeed: ${r.stdout}\n${r.stderr}`);
    assert.ok(sb.readCalls().some((c) => c.bin === 'codebuddy' && c.args[1] === 'update'));
    assert.ok(sb.readSettings().agents.custom.find((a) => a.id === 'codebuddy').args[0].endsWith('/0.1.2/dist/codebuddy-acp.mjs'));
  } finally {
    fs.rmSync(sb.dir, { recursive: true, force: true });
  }
});

test('remote CodeBuddy install --skip-codebuddy skips CodeBuddy CLI but keeps Tern plugin install', () => {
  const sb = makeSandbox({ cacheVersions: ['0.1.0'] });
  try {
    const r = sb.runInstall('codebuddy', ['--from-github', 'acme/plugins', '--skip-codebuddy']);
    assert.equal(r.status, 0, `expected success with --skip-codebuddy: ${r.stderr}`);
    assert.ok(!sb.readCalls().some((c) => c.bin === 'codebuddy'), 'codebuddy CLI should not be invoked with --skip-codebuddy');
    assert.ok(sb.readSettings().agents.custom.find((a) => a.id === 'codebuddy').args[0].endsWith('/0.1.0/dist/codebuddy-acp.mjs'));
    assert.ok(fs.existsSync(path.join(sb.ternCfg, 'plugins', 'codebuddy', 'plugin.toml')));
  } finally {
    fs.rmSync(sb.dir, { recursive: true, force: true });
  }
});

test('remote CodeBuddy adapter lookup skips orphaned cache directories', () => {
  const sb = makeSandbox({
    cacheVersions: ['0.1.0', '0.1.1'],
    orphanedVersions: ['0.1.1'],
  });
  try {
    // Touch orphaned 0.1.1 so its mtime is strictly newer than 0.1.0.
    const orphanAdapter = path.join(sb.cbCfg, 'plugins', 'cache', 'codebuddy-tern', 'tern', '0.1.1', 'dist', 'codebuddy-acp.mjs');
    const future = new Date(Date.now() + 60_000);
    fs.utimesSync(orphanAdapter, future, future);
    const r = sb.runInstall('codebuddy', ['--from-github', 'acme/plugins', '--skip-codebuddy']);
    assert.equal(r.status, 0, r.stderr);
    const cb = sb.readSettings().agents.custom.find((a) => a.id === 'codebuddy');
    assert.ok(cb.args[0].includes('/0.1.0/'), `expected non-orphaned 0.1.0 adapter, got ${cb.args[0]}`);
  } finally {
    fs.rmSync(sb.dir, { recursive: true, force: true });
  }
});

test('remote CodeBuddy install auto-derives Tern plugin.toml version from CodeBuddy version and updates on change', () => {
  const sb = makeSandbox({ cbCacheVersion: '0.1.3', cbVersion: '2.192.3' });
  try {
    const r = sb.runInstall('codebuddy', ['--from-github', 'acme/plugins']);
    assert.equal(r.status, 0, r.stderr);
    const tomlPath = path.join(sb.ternCfg, 'plugins', 'codebuddy', 'plugin.toml');
    assert.match(fs.readFileSync(tomlPath, 'utf8'), /version = "2\.192\.103"/);
    assert.ok(sb.readCalls().some((c) => c.bin === 'tern' && c.args.join(' ') === 'plugin reload codebuddy'));

    // Simulate CodeBuddy upgrading to a new version; installing for it derives the new version.
    const sb2 = makeSandbox({ cbCacheVersion: '0.1.3', cbVersion: '2.193.0' });
    try {
      const r2 = sb2.runInstall('codebuddy', ['--from-github', 'acme/plugins']);
      assert.equal(r2.status, 0, r2.stderr);
      const toml2 = path.join(sb2.ternCfg, 'plugins', 'codebuddy', 'plugin.toml');
      assert.match(fs.readFileSync(toml2, 'utf8'), /version = "2\.193\.100"/);
    } finally {
      fs.rmSync(sb2.dir, { recursive: true, force: true });
    }
  } finally {
    fs.rmSync(sb.dir, { recursive: true, force: true });
  }
});

test('remote Hermes install still works and records custom agent', () => {
  const sb = makeSandbox();
  try {
    const r = sb.runInstall('hermes', ['--from-github', 'acme/plugins', '--skip-check']);
    assert.equal(r.status, 0, r.stderr);
    const s = sb.readSettings();
    const h = s.agents.custom.find((a) => a.id === 'hermes');
    assert.ok(h && JSON.stringify(h.args) === JSON.stringify(['acp']));
    assert.ok(fs.existsSync(path.join(sb.ternCfg, 'plugins', 'hermes', 'plugin.toml')));
    assert.ok(s.agent_command && s.agent_command.includes('tern acp hermes'), `expected agent_command for Hermes, got ${s.agent_command}`);
  } finally {
    fs.rmSync(sb.dir, { recursive: true, force: true });
  }
});

test('remote Hermes --no-default leaves agent_command untouched', () => {
  const sb = makeSandbox({ settings: { agent_command: 'omp', agents: { custom: [] } } });
  try {
    const r = sb.runInstall('hermes', ['--from-github', 'acme/plugins', '--skip-check', '--no-default']);
    assert.equal(r.status, 0, r.stderr);
    assert.equal(sb.readSettings().agent_command, 'omp');
  } finally {
    fs.rmSync(sb.dir, { recursive: true, force: true });
  }
});

test('remote Hermes registers bridge launch when plugin ships acp_bridge.py and runtime resolves', () => {
  const sb = makeSandbox();
  try {
    // Pre-place bridge file: stub `tern plugin install` mkdirSyncs without wiping existing files.
    const plugDir = path.join(sb.ternCfg, 'plugins', 'hermes');
    fs.mkdirSync(plugDir, { recursive: true });
    fs.writeFileSync(path.join(plugDir, 'acp_bridge.py'), '# test bridge\n');
    const nodeStub = path.join(sb.dir, 'fake-python');
    fs.writeFileSync(nodeStub, '#!/usr/bin/env node\nprocess.exit(0);\n', { mode: 0o755 });
    const fakeCode = "import runpy\n# import hermes_bootstrap\nrunpy.run_module('acp_adapter.entry')";
    const hermesStub = path.join(sb.dir, 'bin', 'hermes');
    fs.writeFileSync(hermesStub, `#!/usr/bin/env node
const args = process.argv.slice(2);
if (args[0] === '--print-runtime-command') {
  console.log(JSON.stringify([${JSON.stringify(nodeStub)}, '-I', '-c', ${JSON.stringify(fakeCode)}]));
}
process.exit(0);
`, { mode: 0o755 });

    const r = sb.runInstall('hermes', ['--from-github', 'acme/plugins', '--skip-check']);
    assert.equal(r.status, 0, r.stderr);
    const h = sb.readSettings().agents.custom.find((a) => a.id === 'hermes');
    assert.equal(h.command, nodeStub);
    assert.equal(h.args[0], '-I');
    assert.equal(h.args[1], '-B');
    assert.ok(h.args[3].includes('runpy.run_path('), 'bridge run_path should be spliced');
    assert.ok(h.args[3].includes(path.join(plugDir, 'acp_bridge.py')), 'bridge path should point at installed plugin copy');
  } finally {
    fs.rmSync(sb.dir, { recursive: true, force: true });
  }
});

test('remote Hermes without --shell-hook never strips existing shell hooks on uninstall; --shell-hook uninstall cleans only recorded rc files', () => {
  const sb = makeSandbox();
  try {
    const bashrc = path.join(sb.home, '.bashrc');
    const foreignBlock = '\n# >>> hermes-tern acp >>>\nhermes() { command "/other/place/tern" acp hermes; }\n# <<< hermes-tern acp <<<\n';
    fs.writeFileSync(bashrc, '# user bashrc\n' + foreignBlock);

    // 1. Install without --shell-hook, then uninstall: pre-existing hook must survive untouched.
    const r1 = sb.runInstall('hermes', ['--from-github', 'acme/plugins', '--skip-check']);
    assert.equal(r1.status, 0, r1.stderr);
    const st1 = JSON.parse(fs.readFileSync(path.join(sb.ternCfg, 'hermes-tern-install.json'), 'utf8'));
    assert.deepEqual(st1.shellFiles, []);
    const u1 = sb.runUninstall('hermes');
    assert.equal(u1.status, 0, u1.stderr);
    assert.equal(fs.readFileSync(bashrc, 'utf8'), '# user bashrc\n' + foreignBlock, 'uninstall without --shell-hook must not touch pre-existing hook');

    // 2. Install with --shell-hook: recorded files get cleaned, and state.shellFiles is persisted.
    const r2 = sb.runInstall('hermes', ['--from-github', 'acme/plugins', '--skip-check', '--shell-hook']);
    assert.equal(r2.status, 0, r2.stderr);
    const st2 = JSON.parse(fs.readFileSync(path.join(sb.ternCfg, 'hermes-tern-install.json'), 'utf8'));
    assert.ok(st2.shellFiles.includes(bashrc), `state.shellFiles should record bashrc: ${JSON.stringify(st2.shellFiles)}`);
    assert.ok(st2.shellFiles.includes(path.join(sb.home, '.zshrc')));
    const u2 = sb.runUninstall('hermes');
    assert.equal(u2.status, 0, u2.stderr);
    assert.ok(!fs.readFileSync(path.join(sb.home, '.zshrc'), 'utf8').includes('# >>> hermes-tern acp >>>'), 'recorded zshrc wrapper should be removed');
    assert.ok(!fs.readFileSync(bashrc, 'utf8').includes('hermes() {'), 'recorded bashrc wrapper should be replaced and removed cleanly');
    assert.ok(fs.readFileSync(bashrc, 'utf8').includes('# user bashrc'), 'user lines outside managed block preserved');
  } finally {
    fs.rmSync(sb.dir, { recursive: true, force: true });
  }
});
