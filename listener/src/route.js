import { isBotMessage } from './hops.js';
import { mentionedBots } from './mentions.js';

const HANDLED_SUBTYPES = new Set(['bot_message', 'file_share', 'thread_broadcast']);

export function routeMessage(event, { channelId, botUserIds, botsByUserId, userIdByBotId }) {
  if (event.channel !== channelId) return null;
  if (event.subtype && !HANDLED_SUBTYPES.has(event.subtype)) return null;

  const threadTs = event.thread_ts ?? event.ts;
  const text = event.text ?? '';
  const inThread = Boolean(event.thread_ts) && event.thread_ts !== event.ts;

  if (inThread && !isBotMessage(event, botUserIds) && text.trim().toLowerCase() === 'close') {
    return { threadTs, ts: event.ts, close: true, bots: [] };
  }

  if (!isBotMessage(event, botUserIds) && text.trim().toLowerCase() === 'usage') {
    return { threadTs, ts: event.ts, close: false, usage: true, bots: [] };
  }

  const author = event.user ?? userIdByBotId[event.bot_id];
  const bots = mentionedBots(text, botsByUserId, author);
  return bots.length ? { threadTs, ts: event.ts, close: false, bots } : null;
}

export function alreadyRead(triggerTs, lastSeenTs) {
  return Number(triggerTs) <= Number(lastSeenTs ?? 0);
}
