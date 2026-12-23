import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import net from 'node:net';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { join } from 'node:path';

const bundle = join(process.env.TEST_LIB_DIR, 'surface-host-under-test.mjs');

function sendCmd(socketPath, payload) {
  return new Promise((resolve, reject) => {
    const sock = net.createConnection(socketPath);
    let buf = '';
    sock.setEncoding('utf8');
    sock.on('connect', () => sock.write(`${JSON.stringify(payload)}\n`));
    sock.on('data', (d) => { buf += d; });
    sock.on('end', () => {
      try { resolve(JSON.parse(buf.trim())); } catch (err) { reject(err); }
    });
    sock.on('error', reject);
  });
}

async function waitForFile(p, timeoutMs = 5000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (fs.existsSync(p)) return;
    await new Promise((r) => setTimeout(r, 30));
  }
  throw new Error(`Timed out waiting for ${p}`);
}

async function runHostScenario({ signal, cmd }) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'surface-host-test-'));
  const sock = join(dir, 'surface.sock');
  const logPath = join(dir, 'stub.log');
  const child = spawn(process.execPath, [bundle, '--socket', sock], {
    env: { ...process.env, SURFACE_STUB_LOG: logPath },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let stderr = '';
  child.stderr.on('data', (d) => { stderr += d.toString(); });

  try {
    await waitForFile(sock);
    await sendCmd(sock, { cmd: 'ping' });
    const renderReply = await sendCmd(sock, { cmd: 'render', view: { kind: 'md', props: { text: 'hello' } } });
    assert.equal(renderReply.ok, true);
    assert.equal(renderReply.tsp, true);

    let closeAck = null;
    if (signal) {
      child.kill(signal);
    } else {
      closeAck = await sendCmd(sock, { cmd: 'close' });
    }

    const code = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        child.kill('SIGKILL');
        reject(new Error(`surface-host did not exit within 5s; stderr=${stderr}`));
      }, 5000);
      child.on('exit', (c) => { clearTimeout(timer); resolve(c); });
    });
    assert.equal(code, 0, `unexpected exit code ${code}, stderr=${stderr}`);
    const lines = fs.existsSync(logPath) ? fs.readFileSync(logPath, 'utf8').trim().split('\n') : [];
    return { lines, closeAck };
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test('surface-host `close` command awaits surface.close({ keep: true }) before session.close and exit', async () => {
  const { lines, closeAck } = await runHostScenario({ cmd: 'close' });
  assert.equal(closeAck?.ok, true);
  const startIdx = lines.indexOf('surface.close:start keep=true');
  const endIdx = lines.indexOf('surface.close:end');
  const sessionCloseIdx = lines.indexOf('session.close');
  assert.ok(startIdx !== -1, `missing surface.close start in: ${lines.join(' | ')}`);
  assert.ok(endIdx !== -1, `surface.close promise never resolved before exit (unawaited close?): ${lines.join(' | ')}`);
  assert.ok(sessionCloseIdx !== -1, `missing session.close in: ${lines.join(' | ')}`);
  assert.ok(startIdx < endIdx && endIdx < sessionCloseIdx, `expected surface.close to finish before session.close, got: ${lines.join(' | ')}`);
});

test('surface-host SIGTERM awaits surface.close({ keep: false }) before session.close and exit', async () => {
  const { lines } = await runHostScenario({ signal: 'SIGTERM' });
  const startIdx = lines.indexOf('surface.close:start keep=false');
  const endIdx = lines.indexOf('surface.close:end');
  const sessionCloseIdx = lines.indexOf('session.close');
  assert.ok(startIdx !== -1, `missing keep=false close start in: ${lines.join(' | ')}`);
  assert.ok(endIdx !== -1, `surface.close never completed on SIGTERM: ${lines.join(' | ')}`);
  assert.ok(sessionCloseIdx !== -1, `missing session.close in: ${lines.join(' | ')}`);
  assert.ok(startIdx < endIdx && endIdx < sessionCloseIdx, `expected awaited close on SIGTERM, got: ${lines.join(' | ')}`);
});
