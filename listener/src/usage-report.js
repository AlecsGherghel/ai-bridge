import { fileURLToPath } from 'node:url';
import { formatSummary, localDay, readUsage, summarize } from './usage.js';

const day = process.argv[2] ?? localDay();
if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) {
  console.error('usage: npm run usage [-- YYYY-MM-DD]');
  process.exit(2);
}
const file = fileURLToPath(new URL('../../usage.jsonl', import.meta.url));
console.log(formatSummary(summarize(await readUsage(file), day), day).replaceAll('```\n', ''));
