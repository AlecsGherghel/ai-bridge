import { MENTION } from './mentions.js';

// The owner's global agent rules ask for an `ASK:` first line in terminal replies. A Slack reader does not need it.
export const NO_ASK_LINE = 'Do not start the reply with an `ASK:` line. That rule is for terminal replies, not for Slack.';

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
    'Reply with the message text only. Keep it short. Use Markdown.',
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
