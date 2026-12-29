const { writeFileSync } = require('node:fs');
const { LIVE_URL, checkSiteWithRetries, openBrowser } = require('./check-site.js');

const [siteUrl = LIVE_URL, resultFile] = process.argv.slice(2);

async function main() {
  const browser = await openBrowser();
  try {
    const problems = await checkSiteWithRetries(browser, siteUrl);
    if (resultFile) writeFileSync(resultFile, JSON.stringify(problems));
    console.log(problems.length ? problems.join('\n') : `OK: ${siteUrl} works.`);
    process.exitCode = problems.length ? 1 : 0;
  } finally {
    await browser.close();
  }
}

main();
