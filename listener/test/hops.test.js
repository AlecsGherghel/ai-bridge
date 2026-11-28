import assert from 'node:assert/strict';
import { test } from 'node:test';
import { HOP_CAP } from '../src/config.js';
import { hopForReply, isBotMessage } from '../src/hops.js';

const botUserIds = ['UCLAUDE', 'UCODEX', 'UGROK'];
const human = { user: 'UHUMAN', text: 'hi' };
const bot = { user: 'UCLAUDE', bot_id: 'B1', text: 'reply' };

test('isBotMessage checks the user id and bot_id', () => {
  assert.equal(isBotMessage(human, botUserIds), false);
  assert.equal(isBotMessage({ user: 'UCODEX' }, botUserIds), true);
  assert.equal(isBotMessage({ bot_id: 'BOTHER' }, botUserIds), true);
});

test('a human trigger gives 0', () => {
  assert.equal(hopForReply([human], botUserIds), 0);
  assert.equal(hopForReply([human, bot, human], botUserIds), 0);
});

test('a chain of bot messages gives the count', () => {
  assert.equal(hopForReply([human, bot, bot, bot], botUserIds), 3);
});

test('a human message resets the count', () => {
  assert.equal(hopForReply([human, bot, bot, bot, human, bot], botUserIds), 1);
});

test('the cap allows 4 and blocks 5', () => {
  const four = [human, bot, bot, bot, bot];
  assert.equal(hopForReply(four, botUserIds), 4);
  assert.ok(hopForReply(four, botUserIds) <= HOP_CAP);
  assert.ok(hopForReply([...four, bot], botUserIds) > HOP_CAP);
});
