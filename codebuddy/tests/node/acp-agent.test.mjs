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

test('newSession defaults permission mode to auto (AI reviewer) so child permissions never block silently', async (t) => {
  installStubs(t);
  const { agent } = makeAgent();
  const s = await agent.newSession({ cwd: '/tmp', mcpServers: [] });
  agent.dispose();

  assert.equal(s.modes.currentModeId, 'auto');
  assert.ok(s.modes.availableModes.some((m) => m.id === 'auto'), 'auto is an available mode id');
});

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

test('available_commands includes local and plugin slash commands before first turn and merges system init', async (t) => {
  const { mkdtempSync, mkdirSync, writeFileSync, rmSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const root = mkdtempSync(join(tmpdir(), 'cb-commands-'));
  const configHome = join(root, 'config');
  const cwd = join(root, 'proj');
  const pluginDir = join(root, 'plugin');
  mkdirSync(join(configHome, 'commands'), { recursive: true });
  mkdirSync(join(configHome, 'plugins'), { recursive: true });
  mkdirSync(join(cwd, '.codebuddy', 'commands'), { recursive: true });
  mkdirSync(join(pluginDir, 'commands'), { recursive: true });
  writeFileSync(join(configHome, 'commands', 'gsd-test.md'), '---\ndescription: "Run GSD test"\nargument-hint: "[phase]"\n---\nbody');
  writeFileSync(join(cwd, '.codebuddy', 'commands', 'proj-cmd.md'), '---\ndescription: "Project command"\n---\nbody');
  writeFileSync(join(pluginDir, 'commands', 'open.md'), '---\ndescription: "Open Tern"\n---\nbody');
  writeFileSync(join(configHome, 'commands', 'block.md'), '---\ndescription: |\n  multi line description\n---\nbody');
  const symlinkTargetDir = join(root, 'symlink-target');
  mkdirSync(symlinkTargetDir);
  writeFileSync(join(symlinkTargetDir, 'linked.md'), '---\ndescription: "Symlinked command"\n---\nbody');
  const { symlinkSync } = await import('node:fs');
  symlinkSync(symlinkTargetDir, join(configHome, 'commands', 'linked-dir'));
  symlinkSync(join(symlinkTargetDir, 'linked.md'), join(configHome, 'commands', 'alias-link.md'));
  symlinkSync(configHome, join(configHome, 'commands', 'loop-back')); // cycle: must not hang or crash
  writeFileSync(join(configHome, 'settings.json'), JSON.stringify({ enabledPlugins: { 'fakeplug@test': true } }));
  writeFileSync(join(configHome, 'plugins', 'installed_plugins.json'), JSON.stringify({ plugins: { 'fakeplug@test': [{ installPath: pluginDir }] } }));

  const prevConfigDir = process.env.CODEBUDDY_CONFIG_DIR;
  process.env.CODEBUDDY_CONFIG_DIR = configHome;
  const origInitializeAfterStubs = (installPromptScript(t, async (onMessage) => {
    onMessage({ type: 'system', subtype: 'init', model: 'kimi-test', permissionMode: 'default', slash_commands: ['help', 'gsd-test', 'extra-from-cli'] });
    onMessage({ type: 'result', subtype: 'success', is_error: false, result: 'ok', usage: { input_tokens: 1, output_tokens: 1 } });
  }), CodeBuddyStreamClient.prototype.initialize);
  t.after(() => {
    CodeBuddyStreamClient.prototype.initialize = origInitializeAfterStubs;
    if (prevConfigDir === undefined) delete process.env.CODEBUDDY_CONFIG_DIR;
    else process.env.CODEBUDDY_CONFIG_DIR = prevConfigDir;
    rmSync(root, { recursive: true, force: true });
  });
  CodeBuddyStreamClient.prototype.initialize = async function () {
    return {
      currentModelId: 'kimi-test', models: [{ id: 'kimi-test', name: 'Kimi Test' }],
      commands: [{ name: '/help', description: 'Show help' }],
    };
  };
  const waitFor = async (cond, timeoutMs = 2000) => {
    const start = Date.now();
    while (!cond()) {
      if (Date.now() - start > timeoutMs) throw new Error('waitFor timed out');
      await new Promise((r) => setTimeout(r, 20));
    }
  };
  const { agent, updates } = makeAgent();
  await agent.initialize({ protocolVersion: 1, clientCapabilities: {} });
  const s = await agent.newSession({ cwd, mcpServers: [] });
  await waitFor(() => updates.some((u) => u.update.sessionUpdate === 'available_commands_update'));

  const initialPush = updates.filter((u) => u.update.sessionUpdate === 'available_commands_update').pop();
  assert.ok(initialPush, 'pushes available_commands_update before first prompt');
  const initialNames = initialPush.update.availableCommands.map((c) => c.name);
  assert.ok(initialNames.includes('help'));
  assert.ok(initialNames.includes('gsd-test'));
  assert.ok(initialNames.includes('proj-cmd'));
  assert.ok(initialNames.includes('fakeplug:open'));
  assert.ok(initialNames.includes('linked-dir:linked'), 'follows symlinked command directories');
  assert.ok(initialNames.includes('alias-link'), 'follows symlinked .md files');
  assert.equal(initialNames.filter((n) => n === 'gsd-test').length, 1, 'cycle symlink must not duplicate commands');
  assert.equal(initialPush.update.availableCommands.find((c) => c.name === 'block').description, 'block');
  assert.equal(initialPush.update.availableCommands.find((c) => c.name === 'gsd-test').description, 'Run GSD test');
  assert.equal(initialPush.update.availableCommands.find((c) => c.name === 'gsd-test').input.hint, '[phase]');

  await agent.prompt({ sessionId: s.sessionId, prompt: [{ type: 'text', text: 'hi' }] });
  await waitFor(() => updates.filter((u) => u.update.sessionUpdate === 'available_commands_update').pop()?.update.availableCommands.some((c) => c.name === 'extra-from-cli'));
  const afterInitPush = updates.filter((u) => u.update.sessionUpdate === 'available_commands_update').pop();
  const afterNames = afterInitPush.update.availableCommands.map((c) => c.name);
  assert.ok(afterNames.includes('extra-from-cli'), 'merges slash_commands arriving at system.init');
  assert.equal(afterNames.filter((n) => n === 'gsd-test').length, 1);
  assert.equal(afterInitPush.update.availableCommands.find((c) => c.name === 'gsd-test').description, 'Run GSD test');
  agent.dispose();
});

function subagentTurnScript(emit) {
  emit({ type: 'system', subtype: 'init', session_id: 'root-sid', model: 'kimi-test', permissionMode: 'default', slash_commands: ['help'] });
  emit({
    type: 'assistant', session_id: 'root-sid', parent_tool_use_id: null,
    message: { id: 'm_root_1', role: 'assistant', content: [{ type: 'tool_use', id: 'tu_agent_1', name: 'Agent', input: { description: 'Inspect config', subagent_type: 'Explore', prompt: 'Find all config files' } }] },
  });
  // CodeBuddy emits a separate system.init for the subagent process/context with its own session_id.
  emit({ type: 'system', subtype: 'init', session_id: 'sub-cli-sid-1', model: 'subagent-other-model', permissionMode: 'default', slash_commands: ['compact'] });
  emit({
    type: 'stream_event', session_id: 'root-sid', parent_tool_use_id: 'tu_agent_1',
    event: { type: 'message_start', message: { id: 'm_sub_1' } },
  });
  emit({
    type: 'stream_event', session_id: 'root-sid', parent_tool_use_id: 'tu_agent_1',
    event: { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'sub answer' } },
  });
  emit({
    type: 'assistant', session_id: 'root-sid', parent_tool_use_id: 'tu_agent_1',
    message: { id: 'm_sub_1', role: 'assistant', content: [{ type: 'tool_use', id: 'tu_inner_1', name: 'Bash', input: { command: 'ls config' } }] },
  });
  emit({
    type: 'user', session_id: 'root-sid', parent_tool_use_id: 'tu_agent_1',
    message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'tu_inner_1', content: [{ type: 'text', text: 'a.toml' }] }] },
  });
  emit({
    type: 'user', session_id: 'root-sid', parent_tool_use_id: null,
    message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'tu_agent_1', content: [{ type: 'text', text: 'sub answer\n\n[Agent ID: agent-123]' }] }] },
  });
  emit({ type: 'result', subtype: 'success', session_id: 'root-sid', is_error: false, result: 'done', usage: { input_tokens: 100, output_tokens: 10 } });
}

