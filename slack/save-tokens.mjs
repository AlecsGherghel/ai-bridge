import { chmodSync, copyFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const bot = process.argv[2];
if (!['claude', 'codex', 'grok'].includes(bot)) {
  console.error('usage: node save-tokens.mjs <claude|codex|grok>   (run by `slack deploy`, which sets the token env)');
  process.exit(2);
}
const envFile = fileURLToPath(new URL('../.env', import.meta.url));
if (!existsSync(envFile)) copyFileSync(fileURLToPath(new URL('../.env.example', import.meta.url)), envFile);

const values = { [`${bot.toUpperCase()}_BOT_TOKEN`]: process.env.SLACK_BOT_TOKEN };
if (bot === 'claude') values.SLACK_APP_TOKEN = process.env.SLACK_APP_TOKEN;

let text = readFileSync(envFile, 'utf8');
for (const [name, value] of Object.entries(values)) {
  if (!value) {
    console.error(`${name}: the Slack CLI gave no value`);
    process.exitCode = 1;
    continue;
  }
  const line = new RegExp(`^${name}=.*$`, 'm');
  text = line.test(text) ? text.replace(line, () => `${name}=${value}`) : `${text.trimEnd()}\n${name}=${value}\n`;
  console.log(`${name}: saved to .env`);
}
writeFileSync(envFile, text);
chmodSync(envFile, 0o600);
