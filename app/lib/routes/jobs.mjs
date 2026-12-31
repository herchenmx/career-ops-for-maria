// The tracker: list, read, add, change and evaluate jobs.
import { appendFileSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { cell } from '../../../tracker-utils.mjs';
import { Duplicate, addJob } from '../add-job.mjs';
import { CODE, runScript } from '../core.mjs';
import { writing, written } from '../documents.mjs';
import { blocker, evaluations, startEvaluation } from '../evaluate.mjs';
import { jobUrl } from '../fetch-job.mjs';
import { body, json, jsonBody, route } from '../http.mjs';
import { reportHtml } from '../report-html.mjs';
import { findRow, readRowDocument, readTracker, statusLabels } from '../tracker.mjs';

const STATES_FILE = path.join(CODE, 'templates', 'states.yml');

export function jobRoutes({ root, syncStatusFile, fetchPosting, evaluate }) {
  const syncWarning = () => { try { return readFileSync(syncStatusFile, 'utf8').trim(); } catch { return ''; } };
  const knownStatus = (status) => statusLabels(STATES_FILE).includes(status);
  // The app's own log adds the time of day to career-ops' data/status-log.tsv.
  const logStatus = (id, was, now) => appendFileSync(path.join(root, 'data', 'app-status-log.csv'), `${new Date().toISOString()},${id},${was},${now}\n`);
  // Changes go through career-ops' own set-status.mjs.
  const setStatus = (args) => runScript(root, 'set-status.mjs', [...args, '--source', 'web', '--json'], { timeout: 30_000 });

  return [
    route('GET', '/app/api/jobs', (req, res) => {
      const tracker = readTracker(root);
      json(res, {
        ...tracker,
        written: written(root, tracker.rows),
        statuses: statusLabels(STATES_FILE),
        warning: syncWarning(),
        ...evaluations(),
        ...writing(),
      });
    }),

    route('GET', /^\/app\/api\/jobs\/(\d+)\/(jd|report)$/, (req, res, [, id, kind]) => {
      const text = readRowDocument(root, id, kind);
      if (text === null) return json(res, { error: 'Not found' }, 404);
      return json(res, kind === 'report' ? { text, html: reportHtml(text) } : { text });
    }),

    route('POST', '/app/api/fetch', async (req, res) => {
      const url = jobUrl(await body(req, 4000));
      if (!url) return json(res, { error: 'That does not contain a web link.' }, 400);
      try {
        return json(res, await fetchPosting(url));
      } catch (e) {
        console.error(`app: fetch failed: ${e.message}`);
        return json(res, { url, company: '', role: '', text: '', problem: e.message === 'fetch failed' || e.name === 'TimeoutError' ? 'The posting could not be fetched.' : e.message });
      }
    }),

    route('POST', '/app/api/jobs', async (req, res) => {
      const job = await jsonBody(req, 200_000);
      const url = jobUrl(job?.url);
      if (!url || !String(job.company || '').trim() || !String(job.role || '').trim()) {
        return json(res, { error: 'Link, company and role are needed.' }, 400);
      }
      if (!knownStatus(job.status)) return json(res, { error: 'Choose a status.' }, 400);
      try {
        const id = await addJob(root, { url, company: job.company, role: job.role, status: job.status, text: String(job.text || '') });
        logStatus(id, '', job.status);
        return json(res, { id }, 201);
      } catch (e) {
        if (e instanceof Duplicate) return json(res, { error: e.message }, 409);
        throw e;
      }
    }),

    route('POST', /^\/app\/api\/jobs\/(\d+)\/status$/, async (req, res, [, id]) => {
      const status = await body(req, 40);
      if (!knownStatus(status)) return json(res, { error: 'Unknown status' }, 400);
      const row = findRow(root, id);
      if (!row) return json(res, { error: 'Not found' }, 404);
      if (row.Status === status) return json(res, { status });
      await setStatus(['--row', id, status, '--detach-jd-archive']);
      logStatus(id, row.Status, status);
      return json(res, { status });
    }),

    // Notes are saved through set-status.mjs too, leaving the status as it is.
    // `was` is what the person started from, so a newer note is never overwritten.
    route('POST', /^\/app\/api\/jobs\/(\d+)\/notes$/, async (req, res, [, id]) => {
      const sent = await jsonBody(req, 20_000);
      if (typeof sent?.notes !== 'string' || typeof sent.was !== 'string') return json(res, { error: 'Unreadable request' }, 400);
      const row = findRow(root, id);
      if (!row) return json(res, { error: 'Not found' }, 404);
      const old = row.Notes === undefined || row.Notes === '—' ? '' : row.Notes;
      const notes = cell(sent.notes) || '';
      if (old !== (sent.was === '—' ? '' : sent.was)) {
        return json(res, { error: 'These notes were changed elsewhere. Close this, reload and try again.' }, 409);
      }
      if (notes === old) return json(res, { notes });
      if (old.startsWith('--')) return json(res, { error: 'A note starting with -- cannot be changed here.' }, 400);
      await setStatus(['--row', id, '--keep-status', ...(old ? ['--replace-note', old] : []), `--note=${notes || '—'}`]);
      return json(res, { notes });
    }),

    route('POST', /^\/app\/api\/jobs\/(\d+)\/evaluate$/, (req, res, [, id]) => {
      const why = blocker(root, id);
      if (why) return json(res, { error: why }, 409);
      startEvaluation(root, id, evaluate);
      return json(res, {}, 202);
    }),
  ];
}
