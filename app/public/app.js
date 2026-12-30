const $ = (selector) => document.querySelector(selector);
const el = (tag, props = {}, ...children) => {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
};
let data = { columns: [], rows: [], statuses: [] };

async function api(path) {
  const res = await fetch(path);
  if (res.status === 401) { location.href = '/app/login.html'; throw new Error('Signed out'); }
  if (!res.ok) throw new Error(`Request failed (${res.status})`);
  return res.json();
}

async function showDocument(row, kind, title) {
  const dialog = $('#doc');
  const body = dialog.querySelector('.doc-body');
  dialog.querySelector('h2').textContent = `${title} · ${row.Company}`;
  body.textContent = 'Loading…';
  dialog.showModal();
  try {
    body.textContent = (await api(`/app/api/jobs/${encodeURIComponent(row['#'])}/${kind}`)).text;
  } catch {
    body.textContent = 'This file could not be opened.';
  }
}

const evaluating = (row) => data.evaluating?.includes(row['#']);
const canEvaluate = (row) => !hasReport(row) && String(row.JD).includes('jds/');

async function startEvaluation(id) {
  try {
    await send(`/app/api/jobs/${encodeURIComponent(id)}/evaluate`);
  } catch (error) {
    alert(error.message);
  }
  await load();
}

// What a Score cell opens when there is no report yet.
function offerEvaluation(row) {
  const dialog = $('#doc');
  const body = dialog.querySelector('.doc-body');
  dialog.querySelector('h2').textContent = `Evaluation · ${row.Company}`;
  if (evaluating(row)) body.textContent = 'The evaluation is running. It takes a few minutes; you can close this.';
  else if (!canEvaluate(row)) body.textContent = 'There is no saved job description to evaluate.';
  else {
    const run = button('Run evaluation', () => { dialog.close(); startEvaluation(row['#']); });
    body.replaceChildren(el('p', {}, data.failed?.[row['#']] || 'Not evaluated yet.'), run);
  }
  dialog.showModal();
}

// While an evaluation runs, look every few seconds whether it has finished.
let watching = null;
function watch() {
  clearTimeout(watching);
  if (!data.evaluating?.length) return;
  watching = setTimeout(async () => {
    try {
      const next = await api('/app/api/jobs');
      if (next.evaluating.join() === data.evaluating.join()) return watch();
      await load();
      const open = $('#job').dataset.id;
      const row = data.rows.find((r) => r['#'] === open);
      if ($('#job').open && row) fillJob(row);
    } catch {
      watch();
    }
  }, 5000);
}

function statusSelect(row) {
  const options = [...new Set([...data.statuses, row.Status])];
  const select = el('select', { className: `pill ${tone(row.Status)}`, ariaLabel: `Status of ${row.Company}` },
    ...options.map((s) => el('option', { value: s }, s)));
  select.value = row.Status;
  select.addEventListener('change', async () => {
    select.disabled = true;
    try {
      const res = await fetch(`/app/api/jobs/${encodeURIComponent(row['#'])}/status`, { method: 'POST', body: select.value });
      if (res.status === 401) { location.href = '/app/login.html'; return; }
      if (!res.ok) throw new Error(`Request failed (${res.status})`);
      row.Status = select.value;
      select.className = `pill ${tone(row.Status)}`;
      render();
      load().catch(() => {});
    } catch {
      select.value = row.Status;
      alert('The status was not saved. Try again.');
    } finally {
      select.disabled = false;
    }
  });
  return select;
}

function editNotes(row, after) {
  const form = $('#note-form');
  const was = blank(row.Notes) ? '' : row.Notes;
  $('#notes h2').textContent = `Notes · ${row.Company}`;
  form.notes.value = form.notes.defaultValue = was;
  problem(form.querySelector('.problem'), '');
  form.onsubmit = (e) => {
    e.preventDefault();
    busy(form, 'Saving…', async () => {
      try {
        const saved = await send(`/app/api/jobs/${encodeURIComponent(row['#'])}/notes`, JSON.stringify({ was, notes: form.notes.value }));
        row.Notes = saved.notes;
      } catch (error) {
        return problem(form.querySelector('.problem'), error.message);
      }
      $('#notes').close();
      render();
      after?.();
      load().catch(() => {});
    });
  };
  $('#notes').showModal();
}

