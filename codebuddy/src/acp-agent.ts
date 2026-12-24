import { randomUUID } from 'node:crypto';
import { homedir } from 'node:os';
import { basename, join, sep } from 'node:path';
import { open, readdir, readFile, realpath, stat } from 'node:fs/promises';
import { appendFileSync } from 'node:fs';
import {
  PROTOCOL_VERSION,
  RequestError,
  type Agent,
  type ForkSessionRequest,
  type ForkSessionResponse,
  type McpServer,
  type PermissionOption,
  type AgentSideConnection,
  type AuthenticateRequest,
  type CancelNotification,
  type CloseSessionRequest,
  type InitializeRequest,
  type InitializeResponse,
  type ListSessionsRequest,
  type ListSessionsResponse,
  type LoadSessionRequest,
  type LoadSessionResponse,
  type NewSessionRequest,
  type NewSessionResponse,
  type PromptRequest,
  type PromptResponse,
  type ResumeSessionRequest,
  type ResumeSessionResponse,
  type SessionConfigOption,
  type SessionModeState,
  type SessionUpdate,
  type SetSessionConfigOptionRequest,
  type SetSessionConfigOptionResponse,
  type SetSessionModeRequest,
  type StopReason,
  } from '@agentclientprotocol/sdk';
import type { CodebuddyLaunch } from './cli-locator';

function debugLog(tag: string, payload: unknown): void {
  const file = process.env.CODEBUDDY_TERN_DEBUG;
  if (!file) return;
  try {
    appendFileSync(file, `${JSON.stringify({ t: new Date().toISOString(), tag, payload })}\n`);
  } catch { /* ignore */ }
}
import { CodeBuddyStreamClient, type PermissionCallbackRequest, type PermissionCallbackResult, type StreamClientOptions } from './stream-client';
import { isRecord, asNumber, asString } from './type-guards';
import { getCodebuddyDisplayVersion, getCodebuddyRawVersion } from './version';
import { detectLocalEndpointUrlSync } from './local-endpoint';
import { ToolPresenter, isPlanTool, resultText } from './tool-mapper';

const EFFORT_ORDER = ['minimal', 'low', 'medium', 'high', 'xhigh', 'max'] as const;

const EFFORT_LABELS: Record<string, { name: string; description: string }> = {
  minimal: { name: 'Minimal', description: 'Briefest reasoning' },
  low: { name: 'Low', description: 'Light reasoning' },
  medium: { name: 'Medium', description: 'Balanced reasoning' },
  high: { name: 'High', description: 'Deep reasoning' },
  xhigh: { name: 'X-High', description: 'Very deep reasoning' },
  max: { name: 'Max', description: 'Maximum reasoning effort' },
};

interface ModelOption {
  id: string;
  name: string;
  description?: string;
  contextWindow?: number;
  effortOptions?: { value: string; name: string }[];
  supportsReasoning?: boolean;
  canDisableThinking?: boolean;
  supportedEfforts?: string[];
}

interface AvailableCommandInfo {
  name: string;
  description: string;
  input?: { hint: string };
}

interface ActiveTurn {
  cancelled: boolean;
  stopReason: StopReason;
  promise: Promise<PromptResponse>;
  resolve: (r: PromptResponse) => void;
  reject: (err: Error) => void;
}

interface ChildAgentState {
  childSessionId: string;
  parentSessionId: string;
  running: boolean;
  streamedByMessage: Map<string, { text: string; thought: string }>;
  currentStreamMessageId?: string;
}

interface SessionState {
  acpSessionId: string;
  rootInitSessionId?: string;
  subagents: Map<string, ChildAgentState>;
  toolSessionIds: Map<string, string>;
  cwd: string;
  client: CodeBuddyStreamClient;
  presenter: ToolPresenter;
  currentModelId?: string;
  currentModeId: string;
  effort?: string;
  thoughtLevel: string;
  models: ModelOption[];
  commands: AvailableCommandInfo[];
  mcpServers: Record<string, unknown>;
  additionalDirectories: string[];
  alwaysAllowRules: { toolName: string; ruleContent?: string }[];
  activeTurn?: ActiveTurn;
  replaying: boolean;
  disposed: boolean;
  turnQueue: Promise<unknown>;
  messageQueue: Promise<unknown>;
  cancelSignal: Promise<null>;
  cancelTrigger: () => void;
  streamedByMessage: Map<string, { text: string; thought: string }>;
  currentStreamMessageId?: string;
  terminalSupported: boolean;
  manualCompact?: {
    compactionId: string;
    sawBoundary: boolean;
    preTokens?: number;
    hookMessage?: string;
  };
}

export interface CodebuddyAcpOptions {
  cliLaunch?: CodebuddyLaunch;
  /** Path to bundled Tern MCP server (.mjs) to auto-mount into CodeBuddy sessions. */
  ternMcpServerPath?: string;
  /** Additional MCP config path passed verbatim. */
  extraEnv?: Record<string, string>;
}

const DEFAULT_MODES: SessionModeState = {
  currentModeId: 'auto',
  availableModes: [
    { id: 'default', name: 'Always Ask', description: 'Prompts for permission on first use of each tool' },
    { id: 'acceptEdits', name: 'Accept Edits', description: 'Automatically accepts file edit permissions for the session' },
    { id: 'plan', name: 'Plan', description: 'Analyze and plan without modifying files or running commands' },
    { id: 'auto', name: 'Auto', description: 'AI reviewer approves or denies permission prompts automatically' },
    { id: 'dontAsk', name: "Don't Ask", description: 'Runs pre-approved and safe actions; denies prompts' },
    { id: 'bypassPermissions', name: 'Bypass Permissions', description: 'Skips permission prompts (use with care)' },
  ],
};

function envArrayToRecord(env: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  if (Array.isArray(env)) {
    for (const e of env) {
      if (isRecord(e) && typeof e.name === 'string' && typeof e.value === 'string') out[e.name] = e.value;
    }
  } else if (isRecord(env)) {
    for (const [k, v] of Object.entries(env)) if (typeof v === 'string') out[k] = v;
  }
  return out;
}

function acpMcpServersToCodebuddy(servers: readonly McpServer[] | undefined): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const raw of servers ?? []) {
    if (typeof raw.name !== 'string') continue;
    if ('command' in raw) {
      const entry: Record<string, unknown> = {
        type: 'stdio',
        command: raw.command,
        args: Array.isArray(raw.args) ? raw.args.filter((a): a is string => typeof a === 'string') : [],
      };
      const env = envArrayToRecord(raw.env);
      if (Object.keys(env).length) entry.env = env;
      out[raw.name] = entry;
    } else if ('url' in raw) {
      const t = 'type' in raw ? raw.type : undefined;
      const entry: Record<string, unknown> = {
        type: t === 'sse' ? 'sse' : 'http',
        url: raw.url,
      };
      const headers = envArrayToRecord('headers' in raw ? raw.headers : undefined);
      if (Object.keys(headers).length) entry.headers = headers;
      out[raw.name] = entry;
    }
  }
  return out;
}

