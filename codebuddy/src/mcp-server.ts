import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as net from 'node:net';
import { fileURLToPath } from 'node:url';
import { isRecord } from './type-guards';
import { getCodebuddyDisplayVersion } from './version';
import { findTern } from './cli-locator';
import { jsonResult, runTern, textResult, tryParseJson } from './mcp-cli';
import { viewSpecSchema, type ViewNodeSpec } from './tsp-view';

const SURFACE_HOST_SCRIPT = fileURLToPath(new URL('./surface-host.mjs', import.meta.url));

interface SurfaceHostReply {
  ok?: boolean;
  paneId?: string | null;
  tsp?: boolean;
  plain?: string;
  error?: string;
}

function callSurfaceHost(socketPath: string, payload: Record<string, unknown>, timeoutMs: number): Promise<SurfaceHostReply> {
  const { promise, resolve } = Promise.withResolvers<SurfaceHostReply>();
  const socket = net.createConnection(socketPath);
  let buf = '';
  let settled = false;
  const finish = (r: SurfaceHostReply): void => {
    if (settled) return;
    settled = true;
    clearTimeout(timer);
    socket.destroy();
    resolve(r);
  };
  const timer = setTimeout(() => finish({ ok: false, error: 'surface-host timed out' }), timeoutMs);
  socket.setEncoding('utf8');
  socket.on('connect', () => socket.write(`${JSON.stringify(payload)}\n`));
  socket.on('data', (chunk: string) => {
    buf += chunk;
    const idx = buf.indexOf('\n');
    if (idx >= 0) {
      try {
        const parsed: unknown = JSON.parse(buf.slice(0, idx));
        if (isRecord(parsed)) {
          const reply: SurfaceHostReply = {};
          if (typeof parsed.ok === 'boolean') reply.ok = parsed.ok;
          if (typeof parsed.tsp === 'boolean') reply.tsp = parsed.tsp;
          if (typeof parsed.paneId === 'string' || parsed.paneId === null) reply.paneId = parsed.paneId;
          if (typeof parsed.plain === 'string') reply.plain = parsed.plain;
          if (typeof parsed.error === 'string') reply.error = parsed.error;
          finish(reply);
        } else {
          finish({ ok: false, error: 'Invalid reply' });
        }
      } catch (err) {
        finish({ ok: false, error: err instanceof Error ? err.message : String(err) });
      }
    }
  });
  socket.on('error', (err) => finish({ ok: false, error: err.message }));
  socket.on('end', () => { if (!settled) finish({ ok: false, error: 'surface-host closed connection' }); });
  return promise;
}

class SurfaceManager {
  private socketPath?: string;
  private paneId?: string;
  private mode = 'screen';

  private async alive(): Promise<boolean> {
    if (!this.socketPath) return false;
    const r = await callSurfaceHost(this.socketPath, { cmd: 'ping' }, 1200);
    return r.ok === true;
  }

