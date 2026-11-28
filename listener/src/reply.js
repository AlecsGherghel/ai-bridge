import { REPLY_LIMIT } from './config.js';

export function cutReply(text) {
  return text.length > REPLY_LIMIT ? `${text.slice(0, REPLY_LIMIT)}\n[reply cut]` : text;
}
