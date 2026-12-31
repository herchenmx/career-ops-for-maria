const $ = (selector) => document.querySelector(selector);
const el = (tag, props = {}, ...children) => {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
};
let data = { columns: [], rows: [], statuses: [] };
// career-ops' own statuses, under the names this app shows.
const STATUS_NAMES = { Speculative: 'New', Evaluated: 'Interested', SKIP: 'Unfit' };
const statusName = (status) => STATUS_NAMES[status] || status;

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
  body.classList.remove('formatted');
  body.textContent = 'Loading…';
  dialog.showModal();
  try {
    const found = await api(`/app/api/jobs/${encodeURIComponent(row['#'])}/${kind}`);
    // The server makes the report's HTML and leaves any HTML inside it as text.
    if (found.html) {
      body.classList.add('formatted');
      body.innerHTML = found.html;
    } else body.textContent = found.text;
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
  body.classList.remove('formatted');
  dialog.querySelector('h2').textContent = `Evaluation · ${row.Company}`;
  if (evaluating(row)) body.textContent = 'The evaluation is running. It takes a few minutes; you can close this.';
  else if (!canEvaluate(row)) body.textContent = 'There is no saved job description to evaluate.';
  else {
    const run = button('Run evaluation', () => { dialog.close(); startEvaluation(row['#']); });
    body.replaceChildren(el('p', {}, data.failed?.[row['#']] || 'Not evaluated yet.'), run);
  }
  dialog.showModal();
}

// While Claude is working, look every few seconds whether it has finished.
let watching = null;
function watch() {
  clearTimeout(watching);
  const busyNow = (d) => `${d.evaluating}|${d.writing}`;
  if (!data.evaluating?.length && !data.writing?.length) return;
  watching = setTimeout(async () => {
    try {
      const next = await api('/app/api/jobs');
      if (busyNow(next) === busyNow(data)) return watch();
      await load();
      const open = $('#job').dataset.id;
      const row = data.rows.find((r) => r['#'] === open);
      if ($('#job').open && row) fillJob(row);
      if ($('#editor').open && editing && !data.writing.includes(editing.key)) await loadEditor();
    } catch {
      watch();
    }
  }, 5000);
}

