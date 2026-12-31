// The server's front door: the health check, staying awake, and passing requests to
// the job tracker app (app/), which has its own sign-in and checks it itself.
import http from 'node:http';

const { APP_PASSWORD, PORT = '10000', APP_PORT = '4318' } = process.env;
if (!APP_PASSWORD || APP_PASSWORD.length < 15) {
  console.error('APP_PASSWORD must be set and at least 15 characters long.');
  process.exit(1);
}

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
  // Everything lives under /app; other addresses (and old bookmarks) lead there.
  if (!/^\/app($|[/?])/.test(req.url)) { res.writeHead(303, { Location: '/app/' }); return res.end(); }
  const app = http.request({ host: '127.0.0.1', port: APP_PORT, method: req.method, path: req.url, headers: req.headers }, (r) => {
    res.writeHead(r.statusCode, r.headers);
    r.pipe(res);
  });
  app.on('error', () => { if (!res.headersSent) res.writeHead(502); res.end('The app is still starting. Reload in a moment.'); });
  res.on('close', () => app.destroy());
  req.pipe(app);
}).listen(Number(PORT), '0.0.0.0', () => console.log(`gate listening on ${PORT}`));
