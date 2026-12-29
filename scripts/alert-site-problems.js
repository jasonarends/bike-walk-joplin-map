const { setAlert } = require('./alert-issue.js');

const MAX_BODY_CHARS = 20000;
const UNFINISHED = ['The check didn’t finish, so the site’s state is unknown.'];

/** Returns the problems the site check reported as JSON, or a single problem when it reported nothing. */
function readProblems(json) {
  return json ? JSON.parse(json) : UNFINISHED;
}

/** Opens or updates an issue listing the problems, and closes it when there are none. Returns what it did. */
function updateAlert(problems, { owner, runUrl }, run) {
  const list = problems.join('\n').replaceAll('`', '’').slice(0, MAX_BODY_CHARS);
  return setAlert({
    label: 'site-problem',
    description: 'The daily check found a problem on the live site',
    title: 'The live site has a problem',
    body: `The daily check of the live site found:\n\n\`\`\`text\n${list}\n\`\`\`\n\nThis issue shows the latest result and closes by itself once the check passes. To check again now, run the \`Site check\` workflow.\n\n[Latest run](${runUrl})`,
    endedComment: 'The check passes again.',
    owner,
    isActive: problems.length > 0,
  }, run);
}

if (require.main === module) {
  const { GITHUB_REPOSITORY_OWNER: owner, PROBLEMS, RUN_URL: runUrl } = process.env;
  console.log(`Alert ${updateAlert(readProblems(PROBLEMS), { owner, runUrl })}`);
}

module.exports = { readProblems, updateAlert };
