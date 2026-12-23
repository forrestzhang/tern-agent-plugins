import test from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';

const { encodeOsc7501, summarizePrompt } = await import(join(process.env.TEST_LIB_DIR, 'register.mjs'));

function parseOsc(seq) {
  assert.ok(seq.startsWith('\x1b]7501;'), 'must start with OSC 7501');
  assert.ok(seq.endsWith('\x1b\\'), 'must end with ST');
  const body = seq.slice(7, -2);
  const pairs = Object.fromEntries(body.split(':').map((p) => {
    const idx = p.indexOf('=');
    return [p.slice(0, idx), p.slice(idx + 1)];
  }));
  const dec = (s) => (s ? Buffer.from(s, 'base64').toString('utf8') : undefined);
  return { pairs, title: dec(pairs.title), msg: dec(pairs.msg) };
}

test('OSC 7501 encodes working state with app=codebuddy and base64 msg', () => {
  const seq = encodeOsc7501({ state: 'working', app: 'codebuddy', msg: '修复登录问题' });
  const { pairs, msg } = parseOsc(seq);
  assert.equal(pairs.state, 'working');
  assert.equal(pairs.app, 'codebuddy');
  assert.equal(msg, '修复登录问题');
});

test('OSC 7501 strips control characters from title and msg (Tern rejects control chars)', () => {
  const seq = encodeOsc7501({ state: 'blocked', kind: 'permission', title: 'Allow?\nline2\tcol', msg: 'Run\r\nrm -rf \u001b[31m' });
  const { pairs, title, msg } = parseOsc(seq);
  assert.equal(pairs.kind, 'permission');
  assert.ok(!/[\u0000-\u001f\u007f-\u009f]/.test(title), 'title has no control chars');
  assert.ok(!/[\u0000-\u001f\u007f-\u009f]/.test(msg), 'msg has no control chars');
  assert.equal(msg, 'Run rm -rf [31m');
});

test('OSC 7501 truncates oversized titles under 256-byte encoded cap', () => {
  const seq = encodeOsc7501({ state: 'done', title: '很'.repeat(500), msg: 'x'.repeat(4000) });
  const { pairs } = parseOsc(seq);
  assert.ok(pairs.title.length < 256, `title base64 length ${pairs.title.length} must be < 256`);
  assert.ok(pairs.msg.length <= 2732, 'msg stays within protocol limit');
});

test('OSC 7501 clear omits msg and progress, ignores invalid id', () => {
  const seq = encodeOsc7501({ state: 'clear', id: 'bad id!', progress: 50, msg: 'bye' });
  const { pairs } = parseOsc(seq);
  assert.equal(pairs.state, 'clear');
  assert.equal(pairs.id, undefined);
  assert.equal(pairs.progress, undefined);
  assert.equal(pairs.msg, undefined);
});

test('summarizePrompt takes first non-empty line and truncates', () => {
  assert.equal(summarizePrompt('\n\n  Fix parser tests  \nsecond'), 'Fix parser tests');
  assert.equal(summarizePrompt(''), 'Working');
});

test('OSC 7501 id accepts up to 8 hierarchy segments and drops deeper ids per protocol limit', () => {
  const okId = 'root/one/two/three/four/five/six/deep8';
  assert.equal(parseOsc(encodeOsc7501({ state: 'working', id: okId })).pairs.id, okId);

  const deepId = 'root/one/two/three/four/five/six/deep7/deep9';
  assert.equal(parseOsc(encodeOsc7501({ state: 'working', id: deepId })).pairs.id, undefined, '9-segment id exceeds 8-level protocol cap and must be omitted');

  const longSegment = `${'a'.repeat(33)}/child`;
  assert.equal(parseOsc(encodeOsc7501({ state: 'idle', id: longSegment })).pairs.id, undefined, 'segment >32 chars must be omitted');

  const over128 = `${'a'.repeat(30)}/${'b'.repeat(30)}/${'c'.repeat(30)}/${'d'.repeat(30)}/${'e'.repeat(20)}`;
  assert.ok(over128.length > 128);
  assert.equal(parseOsc(encodeOsc7501({ state: 'idle', id: over128 })).pairs.id, undefined, 'id >128 bytes must be omitted');

  const exact128 = `${'a'.repeat(31)}/${'b'.repeat(31)}/${'c'.repeat(31)}/${'d'.repeat(32)}`;
  assert.equal(exact128.length, 128);
  assert.equal(parseOsc(encodeOsc7501({ state: 'idle', id: exact128 })).pairs.id, exact128, 'boundary 128-byte 4-segment id is valid');
});
