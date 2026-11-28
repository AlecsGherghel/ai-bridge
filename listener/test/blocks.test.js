import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFile, readdir } from 'node:fs/promises';
import {
  errorMessage, footerText, isWorkingLine, noticeMessage, replyBlocks, replyMessage, usageMessage, workingBlocks,
  workingMessage, workingText,
} from '../src/blocks.js';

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

test('replyMessage keeps mrkdwn text, a markdown block and a footer', () => {
  assert.deepEqual(replyMessage({ markdown: '**hi**', footer: 'p · 1 s' }), {
    text: '*hi*',
    blocks: [
      { type: 'markdown', text: '**hi**' },
      { type: 'context', elements: [{ type: 'mrkdwn', text: 'p · 1 s' }] },
    ],
  });
});

test('replyMessage cuts a long reply in text and in the block', () => {
  const message = replyMessage({ markdown: 'x'.repeat(100000), footer: '' });
  assert.match(message.text, /\[reply cut\]$/);
  assert.match(message.blocks[0].text, /\[reply cut\]$/);
  assert.equal(message.blocks.length, 1);
});

test('noticeMessage gives one mrkdwn section', () => {
  assert.deepEqual(noticeMessage('Which project?'), {
    text: 'Which project?',
    blocks: [{ type: 'section', text: { type: 'mrkdwn', text: 'Which project?' } }],
  });
});

test('errorMessage names the severity in words', () => {
  assert.deepEqual(errorMessage('timeout'), {
    text: 'Run failed: timeout',
    blocks: [{ type: 'section', text: { type: 'mrkdwn', text: '*Run failed*\ntimeout' } }],
  });
});

test('workingMessage is a working line that isWorkingLine accepts', () => {
  const message = workingMessage('codex');
  assert.equal(message.text, 'codex is working…');
  assert.deepEqual(message.blocks, workingBlocks('codex'));
  assert.equal(isWorkingLine({ bot_id: 'B1', text: message.text }), true);
});

test('usageMessage gives the summary text, a table and a USD note', () => {
  const byBot = {
    grok: { calls: 1, input: 5, cached: 0, output: 2, costUsd: 0, seconds: 3 },
    claude: { calls: 2, input: 1500, cached: 10, output: 20, costUsd: 0.5, seconds: 40 },
  };
  const message = usageMessage(byBot, '2026-11-29');
  assert.match(message.text, /^Token use on 2026-11-29\n```/);
  assert.equal(message.blocks.length, 2);
  assert.equal(message.blocks[0].type, 'markdown');
  assert.deepEqual(message.blocks[0].text.split('\n').slice(2), [
    '| bot | calls | input | cached | output | est. USD | seconds |',
    '| --- | --- | --- | --- | --- | --- | --- |',
    '| claude | 2 | 1,500 | 10 | 20 | 0.50 | 40 |',
    '| grok | 1 | 5 | 0 | 2 | - | 3 |',
  ]);
  assert.equal(message.blocks[1].type, 'context');
});

test('usageMessage with no calls is a notice', () => {
  assert.deepEqual(usageMessage({}, '2026-11-29'), noticeMessage('No bot calls on 2026-11-29.'));
});

test('chat.postMessage occurs once in app.js and nowhere else in src', async () => {
  const dir = new URL('../src/', import.meta.url);
  const count = async (name) => ((await readFile(new URL(name, dir), 'utf8')).match(/chat\.postMessage/g) ?? []).length;
  const files = (await readdir(dir)).filter((name) => name.endsWith('.js'));
  const counts = Object.fromEntries(await Promise.all(files.map(async (name) => [name, await count(name)])));
  assert.equal(counts['app.js'], 1);
  assert.deepEqual(Object.keys(counts).filter((name) => name !== 'app.js' && counts[name]), []);
});
