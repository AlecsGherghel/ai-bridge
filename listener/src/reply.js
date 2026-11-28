import { REPLY_LIMIT } from './config.js';

function mrkdwnOutsideCode(text) {
  return text
    .replace(/^#{1,6} +(.+)$/gm, (line, title) => `*${title.replaceAll('**', '')}*`)
    .replace(/\*\*(.+?)\*\*/g, '*$1*')
    .replace(/\[([^\]]+)\]\((https?:[^)\s]+)\)/g, '<$2|$1>');
}

// The CLIs write Markdown. Slack shows `**bold**`, `# heading` and `[text](url)` as raw text.
export function toMrkdwn(text) {
  return text
    .split(/(```[\s\S]*?```|`[^`\n]*`)/)
    .map((part, i) => (i % 2 ? part : mrkdwnOutsideCode(part)))
    .join('');
}

export function cutReply(text) {
  return text.length > REPLY_LIMIT ? `${text.slice(0, REPLY_LIMIT)}\n[reply cut]` : text;
}
