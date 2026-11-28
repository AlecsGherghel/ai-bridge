import { cutReply, toMrkdwn } from './reply.js';
import { formatSummary, summaryRows, USD_NOTE } from './usage.js';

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

function mrkdwnSection(text) {
  return { type: 'section', text: { type: 'mrkdwn', text } };
}

export function replyMessage({ markdown, footer }) {
  return { text: cutReply(toMrkdwn(markdown)), blocks: replyBlocks(cutReply(markdown), footer) };
}

export function noticeMessage(text) {
  return { text, blocks: [mrkdwnSection(text)] };
}

export function errorMessage(reason) {
  return { text: `Run failed: ${reason}`, blocks: [mrkdwnSection(`*Run failed*\n${reason}`)] };
}

export function workingMessage(bot) {
  return { text: workingText(bot), blocks: workingBlocks(bot) };
}

export function usageMessage(byBot, day) {
  const text = formatSummary(byBot, day);
  if (!Object.keys(byBot).length) return noticeMessage(text);
  const { header, rows } = summaryRows(byBot);
  const row = (cells) => `| ${cells.join(' | ')} |`;
  const table = [row(header), row(header.map(() => '---')), ...rows.map(row)];
  return {
    text,
    blocks: [
      { type: 'markdown', text: [`**Token use on ${day}**`, '', ...table].join('\n') },
      { type: 'context', elements: [{ type: 'mrkdwn', text: USD_NOTE }] },
    ],
  };
}
