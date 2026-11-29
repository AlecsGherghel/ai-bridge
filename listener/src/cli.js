import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { RUN_TIMEOUT_MS } from './config.js';

const execFileAsync = promisify(execFile);
const API_KEYS = ['ANTHROPIC_API_KEY', 'OPENAI_API_KEY', 'XAI_API_KEY'];
// The macOS sandbox does not block the network, so these rules stop the outbound writes of a read-only run.
// shortcut: a deny list cannot cover every outbound command (for example `curl -X POST`); move to a network sandbox when grok has one on macOS.
const GROK_OUTBOUND = ['git push', 'gh api', 'gh release',
  ...['comment', 'review', 'merge', 'close', 'create', 'edit'].map((verb) => `gh pr ${verb}`),
  ...['comment', 'create', 'close', 'edit'].map((verb) => `gh issue ${verb}`)];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function sessionArgs(session, newFlag, resumeFlag) {
  if (!session) return [];
  return [session.resume ? resumeFlag : newFlag, session.id];
}

// Not `--permission-mode plan`: a headless run cannot ask for approval, so plan mode cancels the turn at the first shell command.
function grokReadOnlyArgs() {
  return ['--sandbox', 'read-only', ...GROK_OUTBOUND.flatMap((command) => ['--deny', `Bash(${command}*)`])];
}

export function buildCommand(bot, { prompt, cwd, access, outFile, model = 'sonnet', session }) {
  const full = access === 'full';
  // The id is a CLI argument and comes from a file on disk. Only a UUID can reach the CLI.
  if (session && !UUID.test(session.id ?? '')) throw new Error(`Bad session id: ${session.id}`);
  if (bot === 'claude') {
    const args = ['-p', prompt, '--output-format', 'json', '--model', model, '--strict-mcp-config',
      '--disable-slash-commands', '--permission-mode', full ? 'bypassPermissions' : 'plan',
      ...sessionArgs(session, '--session-id', '--resume')];
    // The owner's zsh function `claude` picks CLAUDE_CONFIG_DIR from the folder. execFile('claude') would skip it.
    // The script text is constant; Slack text reaches zsh only as positional arguments.
    return { cmd: 'zsh', args: ['-ic', 'claude "$@"', 'zsh', ...args], cwd };
  }
  if (bot === 'codex') {
    const sandbox = full ? 'workspace-write' : 'read-only';
    if (session?.resume) {
      // `codex exec resume` has no --sandbox and no -C. The config override keeps the sandbox; the child cwd gives the folder.
      const args = ['exec', 'resume', '--json', '--skip-git-repo-check', '-c', `sandbox_mode="${sandbox}"`,
        '-o', outFile, session.id, prompt];
      return { cmd: 'codex', args, cwd };
    }
    const args = ['exec', '--json', '--sandbox', sandbox, '-C', cwd, '--skip-git-repo-check', '-o', outFile, prompt];
    return { cmd: 'codex', args, cwd };
  }
  if (bot === 'grok') {
    const args = ['-p', prompt, '--cwd', cwd, '--output-format', 'json', '--max-turns', '10',
      '--always-approve', ...(full ? [] : grokReadOnlyArgs()), ...sessionArgs(session, '-s', '-r')];
    return { cmd: 'grok', args, cwd };
  }
  throw new Error(`Unknown bot: ${bot}`);
}

export function parseOutput(bot, stdout, outFileContent) {
  let raw = outFileContent;
  if (bot !== 'codex') {
    let json;
    try {
      json = JSON.parse(stdout);
    } catch (e) {
      throw new Error(`${bot} returned output that is not valid JSON`, { cause: e });
    }
    // grok exits 0 on a cancelled turn, and `text` then holds only the words before the tool call.
    if (bot === 'grok' && json?.stopReason && json.stopReason !== 'end_turn') {
      throw new Error(`grok stopped before it finished (${json.stopReason})`);
    }
    raw = json?.[bot === 'claude' ? 'result' : 'text'];
  }
  const text = typeof raw === 'string' ? raw.trim() : '';
  if (!text) throw new Error(`${bot} returned an empty reply`);
  return text;
}

export function codexSessionId(stdout) {
  for (const line of stdout.split('\n')) {
    if (!line.includes('"thread.started"')) continue;
    try {
      const id = JSON.parse(line).thread_id;
      return typeof id === 'string' && UUID.test(id) ? id : null;
    } catch {
      return null;
    }
  }
  return null;
}

