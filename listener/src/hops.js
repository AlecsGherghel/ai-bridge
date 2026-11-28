export function isBotMessage(message, botUserIds) {
  return botUserIds.includes(message.user) || Boolean(message.bot_id);
}

export function hopForReply(messages, botUserIds) {
  let hops = 0;
  for (const message of messages) hops = isBotMessage(message, botUserIds) ? hops + 1 : 0;
  return hops;
}
