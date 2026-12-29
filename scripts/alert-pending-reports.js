const { setAlert } = require('./alert-issue.js');

const API_URL = 'https://bwj-reports.bwj-reports.workers.dev/reports';
const LABEL = 'reports-waiting';
const TITLE = 'Community reports are waiting for review';
const BODY = [
  'Community reports are waiting for review, and stay off the map until someone approves them.',
  'To review them, follow [Community reports](https://github.com/jasonarends/bike-walk-joplin-map/blob/main/README.md#community-reports) in the README.',
  'This issue closes by itself once none are waiting. Don’t post contact details here: this page is public.',
].join('\n\n');

async function fetchPending() {
  const response = await fetch(API_URL, { signal: AbortSignal.timeout(20000) });
  if (!response.ok) throw new Error(`The reports service returned HTTP ${response.status}`);
  return (await response.json()).pending;
}

/** Opens an issue when reports are waiting, and closes it when none are. Returns what it did. */
function updateAlert(pending, owner, run) {
  if (!Number.isInteger(pending) || pending < 0) {
    throw new Error('The reports service sent no count of waiting reports. Deploy the Worker, then try again.');
  }
  return setAlert({
    label: LABEL,
    description: 'Community reports need review',
    title: TITLE,
    body: BODY,
    endedComment: 'No reports are waiting.',
    owner,
    isActive: pending > 0,
  }, run);
}

if (require.main === module) {
  fetchPending().then(pending => {
    console.log(`${pending} waiting; alert ${updateAlert(pending, process.env.GITHUB_REPOSITORY_OWNER)}`);
  });
}

module.exports = { BODY, updateAlert };
