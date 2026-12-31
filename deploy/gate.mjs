// Password screen in front of the web UI, which has no login of its own.
// Also shows a warning on every page when saving to GitHub is failing.
import http from 'node:http';
import { createHash, timingSafeEqual } from 'node:crypto';
import { readFileSync } from 'node:fs';

const { APP_PASSWORD, PORT = '10000', UPSTREAM_PORT = '4317', APP_PORT = '4318', SYNC_STATUS_FILE = '/tmp/sync-status' } = process.env;
if (!APP_PASSWORD || APP_PASSWORD.length < 15) {
  console.error('APP_PASSWORD must be set and at least 15 characters long.');
  process.exit(1);
}
const digest = (s) => createHash('sha256').update(s).digest();
const expected = digest(APP_PASSWORD);

function authorised(req) {
  const [scheme, value] = String(req.headers.authorization || '').split(' ');
  if (scheme !== 'Basic' || !value) return false;
  const decoded = Buffer.from(value, 'base64').toString('utf8');
  return timingSafeEqual(digest(decoded.slice(decoded.indexOf(':') + 1)), expected);
}

const WARN_JS = `(async function check(){
  try {
    const t = (await (await fetch('/__gate/status', {cache:'no-store'})).text()).trim();
    let el = document.getElementById('gate-warning');
    if (t && !el) { el = document.createElement('div'); el.id = 'gate-warning'; el.setAttribute('role','alert');
      el.style.cssText = 'position:fixed;left:0;right:0;bottom:0;z-index:99999;padding:12px;background:#b00020;color:#fff;text-align:center;font:600 14px sans-serif';
      document.body.appendChild(el); }
    if (el) { el.textContent = t; el.hidden = !t; }
  } catch {}
  setTimeout(check, 10000);
})();`;

// A free Render service sleeps after 15 quiet minutes. Requesting its own public
// address counts as a visit (tested 2026-12-30), so ping every 12.5 minutes from
// 8:30 to midnight, German time. It cannot wake itself: the first visit of the
// day does that. 8:30 leaves room for a wake-up call shortly before 9.
const PING_EVERY = 12.5 * 60 * 1000;
const clock = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Berlin', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const inPingHours = () => clock.format(new Date()) >= '08:30';
const { RENDER_EXTERNAL_URL, APP_TEST_MODE } = process.env;
const testCopy = APP_TEST_MODE === '1';
// A test copy is left to sleep, so it uses little of the free monthly hours.
if (RENDER_EXTERNAL_URL && !testCopy) {
  setInterval(async () => {
    if (!inPingHours()) return;
    try {
      const r = await fetch(`${RENDER_EXTERNAL_URL}/healthz`, { signal: AbortSignal.timeout(90000) });
      if (!r.ok) console.log(`self-ping: status ${r.status}`);
    } catch (e) {
      console.log(`self-ping: failed (${e.message})`);
    }
  }, PING_EVERY);
}

http.createServer((req, res) => {
  if (req.url === '/healthz') return res.end('ok');
  // A test copy has only the app.
  if (testCopy && req.url === '/') { res.writeHead(303, { Location: '/app/' }); return res.end(); }
  // The job tracker app (app/) has its own sign-in page and checks it itself.
  if (/^\/app($|[/?])/.test(req.url)) {
    const app = http.request({ host: '127.0.0.1', port: APP_PORT, method: req.method, path: req.url, headers: req.headers }, (r) => {
      res.writeHead(r.statusCode, r.headers);
      r.pipe(res);
    });
    app.on('error', () => { if (!res.headersSent) res.writeHead(502); res.end('The app is still starting. Reload in a moment.'); });
    res.on('close', () => app.destroy());
    return req.pipe(app);
  }
  if (!authorised(req)) {
    const delay = req.headers.authorization ? 1500 : 0; // slows password guessing
    return setTimeout(() => {
      res.writeHead(401, { 'WWW-Authenticate': 'Basic realm="career-ops", charset="UTF-8"' });
      res.end('Sign in required');
    }, delay);
  }
  if (req.url === '/__gate/warn.js') {
    res.writeHead(200, { 'Content-Type': 'text/javascript' });
    return res.end(WARN_JS);
  }
  if (req.url === '/__gate/status') {
    let text = '';
    try { text = readFileSync(SYNC_STATUS_FILE, 'utf8'); } catch { /* nothing to report */ }
    res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
    return res.end(text);
  }
  const headers = { ...req.headers };
  delete headers.authorization;
  const wantsPage = String(headers.accept || '').includes('text/html');
  if (wantsPage) { delete headers['accept-encoding']; delete headers['if-none-match']; delete headers['if-modified-since']; }
  const up = http.request({ host: '127.0.0.1', port: UPSTREAM_PORT, method: req.method, path: req.url, headers }, (r) => {
    if (wantsPage && String(r.headers['content-type']).includes('text/html')) {
      const chunks = [];
      r.on('data', (c) => chunks.push(c));
      r.on('end', () => {
        const body = Buffer.concat(chunks).toString('utf8').replace('</body>', '<script src="/__gate/warn.js"></script></body>');
        const out = { ...r.headers };
        delete out['content-length']; delete out['transfer-encoding']; delete out.etag;
        res.writeHead(r.statusCode, out);
        res.end(body);
      });
      return;
    }
    res.writeHead(r.statusCode, r.headers);
    r.pipe(res); // streams, so live progress updates arrive as they happen
  });
  up.on('error', () => { if (!res.headersSent) res.writeHead(502); res.end('The web UI is still starting. Reload in a moment.'); });
  res.on('close', () => up.destroy());
  req.pipe(up);
}).listen(Number(PORT), '0.0.0.0', () => console.log(`gate listening on ${PORT}`));