  async render(opts: {
    view: ViewNodeSpec | string;
    title?: string;
    direction: 'right' | 'down' | 'tab';
    target?: string;
    cwd?: string;
    mode: 'screen' | 'flow';
    fresh?: boolean;
  }): Promise<Record<string, unknown>> {
    const modeMatches = this.mode === opts.mode;
    if (opts.fresh || !modeMatches || !(await this.alive())) {
      if (this.socketPath) {
        await callSurfaceHost(this.socketPath, { cmd: 'close' }, 800);
        try { rmSync(this.socketPath, { force: true }); } catch { /* ignore */ }
      }
      this.mode = opts.mode;
      this.socketPath = join(tmpdir(), `cb-tsurf-${process.pid}-${Math.random().toString(36).slice(2, 7)}.sock`);
      const hostArgv = [process.execPath, SURFACE_HOST_SCRIPT, '--socket', this.socketPath, '--mode', opts.mode];
      const launchFlags: string[] = [];
      if (opts.cwd) launchFlags.push('--cwd', opts.cwd);
      launchFlags.push('--keep-open');

      const res = opts.direction === 'tab'
        ? await runTern(['new', 'tab', '--json', ...launchFlags, '--', ...hostArgv])
        : await runTern(['split', opts.target ?? '@focused', opts.direction, '--json', ...launchFlags, '--', ...hostArgv]);

      const deadline = Date.now() + 15000;
      let up = false;
      while (Date.now() < deadline) {
        await new Promise((r) => setTimeout(r, 250));
        if (await this.alive()) { up = true; break; }
      }
      if (!up) {
        return {
          rendered: false,
          error: `Failed to start Tern surface pane: ${res.stderr || res.stdout || `exit ${res.code}`}`,
          hint: 'Run CodeBuddy inside a Tern window or ensure Tern is running.',
        };
      }
      if (this.socketPath) {
        const pong = await callSurfaceHost(this.socketPath, { cmd: 'ping' }, 2000);
        if (typeof pong.paneId === 'string' && pong.paneId) this.paneId = pong.paneId;
      }
      if (this.paneId) {
        void runTern(['rename', this.paneId, 'CodeBuddy Canvas']);
      }
    }

    const sock = this.socketPath;
    if (!sock) return { rendered: false, error: 'Surface socket unavailable' };
    const reply = await callSurfaceHost(sock, {
      cmd: 'render',
      view: opts.view,
      ...(opts.title ? { title: opts.title } : {}),
    }, 15000);

    return {
      rendered: reply.ok === true && reply.tsp === true,
      tsp: reply.tsp === true,
      ...(this.paneId ? { paneId: this.paneId } : {}),
      ...(reply.error ? { error: reply.error } : {}),
      ...(reply.plain ? { plain: reply.plain } : {}),
    };
  }
}