// Markdown links become real links; only http(s) targets are clickable.
function richText(value) {
  const out = [];
  let last = 0;
  for (const m of value.matchAll(/\[([^\]]*)\]\(([^)\s]+)\)|https?:\/\/[^\s)|]+/g)) {
    out.push(value.slice(last, m.index));
    const href = m[2] || m[0];
    const label = m[1] || m[0];
    out.push(/^https?:\/\//.test(href) ? el('a', { href, target: '_blank', rel: 'noopener noreferrer' }, label) : label);
    last = m.index + m[0].length;
  }
  out.push(value.slice(last));
  return out;
}

const blank = (value) => !value || value === '—';
const button = (label, onclick) => el('button', { type: 'button', className: 'cell', onclick }, label);

const has = (row, column) => !blank(row[column]) && !['N/A', '❌'].includes(row[column]);
const hasReport = (row) => String(row.Report).includes('reports/');
const tone = (status) => status.toLowerCase().replace(/[^a-z]/g, '');
// Phone: the list shows what tells jobs apart. Everything else is one tap away.
function card(row) {
  const meta = [has(row, 'Score') ? row.Score : '', has(row, 'Notes') ? row.Notes : ''].filter(Boolean);
  return el('li', {}, el('button', { type: 'button', onclick: () => showJob(row) },
    el('span', { className: 'top' },
      el('strong', {}, row.Company),
      el('span', { className: `pill ${tone(row.Status)}` }, row.Status)),
    el('span', { className: 'role' }, row.Role),
    el('span', { className: 'meta' }, meta.join(' · '))));
}

// The saved file starts with the title and link, which the sheet already shows.
async function showDescription(row, box) {
  box.dataset.id = row['#'];
  box.hidden = !String(row.JD).includes('jds/');
  if (box.hidden) return;
  box.textContent = 'Loading…';
  let text;
  try {
    text = (await api(`/app/api/jobs/${encodeURIComponent(row['#'])}/jd`)).text;
    text = text.split(/^## Job description[ \t]*$/im).at(-1).trim();
  } catch {
    text = 'The job description could not be opened.';
  }
  if (box.dataset.id === row['#']) box.textContent = text; // another job may be open by now
}

function fillJob(row) {
  const dialog = $('#job');
  dialog.querySelector('h2').textContent = row.Company;
  dialog.querySelector('.job-role').textContent = row.Role;
  dialog.querySelector('.job-status').replaceChildren(statusSelect(row));

  const actions = [];
  actions.push(button(blank(row.Notes) ? 'Add note' : 'Edit note', () => editNotes(row, () => fillJob(row))));
  if (hasReport(row)) actions.push(button('Evaluation', () => showDocument(row, 'report', 'Evaluation')));
  else if (canEvaluate(row)) {
    const run = button(evaluating(row) ? 'Evaluating…' : 'Run evaluation', () => { startEvaluation(row['#']).then(() => fillJob(data.rows.find((r) => r['#'] === row['#']))); });
    run.disabled = evaluating(row);
    actions.push(run);
    if (data.failed?.[row['#']]) actions.push(el('p', { className: 'problem' }, data.failed[row['#']]));
  }
  dialog.dataset.id = row['#'];
  const posting = String(row.URL || '').match(/https?:\/\/[^\s)|]+/)?.[0];
  const link = dialog.querySelector('.posting');
  link.hidden = !posting;
  if (posting) link.href = posting;
  dialog.querySelector('.actions').replaceChildren(...actions);

  // Every other filled column, so ones added later show up without changes here.
  const shownAbove = ['#', 'Date', 'Company', 'Role', 'Status', 'JD', 'URL', 'Report'];
  dialog.querySelector('dl').replaceChildren(...data.columns
    .filter((column) => !shownAbove.includes(column) && has(row, column))
    .flatMap((column) => [el('dt', {}, column), el('dd', {}, ...richText(row[column]))]));
  showDescription(row, dialog.querySelector('.job-description'));
}

