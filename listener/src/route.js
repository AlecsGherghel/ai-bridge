import { isBotMessage } from './hops.js';
import { mentionedBots } from './mentions.js';

const HANDLED_SUBTYPES = new Set(['bot_message', 'file_share', 'thread_broadcast']);

export function routeMessage(event, { channelId, botUserIds, botsByUserId, userIdByBotId }) {
  if (event.channel !== channelId) return null;
  if (event.subtype && !HANDLED_SUBTYPES.has(event.subtype)) return null;

  const threadTs = event.thread_ts ?? event.ts;
  const text = event.text ?? '';
  const command = text.trim().toLowerCase();
  const inThread = Boolean(event.thread_ts) && event.thread_ts !== event.ts;
  const fromBot = isBotMessage(event, botUserIds);

  if (inThread && !fromBot && command === 'close') {
    return { threadTs, ts: event.ts, close: true, bots: [] };
  }

  if (!fromBot && command === 'usage') {
    return { threadTs, ts: event.ts, close: false, usage: true, bots: [] };
  }

  const author = event.user ?? userIdByBotId[event.bot_id];
  const bots = mentionedBots(text, botsByUserId, author);
  if (bots.length) return { threadTs, ts: event.ts, close: false, bots };
  // A bot message never goes to the router, so bots cannot start runs without a mention.
  if (fromBot || command === 'close') return null;
  return { threadTs, ts: event.ts, close: false, orchestrate: true, bots: [] };
}

export function alreadyRead(triggerTs, lastSeenTs) {
  return Number(triggerTs) <= Number(lastSeenTs ?? 0);
}
