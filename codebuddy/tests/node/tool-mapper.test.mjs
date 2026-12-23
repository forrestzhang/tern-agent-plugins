import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const { cleanBashOutput, planEntriesFromTodos, ToolPresenter } = await import(join(process.env.TEST_LIB_DIR, 'tool-mapper.mjs'));

test('cleanBashOutput unwraps CodeBuddy Stdout/Stderr/Exit Code envelope', () => {
  const r = cleanBashOutput('Stdout: hello world\n\nStderr: (empty)\nExit Code: 0\nSignal: (none)');
  assert.equal(r.output, 'hello world');
  assert.equal(r.exitCode, 0);

  const fail = cleanBashOutput('Stdout: partial\n\nStderr: bad thing\nExit Code: 2\nSignal: (none)');
  assert.equal(fail.output, 'partial\nbad thing');
  assert.equal(fail.exitCode, 2);

  const passthrough = cleanBashOutput('Tool execution timed out after 30s');
  assert.equal(passthrough.output, 'Tool execution timed out after 30s');
});

test('planEntriesFromTodos maps statuses and activeForm', () => {
  const entries = planEntriesFromTodos([
    { content: 'Write tests', activeForm: 'Writing tests', status: 'in_progress' },
    { content: 'Ship', status: 'pending' },
  ]);
  assert.deepEqual(entries, [
    { content: 'Writing tests', status: 'in_progress', priority: 'medium' },
    { content: 'Ship', status: 'pending', priority: 'medium' },
  ]);
});

test('Edit tool call builds native ACP diff with locations and preserves diff on result', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'cb-tm-test-'));
  try {
    const file = join(dir, 'sample.ts');
    writeFileSync(file, 'const a = 1;\nconst b = 2;\nexport { a, b };\n');
    const tp = new ToolPresenter({ cwd: dir, terminalOutput: true });
    const built = await tp.buildToolCall('tu1', 'Edit', { file_path: file, old_string: 'const b = 2;', new_string: 'const b = 42;' });
    assert.equal(built.kind, 'tool');
    assert.equal(built.toolKind, 'edit');
    assert.equal(built.title, 'sample.ts');
    const diff = built.content.find((c) => c.type === 'diff');
    assert.ok(diff, 'has diff content block');
    assert.equal(diff.oldText, 'const a = 1;\nconst b = 2;\nexport { a, b };\n');
    assert.equal(diff.newText, 'const a = 1;\nconst b = 42;\nexport { a, b };\n');
    assert.equal(built.locations[0].path, file);
    assert.equal(built.locations[0].line, 2);

    const updates = tp.buildResult('tu1', [{ type: 'text', text: 'Edited sample.ts' }], false);
    assert.equal(updates.length, 1);
    assert.equal(updates[0].status, 'completed');
    assert.equal(updates[0].content, undefined, 'omits content so native diff card stays mounted');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('Write and MultiEdit compute diffs, Bash emits terminal output and exit metadata', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'cb-tm-test2-'));
  try {
    const tp = new ToolPresenter({ cwd: dir, terminalOutput: true });
    const w = await tp.buildToolCall('w1', 'Write', { file_path: join(dir, 'new.txt'), content: 'fresh\n' });
    assert.equal(w.content[0].type, 'diff');
    assert.equal(w.content[0].oldText, null);
    assert.equal(w.content[0].newText, 'fresh\n');

    writeFileSync(join(dir, 'multi.txt'), 'one\ntwo\nthree\n');
    const m = await tp.buildToolCall('m1', 'MultiEdit', {
      file_path: join(dir, 'multi.txt'),
      edits: [
        { old_string: 'one', new_string: '1' },
        { old_string: 'three', new_string: '3' },
      ],
    });
    assert.equal(m.content[0].newText, '1\ntwo\n3\n');

    await tp.buildToolCall('b1', 'Bash', { command: 'printf hello', description: 'Print hello' });
    const out = tp.buildResult('b1', [{ type: 'text', text: 'Stdout: hello\n\nStderr: (empty)\nExit Code: 0\nSignal: (none)' }], false);
    assert.equal(out.length, 2);
    assert.equal(out[0]._meta.terminal_output.data, 'hello');
    assert.equal(out[1].status, 'completed');
    assert.equal(out[1]._meta.terminal_exit.exit_code, 0);

    // TodoWrite returns plan instead of raw tool card
    const plan = await tp.buildToolCall('p1', 'TodoWrite', { todos: [{ content: 'Step 1', status: 'in_progress' }] });
    assert.equal(plan.kind, 'plan');
    assert.equal(plan.planEntries.length, 1);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