export function createTernMcpServer(): McpServer {
  const server = new McpServer({ name: 'codebuddy-tern', version: getCodebuddyDisplayVersion() });
  const surfaces = new SurfaceManager();

  const blockParam = (def?: string) => z.string().optional().describe(`Target Tern block: numeric id, @focused, title or program name${def ? ` (default ${def})` : ''}`);

  server.registerTool('context', {
    title: 'Tern context',
    description: 'Detect Tern terminal environment (TERM_PROGRAM, TERN_PANE), current pane identity and list sessions, tabs and blocks visible to this session.',
  }, async () => {
    const termProgram = process.env.TERM_PROGRAM ?? '';
    const paneId = process.env.TERN_PANE ?? '';
    const windowKey = process.env.TERN_WINDOW_KEY ?? '';
    const ver = await runTern(['--version'], { timeoutMs: 5000 });
    const inspect = await runTern(['inspect', '--json'], { timeoutMs: 8000 });
    const raw = tryParseJson(inspect.stdout);
    let summary: unknown = inspect.stdout.slice(0, 2000);
    if (isRecord(raw) && Array.isArray(raw.sessions)) {
      summary = raw.sessions.map((s) => {
        if (!isRecord(s)) return s;
        return {
          id: s.id,
          name: s.name,
          shown: s.shown,
          tabs: Array.isArray(s.tabs) ? s.tabs.map((t) => {
            if (!isRecord(t)) return t;
            return {
              id: t.id,
              name: t.name,
              number: t.number,
              shown: t.shown,
              blocks: Array.isArray(t.blocks) ? t.blocks.map((b) => {
                if (!isRecord(b)) return b;
                return { id: b.id, title: b.title, program: b.program, cwd: b.cwd, focused: b.focused, exited: b.exited };
              }) : [],
            };
          }) : [],
        };
      });
    }
    return jsonResult({
      inTern: termProgram === 'tern' || Boolean(paneId),
      termProgram,
      termProgramVersion: process.env.TERM_PROGRAM_VERSION ?? '',
      paneId: paneId || null,
      windowKey,
      ternPath: findTern().binPath,
      ternVersion: ver.stdout.trim(),
      sessions: summary,
    });
  });

  server.registerTool('open_files', {
    title: 'Open files in Tern blocks',
    description: 'Open one or more files in native Tern file editor blocks (syntax highlighting, LSP, git). Accepts "path:line" or "path:line:col".',
    inputSchema: {
      paths: z.array(z.string().min(1)).min(1).describe('File paths, optionally suffixed with :line or :line:col'),
      placement: z.enum(['beside', 'right', 'down', 'tab', 'preview']).default('beside').describe('Where to place file blocks'),
    },
  }, async ({ paths, placement }) => {
    const args = ['open'];
    if (placement === 'right' || placement === 'down') args.push('--split', placement);
    else if (placement === 'tab') args.push('--tab');
    else if (placement === 'preview') args.push('--preview');
    args.push(...paths);
    const r = await runTern(args);
    return textResult(r.ok ? (r.stdout.trim() || `Opened ${paths.length} file(s) in Tern`) : (r.stderr || r.stdout || 'tern open failed'), !r.ok);
  });

  server.registerTool('split', {
    title: 'Split a Tern block',
    description: 'Create a split pane next to a target block, optionally running a command (argv array, no shell). Returns JSON from Tern.',
    inputSchema: {
      direction: z.enum(['right', 'down']).default('right'),
      target: blockParam('@focused'),
      cwd: z.string().optional().describe('Working directory for the new block'),
      command: z.array(z.string()).optional().describe('Argv to run in the new block, e.g. ["npm", "test"]'),
      keepOpen: z.boolean().optional().describe('Keep the block open after the command exits'),
    },
  }, async ({ direction, target, cwd, command, keepOpen }) => {
    const args = ['split', target ?? '@focused', direction, '--json'];
    if (cwd) args.push('--cwd', cwd);
    if (keepOpen) args.push('--keep-open');
    if (command && command.length) args.push('--', ...command);
    const r = await runTern(args);
    if (r.ok) return jsonResult(tryParseJson(r.stdout) ?? r.stdout.trim());
    return jsonResult({ ok: false, code: r.code, stderr: r.stderr, stdout: r.stdout }, true);
  });

  server.registerTool('new_tab', {
    title: 'New Tern tab',
    description: 'Create a new Tern tab (optionally in a named session) running a shell or an argv command.',
    inputSchema: {
      session: z.string().optional().describe('Session id or name; defaults to the current session'),
      cwd: z.string().optional(),
      command: z.array(z.string()).optional(),
      keepOpen: z.boolean().optional(),
    },
  }, async ({ session, cwd, command, keepOpen }) => {
    const args = ['new', 'tab'];
    if (session) args.push(session);
    args.push('--json');
    if (cwd) args.push('--cwd', cwd);
    if (keepOpen) args.push('--keep-open');
    if (command && command.length) args.push('--', ...command);
    const r = await runTern(args);
    if (r.ok) return jsonResult(tryParseJson(r.stdout) ?? r.stdout.trim());
    return jsonResult({ ok: false, code: r.code, stderr: r.stderr, stdout: r.stdout }, true);
  });

  server.registerTool('run_command', {
    title: 'Run a shell line in a Tern block',
    description: 'Type a command line into an existing shell block and press Enter (like typing at its prompt).',
    inputSchema: {
      block: blockParam('@focused'),
      command: z.string().min(1).describe('Shell command line to type and execute'),
    },
  }, async ({ block, command }) => {
    const r = await runTern(['run', block ?? '@focused', '--json', command]);
    if (r.ok) return jsonResult(tryParseJson(r.stdout) ?? (r.stdout.trim() || 'Command sent'));
    return textResult(r.stderr || r.stdout || 'tern run failed', true);
  });

  server.registerTool('send_input', {
    title: 'Send input or keys to a Tern block',
    description: 'Send text, bracketed paste, or named key combinations (e.g. ["ctrl+c"], ["up"], ["enter"]) to a Tern pane.',
    inputSchema: {
      block: blockParam('@focused'),
      text: z.string().optional().describe('Plain text without trailing Enter'),
      paste: z.string().optional().describe('Text sent via bracketed paste'),
      keys: z.array(z.string()).optional().describe('Key combinations such as ctrl+c, enter, escape'),
    },
  }, async ({ block, text, paste, keys }) => {
    const target = block ?? '@focused';
    let args: string[];
    if (keys && keys.length) args = ['send', target, 'keys', ...keys];
    else if (paste !== undefined) args = ['send', target, 'paste', paste];
    else if (text !== undefined) args = ['send', target, 'text', text];
    else return textResult('Provide one of text, paste or keys', true);
    const r = await runTern(args);
    return textResult(r.ok ? (r.stdout.trim() || 'Sent') : (r.stderr || r.stdout), !r.ok);
  });

  server.registerTool('capture', {
    title: 'Read terminal output',
    description: 'Capture text (or ANSI) from a Tern pane, optionally including scrollback and native TSP surface text.',
    inputSchema: {
      block: blockParam('@focused'),
      scrollback: z.boolean().default(false),
      ansi: z.boolean().default(false),
      surfaces: z.boolean().default(false).describe('Include main-region text of Tern surfaces'),
      tailLines: z.number().int().positive().max(10000).default(300).describe('Return only the last N lines'),
    },
  }, async ({ block, scrollback, ansi, surfaces, tailLines }) => {
    const args = ['capture', block ?? '@focused'];
    if (scrollback) args.push('--scrollback');
    if (ansi) args.push('--ansi');
    if (surfaces) args.push('--surfaces');
    const r = await runTern(args, { timeoutMs: 15000 });
    if (!r.ok) return textResult(r.stderr || r.stdout || 'tern capture failed', true);
    const lines = r.stdout.split('\n');
    const sliced = lines.length > tailLines ? lines.slice(-tailLines).join('\n') : r.stdout;
    return textResult(sliced || '(pane output is empty)');
  });

  server.registerTool('wait', {
    title: 'Wait for a Tern block',
    description: 'Wait for a block to exit, reach a shell prompt, or stay idle for a duration. Returns exit status (124 on timeout).',
    inputSchema: {
      block: blockParam('@focused'),
      until: z.enum(['exit', 'prompt']).optional(),
      idleMs: z.number().int().positive().max(600000).optional().describe('Wait until output idle for N milliseconds (mutually exclusive with until)'),
      timeoutSeconds: z.number().positive().max(3600).default(60),
    },
  }, async ({ block, until, idleMs, timeoutSeconds }) => {
    const args = ['wait', block ?? '@focused', '--timeout', String(timeoutSeconds)];
    if (idleMs) args.push('--until', `idle=${idleMs}`);
    else if (until) args.push('--until', until);
    const r = await runTern(args, { timeoutMs: timeoutSeconds * 1000 + 15000 });
    return jsonResult({ code: r.code, timedOut: r.timedOut || r.code === 124, ok: r.ok, stderr: r.stderr.trim() || undefined }, !r.ok && r.code !== 124);
  });

  server.registerTool('focus', {
    title: 'Focus a Tern block',
    description: 'Bring a Tern block and its tab into focus.',
    inputSchema: { block: z.string().min(1) },
  }, async ({ block }) => {
    const r = await runTern(['focus', block]);
    return textResult(r.ok ? `Focused ${block}` : (r.stderr || r.stdout), !r.ok);
  });

  server.registerTool('close', {
    title: 'Close a Tern block',
    description: 'Close a Tern block. Only close blocks you created unless the user explicitly asked to close it.',
    inputSchema: { block: z.string().min(1) },
  }, async ({ block }) => {
    const r = await runTern(['close', block]);
    return textResult(r.ok ? `Closed ${block}` : (r.stderr || r.stdout), !r.ok);
  });

  server.registerTool('rename', {
    title: 'Rename a Tern tab or session',
    description: 'Rename the tab containing a block (or a named session).',
    inputSchema: {
      block: z.string().min(1).describe('Block id, or session/blocks to rename'),
      name: z.string().min(1),
    },
  }, async ({ block, name }) => {
    const r = await runTern(['rename', block, name]);
    return textResult(r.ok ? `Renamed to ${name}` : (r.stderr || r.stdout), !r.ok);
  });

  server.registerTool('list_agents', {
    title: 'List Tern native agent blocks',
    description: 'List Tern agent blocks (native ACP chats such as CodeBuddy/Claude and omp) with live state (working, waiting_input, idle, exited) and last message.',
    inputSchema: {
      allWindows: z.boolean().default(false),
    },
  }, async ({ allWindows }) => {
    const args = ['agents', '--json'];
    if (allWindows) args.push('--all-windows');
    const r = await runTern(args);
    if (r.ok) return jsonResult(tryParseJson(r.stdout) ?? r.stdout.trim());
    return textResult(r.stderr || r.stdout || 'tern agents failed', true);
  });

  server.registerTool('wait_agent', {
    title: 'Wait for a Tern agent reply',
    description: 'Wait until a Tern agent block finishes its turn and becomes idle, returning its last assistant message.',
    inputSchema: {
      agent: z.string().min(1).describe('Agent pane id, title, or resolve spec such as @focused'),
      timeoutSeconds: z.number().positive().max(3600).default(120),
    },
  }, async ({ agent, timeoutSeconds }) => {
    const r = await runTern(['agents', 'wait', agent, '--timeout', String(timeoutSeconds), '--json'], { timeoutMs: timeoutSeconds * 1000 + 15000 });
    return textResult(r.stdout.trim() || r.stderr.trim() || `wait_agent exited ${r.code}`, !r.ok);
  });

  server.registerTool('show', {
    title: 'Render a native TSP view in Tern',
    description: [
      'Draw a rich native Tern Surface Protocol view (cards, tables, stats, diffs, markdown, checklists, badges, progress bars, code) in a Tern pane, styled and animated by Tern itself.',
      'Outside TSP it also returns a plain-text fallback you can include in your answer.',
      'Example: view={kind:"card", props:{head:"Test results", status:"done"}, children:[{kind:"md", props:{text:"All **42** tests pass."}}, {kind:"table", props:{cols:[{id:"s", head:"Suite", grow:1}, {id:"r", head:"Result"}], rows:[{id:"u", cells:{s:"unit", r:"ok"}}]}}]}',
      'Or pass a plain markdown string as view to render it in a card.',
    ].join(' '),
    inputSchema: {
      view: viewSpecSchema.describe('Tern node spec {kind, props?, children?} or a markdown string'),
      title: z.string().optional().describe('Card title when view is a markdown string'),
      direction: z.enum(['right', 'down', 'tab']).default('right').describe('Where to place the Tern surface pane (reused for subsequent show calls)'),
      target: blockParam('@focused'),
      cwd: z.string().optional(),
      mode: z.enum(['screen', 'flow']).default('screen'),
      fresh: z.boolean().default(false).describe('Open a fresh pane instead of reusing the canvas pane'),
    },
  }, async (args) => {
    const res = await surfaces.render({
      view: args.view,
      ...(args.title ? { title: args.title } : {}),
      direction: args.direction,
      ...(args.target ? { target: args.target } : {}),
      ...(args.cwd ? { cwd: args.cwd } : {}),
      mode: args.mode,
      fresh: args.fresh,
    });
    return jsonResult(res, res.rendered !== true && !res.plain);
  });

  return server;
}

async function main(): Promise<void> {
  const server = createTernMcpServer();
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

if (process.argv[1] && /(?:mcp-server)(?:\.mjs|\.ts)$/.test(process.argv[1])) {
  void main().catch((err) => {
    console.error('Tern MCP server failed to start:', err);
    process.exit(1);
  });
}
