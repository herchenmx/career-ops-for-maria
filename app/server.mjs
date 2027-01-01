// The job tracker app. It reads the same files as career-ops and is served under
// /app. deploy/gate.mjs passes /app requests here without its own password
// prompt, so this server checks sign-in itself. The routes are in lib/routes/.
import http from 'node:http';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getCareerOpsRoot } from '../path-resolver.mjs';
import { COOKIE, MAX_AGE, issueToken, passwordMatches, signedIn } from './lib/auth.mjs';
import { CODE } from './lib/core.mjs';
import { writeDraft } from './lib/documents.mjs';
import { evaluateJob } from './lib/evaluate.mjs';
import { fetchJob } from './lib/fetch-job.mjs';
import { body, json, redirect, send } from './lib/http.mjs';
import { createPush } from './lib/push.mjs';
import { documentRoutes } from './lib/routes/documents.mjs';
import { fileRoutes } from './lib/routes/files.mjs';
import { jobRoutes } from './lib/routes/jobs.mjs';
import { linkedinRoutes } from './lib/routes/linkedin.mjs';
import { linkedinJobRoutes } from './lib/routes/linkedin-jobs.mjs';
import { createMail } from './lib/mail.mjs';
import { mailRoutes } from './lib/routes/mail.mjs';
import { scanRoutes } from './lib/routes/scan.mjs';
import { usageRoutes } from './lib/routes/usage.mjs';
import { createScanner } from './lib/scan.mjs';

const PUBLIC = path.join(path.dirname(fileURLToPath(import.meta.url)), 'public');
const FONTS = ['dm-sans-latin.woff2', 'dm-sans-latin-ext.woff2'];

// Served to anyone: the sign-in page and what an installed app needs.
const PUBLIC_FILES = {
  '/app/styles.css': 'text/css',
  '/app/login.html': 'text/html',
  '/app/manifest.webmanifest': 'application/manifest+json',
  '/app/sw.js': 'text/javascript',
  '/app/icon-192.png': 'image/png',
  '/app/icon-512.png': 'image/png',
};
// Served only when signed in. Listed once, so no request can name another file.
const PRIVATE_FILES = {
  '/app/': ['index.html', 'text/html'],
  '/app/app.js': ['app.js', 'text/javascript'],
  '/app/shared.js': ['shared.js', 'text/javascript'],
  ...Object.fromEntries(readdirSync(path.join(PUBLIC, 'js')).map((name) => [`/app/js/${name}`, [`js/${name}`, 'text/javascript']])),
};

export function createApp({ root, password, syncStatusFile, fetchPosting = fetchJob, evaluate = evaluateJob, write = writeDraft, scanOptions, checkBoard, linkedin = {}, mailbox }) {
  const push = createPush(root, password);
  const scanner = createScanner(root, { notify: push.notify, ...scanOptions });
  const mail = createMail(root, mailbox);
  const context = { root, syncStatusFile, fetchPosting, evaluate, write, push, scanner, checkBoard, linkedin, mail };
  const routes = [jobRoutes, documentRoutes, fileRoutes, scanRoutes, usageRoutes, linkedinRoutes, linkedinJobRoutes, mailRoutes].flatMap((make) => make(context));
  const asset = (name) => readFileSync(path.join(PUBLIC, name));

  async function signIn(req, res) {
    const given = new URLSearchParams(await body(req)).get('password') || '';
    if (!passwordMatches(password, given)) {
      await new Promise((r) => setTimeout(r, 1500)); // slows password guessing
      return redirect(res, '/app/login.html#wrong');
    }
    const secure = req.headers['x-forwarded-proto']?.startsWith('https') ? '; Secure' : '';
    return redirect(res, '/app/', {
      'Set-Cookie': `${COOKIE}=${issueToken(password)}; Path=/app; Max-Age=${MAX_AGE}; HttpOnly; SameSite=Lax${secure}`,
    });
  }

  async function handle(req, res) {
    const { pathname } = new URL(req.url, 'http://app');
    const get = req.method === 'GET';
    if (pathname === '/app') return redirect(res, '/app/');
    if (get && Object.hasOwn(PUBLIC_FILES, pathname)) return send(res, 200, PUBLIC_FILES[pathname], asset(pathname.slice('/app/'.length)));
    const font = FONTS.find((name) => pathname === `/app/fonts/${name}`);
    if (get && font) return send(res, 200, 'font/woff2', readFileSync(path.join(CODE, 'fonts', font)), { 'Content-Type': 'font/woff2' });
    if (req.method === 'POST' && pathname === '/app/login') return signIn(req, res);
    if (!signedIn(password, req.headers.cookie)) {
      return pathname.startsWith('/app/api/') ? json(res, { error: 'Signed out' }, 401) : redirect(res, '/app/login.html');
    }
    if (get && Object.hasOwn(PRIVATE_FILES, pathname)) {
      const [name, type] = PRIVATE_FILES[pathname];
      return send(res, 200, type, asset(name));
    }
    for (const { method, path: wanted, run } of routes) {
      if (method !== req.method) continue;
      const match = typeof wanted === 'string' ? (wanted === pathname ? [pathname] : null) : pathname.match(wanted);
      if (match) return run(req, res, match);
    }
    return json(res, { error: 'Not found' }, 404);
  }

  const server = http.createServer((req, res) => {
    handle(req, res).catch((e) => {
      console.error(`app: ${e.message}`);
      if (!res.headersSent) json(res, { error: 'Something went wrong' }, 500);
    });
  });
  server.scanner = scanner;
  server.mail = mail;
  return server;
}

/** The timer's work. An error here is logged, never allowed to stop the server. */
export async function everyMinute(scanner) {
  for (const [name, work] of [['scan', () => scanner.tick()], ['reminder', () => scanner.remind()]]) {
    try { await work(); } catch (e) { console.error(`app: ${name} failed: ${e.message}`); }
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { APP_PASSWORD, APP_PORT = '4318', SYNC_STATUS_FILE = '/tmp/sync-status' } = process.env;
  if (!APP_PASSWORD) { console.error('app: APP_PASSWORD must be set.'); process.exit(1); }
  const linkedin = { clientId: process.env.LINKEDIN_CLIENT_ID, clientSecret: process.env.LINKEDIN_CLIENT_SECRET, token: process.env.LINKEDIN_KEY, baseUrl: process.env.RENDER_EXTERNAL_URL };
  const server = createApp({ root: getCareerOpsRoot(), password: APP_PASSWORD, syncStatusFile: SYNC_STATUS_FILE, linkedin, mailbox: { user: process.env.GMX_EMAIL, password: process.env.GMX_APP_PASSWORD, senders: [process.env.GMAIL_1, process.env.GMAIL_2] } });
  server.listen(Number(APP_PORT), '127.0.0.1', () => console.log(`app listening on ${APP_PORT}`));
  // Automatic scans run only while the server is awake; a missed one runs on the next tick.
  // A test copy does nothing by itself: no scans, no reminders.
  if (process.env.APP_TEST_MODE !== '1') {
    setInterval(() => everyMinute(server.scanner), 60_000);
    // Mail is looked for soon after waking, then every five minutes.
    setTimeout(() => server.mail.check(), 15_000);
    setInterval(() => server.mail.check(), 5 * 60_000);
  }
}
