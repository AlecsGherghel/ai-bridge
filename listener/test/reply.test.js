import assert from 'node:assert/strict';
import { test } from 'node:test';
import { REPLY_LIMIT } from '../src/config.js';
import { cutReply } from '../src/reply.js';

test('short text is unchanged', () => {
  assert.equal(cutReply('hello'), 'hello');
  const exact = 'x'.repeat(REPLY_LIMIT);
  assert.equal(cutReply(exact), exact);
});

test('long text is cut with the marker', () => {
  const cut = cutReply('y'.repeat(REPLY_LIMIT + 50));
  assert.equal(cut, `${'y'.repeat(REPLY_LIMIT)}\n[reply cut]`);
});
