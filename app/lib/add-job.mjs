// Add a job the career-ops way: a TSV in batch/tracker-additions/ merged by
// merge-tracker.mjs. The description is saved to jds/ and linked in the JD cell.
import { createHash } from 'node:crypto';
import { execFile } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { captureSlug } from '../../jd-capture.mjs';
import { resolveTrackerPath } from '../../path-resolver.mjs';
import { normalizeUrl } from '../../url-key.mjs';
import { extractCellUrl } from '../../tracker-parse.mjs';
import { acquireTrackerLock, trackerLockDirFor, writeFileAtomic } from '../../tracker-utils.mjs';
import { readTracker } from './tracker.mjs';

const CODE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const run = promisify(execFile);
const script = (root, name, args = []) => run(process.execPath, [path.join(CODE, name), ...args], {
  env: { ...process.env, CAREER_OPS_ROOT: root }, timeout: 60_000,
});

// One table cell: no line breaks, tabs or pipes.
const oneLine = (value) => String(value || '').replace(/[\s|]+/g, ' ').trim().slice(0, 200);

const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Berlin' }).format(new Date());

const findByUrl = (root, url) => readTracker(root).rows
  .find((r) => r.URL && normalizeUrl(extractCellUrl(r.URL)) === normalizeUrl(url));

export class Duplicate extends Error {
  constructor(row) {
    super(row ? `Already in your tracker: ${row.Company}, ${row.Role}.` : 'Your tracker already has a very similar job at this company.');
  }
}

// Change the tracker under career-ops' own lock.
export async function editTracker(root, change) {
  const file = resolveTrackerPath(root);
  const lock = await acquireTrackerLock(trackerLockDirFor(file));
  try {
    const before = existsSync(file) ? readFileSync(file, 'utf8') : '';
    const after = change(before);
    if (after !== before) writeFileAtomic(file, after);
  } finally {
    await lock.release();
  }
}

const HEADER = ['#', 'Date', 'Company', 'Role', 'Score', 'Status', 'PDF', 'Report', 'Notes'];
const tableLine = (cells) => `| ${cells.join(' | ')} |`;

// merge-tracker.mjs only fills URL if the column exists, and JD is this copy's own.
export function withColumns(text, names = ['URL', 'JD']) {
  const lines = (text || `# Applications Tracker\n\n${tableLine(HEADER)}\n${tableLine(HEADER.map(() => '---'))}\n`).split('\n');
  const head = lines.findIndex((l) => l.startsWith('|') && /\|\s*Company\s*\|/.test(l));
  if (head < 0) throw new Error('data/applications.md has no table header.');
  for (const name of names) {
    if (lines[head].split('|').some((c) => c.trim() === name)) continue;
    for (let i = head; i < lines.length && lines[i].startsWith('|'); i++) {
      lines[i] = `${lines[i].trimEnd().replace(/\|$/, '')}| ${i === head ? name : i === head + 1 ? '---' : '—'} |`;
    }
  }
  return lines.join('\n');
}

export function setCell(text, id, column, value) {
  const lines = text.split('\n');
  const head = lines.find((l) => l.startsWith('|') && /\|\s*Company\s*\|/.test(l));
  const index = head.split('|').findIndex((c) => c.trim() === column);
  const at = lines.findIndex((l) => l.startsWith('|') && l.split('|')[1]?.trim() === String(id));
  const cells = lines[at].split('|');
  cells[index] = ` ${value} `;
  lines[at] = cells.join('|');
  return lines.join('\n');
}

let queue = Promise.resolve();

/** One addition at a time; returns the new row's number. */
export function addJob(root, job) {
  const result = queue.then(() => add(root, job));
  queue = result.catch(() => {});
  return result;
}

async function add(root, { url, company, role, status, text }) {
  company = oneLine(company);
  role = oneLine(role);
  const existing = findByUrl(root, url);
  if (existing) throw new Duplicate(existing);

  for (const dir of ['data', 'jds', 'reports', 'batch/tracker-additions']) mkdirSync(path.join(root, dir), { recursive: true });
  await editTracker(root, (t) => withColumns(t));

  const date = today();
  const num = (await script(root, 'reserve-report-num.mjs')).stdout.trim();
  try {
    const fields = { num: Number(num), date, company, role, status, score: 'N/A', pdf: '❌', report: '—', notes: '—', url };
    const slug = captureSlug(company) || 'company';
    writeFileSync(path.join(root, 'batch', 'tracker-additions', `${num}-${slug}.tsv`),
      `${Object.keys(fields).join('\t')}\n${Object.values(fields).join('\t')}\n`);
    await script(root, 'merge-tracker.mjs');
  } finally {
    await script(root, 'reserve-report-num.mjs', ['--release', num]).catch(() => {});
  }
  const row = findByUrl(root, url);
  if (!row) throw new Duplicate();

  if (text?.trim()) {
    const hash = createHash('sha256').update(url).digest('hex').slice(0, 16);
    const name = `${date}_${captureSlug(company) || 'company'}_${captureSlug(role) || 'role'}_${hash}.md`;
    writeFileSync(path.join(root, 'jds', name), `# ${company} — ${role}\n\nURL: ${url}\n\n## Job description\n\n${text.trim()}\n`);
    await editTracker(root, (t) => setCell(t, row['#'], 'JD', `local:jds/${name}`));
  }
  return row['#'];
}
