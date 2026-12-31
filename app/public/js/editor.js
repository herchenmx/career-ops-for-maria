// Writing, editing and printing a CV or cover letter for a job.
import { DOCS, LANGUAGES, LETTER_FIELDS, PAGE_WIDTH } from '../shared.js';
import { get, jobPath, post } from './api.js';
import { $, busy, el, problem } from './dom.js';
import { data, load, onFinished } from './store.js';

let editing = null; // { id, kind, key, saved }

const form = $('#edit-form');
const note = () => $('#editor .problem');
const docUrl = (action = '') => jobPath(editing.id, `${editing.kind}${action && `/${action}`}`);
const draftNow = () => (editing.kind === 'cv' ? form.text.value
  : Object.fromEntries(LETTER_FIELDS.map(([name]) => [name, form[name].value])));
const changed = () => editing?.saved !== undefined && JSON.stringify(draftNow()) !== editing.saved;
const sendDraft = (draft) => post(docUrl('draft'), JSON.stringify({ language: form.language.value, draft }));

form.language.replaceChildren(...Object.entries(LANGUAGES)
  .map(([value, name]) => el('option', { value }, name || 'Same as job description')));

export async function openEditor(row, kind) {
  editing = { id: row['#'], kind, key: `${row['#']}:${kind}` };
  $('#editor h2').textContent = `${DOCS[kind].title} · ${row.Company}`;
  $('#editor .fields-area').replaceChildren(...(kind === 'cv'
    ? [el('textarea', { name: 'text', className: 'cv-text', ariaLabel: 'CV text', spellcheck: true })]
    : LETTER_FIELDS.map(([name, label, rows]) => el('label', {}, label, el('textarea', { name, rows })))));
  problem(note(), '');
  $('#editor').showModal();
  await loadEditor();
}

async function loadEditor() {
  const doc = await get(docUrl());
  const busyNow = data.writing?.includes(editing.key);
  const has = Boolean(doc.draft);
  form.language.value = doc.language || '';
  $('#editor .working').hidden = !busyNow;
  $('#editor .draft').hidden = busyNow || !has;
  $('#write').disabled = busyNow;
  $('#write').textContent = has ? 'Write again' : 'Write it';
  $('#open-pdf').hidden = !doc.pdf;
  $('#open-pdf').href = docUrl('pdf');
  problem(note(), busyNow ? '' : data.writeFailed?.[editing.key] || '');
  editing.saved = undefined;
  if (!has) return;
  if (editing.kind === 'cv') form.text.value = doc.draft;
  else for (const [name] of LETTER_FIELDS) form[name].value = doc.draft[name] || '';
  editing.saved = JSON.stringify(draftNow());
  showPreview();
}

onFinished(async () => {
  if ($('#editor').open && editing && !data.writing.includes(editing.key)) await loadEditor();
});

const showPreview = () => { $('#preview').src = `${docUrl('preview')}?${Date.now()}`; };

// Previews are a printed page's width, scaled down to fit narrower screens.
const fitPreview = (frame) => {
  const page = frame.contentDocument?.documentElement;
  if (!page || !frame.parentElement.clientWidth) return;
  const scale = Math.min(1, frame.parentElement.clientWidth / PAGE_WIDTH);
  frame.style.height = `${page.offsetHeight}px`;
  frame.style.transform = `scale(${scale})`;
  frame.parentElement.style.height = `${page.offsetHeight * scale}px`;
};
document.querySelectorAll('iframe').forEach((frame) => {
  frame.style.width = `${PAGE_WIDTH}px`;
  frame.addEventListener('load', () => fitPreview(frame));
});
addEventListener('resize', () => document.querySelectorAll('iframe').forEach(fitPreview));

async function saveDraft() {
  if (!changed()) return;
  const draft = draftNow();
  await sendDraft(draft);
  editing.saved = JSON.stringify(draft);
  showPreview();
}

async function step(work) {
  problem(note(), '');
  try { await work(); } catch (error) { problem(note(), error.message); }
}

export async function writeDocument(id, kind, language = '') {
  await post(jobPath(id, `${kind}/write`), language);
  await load();
}

$('#write').addEventListener('click', () => step(async () => {
  if (editing.saved !== undefined && !confirm('Replace the current draft with a new one?')) return;
  await writeDocument(editing.id, editing.kind, form.language.value);
  await loadEditor();
}));
$('#update-preview').addEventListener('click', () => step(saveDraft));
form.addEventListener('submit', (e) => {
  e.preventDefault();
  step(() => busy(form, 'Making the PDF…', async () => {
    await saveDraft();
    const { warnings } = await post(docUrl('pdf'));
    $('#open-pdf').hidden = false;
    problem(note(), warnings.length ? `PDF saved. Please check:\n${warnings.join('\n')}` : 'PDF saved.');
    await load();
  }));
});
// Closing keeps what was typed.
$('#editor').addEventListener('close', () => {
  if (changed()) sendDraft(draftNow()).catch(() => alert('Your last changes were not saved.'));
});
