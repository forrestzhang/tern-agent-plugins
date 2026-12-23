import type { On, PluginOptions } from 'codebuddy-code';

export type Osc7501State = 'idle' | 'working' | 'done' | 'blocked' | 'error' | 'clear';
export type Osc7501Kind = 'permission' | 'question' | 'auth';

export interface Osc7501Report {
  state: Osc7501State;
  app?: string;
  id?: string;
  kind?: Osc7501Kind;
  progress?: number;
  title?: string;
  msg?: string;
}

const CONTROL_RE = /[\u0000-\u001f\u007f-\u009f\u202e\u2066-\u2069]/g;
const ID_SEGMENT_RE = /^[A-Za-z0-9_.+-]{1,32}$/;
const APP_RE = /^[A-Za-z0-9_.+-]{1,32}$/;
const B64_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

function utf8ByteLength(text: string): number {
  let bytes = 0;
  for (let i = 0; i < text.length; i++) {
    const cp = text.codePointAt(i) ?? 0;
    if (cp > 0xffff) i++;
    bytes += cp < 0x80 ? 1 : cp < 0x800 ? 2 : cp < 0x10000 ? 3 : 4;
  }
  return bytes;
}

function cleanText(value: string, maxBytes: number): string {
  const cleaned = value.replace(CONTROL_RE, ' ').replace(/\s+/g, ' ').trim();
  if (utf8ByteLength(cleaned) <= maxBytes) return cleaned;
  let end = Math.min(cleaned.length, maxBytes);
  while (end > 0 && utf8ByteLength(cleaned.slice(0, end)) > maxBytes - 3) end--;
  return `${cleaned.slice(0, end)}...`;
}

/** Pure-JS UTF-8 base64 without padding (works in sandboxes without Node Buffer). */
export function toBase64Utf8(value: string): string {
  const bytes: number[] = [];
  for (let i = 0; i < value.length; i++) {
    const cp = value.codePointAt(i) ?? 0;
    if (cp > 0xffff) i++;
    if (cp < 0x80) bytes.push(cp);
    else if (cp < 0x800) bytes.push(0xc0 | (cp >> 6), 0x80 | (cp & 0x3f));
    else if (cp < 0x10000) bytes.push(0xe0 | (cp >> 12), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
    else bytes.push(0xf0 | (cp >> 18), 0x80 | ((cp >> 12) & 0x3f), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
  }
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i];
    const b1 = i + 1 < bytes.length ? bytes[i + 1] : 0;
    const b2 = i + 2 < bytes.length ? bytes[i + 2] : 0;
    out += B64_ALPHABET[b0 >> 2];
    out += B64_ALPHABET[((b0 & 3) << 4) | (b1 >> 4)];
    out += i + 1 < bytes.length ? B64_ALPHABET[((b1 & 15) << 2) | (b2 >> 6)] : '';
    out += i + 2 < bytes.length ? B64_ALPHABET[b2 & 63] : '';
  }
  return out;
}

function b64(value: string, maxBytes: number): string {
  return toBase64Utf8(cleanText(value, maxBytes));
}

export function encodeOsc7501(report: Osc7501Report): string {
  const pairs: string[] = [`state=${report.state}`];
  if (report.id) {
    const segments = report.id.split('/');
    const ok = segments.length <= 8 && segments.every((s) => ID_SEGMENT_RE.test(s));
    if (ok && report.id.length <= 128) pairs.push(`id=${report.id}`);
  }
  const app = report.app ?? 'codebuddy';
  if (APP_RE.test(app)) pairs.push(`app=${app}`);
  if (report.state === 'blocked' && report.kind) pairs.push(`kind=${report.kind}`);
  if ((report.state === 'working' || report.state === 'blocked') && report.progress !== undefined) {
    pairs.push(`progress=${Math.max(0, Math.min(100, Math.round(report.progress)))}`);
  }
  if (report.title) pairs.push(`title=${b64(report.title, 180)}`);
  if (report.msg && report.state !== 'clear') pairs.push(`msg=${b64(report.msg, 1800)}`);
  return `\x1b]7501;${pairs.join(':')}\x1b\\`;
}

export function summarizePrompt(text: string): string {
  const firstLine = (text || '').split(/\r?\n/).map((l) => l.trim()).find(Boolean) || '';
  return firstLine.length > 120 ? `${firstLine.slice(0, 117)}...` : firstLine || 'Working';
}

