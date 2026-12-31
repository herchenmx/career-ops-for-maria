// The test copy (APP_TEST_MODE=1), started the way the server starts it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const start = fileURLToPath(new URL('../../deploy/start.sh', import.meta.url));
const freePort = () => new Promise((resolve) => {
  const s = net.createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); });
});

test('a test copy shows made-up jobs and never fetches the private repo', async () => {
  const home = mkdtempSync(path.join(os.tmpdir(), 'app-test-copy-'));
  const [port, appPort] = [await freePort(), await freePort()];
  const password = 'a-long-test-password';
  const server = spawn('bash', [start], {
    detached: true,
    stdio: 'ignore',
    env: { PATH: process.env.PATH, HOME: home, APP_TEST_MODE: '1', APP_PASSWORD: password, PORT: String(port), APP_PORT: String(appPort),
      SYNC_STATUS_FILE: path.join(home, 'status'), TRACKER_URL: 'file:///does-not-exist', TRACKER_TOKEN: 'unused' },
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
    assert.equal(jobs.rows.length, 6);
    assert.match(jobs.warning, /made-up data/);
    const changed = await fetch(`${base}/app/api/jobs/1/status`, { method: 'POST', body: 'Applied', headers: { cookie } });
    assert.equal(changed.status, 200);
    assert.ok(!existsSync(path.join(home, 'career-ops-tracker')));
  } finally {
    process.kill(-server.pid);
    rmSync(home, { recursive: true, force: true });
  }
});
