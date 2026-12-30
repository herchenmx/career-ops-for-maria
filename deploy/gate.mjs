// Password screen in front of the web UI, which has no login of its own.
// Also shows a warning on every page when saving to GitHub is failing.
import http from 'node:http';
import { createHash, timingSafeEqual } from 'node:crypto';
import { readFileSync } from 'node:fs';

const { APP_PASSWORD, PORT = '10000', UPSTREAM_PORT = '4317', SYNC_STATUS_FILE = '/tmp/sync-status' } = process.env;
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

// TEST: does a request from this server to its own public address keep a free
// Render service awake? Pings every 12.5 minutes for two hours after a start,
// then stops. The log lines are the evidence.
const PING_EVERY = 12.5 * 60 * 1000;
const PING_FOR = 2 * 60 * 60 * 1000;
const PING_AGENT = 'career-ops-self-ping';
const { RENDER_EXTERNAL_URL } = process.env;
if (RENDER_EXTERNAL_URL) {
  const started = Date.now();
  const timer = setInterval(async () => {
    if (Date.now() - started > PING_FOR) {
      clearInterval(timer);
      console.log('self-ping: test window over, no more pings');
      return;
    }
    const minute = ((Date.now() - started) / 60000).toFixed(1);
    try {
      const r = await fetch(`${RENDER_EXTERNAL_URL}/healthz`, { headers: { 'user-agent': PING_AGENT }, signal: AbortSignal.timeout(90000) });
      console.log(`self-ping: minute ${minute}, status ${r.status}`);
    } catch (e) {
      console.log(`self-ping: minute ${minute}, failed (${e.message})`);
    }
  }, PING_EVERY);
}

// Logs outside visits, at most once a minute, so the test can tell whether
// someone else kept the server awake. Render's own health checks are left out.
let lastVisitLog = 0;
function logVisit(req) {
  const agent = String(req.headers['user-agent'] || '');
  if (agent === PING_AGENT || agent.startsWith('Render/')) return;
  if (Date.now() - lastVisitLog < 60000) return;
  lastVisitLog = Date.now();
  console.log(`visit: ${req.method} ${String(req.url).split('?')[0].slice(0, 80)}`);
}

http.createServer((req, res) => {
  logVisit(req);
  if (req.url === '/healthz') return res.end('ok');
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
