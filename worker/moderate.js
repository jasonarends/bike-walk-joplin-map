import { execFileSync } from 'node:child_process';
import { formatRows, moderationSql } from './src/moderation.js';

const USAGE = 'Usage: npm run moderate -- list | approve ID | reject ID  (add --local for the local database)';

const args = process.argv.slice(2);
const target = args.includes('--local') ? '--local' : '--remote';
const sql = moderationSql(...args.filter(arg => arg !== '--local'));
if (!sql) {
  console.error(USAGE);
  process.exit(1);
}
const output = execFileSync(
  'npx', ['--no-install', 'wrangler', 'd1', 'execute', 'bwj-reports', target, '--json', '--command', sql],
  { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] },
);
console.log(formatRows(JSON.parse(output)[0].results));
