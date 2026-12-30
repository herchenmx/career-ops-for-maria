import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../server.mjs';
import { issueToken, signedIn } from '../lib/auth.mjs';

const password = 'a-long-test-password';
const root = mkdtempSync(path.join(os.tmpdir(), 'app-test-'));
let server, base, cookie;

before(async () => {
  for (const d of ['data', 'jds', 'reports']) mkdirSync(path.join(root, d));
  writeFileSync(path.join(root, 'secret.md'), 'secret');
  writeFileSync(path.join(root, 'jds', 'a.md'), 'Job text');
  writeFileSync(path.join(root, 'data', 'applications.md'), [
    '# Applications Tracker', '',
    '| # | Date | Company | Role | Score | Status | PDF | Report | Notes | URL | JD |',
    '|---|---|---|---|---|---|---|---|---|---|---|',
    '| 1 | 2026-01-01 | Acme | PM | N/A | Applied | ❌ | — | — | [x.test](https://x.test) | local:jds/a.md |',
    '| 2 | 2026-01-02 | Other | Dev | N/A | Applied | ❌ | — | — | — | local:jds/../secret.md |',
  ].join('\n'));
  server = createApp({ root, password, syncStatusFile: path.join(root, 'none') });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
  cookie = `app_session=${issueToken(password)}`;
});
after(() => { server.close(); rmSync(root, { recursive: true, force: true }); });

const get = (url, headers = { cookie }) => fetch(base + url, { headers, redirect: 'manual' });

test('nothing personal is served without signing in', async () => {
  assert.equal((await get('/app/', {})).status, 303);
  assert.equal((await get('/app/api/jobs', {})).status, 401);
  assert.equal((await get('/app/api/jobs/1/jd', {})).status, 401);
  assert.equal((await get('/app/api/jobs', { cookie: `app_session=${issueToken('another-password-long')}` })).status, 401);
});

test('a cookie expires', () => {
  const token = `app_session=${issueToken(password, 0)}`;
  assert.equal(signedIn(password, token, 1000), true);
  assert.equal(signedIn(password, token), false);
});

test('signing in with the password gives a lasting cookie', async () => {
  const res = await fetch(`${base}/app/login`, { method: 'POST', body: new URLSearchParams({ password }), redirect: 'manual' });
  assert.match(res.headers.get('set-cookie'), /app_session=.+Max-Age=15552000; HttpOnly; SameSite=Lax/);
});

test('every column and row is returned', async () => {
  const data = await (await get('/app/api/jobs')).json();
  assert.equal(data.columns.length, 11);
  assert.equal(data.rows[0].JD, 'local:jds/a.md');
  assert.ok(data.statuses.includes('Applied'));
});

test('a row opens its own description and nothing outside the folder', async () => {
  assert.equal((await (await get('/app/api/jobs/1/jd')).json()).text, 'Job text');
  assert.equal((await get('/app/api/jobs/2/jd')).status, 404);
  assert.equal((await get('/app/api/jobs/1/report')).status, 404);
});

test('opening and closing are logged', async () => {
  const post = (event) => fetch(`${base}/app/api/usage`, { method: 'POST', body: event, headers: { cookie } });
  assert.equal((await post('open')).status, 204);
  assert.equal((await post('other')).status, 400);
  assert.match(readFileSync(path.join(root, 'data', 'app-usage.csv'), 'utf8'), /^\S+Z,open\n$/);
});

test('a status change is saved by career-ops and logged with its time', async () => {
  const post = (id, status, headers = { cookie }) => fetch(`${base}/app/api/jobs/${id}/status`, { method: 'POST', body: status, headers });
  assert.equal((await post(1, 'Interview', {})).status, 401);
  assert.equal((await post(1, 'Nonsense')).status, 400);
  assert.equal((await post(9, 'Interview')).status, 404);
  assert.equal((await post(1, 'Interview')).status, 200);
  const data = await (await get('/app/api/jobs')).json();
  assert.equal(data.rows[0].Status, 'Interview');
  assert.equal(data.rows[1].Status, 'Applied');
  assert.match(readFileSync(path.join(root, 'data', 'app-status-log.csv'), 'utf8'), /^\S+T\S+Z,1,Applied,Interview\n$/);
  assert.match(readFileSync(path.join(root, 'data', 'status-log.tsv'), 'utf8'), /^1\t\S+\tApplied\tInterview\tweb/m);
});
