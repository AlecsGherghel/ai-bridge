import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import bolt from '@slack/bolt';
import { runBot } from './cli.js';
import { HOP_CAP, THREAD_LIMIT, loadConfig } from './config.js';
import { hopForReply } from './hops.js';
import { loadProjects, projectForThread } from './projects.js';
import { buildPrompt, buildSummaryPrompt } from './prompt.js';
import { createQueue } from './queue.js';
import { cutReply, toMrkdwn } from './reply.js';
import { appendUsage, formatSummary, localDay, readUsage, summarize } from './usage.js';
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
// Latest thread message that each bot saw at the start of its last run, by `thread:bot`. In memory only.
const lastSeen = new Map();
const usageFile = join(repoRoot, 'usage.jsonl');

async function recordUsage(record, usage) {
  if (!usage) return;
  await appendUsage(usageFile, { ...record, ...usage }).catch((err) => console.error(err));
}

async function fetchThread(threadTs) {
  // shortcut: reads only the first 200 replies; add cursor paging if threads grow past 200.
  const { messages = [] } = await app.client.conversations.replies({ channel: channelId, ts: threadTs, limit: 200 });
  return messages;
}

function poster(bot, threadTs) {
  return (text) => clients[bot].chat.postMessage({ channel: channelId, thread_ts: threadTs, text });
}

async function replyJob(bot, threadTs, triggerTs) {
  const post = poster(bot, threadTs);
  const seenKey = `${threadTs}:${bot}`;
  // A reply that this bot wrote after it read the trigger message already answers it.
  if (alreadyRead(triggerTs, lastSeen.get(seenKey))) {
    console.log(`${bot} skip thread=${threadTs}: its last run already read message ${triggerTs}`);
    return;
  }
  const started = Date.now();
  try {
    const messages = await fetchThread(threadTs);
    const seen = messages.at(-1)?.ts ?? triggerTs;
    const hops = hopForReply(messages, botUserIds);
    if (hops > HOP_CAP) {
      if (hops === HOP_CAP + 1) await post(`Hop cap reached (${HOP_CAP}). Reply to continue.`);
      console.log(`${bot} stop thread=${threadTs}: hop cap`);
      return;
    }
    const project = projectForThread(messages, botUserIds, projects, aliases);
    if (!project) {
      await post(`Which project? Name one of: ${projects.map((p) => p.name).join(', ')}.`);
      return;
    }
    const prompt = buildPrompt({ bot, bots, project, messages: messages.slice(-THREAD_LIMIT), access });
    console.log(`${bot} start thread=${threadTs} project=${project.name} hop=${hops}`);
    const { text, usage } = await runBot(bot, { prompt, cwd: project.root, access });
    const seconds = Math.round((Date.now() - started) / 1000);
    await recordUsage({ bot, project: project.name, thread: threadTs, hop: hops, seconds }, usage);
    const reply = cutReply(toMrkdwn(text));
    await post(reply);
    // Set only after the post: a run that fails has answered nothing.
    lastSeen.set(seenKey, seen);
    console.log(`${bot} posted thread=${threadTs} chars=${reply.length} seconds=${seconds} tokens=${usage ? usage.input + usage.cached + usage.output : '?'}`);
  } catch (err) {
    console.error(err);
    await post(`Run failed: ${err.message}`);
  }
}

async function transcriptJob(threadTs) {
  const post = poster('claude', threadTs);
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
    await post(`Transcript saved: ${path}`);
  } catch (err) {
    console.error(err);
    await post(`Run failed: ${err.message}`);
  }
}

function schedule(threadTs, job) {
  enqueue(threadTs, job).catch((err) => console.error(err));
}

app.event('message', async ({ event }) => {
  const route = routeMessage(event, { channelId, botUserIds, botsByUserId, userIdByBotId });
  if (!route) return;
  const { threadTs, ts, close, usage, bots: mentioned } = route;
  if (usage) {
    const day = localDay();
    const summary = formatSummary(summarize(await readUsage(usageFile), day), day);
    await poster('claude', threadTs)(summary).catch((err) => console.error(err));
    return;
  }
  if (close) {
    schedule(threadTs, () => transcriptJob(threadTs));
    return;
  }
  for (const bot of mentioned) {
    schedule(threadTs, () => replyJob(bot, threadTs, ts));
  }
});

await app.start();
console.log(`Listening on channel ${channelId} with access ${access}`);
