import assert from 'node:assert/strict';
import { test } from 'node:test';
import { footerText, isWorkingLine, replyBlocks, workingBlocks, workingText } from '../src/blocks.js';

test('replyBlocks gives a markdown block and a context footer', () => {
  assert.deepEqual(replyBlocks('**hi**', 'a · 1 s'), [
    { type: 'markdown', text: '**hi**' },
    { type: 'context', elements: [{ type: 'mrkdwn', text: 'a · 1 s' }] },
  ]);
});

test('replyBlocks with an empty footer gives the markdown block only', () => {
  assert.deepEqual(replyBlocks('hi', ''), [{ type: 'markdown', text: 'hi' }]);
});

test('footerText joins all parts', () => {
  const usage = { input: 400, cached: 12000, output: 100 };
  assert.equal(
    footerText({ project: 'ai-bridge', seconds: 42, usage, resumed: true }),
    'ai-bridge · 42 s · 12,500 tokens · resumed session',
  );
});

test('footerText leaves out tokens when usage is null', () => {
  assert.equal(footerText({ project: 'p', seconds: 3, usage: null, resumed: true }), 'p · 3 s · resumed session');
});

test('footerText leaves out the session part for a new session', () => {
  const usage = { input: 1, cached: 2, output: 3 };
  assert.equal(footerText({ project: 'p', seconds: 3, usage, resumed: false }), 'p · 3 s · 6 tokens');
});

test('workingBlocks gives one context block', () => {
  assert.deepEqual(workingBlocks('codex'), [
    { type: 'context', elements: [{ type: 'mrkdwn', text: '_codex is working…_' }] },
  ]);
});

test('isWorkingLine is true for a bot message with the working text', () => {
  assert.equal(isWorkingLine({ bot_id: 'B1', text: workingText('codex') }), true);
  assert.equal(isWorkingLine({ bot_id: 'B1', text: `_${workingText('codex')}_` }), true);
});

test('isWorkingLine is false for an owner message with the same words', () => {
  assert.equal(isWorkingLine({ user: 'U1', text: workingText('codex') }), false);
});

test('isWorkingLine is false for other bot text', () => {
  assert.equal(isWorkingLine({ bot_id: 'B1', text: 'codex is working… on it' }), false);
  assert.equal(isWorkingLine({ bot_id: 'B1' }), false);
});
