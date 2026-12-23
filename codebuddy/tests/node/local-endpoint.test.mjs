import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import { join } from 'node:path';

const { parseLsofListenUrls, detectLocalEndpointUrlSync } = await import(join(process.env.TEST_LIB_DIR, 'local-endpoint.mjs'));
const { CodebuddyAcpAgent, CodeBuddyStreamClient } = await import(join(process.env.TEST_LIB_DIR, 'acp-agent.mjs'));

test('parseLsofListenUrls prefers explicit 127.0.0.1 bindings and supports wildcards/IPv6', () => {
  const out = 'p100\nf5\nn*:9000\np100\nf6\nn127.0.0.1:54322\np100\nf7\nn[::1]:8080\n';
  assert.deepEqual(parseLsofListenUrls(out), ['http://127.0.0.1:54322', 'http://127.0.0.1:9000', 'http://[::1]:8080']);
  assert.deepEqual(parseLsofListenUrls(''), []);
});

test('detectLocalEndpointUrlSync resolves each process own dynamic listening port without cross-talk', async (t) => {
  if (process.platform === 'win32') t.skip('POSIX process socket lookup');

  function startChildServer() {
    return new Promise((resolve, reject) => {
      const p = spawn(process.execPath, ['-e', `
        const http = require('node:http');
        const srv = http.createServer((_q, r) => { r.end('ok'); });
        srv.listen(0, '127.0.0.1', () => process.stdout.write(String(srv.address().port) + '\\n'));
      `], { stdio: ['ignore', 'pipe', 'ignore'] });
      let buf = '';
      p.stdout.on('data', (d) => {
        buf += d.toString();
        if (buf.includes('\n')) resolve({ proc: p, port: Number(buf.trim()) });
      });
      p.on('error', reject);
      setTimeout(() => reject(new Error('child server start timeout')), 5000).unref();
    });
  }

  const c1 = await startChildServer();
  const c2 = await startChildServer();
  t.after(() => { try { c1.proc.kill('SIGKILL'); } catch {} try { c2.proc.kill('SIGKILL'); } catch {} });

  assert.notEqual(c1.port, c2.port, 'two child processes must bind two distinct dynamic ports');
  assert.equal(detectLocalEndpointUrlSync(c1.proc.pid), `http://127.0.0.1:${c1.port}`, 'PID 1 resolves to its own endpoint');
  assert.equal(detectLocalEndpointUrlSync(c2.proc.pid), `http://127.0.0.1:${c2.port}`, 'PID 2 resolves to its own endpoint');
  assert.equal(detectLocalEndpointUrlSync(99999999), undefined, 'nonexistent PID returns undefined');
});

test('newSession emits a startup notice with raw CodeBuddy version and this session endpoint URL', async (t) => {
  const srv = http.createServer((_req, res) => res.end('ok'));
  await new Promise((resolve) => srv.listen(0, '127.0.0.1', resolve));
  const serverPort = srv.address().port;

  const dir = fs.mkdtempSync(join(os.tmpdir(), 'cb-notice-pkg-'));
  const binDir = join(dir, 'bin');
  fs.mkdirSync(binDir, { recursive: true });
  const binPath = join(binDir, 'codebuddy');
  fs.writeFileSync(binPath, '#!/usr/bin/env node\n', { mode: 0o755 });
  fs.writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: '@tencent-ai/codebuddy-code', version: '2.191.7' }));

  const proto = CodeBuddyStreamClient.prototype;
  const origMethods = {
    start: proto.start,
    close: proto.close,
    initialize: proto.initialize,
    getAvailableModels: proto.getAvailableModels,
  };
  const origPid = Object.getOwnPropertyDescriptor(proto, 'pid');
  proto.start = function () {};
  proto.close = function () {};
  proto.initialize = async function () {
    return { currentModelId: 'm1', models: [{ id: 'm1', name: 'M1' }], commands: [] };
  };
  proto.getAvailableModels = async function () { return { rawModels: [] }; };
  Object.defineProperty(proto, 'pid', { get() { return process.pid; }, configurable: true });

  t.after(() => {
    Object.assign(proto, origMethods);
    if (origPid) Object.defineProperty(proto, 'pid', origPid);
    srv.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  const updates = [];
  const conn = { sessionUpdate: async (params) => { updates.push(params); } };
  const agent = new CodebuddyAcpAgent(conn, {
    ternMcpServerPath: undefined,
    cliLaunch: { binPath, command: process.execPath, prefixArgs: [] },
  });
  t.after(() => agent.dispose());

  const resp = await agent.newSession({ cwd: '/tmp', mcpServers: [] });
  await new Promise((r) => setTimeout(r, 250));

  const notice = updates.find((u) => u.sessionId === resp.sessionId && u.update?.sessionUpdate === 'notice');
  assert.ok(notice, `expected a notice sessionUpdate, got ${JSON.stringify(updates.map((u) => u.update?.sessionUpdate))}`);
  assert.equal(notice.update.title, 'CodeBuddy Code v2.191.7', 'title uses actual CodeBuddy version dynamically');
  assert.equal(notice.update.description, `http://127.0.0.1:${serverPort}`, 'description carries this process dynamic port URL');
});
