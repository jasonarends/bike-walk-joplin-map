import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { formatRows, moderationSql } from '../src/moderation.js';
import worker from '../src/index.js';

const SCHEMA = readFileSync(new URL('../migrations/0001_create_reports.sql', import.meta.url), 'utf8');
const PRIVATE = { name: 'Pat Example', email: 'pat@example.com' };
const REPORT = {
  geojson: { type: 'Point', coordinates: [-94.51, 37.08] },
  submission_type: 'problem', mode: 'both', description: 'Fast cars', turnstile_token: 'token', ...PRIVATE,
};

function setUp(t, { check = {}, secret = 'secret' } = {}) {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(SCHEMA);
  const prepare = sql => ({
    bind: (...values) => ({
      all: async () => ({ results: sqlite.prepare(sql).all(...values) }),
      run: async () => sqlite.prepare(sql).run(...values),
    }),
  });
  const verify = t.mock.method(globalThis, 'fetch', async () => Response.json({
    success: true, hostname: 'map.test', action: 'report', ...check,
  }));
  const env = { DB: { prepare }, TURNSTILE_SECRET: secret, TURNSTILE_HOSTNAME: 'map.test', TURNSTILE_ACTION: 'report' };
  const call = (method, path = '/reports', body) => worker.fetch(
    new Request(`https://reports.test${path}`, { method, body: typeof body === 'string' ? body : JSON.stringify(body) }), env,
  );
  return { sqlite, verify, call, env };
}

test('a new report waits for approval, then appears without private fields', async t => {
  const { sqlite, call } = setUp(t);
  const created = await call('POST', '/reports', { ...REPORT, status: 'approved' });
  assert.equal(created.status, 201);
  assert.deepEqual(await created.json(), { status: 'pending' });
  assert.deepEqual(await (await call('GET')).json(), { reports: [], pending: 1 });

  sqlite.exec(moderationSql('approve', '1'));
  const response = await call('GET');
  const body = await response.text();
  assert.equal(JSON.parse(body).pending, 0);
  const [report] = JSON.parse(body).reports;
  assert.deepEqual(Object.keys(report).sort(), ['created_at', 'description', 'geojson', 'id', 'mode', 'severity', 'submission_type']);
  assert.deepEqual(report.geojson, REPORT.geojson);
  for (const value of Object.values(PRIVATE)) assert.ok(!body.includes(value));
  assert.equal(response.headers.get('Access-Control-Allow-Origin'), '*');
  assert.equal(sqlite.prepare('SELECT email FROM reports').get().email, PRIVATE.email);
});

test('counting waiting reports stops at 100', async t => {
  const { sqlite, call } = setUp(t);
  const insert = sqlite.prepare("INSERT INTO reports (geojson, submission_type, mode) VALUES ('{}', 'problem', 'both')");
  for (let i = 0; i < 101; i++) insert.run();
  assert.equal((await (await call('GET')).json()).pending, 100);
});

test('rejected reports stay hidden', async t => {
  const { sqlite, call } = setUp(t);
  await call('POST', '/reports', REPORT);
  sqlite.exec(moderationSql('reject', '1'));
  assert.deepEqual(await (await call('GET')).json(), { reports: [], pending: 0 });
});

test('nothing is stored unless the spam check passes for this site', async t => {
  t.mock.method(console, 'error', () => {});
  const warn = t.mock.method(console, 'warn', () => {});
  const checks = [
    { success: false, 'error-codes': ['invalid-input-secret'] }, { success: 'true' },
    { hostname: 'other.test' }, { action: 'login' }, { action: undefined },
  ];
  for (const check of checks) {
    const { sqlite, call } = setUp(t, { check });
    assert.equal((await call('POST', '/reports', REPORT)).status, 403);
    assert.equal(sqlite.prepare('SELECT count(*) n FROM reports').get().n, 0);
  }
  assert.deepEqual(warn.mock.calls[0].arguments[1], ['invalid-input-secret']);
  const { sqlite, call } = setUp(t, { secret: '' });
  assert.equal((await call('POST', '/reports', { ...REPORT, turnstile_token: undefined })).status, 403);
  assert.equal((await call('POST', '/reports', REPORT)).status, 500);
  assert.equal(sqlite.prepare('SELECT count(*) n FROM reports').get().n, 0);
});

test('stops reading an oversized body early', async t => {
  const { env } = setUp(t);
  let sent = 0;
  const body = new ReadableStream({ pull(c) { sent += 16384; c.enqueue(new Uint8Array(16384)); if (sent > 50e6) c.close(); } });
  const response = await worker.fetch(new Request('https://reports.test/reports', { method: 'POST', body, duplex: 'half' }), env);
  assert.equal(response.status, 400);
  assert.ok(sent < 200_000, `read ${sent} bytes`);
});

test('requests that would skip the cache are refused without reading the database', async t => {
  const { env } = setUp(t);
  env.DB = { prepare: () => assert.fail('read the database') };
  const get = (path, headers) => worker.fetch(new Request(`https://reports.test${path}`, { headers }), env);
  assert.equal((await get('/reports?x=1')).status, 404);
  const names = [
    'x-forwarded-host', 'x-host', 'x-original-url', 'x-rewrite-url', 'forwarded', 'x-forwarded-scheme',
    'x-http-method-override', 'x-http-method', 'x-method-override', 'cloudflare-workers-version-key',
  ];
  for (const name of names) assert.equal((await get('/reports', { [name]: 'a1' })).status, 404, name);
});

test('invalid reports get a reason and never reach the spam check', async t => {
  const { verify, call } = setUp(t);
  for (const body of ['not json', { ...REPORT, mode: 'car' }, 'x'.repeat(65 * 1024)]) {
    const response = await call('POST', '/reports', body);
    assert.equal(response.status, 400);
    assert.ok((await response.json()).error);
  }
  assert.equal(verify.mock.callCount(), 0);
});

test('internal errors do not leak details', async t => {
  const { sqlite, call } = setUp(t);
  t.mock.method(console, 'error', () => {});
  sqlite.exec('DROP TABLE reports');
  const response = await call('GET');
  assert.equal(response.status, 500);
  assert.ok(!/reports|table/i.test(await response.text()));
});

test('other paths and methods are refused', async t => {
  const { call } = setUp(t);
  assert.equal((await call('GET', '/')).status, 404);
  assert.equal((await call('DELETE')).status, 405);
  assert.equal((await call('OPTIONS')).status, 204);
});

test('moderation accepts only known commands and whole-number ids', () => {
  assert.match(moderationSql('list'), /pending/);
  for (const args of [[], ['drop'], ['approve'], ['approve', '1 OR 1=1'], ['reject', '0'], ['toString', '1']]) {
    assert.equal(moderationSql(...args), null);
  }
});

test('moderation output cannot control the terminal', () => {
  const output = formatRows([{ id: 1, description: 'safe\u001b]0;title\u0007\u009b2J\u202e\nsecond', email: null }]);
  assert.equal(output, 'id: 1\ndescription: safe]0;title2J\n    second');
  assert.equal(formatRows([]), 'No matching reports.');
});

test('the moderation command explains itself when used wrongly', () => {
  const result = spawnSync(process.execPath, [new URL('../moderate.js', import.meta.url).pathname], { encoding: 'utf8' });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /Usage/);
});
