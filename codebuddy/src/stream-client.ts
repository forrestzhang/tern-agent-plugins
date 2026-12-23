import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import * as readline from 'node:readline';
import { asString, isRecord } from './type-guards';

export interface PermissionCallbackRequest {
  toolName: string;
  input: Record<string, unknown>;
  toolUseId?: string;
  agentId?: string;
  suggestions: unknown[];
  blockedPath?: string;
  decisionReason?: string;
}

export interface PermissionCallbackResult {
  allowed: boolean;
  reason?: string;
  interrupt?: boolean;
  updatedInput?: Record<string, unknown>;
}

export interface ElicitationCallbackRequest {
  message?: string;
  requestedSchema?: Record<string, unknown>;
  [key: string]: unknown;
}

export interface StreamClientOptions {
  cwd: string;
  command: string;
  prefixArgs: string[];
  model?: string;
  effort?: string;
  permissionMode?: string;
  sessionId?: string;
  resumeSessionId?: string;
  continueLast?: boolean;
  forkSession?: boolean;
  additionalDirectories?: string[];
  mcpServers?: Record<string, unknown>;
  extraArgs?: string[];
  onPermission?: (req: PermissionCallbackRequest) => Promise<PermissionCallbackResult>;
  onElicitation?: (req: ElicitationCallbackRequest) => Promise<{ action: 'accept' | 'decline' | 'cancel'; content?: Record<string, unknown> }>;
  onMessage?: (msg: Record<string, unknown>) => void;
  onExit?: (code: number | null, signal: NodeJS.Signals | null) => void;
  env?: Record<string, string | undefined>;
}

interface PendingControl {
  resolve: (value: Record<string, unknown>) => void;
  reject: (error: Error) => void;
  timer: NodeJS.Timeout;
}

const MAX_STDERR_TAIL = 4096;

export class CodeBuddyStreamClient {
  readonly cwd: string;
  private opts: StreamClientOptions;
  private proc?: ChildProcessWithoutNullStreams;
  private rl?: readline.Interface;
  private pending = new Map<string, PendingControl>();
  private counter = 0;
  private closed = false;
  private stderrTail = '';
  sessionId?: string;

  constructor(opts: StreamClientOptions) {
    this.opts = opts;
    this.cwd = opts.cwd;
    this.sessionId = opts.resumeSessionId ?? opts.sessionId;
  }

  get running(): boolean {
    return !this.closed && this.proc !== undefined && this.proc.exitCode === null;
  }

  get pid(): number | undefined {
    return this.proc?.pid;
  }

