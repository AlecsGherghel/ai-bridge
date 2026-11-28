import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { appendUsage, formatSummary, localDay, readUsage, summarize } from '../src/usage.js';

const records = [
  { day: '2026-11-29', bot: 'claude', input: 100, cached: 1000, output: 10, costUsd: 0.5, seconds: 12 },
  { day: '2026-11-29', bot: 'claude', input: 200, cached: 0, output: 20, costUsd: 0.25, seconds: 8 },
  { day: '2026-11-29', bot: 'codex', input: 50, cached: 5, output: 5, costUsd: null, seconds: 11 },
  { day: '2026-11-28', bot: 'grok', input: 999, cached: 0, output: 9, costUsd: 1, seconds: 80 },
];

test('summarize adds the calls of one day for each bot', () => {
  assert.deepEqual(summarize(records, '2026-11-29'), {
    claude: { calls: 2, input: 300, cached: 1000, output: 30, costUsd: 0.75, seconds: 20 },
    codex: { calls: 1, input: 50, cached: 5, output: 5, costUsd: 0, seconds: 11 },
  });
});

test('formatSummary shows one row for each bot and no cost for codex', () => {
  const text = formatSummary(summarize(records, '2026-11-29'), '2026-11-29');
  assert.match(text, /Token use on 2026-11-29/);
  assert.match(text, /claude +2 +300 +1,000 +30 +0\.75 +20/);
  assert.match(text, /codex +1 +50 +5 +5 +- +11/);
  assert.ok(!text.includes('grok'));
});

test('formatSummary says so when a day has no calls', () => {
  assert.equal(formatSummary({}, '2026-11-30'), 'No bot calls on 2026-11-30.');
});

test('appendUsage and readUsage keep a record, and a missing file gives no records', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'ai-bridge-usage-'));
  try {
    const file = join(dir, 'usage.jsonl');
    assert.deepEqual(await readUsage(file), []);
    await appendUsage(file, { bot: 'grok', input: 1, cached: 2, output: 3, costUsd: 0.01, seconds: 4 });
    const [record] = await readUsage(file);
    assert.equal(record.bot, 'grok');
    assert.equal(record.day, localDay());
    assert.equal(record.input + record.cached + record.output, 6);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('readUsage skips a corrupt line between two good lines', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'ai-bridge-usage-'));
  try {
    const file = join(dir, 'usage.jsonl');
    await writeFile(file, '{"bot":"claude","input":1}\n{"bot":"codex","inp\n{"bot":"grok","input":3}\n');
    assert.deepEqual((await readUsage(file)).map((r) => r.bot), ['claude', 'grok']);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
