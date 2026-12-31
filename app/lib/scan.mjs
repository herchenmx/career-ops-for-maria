// Scanning from the app: career-ops' scan.mjs finds the postings, and each new
// match is added to the tracker as Speculative, which the app shows as "New".
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fetchJdViaKnownApi } from '../../browser-extract.mjs';
import { fetchJdFromPage } from '../../lib/jd-page-fetch.mjs';
import { parseScanHistoryLine } from '../../lib/scan-history-columns.mjs';
import { FREQUENCIES, NEW_STATUS } from '../public/shared.js';
import { addMatches } from './add-job.mjs';
import { localTime, runScript } from './core.mjs';
import { readJson, writeJson } from './state.mjs';
import { readTracker } from './tracker.mjs';

const HOURS = Object.keys(FREQUENCIES).map(Number);

const runScanner = async (root) => (await runScript(root, 'scan.mjs', ['--quiet'], { timeout: 20 * 60_000, maxBuffer: 50_000_000 })).stdout;

const description = async (url) => ((await fetchJdViaKnownApi(url, 20_000, 20_000))
  ?? (await fetchJdFromPage(url, 20_000, 20_000, { visibleFallback: true })))?.text || '';

function found(root) {
  const file = path.join(root, 'data', 'scan-history.tsv');
  if (!existsSync(file)) return [];
  return readFileSync(file, 'utf8').split('\n').map(parseScanHistoryLine)
    .filter((r) => r.status === 'added' && /^https?:\/\//.test(r.url));
}

const REMINDER_HOUR = 16;

export function createScanner(root, { scan = runScanner, describe = description, notify = async () => {}, now = Date.now } = {}) {
  const file = path.join(root, 'data', 'app-scan.json');
  const state = () => ({ enabled: false, everyHours: 24, remind: true, reminded: null, lastRun: null, result: '', pending: [], ...readJson(file, {}) });
  const update = (changes) => writeJson(file, { ...state(), ...changes });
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
      if (typeof enabled !== 'boolean' || typeof remind !== 'boolean' || !HOURS.includes(everyHours)) return false;
      update({ enabled, everyHours, remind });
      return true;
    },
    /** Once a day from 4pm, while there are new jobs to go through. */
    async remind() {
      const { remind, reminded } = state();
      const { day: today, hour } = localTime(now());
      if (!remind || reminded === today || hour < REMINDER_HOUR) return;
      const count = readTracker(root).rows.filter((r) => r.Status === NEW_STATUS).length;
      if (!count) return;
      update({ reminded: today });
      await notify({ title: 'New jobs to go through', body: `${count} waiting.`, url: `/app/?status=${NEW_STATUS}` });
    },
    /** Start a scan unless one is running; resolves when it has finished. */
    start() {
      running ??= once()
        .catch((e) => console.error(`app: scan failed: ${e.message}`)) // never left unhandled
        .finally(() => { running = null; });
      return running;
    },
    /** Run one if automatic scanning is on and the last is old enough. */
    tick() {
      const { enabled, lastRun, everyHours } = state();
      return enabled && !running && (!lastRun || now() - lastRun >= everyHours * 3_600_000) ? this.start() : null;
    },
  };
}
