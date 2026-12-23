#!/usr/bin/env node
/**
 * Monorepo consistency check (runs in CI and locally via `node scripts/check.mjs`).
 * Verifies:
 *  - root CodeBuddy marketplace.json points to existing plugin subdirs with matching names/versions
 *  - Tern companion plugin manifests exist and declare valid schema/id
 *  - committed prebuilt bundles for CodeBuddy exist (so GitHub installs need no build step)
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const errors = [];
const ok = (msg) => console.log(`  ok  ${msg}`);

// 1. Root CodeBuddy marketplace
const mpPath = path.join(root, '.codebuddy-plugin', 'marketplace.json');
if (!fs.existsSync(mpPath)) {
  errors.push('Missing root .codebuddy-plugin/marketplace.json');
} else {
  const mp = JSON.parse(fs.readFileSync(mpPath, 'utf8'));
  if (!Array.isArray(mp.plugins) || mp.plugins.length === 0) {
    errors.push('Root marketplace.json has no plugins');
  } else {
    for (const entry of mp.plugins) {
      const pluginDir = path.resolve(root, entry.source || '');
      const pjPath = path.join(pluginDir, '.codebuddy-plugin', 'plugin.json');
      if (!fs.existsSync(pjPath)) {
        errors.push(`marketplace plugin "${entry.name}" source ${entry.source} has no .codebuddy-plugin/plugin.json`);
        continue;
      }
      const pj = JSON.parse(fs.readFileSync(pjPath, 'utf8'));
      if (pj.name !== entry.name) errors.push(`marketplace name "${entry.name}" != plugin.json name "${pj.name}"`);
      if (entry.version && pj.version && entry.version !== pj.version) {
        errors.push(`marketplace version ${entry.version} != plugin.json version ${pj.version} for ${entry.name}`);
      }
      ok(`marketplace plugin ${entry.name} -> ${entry.source}`);
    }
  }
}

// 2. Tern companion plugins (*/tern-plugin/plugin.toml)
const agentDirs = fs.readdirSync(root, { withFileTypes: true })
  .filter((d) => d.isDirectory() && !d.name.startsWith('.') && !['docs', 'scripts', 'node_modules'].includes(d.name))
  .map((d) => d.name);

for (const agent of agentDirs) {
  const tomlPath = path.join(root, agent, 'tern-plugin', 'plugin.toml');
  if (!fs.existsSync(tomlPath)) continue; // directory may be unrelated
  const toml = fs.readFileSync(tomlPath, 'utf8');
  if (!/^schema\s*=\s*1/m.test(toml)) errors.push(`${agent}/tern-plugin/plugin.toml missing schema = 1`);
  const idMatch = /^id\s*=\s*"([^"]+)"/m.exec(toml);
  if (!idMatch) errors.push(`${agent}/tern-plugin/plugin.toml missing string id`);
  else ok(`Tern companion plugin ${idMatch[1]} (${agent}/tern-plugin)`);
}

// 3. Committed prebuilt CodeBuddy bundles
for (const f of ['codebuddy-acp.mjs', 'mcp-server.mjs', 'surface-host.mjs']) {
  const p = path.join(root, 'codebuddy', 'dist', f);
  if (!fs.existsSync(p)) errors.push(`Missing committed prebuilt bundle codebuddy/dist/${f} (run npm run build in codebuddy/ and commit dist/)`);
  else ok(`prebuilt bundle codebuddy/dist/${f}`);
}

for (const doc of ['README.md', 'INSTALL.md', 'LICENSE', 'docs/installation.md']) {
  if (!fs.existsSync(path.join(root, doc))) errors.push(`Missing ${doc}`);
}

if (errors.length) {
  console.error('\nRepository check FAILED:');
  for (const e of errors) console.error(`  - ${e}`);
  process.exit(1);
}
console.log('\nRepository consistency check passed.');
