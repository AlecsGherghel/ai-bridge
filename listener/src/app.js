import { execFile } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import bolt from '@slack/bolt';
import { errorMessage, footerText, isWorkingLine, noticeMessage, replyMessage, usageMessage, workingMessage } from './blocks.js';
import { missingSession, runBot } from './cli.js';
import { HOP_CAP, ROUTER_TIMEOUT_MS, loadConfig } from './config.js';
import { hopForReply } from './hops.js';
import { linkRefs, repoWebUrl } from './links.js';
import { loadProjects, projectForThread } from './projects.js';
import { buildSummaryPrompt } from './prompt.js';
import { createQueue } from './queue.js';
import { buildRouterPrompt, fallbackBot, parseRoute } from './router.js';
import { loadSessions, replyRuns, saveSessions } from './sessions.js';
import { appendUsage, localDay, readUsage, summarize } from './usage.js';
import { alreadyRead, routeMessage } from './route.js';

const { App, webApi } = bolt;

const repoRoot = fileURLToPath(new URL('../../', import.meta.url));
const { appToken, botTokens, channelId, access } = loadConfig(process.env);
const projects = loadProjects(join(homedir(), '.agentic', 'projects.json'));
const aliases = JSON.parse(await readFile(new URL('../../aliases.json', import.meta.url), 'utf8'));

// ignoreSelf is off because the Claude bot's own replies can mention Codex or Grok.
// Node 26.0.0 fetch returns Slack replies to an authorized POST without headers and still compressed.
// A plain reply avoids the problem. Remove this when a Node or @slack/web-api release fixes it.
// Set through `fetch`, not `headers`: the Socket Mode client puts its token in `headers`, and client options replace them.
const clientOptions = {
  fetch: (url, init) => {
    const headers = new Headers(init?.headers);
    headers.set('Accept-Encoding', 'identity');
    return fetch(url, { ...init, headers });
  },
};
const app = new App({ token: botTokens.claude, appToken, socketMode: true, ignoreSelf: false, clientOptions });
const clients = {
  claude: app.client,
  codex: new webApi.WebClient(botTokens.codex, clientOptions),
  grok: new webApi.WebClient(botTokens.grok, clientOptions),
};

const bots = {};
const botsByUserId = {};
const userIdByBotId = {};
for (const [name, client] of Object.entries(clients)) {
  const auth = await client.auth.test();
  bots[name] = auth.user_id;
  botsByUserId[auth.user_id] = name;
  userIdByBotId[auth.bot_id] = auth.user_id;
}
const botUserIds = Object.values(bots);
const { enqueue } = createQueue();
// By `thread:bot`: the CLI session, its project, and the latest thread message the bot saw at the start of its last run.
const sessionsFile = join(repoRoot, 'sessions.json');
const sessions = await loadSessions(sessionsFile);
const usageFile = join(repoRoot, 'usage.jsonl');

async function recordUsage(record, usage) {
  if (!usage) return;
  await appendUsage(usageFile, { ...record, ...usage }).catch((err) => console.error(err));
}

async function fetchThread(threadTs) {
  // shortcut: reads only the first 200 replies; add cursor paging if threads grow past 200.
  const { messages = [] } = await app.client.conversations.replies({ channel: channelId, ts: threadTs, limit: 200 });
  return messages.filter((m) => !isWorkingLine(m));
}

function send(bot, threadTs, { text, blocks }) {
  return clients[bot].chat.postMessage({ channel: channelId, thread_ts: threadTs, text, blocks });
}

function whichProject() {
  return `Which project? Name one of: ${projects.map((p) => p.name).join(', ')}.`;
}

const repoUrls = new Map();

// The root comes from projects.json, never from Slack text.
async function repoUrlFor(project) {
  if (!repoUrls.has(project.root)) {
    const remote = await promisify(execFile)('git', ['-C', project.root, 'remote', 'get-url', 'origin'])
      .then(({ stdout }) => stdout, () => null);
    repoUrls.set(project.root, repoWebUrl(remote));
  }
  return repoUrls.get(project.root);
}

async function runReply(bot, threadTs, project, messages, stored) {
  const base = { cwd: project.root, access };
  const { resumed, fresh } = replyRuns({ bot, bots, project, messages, stored, access });
  if (resumed) {
    try {
      return { ...(await runBot(bot, { ...base, ...resumed })), resumed: true };
    } catch (err) {
      // A timeout, a usage limit or a crash would fail again, and with full access repeat its side effects.
      if (!missingSession(err)) throw err;
      console.log(`${bot} session missing thread=${threadTs}: ${err.message}. Starting a new session.`);
    }
  }
  return { ...(await runBot(bot, { ...base, ...fresh })), resumed: false };
}

