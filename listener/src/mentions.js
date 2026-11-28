export const MENTION = /<@([UW][A-Z0-9]+)(?:\|[^>]*)?>/g;

export function parseMentions(text) {
  const ids = [...(text ?? '').matchAll(MENTION)].map((m) => m[1]);
  return [...new Set(ids)];
}

export function mentionedBots(text, botsByUserId, authorUserId) {
  return parseMentions(text)
    .filter((id) => id !== authorUserId && botsByUserId[id])
    .map((id) => botsByUserId[id]);
}
