function formatThread(messages, bots) {
  const botByUserId = Object.fromEntries(Object.entries(bots).map(([name, id]) => [id, name]));
  return messages.map((m) => `${botByUserId[m.user] ?? (m.bot_id ? 'bot' : 'user')}: ${m.text ?? ''}`);
}

export function buildPrompt({ bot, bots, project, messages, access }) {
  const others = Object.entries(bots)
    .filter(([name]) => name !== bot)
    .map(([name, id]) => `- ${name}: <@${id}>`);
  const accessLine =
    access === 'read-only' ? 'Access: read-only. Do not change files.' : 'Access: full. You may change files.';

  return [
    `You are ${bot}, one of three AI assistants in a Slack channel. Your reply is posted to a Slack thread as the ${bot} bot.`,
    `Project: ${project.name}, root ${project.root}. Read \`.agentic/context.md\` in this folder first, if it exists.`,
    accessLine,
    'To mention another assistant, write its tag:',
    ...others,
    'Mention another assistant only when you need its input.',
    'Reply with the message text only. Keep it short. Use Slack mrkdwn.',
    '',
    'Thread:',
    ...formatThread(messages, bots),
  ].join('\n');
}

export function buildSummaryPrompt(messages, bots) {
  return [
    'Summarise this Slack thread in Markdown with three sections: Topic, Decisions, Open points.',
    'Reply with the Markdown only. Do not change files.',
    '',
    'Thread:',
    ...formatThread(messages, bots),
  ].join('\n');
}
