import { MENTION } from './mentions.js';

// The owner's global agent rules ask for an `ASK:` first line in terminal replies. A Slack reader does not need it.
export const NO_ASK_LINE = 'Do not start the reply with an `ASK:` line. That rule is for terminal replies, not for Slack.';

const FORMAT_GUIDE = [
  'Reply with the message text only, in standard Markdown. Slack renders it.',
  'Put the answer in the first line.',
  'Keep it short: one to three short paragraphs. Put a blank line between two thoughts.',
  'Use a list for three or more items.',
  'Use **bold** for key names, dates and action items.',
  'Put code in a fenced block with its language.',
  'Use one table at most, and only for small data.',
  'Write each pull request, issue, commit and web page as a Markdown link with its full URL, for example `[#123](https://github.com/org/repo/pull/123)`.',
  'Do not use HTML, images or Slack `*bold*` syntax.',
];

export function formatThread(messages, bots) {
  const botByUserId = Object.fromEntries(Object.entries(bots).map(([name, id]) => [id, name]));
  const named = (text) => text.replace(MENTION, (tag, id) => (botByUserId[id] ? `@${botByUserId[id]}` : tag));
  return messages.map((m) => `${botByUserId[m.user] ?? (m.bot_id ? 'bot' : 'owner')}: ${named(m.text ?? '')}`);
}

export function buildPrompt({ bot, bots, project, messages, access, resumed = false }) {
  const accessLine =
    access === 'read-only' ? 'Access: read-only. Do not change files.' : 'Access: full. You may change files.';
  // A resumed session already holds the instructions and the older messages.
  if (resumed) {
    return [accessLine, 'New messages in the thread since your last reply:', ...formatThread(messages, bots)].join('\n');
  }
  const others = Object.entries(bots)
    .filter(([name]) => name !== bot)
    .map(([name, id]) => `- ${name}: <@${id}>`);

  return [
    `You are ${bot}, one of three AI assistants in a Slack channel. Your reply is posted to a Slack thread as the ${bot} bot.`,
    `Project: ${project.name}, root ${project.root}. Read \`.agentic/context.md\` in this folder first, if it exists.`,
    accessLine,
    `In the thread, \`owner\` is the human who runs this channel, and \`@${bot}\` is you. Address the owner without a tag.`,
    'To mention another assistant, write its tag:',
    ...others,
    'Mention another assistant only when you need its input. Never write your own tag.',
    ...FORMAT_GUIDE,
    NO_ASK_LINE,
    '',
    'Thread:',
    ...formatThread(messages, bots),
  ].join('\n');
}

export function buildSummaryPrompt(messages, bots) {
  return [
    'Summarise this Slack thread in Markdown with three sections: Topic, Decisions, Open points.',
    'Reply with the Markdown only. Do not change files.',
    NO_ASK_LINE,
    '',
    'Thread:',
    ...formatThread(messages, bots),
  ].join('\n');
}
