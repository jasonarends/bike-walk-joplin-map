import { execFileSync } from 'node:child_process';

const STATUSES = { approve: 'approved', reject: 'rejected' };
const USAGE = 'Usage: npm run moderate -- list | approve ID | reject ID  (add --local for the local database)';

/** Returns the SQL for a moderation command, or null when the command isn't valid. */
export function moderationSql(command, id) {
  if (command === 'list' && id === undefined) {
    return "SELECT id, created_at, submission_type, mode, description, geojson FROM reports WHERE status = 'pending' ORDER BY id";
  }
  if (Object.hasOwn(STATUSES, command) && /^[1-9]\d*$/.test(id ?? '')) {
    return `UPDATE reports SET status = '${STATUSES[command]}' WHERE id = ${id} RETURNING id, status`;
  }
  return null;
}

if (import.meta.main ?? process.argv[1] === import.meta.filename) {
  const args = process.argv.slice(2);
  const target = args.includes('--local') ? '--local' : '--remote';
  const sql = moderationSql(...args.filter(arg => arg !== '--local'));
  if (!sql) {
    console.error(USAGE);
    process.exit(1);
  }
  execFileSync('npx', ['wrangler', 'd1', 'execute', 'bwj-reports', target, '--command', sql], { stdio: 'inherit' });
}
