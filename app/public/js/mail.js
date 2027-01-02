// Job emails: which job each is about. Ones the app could not match come first.
import { get, post } from './api.js';
import { $, el, problem } from './dom.js';
import { data } from './store.js';

const dialog = $('#mail');
let mail = { emails: [], ready: false, problem: '' };
let only = null; // the job whose emails are shown; null shows all

const listeners = new Set();
export const onMail = (listener) => listeners.add(listener);
const when = (iso) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'Europe/Berlin' });
export const emailsFor = (id) => mail.emails.filter((e) => e.job === id);

function changed(next) {
  mail = next;
  listeners.forEach((listener) => listener());
}

async function change(id, values) {
  try {
    changed(await post('/app/api/mail/change', JSON.stringify({ id, ...values })));
  } catch {
    problem($('#mail .problem'), 'That was not saved. Try again.');
  }
  show();
}

function item(email) {
  const rows = [...data.rows].sort((a, b) => a.Company.localeCompare(b.Company));
  const job = el('select', { ariaLabel: `Job for ${email.subject}` }, el('option', { value: '' }, 'Which job?'),
    ...rows.map((r) => el('option', { value: r['#'] }, `${r.Company}: ${r.Role}`)));
  job.value = email.job || '';
  job.addEventListener('change', () => change(email.id, { job: job.value || null }));
  return el('li', {},
    el('strong', {}, email.subject || '(no subject)'),
    el('div', { className: 'from' }, [when(email.date), email.from].filter(Boolean).join(' · ')),
    el('details', {}, el('summary', {}, 'Read'), el('div', { className: 'mail-text' }, email.text)),
    el('div', { className: 'choices' }, job,
      el('button', { type: 'button', className: 'cell', onclick: () => confirm('Remove this email from the app?') && change(email.id, { hidden: true }) }, 'Remove')));
}

function show() {
  const emails = only === null ? mail.emails : emailsFor(only);
  $('#mail-list').replaceChildren(...[...emails].sort((a, b) => Boolean(a.job) - Boolean(b.job)).map(item));
  const open = mail.emails.filter((e) => !e.job).length;
  $('#mail-open').textContent = open ? `Emails (${open})` : 'Emails';
  $('#mail-empty').textContent = mail.ready ? 'No emails yet.' : 'The mailbox is not set up on the server.';
  $('#mail-empty').hidden = emails.length > 0;
  problem($('#mail .problem'), mail.problem);
}

export async function loadMail() {
  changed(await get('/app/api/mail'));
  show();
}

export function openMail(job = null) {
  only = job;
  $('#mail-status').textContent = '';
  show();
  dialog.showModal();
}

$('#mail-open').addEventListener('click', () => { openMail(); loadMail().catch(() => {}); });
$('#mail-check').addEventListener('click', async (e) => {
  const button = e.currentTarget;
  const status = $('#mail-status');
  button.disabled = true;
  button.setAttribute('aria-busy', 'true');
  button.textContent = 'Checking…';
  status.textContent = '';
  try {
    const next = await post('/app/api/mail/check', '');
    changed(next);
    show();
    const time = new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
    if (next.ready && !next.problem) status.textContent = `Checked at ${time}: ${next.added ? `${next.added} new` : 'nothing new'}.`;
  } catch {
    problem($('#mail .problem'), 'The mailbox could not be checked.');
  } finally {
    button.disabled = false;
    button.removeAttribute('aria-busy');
    button.textContent = 'Check now';
  }
});
