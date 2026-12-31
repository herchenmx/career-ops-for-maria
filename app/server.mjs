// The job tracker app. It reads the same files as career-ops and is served under
// /app. deploy/gate.mjs passes /app requests here without its own password
// prompt, so this server checks sign-in itself.
import http from 'node:http';
import { appendFileSync, mkdirSync, readFileSync } from 'node:fs';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { COOKIE, MAX_AGE, issueToken, passwordMatches, signedIn } from './lib/auth.mjs';
import { Duplicate, addJob } from './lib/add-job.mjs';
import { cvDocument } from './lib/cv-markdown.mjs';
import { FILES, FileProblem, readUserFile, saveUserFile } from './lib/files.mjs';
import { reportHtml } from './lib/report-html.mjs';
import { usageStats } from './lib/usage.mjs';
import { PortalProblem, addCompany, readPortals, setEnabled, setKeywords } from './lib/portals.mjs';
import { createPush } from './lib/push.mjs';
import { FREQUENCIES, createScanner } from './lib/scan.mjs';
import { extractCellUrl } from '../tracker-parse.mjs';
import { KINDS, ON_SCREEN_CSS, documentHtml, makePdf, pdfPath, readDocument, saveDraft, startWriting, writeDraft, writing } from './lib/documents.mjs';
import { EvaluationError, blocker, evaluateJob, evaluations, startEvaluation } from './lib/evaluate.mjs';
import { fetchJob, jobUrl } from './lib/fetch-job.mjs';
import { readRowDocument, readTracker, statusLabels } from './lib/tracker.mjs';
import { getCareerOpsRoot } from '../path-resolver.mjs';
import { cell } from '../tracker-utils.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const STATES_FILE = path.join(HERE, '..', 'templates', 'states.yml');
const SET_STATUS = path.join(HERE, '..', 'set-status.mjs');
const run = promisify(execFile);
const FONTS = ['dm-sans-latin.woff2', 'dm-sans-latin-ext.woff2'];
const PREVIEW_CSP = "default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src 'self'; frame-ancestors 'self'";

const PUBLIC_FILES = {
  '/app/styles.css': 'text/css',
  '/app/login.html': 'text/html',
  '/app/manifest.webmanifest': 'application/manifest+json',
  '/app/sw.js': 'text/javascript',
  '/app/icon-192.png': 'image/png',
  '/app/icon-512.png': 'image/png',
};
const PRIVATE_FILES = { '/app/': ['index.html', 'text/html'], '/app/app.js': ['app.js', 'text/javascript'] };

const body = (req, limit = 10_000) => new Promise((resolve, reject) => {
  let data = '';
  req.on('data', (c) => { data += c; if (data.length > limit) { reject(new Error('too large')); req.destroy(); } });
  req.on('end', () => resolve(data));
  req.on('error', reject);
});

