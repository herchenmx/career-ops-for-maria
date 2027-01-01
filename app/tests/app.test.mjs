import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { appendFileSync, lstatSync, mkdtempSync, mkdirSync, readdirSync, symlinkSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { addJob } from '../lib/add-job.mjs';
import { documentHtml, makePdf, readDocument, readWarnings, saveDraft, writeDraft } from '../lib/documents.mjs';
import { evaluateJob } from '../lib/evaluate.mjs';
import { readUserFile, saveUserFile } from '../lib/files.mjs';
import { reportHtml } from '../lib/report-html.mjs';
import { usageStats } from '../lib/usage.mjs';
import { addCompany, readPortals, setEnabled, setKeywords } from '../lib/portals.mjs';
import { createPush } from '../lib/push.mjs';
import { addMatches } from '../lib/add-job.mjs';
import { createScanner } from '../lib/scan.mjs';
import { readRowDocument, readTracker } from '../lib/tracker.mjs';
import { createApp, everyMinute } from '../server.mjs';
import { issueToken, signedIn } from '../lib/auth.mjs';
import { fetchJob, jobUrl } from '../lib/fetch-job.mjs';

const password = 'a-long-test-password';
const root = mkdtempSync(path.join(os.tmpdir(), 'app-test-'));
let server, base, cookie;
const CODE = fileURLToPath(new URL('../..', import.meta.url));
const made = [];
const makeRoot = () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'app-test-'));
  made.push(dir);
  for (const d of ['data', 'jds', 'reports', 'modes']) mkdirSync(path.join(dir, d));
  return dir;
};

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
after(() => { server.close(); for (const dir of [root, ...made]) rmSync(dir, { recursive: true, force: true }); });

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

