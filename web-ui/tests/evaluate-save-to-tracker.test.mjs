/**
 * POST /api/evaluate/save-to-tracker — files an evaluation that already ran:
 * report (with the archived JD) + one tracker row, no LLM call.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

let server, baseUrl, root;

before(async () => {
  root = mkdtempSync(join(tmpdir(), 'stt-root-'));
  mkdirSync(join(root, 'data'), { recursive: true });
  writeFileSync(join(root, 'cv.md'), '# CV\n');
  writeFileSync(join(root, 'portals.yml'), 'tracked_companies: []\n');
  process.env.CAREER_OPS_ROOT = root;
  const { createApp } = await import('../server/index.mjs');
  const app = createApp();
  await new Promise((r) => { server = app.listen(0, '127.0.0.1', () => { baseUrl = `http://127.0.0.1:${server.address().port}`; r(); }); });
});

after(() => {
  delete process.env.CAREER_OPS_ROOT;
  if (root) rmSync(root, { recursive: true, force: true });
  return new Promise((r) => server.close(r));
});

const markdown = `# Evaluation: Acme — Product Manager

**Date:** 2026-01-01
**Score:** 4.2/5
**URL:** —
**PDF:** ❌
**Legitimacy:** High Confidence

Body.

## Job Description (archived verbatim)

The posting text.
`;
const post = (body) => fetch(baseUrl + '/api/evaluate/save-to-tracker', {
  method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
});
const good = { markdown, company: 'Acme', role: 'Product Manager', url: 'https://example.com/jobs/1' };

test('saves the report with the JD and adds one Evaluated row', async () => {
  const d = await (await post(good)).json();
  assert.equal(d.duplicate, false);
  const report = readFileSync(join(root, 'reports', `${d.slug}.md`), 'utf8');
  assert.match(report, /\*\*URL:\*\* https:\/\/example\.com\/jobs\/1/);
  assert.match(report, /The posting text\./);
  const tracker = readFileSync(join(root, 'data', 'applications.md'), 'utf8');
  assert.ok(tracker.includes(`| Acme | Product Manager | 4.2/5 | Evaluated | ❌ | [${d.slug}](reports/${d.slug}.md) | evaluate · https://example.com/jobs/1 |`));
});

test('a second save of the same role writes nothing', async () => {
  const before = readFileSync(join(root, 'data', 'applications.md'), 'utf8');
  const d = await (await post(good)).json();
  assert.equal(d.duplicate, true);
  assert.equal(readFileSync(join(root, 'data', 'applications.md'), 'utf8'), before);
  assert.equal(readdirSync(join(root, 'reports')).length, 1);
});

test('refuses a missing field, a bad link and a report without a score', async () => {
  for (const bad of [{ ...good, company: '' }, { ...good, url: 'javascript:alert(1)' }, { ...good, markdown: '# x' }]) {
    assert.equal((await post(bad)).status, 400);
  }
});
