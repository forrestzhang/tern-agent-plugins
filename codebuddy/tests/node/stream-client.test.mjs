import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const { CodeBuddyStreamClient } = await import(join(process.env.TEST_LIB_DIR, 'stream-client.mjs'));

test('CodeBuddyStreamClient handles control init, permission roundtrip and multi-turn user frames', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'cb-stream-fake-'));
  const fakePath = join(dir, 'fake-cli.cjs');
  writeFileSync(fakePath, `
const readline = require('readline');
const rl = readline.createInterface({ input: process.stdin });
rl.on('line', line => {
  const m = JSON.parse(line);
  if (m.type === 'control_request') {
    if (m.request.subtype === 'initialize') {
      process.stdout.write(JSON.stringify({ type: 'control_response', response: { subtype: 'success', request_id: m.request_id, response: { currentModelId: 'm-test', syncEnv: process.env.CBC_SESSION_CONFIG_SYNC, models: [{ id: 'm-test', name: 'M Test' }] } } }) + '\\n');
      // Trigger a can_use_tool request back to the host
      process.stdout.write(JSON.stringify({ type: 'control_request', request_id: 'perm_1', request: { subtype: 'can_use_tool', tool_name: 'Bash', input: { command: 'echo hi' }, tool_use_id: 'tu_9' } }) + '\\n');
    } else if (m.request.subtype === 'interrupt') {
      process.stdout.write(JSON.stringify({ type: 'control_response', response: { subtype: 'success', request_id: m.request_id, response: {} } }) + '\\n');
    } else if (m.request.subtype === 'set_config') {
      process.stdout.write(JSON.stringify({ type: 'control_response', response: { subtype: 'success', request_id: m.request_id, response: { updated: m.request.config } } }) + '\\n');
    } else if (m.request.subtype === 'get_available_models') {
      process.stdout.write(JSON.stringify({ type: 'control_response', response: { subtype: 'success', request_id: m.request_id, response: { availableModels: [], rawModels: [{ id: 'm-test', reasoning: { supportedEfforts: ['low'] } }] } } }) + '\\n');
    }
  } else if (m.type === 'control_response' && m.response.request_id === 'perm_1') {
    process.stdout.write(JSON.stringify({ type: 'echo_permission_result', allowed: m.response.response.allowed, updatedInput: m.response.response.updatedInput }) + '\\n');
  } else if (m.type === 'user') {
    process.stdout.write(JSON.stringify({ type: 'echo_user', content: m.message.content, session_id: m.session_id }) + '\\n');
  }
});
`);

  try {
    const received = [];
    const permDone = Promise.withResolvers();
    const userDone = Promise.withResolvers();
    const permCalls = [];
    let client;
  try {
    client = new CodeBuddyStreamClient({
      cwd: dir,
      command: process.execPath,
      prefixArgs: [fakePath],
      permissionMode: 'default',
      sessionId: 'sess-test-123',
      onPermission: async (req) => {
        permCalls.push(req);
        return { allowed: true, updatedInput: { ...req.input, command: 'echo safe' } };
      },
      onMessage: (msg) => {
        received.push(msg);
        if (msg.type === 'echo_permission_result') permDone.resolve(msg);
        if (msg.type === 'echo_user') userDone.resolve(msg);
      },
    });
    client.start();
    const init = await client.initialize(true);
    assert.equal(init.currentModelId, 'm-test');
    assert.equal(init.syncEnv, '1', 'stream client enables per-session thoughtLevel config sync');
    const cfg = await client.setConfig({ thoughtLevel: 'low' });
    assert.deepEqual(cfg.updated, { thoughtLevel: 'low' });
    const gm = await client.getAvailableModels();
    assert.equal(gm.rawModels[0].reasoning.supportedEfforts[0], 'low');
    const permMsg = await permDone.promise;
    assert.equal(permMsg.allowed, true);
    assert.equal(permCalls.length, 1);
    assert.equal(permCalls[0].toolUseId, 'tu_9');

    client.sendUserMessage('hello agent');
    const userMsg = await userDone.promise;
    assert.equal(userMsg.content, 'hello agent');
    assert.equal(userMsg.session_id, 'sess-test-123');

    await client.interrupt();
  } finally {
    if (client) client.close();
  }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
