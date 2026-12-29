const { existsSync, readFileSync } = require('node:fs');
const { setAlert } = require('./alert-issue.js');

const MAX_BODY_CHARS = 20000;
const UNFINISHED = ['The check didn’t finish, so the site’s state is unknown.'];

/** Returns the problems saved by the site check, or a single problem when it saved none. */
function readProblems(resultFile) {
  return existsSync(resultFile) ? JSON.parse(readFileSync(resultFile, 'utf8')) : UNFINISHED;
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
  const { GITHUB_REPOSITORY_OWNER: owner, RUN_URL: runUrl } = process.env;
  console.log(`Alert ${updateAlert(readProblems(process.argv[2]), { owner, runUrl })}`);
}

module.exports = { readProblems, updateAlert };
