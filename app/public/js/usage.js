// Noting when the app is used, and the Usage screen.
import { TIME_ZONE } from '../shared.js';
import { get, post } from './api.js';
import { $, el } from './dom.js';
import { openViewer } from './viewer.js';

// Kept on this device and sent at the first open of each day, so the data repo
// does not get a commit every time the app is opened or closed.
const windowId = Math.random().toString(36).slice(2, 10);
const KEY = 'app-usage';
const KEEP = 1000; // lines, if sending keeps failing

const stored = () => {
  try { return { lines: [], sentDay: '', ...JSON.parse(localStorage.getItem(KEY)) }; } catch { return { lines: [], sentDay: '' }; }
};
const store = (value) => localStorage.setItem(KEY, JSON.stringify(value));
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: TIME_ZONE }).format(new Date());

export async function logUsage(event) {
  const { lines, sentDay } = stored();
  const next = [...lines, `${new Date().toISOString()},${event},${windowId}`].slice(-KEEP);
  store({ lines: next, sentDay });
  const day = today();
  if (event !== 'open' || sentDay === day) return;
  try {
    await post('/app/api/usage', next.join('\n'));
  } catch {
    return; // kept, and sent at the next open
  }
  store({ lines: stored().lines.filter((line) => !next.includes(line)), sentDay: day });
}

const duration = (seconds) => {
  if (seconds === null) return 'open or missed';
  if (seconds < 60) return `${seconds} s`;
  const minutes = Math.round(seconds / 60);
  return minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
};
const statsTable = (head, rows) => el('div', { className: 'table' }, el('table', {},
  el('thead', {}, el('tr', {}, ...head.map((h) => el('th', {}, h)))),
  el('tbody', {}, ...rows.map((row) => el('tr', {}, ...row.map((v) => el('td', {}, v)))))));

$('#usage-open').addEventListener('click', async () => {
  const body = openViewer('Usage');
  body.classList.add('formatted');
  try {
    const { days, hours, sessions } = await get('/app/api/usage');
    body.replaceChildren(
      el('p', {}, `German time. ${days} ${days === 1 ? 'day' : 'days'} of use.`),
      el('h3', {}, 'Hours in use'),
      statsTable(['Hour', 'Days used'], hours.map((h) => [`${String(h.hour).padStart(2, '0')}:00`, String(h.days)])),
      el('h3', {}, 'Each use'),
      statsTable(['Day', 'From', 'To', 'Duration'], sessions.slice(0, 200).map((s) => [s.day, s.from, s.to || '—', duration(s.seconds)])),
    );
  } catch {
    body.textContent = 'The statistics could not be loaded.';
  }
});
