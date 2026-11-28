import { readFileSync } from 'node:fs';
import { isBotMessage } from './hops.js';

export function loadProjects(file) {
  const { projects } = JSON.parse(readFileSync(file, 'utf8'));
  return projects.map(({ name, root }) => ({ name, root }));
}

export function matchProject(text, projects, aliases) {
  const tokens = new Set((text ?? '').toLowerCase().split(/[^\p{L}\p{N}_-]+/u).filter(Boolean));
  const byName = new Map(projects.map((p) => [p.name.toLowerCase(), p]));

  const matches = projects.filter((p) => tokens.has(p.name.toLowerCase()));
  for (const [alias, name] of Object.entries(aliases)) {
    const project = byName.get(name.toLowerCase());
    if (project && tokens.has(alias.toLowerCase())) matches.push(project);
  }

  if (!matches.length) return null;
  return matches.reduce((best, p) => (p.name.length > best.name.length ? p : best));
}

export function projectForThread(messages, botUserIds, projects, aliases) {
  for (const message of messages) {
    if (isBotMessage(message, botUserIds)) continue;
    const project = matchProject(message.text, projects, aliases);
    if (project) return project;
  }
  return null;
}
