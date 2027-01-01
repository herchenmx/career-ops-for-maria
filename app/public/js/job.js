// One job's sheet, used on the phone.
import { DOCS, descriptionOf } from '../shared.js';
import { get, jobPath } from './api.js';
import { $, button, el } from './dom.js';
import { openEditor } from './editor.js';
import { emailsFor, openMail } from './mail.js';
import { editNotes } from './notes.js';
import { HIDDEN, blank, evaluating, has, hasDescription, isWriting, offersDocument, postingLink, postingOf, richText, statusSelect } from './rows.js';
import { data, onChange, onFinished, rowById } from './store.js';
import { openEvaluation } from './viewer.js';

// The saved file starts with the title and link, which the sheet already shows.
async function showDescription(row, box) {
  box.dataset.id = row['#'];
  box.hidden = !hasDescription(row);
  if (box.hidden) return;
  box.textContent = 'Loading…';
  let text;
  try {
    text = descriptionOf((await get(jobPath(row['#'], 'jd'))).text);
  } catch {
    text = 'The job description could not be opened.';
  }
  if (box.dataset.id === row['#']) box.textContent = text; // another job may be open by now
}

// Which buttons there are depends on the status, so these follow every change.
function fillActions(row) {
  // The score opens the evaluation, or offers to run it, as in the table.
  const actions = [
    button(`Score ${evaluating(row) ? '…' : row.Score || '—'}`, () => openEvaluation(row)),
    button(blank(row.Notes) ? 'Add note' : 'Edit note', () => editNotes(row, () => fillJob(row))),
  ];
  const emails = emailsFor(row['#']).length;
  if (emails) actions.push(button(`Emails (${emails})`, () => openMail(row['#'])));
  for (const [kind, doc] of Object.entries(DOCS)) {
    if (!offersDocument(row, kind)) continue;
    actions.push(button(isWriting(row, kind) ? `${doc.title}: writing…` : doc.title, () => openEditor(row, kind)));
  }
  $('#job .actions').replaceChildren(...actions);
}

function fillJob(row) {
  const dialog = $('#job');
  dialog.querySelector('h2').textContent = row.Company;
  dialog.querySelector('.job-role').textContent = row.Role;
  dialog.querySelector('.job-status').replaceChildren(statusSelect(row));

  dialog.dataset.id = row['#'];
  fillActions(row);
  const posting = postingOf(row.URL);
  dialog.querySelector('.job-link').replaceChildren(...(posting ? [postingLink(posting)] : []));

  // Every other filled column, so ones added later show up without changes here.
  const shownAbove = ['#', 'Date', ...HIDDEN, 'Company', 'Role', 'Status', 'JD', 'URL', 'Score', 'Report', ...Object.values(DOCS).map((d) => d.column)];
  dialog.querySelector('dl').replaceChildren(...data.columns
    .filter((column) => !shownAbove.includes(column) && has(row, column))
    .flatMap((column) => [el('dt', {}, column), el('dd', {}, ...richText(row[column]))]));
  showDescription(row, dialog.querySelector('.job-description'));
}

export function showJob(row) {
  const dialog = $('#job');
  fillJob(row);
  dialog.showModal();
  dialog.focus(); // otherwise the status dropdown is highlighted on opening
  dialog.scrollTop = 0;
}

onFinished(() => {
  const row = rowById($('#job').dataset.id);
  if ($('#job').open && row) fillJob(row);
});

onChange(() => {
  const row = rowById($('#job').dataset.id);
  if ($('#job').open && row) fillActions(row);
});
