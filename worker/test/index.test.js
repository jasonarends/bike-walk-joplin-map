import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { moderationSql } from '../moderate.js';
import worker from '../src/index.js';

const SCHEMA = readFileSync(new URL('../migrations/0001_create_reports.sql', import.meta.url), 'utf8');
const PRIVATE = { name: 'Pat Example', email: 'pat@example.com' };
const REPORT = {
  geojson: { type: 'Point', coordinates: [-94.51, 37.08] },
  submission_type: 'problem', mode: 'both', description: 'Fast cars', turnstile_token: 'token', ...PRIVATE,
};

function setUp(t, { human = true, secret = 'secret' } = {}) {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(SCHEMA);
  const prepare = sql => ({
    bind: (...values) => ({
      all: async () => ({ results: sqlite.prepare(sql).all(...values) }),
      run: async () => sqlite.prepare(sql).run(...values),
    }),
  });
  const verify = t.mock.method(globalThis, 'fetch', async () => Response.json({ success: human }));
  const env = { DB: { prepare }, TURNSTILE_SECRET: secret };
  const call = (method, path = '/reports', body) => worker.fetch(
    new Request(`https://reports.test${path}`, { method, body: typeof body === 'string' ? body : JSON.stringify(body) }), env,
  );
  return { sqlite, verify, call };
}

test('a new report waits for approval, then appears without private fields', async t => {
  const { sqlite, call } = setUp(t);
  const created = await call('POST', '/reports', { ...REPORT, status: 'approved' });
  assert.equal(created.status, 201);
  assert.deepEqual(await created.json(), { status: 'pending' });
  assert.deepEqual((await (await call('GET')).json()).reports, []);

  sqlite.exec(moderationSql('approve', '1'));
  const response = await call('GET');
  const body = await response.text();
  const [report] = JSON.parse(body).reports;
  assert.deepEqual(Object.keys(report).sort(), ['created_at', 'description', 'geojson', 'id', 'mode', 'severity', 'submission_type']);
  assert.deepEqual(report.geojson, REPORT.geojson);
  for (const value of Object.values(PRIVATE)) assert.ok(!body.includes(value));
  assert.equal(response.headers.get('Access-Control-Allow-Origin'), '*');
  assert.equal(sqlite.prepare('SELECT email FROM reports').get().email, PRIVATE.email);
});

test('rejected reports stay hidden', async t => {
  const { sqlite, call } = setUp(t);
  await call('POST', '/reports', REPORT);
  sqlite.exec(moderationSql('reject', '1'));
  assert.deepEqual((await (await call('GET')).json()).reports, []);
});

test('nothing is stored when the spam check fails, is missing, or is not set up', async t => {
  const failed = setUp(t, { human: false });
  assert.equal((await failed.call('POST', '/reports', REPORT)).status, 403);
  assert.equal((await failed.call('POST', '/reports', { ...REPORT, turnstile_token: undefined })).status, 403);
  t.mock.method(console, 'error', () => {});
  const unset = setUp(t, { secret: '' });
  assert.equal((await unset.call('POST', '/reports', REPORT)).status, 500);
  for (const { sqlite } of [failed, unset]) assert.equal(sqlite.prepare('SELECT count(*) n FROM reports').get().n, 0);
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
