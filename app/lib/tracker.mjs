// Read data/applications.md with career-ops' own parsing helpers. Every column
// in the file is returned, including ones only this app knows about.
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { isHeaderRow, isSeparatorRow, splitTrackerCells } from '../../tracker-parse.mjs';
import { resolveTrackerPath } from '../../path-resolver.mjs';
import { loadCanonicalStates } from '../../tracker-utils.mjs';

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

export const statusLabels = (statesFile) => loadCanonicalStates(statesFile).map((s) => s.label);

// The documents a cell may open. Only a plain file name directly inside the
// named folder is accepted, so a cell can never point outside it.
const FILE_CELLS = {
  jd: { column: 'JD', folder: 'jds' },
  report: { column: 'Report', folder: 'reports' },
};

export function readRowDocument(root, id, kind) {
  const spec = FILE_CELLS[kind];
  const row = spec && readTracker(root).rows.find((r) => r['#'] === String(id));
  const name = row && String(row[spec.column]).match(new RegExp(`${spec.folder}/([^/()\\[\\]\\\\]+\\.md)(?=\\)|$)`))?.[1];
  if (!name) return null;
  const file = path.join(root, spec.folder, name);
  return existsSync(file) ? readFileSync(file, 'utf8') : null;
}
