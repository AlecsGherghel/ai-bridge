# ai-bridge

Shared workspace that lets my AI assistants (Claude Code, OpenAI Codex, Grok Build) work together, with me coordinating them through @mentions or a router.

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

## Router
- An owner message with no bot mention goes to the router. `close` and `usage` do not.
- The router is one short `claude -p --model haiku` call. It reads the thread and picks claude, codex, grok, or none.
- The router does not post its choice. The listener log has one `route` line for each choice.
- When the router fails or gives no valid name, the bot that replied last runs. With no bot reply, claude runs.
- When the thread names no project, Claude asks which project. The router does not run.
- A bot message never goes to the router. A mention still goes direct to the bot.

## Thread sessions
- Each bot keeps one CLI session for each thread. `sessions.json` at the repo root holds them. Git ignores the file.
- The first run of a bot in a thread gets the full prompt with the last 30 messages.
- A later run resumes the session. It gets only the messages since its last reply.
- A change of project starts a new session.
- When the CLI no longer holds the session, the bot runs once more in a new session with the full prompt.
- Any other resume failure, such as a timeout or a usage limit, posts the failure and does not run again.
- A resumed `codex exec resume` run keeps its sandbox through `-c sandbox_mode=...`. A read-only resume cannot write files (checked 2026-11-29).
- Delete `sessions.json` to start all threads fresh.

## Guardrails
- A bot replies when a message mentions it, or when the router picks it for an owner message.
- Bots can mention each other, up to 4 hops in a thread.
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

## Reply format
Every Slack message goes through one send path: a builder in `listener/src/blocks.js` makes `{ text, blocks }`, and `send` in `app.js` is the only `chat.postMessage` call. A test enforces this.
- Reply: a Block Kit `markdown` block, so Slack renders standard Markdown, and a `context` footer with the project, the run time, the tokens and whether the session resumed. The `text` field keeps the plain mrkdwn reply for notifications and for the prompts.
- Links: the listener reads the GitHub remote of the project and turns each bare `#123` in a reply into a link to that pull request or issue. It skips code and text that is already a link.
- Notice (`Which project?`, hop cap, transcript saved): one `section` block.
- Error: a `section` block with `*Run failed*` on the first line and the reason below it.
- Usage: a Markdown table in a `markdown` block, with a `context` note on the USD estimate.
- Working: while a bot runs, it posts a `<bot> is working…` line. The listener deletes that line, then posts the reply as a new message.

The first prompt of each session holds a short Slack format guide. The bot writes standard Markdown, answers in the first line, and keeps the reply short. A resumed session already holds the guide.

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
- Grok read-only runs use `--always-approve --sandbox read-only` and deny rules for `git push` and `gh` writes. The deny list does not cover every outbound command.
- `gh` has no token inside the Grok read-only sandbox, because the sandbox blocks the keychain. Grok cannot read a pull request with `gh` until a token reaches it another way.
- Measure the effect of the lean Claude flags on token use.
- Check the usage pages of the three plans after the first discussion.
