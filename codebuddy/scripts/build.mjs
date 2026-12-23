import { build } from 'esbuild';
import { mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
mkdirSync(join(root, 'dist'), { recursive: true });

const banner = {
  js: "import { createRequire as __createRequire } from 'node:module'; const require = __createRequire(import.meta.url);",
};

const common = {
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node20',
  banner,
  sourcemap: false,
  logLevel: 'info',
};

await Promise.all([
  build({
    ...common,
    entryPoints: [join(root, 'src', 'adapter.ts')],
    outfile: join(root, 'dist', 'codebuddy-acp.mjs'),
  }),
  build({
    ...common,
    entryPoints: [join(root, 'src', 'mcp-server.ts')],
    outfile: join(root, 'dist', 'mcp-server.mjs'),
  }),
  build({
    ...common,
    entryPoints: [join(root, 'src', 'surface-host.ts')],
    outfile: join(root, 'dist', 'surface-host.mjs'),
  }),
]);

console.log('Built dist/codebuddy-acp.mjs, dist/mcp-server.mjs, dist/surface-host.mjs');
