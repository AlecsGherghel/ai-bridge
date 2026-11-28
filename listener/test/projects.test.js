import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { loadProjects, matchProject, projectForThread } from '../src/projects.js';

const health = { name: 'aventi-health', root: '/p/aventi-health' };
const aventi = { name: 'aventi', root: '/p/aventi' };
const bridge = { name: 'ai-bridge', root: '/p/ai-bridge' };
const projects = [health, bridge];
const aliases = { aventi: 'aventi-health' };
const botUserIds = ['UCLAUDE', 'UCODEX', 'UGROK'];

test('loadProjects reads name and root from the registry', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'projects-test-'));
  try {
    const file = join(dir, 'projects.json');
    await writeFile(file, JSON.stringify({ version: 1, projects: [{ root: '/p/a', name: 'a', added: '2026-01-01' }] }));
    assert.deepEqual(loadProjects(file), [{ name: 'a', root: '/p/a' }]);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('matches an exact project name', () => {
  assert.equal(matchProject('look at ai-bridge, please', projects, {}), bridge);
});

test('matches an alias', () => {
  assert.equal(matchProject('check aventi today', projects, aliases), health);
});

test('no match gives null', () => {
  assert.equal(matchProject('nothing here', projects, aliases), null);
});

test('two matches give the longest name', () => {
  assert.equal(matchProject('aventi or aventi-health', [aventi, health], {}), health);
});

test('compares without case', () => {
  assert.equal(matchProject('AI-Bridge status', projects, {}), bridge);
});

test('aventi alone does not match aventi-health without the alias', () => {
  assert.equal(matchProject('check aventi today', projects, {}), null);
});

test('the first human message that matches wins', () => {
  const messages = [
    { user: 'UHUMAN', text: 'hello' },
    { user: 'UCLAUDE', bot_id: 'B1', text: 'ai-bridge?' },
    { user: 'UHUMAN', text: 'aventi please' },
    { user: 'UHUMAN', text: 'now ai-bridge' },
  ];
  assert.equal(projectForThread(messages, botUserIds, projects, aliases), health);
});
