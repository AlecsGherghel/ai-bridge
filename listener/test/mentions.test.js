import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mentionedBots, parseMentions } from '../src/mentions.js';

const botsByUserId = { UCLAUDE: 'claude', UCODEX: 'codex', WGROK: 'grok' };

test('parses a plain mention', () => {
  assert.deepEqual(parseMentions('hi <@UCODEX> there'), ['UCODEX']);
});

test('parses the |name form and W ids', () => {
  assert.deepEqual(parseMentions('<@UCODEX|codex> and <@WGROK|grok>'), ['UCODEX', 'WGROK']);
});

test('drops duplicates and keeps order', () => {
  assert.deepEqual(parseMentions('<@WGROK> <@UCODEX> <@WGROK|grok>'), ['WGROK', 'UCODEX']);
});

test('no mention gives an empty list', () => {
  assert.deepEqual(parseMentions('plain text'), []);
  assert.deepEqual(mentionedBots('plain text', botsByUserId, 'UHUMAN'), []);
});

test('maps mentions to bot names and skips unknown users', () => {
  assert.deepEqual(mentionedBots('<@UHUMAN> <@WGROK> <@UCLAUDE>', botsByUserId, 'UHUMAN'), ['grok', 'claude']);
});

test('a bot that mentions itself does not trigger itself', () => {
  assert.deepEqual(mentionedBots('<@UCLAUDE> ask <@UCODEX>', botsByUserId, 'UCLAUDE'), ['codex']);
});
