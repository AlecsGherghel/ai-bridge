import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { createQueue } from '../src/queue.js';

test('jobs with the same key run in order', async () => {
  const { enqueue } = createQueue();
  const log = [];
  const job = (name, ms) => async () => {
    log.push(`${name} start`);
    await sleep(ms);
    log.push(`${name} end`);
  };
  await Promise.all([enqueue('t', job('a', 20)), enqueue('t', job('b', 0))]);
  assert.deepEqual(log, ['a start', 'a end', 'b start', 'b end']);
});

test('a job that throws does not block the next', async () => {
  const { enqueue, size } = createQueue();
  const failed = enqueue('t', async () => {
    throw new Error('boom');
  });
  const next = enqueue('t', async () => 'ran');
  await assert.rejects(failed, /boom/);
  assert.equal(await next, 'ran');
  await sleep(0);
  assert.equal(size(), 0);
});

test('different keys overlap', { timeout: 2000 }, async () => {
  const { enqueue } = createQueue();
  let release;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  const first = enqueue('a', () => gate);
  await enqueue('b', async () => release());
  await first;
});
