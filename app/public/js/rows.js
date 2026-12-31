// What a tracker row says, and the pieces several screens show for it.
import { DOCS, STATUS_NAMES, WRITING_STATUSES } from '../shared.js';
import { jobPath, post, SignedOut } from './api.js';
import { el } from './dom.js';
import { data, load, redraw } from './store.js';

export const statusName = (status) => STATUS_NAMES[status] || status;
export const tone = (status) => status.toLowerCase().replace(/[^a-z]/g, '');
export const statusOption = (status) => el('option', { value: status }, statusName(status));

export const blank = (value) => !value || value === '—';
export const has = (row, column) => !blank(row[column]) && !['N/A', '❌'].includes(row[column]);
export const hasReport = (row) => String(row.Report).includes('reports/');
export const hasDescription = (row) => String(row.JD).includes('jds/');
export const evaluating = (row) => data.evaluating?.includes(row['#']);
export const canEvaluate = (row) => !hasReport(row) && hasDescription(row);
export const isWriting = (row, kind) => data.writing?.includes(`${row['#']}:${kind}`);
// Once applied (or ruled out), only a CV or letter that was already written is shown.
export const offersDocument = (row, kind) => WRITING_STATUSES.includes(row.Status) || isWriting(row, kind) ||
  Boolean(data.written?.includes(`${row['#']}:${kind}`)) || String(row[DOCS[kind].column]).includes('output/');

// Kept in the file for career-ops, not shown: the CV column already says whether there is a PDF.
export const HIDDEN = ['Date', 'PDF'];
export const shownColumns = () => [...new Set([...data.columns, ...Object.values(DOCS).map((d) => d.column)])]
  .filter((column) => !HIDDEN.includes(column));

export function statusSelect(row) {
  const options = [...new Set([...data.statuses, row.Status])];
  const select = el('select', { className: `pill ${tone(row.Status)}`, ariaLabel: `Status of ${row.Company}` },
    ...options.map(statusOption));
  select.value = row.Status;
  select.addEventListener('change', async () => {
    select.disabled = true;
    try {
      await post(jobPath(row['#'], 'status'), select.value);
      row.Status = select.value;
      select.className = `pill ${tone(row.Status)}`;
      redraw();
      load().catch(() => {});
    } catch (error) {
      if (error instanceof SignedOut) return;
      select.value = row.Status;
      alert('The status was not saved. Try again.');
    } finally {
      select.disabled = false;
    }
  });
  return select;
}

const OPEN_ICON = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 4h6v6M20 4l-9 9M19 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1h5"/></svg>';

/** The job posting's address in a URL cell, if it has one. */
export const postingOf = (value) => String(value || '').match(/https?:\/\/[^\s)|]+/)?.[0];

/** A link to the posting, shown as an icon. */
export function postingLink(href) {
  const link = el('a', { className: 'posting', href, target: '_blank', rel: 'noopener noreferrer', title: 'Open job posting', ariaLabel: 'Open job posting' });
  link.innerHTML = OPEN_ICON;
  return link;
}

// Markdown links become real links; only http(s) targets are clickable.
export function richText(value) {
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
