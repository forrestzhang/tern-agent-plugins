import test from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';

const { CodebuddyAcpAgent, CodeBuddyStreamClient } = await import(join(process.env.TEST_LIB_DIR, 'acp-agent.mjs'));

const RAW_MODELS = [
  {
    id: 'kimi-test', name: 'Kimi Test', maxInputTokens: 256000, supportsReasoning: true, onlyReasoning: true,
    reasoning: { canDisableThinking: false, defaultEffort: 'high', supportedEfforts: ['low', 'high', 'max'] },
  },
  {
    id: 'wide-efforts', name: 'Wide Efforts', maxInputTokens: 1000000, supportsReasoning: true, onlyReasoning: false,
    reasoning: { canDisableThinking: true, defaultEffort: 'medium', supportedEfforts: ['minimal', 'low', 'medium', 'high', 'xhigh', 'max'] },
  },
  { id: 'no-think', name: 'No Think', maxInputTokens: 64000, supportsReasoning: false },
];

function installStubs(t, behavior = {}) {
  const calls = { setConfig: [], setModel: [], setPermissionMode: [] };
  const proto = CodeBuddyStreamClient.prototype;
  const orig = {
    start: proto.start,
    close: proto.close,
    initialize: proto.initialize,
    getAvailableModels: proto.getAvailableModels,
    setConfig: proto.setConfig,
    setModel: proto.setModel,
    setPermissionMode: proto.setPermissionMode,
    sendUserMessage: proto.sendUserMessage,
  };
  proto.start = function () {};
  proto.close = function () {};
  proto.initialize = async function () {
    return {
      currentModelId: 'kimi-test',
      models: [
        { id: 'kimi-test', name: 'Kimi Test' },
        { id: 'wide-efforts', name: 'Wide Efforts' },
        { id: 'no-think', name: 'No Think' },
      ],
      commands: [],
    };
  };
  proto.getAvailableModels = behavior.getAvailableModels ?? (async function () { return { rawModels: RAW_MODELS }; });
  proto.setConfig = async function (config) {
    calls.setConfig.push(config);
    if (behavior.failThoughtLevel && config.thoughtLevel === 'disabled') {
      return { updated: {}, errors: { thoughtLevel: behavior.failThoughtLevel } };
    }
    return { updated: { ...config } };
  };
  proto.setModel = async function (model) { calls.setModel.push(model); return {}; };
  proto.setPermissionMode = async function (mode) { calls.setPermissionMode.push(mode); return {}; };
  t.after(() => {
    Object.assign(proto, orig);
  });
  return calls;
}

function makeAgent() {
  const updates = [];
  const conn = { sessionUpdate: async (params) => { updates.push(params); } };
  const agent = new CodebuddyAcpAgent(conn, { ternMcpServerPath: undefined });
  return { agent, updates };
}

const thoughtOpt = (configOptions) => configOptions.find((o) => o.id === 'thought_level');

test('newSession exposes model-specific thought_level options and model _meta.effortOptions', async (t) => {
  installStubs(t);
  const { agent } = makeAgent();
  const resp = await agent.newSession({ cwd: '/tmp', mcpServers: [] });
  agent.dispose();

  assert.ok(resp.configOptions, 'configOptions present');
  const tl = thoughtOpt(resp.configOptions);
  assert.ok(tl, 'thought_level config option exists');
  assert.equal(tl.type, 'select');
  assert.equal(tl.category, 'thought_level');
  assert.equal(tl.currentValue, 'enabled');
  const values = tl.options.map((o) => o.value);
  assert.deepEqual(values, ['low', 'high', 'max', 'enabled'], 'kimi-test is onlyReasoning so Off/disabled is omitted and efforts follow model supportedEfforts');

  const km = resp.models.availableModels.find((m) => m.modelId === 'kimi-test');
  assert.equal(km._meta.maxInputTokens, 256000);
  assert.deepEqual(km._meta.effortOptions, [{ value: 'low', name: 'Low' }, { value: 'high', name: 'High' }, { value: 'max', name: 'Max' }]);
});