function showJob(row) {
  const dialog = $('#job');
  fillJob(row);
  dialog.showModal();
  dialog.focus(); // otherwise the status dropdown is highlighted on opening
  dialog.scrollTop = 0;
}

const shownColumns = () => data.columns.filter((column) => column !== 'Date');

function cell(row, column) {
  const value = row[column] || '';
  if (column === 'JD' && value.includes('jds/')) return [button('View', () => showDocument(row, 'jd', 'Job description'))];
  if (column === 'Score') {
    return [button(evaluating(row) ? '…' : value || '—', () => (hasReport(row)
      ? showDocument(row, 'report', 'Evaluation') : offerEvaluation(row)))];
  }
  if (column === 'Status') return [statusSelect(row)];
  if (column === 'Notes') {
    return [...(blank(value) ? [] : [...richText(value), ' ']), button(blank(value) ? 'Add' : 'Edit', () => editNotes(row))];
  }
  return blank(value) ? ['—'] : richText(value);
}

function render() {
  const query = $('#search').value.trim().toLowerCase();
  const status = $('#status').value;
  const shown = data.rows.filter((row) =>
    (!status || row.Status === status) &&
    (!query || `${row.Company}\n${row.Role}`.toLowerCase().includes(query)));
  $('tbody').replaceChildren(...shown.map((row) => el('tr', {}, ...shownColumns().map((column) =>
    el('td', {}, ...cell(row, column))))));
  $('#cards').replaceChildren(...shown.map((row, i) => ({ row, i }))
    .sort((a, b) => String(b.row.Date).localeCompare(String(a.row.Date)) || b.i - a.i)
    .map(({ row }) => card(row)));
  $('#count').textContent = `${shown.length} of ${data.rows.length}`;
  $('#empty').hidden = shown.length > 0;
  $('#empty').textContent = data.rows.length ? 'No job matches.' : 'No jobs yet.';
}

async function load() {
  data = await api('/app/api/jobs');
  $('thead tr').replaceChildren(...shownColumns().map((c) => el('th', {}, c)));
  const select = $('#status');
  const chosen = select.value;
  const statuses = [...new Set([...data.statuses, ...data.rows.map((r) => r.Status).filter(Boolean)])];
  select.replaceChildren(el('option', { value: '' }, 'All statuses'), ...statuses.map((s) => el('option', { value: s }, s)));
  select.value = chosen;
  $('#warning').textContent = data.warning;
  $('#warning').hidden = !data.warning;
  render();
  watch();
}

// Tapping outside closes a pop-up; on a phone, so does swiping it down.
function closable(dialog) {
  const typing = () => (dialog.id === 'add' && !jobForm.hidden) ||
    (dialog.id === 'notes' && $('#note-form').notes.value !== $('#note-form').notes.defaultValue);
  dialog.addEventListener('click', (e) => {
    const box = dialog.getBoundingClientRect();
    const outside = e.clientX < box.left || e.clientX > box.right || e.clientY < box.top || e.clientY > box.bottom;
    // A tap outside does not throw away a job being added.
    if (e.target === dialog && outside && !typing()) dialog.close();
  });
  let start = null;
  let distance = 0;
  const reset = () => { start = null; distance = 0; dialog.style.transform = ''; };
  dialog.addEventListener('touchstart', (e) => {
    reset();
    // Only from the top of the sheet, so scrolling a long description still works.
    if (dialog.scrollTop <= 0 && !typing() && matchMedia('(max-width: 700px)').matches) start = e.touches[0].clientY;
  }, { passive: true });
  dialog.addEventListener('touchmove', (e) => {
    if (start === null) return;
    distance = e.touches[0].clientY - start;
    if (distance <= 0) return reset();
    e.preventDefault();
    dialog.style.transform = `translateY(${distance}px)`;
  }, { passive: false });
  dialog.addEventListener('touchend', () => {
    if (distance > 90) dialog.close();
    reset();
  });
  dialog.addEventListener('touchcancel', reset);
}
document.querySelectorAll('dialog').forEach(closable);