function parseModelList(list: unknown[], fallbackId?: string, rawModels?: Record<string, unknown>[]): ModelOption[] {
  const metaById = new Map<string, Record<string, unknown>>();
  for (const m of rawModels ?? []) {
    const id = asString(m.id);
    if (id) metaById.set(id, m);
  }
  const out: ModelOption[] = [];
  for (const raw of list) {
    if (!isRecord(raw)) continue;
    const id = asString(raw.id) ?? asString(raw.value) ?? asString(raw.modelId);
    if (!id) continue;
    const meta = metaById.get(id);
    const name = asString(raw.displayName) ?? asString(raw.name) ?? id;
    const description = asString(raw.description) ?? (meta ? (asString(meta.description) ?? asString(meta.descriptionEn)) : undefined);
    let contextWindow = asNumber(raw.maxInputTokens) ?? (meta ? asNumber(meta.maxInputTokens) : undefined);
    const effortOptions: { value: string; name: string }[] = [];
    if (isRecord(raw._meta)) {
      contextWindow ??= asNumber(raw._meta.maxInputTokens);
      if (Array.isArray(raw._meta.effortOptions)) {
        for (const eo of raw._meta.effortOptions) {
          if (isRecord(eo) && typeof eo.value === 'string') {
            effortOptions.push({ value: eo.value, name: typeof eo.name === 'string' ? eo.name : eo.value });
          }
        }
      }
    }

    let supportedEfforts: string[] | undefined;
    let canDisableThinking: boolean | undefined;
    let supportsReasoning: boolean | undefined;
    if (meta) {
      if (typeof meta.supportsReasoning === 'boolean') supportsReasoning = meta.supportsReasoning;
      const r = isRecord(meta.reasoning) ? meta.reasoning : undefined;
      if (r && Array.isArray(r.supportedEfforts)) {
        const efforts = r.supportedEfforts.filter((x): x is string => typeof x === 'string' && x in EFFORT_LABELS);
        if (efforts.length) supportedEfforts = efforts;
      }
      if (meta.onlyReasoning === true) canDisableThinking = false;
      else if (r && typeof r.canDisableThinking === 'boolean') canDisableThinking = r.canDisableThinking;
    }
    if (!effortOptions.length && supportedEfforts?.length) {
      for (const v of EFFORT_ORDER) {
        if (supportedEfforts.includes(v)) effortOptions.push({ value: v, name: EFFORT_LABELS[v].name });
      }
    }
    out.push({
      id,
      name,
      ...(description ? { description } : {}),
      ...(contextWindow ? { contextWindow } : {}),
      ...(effortOptions.length ? { effortOptions } : {}),
      ...(supportsReasoning !== undefined ? { supportsReasoning } : {}),
      ...(canDisableThinking !== undefined ? { canDisableThinking } : {}),
      ...(supportedEfforts ? { supportedEfforts } : {}),
    });
  }
  if (!out.length && fallbackId) out.push({ id: fallbackId, name: fallbackId });
  return out;
}

function parseModels(initResp: Record<string, unknown>, fallbackId?: string, rawModels?: Record<string, unknown>[]): ModelOption[] {
  const list = isRecord(initResp.models) && Array.isArray(initResp.models.availableModels)
    ? initResp.models.availableModels
    : Array.isArray(initResp.models) ? initResp.models : [];
  return parseModelList(list, fallbackId, rawModels);
}

function parseModelCatalog(gm: Record<string, unknown>, fallbackId?: string): ModelOption[] {
  const rawModels = Array.isArray(gm.rawModels) ? gm.rawModels.filter(isRecord) : [];
  const list = Array.isArray(gm.availableModels) && gm.availableModels.length ? gm.availableModels : rawModels;
  return parseModelList(list, fallbackId, rawModels);
}

