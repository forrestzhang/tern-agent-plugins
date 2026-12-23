import test from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';

const { toUnifiedDiff, normalizeNodeProps, normalizeView } = await import(join(process.env.TEST_LIB_DIR, 'tsp-view.mjs'));
const { plain } = await import(join(process.env.TEST_LIB_DIR, 'tern-plain.mjs'));

test('toUnifiedDiff produces valid unified diff lines', () => {
  const d = toUnifiedDiff('a\nb\nc\n', 'a\nB\nc\n', 'src/x.ts');
  assert.ok(d.includes('--- a/src/x.ts'));
  assert.ok(d.includes('-b'));
  assert.ok(d.includes('+B'));
});

test('normalizeNodeProps converts table and diff shorthands to canonical TSP props', () => {
  const t = normalizeNodeProps('table', {
    columns: [{ label: 'Name', grow: true }, { label: 'N', align: 'end' }],
    rows: [{ id: 'r1', cells: ['alpha', 3] }],
  });
  assert.equal(t.cols.length, 2);
  assert.equal(t.cols[0].id, 'c0');
  assert.equal(t.cols[0].head, 'Name');
  assert.deepEqual(t.rows[0].cells, { c0: 'alpha', c1: 3 });

  const d = normalizeNodeProps('diff', { path: 'a.ts', oldText: 'x\n', newText: 'y\n' });
  assert.equal(typeof d.text, 'string');
  assert.equal(d.oldText, undefined);

  const md = normalizeNodeProps('md', { content: 'hello' });
  assert.equal(md.text, 'hello');
});

test('normalizeView produces renderable nodes with plain-text fallback', () => {
  const view = normalizeView('All **42** tests pass.');
  const text = plain(view);
  assert.ok(text.includes('All'), `plain output contains text: ${text}`);
  assert.ok(text.includes('**42** tests pass.'));
});
