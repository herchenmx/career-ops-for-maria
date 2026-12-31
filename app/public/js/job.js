// One job's sheet, used on the phone.
import { DOCS, descriptionOf } from '../shared.js';
import { get, jobPath } from './api.js';
import { $, button, el } from './dom.js';
import { openEditor } from './editor.js';
import { editNotes } from './notes.js';
import { HIDDEN, blank, evaluating, has, hasDescription, hasReport, isWriting, postingLink, postingOf, richText, statusSelect } from './rows.js';
import { data, onFinished, rowById } from './store.js';
import { offerEvaluation, showDocument } from './viewer.js';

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

function fillJob(row) {
  const dialog = $('#job');
  dialog.querySelector('h2').textContent = row.Company;
  dialog.querySelector('.job-role').textContent = row.Role;
  dialog.querySelector('.job-status').replaceChildren(statusSelect(row));

  // The score opens the evaluation, or offers to run it, as in the table.
  const actions = [
    button(`Score ${evaluating(row) ? '…' : row.Score || '—'}`, () => (hasReport(row)
      ? showDocument(row, 'report', 'Evaluation') : offerEvaluation(row))),
    button(blank(row.Notes) ? 'Add note' : 'Edit note', () => editNotes(row, () => fillJob(row))),
  ];
  dialog.dataset.id = row['#'];
  for (const [kind, doc] of Object.entries(DOCS)) {
    actions.push(button(isWriting(row, kind) ? `${doc.title}: writing…` : doc.title, () => openEditor(row, kind)));
  }
  const posting = postingOf(row.URL);
  dialog.querySelector('.job-link').replaceChildren(...(posting ? [postingLink(posting)] : []));
  dialog.querySelector('.actions').replaceChildren(...actions);

  // Every other filled column, so ones added later show up without changes here.
  const shownAbove = ['#', ...HIDDEN, 'Company', 'Role', 'Status', 'JD', 'URL', 'Score', 'Report', ...Object.values(DOCS).map((d) => d.column)];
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