async function replyJob(bot, threadTs, triggerTs) {
  const sessionKey = `${threadTs}:${bot}`;
  const stored = sessions.get(sessionKey);
  // A reply that this bot wrote after it read the trigger message already answers it.
  if (alreadyRead(triggerTs, stored?.seenTs)) {
    console.log(`${bot} skip thread=${threadTs}: its last run already read message ${triggerTs}`);
    return;
  }
  const started = Date.now();
  try {
    const messages = await fetchThread(threadTs);
    const seen = messages.at(-1)?.ts ?? triggerTs;
    const hops = hopForReply(messages, botUserIds);
    if (hops > HOP_CAP) {
      if (hops === HOP_CAP + 1) await send(bot, threadTs, noticeMessage(`Hop cap reached (${HOP_CAP}). Reply to continue.`));
      console.log(`${bot} stop thread=${threadTs}: hop cap`);
      return;
    }
    const project = projectForThread(messages, botUserIds, projects, aliases);
    if (!project) {
      await send(bot, threadTs, noticeMessage(whichProject()));
      return;
    }
    console.log(`${bot} start thread=${threadTs} project=${project.name} hop=${hops}`);
    const working = await send(bot, threadTs, workingMessage(bot)).catch((err) => {
      console.error(`${bot} could not post the working line: ${err.message}`);
    });
    let run;
    try {
      run = await runReply(bot, threadTs, project, messages, stored);
    } catch (err) {
      const seconds = Math.round((Date.now() - started) / 1000);
      await recordUsage({ bot, project: project.name, thread: threadTs, hop: hops, seconds }, err.usage);
      throw err;
    } finally {
      if (working?.ts) {
        await clients[bot].chat
          .delete({ channel: channelId, ts: working.ts })
          .catch((err) => console.error(`${bot} could not delete the working line: ${err.message}`));
      }
    }
    const { text, usage, sessionId, resumed } = run;
    const seconds = Math.round((Date.now() - started) / 1000);
    await recordUsage({ bot, project: project.name, thread: threadTs, hop: hops, seconds }, usage);
    const message = replyMessage({ markdown: linkRefs(text, await repoUrlFor(project)), footer: footerText({ project: project.name, seconds, usage, resumed }) });
    await send(bot, threadTs, message);
    // Set only after the post: a run that fails has answered nothing.
    sessions.set(sessionKey, { sessionId, seenTs: seen, project: project.name });
    // One writer at a time: two threads that save at once must not reorder their renames.
    await enqueue(sessionsFile, () => saveSessions(sessionsFile, sessions)).catch((err) => console.error(err));
    console.log(`${bot} posted thread=${threadTs} chars=${message.text.length} seconds=${seconds} tokens=${usage ? usage.input + usage.cached + usage.output : '?'}`);
  } catch (err) {
    console.error(err);
    await send(bot, threadTs, errorMessage(err.message));
  }
}

async function pickBots(threadTs, messages) {
  const started = Date.now();
  let reason;
  try {
    const { text, usage } = await runBot('claude', {
      prompt: buildRouterPrompt({ messages, bots }),
      cwd: repoRoot,
      access: 'read-only',
      model: 'haiku',
      timeoutMs: ROUTER_TIMEOUT_MS,
    });
    const seconds = Math.round((Date.now() - started) / 1000);
    await recordUsage({ bot: 'claude', project: 'router', thread: threadTs, hop: 0, seconds }, usage);
    const picked = parseRoute(text);
    if (picked) return { picked, source: 'router' };
    reason = `no valid bot name in ${JSON.stringify(text.slice(0, 100))}`;
  } catch (err) {
    reason = err.message;
  }
  console.log(`route fallback thread=${threadTs}: ${reason}`);
  return { picked: [fallbackBot(messages, botsByUserId)], source: 'fallback' };
}

async function orchestrateJob(threadTs, ts) {
  try {
    const messages = await fetchThread(threadTs);
    // Ask before the router runs: without a project no bot can reply, so the router call would be wasted.
    if (!projectForThread(messages, botUserIds, projects, aliases)) {
      await send('claude', threadTs, noticeMessage(whichProject()));
      return;
    }
    const { picked, source } = await pickBots(threadTs, messages);
    console.log(`route thread=${threadTs} bots=${picked.join(',') || 'none'} source=${source}`);
    for (const bot of picked) await replyJob(bot, threadTs, ts);
  } catch (err) {
    console.error(err);
  }
}

async function transcriptJob(threadTs) {
  try {
    const messages = await fetchThread(threadTs);
    const started = Date.now();
    const { text: summary, usage } = await runBot('claude', {
      prompt: buildSummaryPrompt(messages, bots),
      cwd: repoRoot,
      access: 'read-only',
    });
    const seconds = Math.round((Date.now() - started) / 1000);
    await recordUsage({ bot: 'claude', project: 'transcript', thread: threadTs, hop: 0, seconds }, usage);
    const path = join('transcripts', `${new Date().toISOString().slice(0, 10)}-${threadTs}.md`);
    await mkdir(join(repoRoot, 'transcripts'), { recursive: true });
    await writeFile(join(repoRoot, path), `${summary}\n`);
    await send('claude', threadTs, noticeMessage(`Transcript saved: ${path}`));
  } catch (err) {
    console.error(err);
    await send('claude', threadTs, errorMessage(err.message));
  }
}

function schedule(threadTs, job) {
  enqueue(threadTs, job).catch((err) => console.error(err));
}

app.event('message', async ({ event }) => {
  const route = routeMessage(event, { channelId, botUserIds, botsByUserId, userIdByBotId });
  if (!route) return;
  const { threadTs, ts, close, usage, orchestrate, bots: mentioned } = route;
  if (usage) {
    const day = localDay();
    const message = usageMessage(summarize(await readUsage(usageFile), day), day);
    await send('claude', threadTs, message).catch((err) => console.error(err));
    return;
  }
  if (close) {
    schedule(threadTs, () => transcriptJob(threadTs));
    return;
  }
  if (orchestrate) {
    schedule(threadTs, () => orchestrateJob(threadTs, ts));
    return;
  }
  for (const bot of mentioned) {
    schedule(threadTs, () => replyJob(bot, threadTs, ts));
  }
});

await app.start();
console.log(`Listening on channel ${channelId} with access ${access}`);
