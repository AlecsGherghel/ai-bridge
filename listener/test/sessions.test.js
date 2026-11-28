import assert from 'node:assert/strict';
import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { THREAD_LIMIT } from '../src/config.js';
import { loadSessions, replyRuns, saveSessions } from '../src/sessions.js';

async function withDir(fn) {
  const dir = await mkdtemp(join(tmpdir(), 'sessions-test-'));
  try {
    await fn(dir);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

test('a missing file gives an empty store', () =>
  withDir(async (dir) => {
    assert.equal((await loadSessions(join(dir, 'sessions.json'))).size, 0);
  }));

test('saveSessions then loadSessions gives the same entries and leaves no temp file', () =>
  withDir(async (dir) => {
    const file = join(dir, 'sessions.json');
    const map = new Map([['1.0:claude', { sessionId: 'abc', seenTs: '1.5', project: 'p' }]]);
    await saveSessions(file, map);
    assert.deepEqual(await loadSessions(file), map);
    assert.deepEqual(await readdir(dir), ['sessions.json']);
  }));

test('a file that is not valid JSON gives an empty store', () =>
  withDir(async (dir) => {
    const file = join(dir, 'sessions.json');
    await writeFile(file, '{"1.0:claude": {"sess');
    assert.equal((await loadSessions(file)).size, 0);
  }));

const bots = { claude: 'UCLAUDE', codex: 'UCODEX', grok: 'UGROK' };
const project = { name: 'p', root: '/r' };
const id = '0199a213-81c0-7800-8aa1-bbab2a035a53';
const thread = [
  { ts: '1.0', user: 'UHUMAN', text: 'old ask' },
  { ts: '2.0', user: 'UCODEX', bot_id: 'B2', text: 'old reply' },
  { ts: '3.0', user: 'UHUMAN', text: 'new ask' },
  { ts: '4.0', user: 'UCODEX', bot_id: 'B2', text: 'own reply' },
  { ts: '5.0', user: 'UGROK', bot_id: 'B3', text: 'grok note' },
];
const runs = (stored) => replyRuns({ bot: 'codex', bots, project, messages: thread, stored, access: 'read-only' });

test('replyRuns gives only a fresh run with no stored session', () => {
  const { resumed, fresh } = runs(undefined);
  assert.equal(resumed, undefined);
  assert.deepEqual(fresh.session, { resume: false });
  assert.match(fresh.prompt, /^You are codex/);
  assert.match(fresh.prompt, /owner: old ask/);
});

test('replyRuns gives only a fresh run when the project changed', () => {
  const { resumed, fresh } = runs({ sessionId: id, seenTs: '2.0', project: 'other' });
  assert.equal(resumed, undefined);
  assert.deepEqual(fresh.session, { resume: false });
});

test('replyRuns resumes with the newer messages of others, and keeps a fresh run for a missing session', () => {
  const { resumed, fresh } = runs({ sessionId: id, seenTs: '2.0', project: 'p' });
  assert.deepEqual(resumed.session, { id, resume: true });
  assert.equal(resumed.prompt, [
    'Access: read-only. Do not change files.',
    'New messages in the thread since your last reply:',
    'owner: new ask',
    'grok: grok note',
  ].join('\n'));
  assert.match(fresh.prompt, /owner: old ask/);
});

test('replyRuns cuts both prompts to the last THREAD_LIMIT messages', () => {
  const long = Array.from({ length: THREAD_LIMIT + 5 }, (_, i) => ({ ts: `${i + 1}.0`, user: 'UHUMAN', text: `m${i}` }));
  const { resumed, fresh } = replyRuns({ bot: 'codex', bots, project, messages: long,
    stored: { sessionId: id, seenTs: '0', project: 'p' }, access: 'read-only' });
  for (const prompt of [resumed.prompt, fresh.prompt]) {
    assert.ok(!prompt.includes('owner: m4\n'));
    assert.ok(prompt.includes('owner: m5\n'));
  }
});
