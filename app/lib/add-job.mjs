// Add a job the career-ops way: a TSV in batch/tracker-additions/ merged by
// merge-tracker.mjs. The description is saved to jds/ and linked in the JD cell.
import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { captureSlug } from '../../jd-capture.mjs';
import { formatReportNumber, releaseReportNumbers, reserveReportNumbers } from '../../reserve-report-num.mjs';
import { normalizeUrl } from '../../url-key.mjs';
import { extractCellUrl } from '../../tracker-parse.mjs';
import { DESCRIPTION_HEADING, NEW_STATUS } from '../public/shared.js';
import { runScript, today } from './core.mjs';
import { editTracker, readTracker, setCell, withColumns } from './tracker.mjs';

// One table cell: no line breaks, tabs or pipes.
const oneLine = (value) => String(value || '').replace(/[\s|]+/g, ' ').trim().slice(0, 200);

const findByUrl = (root, url) => readTracker(root).rows
  .find((r) => r.URL && normalizeUrl(extractCellUrl(r.URL)) === normalizeUrl(url));

export class Duplicate extends Error {
  constructor(row) {
    super(row ? `Already in your tracker: ${row.Company}, ${row.Role}.` : 'Your tracker already has a very similar job at this company.');
  }
}

let queue = Promise.resolve();

/** One addition at a time; returns the new row's number. */
export function addJob(root, job) {
  const result = queue.then(() => add(root, job));
  queue = result.catch(() => {});
  return result;
}

function makeFolders(root) {
  for (const dir of ['data', 'jds', 'reports', 'batch/tracker-additions']) mkdirSync(path.join(root, dir), { recursive: true });
}

// The one-row file merge-tracker.mjs reads.
function queueRow(root, num, { date, company, role, status, url }) {
  const fields = { num: Number(num), date, company, role, status, score: 'N/A', pdf: '❌', report: '—', notes: '—', url };
  writeFileSync(path.join(root, 'batch', 'tracker-additions', `${num}-${captureSlug(company) || 'company'}.tsv`),
    `${Object.keys(fields).join('\t')}\n${Object.values(fields).join('\t')}\n`);
}

async function add(root, { url, company, role, status, text }) {
  company = oneLine(company);
  role = oneLine(role);
  const existing = findByUrl(root, url);
  if (existing) throw new Duplicate(existing);

  makeFolders(root);
  await editTracker(root, (t) => withColumns(t));

  const date = today();
  const num = (await runScript(root, 'reserve-report-num.mjs')).stdout.trim();
  try {
    queueRow(root, num, { date, company, role, status, url });
    await runScript(root, 'merge-tracker.mjs');
  } finally {
    await runScript(root, 'reserve-report-num.mjs', ['--release', num]).catch(() => {});
  }
  const row = findByUrl(root, url);
  if (!row) throw new Duplicate();

  await saveDescription(root, row['#'], { date, url, company, role, text });
  return row['#'];
}

async function saveDescription(root, id, { date, url, company, role, text }) {
  if (!text?.trim()) return;
  const hash = createHash('sha256').update(url).digest('hex').slice(0, 16);
  const name = `${date}_${captureSlug(company) || 'company'}_${captureSlug(role) || 'role'}_${hash}.md`;
  writeFileSync(path.join(root, 'jds', name), `# ${company} — ${role}\n\nURL: ${url}\n\n${DESCRIPTION_HEADING}\n\n${text.trim()}\n`);
  await editTracker(root, (t) => setCell(t, id, 'JD', `local:jds/${name}`));
}

/** Add what a scan found, in one merge, then fetch each description. Returns how many rows were added. */
export function addMatches(root, matches, describe) {
  const result = queue.then(() => addAll(root, matches, describe));
  queue = result.catch(() => {});
  return result;
}

async function addAll(root, matches, describe) {
  const seen = new Set();
  const fresh = matches.filter((m) => {
    const key = normalizeUrl(m.url);
    if (!key || seen.has(key) || !oneLine(m.company) || !oneLine(m.role) || findByUrl(root, m.url)) return false;
    return seen.add(key);
  });
  if (!fresh.length) return 0;
  makeFolders(root);
  await editTracker(root, (t) => withColumns(t));
  const date = today();
  const reportsDir = path.join(root, 'reports');
  const reserved = [];
  try {
    for (const match of fresh) {
      // Released with the very array returned: it carries the ownership token.
      const slot = await reserveReportNumbers(1, { rootDir: root, reportsDir });
      reserved.push(slot);
      queueRow(root, formatReportNumber(slot[0]), { date, company: oneLine(match.company), role: oneLine(match.role), status: NEW_STATUS, url: match.url });
    }
    await runScript(root, 'merge-tracker.mjs');
  } finally {
    for (const slot of reserved) await releaseReportNumbers(slot, { reportsDir }).catch(() => {});
  }
  let added = 0;
  for (const match of fresh) {
    const row = findByUrl(root, match.url);
    if (!row) continue;
    added++;
    const text = await describe(match.url).catch(() => '');
    await saveDescription(root, row['#'], { date, url: match.url, company: oneLine(match.company), role: oneLine(match.role), text });
  }
  return added;
}
