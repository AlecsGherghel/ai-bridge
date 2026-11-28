export function replyBlocks(markdown, footer) {
  const blocks = [{ type: 'markdown', text: markdown }];
  if (footer) blocks.push({ type: 'context', elements: [{ type: 'mrkdwn', text: footer }] });
  return blocks;
}

export function footerText({ project, seconds, usage, resumed }) {
  const parts = [project, `${seconds} s`];
  if (usage) parts.push(`${(usage.input + usage.cached + usage.output).toLocaleString('en-US')} tokens`);
  if (resumed) parts.push('resumed session');
  return parts.filter(Boolean).join(' · ');
}

export function workingText(bot) {
  return `${bot} is working…`;
}

export function workingBlocks(bot) {
  return [{ type: 'context', elements: [{ type: 'mrkdwn', text: `_${workingText(bot)}_` }] }];
}

export function isWorkingLine(message) {
  if (!message?.bot_id) return false;
  const bare = /^_?(\S+) is working…_?$/.exec(message.text ?? '')?.[1];
  return bare !== undefined && [workingText(bare), `_${workingText(bare)}_`].includes(message.text);
}
