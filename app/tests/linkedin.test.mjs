import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../server.mjs';
import { addJob } from '../lib/add-job.mjs';
import { issueToken } from '../lib/auth.mjs';
import { compare, fetchLinkedinJobs } from '../lib/linkedin-jobs.mjs';

const url = (id) => `http://www.linkedin.com/jobs/view/${id}`;

test('reads every page, drops older and repeated rows, and lets applied win', async () => {
  const pages = {
    JOB_APPLICATIONS: [[{ 'Company Name': 'Acme', 'Job Title': 'PM', 'Job Url': url(1), 'Application Date': '1/5/27, 9:00 AM', 'Contact Email': 'x' },
      { 'Company Name': 'Early', 'Job Title': 'PM', 'Job Url': url(5), 'Application Date': '1/6/27, 12:30 AM' }],
      [{ 'Company Name': 'Old', 'Job Title': 'PM', 'Job Url': url(2), 'Application Date': '3/30/12, 9:00 AM' }]],
    SAVED_JOBS: [[1, 1, 3, 3, 4].map((n) => ({ 'Company Name': n === 4 ? '' : 'Beta', 'Job Title': 'PO', 'Job Url': url(n), 'Saved Date': '1/6/27, 10:00 PM' }))],
  };
  const request = async (address) => {
    const at = new URL(address);
    const list = pages[at.searchParams.get('domain')];
    const n = Number(at.searchParams.get('start'));
    return { status: 200, ok: true, json: async () => ({ elements: [{ snapshotData: list[n] }], paging: { links: n + 1 < list.length ? [{ rel: 'next' }] : [] } }) };
  };
  const { jobs, unnamed } = await fetchLinkedinJobs('t', '2027-01-01', request);
  assert.deepEqual(jobs.map((j) => [j.id, j.applied, j.date]), [['3', false, '2027-01-06'], ['5', true, '2027-01-06'], ['1', true, '2027-01-05']]);
  assert.equal(unnamed, 1);
  assert.ok(!('Contact Email' in jobs[2]));
  assert.deepEqual(jobs.map((j) => j.at.slice(11)), ['22:00', '00:30', '09:00']);
});

test('matches by job number, then company and title', () => {
  const rows = [
    { Company: 'Acme GmbH', Role: 'Product Manager (m/f/d)', URL: '[x](https://www.linkedin.com/jobs/view/product-manager-at-acme-10)' },
    { Company: 'Beta', Role: 'Senior Product Manager, Platform', URL: '' },
  ];
  const job = (id, company, role) => ({ id, company, role });
  const result = compare([job('10', 'Anything', 'Else'), job('11', 'Acme', 'Product Manager'), job('12', 'Beta AG', 'Sr PM - Platform'),
    job('13', 'Beta', 'Data Analyst'), job('14', 'Gamma', 'Product Manager'), job('15', 'Gamma', 'PO')], rows, { skipped: ['15'] });
  assert.deepEqual(result.possible.map((j) => j.id), ['11', '12']);
  assert.deepEqual(result.fresh.map((j) => j.id), ['13', '14']);
  assert.deepEqual([result.already, result.hidden], [1, 1]);
});

test('a ticked job is added with its LinkedIn date, also when the company already has that role', async () => {
  const root = mkdtempSync(path.join(os.tmpdir(), 'app-li-'));
  mkdirSync(path.join(root, 'data'));
  const file = path.join(root, 'data', 'applications.md');
  writeFileSync(file, '# Applications Tracker\n\n| # | Date | Company | Role | Score | Status | PDF | Report | Notes | URL | JD |\n|---|---|---|---|---|---|---|---|---|---|---|\n| 1 | 2026-01-01 | Acme | Product Manager | N/A | Applied | ❌ | — | — | [l](https://www.linkedin.com/jobs/view/10) | — |\n');
  try {
    await addJob(root, { url: 'https://www.linkedin.com/jobs/view/99', company: 'Acme', role: 'Product Manager', status: 'Applied', date: '2027-01-05', text: '' });
    const rows = readFileSync(file, 'utf8').split('\n').filter((l) => /^\| \d/.test(l));
    assert.equal(rows.length, 2);
    assert.match(rows.join('\n'), /2026-01-01 .*jobs\/view\/10/);
    assert.match(rows.join('\n'), /2027-01-05 .*jobs\/view\/99/);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('a rejected token is remembered until another one is set', async () => {
  const root = mkdtempSync(path.join(os.tmpdir(), 'app-li-'));
  const password = 'a-long-test-password';
  const cookie = `app_session=${issueToken(password)}`;
  const ask = async (token, method = 'GET') => {
    const app = createApp({ root, password, syncStatusFile: path.join(root, 'none'), linkedin: { token, request: async () => ({ status: 401, ok: false }) } });
    await new Promise((r) => app.listen(0, '127.0.0.1', r));
    try {
      const res = await fetch(`http://127.0.0.1:${app.address().port}/app/api/linkedin/jobs`, { method, headers: { cookie }, body: method === 'POST' ? '{"since":"2027-01-01"}' : undefined });
      return await res.json();
    } finally { app.close(); }
  };
  try {
    assert.equal((await ask('old')).expired, false);
    assert.match((await ask('old', 'POST')).error, /no longer accepts/);
    assert.equal((await ask('old')).expired, true);
    assert.equal((await ask('new')).expired, false);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('Same job and Skip can be undone, one or all', async () => {
  const root = mkdtempSync(path.join(os.tmpdir(), 'app-li-'));
  const password = 'a-long-test-password';
  mkdirSync(path.join(root, 'data'));
  const app = createApp({ root, password, syncStatusFile: path.join(root, 'none') });
  await new Promise((r) => app.listen(0, '127.0.0.1', r));
  const send = (body) => fetch(`http://127.0.0.1:${app.address().port}/app/api/linkedin/answer`, { method: 'POST', headers: { cookie: `app_session=${issueToken(password)}` }, body: JSON.stringify(body) });
  const saved = () => { const { same, skipped } = JSON.parse(readFileSync(path.join(root, 'data', 'app-linkedin.json'), 'utf8')); return [same, skipped]; };
  try {
    await send({ id: '1', answer: 'same' });
    await send({ id: '2', answer: 'skipped' });
    await send({ id: '3', answer: 'skipped' });
    await send({ id: '2', answer: null });
    assert.deepEqual(saved(), [['1'], ['3']]);
    await send({ all: true, answer: null });
    assert.deepEqual(saved(), [[], []]);
    assert.equal((await send({ all: true, answer: 'same' })).status, 400);
  } finally { app.close(); rmSync(root, { recursive: true, force: true }); }
});
