import * as net from 'node:net';
import { chmodSync, unlinkSync } from 'node:fs';
import { connect, plain, type Session, type Surface } from '@stencil-hq/tern';
import { normalizeView, type ViewNodeSpec } from './tsp-view';

interface Request {
  id?: number;
  cmd: 'ping' | 'render' | 'close';
  view?: ViewNodeSpec | string;
  title?: string;
}

function writeLine(socket: net.Socket, payload: Record<string, unknown>): void {
  socket.write(`${JSON.stringify(payload)}\n`);
}

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  const socketPath = argv[argv.indexOf('--socket') + 1];
  const modeArg = argv.includes('--mode') ? argv[argv.indexOf('--mode') + 1] : 'screen';
  const mode = (modeArg === 'flow' ? 'flow' : 'screen') as 'screen' | 'flow';
  if (!socketPath) {
    console.error('surface-host: missing --socket');
    process.exit(2);
  }

  let session: Session | null = null;
  let surface: Surface | null = null;
  let server: net.Server | undefined;
  let shuttingDown = false;

  const shutdown = async (keep = true): Promise<void> => {
    if (shuttingDown) return;
    shuttingDown = true;
    try { await surface?.close({ keep }); } catch { /* ignore */ }
    try { await session?.close(); } catch { /* ignore */ }
    try { server?.close(); } catch { /* ignore */ }
    try { unlinkSync(socketPath); } catch { /* ignore */ }
    process.exit(0);
  };

  try {
    session = await connect({ app: 'codebuddy' });
    if (session) {
      surface = session.open({ mode, font: 'sans', title: 'CodeBuddy Canvas', closable: true });
      surface.render(normalizeView({ kind: 'card', props: { head: 'CodeBuddy Canvas' }, children: [{ kind: 'md', props: { text: 'Waiting for a native view…' } }] }));
      void (async () => {
        try {
          for await (const input of session) {
            if (input.type === 'key' && (input.key.name === 'escape' || (input.key.name === 'c' && input.key.ctrl))) {
              await shutdown(true);
              return;
            }
          }
        } catch { /* session closed */ }
      })();
    }
  } catch (err) {
    session = null;
    console.error(`TSP connect fallback to plain: ${err instanceof Error ? err.message : String(err)}`);
  }

  const handle = (req: Request, socket: net.Socket): void => {
    if (req.cmd === 'ping') {
      writeLine(socket, { ok: true, paneId: process.env.TERN_PANE || process.env.TERN_WINDOW_PANE || null, tsp: Boolean(session) });
      socket.end();
      return;
    }
    if (req.cmd === 'close') {
      writeLine(socket, { ok: true });
      socket.end();
      void shutdown(true);
      return;
    }
    if (req.cmd === 'render' && req.view !== undefined) {
      try {
        const view = normalizeView(req.view, req.title);
        if (surface && !surface.closed) {
          surface.render(view);
          writeLine(socket, { ok: true, tsp: true, paneId: process.env.TERN_PANE || process.env.TERN_WINDOW_PANE || null });
        } else {
          writeLine(socket, { ok: true, tsp: false, plain: plain(view) });
        }
      } catch (err) {
        let fallbackText = '';
        try { fallbackText = plain(normalizeView(req.view, req.title)); } catch { /* ignore */ }
        writeLine(socket, { ok: false, error: err instanceof Error ? err.message : String(err), plain: fallbackText });
      }
      socket.end();
    }
  };

  server = net.createServer((socket) => {
    let buf = '';
    socket.setEncoding('utf8');
    socket.on('data', (chunk) => {
      buf += chunk;
      const idx = buf.indexOf('\n');
      if (idx >= 0) {
        const line = buf.slice(0, idx);
        buf = '';
        try {
          handle(JSON.parse(line) as Request, socket);
        } catch (err) {
          writeLine(socket, { ok: false, error: err instanceof Error ? err.message : String(err) });
          socket.end();
        }
      } else if (buf.length > 4 * 1024 * 1024) {
        socket.destroy();
      }
    });
    socket.on('error', () => { /* client went away */ });
  });

  try { unlinkSync(socketPath); } catch { /* none */ }
  server.listen(socketPath, () => {
    try { chmodSync(socketPath, 0o600); } catch { /* ignore */ }
    // Tern's pane title stays readable when not overridden by TSP surface title.
    process.title = 'codebuddy-canvas';
  });

  process.on('SIGINT', () => { void shutdown(true); });
  process.on('SIGTERM', () => { void shutdown(false); });
}

void main();