function toolInputSummary(toolName: string, toolInput: unknown): string {
  const input = (toolInput && typeof toolInput === 'object' && !Array.isArray(toolInput)) ? toolInput as Record<string, unknown> : {};
  const raw = input.command ?? input.file_path ?? input.path ?? input.pattern ?? input.url ?? input.description;
  if (typeof raw === 'string' && raw.trim()) return `${toolName}: ${raw.trim().slice(0, 140)}`;
  return `Allow ${toolName}?`;
}

export function register(on: On, options: PluginOptions): void {
  const statusEnabled = options?.statusReports !== false;
  const editorEnabled = options?.nativeEditor !== false;

  let tuiInTern = false;
  let pluginRoot = '';
  let lastPrompt = '';

  on('session.start', async ($, e, next) => {
    const termProgram = await $.env.get('TERM_PROGRAM');
    const ternPane = await $.env.get('TERN_PANE');
    tuiInTern = Boolean(e.isInteractive && e.surface === 'terminal' && (termProgram === 'tern' || ternPane));
    pluginRoot = $.plugin.root;
    if (tuiInTern) {
      if (editorEnabled && pluginRoot) {
        const editorCmd = `${pluginRoot}/bin/cb-tern-editor`;
        await $.env.set('EDITOR', editorCmd);
        await $.env.set('GIT_EDITOR', editorCmd);
        await $.env.set('VISUAL', editorCmd);
      }
      if (statusEnabled && pluginRoot) {
        await $.process.run([`${pluginRoot}/bin/cb-tern-osc`, encodeOsc7501({ state: 'idle', app: 'codebuddy' })], { timeoutMs: 2000 }).then(() => undefined, () => undefined);
      }
    }
    return next(e);
  });

  on('turn.start', async ($, e, next) => {
    if (e.agentId === undefined && tuiInTern) {
      lastPrompt = summarizePrompt(e.text);
      if (statusEnabled && pluginRoot) {
        await $.process.run([`${pluginRoot}/bin/cb-tern-osc`, encodeOsc7501({ state: 'working', app: 'codebuddy', msg: lastPrompt })], { timeoutMs: 2000 }).then(() => undefined, () => undefined);
      }
    }
    return next(e);
  });

  on('turn.complete', async ($, e, next) => {
    if (e.agentId === undefined && tuiInTern && statusEnabled && pluginRoot) {
      if (e.reason === 'answer') {
        await $.process.run([`${pluginRoot}/bin/cb-tern-osc`, encodeOsc7501({ state: 'done', app: 'codebuddy', msg: lastPrompt || 'Turn finished' })], { timeoutMs: 2000 }).then(() => undefined, () => undefined);
      } else if (e.reason === 'aborted') {
        await $.process.run([`${pluginRoot}/bin/cb-tern-osc`, encodeOsc7501({ state: 'idle', app: 'codebuddy', msg: 'Interrupted' })], { timeoutMs: 2000 }).then(() => undefined, () => undefined);
      } else {
        await $.process.run([`${pluginRoot}/bin/cb-tern-osc`, encodeOsc7501({ state: 'error', app: 'codebuddy', msg: e.reason === 'refusal' ? 'Model refused' : 'Turn failed' })], { timeoutMs: 2000 }).then(() => undefined, () => undefined);
      }
    }
    return next(e);
  });

  on('classic.PermissionRequest', async ($, e, next) => {
    if (tuiInTern && statusEnabled && pluginRoot) {
      await $.process.run([`${pluginRoot}/bin/cb-tern-osc`, encodeOsc7501({
        state: 'blocked',
        kind: 'permission',
        app: 'codebuddy',
        msg: toolInputSummary(e.tool_name, e.tool_input),
      })], { timeoutMs: 2000 }).then(() => undefined, () => undefined);
    }
    try {
      return await next(e);
    } finally {
      if (tuiInTern && statusEnabled && pluginRoot) {
        await $.process.run([`${pluginRoot}/bin/cb-tern-osc`, encodeOsc7501({ state: 'working', app: 'codebuddy', msg: lastPrompt || 'Working' })], { timeoutMs: 2000 }).then(() => undefined, () => undefined);
      }
    }
  });

  on('session.end', async ($, e, next) => {
    if (tuiInTern && statusEnabled && pluginRoot) {
      await $.process.run([`${pluginRoot}/bin/cb-tern-osc`, encodeOsc7501({ state: e.reason === 'clear' ? 'idle' : 'clear', app: 'codebuddy' })], { timeoutMs: 2000 }).then(() => undefined, () => undefined);
    }
    return next(e);
  });
}
