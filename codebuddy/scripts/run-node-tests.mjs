import { build } from 'esbuild';
import { mkdirSync, readdirSync, rmSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const cacheDir = join(root, 'node_modules', '.cache', 'codebuddy-tern-tests');
rmSync(cacheDir, { recursive: true, force: true });
mkdirSync(cacheDir, { recursive: true });

const banner = "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);";
const entries = {
  'tool-mapper.mjs': 'src/tool-mapper.ts',
  'tsp-view.mjs': 'src/tsp-view.ts',
  'register.mjs': 'hooks/register.ts',
  'version.mjs': 'src/version.ts',
  'local-endpoint.mjs': 'src/local-endpoint.ts',
  'stream-client.mjs': 'src/stream-client.ts',
};

for (const [out, src] of Object.entries(entries)) {
  await build({
    entryPoints: [join(root, src)],
    outfile: join(cacheDir, out),
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node20',
    banner: { js: banner },
    external: ['@stencil-hq/tern'],
    logLevel: 'silent',
  });
}

await build({
  stdin: { contents: "export { plain } from '@stencil-hq/tern';", resolveDir: root },
  outfile: join(cacheDir, 'tern-plain.mjs'),
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node20',
  external: ['@stencil-hq/tern'],
  logLevel: 'silent',
});

const testDir = join(root, 'tests', 'node');
const files = readdirSync(testDir).filter((f) => f.endsWith('.test.mjs')).sort().map((f) => join(testDir, f));

await build({
  stdin: {
    contents: "export { CodebuddyAcpAgent } from './src/acp-agent'; export { CodeBuddyStreamClient } from './src/stream-client';",
    resolveDir: root,
  },
  outfile: join(cacheDir, 'acp-agent.mjs'),
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node20',
  banner: { js: banner },
  external: ['@stencil-hq/tern'],
  logLevel: 'silent',
});

await build({
  entryPoints: [join(root, 'src', 'surface-host.ts')],
  outfile: join(cacheDir, 'surface-host-under-test.mjs'),
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node20',
  banner: { js: banner },
  alias: { '@stencil-hq/tern': join(root, 'tests', 'node', 'fixtures', 'tern-surface-stub.mjs') },
  logLevel: 'silent',
});

const { promise, resolve: done } = Promise.withResolvers();
const child = spawn(process.execPath, ['--test', '--test-force-exit', ...files], {
  cwd: root,
  stdio: 'inherit',
  env: { ...process.env, TEST_LIB_DIR: cacheDir },
});
child.on('exit', (code) => done(code ?? 1));
process.exit(await promise);