function statusSelect(row) {
  const options = [...new Set([...data.statuses, row.Status])];
  const select = el('select', { className: `pill ${tone(row.Status)}`, ariaLabel: `Status of ${row.Company}` },
    ...options.map((s) => el('option', { value: s }, statusName(s))));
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

const DOCS = { cv: { column: 'CV', title: 'CV' }, letter: { column: 'Cover letter', title: 'Cover letter' } };
const LETTER_FIELDS = [['greeting', 'Greeting', 1], ['opening', 'Why this role', 4], ['profile_intro', 'About you', 4],
  ['achievements', 'Achievements, one per line as "lead: result"', 4], ['problems_section', 'Why this company', 4],
  ['closing', 'Closing', 3], ['valediction', 'Sign-off', 1]];
const isWriting = (row, kind) => data.writing?.includes(`${row['#']}:${kind}`);
let editing = null; // { id, kind, key, saved }

const editorForm = $('#edit-form');
const docUrl = (action = '') => `/app/api/jobs/${encodeURIComponent(editing.id)}/${editing.kind}${action && `/${action}`}`;
const draftNow = () => (editing.kind === 'cv' ? editorForm.text.value
  : Object.fromEntries(LETTER_FIELDS.map(([name]) => [name, editorForm[name].value])));
const changed = () => editing?.saved !== undefined && JSON.stringify(draftNow()) !== editing.saved;

async function openEditor(row, kind) {
  editing = { id: row['#'], kind, key: `${row['#']}:${kind}` };
  $('#editor h2').textContent = `${DOCS[kind].title} · ${row.Company}`;
  $('#editor .fields-area').replaceChildren(...(kind === 'cv'
    ? [el('textarea', { name: 'text', className: 'cv-text', ariaLabel: 'CV text', spellcheck: true })]
    : LETTER_FIELDS.map(([name, label, rows]) => el('label', {}, label, el('textarea', { name, rows })))));
  problem($('#editor .problem'), '');
  $('#editor').showModal();
  await loadEditor();
}

async function loadEditor() {
  const doc = await api(docUrl());
  const busyNow = data.writing?.includes(editing.key);
  const has = Boolean(doc.draft);
  editorForm.language.value = doc.language || '';
  $('#editor .working').hidden = !busyNow;
  $('#editor .draft').hidden = busyNow || !has;
  $('#write').disabled = busyNow;
  $('#write').textContent = has ? 'Write again' : 'Write it';
  $('#open-pdf').hidden = !doc.pdf;
  $('#open-pdf').href = docUrl('pdf');
  problem($('#editor .problem'), busyNow ? '' : data.writeFailed?.[editing.key] || '');
  editing.saved = undefined;
  if (!has) return;
  if (editing.kind === 'cv') editorForm.text.value = doc.draft;
  else for (const [name] of LETTER_FIELDS) editorForm[name].value = doc.draft[name] || '';
  editing.saved = JSON.stringify(draftNow());
  showPreview();
}

const showPreview = () => { $('#preview').src = `${docUrl('preview')}?${Date.now()}`; };
const fitPreview = (frame) => {
  const page = frame.contentDocument?.documentElement;
  if (!page || !frame.parentElement.clientWidth) return;
  const scale = Math.min(1, frame.parentElement.clientWidth / 794);
  frame.style.height = `${page.offsetHeight}px`;
  frame.style.transform = `scale(${scale})`;
  frame.parentElement.style.height = `${page.offsetHeight * scale}px`;
};
const fitPreviews = () => document.querySelectorAll('iframe').forEach(fitPreview);
document.querySelectorAll('iframe').forEach((frame) => frame.addEventListener('load', () => fitPreview(frame)));
addEventListener('resize', fitPreviews);

async function saveDraft() {
  if (!changed()) return;
  const draft = draftNow();
  await send(docUrl('draft'), JSON.stringify({ language: editorForm.language.value, draft }));
  editing.saved = JSON.stringify(draft);
  showPreview();
}

async function editorStep(work) {
  problem($('#editor .problem'), '');
  try { await work(); } catch (error) { problem($('#editor .problem'), error.message); }
}

async function writeDocument(id, kind, language = '') {
  await send(`/app/api/jobs/${encodeURIComponent(id)}/${kind}/write`, language);
  await load();
}

$('#write').addEventListener('click', () => editorStep(async () => {
  if (editing.saved !== undefined && !confirm('Replace the current draft with a new one?')) return;
  await writeDocument(editing.id, editing.kind, editorForm.language.value);
  await loadEditor();
}));
$('#update-preview').addEventListener('click', () => editorStep(saveDraft));
editorForm.addEventListener('submit', (e) => {
  e.preventDefault();
  editorStep(() => busy(editorForm, 'Making the PDF…', async () => {
    await saveDraft();
    const { warnings } = await send(docUrl('pdf'));
    $('#open-pdf').hidden = false;
    problem($('#editor .problem'), warnings.length ? `PDF saved. Please check:\n${warnings.join('\n')}` : 'PDF saved.');
    await load();
  }));
});
// Closing keeps what was typed.
$('#editor').addEventListener('close', () => {
  if (changed()) send(docUrl('draft'), JSON.stringify({ language: editorForm.language.value, draft: draftNow() }))
    .catch(() => alert('Your last changes were not saved.'));
});

// Editing the CV and profile files.
const fileForm = $('#file-form');
let openFile = null; // { key, saved, version }
const fileChanged = () => Boolean(openFile) && fileForm.text.value !== openFile.saved;
const mayDiscard = () => !fileChanged() || confirm('Discard your unsaved changes?');

async function loadFile(key) {
  openFile = null;
  problem($('#files .problem'), '');
  fileForm.text.value = '';
  fileForm.text.disabled = true;
  $('#files .preview-area').hidden = key !== 'cv';
  const found = await api(`/app/api/files/${key}`);
  if (fileForm.file.value !== key) return; // another file was chosen meanwhile
  fileForm.text.value = found.text;
  fileForm.text.disabled = false;
  openFile = { key, version: found.version, saved: fileForm.text.value };
  if (key === 'cv') $('#file-preview').src = `/app/api/files/cv/preview?${Date.now()}`;
}
const showFile = (key) => loadFile(key).catch(() => problem($('#files .problem'), 'The file could not be opened.'));

$('#files-open').addEventListener('click', () => {
  fileForm.file.value = 'cv';
  $('#files').showModal();
  showFile('cv');
});
fileForm.file.addEventListener('change', () => {
  const next = fileForm.file.value;
  if (!mayDiscard()) fileForm.file.value = openFile.key;
  else showFile(next);
});
fileForm.addEventListener('submit', (e) => {
  e.preventDefault();
  if (!openFile) return;
  busy(fileForm, 'Saving…', async () => {
    const { key, version } = openFile;
    const text = fileForm.text.value;
    try {
      const saved = await send(`/app/api/files/${key}`, JSON.stringify({ text, version }));
      openFile = { key, version: saved.version, saved: text };
      problem($('#files .problem'), 'Saved.');
      if (key === 'cv') $('#file-preview').src = `/app/api/files/cv/preview?${Date.now()}`;
    } catch (error) {
      problem($('#files .problem'), error.message);
    }
  });
});
$('#files-close').addEventListener('click', () => { if (mayDiscard()) $('#files').close(); });
$('#files').addEventListener('cancel', (e) => { if (!mayDiscard()) e.preventDefault(); });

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
      el('span', { className: `pill ${tone(row.Status)}` }, statusName(row.Status))),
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
  for (const [kind, doc] of Object.entries(DOCS)) {
    actions.push(button(isWriting(row, kind) ? `${doc.title}: writing…` : doc.title, () => openEditor(row, kind)));
  }
  const posting = String(row.URL || '').match(/https?:\/\/[^\s)|]+/)?.[0];
  const link = dialog.querySelector('.posting');
  link.hidden = !posting;
  if (posting) link.href = posting;
  dialog.querySelector('.actions').replaceChildren(...actions);

  // Every other filled column, so ones added later show up without changes here.
  const shownAbove = ['#', ...HIDDEN, 'Company', 'Role', 'Status', 'JD', 'URL', 'Report', 'CV', 'Cover letter'];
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

