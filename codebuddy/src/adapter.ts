import { AgentSideConnection, ndJsonStream } from '@agentclientprotocol/sdk';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { findCodebuddy } from './cli-locator';
import { CodebuddyAcpAgent, type CodebuddyAcpOptions } from './acp-agent';

function nodeStdinReadable(): ReadableStream<Uint8Array> {
  let onData: ((c: Buffer) => void) | undefined;
  let onEnd: (() => void) | undefined;
  let onErr: ((e: Error) => void) | undefined;
  const cleanup = (): void => {
    if (onData) process.stdin.off('data', onData);
    if (onEnd) process.stdin.off('end', onEnd);
    if (onErr) process.stdin.off('error', onErr);
  };
  return new ReadableStream<Uint8Array>({
    start(controller) {
      onData = (chunk: Buffer) => {
        controller.enqueue(new Uint8Array(chunk));
        if (controller.desiredSize !== null && controller.desiredSize < 0) {
          process.stdin.pause();
          queueMicrotask(() => process.stdin.resume());
        }
      };
      onEnd = () => { controller.close(); cleanup(); };
      onErr = (err) => { controller.error(err); cleanup(); };
      process.stdin.on('data', onData);
      process.stdin.on('end', onEnd);
      process.stdin.on('error', onErr);
      process.stdin.resume();
    },
    cancel() { cleanup(); },
  });
}

function nodeStdoutWritable(): WritableStream<Uint8Array> {
  return new WritableStream<Uint8Array>({
    write(chunk) {
      const { promise, resolve } = Promise.withResolvers<void>();
      process.stdout.write(chunk, () => resolve());
      return promise;
    },
  });
}

export interface RunningAdapter {
  connection: AgentSideConnection;
  agent: CodebuddyAcpAgent;
}

export function createAdapter(options: Partial<CodebuddyAcpOptions> = {}): RunningAdapter {
  console.log = console.error;
  console.info = console.error;
  console.warn = console.error;
  console.debug = console.error;

  const cli = options.cliLaunch ?? findCodebuddy();
  const siblingMcp = fileURLToPath(new URL('./mcp-server.mjs', import.meta.url));
  const ternMcpServerPath = options.ternMcpServerPath ?? (existsSync(siblingMcp) ? siblingMcp : undefined);
  const stream = ndJsonStream(nodeStdoutWritable(), nodeStdinReadable());
  let agent: CodebuddyAcpAgent | undefined;
  const connection = new AgentSideConnection((client) => {
    agent = new CodebuddyAcpAgent(client, { ...options, cliLaunch: cli, ...(ternMcpServerPath ? { ternMcpServerPath } : {}) });
    return agent;
  }, stream);
  if (!agent) {
    agent = new CodebuddyAcpAgent(connection, { ...options, cliLaunch: cli });
  }
  return { connection, agent };
}

const entry = process.argv[1] ?? '';
if (entry && /(?:adapter|codebuddy-acp)(?:\.mjs|\.ts|\.js)?$/.test(entry)) {
  const { agent } = createAdapter();
  const shutdown = (): void => {
    agent.dispose();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
  process.stdin.on('end', shutdown);
}
