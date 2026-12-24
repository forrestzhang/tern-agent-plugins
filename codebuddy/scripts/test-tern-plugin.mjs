/**
 * Headless Tern scenario test for tern-plugin:
 *  1. Loads tern-plugin into an isolated `tern serve` (never touches user windows).
 *  2. Opens palette filtered by CodeBuddy and verifies all 7 command labels exist in the DOM tree.
 *  3. Runs `plugin.codebuddy.chat` and verifies it opens a native ACP agent chat tab (ph-chat, composer placeholder).
 */
import { spawn, execFile } from 'node:child_process';
import fs from 'node:fs';
import { resolve, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const ternBin = process.env.TERN_EXE || (fs.existsSync('/Applications/Tern.app/Contents/MacOS/tern') ? '/Applications/Tern.app/Contents/MacOS/tern' : 'tern');
const tmp = `/tmp/cb-tern-plugin-test-${process.pid}`;
fs.rmSync(tmp, { recursive: true, force: true });
fs.mkdirSync(join(tmp, 'config'), { recursive: true });

fs.writeFileSync(join(tmp, 'config', 'settings.json'), JSON.stringify({
  agents: {
    custom: [{ id: 'codebuddy', name: 'CodeBuddy', command: process.execPath, args: [join(root, 'dist', 'codebuddy-acp.mjs')] }],
  },
}));

const SOCK = join(tmp, 'ctl.sock');
const srv = spawn(ternBin, ['serve', '--control', SOCK, '--out', join(tmp, 'shots')], {
  env: { ...process.env, TERN_CONFIG_DIR: join(tmp, 'config') },
  stdio: ['ignore', fs.openSync(join(tmp, 'serve.log'), 'w'), fs.openSync(join(tmp, 'serve.log'), 'a')],
});

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function ctl(...args) {
  return new Promise((res, rej) => {
    execFile(ternBin, ['ctl', '--control', SOCK, ...args], { timeout: 30000 }, (err, stdout) => {
      if (err && !stdout) return rej(new Error(err.message));
      try { res(JSON.parse(stdout.trim())); } catch { res({ raw: stdout }); }
    });
  });
}

function collectStrings(node, acc = []) {
  if (node && typeof node === 'object') {
    if (typeof node.text === 'string' && node.text.trim()) acc.push(node.text);
    for (const v of Object.values(node)) collectStrings(v, acc);
  } else if (Array.isArray(node)) for (const v of node) collectStrings(v, acc);
  return acc;
}

let failed = false;
try {
  for (let i = 0; i < 80 && !fs.existsSync(SOCK); i++) await sleep(250);
  await ctl('size', '1280', '860');
  const loadRes = await ctl('plugins', 'load', join(root, 'tern-plugin'));
  if (!loadRes.ok) throw new Error(`plugins load failed: ${JSON.stringify(loadRes)}`);

  const pRes = await ctl('palette', 'CodeBuddy');
  if (!pRes.ok) throw new Error(`palette failed: ${JSON.stringify(pRes)}`);
  await sleep(300);
  const tree = await ctl('tree');
  const texts = collectStrings(tree);
  const expectedLabels = ['New Chat', 'Chat in Split', 'Ask …', 'Ask in Split…', 'Continue Last Chat', 'Resume Session…', 'Terminal UI (TUI)'];
  for (const label of expectedLabels) {
    if (!texts.includes(label)) {
      failed = true;
      console.error(`Missing palette label: ${label}\nGot: ${texts.join(' | ')}`);
    }
  }
  await ctl('key', 'Escape');
  if (failed) throw new Error('Palette labels missing');

  // Run the plugin's New CodeBuddy Chat action -> must open Tern native ACP chat UI
  const runRes = await ctl('plugins', 'run', 'plugin.codebuddy.chat');
  if (!runRes.ok) throw new Error(`plugins run plugin.codebuddy.chat failed: ${JSON.stringify(runRes)}`);
  const deadline = Date.now() + 30000;
  let chatOpen = false;
  while (Date.now() < deadline) {
    await sleep(600);
    const t = await ctl('tree');
    const strs = collectStrings(t);
    if (strs.some((s) => s.includes('向 CodeBuddy 提问') || s.includes('Ask CodeBuddy')) && !strs.some((s) => s.includes('启动失败'))) {
      chatOpen = true;
      break;
    }
  }
  if (!chatOpen) throw new Error('plugin.codebuddy.chat did not open native CodeBuddy chat');

  console.log('Tern plugin scenario test passed (7 palette commands + native chat open via plugin action).');
} catch (err) {
  failed = true;
  console.error('Tern plugin test failed:', err.message);
  try {
    fs.writeFileSync(join(tmp, 'failure-tree.json'), JSON.stringify(await ctl('tree'), null, 2));
    console.error('Diagnostics saved to', tmp);
  } catch { /* ignore */ }
} finally {
  try { await ctl('quit'); } catch { /* ignore */ }
  await sleep(600);
  srv.kill('SIGKILL');
  if (!failed) fs.rmSync(tmp, { recursive: true, force: true });
}
process.exit(failed ? 1 : 0);
