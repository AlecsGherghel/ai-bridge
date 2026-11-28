import assert from 'node:assert/strict';
import { test } from 'node:test';
import { alreadyRead, routeMessage } from '../src/route.js';

const ctx = {
  channelId: 'C1',
  botUserIds: ['UCLAUDE', 'UCODEX', 'UGROK'],
  botsByUserId: { UCLAUDE: 'claude', UCODEX: 'codex', UGROK: 'grok' },
  userIdByBotId: { BCLAUDE: 'UCLAUDE', BCODEX: 'UCODEX', BGROK: 'UGROK' },
};
const human = (fields) => ({ channel: 'C1', user: 'UHUMAN', ts: '2.0', ...fields });

test('ignores another channel', () => {
  assert.equal(routeMessage(human({ channel: 'C2', text: '<@UCLAUDE> hi' }), ctx), null);
});

test('ignores an unhandled subtype', () => {
  assert.equal(routeMessage(human({ subtype: 'message_changed', text: '<@UCLAUDE> hi' }), ctx), null);
});

test('handles file_share, thread_broadcast and bot_message', () => {
  for (const subtype of ['file_share', 'thread_broadcast', 'bot_message']) {
    assert.deepEqual(routeMessage(human({ subtype, text: '<@UCODEX> look' }), ctx),
      { threadTs: '2.0', ts: '2.0', close: false, bots: ['codex'] });
  }
});

test('a top-level mention starts a thread at its own ts', () => {
  assert.deepEqual(routeMessage(human({ text: '<@UCLAUDE> and <@UGROK>' }), ctx),
    { threadTs: '2.0', ts: '2.0', close: false, bots: ['claude', 'grok'] });
});

test('an owner message with no bot mention goes to the router', () => {
  const orchestrate = (threadTs) => ({ threadTs, ts: '2.0', close: false, orchestrate: true, bots: [] });
  assert.deepEqual(routeMessage(human({ text: 'hello' }), ctx), orchestrate('2.0'));
  assert.deepEqual(routeMessage(human({ thread_ts: '1.0', text: 'and <@UOTHER>?' }), ctx), orchestrate('1.0'));
});

test('a bot message with no bot mention gives null', () => {
  const event = { channel: 'C1', user: 'UCLAUDE', bot_id: 'BCLAUDE', ts: '2.0', thread_ts: '1.0', text: 'done' };
  assert.equal(routeMessage(event, ctx), null);
  const self = { channel: 'C1', subtype: 'bot_message', bot_id: 'BCODEX', ts: '2.0', text: '<@UCODEX> me' };
  assert.equal(routeMessage(self, ctx), null);
});

test('a human close in a thread gives the close job', () => {
  assert.deepEqual(routeMessage(human({ thread_ts: '1.0', text: '  Close ' }), ctx),
    { threadTs: '1.0', ts: '2.0', close: true, bots: [] });
});

test('close outside a thread is not a close job', () => {
  assert.equal(routeMessage(human({ text: 'close' }), ctx), null);
});

test('close from a bot is not a close job', () => {
  const event = { channel: 'C1', user: 'UCLAUDE', bot_id: 'BCLAUDE', ts: '2.0', thread_ts: '1.0', text: 'close' };
  assert.equal(routeMessage(event, ctx), null);
});

test('a bot message without user does not trigger itself', () => {
  const event = { channel: 'C1', subtype: 'bot_message', bot_id: 'BCODEX', ts: '2.0', thread_ts: '1.0',
    text: '<@UCODEX> and <@UGROK>' };
  assert.deepEqual(routeMessage(event, ctx), { threadTs: '1.0', ts: '2.0', close: false, bots: ['grok'] });
});

test('a trigger that the last run of the bot already read needs no new run', () => {
  assert.equal(alreadyRead('1795904360.191379', '1795904360.191379'), true);
  assert.equal(alreadyRead('1795904321.488409', '1795904360.191379'), true);
  assert.equal(alreadyRead('1795904396.848779', '1795904360.191379'), false);
  assert.equal(alreadyRead('1795904321.488409', undefined), false);
});

test('a human usage message asks for the totals of the day', () => {
  assert.deepEqual(routeMessage(human({ text: ' Usage ' }), ctx),
    { threadTs: '2.0', ts: '2.0', close: false, usage: true, bots: [] });
});

test('usage from a bot is not a usage request', () => {
  const event = { channel: 'C1', user: 'UCLAUDE', bot_id: 'BCLAUDE', ts: '2.0', text: 'usage' };
  assert.equal(routeMessage(event, ctx), null);
});
