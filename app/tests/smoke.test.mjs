// The app in a real browser, reached through the password gate as on Render.
// Made-up data only; nothing leaves this machine.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, appendFileSync, writeFileSync } from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, devices } from 'playwright';
import { createApp } from '../server.mjs';

const password = 'a-long-test-password';
const root = mkdtempSync(path.join(os.tmpdir(), 'app-smoke-'));
const gateFile = fileURLToPath(new URL('../../deploy/gate.mjs', import.meta.url));
let server, gate, browser, base;

const freePort = () => new Promise((resolve) => {
  const s = net.createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); });
});

before(async () => {
  for (const d of ['data', 'jds', 'reports', 'modes', 'config']) mkdirSync(path.join(root, d));
  writeFileSync(path.join(root, 'data', 'applications.md'), '# Applications Tracker\n\n| # | Date | Company | Role | Score | Status | PDF | Report | Notes |\n|---|---|---|---|---|---|---|---|---|\n');
  writeFileSync(path.join(root, 'cv.md'), '# Sam Test\n\n## Experience\n\n- Built things.\n');
  writeFileSync(path.join(root, 'portals.yml'), 'title_filter:\n  positive:\n    - "PM"\n  negative: []\ntracked_companies:\n  - name: Old Co\n    careers_url: https://jobs.ashbyhq.com/oldco\n    enabled: true\n');
  const finished = (file, text) => async () => writeFileSync(path.join(root, file), text);
  server = createApp({
    root, password, syncStatusFile: path.join(root, 'none'),
    fetchPosting: async (url) => ({ url, company: 'Acme', role: 'Product Manager', text: 'Build made-up things.' }),
    evaluate: finished('data/evaluated', 'yes'),
    write: finished('data/written', 'yes'),
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const port = await freePort();
  gate = spawn(process.execPath, [gateFile], {
    env: { PATH: process.env.PATH, APP_PASSWORD: password, PORT: String(port), APP_PORT: String(server.address().port), UPSTREAM_PORT: String(await freePort()) },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  await new Promise((resolve, reject) => { gate.stdout.once('data', resolve); gate.once('exit', () => reject(new Error('the gate did not start'))); });
  base = `http://127.0.0.1:${port}`;
  browser = await chromium.launch();
});
after(async () => {
  await browser?.close();
  gate?.kill();
  server?.close();
  rmSync(root, { recursive: true, force: true });
});

async function signIn(options) {
  const context = await browser.newContext(options);
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.setDefaultTimeout(30_000); // Render's free build machine is slow
  await page.goto(`${base}/app/`);
  await page.fill('#password', password);
  await page.click('button');
  await page.waitForURL(`${base}/app/`);
  return { context, page, errors };
}
const tracker = () => readFileSync(path.join(root, 'data', 'applications.md'), 'utf8');
const until = async (check) => { for (let i = 0; i < 300 && !check(); i++) await new Promise((r) => setTimeout(r, 100)); assert.ok(check()); };

test('the front door passes the app through, locked, and sends every other address to it', async () => {
  assert.equal((await fetch(`${base}/healthz`)).status, 200);
  for (const address of ['/', '/api/tracker', '/index.html']) {
    const res = await fetch(`${base}${address}`, { redirect: 'manual' });
    assert.deepEqual([res.status, res.headers.get('location')], [303, '/app/'], address);
  }
  assert.equal((await fetch(`${base}/app/api/jobs`)).status, 401);
});

test('laptop: add a job, change it, and open every screen', async () => {
  const { context, page, errors } = await signIn({ viewport: { width: 1280, height: 800 } });
  await page.getByText('No jobs yet.').waitFor();

  await page.click('#add-open');
  await page.fill('#add-link input', 'https://jobs.example/1');
  await page.click('#add-link button');
  await page.click('#add-job button.primary');
  const row = page.locator('tbody tr');
  await row.getByText('Acme').waitFor();

  await row.locator('select').selectOption('Interview');
  await until(() => tracker().includes('| Interview |'));

  await row.getByRole('button', { name: 'Add' }).click();
  await page.fill('#note-form textarea', 'Call Sam');
  await page.click('#note-form button.primary');
  await row.getByText('Call Sam').waitFor();

  await row.getByRole('button', { name: 'View' }).click();
  await page.locator('#doc .doc-body').getByText('Build made-up things.').waitFor();
  await page.click('#doc button[aria-label=Close]');

  await row.getByRole('button', { name: 'N/A' }).click();
  await page.getByRole('button', { name: 'Run evaluation' }).click();
  await until(() => { try { return readFileSync(path.join(root, 'data', 'evaluated'), 'utf8') === 'yes'; } catch { return false; } });

  // A CV or letter is offered only before applying.
  const create = row.getByRole('button', { name: 'Create' });
  assert.equal(await create.count(), 0); // Interview
  await row.locator('select').selectOption('Evaluated');
  await create.first().click();
  await page.getByRole('button', { name: 'Write it' }).click();
  await until(() => { try { return readFileSync(path.join(root, 'data', 'written'), 'utf8') === 'yes'; } catch { return false; } });
  await page.click('#editor button[aria-label=Close]');

  await page.click('#files-open');
  const text = page.locator('#file-form textarea');
  await page.waitForFunction(() => document.querySelector('#file-form textarea').value.includes('Sam Test'));
  await text.fill('# Sam Test\n\nEdited.\n');
  await page.click('#file-form button.primary');
  await page.getByText('Saved.').waitFor();
  assert.match(readFileSync(path.join(root, 'cv.md'), 'utf8'), /Edited\./);
  await page.frameLocator('#file-preview').getByText('Edited.').waitFor();
  await page.click('#files-close');

  await page.click('#scan-open');
  await page.locator('#company-count', { hasText: '(1 on)' }).waitFor();
  await page.click('#scan summary >> text=Companies');
  await page.getByRole('checkbox', { name: 'Old Co' }).uncheck();
  await until(() => readFileSync(path.join(root, 'portals.yml'), 'utf8').includes('enabled: false'));
  await page.click('#scan summary >> text=Keywords');
  await page.fill('#keyword-form textarea[name=positive]', 'Product');
  await page.click('#keyword-form button.primary');
  await page.getByText('Keywords saved.').waitFor();
  await page.click('#scan-enabled');
  await until(() => { try { return JSON.parse(readFileSync(path.join(root, 'data', 'app-scan.json'), 'utf8')).enabled; } catch { return false; } });
  await page.click('#scan-close');

  await page.click('#usage-open');
  await page.getByText('Hours in use').waitFor();
  await page.click('#doc button[aria-label=Close]');

  // Headings and the menu sort the list.
  appendFileSync(path.join(root, 'data', 'applications.md'), '| 2 | 2026-01-05 | Zeta | Analyst | N/A | Applied | ❌ | — | |\n');
  await page.reload();
  await page.locator('main tbody tr').nth(1).waitFor();
  const companies = () => page.locator('main tbody td:nth-child(3)').allTextContents();
  const heading = (name) => page.locator('main th .sort', { hasText: name });
  await heading('Company').click();
  const aToZ = await companies();
  assert.deepEqual(aToZ, ['Acme', 'Zeta']);
  await heading('Company').click();
  assert.deepEqual(await companies(), [...aToZ].reverse());
  await heading('Role').click();
  assert.equal(await page.locator('main th[aria-sort=ascending]').textContent(), 'Role ↑');
  await heading('Date').click();
  assert.deepEqual(await companies(), ['Acme', 'Zeta']);
  await heading('Date').click();
  assert.deepEqual(await companies(), ['Zeta', 'Acme']);

  await page.click('#mail-open');
  await page.getByText('The mailbox is not set up on the server.').waitFor();
  await page.click('#mail button[aria-label=Close]');

  await page.fill('#search', 'nothing like this');
  await page.getByText('No job matches.').waitFor();

  assert.deepEqual(errors, []);
  await context.close();
});

test('phone: the list opens a job sheet', async () => {
  const { context, page, errors } = await signIn(devices['Pixel 7']);
  await page.selectOption('#sort', 'Company:up');
  assert.deepEqual(await page.locator('#cards strong').allTextContents(), ['Acme', 'Zeta']);
  await page.selectOption('#sort', 'Company:down');
  assert.deepEqual(await page.locator('#cards strong').allTextContents(), ['Zeta', 'Acme']);
  await page.selectOption('#sort', 'Date:down');
  // The status changes from the list; notes are not shown there.
  const card = page.locator('#cards li').first();
  await card.locator('select').selectOption('Applied');
  await card.locator('select.applied').waitFor();
  // The score on a card opens the evaluation at once.
  await card.getByRole('button', { name: /^Evaluation of/ }).click();
  await page.locator('#doc h2', { hasText: 'Evaluation' }).waitFor();
  assert.equal(await page.locator('#job[open]').count(), 0);
  await page.mouse.click(5, 5);
  await page.locator('#doc').waitFor({ state: 'hidden' });
  assert.equal(await page.locator('dialog[open]').count(), 0);
  assert.equal(await page.locator('#cards .meta').count(), 0);
  // Sheets have no close button; a tap outside closes them, asking if something would be lost.
  await page.click('#add-open');
  assert.equal(await page.getByRole('button', { name: 'Close' }).count(), 0);
  await page.mouse.click(5, 5);
  await page.locator('#add').waitFor({ state: 'hidden' });
  await page.locator('#cards .open').first().click();
  await page.locator('#job .job-role', { hasText: 'Product Manager' }).waitFor();
  await page.locator('#job .job-description', { hasText: 'Build made-up things.' }).waitFor();
  await page.locator('#job').getByRole('link', { name: 'Open job posting' }).waitFor();
  await page.locator('#job').getByRole('button', { name: /^Score/ }).click();
  await page.locator('#doc h2', { hasText: 'Evaluation' }).waitFor();
  assert.deepEqual(errors, []);
  await context.close();
});

test('usage stays on the device and is sent at the first open of the day', async () => {
  const log = () => { try { return readFileSync(path.join(root, 'data', 'app-usage.csv'), 'utf8').trim().split('\n'); } catch { return []; } };
  const before = log().length;
  const { context, page, errors } = await signIn({ viewport: { width: 1280, height: 800 } });
  await until(() => log().length === before + 1); // a new device: this is its first open today
  const kept = () => page.evaluate(() => JSON.parse(localStorage.getItem('app-usage')).lines);
  await page.reload();
  await page.locator('tbody').getByText('Acme').waitFor();
  assert.ok((await kept()).some((line) => line.includes(',open,')));
  assert.equal(log().length, before + 1); // nothing more was sent
  // The next day, the first open sends what was kept.
  await page.evaluate(() => localStorage.setItem('app-usage', JSON.stringify({ ...JSON.parse(localStorage.getItem('app-usage')), sentDay: '2000-01-01' })));
  await page.reload();
  await until(() => log().length > before + 1);
  await page.waitForFunction(() => JSON.parse(localStorage.getItem('app-usage')).lines.length === 0);
  assert.deepEqual(errors, []);
  await context.close();
});
