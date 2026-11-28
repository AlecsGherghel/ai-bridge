import assert from 'node:assert/strict';
import { test } from 'node:test';
import { REPLY_LIMIT } from '../src/config.js';
import { cutReply, toMrkdwn } from '../src/reply.js';

test('short text is unchanged', () => {
  assert.equal(cutReply('hello'), 'hello');
  const exact = 'x'.repeat(REPLY_LIMIT);
  assert.equal(cutReply(exact), exact);
});

test('long text is cut with the marker', () => {
  const cut = cutReply('y'.repeat(REPLY_LIMIT + 50));
  assert.equal(cut, `${'y'.repeat(REPLY_LIMIT)}\n[reply cut]`);
});

test('toMrkdwn converts bold, headings and links, and keeps mentions', () => {
  assert.equal(toMrkdwn('**Open PRs:**\n- #281'), '*Open PRs:*\n- #281');
  assert.equal(toMrkdwn('## Risk\ntext'), '*Risk*\ntext');
  assert.equal(toMrkdwn('## **Risk**'), '*Risk*');
  assert.equal(toMrkdwn('### **Summary:** text'), '*Summary: text*');
  assert.equal(toMrkdwn('see [the run](https://x.test/1) <@UCODEX>'), 'see <https://x.test/1|the run> <@UCODEX>');
});

test('toMrkdwn leaves code spans and code blocks unchanged', () => {
  assert.equal(toMrkdwn('`**a**` and **b**'), '`**a**` and *b*');
  assert.equal(toMrkdwn('```\n# not a heading\n**x**\n```\n# Heading'), '```\n# not a heading\n**x**\n```\n*Heading*');
});
