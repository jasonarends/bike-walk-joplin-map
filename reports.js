/** Talks to the community reports service and its Turnstile spam check. */
const Reports = (() => {
  const API_URL = 'https://bwj-reports.bwj-reports.workers.dev/reports';
  const TURNSTILE_SITE_KEY = '0x4AAAAAAHG2gaSAFOCx3iZS';
  const SUBMIT_TIMEOUT_MS = 20000;
  const SPAM_CHECK_TIMEOUT_MS = 15000;
  const SPAM_CHECK_POLL_MS = 200;
  const SPAM_CHECK_FAILED = 'The spam check isn’t working. Turn off any ad blocker for this site and check your connection. If that doesn’t help, reload the page.';
  const SPAM_CHECK_NEEDS_CLICK = 'Tick the box to show you’re a person. Your report then sends by itself.';
  const SPAM_CHECK_UNFINISHED = 'Finish the spam check above, then send again.';
  let check = null;
  let scriptFailed = false;

  document.getElementById('turnstile-script').addEventListener('load', () => check?.render());
  document.getElementById('turnstile-script').addEventListener('error', () => {
    scriptFailed = true;
    check?.showMessage(SPAM_CHECK_FAILED);
  });

  function failure(userMessage) {
    return Object.assign(new Error(userMessage), { userMessage });
  }

  /** Returns the approved reports, newest first. */
  async function fetchApproved(signal) {
    const response = await fetch(API_URL, { signal });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const { reports } = await response.json();
    if (!Array.isArray(reports)) throw new Error('Response has no reports');
    return reports;
  }

  /**
   * Shows a new spam check inside container. Calls showMessage with text when the visitor needs to
   * act, and with an empty string once the check passes.
   */
  function startSpamCheck(container, showMessage) {
    stopSpamCheck();
    const current = { widgetId: null, needsClick: false, failed: false, container, showMessage };
    current.render = () => {
      current.widgetId = turnstile.render(container, {
        sitekey: TURNSTILE_SITE_KEY,
        action: 'report',
        theme: 'dark',
        size: 'flexible',
        callback: () => { current.failed = false; showMessage(''); },
        'before-interactive-callback': () => { current.needsClick = true; },
        'after-interactive-callback': () => { current.needsClick = false; },
        'error-callback': () => {
          current.failed = true;
          current.needsClick = false;
          showMessage(SPAM_CHECK_FAILED);
          return true;
        },
      });
    };
    check = current;
    if (window.turnstile) current.render();
    else if (scriptFailed) showMessage(SPAM_CHECK_FAILED);
  }

  /** Removes the spam check, if one is showing. */
  function stopSpamCheck() {
    if (check && check.widgetId !== null) turnstile.remove(check.widgetId);
    check = null;
  }

  function askForClick(current) {
    current.showMessage(SPAM_CHECK_NEEDS_CLICK);
    current.container.focus({ preventScroll: true });
    current.container.scrollIntoView({ block: 'center' });
  }

  function throwIfClosed(current) {
    if (check !== current) throw Object.assign(new Error('The form was closed'), { cancelled: true });
  }

  async function waitForToken(current) {
    let deadline = Date.now() + SPAM_CHECK_TIMEOUT_MS;
    let asked = false;
    while (!scriptFailed && Date.now() < deadline) {
      throwIfClosed(current);
      const token = current.widgetId !== null && turnstile.getResponse(current.widgetId);
      if (token) return token;
      if (current.needsClick) {
        deadline = Date.now() + SPAM_CHECK_TIMEOUT_MS;
        if (!asked) askForClick(current);
        asked = true;
      }
      await new Promise(resolve => setTimeout(resolve, SPAM_CHECK_POLL_MS));
    }
    const isBroken = scriptFailed || current.failed || current.widgetId === null;
    const message = isBroken ? SPAM_CHECK_FAILED : SPAM_CHECK_UNFINISHED;
    throwIfClosed(current);
    current.showMessage(message);
    throw failure(message);
  }

  /**
   * Sends a report for review once the spam check passes. A rejection carries a userMessage to
   * show when there is one, or cancelled when the form was closed before anything was sent.
   */
  async function submit(report) {
    const current = check;
    const turnstile_token = await waitForToken(current);
    try {
      const response = await fetch(API_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...report, turnstile_token }),
        signal: AbortSignal.timeout(SUBMIT_TIMEOUT_MS),
      });
      if (response.ok) return;
      const { error } = await response.json().catch(() => ({}));
      throw error ? failure(error) : new Error(`HTTP ${response.status}`);
    } catch (err) {
      if (check === current) turnstile.reset(current.widgetId);
      throw err;
    }
  }

  return { fetchApproved, startSpamCheck, stopSpamCheck, submit };
})();