export function createApp({ root, password, syncStatusFile, fetchPosting = fetchJob, evaluate = evaluateJob, write = writeDraft, scanOptions, checkBoard }) {
  const push = createPush(root, password);
  const scanner = createScanner(root, { notify: push.notify, ...scanOptions });
  const send = (res, status, type, content, extra = {}) => {
    res.writeHead(status, {
      'Content-Type': type.startsWith('image/') ? type : `${type}; charset=utf-8`,
      'Cache-Control': 'no-store',
      'Content-Security-Policy': "default-src 'self'; frame-ancestors 'none'",
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
      ...extra,
    });
    res.end(content);
  };
  const json = (res, value, status = 200) => send(res, status, 'application/json', JSON.stringify(value));
  const redirect = (res, to, extra = {}) => { res.writeHead(303, { Location: to, ...extra }); res.end(); };
  const asset = (name) => readFileSync(path.join(HERE, 'public', name));
  const syncWarning = () => { try { return readFileSync(syncStatusFile, 'utf8').trim(); } catch { return ''; } };

  async function handle(req, res) {
    const url = new URL(req.url, 'http://app');
    const { pathname } = url;
    if (pathname === '/app') return redirect(res, '/app/');
    if (req.method === 'GET' && Object.hasOwn(PUBLIC_FILES, pathname)) {
      return send(res, 200, PUBLIC_FILES[pathname], asset(pathname.slice('/app/'.length)));
    }
    const font = FONTS.find((name) => pathname === `/app/fonts/${name}`);
    if (req.method === 'GET' && font) {
      return send(res, 200, 'font/woff2', readFileSync(path.join(HERE, '..', 'fonts', font)), { 'Content-Type': 'font/woff2' });
    }
    if (req.method === 'POST' && pathname === '/app/login') {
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
    if (!signedIn(password, req.headers.cookie)) {
      return pathname.startsWith('/app/api/') ? json(res, { error: 'Signed out' }, 401) : redirect(res, '/app/login.html');
    }
    if (req.method === 'GET' && Object.hasOwn(PRIVATE_FILES, pathname)) {
      const [name, type] = PRIVATE_FILES[pathname];
      return send(res, 200, type, asset(name));
    }
    if (req.method === 'GET' && pathname === '/app/api/jobs') {
      return json(res, {
        ...readTracker(root),
        statuses: statusLabels(STATES_FILE),
        warning: syncWarning(),
        ...evaluations(),
        ...writing(),
      });
    }
    const doc = pathname.match(/^\/app\/api\/jobs\/(\d+)\/(jd|report)$/);
    if (req.method === 'GET' && doc) {
      const text = readRowDocument(root, doc[1], doc[2]);
      if (text === null) return json(res, { error: 'Not found' }, 404);
      return json(res, doc[2] === 'report' ? { text, html: reportHtml(text) } : { text });
    }
    if (req.method === 'POST' && pathname === '/app/api/fetch') {
      const url = jobUrl(await body(req, 4000));
      if (!url) return json(res, { error: 'That does not contain a web link.' }, 400);
      try {
        return json(res, await fetchPosting(url));
      } catch (e) {
        console.error(`app: fetch failed: ${e.message}`);
        return json(res, { url, company: '', role: '', text: '', problem: e.message === 'fetch failed' || e.name === 'TimeoutError' ? 'The posting could not be fetched.' : e.message });
      }
    }
    if (req.method === 'POST' && pathname === '/app/api/jobs') {
      let job;
      try { job = JSON.parse(await body(req, 200_000)); } catch { return json(res, { error: 'Unreadable request' }, 400); }
      const url = jobUrl(job?.url);
      if (!url || !String(job.company || '').trim() || !String(job.role || '').trim()) {
        return json(res, { error: 'Link, company and role are needed.' }, 400);
      }
      if (!statusLabels(STATES_FILE).includes(job.status)) return json(res, { error: 'Choose a status.' }, 400);
      try {
        const id = await addJob(root, { url, company: job.company, role: job.role, status: job.status, text: String(job.text || '') });
        appendFileSync(path.join(root, 'data', 'app-status-log.csv'), `${new Date().toISOString()},${id},,${job.status}\n`);
        return json(res, { id }, 201);
      } catch (e) {
        if (e instanceof Duplicate) return json(res, { error: e.message }, 409);
        throw e;
      }
    }
    // Changes go through career-ops' own set-status.mjs, which keeps
    // data/status-log.tsv by date. The app's log adds the time of day.
    const change = pathname.match(/^\/app\/api\/jobs\/(\d+)\/status$/);
    if (req.method === 'POST' && change) {
      const [, id] = change;
      const status = await body(req, 40);
      if (!statusLabels(STATES_FILE).includes(status)) return json(res, { error: 'Unknown status' }, 400);
      const row = readTracker(root).rows.find((r) => r['#'] === id);
      if (!row) return json(res, { error: 'Not found' }, 404);
      if (row.Status === status) return json(res, { status });
      await run(process.execPath, [SET_STATUS, '--row', id, status, '--source', 'web', '--detach-jd-archive', '--json'], {
        env: { ...process.env, CAREER_OPS_ROOT: root }, timeout: 30_000,
      });
      appendFileSync(path.join(root, 'data', 'app-status-log.csv'), `${new Date().toISOString()},${id},${row.Status},${status}\n`);
      return json(res, { status });
    }
    // Notes are saved through set-status.mjs too, leaving the status as it is.
    // `was` is what the person started from, so a newer note is never overwritten.
    const note = pathname.match(/^\/app\/api\/jobs\/(\d+)\/notes$/);
    if (req.method === 'POST' && note) {
      const [, id] = note;
      let sent;
      try { sent = JSON.parse(await body(req, 20_000)); } catch { sent = null; }
      if (typeof sent?.notes !== 'string' || typeof sent.was !== 'string') return json(res, { error: 'Unreadable request' }, 400);
      const row = readTracker(root).rows.find((r) => r['#'] === id);
      if (!row) return json(res, { error: 'Not found' }, 404);
      const old = row.Notes === undefined || row.Notes === '—' ? '' : row.Notes;
      const notes = cell(sent.notes) || '';
      if (old !== (sent.was === '—' ? '' : sent.was)) {
        return json(res, { error: 'These notes were changed elsewhere. Close this, reload and try again.' }, 409);
      }
      if (notes === old) return json(res, { notes });
      if (old.startsWith('--')) return json(res, { error: 'A note starting with -- cannot be changed here.' }, 400);
      await run(process.execPath, [SET_STATUS, '--row', id, '--keep-status', ...(old ? ['--replace-note', old] : []),
        `--note=${notes || '—'}`, '--source', 'web', '--json'], {
        env: { ...process.env, CAREER_OPS_ROOT: root }, timeout: 30_000,
      });
      return json(res, { notes });
    }
    const evaluation = pathname.match(/^\/app\/api\/jobs\/(\d+)\/evaluate$/);
    if (req.method === 'POST' && evaluation) {
      const why = blocker(root, evaluation[1]);
      if (why) return json(res, { error: why }, 409);
      startEvaluation(root, evaluation[1], evaluate);
      return json(res, {}, 202);
    }
    const written = pathname.match(/^\/app\/api\/jobs\/(\d+)\/(cv|letter)(?:\/(write|draft|preview|pdf))?$/);
    if (written && Object.hasOwn(KINDS, written[2])) {
      const [, id, kind, action = ''] = written;
      try {
        if (req.method === 'GET' && !action) return json(res, readDocument(root, id, kind));
        if (req.method === 'GET' && action === 'preview') {
          return send(res, 200, 'text/html', await documentHtml(root, id, kind, { preview: true }), { 'Content-Security-Policy': PREVIEW_CSP });
        }
        if (req.method === 'GET' && action === 'pdf') {
          const file = pdfPath(root, id, kind);
          return file
            ? send(res, 200, 'application/pdf', readFileSync(file), { 'Content-Type': 'application/pdf', 'Content-Disposition': `inline; filename="${path.basename(file)}"` })
            : json(res, { error: 'Not found' }, 404);
        }
        if (req.method === 'POST' && action === 'write') {
          const language = await body(req, 10);
          readDocument(root, id, kind); // the job must exist
          startWriting(root, id, kind, language, write);
          return json(res, {}, 202);
        }
        if (req.method === 'POST' && action === 'draft') {
          let sent;
          try { sent = JSON.parse(await body(req, 200_000)); } catch { return json(res, { error: 'Unreadable request' }, 400); }
          saveDraft(root, id, kind, sent || {});
          return json(res, {});
        }
        if (req.method === 'POST' && action === 'pdf') return json(res, { warnings: await makePdf(root, id, kind) });
      } catch (e) {
        if (e instanceof EvaluationError) return json(res, { error: e.message }, 409);
        throw e;
      }
    }
    const userFile = pathname.match(/^\/app\/api\/files\/(cv|profile|notes)(\/preview)?$/);
    if (userFile && Object.hasOwn(FILES, userFile[1])) {
      const [, key, preview] = userFile;
      if (req.method === 'GET' && preview && key === 'cv') {
        const page = cvDocument(readUserFile(root, key).text, 'CV', { fontBase: '/app/fonts', extraCss: ON_SCREEN_CSS });
        return send(res, 200, 'text/html', page, { 'Content-Security-Policy': PREVIEW_CSP });
      }
      if (req.method === 'GET' && !preview) return json(res, readUserFile(root, key));
      if (req.method === 'POST' && !preview) {
        let sent;
        try { sent = JSON.parse(await body(req, 200_000)); } catch { return json(res, { error: 'Unreadable request' }, 400); }
        try {
          return json(res, saveUserFile(root, key, sent?.text, sent?.version));
        } catch (e) {
          if (e instanceof FileProblem) return json(res, { error: e.message }, 409);
          throw e;
        }
      }
    }
    if (req.method === 'GET' && pathname === '/app/api/scan') {
      let portals = { companies: [], keywords: { positive: [], negative: [] } };
      let problem = '';
      try { portals = readPortals(root); } catch (e) { problem = e instanceof PortalProblem ? e.message : 'portals.yml could not be read.'; }
      const matches = readTracker(root).rows.filter((r) => r.Status === 'Speculative')
        .map((r) => ({ id: r['#'], company: r.Company, role: r.Role, url: extractCellUrl(r.URL || '') }));
      return json(res, { ...scanner.state(), frequencies: FREQUENCIES, pushKey: push.publicKey, ...portals, problem, matches });
    }
    if (req.method === 'POST' && /^\/app\/api\/(scan|push)(\/|$)/.test(pathname)) {
      let sent;
      try { sent = JSON.parse((await body(req, 100_000)) || '{}'); } catch { sent = null; }
      if (!sent || typeof sent !== 'object') return json(res, { error: 'Unreadable request' }, 400);
      try {
        if (pathname === '/app/api/push') return push.subscribe(sent) ? json(res, {}) : json(res, { error: 'This device could not be registered.' }, 400);
        if (pathname === '/app/api/scan/run') { scanner.start(); return json(res, {}, 202); }
        if (pathname === '/app/api/scan/settings') return scanner.set(sent) ? json(res, {}) : json(res, { error: 'Unknown setting' }, 400);
        if (pathname === '/app/api/scan/companies') { await addCompany(root, sent, checkBoard); return json(res, {}, 201); }
        if (pathname === '/app/api/scan/companies/toggle') { setEnabled(root, String(sent.name), sent.enabled === true); return json(res, {}); }
        if (pathname === '/app/api/scan/keywords') { setKeywords(root, sent); return json(res, {}); }
      } catch (e) {
        if (e instanceof PortalProblem) return json(res, { error: e.message }, 409);
        throw e;
      }
      return json(res, { error: 'Not found' }, 404);
    }
    if (req.method === 'GET' && pathname === '/app/api/usage') return json(res, usageStats(root));
    // When the app is opened and closed, to tune the hours the server is kept awake.
    if (req.method === 'POST' && pathname === '/app/api/usage') {
      // The id tells apart the laptop, the phone and separate windows.
      const [event, id, ...rest] = (await body(req, 20)).split(' ');
      if ((event !== 'open' && event !== 'close') || (id !== undefined && !/^[a-z0-9]{1,12}$/.test(id)) || rest.length) return json(res, { error: 'Unknown event' }, 400);
      mkdirSync(path.join(root, 'data'), { recursive: true });
      appendFileSync(path.join(root, 'data', 'app-usage.csv'), `${new Date().toISOString()},${event}${id ? `,${id}` : ''}\n`);
      return send(res, 204, 'text/plain', '');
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
  const server = createApp({ root: getCareerOpsRoot(), password: APP_PASSWORD, syncStatusFile: SYNC_STATUS_FILE });
  server.listen(Number(APP_PORT), '127.0.0.1', () => console.log(`app listening on ${APP_PORT}`));
  // Automatic scans run only while the server is awake; a missed one runs on the next tick.
  setInterval(() => {
    everyMinute(server.scanner);
  }, 60_000);
}
