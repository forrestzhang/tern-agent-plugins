import type { On } from 'codebuddy-code';
import { describe, expect, mock, test, tier } from 'codebuddy-code/testing';

tier('user');

function decodeMsgFromOsc(seq: string): string {
  const m = /:msg=([A-Za-z0-9+/=]+)/.exec(seq);
  if (!m) return '';
  // base64 padding omitted by encoder
  const b64 = m[1] + '='.repeat((4 - (m[1].length % 4)) % 4);
  const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

function setupOscCapture(on: On): string[] {
  const oscs: string[] = [];
  on('process.run', (_$, e: { argv: readonly string[] }) => {
    const arg = e.argv[1] ?? '';
    if (arg.startsWith('\x1b]7501;')) oscs.push(arg);
    return { value: { exitCode: 0, stdout: '', stderr: '' } };
  });
  return oscs;
}

function setupBottom(on: On): void {
  on('session.start', (_$, e: { cwd: string }) => ({ cwd: e.cwd }));
  on('turn.start', (_$, e: { turnId: string }) => ({ turnId: e.turnId }));
  on('turn.complete', (_$, e: { answer?: string }) => ({ text: e.answer ?? '' }));
  on('session.end', (_$, e: { sessionId: string }) => ({ sessionId: e.sessionId }));
  on('classic.PermissionRequest', () => ({}));
}

function turnCompleteInput(turnId: string, reason: 'answer' | 'aborted' | 'error', text: string) {
  return { turnId, reason, answer: text, durationMs: 12, isAborted: reason === 'aborted' };
}

describe('codebuddy-tern Mod', () => {
  test('leaves environment untouched outside Tern and never emits OSC 7501', async ($, on) => {
    setupBottom(on);
    mock.env(on, { TERM_PROGRAM: 'xterm-256color' });
    const sets: string[] = [];
    on('env.set', (_$, e: { name: string }) => { sets.push(e.name); return { value: {} }; });
    const oscs = setupOscCapture(on);

    await $.session.start({ cwd: '/tmp', surface: 'terminal', isInteractive: true });
    await $.turn.start({ text: 'hello', turnId: 't1' });
    const done = await $.turn.complete(turnCompleteInput('t1', 'answer', 'hi'));
    expect(sets).toEqual([]);
    expect(oscs).toEqual([]);
    expect(done.text).toBe('hi');
  });

  test('emits native OSC 7501 lifecycle sequence and editor env inside Tern terminal UI', async ($, on) => {
    setupBottom(on);
    mock.env(on, { TERM_PROGRAM: 'tern', TERN_PANE: '4242' });
    const sets: Record<string, string | undefined> = {};
    on('env.set', (_$, e: { name: string; value?: string }) => { sets[e.name] = e.value; return { value: {} }; });
    const oscs = setupOscCapture(on);

    await $.session.start({ cwd: '/tmp', surface: 'terminal', isInteractive: true });
    expect(String(sets.EDITOR).endsWith('/bin/cb-tern-editor')).toBe(true);
    expect(String(sets.GIT_EDITOR).endsWith('/bin/cb-tern-editor')).toBe(true);
    expect(sets.VISUAL).toBe(sets.EDITOR);

    await $.turn.start({ text: 'Fix the parser\nwith tests', turnId: 't2' });
    await $.classic.PermissionRequest({ tool_name: 'Bash', tool_input: { command: 'npm test' } });
    await $.turn.complete(turnCompleteInput('t2', 'answer', 'Fixed'));

    const states = oscs.map((s) => /state=([a-z]+)/.exec(s)?.[1]);
    expect(states).toEqual(['idle', 'working', 'blocked', 'working', 'done']);
    const blockedSeq = oscs.find((s) => s.includes('state=blocked')) || '';
    expect(blockedSeq).toContain('kind=permission');
    expect(decodeMsgFromOsc(blockedSeq)).toContain('Bash: npm test');
    expect(oscs.every((s) => s.startsWith('\x1b]7501;') && s.endsWith('\x1b\\'))).toBe(true);
  });

  test('reports aborted turns as idle and error turns as error', async ($, on) => {
    setupBottom(on);
    mock.env(on, { TERM_PROGRAM: 'tern' });
    on('env.set', (_$, _e: { name: string }) => ({ value: {} }));
    const oscs = setupOscCapture(on);

    await $.session.start({ cwd: '/tmp', surface: 'terminal', isInteractive: true });
    await $.turn.start({ text: 'Run tests', turnId: 'a' });
    await $.turn.complete(turnCompleteInput('a', 'aborted', ''));
    await $.turn.start({ text: 'Run again', turnId: 'b' });
    await $.turn.complete(turnCompleteInput('b', 'error', ''));

    const states = oscs.map((s) => /state=([a-z]+)/.exec(s)?.[1]);
    expect(states).toEqual(['idle', 'working', 'idle', 'working', 'error']);
  });

  test('respects statusReports=false and nativeEditor=false options', { options: { statusReports: false, nativeEditor: false } }, async ($, on) => {
    setupBottom(on);
    mock.env(on, { TERM_PROGRAM: 'tern', TERN_PANE: '99' });
    const sets: string[] = [];
    on('env.set', (_$, e: { name: string }) => { sets.push(e.name); return { value: {} }; });
    const oscs = setupOscCapture(on);

    await $.session.start({ cwd: '/tmp', surface: 'terminal', isInteractive: true });
    await $.turn.start({ text: 'prompt', turnId: 't4' });
    const r = await $.turn.complete(turnCompleteInput('t4', 'error', 'ok'));
    expect(sets).toEqual([]);
    expect(oscs).toEqual([]);
    expect(r.text).toBe('ok');
  });

  test('auto-syncs Tern plugin.toml version from CodeBuddy session.version via sandbox fs APIs', async ($, on) => {
    setupBottom(on);
    mock.env(on, { TERM_PROGRAM: 'xterm-256color', TERN_CONFIG_DIR: '/mock-tern', TERN_EXE: '/mock-tern-bin' });
    const manifest = '/mock-tern/plugins/codebuddy/plugin.toml';
    const files: Record<string, string> = {
      [manifest]: 'schema = 1\nid = "codebuddy"\nname = "CodeBuddy"\nversion = "0.1.2"\n',
    };
    const runs: string[][] = [];
    on('session.version', () => ({ value: { version: '2.191.6', base: '2.191.6' } }));
    on('fs.exists', (_$, e: { path: string }) => ({ value: e.path in files || e.path === '/mock-tern-bin' }));
    on('fs.read', (_$, e: { path: string }) => {
      if (!(e.path in files)) throw new Error(`ENOENT: ${e.path}`);
      return { value: files[e.path] };
    });
    on('fs.write', (_$, e: { path: string; text: string }) => { files[e.path] = e.text; return { value: undefined }; });
    on('process.run', (_$, e: { argv: readonly string[] }) => {
      runs.push([...e.argv]);
      return { value: { exitCode: 0, stdout: '', stderr: '' } };
    });

    await $.session.start({ cwd: '/tmp', surface: 'terminal', isInteractive: true });
    expect(files[manifest].includes('version = "2.191.106"')).toBe(true);
    expect(runs.some((argv) => argv[0] === '/mock-tern-bin' && argv.slice(1).join(' ') === 'plugin reload codebuddy')).toBe(true);
  });
});
