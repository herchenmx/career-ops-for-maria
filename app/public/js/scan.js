// Scanning: new matches, the schedule, companies, keywords and notifications.
import { FREQUENCIES, INTERESTED_STATUS, UNFIT_STATUS } from '../shared.js';
import { get, jobPath, post } from './api.js';
import { $, busy, el, problem } from './dom.js';
import { postingLink } from './rows.js';
import { load } from './store.js';

const dialog = $('#scan');
const say = (text) => problem($('#scan .problem'), text);
let scanData = null;
let poll = null;

// Do something in the scan window, then show the result.
async function scanAction(work) {
  say('');
  try {
    await work();
  } catch (error) {
    say(error.message);
  }
  await loadScan().catch(() => say('The scan page could not be loaded.'));
}

function matchItem(match) {
  const decide = (status) => () => scanAction(async () => {
    await post(jobPath(match.id, 'status'), status);
    load().catch(() => {});
  });
  return el('li', {},
    el('div', {}, el('strong', {}, match.company), el('div', {}, match.role)),
    el('div', { className: 'choices' },
      match.url ? postingLink(match.url) : '',
      el('button', { type: 'button', onclick: decide(INTERESTED_STATUS) }, 'Interested'),
      el('button', { type: 'button', onclick: decide(UNFIT_STATUS) }, 'Unfit')));
}

function showCompanies() {
  const wanted = $('#company-search').value.trim().toLowerCase();
  const on = scanData.companies.filter((c) => c.enabled).length;
  $('#company-count').textContent = `(${on} on)`;
  $('#companies').replaceChildren(...scanData.companies
    .filter((c) => c.name.toLowerCase().includes(wanted))
    .sort((a, b) => b.enabled - a.enabled)
    .map((c) => {
      const box = el('input', { type: 'checkbox', checked: c.enabled });
      box.addEventListener('change', () => scanAction(() => post('/app/api/scan/companies/toggle', JSON.stringify({ name: c.name, enabled: box.checked }))));
      return el('li', {}, el('label', { className: 'check' }, box, c.name));
    }));
}

async function loadScan({ keywords = false } = {}) {
  clearTimeout(poll);
  const found = await get('/app/api/scan');
  const finished = scanData?.running && !found.running;
  scanData = found;
  if (found.problem) say(found.problem);
  $('#match-count').textContent = found.matches.length ? `(${found.matches.length})` : '';
  $('#matches').replaceChildren(...(found.matches.length ? found.matches.slice().reverse().map(matchItem) : [el('li', {}, 'Nothing waiting.')]));
  $('#scan-enabled').checked = found.enabled;
  $('#scan-remind').checked = found.remind;
  $('#scan-every').replaceChildren(...found.frequencies.map((h) => el('option', { value: h }, FREQUENCIES[h])));
  $('#scan-every').value = found.everyHours;
  const last = found.lastRun ? `Last scan ${new Date(found.lastRun).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })}. ` : '';
  $('#scan-result').textContent = found.running ? 'Scanning… this can take a few minutes.' : `${last}${found.result}`;
  $('#scan-now').disabled = found.running;
  showCompanies();
  if (keywords) for (const list of ['positive', 'negative']) $('#keyword-form')[list].value = $('#keyword-form')[list].defaultValue = found.keywords[list].join('\n');
  if (finished) load().catch(() => {});
  if (found.running && dialog.open) poll = setTimeout(() => loadScan().catch(() => {}), 5000);
}

export function openScan() {
  say('');
  dialog.showModal();
  loadScan({ keywords: true }).catch(() => say('The scan page could not be loaded.'));
}
$('#scan-open').addEventListener('click', openScan);
$('#scan-close').addEventListener('click', () => dialog.close());

const saveSchedule = () => scanAction(() => post('/app/api/scan/settings',
  JSON.stringify({ enabled: $('#scan-enabled').checked, everyHours: Number($('#scan-every').value), remind: $('#scan-remind').checked })));
for (const id of ['#scan-enabled', '#scan-every', '#scan-remind']) $(id).addEventListener('change', saveSchedule);
$('#scan-now').addEventListener('click', () => scanAction(() => post('/app/api/scan/run', '{}')));
$('#company-search').addEventListener('input', () => scanData && showCompanies());
$('#company-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const form = e.target;
  busy(form, 'Checking the job board…', () => scanAction(async () => {
    const name = form.elements.namedItem('name').value;
    await post('/app/api/scan/companies', JSON.stringify({ name, url: form.url.value }));
    form.reset();
    say(`${name} was added.`);
  }));
});
$('#keyword-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const form = e.target;
  const words = (list) => form[list].value.split('\n').filter((w) => w.trim());
  busy(form, 'Saving…', () => scanAction(async () => {
    await post('/app/api/scan/keywords', JSON.stringify({ positive: words('positive'), negative: words('negative') }));
    for (const list of ['positive', 'negative']) form[list].defaultValue = form[list].value;
    say('Keywords saved.');
  }));
});
$('#push-on').addEventListener('click', () => scanAction(async () => {
  if (!('PushManager' in window) || !('serviceWorker' in navigator)) throw new Error('This browser cannot show notifications.');
  if (await Notification.requestPermission() !== 'granted') throw new Error('Notifications are blocked for this site in your settings.');
  const key = Uint8Array.from(atob(scanData.pushKey.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
  const registration = await navigator.serviceWorker.ready;
  const device = await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
  await post('/app/api/push', JSON.stringify(device));
  say('This device will get the scan and reminder notifications.');
}));
