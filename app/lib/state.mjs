// The app's small JSON files. A damaged one (for example after a sync conflict)
// must never take the server down: a copy is kept and the default is used.
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

export function readJson(file, fallback, valid = (value) => value !== null && typeof value === 'object') {
  if (!existsSync(file)) return fallback;
  try {
    const value = JSON.parse(readFileSync(file, 'utf8'));
    if (valid(value)) return value;
  } catch { /* reported below */ }
  console.error(`app: ${path.basename(file)} is damaged; a copy is kept as ${path.basename(file)}.damaged`);
  try { copyFileSync(file, `${file}.damaged`); } catch (e) { console.error(`app: ${e.message}`); }
  return fallback;
}

export function writeJson(file, value) {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify(value, null, 1)}\n`);
}
