// Scanning from the app: career-ops' scan.mjs finds the postings, and each new
// match is added to the tracker as Speculative, which the app shows as "New".
import { execFile } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { fetchJdViaKnownApi } from '../../browser-extract.mjs';
import { fetchJdFromPage } from '../../lib/jd-page-fetch.mjs';
import { parseScanHistoryLine } from '../../lib/scan-history-columns.mjs';
import { addMatches } from './add-job.mjs';
import { readTracker } from './tracker.mjs';

const CODE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const run = promisify(execFile);
export const FREQUENCIES = [6, 12, 24, 48, 168]; // hours

const runScanner = async (root) => (await run(process.execPath, [path.join(CODE, 'scan.mjs'), '--quiet'], {
  env: { ...process.env, CAREER_OPS_ROOT: root }, timeout: 20 * 60_000, maxBuffer: 50_000_000,
})).stdout;

const description = async (url) => ((await fetchJdViaKnownApi(url, 20_000, 20_000))
  ?? (await fetchJdFromPage(url, 20_000, 20_000, { visibleFallback: true })))?.text || '';

function found(root) {
  const file = path.join(root, 'data', 'scan-history.tsv');
  if (!existsSync(file)) return [];
  return readFileSync(file, 'utf8').split('\n').map(parseScanHistoryLine)
    .filter((r) => r.status === 'added' && /^https?:\/\//.test(r.url));
}

// The time and date in Germany, for the daily reminder.
const berlin = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Berlin', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' });
export const REMINDER_HOUR = 16;

export function createScanner(root, { scan = runScanner, describe = description, notify = async () => {}, now = Date.now } = {}) {
  const file = path.join(root, 'data', 'app-scan.json');
  const state = () => ({ enabled: false, everyHours: 24, remind: true, reminded: null, lastRun: null, result: '', pending: [], ...(existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {}) });
  const update = (changes) => {
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, `${JSON.stringify({ ...state(), ...changes }, null, 1)}\n`);
  };
  let running = null;

  async function once() {
    update({ lastRun: now() });
    try {
      const before = new Set(found(root).map((r) => r.url));
      const output = await scan(root);
      const fresh = found(root).filter((r) => !before.has(r.url));
      // Kept until they are in the tracker: the scanner will not report them again.
      const pending = [...state().pending, ...fresh.map((r) => ({ url: r.url, company: r.company, role: r.title }))];
      update({ pending });
      const added = await addMatches(root, pending, describe);
      update({ pending: [] });
      const failed = Number(output.match(/Boards failed:\s+(\d+)/)?.[1] || 0);
      const result = `${added} new ${added === 1 ? 'job' : 'jobs'}${failed ? `. ${failed} job ${failed === 1 ? 'board' : 'boards'} could not be read` : ''}.`;
      update({ result });
      await notify({ title: 'Scan finished', body: result });
    } catch (e) {
      console.error(`app: scan failed: ${e.message}`);
      update({ result: 'The last scan failed.' });
      await notify({ title: 'Scan failed', body: 'Open the app to try again.' });
    }
  }

  return {
    state: () => ({ ...state(), pending: undefined, running: Boolean(running) }),
    set({ enabled, everyHours, remind = state().remind }) {
      if (typeof enabled !== 'boolean' || typeof remind !== 'boolean' || !FREQUENCIES.includes(everyHours)) return false;
      update({ enabled, everyHours, remind });
      return true;
    },
    /** Once a day from 4pm, while there are new jobs to go through. */
    async remind() {
      const { remind, reminded } = state();
      const part = Object.fromEntries(berlin.formatToParts(now()).map((p) => [p.type, p.value]));
      const today = `${part.year}-${part.month}-${part.day}`;
      if (!remind || reminded === today || Number(part.hour) < REMINDER_HOUR) return;
      const count = readTracker(root).rows.filter((r) => r.Status === 'Speculative').length;
      if (!count) return;
      update({ reminded: today });
      await notify({ title: 'New jobs to go through', body: `${count} waiting.`, url: '/app/?status=Speculative' });
    },
    /** Start a scan unless one is running; resolves when it has finished. */
    start() {
      running ??= once().finally(() => { running = null; });
      return running;
    },
    /** Run one if automatic scanning is on and the last is old enough. */
    tick() {
      const { enabled, lastRun, everyHours } = state();
      return enabled && !running && (!lastRun || now() - lastRun >= everyHours * 3_600_000) ? this.start() : null;
    },
  };
}
