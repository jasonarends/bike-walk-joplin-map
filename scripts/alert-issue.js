const { execFileSync } = require('node:child_process');

function gh(...args) {
  return execFileSync('gh', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] });
}

/**
 * Keeps one open issue per label while an alert is active, and closes it when the alert ends.
 * An open issue gets the latest body without a new notification. Returns what it did.
 */
function setAlert({ label, description, title, body, endedComment, owner, isActive }, run = gh) {
  const open = JSON.parse(run('issue', 'list', '--label', label, '--state', 'open', '--json', 'number,body'));
  if (isActive && !open.length) {
    run('label', 'create', label, '--force', '--description', description);
    run('issue', 'create', '--title', title, '--body', body, '--label', label, '--assignee', owner);
    return 'opened';
  }
  if (isActive) {
    if (open[0].body === body) return 'unchanged';
    run('issue', 'edit', String(open[0].number), '--body', body);
    return 'updated';
  }
  for (const { number } of open) run('issue', 'close', String(number), '--comment', endedComment);
  return open.length ? 'closed' : 'unchanged';
}

module.exports = { setAlert };