  start(): void {
    if (this.proc || this.closed) return;
    const args = [...this.opts.prefixArgs];
    args.push(
      '--input-format=stream-json',
      '--output-format=stream-json',
      '--verbose',
      '--include-partial-messages',
      '--permission-mode', this.opts.permissionMode ?? 'default',
    );
    if (this.opts.model) args.push('--model', this.opts.model);
    if (this.opts.effort) args.push('--effort', this.opts.effort);
    if (this.opts.sessionId) args.push('--session-id', this.opts.sessionId);
    if (this.opts.resumeSessionId) args.push('--resume', this.opts.resumeSessionId);
    if (this.opts.continueLast) args.push('--continue');
    if (this.opts.forkSession) args.push('--fork-session');
    if (this.opts.mcpServers && Object.keys(this.opts.mcpServers).length > 0) {
      args.push('--mcp-config', JSON.stringify({ mcpServers: this.opts.mcpServers }));
    }
    for (const dir of this.opts.additionalDirectories ?? []) {
      args.push('--add-dir', dir);
    }
    if (this.opts.extraArgs?.length) args.push(...this.opts.extraArgs);

    const env: NodeJS.ProcessEnv = {
      ...process.env,
      ...this.opts.env,
      CODEBUDDY_CODE_ENTRYPOINT: 'sdk-ts',
      CODEBUDDY_CREDENTIALS_IN_MEMORY: '0',
      DISABLE_AUTOUPDATER: '1',
      CODEBUDDY_DISABLE_AUTO_MEMORY: '1',
      // Enables session-scoped thoughtLevel overrides via `set_config` (in-memory per session, never writes global settings).
      CBC_SESSION_CONFIG_SYNC: '1',
    };
    delete env.CLAUDE_CODE_ENTRYPOINT;

    const child = spawn(this.opts.command, args, {
      cwd: this.cwd,
      env,
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    this.proc = child;

    child.stderr.on('data', (chunk: Buffer) => {
      this.stderrTail = (this.stderrTail + chunk.toString('utf8')).slice(-MAX_STDERR_TAIL);
    });

    this.rl = readline.createInterface({ input: child.stdout, crlfDelay: Infinity });
    this.rl.on('line', (line) => this.handleLine(line));

    child.on('error', (err) => {
      this.failAll(new Error(`CodeBuddy CLI failed to start: ${err.message}`));
    });
    child.on('exit', (code, signal) => {
      this.failAll(new Error(`CodeBuddy CLI exited (code=${String(code)}, signal=${String(signal)}). ${this.stderrTail.slice(-600)}`));
      this.opts.onExit?.(code, signal);
    });
  }

  private handleLine(line: string): void {
    const trimmed = line.trim();
    if (!trimmed || !trimmed.startsWith('{')) return;
    let msg: Record<string, unknown>;
    try {
      const parsed: unknown = JSON.parse(trimmed);
      if (!isRecord(parsed)) return;
      msg = parsed;
    } catch {
      return;
    }

    const sid = asString(msg.session_id) ?? asString(msg.sessionId);
    if (sid && !this.sessionId) this.sessionId = sid;

    const type = msg.type;
    if (type === 'control_response' && isRecord(msg.response)) {
      const resp = msg.response;
      const requestId = asString(resp.request_id);
      const pending = requestId ? this.pending.get(requestId) : undefined;
      if (requestId && pending) {
        this.pending.delete(requestId);
        clearTimeout(pending.timer);
        if (resp.subtype === 'error') {
          pending.reject(new Error(asString(resp.error) ?? 'Control request failed'));
        } else {
          pending.resolve(isRecord(resp.response) ? resp.response : {});
        }
      }
      return;
    }

    if (type === 'control_request' && isRecord(msg.request)) {
      const requestId = asString(msg.request_id) ?? '';
      const req = msg.request;
      const subtype = asString(req.subtype);
      if (subtype === 'can_use_tool') {
        void this.handleCanUseTool(requestId, req);
      } else if (subtype === 'hook_callback') {
        this.writeControlResponse(requestId, { continue: true });
      } else if (subtype === 'elicitation_create') {
        void this.handleElicitation(requestId, req);
      } else {
        this.sendControlError(requestId, `Unsupported control request subtype: ${String(subtype)}`);
      }
      return;
    }

    this.opts.onMessage?.(msg);
  }

  private async handleCanUseTool(requestId: string, req: Record<string, unknown>): Promise<void> {
    const toolName = asString(req.tool_name) ?? 'Tool';
    const input = isRecord(req.input) ? req.input : {};
    const toolUseId = asString(req.tool_use_id);
    const cb = this.opts.onPermission;
    if (!cb) {
      this.writeControlResponse(requestId, { allowed: false, reason: 'No permission handler', tool_use_id: toolUseId });
      return;
    }
    try {
      const result = await cb({
        toolName,
        input,
        toolUseId,
        agentId: asString(req.agent_id),
        suggestions: Array.isArray(req.permission_suggestions) ? req.permission_suggestions : [],
        blockedPath: asString(req.blocked_path),
        decisionReason: asString(req.decision_reason),
      });
      this.writeControlResponse(requestId, {
        allowed: result.allowed,
        ...(result.reason ? { reason: result.reason } : {}),
        ...(result.interrupt !== undefined ? { interrupt: result.interrupt } : {}),
        ...(result.updatedInput ? { updatedInput: result.updatedInput } : {}),
        tool_use_id: toolUseId,
      });
    } catch (err) {
      this.writeControlResponse(requestId, {
        allowed: false,
        reason: err instanceof Error ? err.message : String(err),
        tool_use_id: toolUseId,
      });
    }
  }

  private async handleElicitation(requestId: string, req: Record<string, unknown>): Promise<void> {
    const cb = this.opts.onElicitation;
    if (!cb) {
      this.writeControlResponse(requestId, { action: 'cancel' });
      return;
    }
    try {
      const payload: ElicitationCallbackRequest = {};
      for (const [k, v] of Object.entries(req)) if (k !== 'subtype') payload[k] = v;
      const res = await cb(payload);
      this.writeControlResponse(requestId, res);
    } catch {
      this.writeControlResponse(requestId, { action: 'cancel' });
    }
  }

  private writeLine(obj: Record<string, unknown>): void {
    const proc = this.proc;
    if (!proc || this.closed || !proc.stdin.writable) return;
    proc.stdin.write(`${JSON.stringify(obj)}\n`);
  }

  private writeControlResponse(requestId: string, response: Record<string, unknown>): void {
    this.writeLine({
      type: 'control_response',
      response: { subtype: 'success', request_id: requestId, response },
    });
  }

  private sendControlError(requestId: string, error: string): void {
    this.writeLine({
      type: 'control_response',
      response: { subtype: 'error', request_id: requestId, error },
    });
  }

  sendControlRequest(request: Record<string, unknown>, timeoutMs = 30000): Promise<Record<string, unknown>> {
    this.start();
    const requestId = `cbc_${Date.now()}_${++this.counter}`;
    const { promise, resolve, reject } = Promise.withResolvers<Record<string, unknown>>();
    const timer = setTimeout(() => {
      this.pending.delete(requestId);
      reject(new Error(`CodeBuddy control request timed out: ${String(request.subtype)}`));
    }, timeoutMs);
    timer.unref?.();
    this.pending.set(requestId, { resolve, reject, timer });
    this.writeLine({ type: 'control_request', request_id: requestId, request });
    return promise;
  }

  private async controlOrThrow(subtype: string, extra: Record<string, unknown> = {}): Promise<Record<string, unknown>> {
    return this.sendControlRequest({ subtype, session_id: this.sessionId, ...extra });
  }

  initialize(hasPrompt = true): Promise<Record<string, unknown>> {
    return this.sendControlRequest({
      subtype: 'initialize',
      hasPrompt,
      capabilities: { askUserQuestion: true },
    }, 30000);
  }

  sendUserMessage(content: string | Array<Record<string, unknown>>): void {
    this.start();
    this.writeLine({
      type: 'user',
      session_id: this.sessionId ?? '',
      message: { role: 'user', content },
      parent_tool_use_id: null,
    });
  }

  async interrupt(): Promise<void> {
    if (!this.running) return;
    try {
      await this.controlOrThrow('interrupt', { reason: 'Cancelled by user' });
    } catch {
      try { this.proc?.kill('SIGINT'); } catch { /* ignore */ }
    }
  }

  async setPermissionMode(mode: string): Promise<void> {
    await this.controlOrThrow('set_permission_mode', { mode });
  }

  async setModel(model: string): Promise<void> {
    await this.controlOrThrow('set_model', { model });
  }

  async setConfig(config: Record<string, unknown>): Promise<Record<string, unknown>> {
    return this.controlOrThrow('set_config', { config });
  }

  async getAvailableModels(): Promise<Record<string, unknown>> {
    return this.controlOrThrow('get_available_models');
  }

  private failAll(error: Error): void {
    for (const [, p] of this.pending) {
      clearTimeout(p.timer);
      p.reject(error);
    }
    this.pending.clear();
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.failAll(new Error('Session closed'));
    try { this.rl?.close(); } catch { /* ignore */ }
    const proc = this.proc;
    if (proc && proc.exitCode === null) {
      try { proc.stdin.end(); } catch { /* ignore */ }
      const grace = setTimeout(() => {
        try {
          if (proc.exitCode === null) proc.kill('SIGKILL');
        } catch { /* ignore */ }
      }, 3500);
      grace.unref?.();
      proc.once('exit', () => clearTimeout(grace));
    }
    this.proc = undefined;
  }

  stderrDiagnostics(): string {
    return this.stderrTail;
  }
}
