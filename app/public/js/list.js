// The tracker: a table on a laptop, cards on a phone, with search and filter.
import { DOCS } from '../shared.js';
import { $, button, el } from './dom.js';
import { openEditor } from './editor.js';
import { showJob } from './job.js';
import { editNotes } from './notes.js';
import { blank, evaluating, hasDescription, isWriting, offersDocument, postingLink, postingOf, richText, shownColumns, statusOption, statusSelect } from './rows.js';
import { data, onChange } from './store.js';
import { openEvaluation, showDocument } from './viewer.js';

// Phone: the list shows what tells jobs apart. The status can be changed here;
// everything else is one tap away.
function card(row) {
  return el('li', {},
    el('button', { type: 'button', className: 'open', onclick: () => showJob(row) },
      el('span', { className: 'top' },
        el('strong', {}, row.Company)),
      el('span', { className: 'role' }, row.Role)),
    el('div', { className: 'marks' },
      el('button', { type: 'button', className: 'score', ariaLabel: `Evaluation of ${row.Company}`, onclick: () => openEvaluation(row) },
        evaluating(row) ? '…' : row.Score || '—'),
      statusSelect(row)));
}

function cell(row, column) {
  const value = row[column] || '';
  if (column === 'JD' && hasDescription(row)) return [button('View', () => showDocument(row, 'jd', 'Job description'))];
  if (column === 'Score') {
    return [button(evaluating(row) ? '…' : value || '—', () => openEvaluation(row))];
  }
  const doc = Object.entries(DOCS).find(([, d]) => d.column === column);
  if (doc) {
    const [kind] = doc;
    if (!offersDocument(row, kind)) return ['—'];
    return [button(isWriting(row, kind) ? '…' : value.includes('output/') ? 'PDF' : 'Create', () => openEditor(row, kind))];
  }
  if (column === 'URL' && postingOf(value)) return [postingLink(postingOf(value))];
  if (column === 'Status') return [statusSelect(row)];
  if (column === 'Notes') {
    return [...(blank(value) ? [] : [...richText(value), ' ']), button(blank(value) ? 'Add' : 'Edit', () => editNotes(row))];
  }
  return blank(value) ? ['—'] : richText(value);
}

export function render() {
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

// Freshly loaded data: the columns, the statuses to filter by and any warning too.
onChange(() => {
  $('thead tr').replaceChildren(...shownColumns().map((c) => el('th', {}, c)));
  const select = $('#status');
  const chosen = select.value;
  const statuses = [...new Set([...data.statuses, ...data.rows.map((r) => r.Status).filter(Boolean)])];
  select.replaceChildren(el('option', { value: '' }, 'All statuses'), ...statuses.map(statusOption));
  select.value = chosen;
  $('#warning').textContent = data.warning;
  $('#warning').hidden = !data.warning;
  render();
});

$('#search').addEventListener('input', render);
$('#status').addEventListener('change', render);
