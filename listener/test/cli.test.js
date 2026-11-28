import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildCommand, parseOutput, parseUsage, runFailure, runCommand } from '../src/cli.js';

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
  const base = ['-p', opts.prompt, '--cwd', '/p/root', '--output-format', 'json', '--max-turns', '10'];
  assert.deepEqual(buildCommand('grok', { ...opts, access: 'read-only' }),
    { cmd: 'grok', args: [...base, '--permission-mode', 'plan'], cwd: '/p/root' });
  assert.deepEqual(buildCommand('grok', { ...opts, access: 'full' }),
    { cmd: 'grok', args: [...base, '--always-approve'], cwd: '/p/root' });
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