test('subagents: exposes Agent delegation as an ACP subagent session and routes child traffic to it', async (t) => {
  let onPermission;
  installStubs(t);
  CodeBuddyStreamClient.prototype.sendUserMessage = function () {
    onPermission = this.opts.onPermission;
    queueMicrotask(() => subagentTurnScript(this.opts.onMessage));
  };
  const updates = [];
  const permRequests = [];
  const conn = {
    sessionUpdate: async (p) => { updates.push(p); },
    requestPermission: async (p) => { permRequests.push(p); return { outcome: { outcome: 'selected', optionId: 'allow_once' } }; },
  };
  const agent = new CodebuddyAcpAgent(conn, { ternMcpServerPath: undefined });
  await agent.initialize({ protocolVersion: 1, clientCapabilities: { subagents: {} } });
  const s = await agent.newSession({ cwd: '/tmp', mcpServers: [] });
  updates.length = 0;

  const res = await agent.prompt({ sessionId: s.sessionId, prompt: [{ type: 'text', text: 'delegate' }] });
  await flush();

  const firstChildIdx = updates.findIndex((u) => u.update.sessionUpdate === 'subagent_update' && u.sessionId === s.sessionId);
  assert.ok(firstChildIdx >= 0, 'emits subagent_update on parent session');
  const announce = updates[firstChildIdx].update;
  const childId = announce.sessionId;
  assert.ok(childId && childId !== s.sessionId, 'child sessionId is distinct from parent');
  assert.equal(announce.title, 'Inspect config');
  assert.equal(announce.state?.state, 'running');

  // Must announce before any child-addressed traffic.
  const firstChildTrafficIdx = updates.findIndex((u) => u.sessionId === childId);
  assert.ok(firstChildTrafficIdx > firstChildIdx, 'child announced before child-addressed updates');

  const taskMsg = updates.find((u) => u.sessionId === childId && u.update.sessionUpdate === 'session_message');
  assert.ok(taskMsg, 'emits delegated prompt as session_message in child transcript');
  assert.equal(taskMsg.update.recipientSessionId, childId);
  assert.equal(taskMsg.update.senderSessionId, s.sessionId);
  assert.equal(taskMsg.update.content[0].text, 'Find all config files');

  // Subagent streaming text and assistant text must not leak into the main transcript.
  assert.ok(
    !updates.some((u) => u.sessionId === s.sessionId && u.update.sessionUpdate === 'agent_message_chunk' && u.update.content.text.includes('sub answer')),
    'subagent text does not leak into parent agent_message_chunk',
  );
  assert.ok(
    updates.some((u) => u.sessionId === childId && u.update.sessionUpdate === 'agent_message_chunk' && u.update.content.text === 'sub answer'),
    'subagent stream text is addressed to child session',
  );

  const innerCall = updates.find((u) => u.update.sessionUpdate === 'tool_call' && u.update.toolCallId === 'tu_inner_1');
  assert.ok(innerCall && innerCall.sessionId === childId, 'child tool_call addressed to child session');
  const innerUpdate = updates.find((u) => u.update.sessionUpdate === 'tool_call_update' && u.update.toolCallId === 'tu_inner_1');
  assert.ok(innerUpdate && innerUpdate.sessionId === childId, 'child tool_call_update addressed to child session');

  // Permission for a child tool routes to the child session (announcement already happened).
  assert.equal(typeof onPermission, 'function');
  const permRes = await onPermission({ toolName: 'Bash', input: { command: 'ls' }, toolUseId: 'tu_inner_1', suggestions: [] });
  assert.equal(permRes.allowed, true);
  assert.ok(permRequests.some((p) => p.sessionId === childId && p.toolCall.toolCallId === 'tu_inner_1'), 'child permission request addressed to child session');

  // Subagent init must not overwrite root model or push subagent slash commands to root.
  const modelPushes = updates.filter((u) => u.sessionId === s.sessionId && u.update.sessionUpdate === 'config_option_update')
    .map((u) => u.update.configOptions.find((o) => o.id === 'model')?.currentValue).filter(Boolean);
  assert.ok(!modelPushes.includes('subagent-other-model'), `root model not overwritten by subagent init: ${JSON.stringify(modelPushes)}`);

  // Completion reported on parent association.
  const idle = updates.filter((u) => u.sessionId === s.sessionId && u.update.sessionUpdate === 'subagent_update')
    .find((u) => u.update.sessionId === childId && u.update.state?.state === 'idle');
  assert.ok(idle, 'child subagent_update reports idle state on completion');
  assert.equal(idle.update.state.stopReason, 'end_turn');
  assert.equal(res.stopReason, 'end_turn');
  agent.dispose();
});

test('subagents: never sends subagent updates to clients without subagents capability and keeps child text out of main stream', async (t) => {
  installPromptScript(t, (emit) => subagentTurnScript(emit));
  const { agent, updates } = makeAgent();
  await agent.initialize({ protocolVersion: 1, clientCapabilities: {} });
  const s = await agent.newSession({ cwd: '/tmp', mcpServers: [] });
  updates.length = 0;

  await agent.prompt({ sessionId: s.sessionId, prompt: [{ type: 'text', text: 'delegate' }] });
  await flush();
  agent.dispose();

  assert.ok(!updates.some((u) => u.update.sessionUpdate === 'subagent_update'), 'no subagent_update without client capability');
  assert.ok(!updates.some((u) => u.update.sessionUpdate === 'session_message'), 'no session_message without client capability');
  assert.ok(
    !updates.some((u) => u.update.sessionUpdate === 'agent_message_chunk' && u.update.content.text.includes('sub answer')),
    'subagent stream text not flattened into main transcript',
  );
});
