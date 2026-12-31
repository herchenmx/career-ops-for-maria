// Editing the CV and profile files.
import { get, post } from './api.js';
import { $, busy, problem } from './dom.js';

const form = $('#file-form');
const note = () => $('#files .problem');
let openFile = null; // { key, saved, version }
const fileChanged = () => Boolean(openFile) && form.text.value !== openFile.saved;
const mayDiscard = () => !fileChanged() || confirm('Discard your unsaved changes?');
const showCv = () => { $('#file-preview').src = `/app/api/files/cv/preview?${Date.now()}`; };

async function loadFile(key) {
  openFile = null;
  problem(note(), '');
  form.text.value = '';
  form.text.disabled = true;
  $('#files .preview-area').hidden = key !== 'cv';
  const found = await get(`/app/api/files/${key}`);
  if (form.file.value !== key) return; // another file was chosen meanwhile
  form.text.value = found.text;
  form.text.disabled = false;
  openFile = { key, version: found.version, saved: form.text.value };
  if (key === 'cv') showCv();
}
const showFile = (key) => loadFile(key).catch(() => problem(note(), 'The file could not be opened.'));

$('#files-open').addEventListener('click', () => {
  form.file.value = 'cv';
  $('#files').showModal();
  showFile('cv');
});
form.file.addEventListener('change', () => {
  const next = form.file.value;
  if (!mayDiscard()) form.file.value = openFile.key;
  else showFile(next);
});
form.addEventListener('submit', (e) => {
  e.preventDefault();
  if (!openFile) return;
  busy(form, 'Saving…', async () => {
    const { key, version } = openFile;
    const text = form.text.value;
    try {
      const saved = await post(`/app/api/files/${key}`, JSON.stringify({ text, version }));
      openFile = { key, version: saved.version, saved: text };
      problem(note(), 'Saved.');
      if (key === 'cv') showCv();
    } catch (error) {
      problem(note(), error.message);
    }
  });
});
$('#files-close').addEventListener('click', () => { if (mayDiscard()) $('#files').close(); });
$('#files').addEventListener('cancel', (e) => { if (!mayDiscard()) e.preventDefault(); });
