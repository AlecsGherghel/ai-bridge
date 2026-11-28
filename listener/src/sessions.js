import { readFile, rename, writeFile } from 'node:fs/promises';
import { THREAD_LIMIT } from './config.js';
import { buildPrompt } from './prompt.js';

export function replyRuns({ bot, bots, project, messages, stored, access }) {
  const fresh = {
    prompt: buildPrompt({ bot, bots, project, messages: messages.slice(-THREAD_LIMIT), access }),
    session: { resume: false },
  };
  if (!stored?.sessionId || stored.project !== project.name) return { fresh };
  // The session already holds this bot's own replies.
  const delta = messages.filter((m) => Number(m.ts) > Number(stored.seenTs) && m.user !== bots[bot]);
  const resumed = {
    prompt: buildPrompt({ bot, bots, project, messages: delta.slice(-THREAD_LIMIT), access, resumed: true }),
    session: { id: stored.sessionId, resume: true },
  };
  return { resumed, fresh };
}

export async function loadSessions(file) {
  const text = await readFile(file, 'utf8').catch((err) => {
    if (err.code === 'ENOENT') return '{}';
    throw err;
  });
  try {
    return new Map(Object.entries(JSON.parse(text)));
  } catch (err) {
    // A lost store only costs one full prompt for each thread. It must not stop the listener.
    console.error(`Ignored ${file}: ${err.message}`);
    return new Map();
  }
}

export async function saveSessions(file, map) {
  // Write then rename, so a crash mid-write cannot leave a partial file.
  const tmp = `${file}.tmp`;
  await writeFile(tmp, `${JSON.stringify(Object.fromEntries(map), null, 2)}\n`);
  await rename(tmp, file);
}