test('newSession refreshes model catalog when CodeBuddy cloud config arrives after initialize', async (t) => {
  const lateModels = [...RAW_MODELS, { id: 'late-model', name: 'Late Model', maxInputTokens: 100000 }];
  let calls = 0;
  installStubs(t, {
    getAvailableModels: async () => {
      calls += 1;
      return calls === 1 ? { availableModels: [], rawModels: RAW_MODELS } : { rawModels: lateModels };
    },
  });
  const { agent, updates } = makeAgent();
  const session = await agent.newSession({ cwd: '/tmp', mcpServers: [] });
  assert.deepEqual(session.configOptions.find((o) => o.id === 'model').options.map((o) => o.value), ['kimi-test', 'wide-efforts', 'no-think']);
  await new Promise((resolve) => setTimeout(resolve, 700));
  agent.dispose();

  const update = updates.find((u) => u.update.sessionUpdate === 'config_option_update' && u.update.configOptions.find((o) => o.id === 'model')?.options.some((o) => o.value === 'late-model'));
  assert.ok(update, 'late model catalog is pushed via config_option_update');
});

test('setSessionConfigOption thought_level forwards set_config thoughtLevel and updates currentValue', async (t) => {
  const calls = installStubs(t);
  const { agent, updates } = makeAgent();
  const session = await agent.newSession({ cwd: '/tmp', mcpServers: [] });

  const res = await agent.setSessionConfigOption({ sessionId: session.sessionId, configId: 'thought_level', value: 'low' });
  agent.dispose();

  assert.ok(calls.setConfig.some((c) => c.thoughtLevel === 'low'), 'client.setConfig({ thoughtLevel: low }) called');
  assert.equal(thoughtOpt(res.configOptions).currentValue, 'low');
  assert.ok(updates.some((u) => u.update.sessionUpdate === 'config_option_update' && thoughtOpt(u.update.configOptions)?.currentValue === 'low'));
});

test('rejected set_config thoughtLevel throws and keeps previous currentValue', async (t) => {
  installStubs(t, { failThoughtLevel: 'Current model does not support disabling thinking' });
  const { agent, updates } = makeAgent();
  const session = await agent.newSession({ cwd: '/tmp', mcpServers: [] });
  await agent.setSessionConfigOption({ sessionId: session.sessionId, configId: 'thought_level', value: 'high' });

  await assert.rejects(
    agent.setSessionConfigOption({ sessionId: session.sessionId, configId: 'thought_level', value: 'disabled' }),
    /does not support disabling thinking/,
  );
  agent.dispose();

  const revertUpdates = updates.filter((u) => u.update.sessionUpdate === 'config_option_update');
  assert.equal(thoughtOpt(revertUpdates[revertUpdates.length - 1].update.configOptions).currentValue, 'high', 'emits config_option_update with unchanged currentValue so UI reverts');
});

test('switching models filters thought_level options and reconciles unsupported values', async (t) => {
  installStubs(t);
  const { agent } = makeAgent();
  const session = await agent.newSession({ cwd: '/tmp', mcpServers: [] });

  // Switch to wide-efforts which supports disabled and xhigh.
  let res = await agent.setSessionConfigOption({ sessionId: session.sessionId, configId: 'model', value: 'wide-efforts' });
  assert.ok(thoughtOpt(res.configOptions).options.some((o) => o.value === 'disabled'));
  assert.ok(thoughtOpt(res.configOptions).options.some((o) => o.value === 'xhigh'));

  res = await agent.setSessionConfigOption({ sessionId: session.sessionId, configId: 'thought_level', value: 'xhigh' });
  assert.equal(thoughtOpt(res.configOptions).currentValue, 'xhigh');

  // Switch back to kimi-test which does not support xhigh -> reconciles to enabled.
  res = await agent.setSessionConfigOption({ sessionId: session.sessionId, configId: 'model', value: 'kimi-test' });
  assert.equal(thoughtOpt(res.configOptions).currentValue, 'enabled');
  assert.ok(!thoughtOpt(res.configOptions).options.some((o) => o.value === 'xhigh'));

  // Non-reasoning model omits thought_level selector.
  res = await agent.setSessionConfigOption({ sessionId: session.sessionId, configId: 'model', value: 'no-think' });
  assert.equal(thoughtOpt(res.configOptions), undefined);
  agent.dispose();
});