function codexUsage(stdout) {
  const total = { input: 0, cached: 0, output: 0, costUsd: null };
  for (const line of stdout.split('\n')) {
    if (!line.includes('"turn.completed"')) continue;
    const { usage = {} } = JSON.parse(line);
    total.cached += usage.cached_input_tokens ?? 0;
    total.input += (usage.input_tokens ?? 0) - (usage.cached_input_tokens ?? 0);
    total.output += usage.output_tokens ?? 0;
  }
  return total;
}

// `input` is tokens that were not read from a cache. A usage record must never stop a reply, so a bad shape gives null.
export function parseUsage(bot, stdout) {
  try {
    if (bot === 'codex') return codexUsage(stdout);
    const { usage, total_cost_usd: costUsd = null } = JSON.parse(stdout);
    return {
      input: (usage.input_tokens ?? 0) + (usage.cache_creation_input_tokens ?? 0),
      cached: usage.cache_read_input_tokens ?? 0,
      output: usage.output_tokens ?? 0,
      costUsd,
    };
  } catch {
    return null;
  }
}

export function runFailure(err, timedOut, timeoutMs = RUN_TIMEOUT_MS) {
  const minutes = timeoutMs / 60000;
  const reason = timedOut
    ? `timed out after ${minutes} minute${minutes === 1 ? '' : 's'}`
    : (err.stderr?.trim() || err.stdout?.trim() || err.message).slice(0, 300);
  return new Error(reason, { cause: err });
}

function childEnv() {
  // The CLIs must use their subscription sign-in. An API key in the env would bill the API.
  const env = { ...process.env };
  for (const key of API_KEYS) delete env[key];
  return env;
}

export async function runCommand(cmd, args, { cwd, timeoutMs = RUN_TIMEOUT_MS }) {
  const run = execFileAsync(cmd, args, { cwd, maxBuffer: 16 * 1024 * 1024, env: childEnv() });
  // claude and codex read piped stdin as extra input and wait for EOF on an open pipe.
  run.child.stdin.end();
  let timedOut = false;
  // `zsh -i` ignores SIGTERM, forks the CLI and leaves the process group that `detached` gives it,
  // so neither the execFile timeout nor a group kill stops the run. Kill the children, then the parent.
  // shortcut: grandchildren of the CLI are not killed; walk the full tree if they outlive it.
  const timer = setTimeout(async () => {
    timedOut = true;
    // Freeze zsh first, so it cannot fork the CLI between the two kills.
    run.child.kill('SIGSTOP');
    await execFileAsync('pkill', ['-KILL', '-P', String(run.child.pid)]).catch(() => {});
    run.child.kill('SIGKILL');
  }, timeoutMs);
  try {
    const { stdout } = await run;
    return stdout;
  } catch (err) {
    throw runFailure(err, timedOut, timeoutMs);
  } finally {
    clearTimeout(timer);
  }
}

export function sessionFor(bot, session, newId = randomUUID) {
  if (!session) return undefined;
  if (session.resume) return { id: session.id, resume: true };
  // A new codex session gets its id from codex. Its output gives the id.
  if (bot === 'codex') return undefined;
  return { id: newId(), resume: false };
}

// The texts each CLI gives for a resume of a session it cannot use, measured on 2026-11-29.
const MISSING_SESSION = [
  /No conversation found with session ID/,
  /no rollout found for thread id/,
  /No saved copy of session/,
  // grok refuses a resume under a sandbox profile other than the one the session started with. A new session is the only way on.
  /cannot resume this session under sandbox profile/,
];

// runFailure keeps only 300 characters, so read the full output of the cause too.
export function missingSession(err) {
  const text = [err?.message, err?.cause?.stderr, err?.cause?.stdout].filter(Boolean).join('\n');
  return MISSING_SESSION.some((re) => re.test(text));
}

export async function runBot(bot, { prompt, cwd, access, model, timeoutMs, session }) {
  const dir = bot === 'codex' ? await mkdtemp(join(tmpdir(), 'ai-bridge-')) : null;
  const outFile = dir && join(dir, 'reply.md');
  const sessionArg = sessionFor(bot, session);
  try {
    const { cmd, args } = buildCommand(bot, { prompt, cwd, access, outFile, model, session: sessionArg });
    const stdout = await runCommand(cmd, args, { cwd, timeoutMs });
    const outFileContent = outFile ? await readFile(outFile, 'utf8').catch(() => '') : '';
    const sessionId = session ? sessionArg?.id ?? codexSessionId(stdout) : null;
    const usage = parseUsage(bot, stdout);
    try {
      return { text: parseOutput(bot, stdout, outFileContent), usage, sessionId };
    } catch (err) {
      // A run that used tokens and gave no usable reply still counts in the daily totals.
      err.usage = usage;
      throw err;
    }
  } finally {
    if (dir) await rm(dir, { recursive: true, force: true });
  }
}
