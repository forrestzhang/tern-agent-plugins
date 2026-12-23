#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';

const args = process.argv.slice(2);
const run = (cmd, a) => {
  try { return { ok: true, out: execFileSync(cmd, a, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }) }; }
  catch (e) { return { ok: false, out: e.stdout || '', err: e.stderr || e.message }; }
};

let ternBin = process.env.TERN_EXE || (run('which', ['tern']).out || '').trim() || '/Applications/Tern.app/Contents/MacOS/tern';
const configDir = process.env.TERN_CONFIG_DIR
  ? process.env.TERN_CONFIG_DIR
  : (run(ternBin, ['plugin', 'dir']).ok ? dirname(run(ternBin, ['plugin', 'dir']).out.trim()) : null);

if (fs.existsSync(ternBin)) {
  const r = run(ternBin, ['plugin', 'unlink', 'codebuddy']);
  console.log(`[tern] unlink codebuddy: ${(r.out || r.err || '').trim()}`);
}

if (configDir) {
  const settingsPath = join(configDir, 'settings.json');
  const statePath = join(configDir, 'codebuddy-tern-install.json');
  if (fs.existsSync(settingsPath)) {
    const settings = JSON.parse(fs.readFileSync(settingsPath, 'utf8'));
    const state = fs.existsSync(statePath) ? JSON.parse(fs.readFileSync(statePath, 'utf8')) : {};
    const rest = (Array.isArray(settings?.agents?.custom) ? settings.agents.custom : []).filter((a) => !(a && a.id === 'codebuddy'));
    if (state.previousCustomAgent) rest.push(state.previousCustomAgent);
    settings.agents = { ...(settings.agents || {}), custom: rest };
    fs.writeFileSync(settingsPath, JSON.stringify(settings, null, 2) + '\n');
    run(ternBin, ['ctl', 'plugins', 'run', 'reload_config']);
    console.log(`[tern] Removed custom agent "codebuddy" from ${settingsPath}`);
  }

  // Remove shell hook managed block if present
  const begin = '# >>> codebuddy-tern acp >>>';
  const end = '# <<< codebuddy-tern acp <<<';
  for (const rc of [join(homedir(), '.zshrc'), join(homedir(), '.bashrc')]) {
    if (!fs.existsSync(rc)) continue;
    const body = fs.readFileSync(rc, 'utf8');
    if (!body.includes(begin)) continue;
    const next = body.replace(new RegExp(`\\n?${begin}[\\s\\S]*?${end}\\n?`, 'g'), '\n').replace(/\n{3,}/g, '\n\n');
    fs.writeFileSync(rc, next);
    console.log(`[shell] Removed wrapper from ${rc}`);
  }
  try { fs.unlinkSync(statePath); } catch { /* none */ }
}

if (args.includes('--codebuddy')) {
  const cb = (run('which', ['codebuddy']).out || '').trim() || 'codebuddy';
  const r = run(cb, ['plugin', 'uninstall', 'tern@codebuddy-tern']);
  console.log(`[codebuddy] uninstall: ${(r.out || r.err || '').trim()}`);
}