function installPromptScript(t, onSend) {
  installStubs(t);
  CodeBuddyStreamClient.prototype.sendUserMessage = function (content) {
    queueMicrotask(() => onSend(this.opts.onMessage, content));
  };
}

const flush = () => new Promise((r) => setTimeout(r, 20));

test('/compact keeps current model, emits native compaction_update divider and skips zero usage', async (t) => {
  installPromptScript(t, async (onMessage) => {
    onMessage({ type: 'system', subtype: 'init', model: 'unknown', permissionMode: 'default', slash_commands: [] });
    onMessage({ type: 'assistant', message: { id: 'm-old', role: 'assistant', content: [{ type: 'text', text: 'OLD REPLAY' }] } });
    onMessage({ type: 'system', subtype: 'compact_boundary', uuid: 'cmp-1', compact_metadata: { trigger: 'manual', pre_tokens: 314263 } });
    onMessage({ type: 'result', subtype: 'success', is_error: false, result: '', usage: { input_tokens: 0, output_tokens: 0 } });
  });
  const { agent, updates } = makeAgent();
  await agent.initialize({
    protocolVersion: 1,
    clientCapabilities: { session: { compaction: {}, notices: {} } },
  });
  const s = await agent.newSession({ cwd: '/tmp', mcpServers: [] });
  updates.length = 0;

  const res = await agent.prompt({ sessionId: s.sessionId, prompt: [{ type: 'text', text: '/compact' }] });
  await flush();
  agent.dispose();

  assert.equal(res.stopReason, 'end_turn');
  const modelOpts = updates
    .filter((u) => u.update.sessionUpdate === 'config_option_update')
    .map((u) => u.update.configOptions.find((o) => o.id === 'model')?.currentValue)
    .filter(Boolean);
  assert.ok(modelOpts.every((m) => m === 'kimi-test'), `model must stay kimi-test, got ${JSON.stringify(modelOpts)}`);

  const compactions = updates.filter((u) => u.update.sessionUpdate === 'compaction_update');
  assert.equal(compactions.length, 1);
  assert.equal(compactions[0].update.compactionId, 'cmp-1');
  assert.equal(compactions[0].update.status, 'completed');
  assert.match(compactions[0].update.summary[0].text, /314,263/);

  assert.ok(!updates.some((u) => u.update.sessionUpdate === 'usage_update'), 'must not push zero usage_update');
  assert.ok(!updates.some((u) => u.update.sessionUpdate === 'agent_message_chunk'), 'must not emit replayed assistant text');
});

test('/compact falls back to notice or text when client lacks compaction capability', async (t) => {
  const runCase = async (caps) => {
    installPromptScript(t, async (onMessage) => {
      onMessage({ type: 'system', subtype: 'init', model: 'unknown', permissionMode: 'default' });
      onMessage({ type: 'system', subtype: 'compact_boundary', uuid: 'cmp-2', compact_metadata: { trigger: 'manual', pre_tokens: 1200 } });
      onMessage({ type: 'result', subtype: 'success', is_error: false, result: '', usage: { input_tokens: 0 } });
    });
    const { agent, updates } = makeAgent();
    await agent.initialize({ protocolVersion: 1, clientCapabilities: caps });
    const s = await agent.newSession({ cwd: '/tmp', mcpServers: [] });
    updates.length = 0;
    await agent.prompt({ sessionId: s.sessionId, prompt: [{ type: 'text', text: '/compact keep plan' }] });
    await flush();
    agent.dispose();
    return updates.map((u) => u.update);
  };

  const withNotice = await runCase({ session: { notices: {} } });
  assert.ok(withNotice.some((u) => u.sessionUpdate === 'notice' && u.title === 'Context compacted' && u.severity === 'info'));
  assert.ok(!withNotice.some((u) => u.sessionUpdate === 'compaction_update'));
  assert.ok(!withNotice.some((u) => u.sessionUpdate === 'usage_update'));

  const plain = await runCase({});
  assert.ok(plain.some((u) => u.sessionUpdate === 'agent_message_chunk' && u.content.text.includes('Context compacted')));
  assert.ok(!plain.some((u) => u.sessionUpdate === 'usage_update'));
});

