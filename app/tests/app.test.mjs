import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../server.mjs';
import { issueToken, signedIn } from '../lib/auth.mjs';
import { fetchJob, jobUrl } from '../lib/fetch-job.mjs';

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

test('links are recognised and LinkedIn job links are put in one form', () => {
  assert.equal(jobUrl('Look: https://de.linkedin.com/jobs/view/product-manager-at-x-4506175133?trk=a'), 'https://www.linkedin.com/jobs/view/4506175133');
  assert.equal(jobUrl('https://www.linkedin.com/jobs/search/?currentJobId=4506175133'), 'https://www.linkedin.com/jobs/view/4506175133');
  assert.equal(jobUrl('no link here'), null);
});

test('a LinkedIn job that takes long is waited for', async () => {
  const answers = [[202, { snapshot_id: 's1' }], [200, { status: 'running' }], [200, { status: 'ready' }],
    [200, [{ job_title: 'PM', company_name: 'Acme', job_description_formatted: 'One<br><ul><li>Two</li></ul>' }]]];
  const job = await fetchJob('https://www.linkedin.com/jobs/view/1234567', {
    env: { BRIGHTDATA_API_KEY: 'k' }, wait: async () => {},
    fetch: async () => { const [status, value] = answers.shift(); return new Response(JSON.stringify(value), { status }); },
  });
  assert.equal(job.company, 'Acme');
  assert.match(job.text, /One\n+- Two/);
});

test('Claude is asked only when the page gives no company or role', async () => {
  let asked = 0;
  const fetch = async () => { asked++; return new Response(JSON.stringify({ content: [{ type: 'text', text: '{"company":"Acme","role":"PM"}' }] })); };
  const env = { ANTHROPIC_API_KEY: 'k' };
  const known = await fetchJob('https://jobs.example/1', { env, fetch, readPage: async () => ({ title: 'Dev', text: '# Dev\n**Company:** Beta' }) });
  assert.deepEqual([known.company, known.role, asked], ['Beta', 'Dev', 0]);
  const plain = await fetchJob('https://jobs.example/2', { env, fetch, readPage: async () => ({ title: '', text: 'Some page text' }) });
  assert.deepEqual([plain.company, plain.role, asked], ['Acme', 'PM', 1]);
});

test('a job is added once, with its description linked', async () => {
  const post = (job) => fetch(`${base}/app/api/jobs`, { method: 'POST', headers: { cookie }, body: JSON.stringify(job) });
  const job = { url: 'https://jobs.example/abc', company: 'New | Co', role: 'Head of Product', status: 'Applied', text: 'Build things.' };
  assert.equal((await post({ ...job, status: 'Nope' })).status, 400);
  assert.equal((await post({ ...job, role: ' ' })).status, 400);
  const res = await post(job);
  assert.equal(res.status, 201);
  const { id } = await res.json();
  const row = (await (await get('/app/api/jobs')).json()).rows.find((r) => r['#'] === id);
  assert.deepEqual([row.Company, row.Status, row.Score], ['New Co', 'Applied', 'N/A']);
  assert.match(row.URL, /https:\/\/jobs\.example\/abc/);
  assert.match(row.JD, /^local:jds\/\d{4}-\d\d-\d\d_new-co_head-of-product_[0-9a-f]{16}\.md$/);
  assert.match((await (await get(`/app/api/jobs/${id}/jd`)).json()).text, /Build things\./);
  assert.equal((await post(job)).status, 409);
});

test('notes are edited, cleared, and never overwrite a newer note', async () => {
  const post = (was, notes, headers = { cookie }) => fetch(`${base}/app/api/jobs/2/notes`, { method: 'POST', body: JSON.stringify({ was, notes }), headers });
  const row = async () => (await (await get('/app/api/jobs')).json()).rows.find((r) => r['#'] === '2');
  const { Notes: first = '', Status: status } = await row();
  const was = first === '—' ? '' : first;
  assert.equal((await post(was, 'x', {})).status, 401);
  for (const [from, to, stored] of [
    [was, 'Call Sam; send CV', 'Call Sam; send CV'],
    ['Call Sam; send CV', 'Call Sam', 'Call Sam'],
    ['Call Sam', 'Call Sam; then | wait\nMonday', 'Call Sam; then / wait Monday'],
    ['Call Sam; then / wait Monday', '--dry-run', '--dry-run'],
  ]) {
    assert.equal((await post(from, to)).status, 200);
    assert.equal((await row()).Notes, stored);
  }
  assert.equal((await post('stale', 'y')).status, 409);
  assert.equal((await post('--dry-run', '')).status, 400);
  assert.equal((await row()).Status, status);
});

test('notes can be emptied', async () => {
  const post = (was, notes) => fetch(`${base}/app/api/jobs/1/notes`, { method: 'POST', body: JSON.stringify({ was, notes }), headers: { cookie } });
  const row = async () => (await (await get('/app/api/jobs')).json()).rows.find((r) => r['#'] === '1');
  const first = (await row()).Notes;
  const was = !first || first === '—' ? '' : first;
  assert.equal((await post(was, 'temporary')).status, 200);
  assert.equal((await post('temporary', '')).status, 200);
  assert.equal((await row()).Notes, '—');
});
