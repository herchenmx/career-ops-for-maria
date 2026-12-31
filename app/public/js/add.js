// Adding a job: paste a link, check what was fetched, choose a status, save.
import { APPLIED_STATUS, DOCS, WRITING_STATUSES } from '../shared.js';
import { post } from './api.js';
import { $, busy, problem } from './dom.js';
import { writeDocument } from './editor.js';
import { statusOption } from './rows.js';
import { data, load } from './store.js';
import { startEvaluation } from './viewer.js';

const linkForm = $('#add-link');
const jobForm = $('#add-job');
let pendingUrl = '';

// A CV or letter is only offered for a job not yet applied to.
function offerDocuments() {
  const tooLate = !WRITING_STATUSES.includes(jobForm.status.value);
  for (const kind of Object.keys(DOCS)) {
    const box = jobForm.elements.namedItem(kind);
    box.closest('label').hidden = tooLate;
    if (tooLate) box.checked = false;
  }
}
jobForm.status.addEventListener('change', offerDocuments);

export function openAdd(link = '') {
  linkForm.reset();
  jobForm.reset();
  linkForm.hidden = false;
  jobForm.hidden = true;
  linkForm.link.value = link;
  $('#add').showModal();
  if (link) linkForm.requestSubmit();
}

linkForm.addEventListener('submit', (e) => {
  e.preventDefault();
  busy(linkForm, 'Fetching… can take a minute', async () => {
    let job;
    try {
      job = await post('/app/api/fetch', linkForm.link.value);
    } catch (error) {
      return alert(error.message);
    }
    pendingUrl = job.url;
    jobForm.company.value = job.company;
    jobForm.role.value = job.role;
    jobForm.text.value = job.text;
    jobForm.status.replaceChildren(...data.statuses.map(statusOption));
    jobForm.status.value = APPLIED_STATUS;
    offerDocuments();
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
    const values = Object.fromEntries(new FormData(jobForm));
    const { company, role, status, text, evaluate } = values;
    let added;
    try {
      added = await post('/app/api/jobs', JSON.stringify({ url: pendingUrl, company, role, status, text }));
    } catch (error) {
      return problem(jobForm.querySelector('.save-problem'), error.message);
    }
    $('#add').close();
    await load();
    if (evaluate) await startEvaluation(added.id);
    for (const kind of Object.keys(DOCS)) {
      if (values[kind]) await writeDocument(added.id, kind).catch((error) => alert(error.message));
    }
  });
});
$('#add-open').addEventListener('click', () => openAdd());
