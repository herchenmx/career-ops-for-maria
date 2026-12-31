// The read-only pop-up (description, evaluation, statistics) and starting an evaluation.
import { get, jobPath, post } from './api.js';
import { $, button, el } from './dom.js';
import { canEvaluate, evaluating, hasReport } from './rows.js';
import { data, load } from './store.js';

/** Open the pop-up with a title; returns its empty body. */
export function openViewer(title) {
  const dialog = $('#doc');
  const body = dialog.querySelector('.doc-body');
  dialog.querySelector('h2').textContent = title;
  body.classList.remove('formatted');
  body.textContent = 'Loading…';
  dialog.showModal();
  return body;
}

export async function showDocument(row, kind, title) {
  const body = openViewer(`${title} · ${row.Company}`);
  try {
    const found = await get(jobPath(row['#'], kind));
    // The server makes the report's HTML and leaves any HTML inside it as text.
    if (found.html) {
      body.classList.add('formatted');
      body.innerHTML = found.html;
    } else body.textContent = found.text;
  } catch {
    body.textContent = 'This file could not be opened.';
  }
}

export async function startEvaluation(id) {
  try {
    await post(jobPath(id, 'evaluate'));
  } catch (error) {
    alert(error.message);
  }
  await load();
}

/** What tapping a score opens: the report, or the offer to run it. */
export const openEvaluation = (row) => (hasReport(row) ? showDocument(row, 'report', 'Evaluation') : offerEvaluation(row));

function offerEvaluation(row) {
  const body = openViewer(`Evaluation · ${row.Company}`);
  if (evaluating(row)) body.textContent = 'The evaluation is running. It takes a few minutes; you can close this.';
  else if (!canEvaluate(row)) body.textContent = 'There is no saved job description to evaluate.';
  else {
    const run = button('Run evaluation', () => { $('#doc').close(); startEvaluation(row['#']); });
    body.replaceChildren(el('p', {}, data.failed?.[row['#']] || 'Not evaluated yet.'), run);
  }
}