function parseCommands(initResp: Record<string, unknown>, slashCommands: string[] = []): AvailableCommandInfo[] {
  const out = new Map<string, AvailableCommandInfo>();
  if (Array.isArray(initResp.commands)) {
    for (const raw of initResp.commands) {
      if (isRecord(raw) && typeof raw.name === 'string' && raw.name) {
        const name = raw.name.replace(/^\//, '');
        const description = asString(raw.description) ?? name;
        const hint = asString(raw.argumentHint);
        out.set(name, { name, description, ...(hint ? { input: { hint } } : {}) });
      }
    }
  }
  for (const name of slashCommands) {
    const clean = name.replace(/^\//, '');
    if (clean && !out.has(clean)) out.set(clean, { name: clean, description: clean });
  }
  return [...out.values()];
}

function mergeCommands(base: AvailableCommandInfo[], extra: AvailableCommandInfo[]): AvailableCommandInfo[] {
  const out = new Map<string, AvailableCommandInfo>();
  for (const c of [...base, ...extra]) {
    if (!c.name) continue;
    if (!out.has(c.name)) out.set(c.name, c);
  }
  return [...out.values()];
}

function parseFrontmatterField(frontmatter: string, field: string): string | undefined {
  const m = frontmatter.match(new RegExp(`^${field}:\\s*(.+)$`, 'm'));
  if (!m) return undefined;
  let v = m[1].trim();
  if (/^[|>][+-]?$/.test(v)) return undefined;
  if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) {
    v = v.slice(1, -1).replace(/\\"/g, '"');
  }
  return v || undefined;
}

async function scanCommandsDir(
  dir: string,
  prefix = '',
  seen: Set<string> = new Set(),
  depth = 0,
  subPath = '',
): Promise<AvailableCommandInfo[]> {
  if (depth > 8) return [];
  let realDir: string;
  let entries: import('node:fs').Dirent[];
  try {
    realDir = await realpath(dir);
    if (seen.has(realDir)) return [];
    seen.add(realDir);
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    return [];
  }
  const out: AvailableCommandInfo[] = [];
  for (const e of entries) {
    const full = join(dir, e.name);
    let isDir = e.isDirectory();
    let isFile = e.isFile();
    if (e.isSymbolicLink()) {
      try {
        const st = await stat(full);
        isDir = st.isDirectory();
        isFile = st.isFile();
      } catch { continue; }
    }
    if (isDir) {
      out.push(...await scanCommandsDir(full, prefix, seen, depth + 1, subPath ? join(subPath, e.name) : e.name));
      continue;
    }
    if (!isFile || !e.name.endsWith('.md')) continue;
    const stem = (subPath ? `${subPath.split(sep).join(':')}:` : '') + e.name.slice(0, -3);
    const name = prefix ? `${prefix}:${stem}` : stem;
    if (!name) continue;
    let description = name;
    let input: { hint: string } | undefined;
    try {
      const raw = await readFile(full, 'utf8');
      const fm = raw.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/);
      if (fm) {
        if (parseFrontmatterField(fm[1], 'user-invocable') === 'false') continue;
        description = parseFrontmatterField(fm[1], 'description') ?? name;
        const hint = parseFrontmatterField(fm[1], 'argument-hint');
        if (hint) input = { hint };
      }
    } catch { /* fallback to bare name */ }
    out.push({ name, description, ...(input ? { input } : {}) });
  }
  return out;
}

async function collectLocalCommands(cwd: string, additionalDirectories: string[]): Promise<AvailableCommandInfo[]> {
  const configHome = process.env.CODEBUDDY_CONFIG_DIR || join(homedir(), '.codebuddy');
  const out: AvailableCommandInfo[] = [];
  for (const dir of [...additionalDirectories, cwd].map((d) => join(d, '.codebuddy', 'commands'))) {
    out.push(...await scanCommandsDir(dir));
  }
  out.push(...await scanCommandsDir(join(configHome, 'commands')));

  try {
    const settings = JSON.parse(await readFile(join(configHome, 'settings.json'), 'utf8'));
    const enabled = isRecord(settings.enabledPlugins) ? settings.enabledPlugins : {};
    const installedRaw = JSON.parse(await readFile(join(configHome, 'plugins', 'installed_plugins.json'), 'utf8'));
    const plugins = isRecord(installedRaw.plugins) ? installedRaw.plugins : {};
    for (const [key, on] of Object.entries(enabled)) {
      if (on !== true) continue;
      const records = plugins[key];
      if (!Array.isArray(records) || !records.length) continue;
      const installPath = asString(records[records.length - 1]?.installPath);
      if (!installPath) continue;
      const pluginName = key.split('@')[0] || basename(installPath);
      out.push(...await scanCommandsDir(join(installPath, 'commands'), pluginName));
    }
  } catch { /* plugin commands are best-effort */ }
  return out;
}

function contextWindowFor(modelId: string | undefined, models: ModelOption[], lastSize: number): number {
  const m = models.find((x) => x.id === modelId);
  return m?.contextWindow ?? lastSize;
}

export class CodebuddyAcpAgent implements Agent {
  private conn: AgentSideConnection;
  private opts: CodebuddyAcpOptions;
  private sessions = new Map<string, SessionState>();
  private clientTerminalOutput = false;
  private clientCompaction = false;
  private clientNotices = false;
  private clientSubagents = false;
  private contextSizeBySession = new Map<string, number>();
  private disposed = false;

  constructor(conn: AgentSideConnection, opts: CodebuddyAcpOptions = {}) {
    this.conn = conn;
    this.opts = opts;
  }

  dispose(): void {
    this.disposed = true;
    for (const s of this.sessions.values()) {
      s.disposed = true;
      s.client.close();
    }
    this.sessions.clear();
  }

  async initialize(params: InitializeRequest): Promise<InitializeResponse> {
    debugLog('acp.initialize', params);
    const meta = isRecord(params.clientCapabilities?._meta) ? params.clientCapabilities?._meta : {};
    this.clientTerminalOutput = meta.terminal_output === true || meta.terminal_output_delta === true;
    this.clientCompaction = params.clientCapabilities?.session?.compaction != null;
    this.clientNotices = params.clientCapabilities?.session?.notices != null;
    this.clientSubagents = params.clientCapabilities?.subagents != null;

    return {
      protocolVersion: PROTOCOL_VERSION,
      agentInfo: { name: 'codebuddy-tern', title: 'CodeBuddy (Tern)', version: getCodebuddyDisplayVersion(this.opts.cliLaunch) },
      authMethods: [],
      agentCapabilities: {
        loadSession: true,
        promptCapabilities: { image: true, embeddedContext: true },
        mcpCapabilities: { http: true, sse: true },
        sessionCapabilities: { list: {}, fork: {}, resume: {}, close: {} },
      },
    };
  }

  async authenticate(_params: AuthenticateRequest): Promise<void> {
    // CodeBuddy credentials are shared with the local CLI login (~/.codebuddy).
  }

  async newSession(params: NewSessionRequest): Promise<NewSessionResponse> {
    debugLog('acp.newSession', params);
    if (this.disposed) throw RequestError.internalError(undefined, 'Adapter disposed');
    const session = await this.createSession({
      sessionId: randomUUID(),
      cwd: params.cwd,
      mcpServers: acpMcpServersToCodebuddy(params.mcpServers),
      additionalDirectories: params.additionalDirectories ?? [],
      resume: false,
      replay: false,
      initialModel: undefined,
      initialMode: undefined,
    });
    const resp = {
      sessionId: session.acpSessionId,
      modes: this.buildModes(session),
      configOptions: this.buildConfigOptions(session),
      models: {
        availableModels: session.models.map((m) => ({
          modelId: m.id,
          name: m.name,
          description: m.description,
          ...((m.effortOptions || m.contextWindow || m.supportsReasoning !== undefined) ? {
            _meta: {
              ...(m.effortOptions ? { effortOptions: m.effortOptions } : {}),
              ...(m.contextWindow ? { maxInputTokens: m.contextWindow } : {}),
              ...(m.supportsReasoning !== undefined ? { supportsReasoning: m.supportsReasoning } : {}),
            },
          } : {}),
        })),
        ...(session.currentModelId ? { currentModelId: session.currentModelId } : {}),
      },
    };
    this.scheduleSessionNotices(session);
    return resp;
  }

  async loadSession(params: LoadSessionRequest): Promise<LoadSessionResponse> {
    const session = await this.createSession({
      sessionId: params.sessionId,
      cwd: params.cwd,
      mcpServers: acpMcpServersToCodebuddy(params.mcpServers),
      additionalDirectories: params.additionalDirectories ?? [],
      resumeSessionId: params.sessionId,
      resume: true,
      replay: true,
      initialModel: undefined,
      initialMode: undefined,
    });
    // Allow CLI's ResumeReplay stream to arrive and forward it live.
    await new Promise<void>((resolve) => {
      const t = setTimeout(resolve, 2500);
      t.unref?.();
    });
    session.replaying = false;
    const resp = {
      sessionId: session.acpSessionId,
      modes: this.buildModes(session),
      configOptions: this.buildConfigOptions(session),
    };
    this.scheduleSessionNotices(session);
    return resp;
  }

  async resumeSession(params: ResumeSessionRequest): Promise<ResumeSessionResponse> {
    const session = await this.createSession({
      sessionId: params.sessionId,
      cwd: params.cwd,
      mcpServers: acpMcpServersToCodebuddy(params.mcpServers),
      additionalDirectories: params.additionalDirectories ?? [],
      resumeSessionId: params.sessionId,
      resume: true,
      replay: false,
      initialModel: undefined,
      initialMode: undefined,
    });
    this.scheduleSessionNotices(session);
    return {
      modes: this.buildModes(session),
      configOptions: this.buildConfigOptions(session),
    };
  }

  async unstable_forkSession(params: ForkSessionRequest): Promise<ForkSessionResponse> {
    const session = await this.createSession({
      sessionId: randomUUID(),
      cwd: params.cwd,
      mcpServers: acpMcpServersToCodebuddy(params.mcpServers),
      additionalDirectories: params.additionalDirectories ?? [],
      resumeSessionId: params.sessionId,
      resume: true,
      forkSession: true,
      replay: false,
      initialModel: undefined,
      initialMode: undefined,
    });
    this.scheduleSessionNotices(session);
    return { sessionId: session.acpSessionId };
  }

  async closeSession(params: CloseSessionRequest): Promise<void> {
    const s = this.sessions.get(params.sessionId);
    if (!s) return;
    s.disposed = true;
    this.sessions.delete(params.sessionId);
    s.client.close();
  }

  async setSessionMode(params: SetSessionModeRequest): Promise<void> {
    const s = this.mustSession(params.sessionId);
    await s.client.setPermissionMode(params.modeId).catch(() => undefined);
    s.currentModeId = params.modeId;
    await this.notify(s.acpSessionId, { sessionUpdate: 'current_mode_update', currentModeId: params.modeId });
    await this.notify(s.acpSessionId, { sessionUpdate: 'config_option_update', configOptions: this.buildConfigOptions(s) });
  }

  async setSessionConfigOption(params: SetSessionConfigOptionRequest): Promise<SetSessionConfigOptionResponse> {
    debugLog('acp.setSessionConfigOption', params);
    const s = this.mustSession(params.sessionId);
    const value = String(params.value);
    if (params.configId === 'model') {
      await s.client.setModel(value).catch(() => undefined);
      s.currentModelId = value;
      const nextModel = s.models.find((m) => m.id === value);
      if (nextModel && nextModel.supportsReasoning !== false) {
        const allowed = new Set<string>([
          ...(nextModel.canDisableThinking !== false ? ['disabled'] : []),
          ...(nextModel.supportedEfforts?.length ? nextModel.supportedEfforts : [...EFFORT_ORDER]),
          'enabled',
        ]);
        if (!allowed.has(s.thoughtLevel)) {
          s.thoughtLevel = 'enabled';
          await s.client.setConfig({ thoughtLevel: 'enabled' }).catch(() => undefined);
        }
      }
    } else if (params.configId === 'thought_level') {
      const res = await s.client.setConfig({ thoughtLevel: value });
      const errMap = isRecord(res) && isRecord(res.errors) ? res.errors : undefined;
      if (errMap && errMap.thoughtLevel !== undefined) {
        // Keep tracked value unchanged and push fresh options so the client UI reverts.
        const current = this.buildConfigOptions(s);
        await this.notify(s.acpSessionId, { sessionUpdate: 'config_option_update', configOptions: current });
        throw RequestError.invalidParams({ details: String(errMap.thoughtLevel) }, String(errMap.thoughtLevel));
      }
      s.thoughtLevel = value;
    } else if (params.configId === 'mode') {
      await s.client.setPermissionMode(value).catch(() => undefined);
      s.currentModeId = value;
      await this.notify(s.acpSessionId, { sessionUpdate: 'current_mode_update', currentModeId: value });
    }
    const configOptions = this.buildConfigOptions(s);
    await this.notify(s.acpSessionId, { sessionUpdate: 'config_option_update', configOptions });
    return { configOptions };
  }

  async extMethod(method: string, params: Record<string, unknown>): Promise<Record<string, unknown>> {
    if (method === 'session/set_model' || method === '_codebuddy.ai/set_model') {
      const sid = asString(params.sessionId);
      const modelId = asString(params.modelId) ?? asString(params.model);
      if (sid && modelId) {
        const s = this.mustSession(sid);
        await s.client.setModel(modelId).catch(() => undefined);
        s.currentModelId = modelId;
        await this.notify(s.acpSessionId, { sessionUpdate: 'config_option_update', configOptions: this.buildConfigOptions(s) });
        return {};
      }
    }
    throw RequestError.methodNotFound(method);
  }

  async listSessions(params: ListSessionsRequest): Promise<ListSessionsResponse> {
    const found = await listLocalCodebuddySessions(params.cwd ?? undefined, 100);
    return { sessions: found };
  }

  async prompt(params: PromptRequest): Promise<PromptResponse> {
    debugLog('acp.prompt', params);
    const s = this.mustSession(params.sessionId);
    const run = s.turnQueue.then(() => this.runPrompt(s, params));
    s.turnQueue = run.then(() => undefined, () => undefined);
    return run;
  }

  async cancel(params: CancelNotification): Promise<void> {
    const s = this.sessions.get(params.sessionId);
    if (!s) return;
    if (s.activeTurn) {
      s.activeTurn.cancelled = true;
      s.activeTurn.stopReason = 'cancelled';
    }
    s.cancelTrigger();
    await s.client.interrupt();
  }

  private mustSession(id: string): SessionState {
    const s = this.sessions.get(id);
    if (!s || s.disposed) throw RequestError.resourceNotFound(id);
    return s;
  }

  private async createSession(opts: {
    sessionId: string;
    cwd: string;
    mcpServers: Record<string, unknown>;
    additionalDirectories: string[];
    resumeSessionId?: string;
    resume: boolean;
    forkSession?: boolean;
    replay: boolean;
    initialModel?: string;
    initialMode?: string;
  }): Promise<SessionState> {
    const mcpServers = { ...opts.mcpServers };
    if (this.opts.ternMcpServerPath && !('tern' in mcpServers) && process.env.CODEBUDDY_TERN_MCP !== '0') {
      mcpServers.tern = {
        type: 'stdio',
        command: process.execPath,
        args: [this.opts.ternMcpServerPath],
        env: {
          ...(process.env.TERN_EXE ? { TERN_EXE: process.env.TERN_EXE } : {}),
          ...(process.env.TERN_PANE ? { TERN_PANE: process.env.TERN_PANE } : {}),
          ...(process.env.TERN_DAEMON_SOCKET ? { TERN_DAEMON_SOCKET: process.env.TERN_DAEMON_SOCKET } : {}),
        },
      };
    }

    const mode = opts.initialMode ?? 'auto';
    const { promise: cancelSignal, resolve: resolveCancel } = Promise.withResolvers<null>();
    const cancelTrigger = (): void => resolveCancel(null);
    let state: SessionState;
    const presenter = new ToolPresenter({ cwd: opts.cwd, terminalOutput: this.clientTerminalOutput });

    const clientOpts: StreamClientOptions = {
      cwd: opts.cwd,
      command: this.opts.cliLaunch?.command ?? 'codebuddy',
      prefixArgs: this.opts.cliLaunch?.prefixArgs ?? [],
      permissionMode: mode,
      ...(opts.initialModel ? { model: opts.initialModel } : {}),
      ...(opts.resumeSessionId ? { resumeSessionId: opts.resumeSessionId } : {}),
      ...(opts.forkSession ? { forkSession: true } : {}),
      ...(!opts.resume && !opts.resumeSessionId ? { sessionId: opts.sessionId } : {}),
      additionalDirectories: opts.additionalDirectories,
      mcpServers,
      ...(this.opts.extraEnv ? { env: this.opts.extraEnv } : {}),
      onMessage: (msg) => {
        // Preserve stdout arrival order across async handlers (e.g. Agent tool_call before child stream events).
        state.messageQueue = state.messageQueue
          .catch(() => undefined)
          .then(() => this.handleMessage(state, msg))
          .catch(() => undefined);
      },
      onPermission: (req) => this.handlePermission(state, req),
      onElicitation: async () => ({ action: 'cancel' }),
      onExit: (code) => {
        if (state.disposed) return;
        const turn = state.activeTurn;
        if (turn && code !== null && code !== 0) {
          state.activeTurn = undefined;
          turn.resolve({ stopReason: turn.cancelled ? 'cancelled' : 'end_turn' });
        }
      },
    };

    const client = new CodeBuddyStreamClient(clientOpts);
    state = {
      acpSessionId: opts.sessionId,
      rootInitSessionId: undefined,
      subagents: new Map(),
      toolSessionIds: new Map(),
      cwd: opts.cwd,
      client,
      presenter,
      currentModeId: mode,
      thoughtLevel: 'enabled',
      models: [],
      commands: [],
      mcpServers,
      additionalDirectories: opts.additionalDirectories,
      alwaysAllowRules: [],
      replaying: opts.replay,
      disposed: false,
      turnQueue: Promise.resolve(),
      messageQueue: Promise.resolve(),
      cancelSignal,
      cancelTrigger,
      streamedByMessage: new Map(),
      terminalSupported: this.clientTerminalOutput,
    };

    client.start();
    let initResp: Record<string, unknown>;
    try {
      initResp = await client.initialize(!opts.replay);
      debugLog('cli.initResp', { currentModelId: initResp.currentModelId, account: initResp.account, modelsLen: Array.isArray(initResp.models) ? initResp.models.length : typeof initResp.models });
    } catch (err) {
      client.close();
      throw RequestError.internalError({ details: String(err) }, `Failed to initialize CodeBuddy session: ${err instanceof Error ? err.message : String(err)}`);
    }

    const curModel = asString(initResp.currentModelId);
    state.currentModelId = opts.initialModel ?? curModel;
    let rawModels: Record<string, unknown>[] | undefined;
    let catalogModels: ModelOption[] = [];
    try {
      const gm = await client.getAvailableModels();
      if (Array.isArray(gm.rawModels)) rawModels = gm.rawModels.filter(isRecord);
      catalogModels = parseModelCatalog(gm, state.currentModelId);
    } catch { /* model metadata enrichment is optional */ }
    state.models = catalogModels.length ? catalogModels : parseModels(initResp, state.currentModelId, rawModels);
    state.commands = mergeCommands(parseCommands(initResp), await collectLocalCommands(opts.cwd, opts.additionalDirectories));

    this.sessions.set(state.acpSessionId, state);
    this.scheduleModelCatalogRefresh(state);
    return state;
  }

  private scheduleModelCatalogRefresh(s: SessionState): void {
    // CodeBuddy CLI may answer initialize from its bundled product snapshot before the
    // remote model catalog finishes syncing; re-query shortly after and push updates.
    for (const delay of [600, 2000, 5000]) {
      const t = setTimeout(() => { void this.refreshModelCatalog(s); }, delay);
      t.unref?.();
    }
  }

  private async refreshModelCatalog(s: SessionState): Promise<void> {
    if (s.disposed || this.disposed) return;
    try {
      const gm = await s.client.getAvailableModels();
      if (s.disposed || this.disposed) return;
      const next = parseModelCatalog(gm, s.currentModelId);
      if (!next.length || JSON.stringify(next) === JSON.stringify(s.models)) return;
      s.models = next;
      await this.notify(s.acpSessionId, { sessionUpdate: 'config_option_update', configOptions: this.buildConfigOptions(s) });
    } catch { /* best-effort catalog refresh */ }
  }

  private buildModes(s: SessionState): SessionModeState {
    return {
      currentModeId: s.currentModeId,
      availableModes: DEFAULT_MODES.availableModes.map((m) => ({ ...m })),
    };
  }

  private buildConfigOptions(s: SessionState): SessionConfigOption[] {
    const options: SessionConfigOption[] = [
      {
        type: 'select',
        id: 'mode',
        name: 'Permission Mode',
        description: 'Controls how CodeBuddy requests permission before making changes',
        category: 'mode',
        currentValue: s.currentModeId,
        options: DEFAULT_MODES.availableModes.map((m) => ({ value: m.id, name: m.name, ...(m.description ? { description: m.description } : {}) })),
      },
    ];
    if (s.models.length) {
      options.push({
        type: 'select',
        id: 'model',
        name: 'Model',
        description: 'Select the model to use for this session',
        category: 'model',
        currentValue: s.currentModelId ?? s.models[0].id,
        options: s.models.map((m) => ({
          value: m.id,
          name: m.name,
          ...(m.description ? { description: m.description } : {}),
          ...(m.effortOptions ? { _meta: { effortOptions: m.effortOptions, supportsReasoning: m.supportsReasoning !== false } } : {}),
        })),
      });
      const cur = s.models.find((m) => m.id === (s.currentModelId ?? s.models[0].id)) ?? s.models[0];
      if (cur.supportsReasoning !== false) {
        const levels = cur.supportedEfforts?.length
          ? EFFORT_ORDER.filter((v) => cur.supportedEfforts!.includes(v))
          : [...EFFORT_ORDER];
        const choices: { value: string; name: string; description?: string }[] = [
          ...(cur.canDisableThinking !== false ? [{ value: 'disabled', name: 'Off', description: 'Standard response without extended thinking' }] : []),
          ...levels.map((v) => ({ value: v, name: EFFORT_LABELS[v].name, description: EFFORT_LABELS[v].description })),
          { value: 'enabled', name: 'On (default)', description: 'Use the model default effort' },
        ];
        const currentValue = choices.some((c) => c.value === s.thoughtLevel) ? s.thoughtLevel : 'enabled';
        options.push({
          type: 'select',
          id: 'thought_level',
          name: 'Deep Thinking',
          description: 'Choose reasoning effort level for this session',
          category: 'thought_level',
          currentValue,
          options: choices,
        });
      }
    }
    return options;
  }

  private scheduleSessionNotices(s: SessionState): void {
    const t = setTimeout(() => {
      if (s.disposed) return;
      void this.emitCommands(s);
      void this.notify(s.acpSessionId, { sessionUpdate: 'config_option_update', configOptions: this.buildConfigOptions(s) });
      void this.emitStartupInfoNotice(s, 0);
    }, 120);
    t.unref?.();
  }

  private async emitStartupInfoNotice(s: SessionState, attempt: number): Promise<void> {
    if (s.disposed || this.disposed) return;
    const pid = s.client.pid;
    const url = pid ? detectLocalEndpointUrlSync(pid) : undefined;
    if (!url && attempt < 3) {
      const t = setTimeout(() => { void this.emitStartupInfoNotice(s, attempt + 1); }, 500);
      t.unref?.();
      return;
    }
    const rawVersion = getCodebuddyRawVersion(this.opts.cliLaunch);
    await this.notify(s.acpSessionId, {
      sessionUpdate: 'notice',
      severity: 'info',
      title: rawVersion ? `CodeBuddy Code v${rawVersion}` : 'CodeBuddy',
      ...(url ? { description: url } : {}),
    });
  }

  private async emitCommands(s: SessionState): Promise<void> {
    if (!s.commands.length) return;
    await this.notify(s.acpSessionId, {
      sessionUpdate: 'available_commands_update',
      availableCommands: s.commands.map((c) => ({
        name: c.name,
        description: c.description,
        ...(c.input ? { input: { hint: c.input.hint } } : {}),
      })),
    });
  }

  private async notify(sessionId: string, update: SessionUpdate): Promise<void> {
    try {
      await this.conn.sessionUpdate({ sessionId, update });
    } catch { /* client may have detached */ }
  }

  private async runPrompt(s: SessionState, params: PromptRequest): Promise<PromptResponse> {
    const { promise, resolve, reject } = Promise.withResolvers<PromptResponse>();
    const { promise: cancelSignal, resolve: resolveCancel } = Promise.withResolvers<null>();
    s.cancelSignal = cancelSignal;
    s.cancelTrigger = () => resolveCancel(null);
    const turn: ActiveTurn = { cancelled: false, stopReason: 'end_turn', promise, resolve, reject };
    s.activeTurn = turn;
    s.streamedByMessage.clear();

    const blocks: Record<string, unknown>[] = [];
    for (const b of params.prompt) {
      if (!isRecord(b)) continue;
      if (b.type === 'text' && typeof b.text === 'string') {
        blocks.push({ type: 'text', text: b.text });
      } else if (b.type === 'resource' && isRecord(b.resource) && 'text' in b.resource && typeof b.resource.text === 'string') {
        const uri = 'uri' in b.resource && typeof b.resource.uri === 'string' ? b.resource.uri : '';
        blocks.push({ type: 'text', text: `\n[Resource: ${uri}]\n${b.resource.text}\n` });
      } else if (b.type === 'image' && typeof b.data === 'string' && typeof b.mimeType === 'string') {
        blocks.push({ type: 'image', source: { type: 'base64', media_type: b.mimeType, data: b.data } });
      } else if (b.type === 'resource_link' && typeof b.uri === 'string') {
        blocks.push({ type: 'text', text: `\n[Linked resource: ${b.uri}]` });
      }
    }

    if (blocks.length === 0) {
      s.activeTurn = undefined;
      return { stopReason: 'end_turn' };
    }

    const promptText = blocks
      .filter((b) => b.type === 'text' && typeof b.text === 'string')
      .map((b) => String(b.text))
      .join('\n')
      .trim();
    s.manualCompact = /^\/compact(?:\s|$)/.test(promptText)
      ? { compactionId: randomUUID(), sawBoundary: false }
      : undefined;

    try {
      s.client.sendUserMessage(blocks);
      const res = await promise;
      if (s.activeTurn === turn) s.activeTurn = undefined;
      return res;
    } finally {
      s.manualCompact = undefined;
    }
  }

  private async handleMessage(s: SessionState, msg: Record<string, unknown>): Promise<void> {
    if (s.disposed) return;
    const type = msg.type;

    const parentToolUseId = typeof msg.parent_tool_use_id === 'string' && msg.parent_tool_use_id ? msg.parent_tool_use_id : undefined;
    const isChildMessage = parentToolUseId !== undefined && (type === 'stream_event' || type === 'assistant' || type === 'user');
    if (isChildMessage && (!this.clientSubagents || !s.subagents.has(parentToolUseId))) return;
    const child = parentToolUseId ? s.subagents.get(parentToolUseId) : undefined;
    const targetSessionId = child ? child.childSessionId : s.acpSessionId;
    const streamScope = child ?? s;

    if (type === 'stream_event' && isRecord(msg.event)) {
      if (s.manualCompact) return;
      const ev = msg.event;
      if (ev.type === 'message_start') {
        const inner = isRecord(ev.message) ? ev.message : undefined;
        const mid = inner ? asString(inner.id) : undefined;
        streamScope.currentStreamMessageId = mid ?? randomUUID();
        if (!streamScope.streamedByMessage.has(streamScope.currentStreamMessageId)) {
          streamScope.streamedByMessage.set(streamScope.currentStreamMessageId, { text: '', thought: '' });
        }
      } else if (ev.type === 'content_block_delta' && isRecord(ev.delta)) {
        const delta = ev.delta;
        const mid = streamScope.currentStreamMessageId ?? 'current';
        if (!streamScope.streamedByMessage.has(mid)) streamScope.streamedByMessage.set(mid, { text: '', thought: '' });
        const track = streamScope.streamedByMessage.get(mid);
        if (!track) return;
        if (delta.type === 'text_delta' && typeof delta.text === 'string') {
          track.text += delta.text;
          await this.notify(targetSessionId, {
            sessionUpdate: 'agent_message_chunk',
            content: { type: 'text', text: delta.text },
            messageId: mid,
          });
        } else if (delta.type === 'thinking_delta' && typeof delta.thinking === 'string') {
          track.thought += delta.thinking;
          await this.notify(targetSessionId, {
            sessionUpdate: 'agent_thought_chunk',
            content: { type: 'text', text: delta.thinking },
            messageId: mid,
          });
        }
      }
      return;
    }

    if (type === 'assistant' && isRecord(msg.message)) {
      if (s.manualCompact) return;
      const inner = msg.message;
      const mid = asString(inner.id) ?? randomUUID();
      if (!streamScope.streamedByMessage.has(mid)) streamScope.streamedByMessage.set(mid, { text: '', thought: '' });
      const track = streamScope.streamedByMessage.get(mid) ?? { text: '', thought: '' };
      const content = Array.isArray(inner.content) ? inner.content : [];
      const textParts: string[] = [];
      const thoughtParts: string[] = [];
      const toolUses: { id: string; name: string; input: Record<string, unknown> }[] = [];

      for (const block of content) {
        if (!isRecord(block) || typeof block.type !== 'string') continue;
        if (block.type === 'text' && typeof block.text === 'string') textParts.push(block.text);
        else if (block.type === 'thinking' && typeof block.thinking === 'string') thoughtParts.push(block.thinking);
        else if (block.type === 'tool_use' && typeof block.id === 'string' && typeof block.name === 'string') {
          toolUses.push({ id: block.id, name: block.name, input: isRecord(block.input) ? block.input : {} });
        }
      }

      const fullText = textParts.join('\n\n');
      if (fullText && fullText !== track.text) {
        const remainder = track.text && fullText.startsWith(track.text) ? fullText.slice(track.text.length) : (track.text ? '' : fullText);
        if (remainder) {
          await this.notify(targetSessionId, { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: remainder }, messageId: mid });
        }
        track.text = fullText;
      }
      const fullThought = thoughtParts.join('');
      if (fullThought && fullThought !== track.thought) {
        const remainder = track.thought && fullThought.startsWith(track.thought) ? fullThought.slice(track.thought.length) : (track.thought ? '' : fullThought);
        if (remainder) {
          await this.notify(targetSessionId, { sessionUpdate: 'agent_thought_chunk', content: { type: 'text', text: remainder }, messageId: mid });
        }
        track.thought = fullThought;
      }

      for (const tu of toolUses) {
        await this.emitToolCall(s, tu.id, tu.name, tu.input, targetSessionId);
      }
      return;
    }

    if (type === 'user') {
      const content = isRecord(msg.message) ? msg.message.content : undefined;
      const hasToolResult = (Array.isArray(content) && content.some((b) => isRecord(b) && b.type === 'tool_result'))
        || (isRecord(content) && content.type === 'tool_result');
      if (hasToolResult) {
        await this.emitToolResults(s, content, msg.tool_use_result, targetSessionId);
        return;
      }
      // Live user prompts are drawn by Tern itself; only replay history bubbles on load.
      if (s.replaying) {
        const text = typeof content === 'string' ? content : resultText(content);
        if (text && !text.startsWith('<system-reminder')) {
          await this.notify(s.acpSessionId, { sessionUpdate: 'user_message_chunk', content: { type: 'text', text } });
        }
      }
      return;
    }

    if (type === 'user_tool_result' || type === 'tool_result') {
      await this.emitToolResults(s, msg.content ?? msg.message, msg.tool_use_result);
      return;
    }

    if (type === 'system') {
      if (msg.subtype === 'init') {
        const initSid = asString(msg.session_id);
        if (s.rootInitSessionId && initSid && initSid !== s.rootInitSessionId) return;
        s.rootInitSessionId ??= initSid ?? s.acpSessionId;
        debugLog('cli.system.init', { model: msg.model, permissionMode: msg.permissionMode, apiKeySource: msg.apiKeySource });
        const model = asString(msg.model);
        const mode = asString(msg.permissionMode);
        if (model && model !== 'unknown') s.currentModelId = model;
        if (mode && DEFAULT_MODES.availableModes.some((m) => m.id === mode)) s.currentModeId = mode;
        const slash = Array.isArray(msg.slash_commands) ? msg.slash_commands.filter((x): x is string => typeof x === 'string') : [];
        const cmds = parseCommands({}, slash);
        if (cmds.length) s.commands = mergeCommands(s.commands, cmds);
        await this.notify(s.acpSessionId, { sessionUpdate: 'config_option_update', configOptions: this.buildConfigOptions(s) });
        await this.emitCommands(s);
      } else if (msg.subtype === 'usage_update' && isRecord(msg._meta)) {
        const used = asNumber(msg._meta['codebuddy.ai/contextUsed']);
        if (used !== undefined) {
          const size = this.contextSizeBySession.get(s.acpSessionId) ?? 200000;
          void this.notify(s.acpSessionId, { sessionUpdate: 'usage_update', used: Math.min(used, size), size });
        }
      } else if (msg.subtype === 'task_notification' && typeof msg.tool_use_id === 'string') {
        const status = msg.status === 'failed' || msg.status === 'stopped' ? 'failed' : 'completed';
        await this.notify(s.toolSessionIds.get(msg.tool_use_id) ?? s.acpSessionId, {
          sessionUpdate: 'tool_call_update',
          toolCallId: msg.tool_use_id,
          status,
          content: [{ type: 'content', content: { type: 'text', text: asString(msg.summary) ?? 'Background task finished' } }],
        });
        const sub = s.subagents.get(msg.tool_use_id);
        if (sub && sub.running) {
          sub.running = false;
          await this.notify(sub.parentSessionId, {
            sessionUpdate: 'subagent_update',
            sessionId: sub.childSessionId,
            state: { state: 'idle', stopReason: status === 'failed' ? 'error' : (msg.status === 'stopped' ? 'cancelled' : 'end_turn') },
          });
        }
      } else if (msg.subtype === 'compact_boundary') {
        await this.handleCompactBoundary(s, msg);
      } else if (msg.subtype === 'hook_response' && s.manualCompact && msg.hook_event === 'PreCompact') {
        const text = asString(msg.stdout) ?? asString(msg.output);
        if (text?.trim()) s.manualCompact.hookMessage = text.trim();
      }
      return;
    }

    if (type === 'result') {
      debugLog('cli.result', { subtype: msg.subtype, is_error: msg.is_error, errors: msg.errors, meta: msg._meta, modelUsage: msg.modelUsage });
      const manual = s.manualCompact;
      if (!manual) this.emitUsage(s, msg);
      const turn = s.activeTurn;
      if (!turn) return;
      if (turn.cancelled) turn.stopReason = 'cancelled';
      const subtype = asString(msg.subtype);
      if (turn.stopReason !== 'cancelled') {
        if (subtype === 'error_max_turns') turn.stopReason = 'max_turn_requests';
        else if (subtype && subtype !== 'success') turn.stopReason = 'refusal';
      }
      if (manual && !turn.cancelled) await this.emitManualCompactOutcome(s, msg, manual);
      s.activeTurn = undefined;
      turn.resolve({ stopReason: turn.stopReason });
      return;
    }

    if (type === 'error') {
      const turn = s.activeTurn;
      if (turn) {
        s.activeTurn = undefined;
        turn.resolve({ stopReason: turn.cancelled ? 'cancelled' : 'refusal' });
      }
    }
  }

  private formatCompactSummary(trigger: string, preTokens: number | undefined): string {
    const label = trigger === 'auto' ? 'Auto compact' : trigger === 'manual' ? 'Manual compact' : 'Context compacted';
    return preTokens !== undefined
      ? `${label} · ${preTokens.toLocaleString('en-US')} tokens before compaction`
      : label;
  }

  private async handleCompactBoundary(s: SessionState, msg: Record<string, unknown>): Promise<void> {
    const meta = isRecord(msg.compact_metadata) ? msg.compact_metadata : {};
    const trigger = asString(meta.trigger) ?? 'manual';
    const preTokens = asNumber(meta.pre_tokens);
    const boundaryId = asString(msg.uuid);
    if (s.manualCompact) {
      s.manualCompact.sawBoundary = true;
      if (boundaryId) s.manualCompact.compactionId = boundaryId;
      if (preTokens !== undefined) s.manualCompact.preTokens = preTokens;
      return;
    }
    if (this.clientCompaction) {
      await this.notify(s.acpSessionId, {
        sessionUpdate: 'compaction_update',
        compactionId: boundaryId ?? randomUUID(),
        status: 'completed',
        summary: [{ type: 'text', text: this.formatCompactSummary(trigger, preTokens) }],
      });
    }
  }

  private async emitCompactFallback(
    s: SessionState,
    severity: 'info' | 'warning' | 'error',
    title: string,
    description: string,
  ): Promise<void> {
    if (this.clientNotices) {
      await this.notify(s.acpSessionId, { sessionUpdate: 'notice', severity, title, description });
    } else {
      await this.notify(s.acpSessionId, {
        sessionUpdate: 'agent_message_chunk',
        content: { type: 'text', text: `${title}\n${description}` },
      });
    }
  }

  private async emitManualCompactOutcome(
    s: SessionState,
    msg: Record<string, unknown>,
    manual: NonNullable<SessionState['manualCompact']>,
  ): Promise<void> {
    const summaryText = this.formatCompactSummary('manual', manual.preTokens);
    if (manual.sawBoundary) {
      if (this.clientCompaction) {
        await this.notify(s.acpSessionId, {
          sessionUpdate: 'compaction_update',
          compactionId: manual.compactionId,
          status: 'completed',
          summary: [{ type: 'text', text: summaryText }],
        });
      } else {
        await this.emitCompactFallback(s, 'info', 'Context compacted', summaryText);
      }
      return;
    }
    const errors = Array.isArray(msg.errors) ? msg.errors.filter((e): e is string => typeof e === 'string' && Boolean(e.trim())) : [];
    const isError = msg.is_error === true || (asString(msg.subtype) !== undefined && asString(msg.subtype) !== 'success');
    const reason = errors.length
      ? errors.join('\n')
      : (asString(msg.result)?.trim() || manual.hookMessage || 'Compaction did not run (session may be busy or history unchanged).');
    await this.emitCompactFallback(s, isError ? 'error' : 'warning', 'Compaction not completed', reason);
  }

  private async emitToolResults(s: SessionState, content: unknown, toolUseResult?: unknown, targetSessionId = s.acpSessionId): Promise<void> {
    const blocks: { id: string; content: unknown; isError: boolean }[] = [];
    if (Array.isArray(content)) {
      for (const b of content) {
        if (isRecord(b) && b.type === 'tool_result' && typeof b.tool_use_id === 'string') {
          blocks.push({ id: b.tool_use_id, content: b.content, isError: b.is_error === true });
        }
      }
    } else if (isRecord(content) && content.type === 'tool_result' && typeof content.tool_use_id === 'string') {
      blocks.push({ id: content.tool_use_id, content: content.content, isError: content.is_error === true });
    }
    for (const b of blocks) {
      const tracked = s.presenter.getTool(b.id);
      if (tracked && isPlanTool(tracked.name)) {
        // Update presenter internal task table via buildResult side effect, then emit plan.
        s.presenter.buildResult(b.id, b.content, b.isError, toolUseResult);
        await this.notify(targetSessionId, { sessionUpdate: 'plan', entries: s.presenter.taskPlanEntries() });
        continue;
      }
      const updates = s.presenter.buildResult(b.id, b.content, b.isError, toolUseResult);
      for (const u of updates) {
        await this.notify(targetSessionId, { ...u, sessionUpdate: 'tool_call_update' });
      }
      const sub = s.subagents.get(b.id);
      if (sub && sub.running) {
        sub.running = false;
        await this.notify(sub.parentSessionId, {
          sessionUpdate: 'subagent_update',
          sessionId: sub.childSessionId,
          state: { state: 'idle', stopReason: b.isError ? 'error' : (s.activeTurn?.cancelled ? 'cancelled' : 'end_turn') },
        });
      }
    }
  }

  private async emitToolCall(s: SessionState, id: string, name: string, input: Record<string, unknown>, targetSessionId = s.acpSessionId): Promise<void> {
    s.toolSessionIds.set(id, targetSessionId);
    const built = await s.presenter.buildToolCall(id, name, input);
    if (built.kind === 'plan') {
      await this.notify(targetSessionId, { sessionUpdate: 'plan', entries: built.planEntries ?? [] });
      return;
    }
    if (built.kind === 'skip' || built.toolKind === undefined || built.title === undefined) return;
    const meta = s.presenter.toolCallMeta(id, built);
    await this.notify(targetSessionId, {
      sessionUpdate: 'tool_call',
      toolCallId: id,
      title: built.title,
      name,
      kind: built.toolKind,
      status: 'in_progress',
      ...(built.content ? { content: built.content } : {}),
      ...(built.locations ? { locations: built.locations } : {}),
      rawInput: input,
      ...(meta ? { _meta: meta } : {}),
    });
    if (this.clientSubagents && (name === 'Agent' || name === 'Task') && !s.subagents.has(id)) {
      const childSessionId = randomUUID();
      const subagentType = asString(input.subagent_type);
      const prompt = asString(input.prompt) ?? '';
      const title = asString(input.description) ?? subagentType ?? built.title;
      s.subagents.set(id, {
        childSessionId,
        parentSessionId: targetSessionId,
        running: true,
        streamedByMessage: new Map(),
      });
      await this.notify(targetSessionId, {
        sessionUpdate: 'subagent_update',
        sessionId: childSessionId,
        title,
        ...(subagentType ? { description: subagentType } : {}),
        state: { state: 'running' },
      });
      if (prompt.trim()) {
        await this.notify(childSessionId, {
          sessionUpdate: 'session_message',
          messageId: `${childSessionId}-task`,
          senderSessionId: targetSessionId,
          recipientSessionId: childSessionId,
          content: [{ type: 'text', text: prompt }],
        });
      }
    }
  }

  private emitUsage(s: SessionState, msg: Record<string, unknown>): void {
    const u = isRecord(msg.usage) ? msg.usage : {};
    const input = asNumber(u.input_tokens) ?? 0;
    const cacheRead = asNumber(u.cache_read_input_tokens) ?? 0;
    const cacheCreate = asNumber(u.cache_creation_input_tokens) ?? 0;
    const output = asNumber(u.output_tokens) ?? 0;
    const meta = isRecord(msg._meta) ? msg._meta : {};
    const contextUsed = asNumber(meta['codebuddy.ai/contextUsed']);
    const modelUsage = isRecord(msg.modelUsage) ? msg.modelUsage : undefined;
    let sizeFromUsage: number | undefined;
    const muCur = modelUsage && s.currentModelId ? modelUsage[s.currentModelId] : undefined;
    if (isRecord(muCur)) {
      sizeFromUsage = asNumber(muCur.contextWindow);
    } else if (modelUsage) {
      for (const v of Object.values(modelUsage)) {
        if (isRecord(v) && asNumber(v.contextWindow)) { sizeFromUsage = asNumber(v.contextWindow); break; }
      }
    }
    const used = contextUsed ?? (input + cacheRead + cacheCreate + (input === 0 ? output : 0));
    const lastSize = this.contextSizeBySession.get(s.acpSessionId) ?? 200000;
    const size = sizeFromUsage ?? contextWindowFor(s.currentModelId, s.models, lastSize);
    this.contextSizeBySession.set(s.acpSessionId, size);
    const costAmount = asNumber(msg.total_cost_usd);
    const update: SessionUpdate = {
      sessionUpdate: 'usage_update',
      used: Math.min(used, size),
      size,
      ...(costAmount && costAmount > 0 ? { cost: { amount: costAmount, currency: 'USD' } } : {}),
    };
    void this.notify(s.acpSessionId, update);
  }

  private async handlePermission(s: SessionState, req: PermissionCallbackRequest): Promise<PermissionCallbackResult> {
    const toolInput = req.input;
    if (this.isAlwaysAllowed(s, req.toolName, toolInput)) {
      return { allowed: true, updatedInput: toolInput };
    }

    const permSessionId = (req.toolUseId ? s.toolSessionIds.get(req.toolUseId) : undefined) ?? s.acpSessionId;
    if (req.toolName === 'AskUserQuestion') {
      return this.handleAskUserQuestion(s, toolInput, permSessionId);
    }

    const built = await s.presenter.buildToolCall(req.toolUseId ?? randomUUID(), req.toolName, toolInput);
    const toolCallUpdate = {
      toolCallId: req.toolUseId ?? randomUUID(),
      title: built.title ?? req.toolName,
      ...(built.toolKind ? { kind: built.toolKind } : {}),
      status: 'pending' as const,
      ...(built.content ? { content: built.content } : {}),
      ...(built.locations ? { locations: built.locations } : {}),
      rawInput: toolInput,
    };

    const isExitPlan = req.toolName === 'ExitPlanMode';
    const options = isExitPlan
      ? [
          { optionId: 'allow_once', name: 'Approve plan', kind: 'allow_once' as const },
          { optionId: 'reject_once', name: 'Keep planning', kind: 'reject_once' as const },
        ]
      : [
          { optionId: 'allow_once', name: 'Allow', kind: 'allow_once' as const },
          { optionId: 'allow_always', name: 'Always allow', kind: 'allow_always' as const },
          { optionId: 'reject_once', name: 'Reject', kind: 'reject_once' as const },
        ];

    const cancelPromise = s.cancelSignal;
    const requestPromise = this.conn.requestPermission({
      sessionId: permSessionId,
      toolCall: toolCallUpdate,
      options,
    });
    const outcome = await Promise.race([
      requestPromise.then((r) => ({ kind: 'response' as const, r })),
      cancelPromise.then(() => ({ kind: 'cancelled' as const })),
    ]);

    if (outcome.kind === 'cancelled' || outcome.r.outcome.outcome === 'cancelled') {
      return { allowed: false, reason: 'Cancelled', interrupt: true };
    }
    const selectedId = outcome.r.outcome.optionId;
    if (selectedId === 'allow_once' || selectedId === 'allow_always') {
      if (selectedId === 'allow_always') this.addSessionAllowRule(s, req.toolName, req.suggestions);
      return { allowed: true, updatedInput: toolInput };
    }
    return {
      allowed: false,
      reason: isExitPlan ? 'User chose to keep planning instead of executing the plan.' : 'Permission denied by user',
      interrupt: false,
    };
  }

  private isAlwaysAllowed(s: SessionState, toolName: string, input: Record<string, unknown>): boolean {
    if (!s.alwaysAllowRules.length) return false;
    const cmd = typeof input.command === 'string' ? input.command : undefined;
    for (const rule of s.alwaysAllowRules) {
      if (rule.toolName !== toolName && rule.toolName !== '*') continue;
      if (!rule.ruleContent) return true;
      if (cmd && rule.ruleContent.endsWith(':*') && cmd.startsWith(rule.ruleContent.slice(0, -2))) return true;
      if (cmd && cmd === rule.ruleContent) return true;
    }
    return false;
  }

  private addSessionAllowRule(s: SessionState, toolName: string, suggestions: unknown[]): void {
    let added = false;
    for (const raw of suggestions) {
      if (!isRecord(raw) || raw.type !== 'addRules' || !Array.isArray(raw.rules)) continue;
      for (const r of raw.rules) {
        if (isRecord(r) && typeof r.toolName === 'string') {
          s.alwaysAllowRules.push({ toolName: r.toolName, ...(typeof r.ruleContent === 'string' ? { ruleContent: r.ruleContent } : {}) });
          added = true;
        }
      }
    }
    if (!added) s.alwaysAllowRules.push({ toolName });
  }

  private async handleAskUserQuestion(s: SessionState, input: Record<string, unknown>, sessionId = s.acpSessionId): Promise<PermissionCallbackResult> {
    const questions = Array.isArray(input.questions) ? input.questions.filter(isRecord) : [];
    if (!questions.length) return { allowed: false, reason: 'No questions provided', interrupt: false };
    const answers: Record<string, string> = {};

    for (let qi = 0; qi < questions.length; qi++) {
      const q = questions[qi];
      const questionText = asString(q.question) ?? `Question ${qi + 1}`;
      const opts = Array.isArray(q.options) ? q.options.filter(isRecord) : [];
      const permOptions: PermissionOption[] = opts.map((o, idx) => {
        const label = asString(o.label) ?? `Option ${idx + 1}`;
        const desc = asString(o.description);
        return { optionId: `opt_${idx}`, name: desc ? `${label} — ${desc}` : label, kind: 'allow_once' as const };
      });
      permOptions.push({ optionId: 'skip', name: 'Skip question', kind: 'reject_once' as const });

      const res = await Promise.race([
        this.conn.requestPermission({
          sessionId,
          toolCall: { toolCallId: `${s.acpSessionId}-q${qi}-${Date.now()}`, title: questionText, status: 'pending' },
          options: permOptions,
        }).then((r) => ({ r })),
        s.cancelSignal.then(() => ({ cancelled: true as const })),
      ]);
      if ('cancelled' in res || res.r.outcome.outcome === 'cancelled' || ('optionId' in res.r.outcome && (res.r.outcome.optionId === 'skip'))) {
        return { allowed: false, reason: 'User declined to answer questions', interrupt: false };
      }
      if ('optionId' in res.r.outcome) {
        const idx = Number(res.r.outcome.optionId.replace('opt_', ''));
        const chosen = opts[idx];
        answers[`q_${qi}`] = isRecord(chosen) && typeof chosen.label === 'string' ? chosen.label : '';
      }
    }
    return { allowed: true, updatedInput: { ...input, answers } };
  }
}