test('/compact vetoed by PreCompact hook surfaces reason and next prompt works normally', async (t) => {
  installPromptScript(t, async (onMessage, content) => {
    const text = Array.isArray(content) ? content.map((b) => b.text).join('') : String(content);
    if (text.startsWith('/compact')) {
      onMessage({ type: 'system', subtype: 'hook_response', hook_event: 'PreCompact', hook_name: 'PreCompact', stdout: '压缩已被 PreCompact hook 阻止：custom veto' });
      onMessage({ type: 'result', subtype: 'success', is_error: false, result: '', usage: { input_tokens: 0 } });
    } else {
      onMessage({ type: 'assistant', message: { id: 'm-next', role: 'assistant', content: [{ type: 'text', text: 'hello' }] } });
      onMessage({ type: 'result', subtype: 'success', is_error: false, result: 'hello', usage: { input_tokens: 512, output_tokens: 4 } });
    }
  });
  const { agent, updates } = makeAgent();
  await agent.initialize({
    protocolVersion: 1,
    clientCapabilities: { session: { compaction: {}, notices: {} } },
  });
  const s = await agent.newSession({ cwd: '/tmp', mcpServers: [] });
  updates.length = 0;

  await agent.prompt({ sessionId: s.sessionId, prompt: [{ type: 'text', text: '/compact' }] });
  await flush();

  const warn = updates.find((u) => u.update.sessionUpdate === 'notice' && u.update.title === 'Compaction not completed');
  assert.ok(warn, 'expected compaction warning notice');
  assert.equal(warn.update.severity, 'warning');
  assert.match(warn.update.description, /custom veto/);
  assert.ok(!updates.some((u) => u.update.sessionUpdate === 'compaction_update'));

  updates.length = 0;
  await agent.prompt({ sessionId: s.sessionId, prompt: [{ type: 'text', text: 'hi' }] });
  await flush();
  agent.dispose();

  assert.ok(updates.some((u) => u.update.sessionUpdate === 'agent_message_chunk' && u.update.content.text === 'hello'));
  assert.ok(updates.some((u) => u.update.sessionUpdate === 'usage_update' && u.update.used === 512));
});

test('auto compact boundary in a normal turn emits divider without swallowing model output', async (t) => {
  installPromptScript(t, async (onMessage) => {
    onMessage({ type: 'system', subtype: 'compact_boundary', uuid: 'cmp-auto-1', compact_metadata: { trigger: 'auto', pre_tokens: 880000 } });
    onMessage({ type: 'assistant', message: { id: 'm-auto', role: 'assistant', content: [{ type: 'text', text: 'continuing' }] } });
    onMessage({ type: 'result', subtype: 'success', is_error: false, result: 'continuing', usage: { input_tokens: 2000, output_tokens: 10 } });
  });
  const { agent, updates } = makeAgent();
  await agent.initialize({
    protocolVersion: 1,
    clientCapabilities: { session: { compaction: {} } },
  });
  const s = await agent.newSession({ cwd: '/tmp', mcpServers: [] });
  updates.length = 0;

  await agent.prompt({ sessionId: s.sessionId, prompt: [{ type: 'text', text: 'continue work' }] });
  await flush();
  agent.dispose();

  assert.ok(updates.some((u) => u.update.sessionUpdate === 'compaction_update' && u.update.compactionId === 'cmp-auto-1'));
  assert.ok(updates.some((u) => u.update.sessionUpdate === 'agent_message_chunk' && u.update.content.text === 'continuing'));
  assert.ok(updates.some((u) => u.update.sessionUpdate === 'usage_update' && u.update.used === 2000));
});
