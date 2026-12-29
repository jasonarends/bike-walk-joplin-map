const { appendFileSync } = require('node:fs');
const { LIVE_URL, checkSiteWithRetries, openBrowser } = require('./check-site.js');

const [siteUrl = LIVE_URL] = process.argv.slice(2);
const { GITHUB_OUTPUT } = process.env;

async function main() {
  const browser = await openBrowser();
  try {
    const problems = await checkSiteWithRetries(browser, siteUrl);
    if (GITHUB_OUTPUT) appendFileSync(GITHUB_OUTPUT, `problems=${JSON.stringify(problems)}\n`);
    console.log(problems.length ? problems.join('\n') : `OK: ${siteUrl} works.`);
    process.exitCode = problems.length ? 1 : 0;
  } finally {
    await browser.close();
  }
}

main();
