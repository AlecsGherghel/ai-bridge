import assert from 'node:assert/strict';
import { chmod, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { test } from 'node:test';
import {
  buildCommand, codexSessionId, missingSession, parseOutput, parseUsage, runBot, runFailure, runCommand, sessionFor,
} from '../src/cli.js';

const opts = { prompt: 'say hi; rm -rf /', cwd: '/p/root', outFile: '/tmp/x/reply.md' };

test('claude command in both access levels', () => {
  const viaZsh = ['-ic', 'claude "$@"', 'zsh'];
  const base = ['-p', opts.prompt, '--output-format', 'json', '--model', 'sonnet', '--strict-mcp-config',
    '--disable-slash-commands', '--permission-mode'];
  assert.deepEqual(buildCommand('claude', { ...opts, access: 'read-only' }),
    { cmd: 'zsh', args: [...viaZsh, ...base, 'plan'], cwd: '/p/root' });
  assert.deepEqual(buildCommand('claude', { ...opts, access: 'full' }),
    { cmd: 'zsh', args: [...viaZsh, ...base, 'bypassPermissions'], cwd: '/p/root' });
});

test('codex command in both access levels', () => {
  const args = (sandbox) => ['exec', '--json', '--sandbox', sandbox, '-C', '/p/root', '--skip-git-repo-check',
    '-o', '/tmp/x/reply.md', opts.prompt];
  assert.deepEqual(buildCommand('codex', { ...opts, access: 'read-only' }),
    { cmd: 'codex', args: args('read-only'), cwd: '/p/root' });
  assert.deepEqual(buildCommand('codex', { ...opts, access: 'full' }),
    { cmd: 'codex', args: args('workspace-write'), cwd: '/p/root' });
});

test('grok command in both access levels', () => {
  const base = ['-p', opts.prompt, '--cwd', '/p/root', '--output-format', 'json', '--max-turns', '10', '--always-approve'];
  const readOnly = buildCommand('grok', { ...opts, access: 'read-only' });
  assert.deepEqual({ ...readOnly, args: readOnly.args.slice(0, base.length + 2) },
    { cmd: 'grok', args: [...base, '--sandbox', 'read-only'], cwd: '/p/root' });
  assert.ok(!readOnly.args.includes('plan'));
  assert.deepEqual(buildCommand('grok', { ...opts, access: 'full' }), { cmd: 'grok', args: base, cwd: '/p/root' });
});

test('grok read-only denies outbound writes', () => {
  const { args } = buildCommand('grok', { ...opts, access: 'read-only' });
  const denied = args.filter((arg, i) => args[i - 1] === '--deny');
  for (const rule of ['Bash(git push*)', 'Bash(gh pr comment*)', 'Bash(gh pr merge*)', 'Bash(gh issue create*)', 'Bash(gh api*)']) {
    assert.ok(denied.includes(rule), rule);
  }
  assert.equal(denied.length, 13);
  assert.ok(!buildCommand('grok', { ...opts, access: 'full' }).args.includes('--deny'));
});

test('a grok turn that did not end is a failure', () => {
  const out = (stopReason) => JSON.stringify({ text: 'I will read the PR now.', stopReason });
  assert.throws(() => parseOutput('grok', out('cancelled'), ''), /stopped before it finished \(cancelled\)/);
  assert.throws(() => parseOutput('grok', out('max_turn_requests'), ''), /max_turn_requests/);
  assert.equal(parseOutput('grok', out('end_turn'), ''), 'I will read the PR now.');
});

const id = '0199a213-81c0-7800-8aa1-bbab2a035a53';

test('claude takes a model and the session flags', () => {
  const { args } = buildCommand('claude', { ...opts, access: 'read-only', model: 'haiku' });
  assert.equal(args[args.indexOf('--model') + 1], 'haiku');
  assert.ok(!args.includes('--session-id') && !args.includes('--resume'));
  const fresh = buildCommand('claude', { ...opts, access: 'read-only', session: { id, resume: false } }).args;
  assert.deepEqual(fresh.slice(-2), ['--session-id', id]);
  const resumed = buildCommand('claude', { ...opts, access: 'read-only', session: { id, resume: true } }).args;
  assert.deepEqual(resumed.slice(-2), ['--resume', id]);
});

test('grok takes the session flags', () => {
  const fresh = buildCommand('grok', { ...opts, access: 'read-only', session: { id, resume: false } }).args;
  assert.deepEqual(fresh.slice(-2), ['-s', id]);
  const resumed = buildCommand('grok', { ...opts, access: 'full', session: { id, resume: true } }).args;
  assert.deepEqual(resumed.slice(-3), ['--always-approve', '-r', id]);
});

test('codex resume keeps the sandbox through a config override', () => {
  const args = (sandbox) => ['exec', 'resume', '--json', '--skip-git-repo-check', '-c', `sandbox_mode="${sandbox}"`,
    '-o', '/tmp/x/reply.md', id, opts.prompt];
  assert.deepEqual(buildCommand('codex', { ...opts, access: 'read-only', session: { id, resume: true } }),
    { cmd: 'codex', args: args('read-only'), cwd: '/p/root' });
  assert.deepEqual(buildCommand('codex', { ...opts, access: 'full', session: { id, resume: true } }),
    { cmd: 'codex', args: args('workspace-write'), cwd: '/p/root' });
});

test('a session id that is not a UUID never reaches a CLI', () => {
  for (const bad of ['--help', `${id}; id`, '', undefined]) {
    for (const bot of ['claude', 'codex', 'grok']) {
      assert.throws(() => buildCommand(bot, { ...opts, access: 'read-only', session: { id: bad, resume: true } }),
        /Bad session id/);
    }
  }
});

test('codexSessionId reads a UUID thread_id from the thread.started line only', () => {
  const started = (threadId) => [JSON.stringify({ type: 'thread.started', thread_id: threadId }),
    JSON.stringify({ type: 'turn.completed', usage: {} })].join('\n');
  assert.equal(codexSessionId(started(id)), id);
  assert.equal(codexSessionId(started('--last')), null);
  assert.equal(codexSessionId(started(42)), null);
  assert.equal(codexSessionId('{"type":"thread.started", broken'), null);
  assert.equal(codexSessionId(JSON.stringify({ type: 'turn.completed', thread_id: id })), null);
});

test('parseOutput reads each bot format and trims', () => {
  assert.equal(parseOutput('claude', JSON.stringify({ result: ' hi \n' }), ''), 'hi');
  assert.equal(parseOutput('grok', JSON.stringify({ text: ' yo ' }), ''), 'yo');
  assert.equal(parseOutput('codex', 'progress noise', '  done \n'), 'done');
});

test('empty output throws', () => {
  assert.throws(() => parseOutput('claude', JSON.stringify({ result: '   ' }), ''), /empty/);
  assert.throws(() => parseOutput('grok', JSON.stringify({}), ''), /empty/);
  assert.throws(() => parseOutput('codex', '', ''), /empty/);
});

test('bad JSON throws', () => {
  assert.throws(() => parseOutput('claude', 'not json', ''), /not valid JSON/);
  assert.throws(() => parseOutput('grok', '', ''), /not valid JSON/);
});

test('runFailure prefers stderr, then stdout, then the error message', () => {
  const err = (fields) => Object.assign(new Error('Command failed: claude -p secret prompt'), fields);
  assert.equal(runFailure(err({ stderr: ' bad flag \n', stdout: 'other' })).message, 'bad flag');
  assert.equal(runFailure(err({ stderr: '', stdout: ' not signed in ' })).message, 'not signed in');
  assert.equal(runFailure(err({ stderr: '', stdout: '' })).message, 'Command failed: claude -p secret prompt');
});

test('runFailure reports a timeout, cuts long text and keeps the cause', () => {
  const killed = Object.assign(new Error('x'), { stderr: 'partial' });
  const failure = runFailure(killed, true);
  assert.equal(failure.message, 'timed out after 5 minutes');
  assert.equal(failure.cause, killed);
  assert.equal(runFailure(killed, true, 60000).message, 'timed out after 1 minute');
  assert.equal(runFailure(Object.assign(new Error('x'), { stderr: 'e'.repeat(500) })).message.length, 300);
});

test('a zsh function child that runs past the timeout is killed and reports the timeout', async () => {
  const script = 'f() { command sleep "$@" }; f "$@"';
  const started = Date.now();
  await assert.rejects(
    runCommand('zsh', ['-ic', script, 'zsh', '5'], { cwd: process.cwd(), timeoutMs: 300 }),
    /timed out after/,
  );
  assert.ok(Date.now() - started < 3000);
});

test('runCommand returns stdout and keeps an argument with shell characters whole', async () => {
  const out = await runCommand('zsh', ['-ic', 'printf %s "$@"', 'zsh', '$(echo pwned); `id`'], { cwd: process.cwd() });
  assert.equal(out, '$(echo pwned); `id`');
});

test('parseUsage gives the same shape for the three CLIs', () => {
  const claude = JSON.stringify({ result: 'ok', total_cost_usd: 0.03,
    usage: { input_tokens: 2, cache_creation_input_tokens: 8038, cache_read_input_tokens: 19405, output_tokens: 10 } });
  assert.deepEqual(parseUsage('claude', claude), { input: 8040, cached: 19405, output: 10, costUsd: 0.03 });
  const grok = JSON.stringify({ text: 'ok', total_cost_usd: 0.013,
    usage: { input_tokens: 14725, cache_read_input_tokens: 7040, output_tokens: 983 } });
  assert.deepEqual(parseUsage('grok', grok), { input: 14725, cached: 7040, output: 983, costUsd: 0.013 });
  const turn = (usage) => JSON.stringify({ type: 'turn.completed', usage });
  const codex = [JSON.stringify({ type: 'thread.started' }),
    turn({ input_tokens: 19663, cached_input_tokens: 12672, output_tokens: 5 }),
    turn({ input_tokens: 100, cached_input_tokens: 0, output_tokens: 7 })].join('\n');
  assert.deepEqual(parseUsage('codex', codex), { input: 7091, cached: 12672, output: 12, costUsd: null });
});

test('parseUsage gives null for output without usage data', () => {
  assert.equal(parseUsage('claude', 'not json'), null);
  assert.equal(parseUsage('grok', JSON.stringify({ text: 'ok' })), null);
});

test('sessionFor gives no session, the stored id, or a new id where the CLI takes one', () => {
  const newId = () => 'new-id';
  for (const bot of ['claude', 'codex', 'grok']) {
    assert.equal(sessionFor(bot, undefined, newId), undefined);
    assert.deepEqual(sessionFor(bot, { id, resume: true }, newId), { id, resume: true });
  }
  assert.deepEqual(sessionFor('claude', { resume: false }, newId), { id: 'new-id', resume: false });
  assert.deepEqual(sessionFor('grok', { resume: false }, newId), { id: 'new-id', resume: false });
  assert.equal(sessionFor('codex', { resume: false }, newId), undefined);
});

test('missingSession matches the missing-session text of each CLI only', () => {
  const failed = (stderr, stdout = '') => runFailure(Object.assign(new Error('Command failed'), { stderr, stdout }));
  assert.ok(missingSession(failed(`No conversation found with session ID: ${id}`)));
  assert.ok(missingSession(failed(`Error: thread/resume failed: no rollout found for thread id ${id}`)));
  assert.ok(missingSession(failed('', `Session "${id}" not found locally. No saved copy of session ${id} was found remotely`)));
  const longGrok = `Session "${id}" not found locally. ${'x'.repeat(400)} No saved copy of session ${id} was found remotely`;
  assert.ok(missingSession(failed(longGrok)), 'a match past the 300-character cut still counts');
  assert.ok(missingSession(failed("error: cannot resume this session under sandbox profile 'read-only': it was created with 'off'.")));
  assert.ok(!missingSession(failed('You have hit your usage limit')));
  assert.ok(!missingSession(runFailure(new Error('x'), true)));
  assert.ok(!missingSession(new Error('spawn codex ENOENT')));
});

test('runBot keeps the usage of a grok turn that did not end', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'cli-test-'));
  const path = process.env.PATH;
  t.after(async () => {
    process.env.PATH = path;
    await rm(dir, { recursive: true, force: true });
  });
  const out = JSON.stringify({ text: 'x', stopReason: 'cancelled', usage: { input_tokens: 5, output_tokens: 2 } });
  await writeFile(join(dir, 'grok'), `#!/bin/sh\necho '${out}'\n`);
  await chmod(join(dir, 'grok'), 0o755);
  process.env.PATH = `${dir}${delimiter}${path}`;
  await assert.rejects(runBot('grok', { prompt: 'hi', cwd: dir, access: 'read-only' }), (err) => {
    assert.match(err.message, /cancelled/);
    assert.deepEqual(err.usage, { input: 5, cached: 0, output: 2, costUsd: null });
    return true;
  });
});
