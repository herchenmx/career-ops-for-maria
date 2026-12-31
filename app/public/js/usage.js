// Noting when the app is used, and the Usage screen.
import { get } from './api.js';
import { $, el } from './dom.js';
import { openViewer } from './viewer.js';

const windowId = Math.random().toString(36).slice(2, 10);
export const logUsage = (event) => navigator.sendBeacon('/app/api/usage', `${event} ${windowId}`);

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
