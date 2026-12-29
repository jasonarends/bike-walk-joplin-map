const { execFileSync } = require('node:child_process');

const API_URL = 'https://bwj-reports.bwj-reports.workers.dev/reports';
const LABEL = 'reports-waiting';
const BODY = [
  'Community reports are waiting for review, and stay off the map until someone approves them.',
  'To review them, follow [Community reports](../blob/main/README.md#community-reports) in the README.',
  'This issue closes by itself once none are waiting. Don’t post contact details here: this page is public.',
].join('\n\n');

function gh(...args) {
  return execFileSync('gh', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] });
}

async function fetchPending() {
  const response = await fetch(API_URL, { signal: AbortSignal.timeout(20000) });
  if (!response.ok) throw new Error(`The reports service returned HTTP ${response.status}`);
  return (await response.json()).pending;
}

/** Opens an issue when reports are waiting, and closes it when none are. Returns what it did. */
function updateAlert(pending, owner, run = gh) {
  if (!Number.isInteger(pending) || pending < 0) {
    throw new Error('The reports service sent no count of waiting reports. Deploy the Worker, then try again.');
  }
  const open = JSON.parse(run('issue', 'list', '--label', LABEL, '--state', 'open', '--json', 'number'));
  if (pending > 0 && !open.length) {
    const title = pending === 1 ? '1 community report is waiting for review' : `${pending} community reports are waiting for review`;
    run('label', 'create', LABEL, '--force', '--description', 'Community reports need review');
    run('issue', 'create', '--title', title, '--body', BODY, '--label', LABEL, '--assignee', owner);
    return 'opened';
  }
  if (pending === 0 && open.length) {
    for (const { number } of open) run('issue', 'close', String(number), '--comment', 'No reports are waiting.');
    return 'closed';
  }
  return 'unchanged';
}

if (require.main === module) {
  fetchPending().then(pending => {
    console.log(`${pending} waiting; alert ${updateAlert(pending, process.env.GITHUB_REPOSITORY_OWNER)}`);
  });
}

module.exports = { updateAlert };