// Adding a job: paste a link, check what was fetched, choose a status, save.
const linkForm = $('#add-link');
const jobForm = $('#add-job');
let pendingUrl = '';

function openAdd(link = '') {
  linkForm.reset();
  jobForm.reset();
  linkForm.hidden = false;
  jobForm.hidden = true;
  linkForm.link.value = link;
  $('#add').showModal();
  if (link) linkForm.requestSubmit();
}

const problem = (node, message) => { node.textContent = message || ''; node.hidden = !message; };

async function send(path, content) {
  const res = await fetch(path, { method: 'POST', body: content });
  if (res.status === 401) { location.href = '/app/login.html'; throw new Error('Signed out'); }
  const answer = await res.json();
  if (!res.ok) throw new Error(answer.error || 'Something went wrong.');
  return answer;
}

async function busy(form, label, work) {
  const submit = form.querySelector('.primary');
  const idle = submit.textContent;
  submit.disabled = true;
  submit.textContent = label;
  try { await work(); } finally { submit.disabled = false; submit.textContent = idle; }
}

linkForm.addEventListener('submit', (e) => {
  e.preventDefault();
  busy(linkForm, 'Fetching… can take a minute', async () => {
    let job;
    try {
      job = await send('/app/api/fetch', linkForm.link.value);
    } catch (error) {
      return alert(error.message);
    }
    pendingUrl = job.url;
    jobForm.company.value = job.company;
    jobForm.role.value = job.role;
    jobForm.text.value = job.text;
    jobForm.status.replaceChildren(...data.statuses.map((s) => el('option', { value: s }, s)));
    jobForm.status.value = 'Applied';
    problem(jobForm.querySelector('.problem'), job.problem ? `${job.problem} Fill in the details below.`
      : !job.text || !job.company || !job.role ? 'Not everything could be read. Fill in what is missing.' : '');
    problem(jobForm.querySelector('.save-problem'), '');
    linkForm.hidden = true;
    jobForm.hidden = false;
  });
});

jobForm.addEventListener('submit', (e) => {
  e.preventDefault();
  busy(jobForm, 'Saving…', async () => {
    const { company, role, status, text, evaluate } = Object.fromEntries(new FormData(jobForm));
    let added;
    try {
      added = await send('/app/api/jobs', JSON.stringify({ url: pendingUrl, company, role, status, text }));
    } catch (error) {
      return problem(jobForm.querySelector('.save-problem'), error.message);
    }
    $('#add').close();
    if (evaluate) await startEvaluation(added.id);
    else await load();
  });
});
$('#add-open').addEventListener('click', () => openAdd());

const logUsage = (event) => navigator.sendBeacon('/app/api/usage', event);

$('#search').addEventListener('input', render);
$('#status').addEventListener('change', render);
document.addEventListener('visibilitychange', () => {
  logUsage(document.hidden ? 'close' : 'open');
  if (!document.hidden) load().catch(() => {});
});
logUsage('open');
// A link shared to the installed app arrives in the address.
const shared = new URLSearchParams(location.search);
const sharedText = ['url', 'text', 'title'].map((k) => shared.get(k) || '').join(' ').match(/https?:\/\/\S+/)?.[0];
load().then(() => {
  if (!sharedText) return;
  history.replaceState(null, '', '/app/');
  openAdd(sharedText);
}).catch(() => { $('#empty').hidden = false; $('#empty').textContent = 'Could not load your jobs. Reload to try again.'; });
if ('serviceWorker' in navigator) navigator.serviceWorker.register('/app/sw.js');
