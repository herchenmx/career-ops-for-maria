import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createMail, jobEmail } from '../lib/mail.mjs';
import { matchJob } from '../lib/mail-match.mjs';

const rows = [
  { '#': '1', Company: 'Emil Group GmbH', Role: 'Product Manager (m/f/d)' },
  { '#': '2', Company: 'Acme', Role: 'Product Manager' },
  { '#': '3', Company: 'Acme', Role: 'Senior Product Manager' },
];

test('matches by sender, subject, then body; leaves doubtful ones to the user', () => {
  assert.equal(matchJob({ from: 'jobs@emilgroup.example', subject: 'Thanks' }, rows), '1');
  assert.equal(matchJob({ from: 'no-reply@ats.example', subject: 'Your application', text: 'Thank you for applying to Emil Group.' }, rows), '1');
  assert.equal(matchJob({ subject: 'Acme: your application as Senior Product Manager' }, rows), '3');
  assert.equal(matchJob({ subject: 'Acme says thanks' }, rows), null);
  assert.equal(matchJob({ subject: 'Newsletter', text: 'Nothing here' }, rows), null);
});

const eml = (id, subject) => `Message-ID: <${id}>\r\nFrom: Acme Hiring <hr@acme.example>\r\nSubject: ${subject}\r\nDate: Fri, 01 Jan 2027 10:00:00 +0000\r\n\r\nHello there\r\n`;
const forwarded = (id, subject, from = 'Me@Gmail.test') => Buffer.from([`From: Me <${from}>`, 'Subject: Job mail', 'MIME-Version: 1.0', 'Content-Type: multipart/mixed; boundary=x', '', '--x', 'Content-Type: text/plain', '', 'copy', '--x',
  'Content-Type: application/octet-stream; name="original.eml"', 'Content-Disposition: attachment; filename="original.eml"', 'Content-Transfer-Encoding: base64', '', Buffer.from(eml(id, subject)).toString('base64'), '--x--', ''].join('\r\n'));

test('reads forwarded mail once, ignores other mail, and keeps the user’s choice', async () => {
  const root = mkdtempSync(path.join(os.tmpdir(), 'app-mail-'));
  mkdirSync(path.join(root, 'data'));
  writeFileSync(path.join(root, 'data', 'applications.md'), '| # | Date | Company | Role | Score | Status | PDF | Report | Notes |\n|---|---|---|---|---|---|---|---|---|\n| 2 | 2027-01-01 | Acme | PM | N/A | Applied | ❌ | — | — |\n');
  const messages = [forwarded('a@x', 'Your application'), forwarded('b@x', 'Not mine', 'stranger@else.test'), Buffer.from('From: stranger@else.test\r\nSubject: Fwd: spam\r\n\r\nhello')];
  const mail = createMail(root, { user: 'u', password: 'p', senders: ['me@gmail.test', undefined], read: async () => ({ messages, folders: {} }) });
  try {
    assert.equal(await mail.check(), 1);
    assert.equal(await mail.check(), 0);
    const [email] = mail.list().emails;
    assert.deepEqual([email.from, email.subject, email.job], ['"Acme Hiring" <hr@acme.example>', 'Your application', '2']);
    assert.match(email.text, /Hello there/);
    assert.ok(mail.change(email.id, { job: null }));
    assert.equal(mail.list().emails[0].job, null);
    mail.change(email.id, { hidden: true });
    assert.equal(await mail.check(), 0);
    assert.equal(mail.list().emails.length, 0);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('accepts a forward made by hand, and takes the sender from its quoted header', async () => {
  const source = Buffer.from(['From: Me <me@gmail.test>', 'Subject: Fwd: WG: Your application', 'Message-ID: <f@x>', 'Content-Type: text/plain; charset=utf-8', '',
    '---------- Forwarded message ---------', 'Von: Acme Hiring <hr@acme.example>', 'Subject: Your application', 'To: <me@gmail.test>', '', 'Thank you for applying.'].join('\r\n'));
  const email = await jobEmail(source, ['me@gmail.test']);
  assert.deepEqual([email.from, email.subject], ['Acme Hiring <hr@acme.example>', 'Your application']);
  assert.match(email.text, /Thank you/);
  assert.equal(await jobEmail(source, ['other@gmail.test']), null);
});

test('an email without a job is matched when the job is added later, unless unset by hand', async () => {
  const root = mkdtempSync(path.join(os.tmpdir(), 'app-mail-'));
  mkdirSync(path.join(root, 'data'));
  const tracker = (rows) => writeFileSync(path.join(root, 'data', 'applications.md'), `| # | Date | Company | Role | Score | Status | PDF | Report | Notes |\n|---|---|---|---|---|---|---|---|---|\n${rows}`);
  tracker('');
  const messages = [forwarded('a@x', 'Your application'), forwarded('b@x', 'Your application')];
  const mail = createMail(root, { user: 'u', password: 'p', senders: ['me@gmail.test'], read: async () => ({ messages, folders: {} }) });
  try {
    await mail.check();
    assert.deepEqual(mail.list().emails.map((e) => e.job), [null, null]);
    mail.change('<b@x>', { job: null });
    tracker('| 2 | 2027-01-01 | Acme | PM | N/A | Applied | ❌ | — | — |\n');
    assert.deepEqual(Object.fromEntries(mail.list().emails.map((e) => [e.id, e.job])), { '<a@x>': '2', '<b@x>': null });
  } finally { rmSync(root, { recursive: true, force: true }); }
});
