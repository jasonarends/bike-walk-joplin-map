import { InvalidReport, parseReport } from './report.js';

const MAX_BODY_BYTES = 64 * 1024;
const MAX_REPORTS = 1000;
const MAX_PENDING_COUNT = 100;
const SITEVERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';
const HEADERS_THAT_SPLIT_THE_CACHE = [
  'x-forwarded-host', 'x-host', 'x-original-url', 'x-rewrite-url', 'forwarded',
  'x-http-method-override', 'x-http-method', 'x-method-override', 'cloudflare-workers-version-key',
];
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Access-Control-Max-Age': '86400',
};

function json(body, status = 200, headers = {}) {
  return Response.json(body, { status, headers: { ...CORS, 'Cache-Control': 'no-store', ...headers } });
}

async function countPending(env) {
  const { results } = await env.DB.prepare(
    'SELECT count(*) AS pending FROM (SELECT 1 FROM reports WHERE status = ? LIMIT ?)',
  ).bind('pending', MAX_PENDING_COUNT).all();
  return results[0].pending;
}

async function listApproved(env) {
  const { results } = await env.DB.prepare(
    `SELECT id, created_at, geojson, submission_type, mode, severity, description
     FROM reports WHERE status = 'approved' ORDER BY id DESC LIMIT ?`,
  ).bind(MAX_REPORTS).all();
  const reports = results.map(row => ({ ...row, geojson: JSON.parse(row.geojson) }));
  const pending = await countPending(env);
  return json({ reports, pending }, 200, { 'Cache-Control': 'public, max-age=60, stale-if-error=0' });
}

async function isHuman(token, request, env) {
  if (typeof token !== 'string' || !token) return false;
  if (!env.TURNSTILE_SECRET) throw new Error('TURNSTILE_SECRET is not set. Run: npx wrangler secret put TURNSTILE_SECRET');
  const response = await fetch(SITEVERIFY_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      secret: env.TURNSTILE_SECRET,
      response: token,
      remoteip: request.headers.get('CF-Connecting-IP') ?? undefined,
    }),
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) throw new Error(`Turnstile returned HTTP ${response.status}`);
  const result = await response.json();
  const passed = result.success === true
    && result.hostname === env.TURNSTILE_HOSTNAME
    && (result.action ?? '') === env.TURNSTILE_ACTION;
  if (!passed) console.warn('Spam check failed', result['error-codes'], result.hostname, result.action);
  return passed;
}

async function readLimited(request) {
  if (Number(request.headers.get('Content-Length')) > MAX_BODY_BYTES) throw new InvalidReport('That report is too large.');
  const decoder = new TextDecoder();
  let size = 0;
  let body = '';
  for await (const chunk of request.body ?? []) {
    size += chunk.byteLength;
    if (size > MAX_BODY_BYTES) throw new InvalidReport('That report is too large.');
    body += decoder.decode(chunk, { stream: true });
  }
  return body + decoder.decode();
}

async function readJson(request) {
  const body = await readLimited(request);
  try {
    return JSON.parse(body);
  } catch {
    throw new InvalidReport('The report is not valid.');
  }
}

async function createReport(request, env) {
  const input = await readJson(request);
  const report = parseReport(input);
  if (!await isHuman(input.turnstile_token, request, env)) {
    return json({ error: 'The spam check did not pass. Try again.' }, 403);
  }
  const columns = Object.keys(report);
  await env.DB.prepare(
    `INSERT INTO reports (${columns.join(', ')}) VALUES (${columns.map(() => '?').join(', ')})`,
  ).bind(...Object.values(report)).run();
  return json({ status: 'pending' }, 201);
}

/** Returns true if a request could skip the shared cached copy and force a database read. */
function avoidsCache(request) {
  const scheme = request.headers.get('x-forwarded-scheme');
  return new URL(request.url).search !== ''
    || HEADERS_THAT_SPLIT_THE_CACHE.some(name => request.headers.has(name))
    || (scheme !== null && !['http', 'https'].includes(scheme));
}

async function route(request, env) {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
  if (new URL(request.url).pathname !== '/reports' || avoidsCache(request)) return json({ error: 'Not found' }, 404);
  if (request.method === 'GET') return listApproved(env);
  if (request.method === 'POST') return createReport(request, env);
  return json({ error: 'Method not allowed' }, 405, { Allow: 'GET, POST, OPTIONS' });
}

export default {
  async fetch(request, env) {
    try {
      return await route(request, env);
    } catch (err) {
      if (err instanceof InvalidReport) return json({ error: err.message }, 400);
      console.error(err);
      return json({ error: 'Something went wrong. Try again later.' }, 500);
    }
  },
};
