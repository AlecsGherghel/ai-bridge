import { appendFile, readFile } from 'node:fs/promises';

export function localDay(date = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export async function appendUsage(file, record) {
  await appendFile(file, `${JSON.stringify({ day: localDay(), at: new Date().toISOString(), ...record })}\n`);
}

export async function readUsage(file) {
  const text = await readFile(file, 'utf8').catch(() => '');
  // A crash during an append can leave a partial line. One bad line must not hide the other records.
  return text.split('\n').flatMap((line) => {
    try {
      return line ? [JSON.parse(line)] : [];
    } catch {
      return [];
    }
  });
}

export function summarize(records, day) {
  const byBot = {};
  for (const r of records) {
    if (r.day !== day) continue;
    const row = (byBot[r.bot] ??= { calls: 0, input: 0, cached: 0, output: 0, costUsd: 0, seconds: 0 });
    row.calls += 1;
    row.input += r.input ?? 0;
    row.cached += r.cached ?? 0;
    row.output += r.output ?? 0;
    row.costUsd += r.costUsd ?? 0;
    row.seconds += r.seconds ?? 0;
  }
  return byBot;
}

export const USD_NOTE = 'The USD value is an estimate at API prices. Codex reports no cost.';

export function summaryRows(byBot) {
  const n = (value) => value.toLocaleString('en-US');
  const header = ['bot', 'calls', 'input', 'cached', 'output', 'est. USD', 'seconds'];
  const rows = Object.keys(byBot).sort().map((bot) => {
    const r = byBot[bot];
    return [bot, n(r.calls), n(r.input), n(r.cached), n(r.output), r.costUsd ? r.costUsd.toFixed(2) : '-', n(r.seconds)];
  });
  return { header, rows };
}

export function formatSummary(byBot, day) {
  if (!Object.keys(byBot).length) return `No bot calls on ${day}.`;
  const { header, rows } = summaryRows(byBot);
  const widths = header.map((h, i) => Math.max(h.length, ...rows.map((row) => row[i].length)));
  const line = (cells) => cells.map((cell, i) => (i ? cell.padStart(widths[i]) : cell.padEnd(widths[i]))).join('  ');
  return [`Token use on ${day}`, '```', line(header), ...rows.map(line), '```',
    USD_NOTE].join('\n');
}
