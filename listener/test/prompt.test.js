import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildPrompt, buildSummaryPrompt } from '../src/prompt.js';

const bots = { claude: 'UCLAUDE', codex: 'UCODEX', grok: 'UGROK' };
const messages = [
  { user: 'UHUMAN', text: 'hi <@UCODEX>' },
  { user: 'UCODEX', bot_id: 'B2', text: 'hello' },
];

test('buildPrompt keeps the order and labels authors', () => {
  const prompt = buildPrompt({ bot: 'codex', bots, project: { name: 'p', root: '/r' }, messages, access: 'read-only' });
  const order = ['You are codex', '/r', 'Do not change files.', '<@UCLAUDE>', 'Mention another assistant only',
    'Reply with the message text only, in standard Markdown.', 'owner: hi @codex', 'codex: hello'];
  const positions = order.map((part) => prompt.indexOf(part));
  assert.ok(positions.every((p) => p >= 0), `missing part in:\n${prompt}`);
  assert.deepEqual(positions, [...positions].sort((a, b) => a - b));
  assert.ok(!prompt.includes('- codex: <@UCODEX>'));
  assert.match(prompt, /`@codex` is you/);
  assert.match(prompt, /Never write your own tag/);
  assert.match(prompt, /Do not start the reply with an `ASK:` line/);
  assert.match(prompt, /Put the answer in the first line\./);
  assert.match(prompt, /Use one table at most/);
  assert.match(prompt, /Do not use HTML, images or Slack `\*bold\*` syntax\./);
});

test('full access drops the read-only line', () => {
  const prompt = buildPrompt({ bot: 'claude', bots, project: { name: 'p', root: '/r' }, messages, access: 'full' });
  assert.ok(!prompt.includes('Do not change files.'));
});

test('a resumed prompt holds the access line, one header and the new messages only', () => {
  const prompt = buildPrompt({ bot: 'codex', bots, project: { name: 'p', root: '/r' }, messages, access: 'read-only',
    resumed: true });
  assert.ok(!prompt.includes('Put the answer in the first line.'));
  assert.equal(prompt, [
    'Access: read-only. Do not change files.',
    'New messages in the thread since your last reply:',
    'owner: hi @codex',
    'codex: hello',
  ].join('\n'));
});

test('buildSummaryPrompt asks for the three sections', () => {
  const prompt = buildSummaryPrompt(messages, bots);
  assert.match(prompt, /Topic, Decisions, Open points/);
  assert.match(prompt, /codex: hello/);
  assert.match(prompt, /Do not start the reply with an `ASK:` line/);
});