// Kept in the file for career-ops, not shown: the CV column already says whether there is a PDF.
const HIDDEN = ['Date', 'PDF'];
const shownColumns = () => [...new Set([...data.columns, ...Object.values(DOCS).map((d) => d.column)])]
  .filter((column) => !HIDDEN.includes(column));

function cell(row, column) {
  const value = row[column] || '';
  if (column === 'JD' && value.includes('jds/')) return [button('View', () => showDocument(row, 'jd', 'Job description'))];
  if (column === 'Score') {
    return [button(evaluating(row) ? '…' : value || '—', () => (hasReport(row)
      ? showDocument(row, 'report', 'Evaluation') : offerEvaluation(row)))];
  }
  const doc = Object.entries(DOCS).find(([, d]) => d.column === column);
  if (doc) {
    const [kind] = doc;
    return [button(isWriting(row, kind) ? '…' : value.includes('output/') ? 'PDF' : 'Create', () => openEditor(row, kind))];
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
  select.replaceChildren(el('option', { value: '' }, 'All statuses'), ...statuses.map((s) => el('option', { value: s }, statusName(s))));
  select.value = chosen;
  $('#warning').textContent = data.warning;
  $('#warning').hidden = !data.warning;
  render();
  watch();
}

// Tapping outside closes a pop-up; on a phone, so does swiping it down.
function closable(dialog) {
  const typing = () => dialog.id === 'editor' || dialog.id === 'scan' || dialog.id === 'files' || (dialog.id === 'add' && !jobForm.hidden) ||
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
    jobForm.status.replaceChildren(...data.statuses.map((s) => el('option', { value: s }, statusName(s))));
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
    const { company, role, status, text, evaluate, cv, letter } = Object.fromEntries(new FormData(jobForm));
    let added;
    try {
      added = await send('/app/api/jobs', JSON.stringify({ url: pendingUrl, company, role, status, text }));
    } catch (error) {
      return problem(jobForm.querySelector('.save-problem'), error.message);
    }
    $('#add').close();
    await load();
    if (evaluate) await startEvaluation(added.id);
    for (const kind of Object.keys(DOCS)) {
      if ({ cv, letter }[kind]) await writeDocument(added.id, kind).catch((error) => alert(error.message));
    }
  });
});
$('#add-open').addEventListener('click', () => openAdd());

