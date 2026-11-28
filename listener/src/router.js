import { THREAD_LIMIT } from './config.js';
import { NO_ASK_LINE, formatThread } from './prompt.js';

const STRENGTHS = {
  claude: 'plans, reviews, explanations, work across many files.',
  codex: 'focused code changes and bug fixes.',
  grok: 'current events, web and X research, a second opinion.',
};

export function buildRouterPrompt({ messages, bots }) {
  return [
    'You route the last owner message in a Slack thread to one or more AI assistants.',
    'The assistants and their strengths:',
    ...Object.keys(bots).map((name) => `- ${name}: ${STRENGTHS[name] ?? ''}`.trimEnd()),
    'Pick the assistants that should reply. Pick one unless the owner asks for more.',
    'If the message needs no reply, such as a thanks or a note to self, answer `none`.',
    'Answer with one line only: the names separated by commas, or `none`. Do not use any tool.',
    NO_ASK_LINE,
    '',
    'Thread:',
    ...formatThread(messages.slice(-THREAD_LIMIT), bots),
  ].join('\n');
}

export function parseRoute(text) {
  // The live router gave "ASK: none\n\ncodex" once: the `none` of an ASK line is not a route.
  const answer = (text ?? '').replace(/^\s*ASK:[^\n]*/i, '');
  const words = answer.toLowerCase().split(/[^a-z]+/).filter(Boolean);
  const names = [...new Set(words.filter((w) => Object.hasOwn(STRENGTHS, w)))];
  if (names.length) return names;
  return words.includes('none') ? [] : null;
}

export function fallbackBot(messages, botsByUserId) {
  const last = messages.findLast((m) => botsByUserId[m.user]);
  return last ? botsByUserId[last.user] : 'claude';
}
