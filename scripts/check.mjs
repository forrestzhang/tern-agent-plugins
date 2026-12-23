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
      const pkgPath = path.join(pluginDir, 'package.json');
      if (fs.existsSync(pkgPath)) {
        const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
        if (pkg.version && pkg.version !== pj.version) {
          errors.push(`package.json version ${pkg.version} != plugin.json version ${pj.version} in ${entry.source}`);
        }
      }
      ok(`marketplace plugin ${entry.name} -> ${entry.source}`);
    }
  }
}

// Per-agent local marketplaces (codebuddy/.codebuddy-plugin/marketplace.json) must agree with plugin.json too.
for (const agent of fs.readdirSync(root)) {
  const subMpPath = path.join(root, agent, '.codebuddy-plugin', 'marketplace.json');
  if (!fs.existsSync(subMpPath)) continue;
  const subMp = JSON.parse(fs.readFileSync(subMpPath, 'utf8'));
  for (const entry of subMp.plugins || []) {
    const pjPath = path.join(path.resolve(path.dirname(subMpPath), '..', entry.source || './'), '.codebuddy-plugin', 'plugin.json');
    if (!fs.existsSync(pjPath)) continue;
    const pj = JSON.parse(fs.readFileSync(pjPath, 'utf8'));
    if (entry.version && pj.version && entry.version !== pj.version) {
      errors.push(`${agent}/.codebuddy-plugin/marketplace.json version ${entry.version} != plugin.json version ${pj.version}`);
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
  const verMatch = /^version\s*=\s*"([^"]+)"/m.exec(toml);
  const pjPath = path.join(root, agent, '.codebuddy-plugin', 'plugin.json');
  const pkgPath = path.join(root, agent, 'package.json');
  const refPath = fs.existsSync(pjPath) ? pjPath : (fs.existsSync(pkgPath) ? pkgPath : null);
  if (agent === 'codebuddy' && verMatch) {
    // CodeBuddy's plugin.toml version is auto-derived from CodeBuddy's own X.Y.Z -> X.Y.(Z+100)
    // (synced by installers and session.start), so it intentionally differs from plugin.json's 0.1.x.
    const parts = /^(\d+)\.(\d+)\.(\d+)$/.exec(verMatch[1]);
    if (!parts || Number(parts[3]) < 100) {
      errors.push(`codebuddy tern-plugin/plugin.toml version ${verMatch[1]} must be <codebuddy major>.<codebuddy minor>.<patch + 100 offset (>= 100)> so the patch stays distinct from CodeBuddy CLI patches`);
    }
  } else if (verMatch && refPath) {
    const refVer = JSON.parse(fs.readFileSync(refPath, 'utf8')).version;
    if (refVer && verMatch[1] !== refVer) {
      errors.push(`${agent} tern-plugin/plugin.toml version ${verMatch[1]} != ${path.relative(root, refPath)} version ${refVer}`);
    }
  }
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
