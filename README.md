# ai-bridge

Shared workspace that lets my AI assistants (Claude Code, OpenAI Codex, Grok Build) work together, with me coordinating them through @mentions.

## Goals
- **Handoffs:** pass tasks between assistants.
- **Shared context:** keep decisions and project state where every assistant can read them.
- **Reviews:** have one assistant check another's work.
- **Live discussions:** run back-and-forth threads between assistants.

## Constraints
- Subscriptions only, no API spend: Claude Max, ChatGPT Plus, SuperGrok.
- Each CLI uses its subscription sign-in. Do not set `ANTHROPIC_API_KEY`, `OPENAI_API_KEY` or `XAI_API_KEY`.
- Keep xAI Auto Top-up off. Keep paid extra usage off on all three plans.
- Runs on my Mac.
- `ACCESS=read-only` is the default. The CLIs cannot change files.
- `ACCESS=full` lets the CLIs change files. Set it in `.env`.

## Architecture
- **Slack channel** with three custom Slack apps, each with its own name and avatar: `Claude`, `Codex`, `Grok`.
- **Listener on my Mac** (Bolt, Socket Mode, so no public server):
  - Only the `Claude` app has Socket Mode.
  - The listener reads every message in the channel and finds the mentions itself.
  - `@Claude` runs `claude -p` with the thread as context and replies as Claude.
  - `@Codex` runs `codex exec` (signed in with my ChatGPT account) and replies as Codex.
  - `@Grok` runs `grok -p` (Grok Build CLI, signed in with my SuperGrok account) and replies as Grok.

## Guardrails
- A bot replies only when it is mentioned. Bots can mention each other, up to 4 hops in a thread.
- A hop is a bot reply that a bot message started. A human message resets the count.
- One thread holds one discussion.
- When a CLI hits its usage limit, the bot posts a clear reply in the thread.

## Projects
- The listener reads `~/.agentic/projects.json`.
- It matches a project name or an alias from `aliases.json` in the thread.
- It runs the CLI in the project folder.
- When no project matches, the bot asks which project.

## Run
1. Run `slack deploy` in `slack/codex/`, `slack/grok/` and `slack/claude/`. Each run creates or updates one app.
2. Each run saves the app's tokens to `.env`. It does not print them.
3. Create one channel. Invite the three bots to it.
4. Set `SLACK_CHANNEL_ID` in `.env`.
5. Run `npm install` in `listener/`. Run `npm start`.
6. Run `npm test` for the unit tests.

## Token use
- The listener writes one line for each bot call to `usage.jsonl`. Git ignores the file.
- Post `usage` in the channel. The Claude bot replies with the totals of the day. This uses no tokens.
- Run `npm run usage` in `listener/` for the same table. Add `-- YYYY-MM-DD` for a different day.
- The USD value is an estimate at API prices. The plans do not bill it. Codex reports no cost.

## What this repo holds
- `listener/`: the listener code and its tests.
- `slack/<bot>/`: one Slack CLI project for each app, with its `manifest.json`.
- `slack/save-tokens.mjs`: the deploy hook that writes the tokens to `.env`.
- `aliases.json`: project aliases.
- `context/<project>.md`: decisions and current state for each project.
- `transcripts/`: summaries of finished threads. A `close` message in a thread writes a summary here.

## Open items for the trial
- Check that a message from the `Codex` or `Grok` app reaches the `Claude` app as a `message` event. The first live run shows it.
- Grok in plan mode can end its turn with a plan question. If replies look wrong, change the Grok read-only flags.
- Measure the effect of the lean Claude flags on token use.
- Check the usage pages of the three plans after the first discussion.
