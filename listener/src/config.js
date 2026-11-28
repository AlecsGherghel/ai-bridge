export const HOP_CAP = 4;
export const THREAD_LIMIT = 30;
export const RUN_TIMEOUT_MS = 300000;
export const ROUTER_TIMEOUT_MS = 60000;
export const REPLY_LIMIT = 3900;

const REQUIRED = ['SLACK_APP_TOKEN', 'CLAUDE_BOT_TOKEN', 'CODEX_BOT_TOKEN', 'GROK_BOT_TOKEN', 'SLACK_CHANNEL_ID'];
const ACCESS_LEVELS = ['read-only', 'full'];

export function loadConfig(env) {
  const missing = REQUIRED.filter((name) => !env[name]);
  if (missing.length) throw new Error(`Missing env variables: ${missing.join(', ')}`);

  const access = env.ACCESS || 'read-only';
  if (!ACCESS_LEVELS.includes(access)) {
    throw new Error(`ACCESS must be read-only or full, got: ${access}`);
  }

  return {
    appToken: env.SLACK_APP_TOKEN,
    botTokens: { claude: env.CLAUDE_BOT_TOKEN, codex: env.CODEX_BOT_TOKEN, grok: env.GROK_BOT_TOKEN },
    channelId: env.SLACK_CHANNEL_ID,
    access,
  };
}