interface StoredSessionRow {
  sessionId: string;
  cwd: string;
  updatedAt?: string;
  title?: string | null;
}

async function listLocalCodebuddySessions(cwdFilter?: string, limit = 100): Promise<StoredSessionRow[]> {
  const root = join(homedir(), '.codebuddy', 'projects');
  interface Candidate { file: string; mtimeMs: number }
  const candidates: Candidate[] = [];
  try {
    const projects = await readdir(root, { withFileTypes: true });
    for (const p of projects) {
      if (!p.isDirectory()) continue;
      const dir = join(root, p.name);
      try {
        const entries = await readdir(dir, { withFileTypes: true });
        for (const e of entries) {
          if (!e.isFile() || !e.name.endsWith('.jsonl')) continue;
          const file = join(dir, e.name);
          try {
            const st = await stat(file);
            if (st.size > 0) candidates.push({ file, mtimeMs: st.mtimeMs });
          } catch { /* skip unreadable */ }
        }
      } catch { /* skip dir */ }
    }
  } catch {
    return [];
  }

  candidates.sort((a, b) => b.mtimeMs - a.mtimeMs);
  const out: StoredSessionRow[] = [];
  const seen = new Set<string>();

  for (const c of candidates.slice(0, 300)) {
    if (out.length >= limit) break;
    try {
      const fh = await open(c.file, 'r');
      const buf = Buffer.alloc(24576);
      const { bytesRead } = await fh.read(buf, 0, buf.length, 0);
      await fh.close();
      const text = buf.subarray(0, bytesRead).toString('utf8');
      let sessionId: string | undefined;
      let cwd: string | undefined;
      let timestamp: number | undefined;
      let title: string | undefined;
      for (const line of text.split('\n')) {
        if (!line.trim()) continue;
        try {
          const obj: unknown = JSON.parse(line);
          if (!isRecord(obj)) continue;
          sessionId ??= asString(obj.sessionId);
          cwd ??= asString(obj.cwd);
          if (timestamp === undefined && typeof obj.timestamp === 'number') timestamp = obj.timestamp;
          if (obj.type === 'ai-title') {
            const t = asString(obj.title) ?? asString(obj.aiTitle);
            if (t) title = t;
          }
          if (!title && obj.role === 'user' && (obj.type === 'message' || obj.type === 'user')) {
            const content = isRecord(obj.message) ? obj.message.content : obj.content;
            const txt = (typeof content === 'string' ? content : resultText(content)).trim();
            if (txt && !txt.startsWith('<')) title = txt.slice(0, 100);
          }
        } catch { /* partial trailing line */ }
      }
      sessionId ??= c.file.split('/').pop()?.replace(/\.jsonl$/, '');
      if (!sessionId || seen.has(sessionId)) continue;
      const rowCwd = cwd ?? '';
      if (cwdFilter && rowCwd !== cwdFilter) continue;
      seen.add(sessionId);
      const updatedAt = new Date(timestamp ?? c.mtimeMs).toISOString();
      out.push({ sessionId, cwd: rowCwd || (cwdFilter ?? homedir()), updatedAt, title: title ?? null });
    } catch { /* skip corrupt file */ }
  }
  return out;
}
