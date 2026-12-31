// Read data/applications.md with career-ops' own parsing helpers. Every column
// in the file is returned, including ones only this app knows about.
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { isHeaderRow, isSeparatorRow, splitTrackerCells } from '../../tracker-parse.mjs';
import { resolveTrackerPath } from '../../path-resolver.mjs';
import { acquireTrackerLock, loadCanonicalStates, trackerLockDirFor, writeFileAtomic } from '../../tracker-utils.mjs';

const cellsOf = (line) => {
  const cells = splitTrackerCells(line.trim()).map((c) => c.trim());
  if (cells[0] === '') cells.shift();
  if (cells.at(-1) === '') cells.pop();
  return cells;
};

export function parseTracker(text) {
  const columns = [];
  const rows = [];
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim().startsWith('|') || isSeparatorRow(line.trim())) continue;
    if (!columns.length) {
      if (isHeaderRow(line.trim())) columns.push(...cellsOf(line));
      continue;
    }
    const cells = cellsOf(line);
    rows.push(Object.fromEntries(columns.map((name, i) => [name, cells[i] ?? ''])));
  }
  return { columns, rows };
}

export function readTracker(root) {
  const file = resolveTrackerPath(root);
  return existsSync(file) ? parseTracker(readFileSync(file, 'utf8')) : { columns: [], rows: [] };
}

export const findRow = (root, id) => readTracker(root).rows.find((r) => r['#'] === String(id));

export const statusLabels = (statesFile) => loadCanonicalStates(statesFile).map((s) => s.label);

// The documents a cell may open. Only a plain file name directly inside the
// named folder is accepted, so a cell can never point outside it.
const FILE_CELLS = {
  jd: { column: 'JD', folder: 'jds' },
  report: { column: 'Report', folder: 'reports' },
};

export function readRowDocument(root, id, kind) {
  const spec = FILE_CELLS[kind];
  const row = spec && findRow(root, id);
  const name = row && String(row[spec.column]).match(new RegExp(`${spec.folder}/([^/()\\[\\]\\\\]+\\.md)(?=\\)|$)`))?.[1];
  if (!name) return null;
  const file = path.join(root, spec.folder, name);
  return existsSync(file) ? readFileSync(file, 'utf8') : null;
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