const windowId = Math.random().toString(36).slice(2, 10);
// Scanning: new matches, the schedule, companies and keywords.
const scanDialog = $('#scan');
const scanProblem = (text) => problem($('#scan .problem'), text);
let scanData = null;
let scanPoll = null;

// On Android, ask for Chrome itself: an installed app would otherwise open links inside itself.
document.addEventListener('click', (e) => {
  const link = e.target.closest('a[target="_blank"]');
  if (!link || !/Android/i.test(navigator.userAgent) || !/^https?:$/.test(link.protocol) || link.origin === location.origin) return;
  e.preventDefault();
  const scheme = link.protocol.slice(0, -1);
  location.href = `intent://${link.href.slice(scheme.length + 3).replace(/#.*$/, '')}#Intent;scheme=${scheme};package=com.android.chrome;S.browser_fallback_url=${encodeURIComponent(link.href)};end`;
});

async function post(path, content) {
  const res = await fetch(path, { method: 'POST', body: content });
  if (res.status === 401) { location.href = '/app/login.html'; throw new Error('Signed out'); }
  const answer = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(answer.error || 'That did not work. Try again.');
  return answer;
}

// Do something in the scan window, then show the result.
async function scanAction(work) {
  scanProblem('');
  try {
    await work();
  } catch (error) {
    scanProblem(error.message);
  }
  await loadScan().catch(() => scanProblem('The scan page could not be loaded.'));
}

function matchItem(match) {
  const decide = (status) => () => scanAction(async () => {
    const res = await fetch(`/app/api/jobs/${encodeURIComponent(match.id)}/status`, { method: 'POST', body: status });
    if (!res.ok) throw new Error('The choice was not saved. Try again.');
    load().catch(() => {});
  });
  return el('li', {},
    el('div', {}, el('strong', {}, match.company), el('div', {}, match.role),
      match.url ? el('a', { href: match.url, target: '_blank', rel: 'noopener noreferrer' }, 'Open posting') : ''),
    el('div', { className: 'choices' },
      el('button', { type: 'button', onclick: decide('Evaluated') }, 'Interested'),
      el('button', { type: 'button', onclick: decide('SKIP') }, 'Unfit')));
}

const EVERY = { 6: 'Every 6 hours', 12: 'Every 12 hours', 24: 'Once a day', 48: 'Every 2 days', 168: 'Once a week' };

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
  clearTimeout(scanPoll);
  const found = await api('/app/api/scan');
  const finished = scanData?.running && !found.running;
  scanData = found;
  if (found.problem) scanProblem(found.problem);
  $('#match-count').textContent = found.matches.length ? `(${found.matches.length})` : '';
  $('#matches').replaceChildren(...(found.matches.length ? found.matches.slice().reverse().map(matchItem) : [el('li', {}, 'Nothing waiting.')]));
  $('#scan-enabled').checked = found.enabled;
  $('#scan-remind').checked = found.remind;
  $('#scan-every').replaceChildren(...found.frequencies.map((h) => el('option', { value: h }, EVERY[h])));
  $('#scan-every').value = found.everyHours;
  const last = found.lastRun ? `Last scan ${new Date(found.lastRun).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })}. ` : '';
  $('#scan-result').textContent = found.running ? 'Scanning… this can take a few minutes.' : `${last}${found.result}`;
  $('#scan-now').disabled = found.running;
  showCompanies();
  if (keywords) for (const list of ['positive', 'negative']) $('#keyword-form')[list].value = found.keywords[list].join('\n');
  if (finished) load().catch(() => {});
  if (found.running && scanDialog.open) scanPoll = setTimeout(() => loadScan().catch(() => {}), 5000);
}

