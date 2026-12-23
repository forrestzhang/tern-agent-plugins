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
  proto.getAvailableModels = async function () { return { rawModels: RAW_MODELS }; };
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
