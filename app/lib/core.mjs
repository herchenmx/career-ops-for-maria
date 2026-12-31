// Small things most of the server needs.
import { execFile } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { TIME_ZONE } from '../public/shared.js';

/** The career-ops checkout the app runs from. */
export const CODE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

const run = promisify(execFile);

/** Run one of career-ops' scripts on the data in `root`. */
export const runScript = (root, name, args = [], options = {}) => run(process.execPath, [path.join(CODE, name), ...args], {
  env: { ...process.env, CAREER_OPS_ROOT: root }, timeout: 60_000, ...options,
});

/** A file's text without surrounding space; '' if there is none. */
export const readText = (file) => (existsSync(file) ? readFileSync(file, 'utf8').trim() : '');

const clock = new Intl.DateTimeFormat('en-CA', {
  timeZone: TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});

/** Date and time in Germany: { day: '2026-12-31', time: '16:05', hour: 16 }. */
export function localTime(ms = Date.now()) {
  const p = Object.fromEntries(clock.formatToParts(ms).map((x) => [x.type, x.value]));
  return { day: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}`, hour: Number(p.hour) };
}

export const today = () => localTime().day;
