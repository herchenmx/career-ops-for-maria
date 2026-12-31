// The test copy (APP_TEST_MODE=1), started the way the server starts it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const start = fileURLToPath(new URL('../../deploy/start.sh', import.meta.url));
const freePort = () => new Promise((resolve) => {
  const s = net.createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); });
});

/** Start a test copy, run `check` on it, and stop it. */
async function testCopy(env, check) {
  const home = mkdtempSync(path.join(os.tmpdir(), 'app-test-copy-'));
  const [port, appPort] = [await freePort(), await freePort()];
  const password = 'a-long-test-password';
  const server = spawn('bash', [start], {
    detached: true,
    stdio: 'ignore',
    env: { PATH: process.env.PATH, HOME: home, APP_TEST_MODE: '1', APP_PASSWORD: password, PORT: String(port), APP_PORT: String(appPort),
      SYNC_STATUS_FILE: path.join(home, 'status'), ...env },
  });
  const base = `http://127.0.0.1:${port}`;
  try {
    let login;
    for (let i = 0; i < 300 && !login?.headers.get('set-cookie'); i++) {
      await new Promise((r) => setTimeout(r, 100));
      login = await fetch(`${base}/app/login`, { method: 'POST', body: new URLSearchParams({ password }), redirect: 'manual' }).catch(() => null);
    }
    const cookie = login.headers.get('set-cookie').split(';')[0];
    assert.equal((await fetch(base, { redirect: 'manual' })).headers.get('location'), '/app/');
    const jobs = await (await fetch(`${base}/app/api/jobs`, { headers: { cookie } })).json();
    const changed = await fetch(`${base}/app/api/jobs/1/status`, { method: 'POST', body: 'Applied', headers: { cookie } });
    assert.equal(changed.status, 200);
    await check({ jobs, home });
  } finally {
    process.kill(-server.pid);
    rmSync(home, { recursive: true, force: true });
  }
}

test('a test copy without a token shows made-up jobs', () => testCopy({}, ({ jobs }) => {
  assert.equal(jobs.rows.length, 6);
  assert.match(jobs.warning, /made-up data/);
}));

test('a test copy with a token shows the private data and cannot save it back', async () => {
  const repo = mkdtempSync(path.join(os.tmpdir(), 'app-test-repo-'));
  const git = (...args) => execFileSync('git', ['-C', repo, '-c', 'commit.gpgsign=false', '-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args]).toString();
  mkdirSync(path.join(repo, 'data'));
  writeFileSync(path.join(repo, 'data', 'applications.md'), '| # | Date | Company | Role | Score | Status | PDF | Report | Notes |\n|---|---|---|---|---|---|---|---|---|\n| 1 | 2026-01-01 | Private Co | Product Manager | N/A | Evaluated | ❌ | — | — |\n');
  git('init', '-q'); git('add', '-A'); git('commit', '-qm', 'data');
  const before = git('rev-parse', 'HEAD');
  try {
    await testCopy({ TRACKER_URL: `file://${repo}`, TRACKER_TOKEN: 'unused' }, ({ jobs, home }) => {
      assert.deepEqual(jobs.rows.map((r) => r.Company), ['Private Co']);
      assert.match(jobs.warning, /NOT saved/);
      assert.equal(execFileSync('git', ['-C', path.join(home, 'test-data'), 'remote']).toString(), '');
    });
    assert.equal(git('rev-parse', 'HEAD'), before);
    assert.equal(git('status', '--porcelain'), '');
  } finally {
    rmSync(repo, { recursive: true, force: true });
  }
});
