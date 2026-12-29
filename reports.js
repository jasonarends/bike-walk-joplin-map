/** Talks to the community reports service and its Turnstile spam check. */
const Reports = (() => {
  const API_URL = 'https://bwj-reports.PENDING.workers.dev/reports';
  const TURNSTILE_SITE_KEY = 'PENDING';
  const SUBMIT_TIMEOUT_MS = 20000;
  let widgetId = null;
  let pendingRender = null;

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

  /** Shows the spam check inside container, waiting for its script if it is still loading. */
  function startSpamCheck(container) {
    stopSpamCheck();
    const render = () => {
      widgetId = turnstile.render(container, { sitekey: TURNSTILE_SITE_KEY, theme: 'dark', size: 'flexible' });
    };
    if (window.turnstile) { render(); return; }
    pendingRender = render;
    document.getElementById('turnstile-script').addEventListener('load', runPendingRender, { once: true });
  }

  function runPendingRender() {
    pendingRender?.();
    pendingRender = null;
  }

  /** Removes the spam check, if one is showing. */
  function stopSpamCheck() {
    if (widgetId !== null) turnstile.remove(widgetId);
    widgetId = null;
    pendingRender = null;
  }

  function spamCheckToken() {
    if (widgetId === null) throw failure('The spam check did not load. Reload the page and try again.');
    const token = turnstile.getResponse(widgetId);
    if (!token) throw failure('Wait for the spam check to finish, then try again.');
    return token;
  }

  /** Sends a report for review; a rejected promise may carry a userMessage to show. */
  async function submit(report) {
    const turnstile_token = spamCheckToken();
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
      if (widgetId !== null) turnstile.reset(widgetId);
      throw err;
    }
  }

  return { fetchApproved, startSpamCheck, stopSpamCheck, submit };
})();
