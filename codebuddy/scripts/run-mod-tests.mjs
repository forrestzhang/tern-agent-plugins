import { mkdirSync, mkdtempSync, copyFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const dir = mkdtempSync(join(tmpdir(), 'cb-tern-mod-test-'));

try {
  mkdirSync(join(dir, 'hooks'), { recursive: true });
  mkdirSync(join(dir, '.codebuddy-plugin'), { recursive: true });
  writeFileSync(join(dir, '.codebuddy-plugin', 'plugin.json'), JSON.stringify({
    name: 'codebuddy-tern-mod-test',
    version: '0.1.0',
    hooks: './hooks/hooks.json',
    userConfig: {
      statusReports: { type: 'boolean', title: 'Status reports', description: 'Toggle status reports', default: true },
      nativeEditor: { type: 'boolean', title: 'Native editor', description: 'Toggle native editor', default: true },
    },
  }));
  copyFileSync(join(root, 'hooks', 'hooks.json'), join(dir, 'hooks', 'hooks.json'));
  copyFileSync(join(root, 'hooks', 'register.ts'), join(dir, 'hooks', 'register.ts'));
  copyFileSync(join(root, 'tests', 'mod-src', 'register.test.ts'), join(dir, 'register.test.ts'));

  const r = spawnSync('codebuddy', ['plugin', 'test', dir], { stdio: 'inherit', timeout: 120000 });
  if (r.status !== 0) {
    console.error('Mod tests failed with exit code', r.status);
    process.exit(r.status ?? 1);
  }
} finally {
  rmSync(dir, { recursive: true, force: true });
}
