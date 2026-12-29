/** Talks to the community reports service and its Turnstile spam check. */
const Reports = (() => {
  const API_URL = 'https://bwj-reports.PENDING.workers.dev/reports';
  const TURNSTILE_SITE_KEY = 'PENDING';
  const SUBMIT_TIMEOUT_MS = 20000;
  const SPAM_CHECK_TIMEOUT_MS = 15000;
  const SPAM_CHECK_POLL_MS = 200;
  const SPAM_CHECK_FAILED = 'The spam check isn’t working. Turn off any ad blocker for this site and check your connection. If that doesn’t help, reload the page.';
  let check = null;
  let scriptFailed = false;

  document.getElementById('turnstile-script').addEventListener('load', () => check?.render());
  document.getElementById('turnstile-script').addEventListener('error', () => {
    scriptFailed = true;
    check?.onFailure(SPAM_CHECK_FAILED);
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

  /** Shows a new spam check inside container; onFailure receives a message to show if it can't run. */
  function startSpamCheck(container, onFailure) {
    stopSpamCheck();
    check = {
      widgetId: null,
      onFailure,
      render() {
        this.widgetId = turnstile.render(container, {
          sitekey: TURNSTILE_SITE_KEY,
          action: 'report',
          theme: 'dark',
          size: 'flexible',
          'error-callback': () => { onFailure(SPAM_CHECK_FAILED); return true; },
        });
      },
    };
    if (window.turnstile) check.render();
    else if (scriptFailed) onFailure(SPAM_CHECK_FAILED);
  }

  /** Removes the spam check, if one is showing. */
  function stopSpamCheck() {
    if (check && check.widgetId !== null) turnstile.remove(check.widgetId);
    check = null;
  }

  async function waitForToken(current) {
    const deadline = Date.now() + SPAM_CHECK_TIMEOUT_MS;
    while (!scriptFailed && Date.now() < deadline) {
      if (check !== current) throw Object.assign(new Error('The form was closed'), { cancelled: true });
      const token = current.widgetId !== null && turnstile.getResponse(current.widgetId);
      if (token) return token;
      await new Promise(resolve => setTimeout(resolve, SPAM_CHECK_POLL_MS));
    }
    throw failure(SPAM_CHECK_FAILED);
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
