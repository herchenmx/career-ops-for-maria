// One job's sheet, used on the phone.
import { DOCS, descriptionOf } from '../shared.js';
import { get, jobPath } from './api.js';
import { $, button, el } from './dom.js';
import { openEditor } from './editor.js';
import { editNotes } from './notes.js';
import { HIDDEN, blank, canEvaluate, evaluating, has, hasDescription, hasReport, isWriting, richText, statusSelect } from './rows.js';
import { data, onFinished, rowById } from './store.js';
import { showDocument, startEvaluation } from './viewer.js';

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

  const actions = [];
  actions.push(button(blank(row.Notes) ? 'Add note' : 'Edit note', () => editNotes(row, () => fillJob(row))));
  if (hasReport(row)) actions.push(button('Evaluation', () => showDocument(row, 'report', 'Evaluation')));
  else if (canEvaluate(row)) {
    const run = button(evaluating(row) ? 'Evaluating…' : 'Run evaluation', () => { startEvaluation(row['#']).then(() => fillJob(rowById(row['#']))); });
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
  const shownAbove = ['#', ...HIDDEN, 'Company', 'Role', 'Status', 'JD', 'URL', 'Report', ...Object.values(DOCS).map((d) => d.column)];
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
