import assert from 'node:assert/strict';
import { test } from 'node:test';
import { THREAD_LIMIT } from '../src/config.js';
import { buildRouterPrompt, fallbackBot, parseRoute } from '../src/router.js';

const bots = { claude: 'UCLAUDE', codex: 'UCODEX', grok: 'UGROK' };
const botsByUserId = { UCLAUDE: 'claude', UCODEX: 'codex', UGROK: 'grok' };

test('buildRouterPrompt lists each bot and the last messages of the thread', () => {
  const messages = Array.from({ length: THREAD_LIMIT + 5 }, (_, i) => ({ user: 'UHUMAN', text: `m${i}` }));
  messages.push({ user: 'UCODEX', bot_id: 'B2', text: 'fixed' });
  const prompt = buildRouterPrompt({ messages, bots });
  assert.match(prompt, /- claude: plans/);
  assert.match(prompt, /- codex: focused code changes/);
  assert.match(prompt, /- grok: current events/);
  assert.match(prompt, /or `none`/);
  assert.match(prompt, /Do not start the reply with an `ASK:` line/);
  assert.match(prompt, /codex: fixed$/);
  assert.ok(!prompt.includes('owner: m5\n'), 'messages before the last THREAD_LIMIT are cut');
  assert.ok(prompt.includes('owner: m6\n'));
});

test('parseRoute returns the valid names in order without duplicates', () => {
  assert.deepEqual(parseRoute('codex'), ['codex']);
  assert.deepEqual(parseRoute(' Grok, claude, grok\n'), ['grok', 'claude']);
  assert.deepEqual(parseRoute('`codex`.'), ['codex']);
});

test('parseRoute gives [] for none and null for no valid name', () => {
  assert.deepEqual(parseRoute('none'), []);
  assert.deepEqual(parseRoute(' None.'), []);
  assert.equal(parseRoute('gemini'), null);
  assert.equal(parseRoute(''), null);
  assert.equal(parseRoute(undefined), null);
});

test('parseRoute ignores a first ASK line', () => {
  assert.deepEqual(parseRoute('ASK: none\n\ncodex'), ['codex']);
  assert.equal(parseRoute('ASK: none\n\ngemini'), null);
  assert.deepEqual(parseRoute('ask: claude\nnone'), []);
});

test('fallbackBot picks the bot that replied last, else claude', () => {
  const thread = [
    { user: 'UHUMAN', text: 'hi' },
    { user: 'UGROK', bot_id: 'B3', text: 'yo' },
    { user: 'UCODEX', bot_id: 'B2', text: 'done' },
    { user: 'UHUMAN', text: 'thanks' },
  ];
  assert.equal(fallbackBot(thread, botsByUserId), 'codex');
  assert.equal(fallbackBot([{ user: 'UHUMAN', text: 'hi' }], botsByUserId), 'claude');
  assert.equal(fallbackBot([], botsByUserId), 'claude');
});