test('a batch of opens and closes is logged once', async () => {
  const post = (lines) => fetch(`${base}/app/api/usage`, { method: 'POST', body: lines, headers: { cookie } });
  const batch = '2026-12-01T08:00:00.000Z,open,a\n2026-12-01T08:05:00.000Z,close,a';
  assert.equal((await post(batch)).status, 200);
  assert.equal((await post(batch)).status, 200); // sent again
  assert.equal((await post('open a')).status, 400);
  assert.equal((await post(`${batch}\nrubbish`)).status, 400);
  assert.equal(readFileSync(path.join(root, 'data', 'app-usage.csv'), 'utf8'), `${batch}\n`);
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

const stream = (text, stop = 'end_turn') => new Response([
  { type: 'content_block_delta', delta: { type: 'text_delta', text } },
  { type: 'message_delta', delta: { stop_reason: stop } },
  { type: 'message_stop' },
].map((e) => `data: ${JSON.stringify(e)}\n\n`).join(''));
const ANSWER = `## A) Role Summary\nFine.\n\n## Job Description (archived verbatim)\n\nBuild things.\n## Requirements\nMore.\n\n## G) Posting Legitimacy\nReal.\n\n---SCORE_SUMMARY---\nCOMPANY: Acme\nROLE: PM\nSCORE: 4.2\nARCHETYPE: PM\nLEGITIMACY: High Confidence\n---END_SUMMARY---`;

test('an evaluation saves a report without the description and fills in the row', async () => {
  const data = makeRoot();
  writeFileSync(path.join(data, 'cv.md'), '# CV\nProduct person.');
  writeFileSync(path.join(data, 'modes', '_profile.md'), 'PROFILE-NOTE');
  const id = await addJob(data, { url: 'https://jobs.example/eval', company: 'Acme GmbH', role: 'PM', status: 'Applied', text: 'Build things.' });
  let sent;
  const env = { ANTHROPIC_API_KEY: 'k' };
  for (const [reply, message] of [[stream(ANSWER, 'max_tokens'), /cut off/], [stream(''), /empty or incomplete/], [stream('No score here.'), /no score/]]) {
    await assert.rejects(evaluateJob(data, id, { env, fetch: async () => reply }), message);
  }
  await evaluateJob(data, id, { env, fetch: async (_url, init) => { sent = JSON.parse(init.body); return stream(ANSWER); } });
  assert.deepEqual([sent.thinking.type, sent.temperature], ['between_tools', undefined]);
  assert.match(sent.system[0].text, /PROFILE-NOTE/);
  assert.match(sent.messages[0].content, /UNTRUSTED INPUT START[\s\S]*Build things\./);
  const row = readTracker(data).rows.find((r) => r['#'] === id);
  assert.deepEqual([row.Score, row.Status], ['4.2/5', 'Applied']);
  const report = readRowDocument(data, id, 'report');
  assert.match(report, /\*\*Score:\*\* 4\.2\/5/);
  assert.match(report, /## G\) Posting Legitimacy/);
  assert.doesNotMatch(report, /Job Description|Build things|Requirements|SCORE_SUMMARY/);
  assert.match(row.JD, /^local:jds\/\d{3}-acme-gmbh_pm_[0-9a-f]{16}\.md$/);
  assert.match(readRowDocument(data, id, 'jd'), /Build things\./);
  assert.equal(readdirSync(path.join(data, 'reports')).join(), path.basename(row.Report.match(/reports\/[^)]+/)[0])); // no reservation left
  const check = execFileSync(process.execPath, ['check-jd-archive.mjs', '--reports-dir', path.join(data, 'reports'), '--jds-dir', path.join(data, 'jds'), '--no-tracker'], { cwd: CODE }).toString();
  assert.equal(JSON.parse(check).findings.length, 0, check);
  await assert.rejects(evaluateJob(data, id, { env }), /already has an evaluation/);
});

test('an evaluation runs in the background and reports why it failed', async () => {
  const post = (id) => fetch(`${base}/app/api/jobs/${id}/evaluate`, { method: 'POST', headers: { cookie } });
  assert.equal((await post(2)).status, 409); // no description inside jds/
  assert.equal((await post(1)).status, 202);
  let jobs;
  do jobs = await (await get('/app/api/jobs')).json(); while (jobs.evaluating.length);
  assert.match(jobs.failed['1'], /cv\.md is missing|ANTHROPIC_API_KEY/);
});

test('a CV and a cover letter are drafted, edited, printed and linked', async () => {
  const data = makeRoot();
  mkdirSync(path.join(data, 'config'));
  // As on the server, output/ is a link to a folder elsewhere.
  const elsewhere = makeRoot();
  symlinkSync(path.join(elsewhere, 'data'), path.join(data, 'output'));
  writeFileSync(path.join(data, 'config', 'profile.yml'), 'candidate:\n  full_name: Sam Test\n  email: sam@example.com\n');
  writeFileSync(path.join(data, 'cv.md'), '# Sam Test\n\n## Experience\n\n### PM, Acme\n\n- Built things.\n');
  const id = await addJob(data, { url: 'https://jobs.example/doc', company: 'Acme', role: 'PM', status: 'Applied', text: 'Build things.' });
  let sent;
  const reply = (text) => ({ env: { ANTHROPIC_API_KEY: 'k' }, fetch: async (_url, init) => { sent = JSON.parse(init.body); return stream(text); } });

  await writeDraft(data, id, 'cv', 'de', reply('```markdown\n# Sam Test\n\n## Experience\n\n### PM, Acme\n\n- Built things well. <script>x</script>\n```'));
  assert.match(sent.messages[0].content, /Write in German/);
  assert.match(readDocument(data, id, 'cv').draft, /^# Sam Test/);
  assert.doesNotMatch(await documentHtml(data, id, 'cv'), /<script>/);
  await assert.rejects(writeDraft(data, id, 'letter', '', reply('Dear team')), /not a letter/);
  await writeDraft(data, id, 'letter', '', reply(JSON.stringify({ greeting: 'Dear team,', opening: 'I am applying.', profile_intro: 'I build.', achievements: 'Delivery: built things', closing: 'Thanks.', valediction: 'Kind regards' })));
  const letter = await documentHtml(data, id, 'letter');
  assert.match(letter, /Sam Test/);
  assert.match(letter, /<b>Delivery,<\/b> built things/);
  saveDraft(data, id, 'letter', { draft: { ...readDocument(data, id, 'letter').draft, greeting: 'Sehr geehrtes Team,' } });
  assert.doesNotMatch(await documentHtml(data, id, 'letter'), /Cover Letter:/);

  for (const kind of ['cv', 'letter']) await makePdf(data, id, kind);
  const row = readTracker(data).rows.find((r) => r['#'] === id);
  assert.match(row.CV, /output\/1-acme-cv\.pdf/);
  assert.match(row['Cover letter'], /output\/1-acme-letter\.pdf/);
  assert.equal(row.PDF, '✅');
  assert.equal(readFileSync(path.join(data, 'output', '1-acme-cv.pdf')).subarray(0, 4).toString(), '%PDF');
  // Adding still works once the two new columns exist.
  const next = await addJob(data, { url: 'https://jobs.example/doc2', company: 'Beta', role: 'Dev', status: 'Applied', text: 'Code.' });
  assert.match(readTracker(data).rows.find((r) => r['#'] === next).JD, /beta_dev/);
});

test('a document page is only shown to a signed-in person', async () => {
  for (const url of ['/app/api/jobs/1/cv', '/app/api/jobs/1/cv/preview', '/app/api/jobs/1/letter/pdf']) assert.equal((await get(url, {})).status, 401);
  assert.equal((await get('/app/api/jobs/1/cv/preview')).status, 409); // no draft yet
  assert.equal((await get('/app/fonts/dm-sans-latin.woff2', {})).status, 200);
});

test('only warnings that matter are shown', () => {
  const noise = '⚠️  No config/cv-facts.json — x\n⚠️  CV fact check warning: a.html\n- count not checked: y';
  assert.deepEqual(readWarnings(noise), []);
  assert.equal(readWarnings('⚠️  CV fact check warning: a.html\n- metric not found: 99%').length, 2);
});

test('CV and profile are edited safely, keeping the link into the private repo', () => {
  const data = makeRoot();
  const elsewhere = makeRoot();
  mkdirSync(path.join(data, 'config'));
  writeFileSync(path.join(elsewhere, 'profile.yml'), 'a: 1\n');
  symlinkSync(path.join(elsewhere, 'profile.yml'), path.join(data, 'config', 'profile.yml'));
  const { version } = readUserFile(data, 'profile');
  assert.throws(() => saveUserFile(data, 'profile', 'a: [', version), /cannot be read/);
  assert.throws(() => saveUserFile(data, 'profile', '  ', version), /empty/);
  assert.throws(() => saveUserFile(data, 'profile', 'a: 2', 'old'), /changed elsewhere/);
  saveUserFile(data, 'profile', 'a: 2', version);
  assert.equal(readFileSync(path.join(elsewhere, 'profile.yml'), 'utf8'), 'a: 2\n');
  assert.ok(lstatSync(path.join(data, 'config', 'profile.yml')).isSymbolicLink());
});

test('a report is formatted and any HTML in it stays text', () => {
  const html = reportHtml('## A\n\n| x | y |\n|:--|--:|\n| 1 | 2 |\n\n<img src=x onerror=alert(1)> [j](javascript:alert(1))');
  assert.match(html, /<h2>A<\/h2>[\s\S]*<table>/);
  assert.doesNotMatch(html, /<img|href="javascript|style=/);
});

test('the files need a sign-in', async () => {
  for (const key of ['cv', 'profile', 'notes']) assert.equal((await get(`/app/api/files/${key}`, {})).status, 401);
  assert.equal((await get('/app/api/files/../secret.md')).status, 404);
});

test('usage is the time from each window opening to closing', () => {
  const data = makeRoot();
  writeFileSync(path.join(data, 'data', 'app-usage.csv'), [
    '2026-12-01T07:50:00.000Z,open,a', // 08:50 in Germany
    '2026-12-01T07:55:00.000Z,open,b',
    '2026-12-01T08:10:00.000Z,close,a',
    '2026-12-02T23:30:00.000Z,open',
    'rubbish', '',
  ].join('\n'));
  const { days, hours, sessions } = usageStats(data);
  assert.equal(days, 2);
  assert.deepEqual(sessions.map((s) => [s.day, s.from, s.seconds]), [['2026-12-03', '00:30', null], ['2026-12-01', '08:55', null], ['2026-12-01', '08:50', 1200]]);
  assert.deepEqual(hours.map((h) => h.hour), [0, 8, 9]);
});

const PORTALS = `# top
title_filter:
  # about matching
  positive:
    - "AI"
  negative:
    - "Java "
  seniority_boost:
    - "Senior"
tracked_companies:

  - name: Old Co
    careers_url: https://jobs.ashbyhq.com/oldco
    enabled: false

# next
job_boards: []
`;

test('companies and keywords are edited without losing the rest of portals.yml', async () => {
  const data = makeRoot();
  writeFileSync(path.join(data, 'portals.yml'), PORTALS);
  const read = () => readFileSync(path.join(data, 'portals.yml'), 'utf8');
  setEnabled(data, 'Old Co', true);
  assert.equal(readPortals(data).companies[0].enabled, true);
  await addCompany(data, { name: 'New: Co', url: 'jobs.lever.co/newco/123?x=1' }, async () => {});
  assert.deepEqual(readPortals(data).companies.map((c) => c.url), ['https://jobs.lever.co/newco', 'https://jobs.ashbyhq.com/oldco']);
  await assert.rejects(addCompany(data, { name: 'Other', url: 'https://jobs.lever.co/newco' }), /already on the list/);
  await assert.rejects(addCompany(data, { name: 'Own site', url: 'https://example.org/careers' }), /not a job board/);
  const before = read();
  await assert.rejects(addCompany(data, { name: 'Gone', url: 'https://jobs.ashbyhq.com/gone' }, async () => { throw new Error('404'); }), /could not be read/);
  assert.equal(read(), before);
  setKeywords(data, { positive: ['Product Owner', 'AI'], negative: [] });
  assert.deepEqual(readPortals(data).keywords, { positive: ['Product Owner', 'AI'], negative: [] });
  assert.match(read(), /# about matching[\s\S]*seniority_boost:\n {4}- "Senior"[\s\S]*# next/);
  assert.throws(() => setKeywords(data, { positive: [], negative: [] }), /at least one/);
});

test('a scan adds each new match once as Speculative, with its description', async () => {
  const data = makeRoot();
  const history = path.join(data, 'data', 'scan-history.tsv');
  const line = (url, title, status = 'added') => [url, '2026-12-01', 'ashby', title, 'Acme', status, 'Berlin'].join('\t');
  writeFileSync(history, `${line('https://jobs.ashbyhq.com/acme/old', 'Old')}\n`);
  const sent = [];
  let time = Date.now();
  const scanner = createScanner(data, {
    scan: async () => {
      appendFileSync(history, [line('https://jobs.ashbyhq.com/acme/1', 'Product Manager'), line('https://jobs.ashbyhq.com/acme/2', 'Product Manager'),
        line('https://jobs.ashbyhq.com/acme/3', 'Intern', 'skipped_title'), ''].join('\n'));
      return 'Boards failed: 1';
    },
    describe: async (url) => `About ${url}`,
    notify: async (m) => sent.push(m),
    now: () => time,
  });
  assert.equal(scanner.tick(), null); // off until switched on
  scanner.set({ enabled: true, everyHours: 24 });
  await scanner.tick();
  const { rows } = readTracker(data);
  const added = rows.filter((r) => r.Company === 'Acme');
  assert.deepEqual(added.map((r) => r.Status), ['Speculative', 'Speculative']);
  assert.ok(added.every((r) => r.JD.startsWith('local:jds/')));
  assert.match(sent[0].body, /^2 new jobs\. 1 job board could not be read\./);
  assert.equal(scanner.tick(), null); // not due yet
  time += 25 * 3_600_000;
  await scanner.tick();
  assert.equal(readTracker(data).rows.filter((r) => r.Company === 'Acme').length, 2);
  assert.deepEqual(readdirSync(path.join(data, 'reports')), []);
});

test('notifications go to registered devices and forget dead ones', async () => {
  const data = makeRoot();
  const sent = [];
  const push = createPush(data, 'a password', async (device) => {
    if (device.endpoint.endsWith('dead')) throw Object.assign(new Error('gone'), { statusCode: 410 });
    sent.push(device.endpoint);
  });
  assert.equal(push.publicKey, createPush(data, 'a password').publicKey);
  assert.equal(push.subscribe({ endpoint: 'http://x', keys: {} }), false);
  for (const id of ['live', 'dead']) assert.ok(push.subscribe({ endpoint: `https://push.example/${id}`, keys: { p256dh: 'p', auth: 'a' } }));
  await push.notify({ title: 't' });
  await push.notify({ title: 't' });
  assert.deepEqual(sent, ['https://push.example/live', 'https://push.example/live']);
});

test('the scan pages need a sign-in', async () => {
  assert.equal((await get('/app/api/scan', {})).status, 401);
  assert.equal((await fetch(`${base}/app/api/scan/run`, { method: 'POST' })).status, 401);
});

test('the 4pm reminder goes out once a day, only when there are new jobs', async () => {
  const data = makeRoot();
  const sent = [];
  let time = Date.parse('2026-12-01T14:00:00Z'); // 15:00 in Germany
  const scanner = createScanner(data, { notify: async (m) => sent.push(m), now: () => time });
  await scanner.remind();
  time += 3_600_000;
  await scanner.remind(); // nothing new yet
  await addMatches(data, [{ url: 'https://jobs.ashbyhq.com/acme/9', company: 'Acme', role: 'PM' }], async () => '');
  time -= 3_600_000;
  await scanner.remind(); // before 4pm
  time += 3_600_000;
  await scanner.remind();
  await scanner.remind();
  assert.deepEqual(sent, [{ title: 'New jobs to go through', body: '1 waiting.', url: '/app/?status=Speculative' }]);
  time += 86_400_000;
  await scanner.remind();
  assert.equal(sent.length, 2);
});

test('damaged state files are set aside instead of stopping the server', async () => {
  const data = makeRoot();
  for (const name of ['app-scan.json', 'app-push.json']) writeFileSync(path.join(data, 'data', name), '<<<<<<< conflict');
  const push = createPush(data, 'a password', async () => {});
  const scanner = createScanner(data, { scan: async () => '', notify: push.notify });
  await everyMinute(scanner);
  await scanner.start();
  assert.equal(scanner.state().result, '0 new jobs.');
  assert.ok(readdirSync(path.join(data, 'data')).includes('app-scan.json.damaged'));
  assert.ok(readdirSync(path.join(data, 'data')).includes('app-push.json.damaged'));
  // Even a timer step that throws is only logged.
  await everyMinute({ tick: () => { throw new Error('boom'); }, remind: async () => { throw new Error('boom'); } });
});

test('the colours outside the stylesheet match it', () => {
  const file = (name) => readFileSync(path.join(CODE, 'app', 'public', name), 'utf8');
  const [accent, bg] = ['accent', 'bg'].map((name) => file('styles.css').match(new RegExp(`--${name}: (#[0-9a-f]+)`))[1]);
  const manifest = JSON.parse(file('manifest.webmanifest'));
  assert.deepEqual([manifest.theme_color, manifest.background_color], [accent, bg]);
  for (const page of ['index.html', 'login.html']) assert.ok(file(page).includes(`name="theme-color" content="${accent}"`), page);
});

test('the job list says which documents have been written', async () => {
  const list = async () => (await fetch(`${base}/app/api/jobs`, { headers: { cookie } })).json();
  const { rows, written: before } = await list();
  const row = rows[0];
  assert.ok(!before.includes(`${row['#']}:letter`));
  const res = await fetch(`${base}/app/api/jobs/${row['#']}/letter/draft`, { method: 'POST', headers: { cookie }, body: JSON.stringify({ draft: { greeting: 'Hello' } }) });
  assert.equal(res.status, 200);
  assert.ok((await list()).written.includes(`${row['#']}:letter`));
});

test('LinkedIn sign-in: shows the token once and refuses a callback it did not start', async () => {
  const dir = makeRoot();
  const asked = [];
  const request = async (url, options) => {
    asked.push(new URLSearchParams(options.body));
    return { status: 200, json: async () => ({ access_token: 'token<&>', expires_in: 31_536_000 }) };
  };
  const app = createApp({ root: dir, password, syncStatusFile: path.join(dir, 'none'), linkedin: { clientId: 'id', clientSecret: 'shh', baseUrl: 'https://jobs.test', request } });
  await new Promise((r) => app.listen(0, '127.0.0.1', r));
  const at = (url, headers = { cookie }) => fetch(`http://127.0.0.1:${app.address().port}${url}`, { headers, redirect: 'manual' });
  try {
    assert.equal((await at('/app/linkedin/connect', {})).headers.get('location'), '/app/login.html');
    const to = new URL((await at('/app/linkedin/connect')).headers.get('location'));
    assert.equal(to.origin, 'https://www.linkedin.com');
    assert.equal(to.searchParams.get('redirect_uri'), 'https://jobs.test/app/linkedin/callback');
    assert.equal(to.searchParams.get('scope'), 'r_dma_portability_self_serve');
    assert.match(await (await at('/app/linkedin/callback?code=x&state=wrong')).text(), /expired/);
    assert.equal(asked.length, 0);
    const done = `/app/linkedin/callback?code=abc&state=${to.searchParams.get('state')}`;
    const page = await (await at(done)).text();
    assert.match(page, /token&lt;&amp;&gt;/);
    assert.ok(!page.includes('shh'));
    assert.equal(asked[0].get('code'), 'abc');
    assert.match(await (await at(done)).text(), /expired/);
  } finally { app.close(); }
});