function openScan() {
  scanProblem('');
  scanDialog.showModal();
  loadScan({ keywords: true }).catch(() => scanProblem('The scan page could not be loaded.'));
}
$('#scan-open').addEventListener('click', openScan);
$('#scan-close').addEventListener('click', () => scanDialog.close());
const saveSchedule = () => scanAction(() => post('/app/api/scan/settings',
  JSON.stringify({ enabled: $('#scan-enabled').checked, everyHours: Number($('#scan-every').value), remind: $('#scan-remind').checked })));
$('#scan-enabled').addEventListener('change', saveSchedule);
$('#scan-every').addEventListener('change', saveSchedule);
$('#scan-remind').addEventListener('change', saveSchedule);
$('#scan-now').addEventListener('click', () => scanAction(() => post('/app/api/scan/run', '{}')));
$('#company-search').addEventListener('input', () => scanData && showCompanies());
$('#company-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const form = e.target;
  busy(form, 'Checking the job board…', () => scanAction(async () => {
    const name = form.elements.namedItem('name').value;
    await post('/app/api/scan/companies', JSON.stringify({ name, url: form.url.value }));
    form.reset();
    scanProblem(`${name} was added.`);
  }));
});
$('#keyword-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const form = e.target;
  const words = (list) => form[list].value.split('\n').filter((w) => w.trim());
  busy(form, 'Saving…', () => scanAction(async () => {
    await post('/app/api/scan/keywords', JSON.stringify({ positive: words('positive'), negative: words('negative') }));
    scanProblem('Keywords saved.');
  }));
});
$('#push-on').addEventListener('click', () => scanAction(async () => {
  if (!('PushManager' in window) || !('serviceWorker' in navigator)) throw new Error('This browser cannot show notifications.');
  if (await Notification.requestPermission() !== 'granted') throw new Error('Notifications are blocked for this site in your settings.');
  const key = Uint8Array.from(atob(scanData.pushKey.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
  const registration = await navigator.serviceWorker.ready;
  const device = await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
  await post('/app/api/push', JSON.stringify(device));
  scanProblem('This device will get the scan and reminder notifications.');
}));
// Opened from a notification.
if (new URLSearchParams(location.search).has('scan')) {
  history.replaceState(null, '', '/app/');
  openScan();
}

const logUsage = (event) => navigator.sendBeacon('/app/api/usage', `${event} ${windowId}`);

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
  const dialog = $('#doc');
  const body = dialog.querySelector('.doc-body');
  dialog.querySelector('h2').textContent = 'Usage';
  body.classList.add('formatted');
  body.textContent = 'Loading…';
  dialog.showModal();
  try {
    const { days, hours, sessions } = await api('/app/api/usage');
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
  // Opened from the daily reminder: show only the jobs with that status.
  const wanted = shared.get('status');
  if (wanted) {
    history.replaceState(null, '', '/app/');
    $('#status').value = wanted;
    render();
  }
  if (!sharedText) return;
  history.replaceState(null, '', '/app/');
  openAdd(sharedText);
}).catch(() => { $('#empty').hidden = false; $('#empty').textContent = 'Could not load your jobs. Reload to try again.'; });
if ('serviceWorker' in navigator) navigator.serviceWorker.register('/app/sw.js');
