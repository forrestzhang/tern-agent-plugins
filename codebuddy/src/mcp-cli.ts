import { execFile } from 'node:child_process';
import { findTern } from './cli-locator';

export interface TernRunResult {
  ok: boolean;
  code: number;
  signal: string | null;
  timedOut: boolean;
  stdout: string;
  stderr: string;
}

export function runTern(args: string[], opts: { timeoutMs?: number; env?: Record<string, string | undefined> } = {}): Promise<TernRunResult> {
  const tern = findTern();
  const timeoutMs = opts.timeoutMs ?? 20000;
  const { promise, resolve } = Promise.withResolvers<TernRunResult>();
  execFile(tern.binPath, args, {
    timeout: timeoutMs,
    maxBuffer: 16 * 1024 * 1024,
    encoding: 'utf8',
    env: { ...process.env, ...opts.env },
  }, (err, stdout, stderr) => {
    const errAny = err as (Error & { code?: number | string; signal?: string; killed?: boolean }) | null;
    const code = errAny ? (typeof errAny.code === 'number' ? errAny.code : 1) : 0;
    const signal = errAny?.signal ?? null;
    const timedOut = Boolean(errAny && (errAny.killed || code === 124 || errAny.signal === 'SIGTERM'));
    resolve({
      ok: !err,
      code,
      signal,
      timedOut,
      stdout: typeof stdout === 'string' ? stdout : String(stdout ?? ''),
      stderr: typeof stderr === 'string' ? stderr : String(stderr ?? ''),
    });
  });
  return promise;
}

export function textResult(text: string, isError = false): { content: [{ type: 'text'; text: string }]; isError?: boolean } {
  return { content: [{ type: 'text', text }], ...(isError ? { isError: true } : {}) };
}

export function jsonResult(value: unknown, isError = false): { content: [{ type: 'text'; text: string }]; isError?: boolean } {
  return textResult(typeof value === 'string' ? value : JSON.stringify(value, null, 2), isError);
}

export function tryParseJson(text: string): unknown | undefined {
  const trimmed = text.trim();
  if (!trimmed) return undefined;
  try {
    return JSON.parse(trimmed);
  } catch {
    return undefined;
  }
}
