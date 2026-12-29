import { stripUnsafeCharacters } from './report.js';

const STATUSES = { approve: 'approved', reject: 'rejected' };

/** Returns the SQL for a moderation command, or null when the command isn't valid. */
export function moderationSql(command, id) {
  if (command === 'list' && id === undefined) {
    return "SELECT * FROM reports WHERE status = 'pending' ORDER BY id";
  }
  if (Object.hasOwn(STATUSES, command) && /^[1-9]\d*$/.test(id ?? '')) {
    return `UPDATE reports SET status = '${STATUSES[command]}' WHERE id = ${id} RETURNING id, status`;
  }
  return null;
}

/** Returns rows as text that is safe to print in a terminal. */
export function formatRows(rows) {
  if (!rows.length) return 'No matching reports.';
  return rows.map(row => Object.entries(row)
    .filter(([, value]) => value !== null && value !== '')
    .map(([field, value]) => `${field}: ${stripUnsafeCharacters(String(value)).replaceAll('\n', '\n    ')}`)
    .join('\n')).join('\n\n');
}
