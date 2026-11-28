import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { RUN_TIMEOUT_MS } from './config.js';

const execFileAsync = promisify(execFile);
const API_KEYS = ['ANTHROPIC_API_KEY', 'OPENAI_API_KEY', 'XAI_API_KEY'];

export function buildCommand(bot, { prompt, cwd, access, outFile }) {
  const full = access === 'full';
  if (bot === 'claude') {
    const args = ['-p', prompt, '--output-format', 'json', '--model', 'sonnet', '--strict-mcp-config',
      '--disable-slash-commands', '--permission-mode', full ? 'bypassPermissions' : 'plan'];
    // The owner's zsh function `claude` picks CLAUDE_CONFIG_DIR from the folder. execFile('claude') would skip it.
    // The script text is constant; Slack text reaches zsh only as positional arguments.
    return { cmd: 'zsh', args: ['-ic', 'claude "$@"', 'zsh', ...args], cwd };
  }
  if (bot === 'codex') {
    const args = ['exec', '--json', '--sandbox', full ? 'workspace-write' : 'read-only', '-C', cwd,
      '--skip-git-repo-check', '-o', outFile, prompt];
    return { cmd: 'codex', args, cwd };
  }
  if (bot === 'grok') {
    const args = ['-p', prompt, '--cwd', cwd, '--output-format', 'json', '--max-turns', '10',
      ...(full ? ['--always-approve'] : ['--permission-mode', 'plan'])];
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
    raw = json?.[bot === 'claude' ? 'result' : 'text'];
  }
  const text = typeof raw === 'string' ? raw.trim() : '';
  if (!text) throw new Error(`${bot} returned an empty reply`);
  return text;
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

export function runFailure(err, timedOut) {
  const reason = timedOut
    ? `timed out after ${RUN_TIMEOUT_MS / 60000} minutes`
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
    throw runFailure(err, timedOut);
  } finally {
    clearTimeout(timer);
  }
}

export async function runBot(bot, { prompt, cwd, access }) {
  const dir = bot === 'codex' ? await mkdtemp(join(tmpdir(), 'ai-bridge-')) : null;
  const outFile = dir && join(dir, 'reply.md');
  try {
    const { cmd, args } = buildCommand(bot, { prompt, cwd, access, outFile });
    const stdout = await runCommand(cmd, args, { cwd });
    const outFileContent = outFile ? await readFile(outFile, 'utf8').catch(() => '') : '';
    return { text: parseOutput(bot, stdout, outFileContent), usage: parseUsage(bot, stdout) };
  } finally {
    if (dir) await rm(dir, { recursive: true, force: true });
  }
}
