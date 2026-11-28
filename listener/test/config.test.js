import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadConfig } from '../src/config.js';

const env = {
  SLACK_APP_TOKEN: 'xapp-1',
  CLAUDE_BOT_TOKEN: 'xoxb-c',
  CODEX_BOT_TOKEN: 'xoxb-o',
  GROK_BOT_TOKEN: 'xoxb-g',
  SLACK_CHANNEL_ID: 'C1',
};

test('names every missing variable in one error', () => {
  assert.throws(
    () => loadConfig({ CODEX_BOT_TOKEN: 'x' }),
    (err) => {
      for (const name of ['SLACK_APP_TOKEN', 'CLAUDE_BOT_TOKEN', 'GROK_BOT_TOKEN', 'SLACK_CHANNEL_ID']) {
        assert.match(err.message, new RegExp(name));
      }
      assert.doesNotMatch(err.message, /CODEX_BOT_TOKEN/);
      return true;
    },
  );
});

test('ACCESS defaults to read-only and maps the tokens', () => {
  assert.deepEqual(loadConfig(env), {
    appToken: 'xapp-1',
    botTokens: { claude: 'xoxb-c', codex: 'xoxb-o', grok: 'xoxb-g' },
    channelId: 'C1',
    access: 'read-only',
  });
  assert.equal(loadConfig({ ...env, ACCESS: 'full' }).access, 'full');
});

test('a bad ACCESS throws', () => {
  assert.throws(() => loadConfig({ ...env, ACCESS: 'admin' }), /ACCESS/);
});
