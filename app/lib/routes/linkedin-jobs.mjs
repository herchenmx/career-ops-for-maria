// Bringing LinkedIn jobs into the tracker: fetch, review, add what is ticked.
import { createHash } from 'node:crypto';
import path from 'node:path';
import { APPLIED_STATUS, NEW_STATUS } from '../../public/shared.js';
import { Duplicate, addJob } from '../add-job.mjs';
import { Rejected, compare, fetchLinkedinJobs, jobId } from '../linkedin-jobs.mjs';
import { json, jsonBody, route } from '../http.mjs';
import { readJson, writeJson } from '../state.mjs';
import { readTracker } from '../tracker.mjs';

const DAY = /^\d{4}-\d\d-\d\d$/;

export function linkedinJobRoutes({ root, linkedin: { token, request } }) {
  const file = path.join(root, 'data', 'app-linkedin.json');
  const load = () => ({ since: '', same: [], skipped: [], ...readJson(file, {}) });

  // Which token LinkedIn turned down, so that a new one starts with a clean slate.
  const mark = token ? createHash('sha256').update(token).digest('hex').slice(0, 12) : '';

  return [
    route('GET', '/app/api/linkedin/jobs', (req, res) => {
      const state = load();
      json(res, { since: state.since, ready: Boolean(token), expired: Boolean(token) && state.rejected === mark });
    }),

    route('POST', '/app/api/linkedin/jobs', async (req, res) => {
      const since = (await jsonBody(req, 200))?.since;
      if (!DAY.test(since)) return json(res, { error: 'Pick a date.' }, 400);
      if (!token) return json(res, { error: 'LINKEDIN_KEY is not set on the server.' }, 400);
      let found;
      try {
        found = await fetchLinkedinJobs(token, since, request);
      } catch (e) {
        console.error(`app: LinkedIn import: ${e.message}`);
        if (e instanceof Rejected) writeJson(file, { ...load(), rejected: mark });
        return json(res, { error: e.name === 'TimeoutError' || e.message === 'fetch failed' ? 'LinkedIn could not be reached.' : e.message }, 502);
      }
      const state = load();
      writeJson(file, { ...state, since, rejected: undefined });
      return json(res, { ...compare(found.jobs, readTracker(root).rows, state), unnamed: found.unnamed });
    }),

    // "Same job" and "Skip": not offered again, until undone (one job, or all).
    route('POST', '/app/api/linkedin/answer', async (req, res) => {
      const sent = await jsonBody(req, 500);
      const all = sent?.all === true && sent.answer === null;
      if (!all && (!/^\d+$/.test(sent?.id) || ![null, 'same', 'skipped'].includes(sent.answer))) return json(res, { error: 'Unreadable request' }, 400);
      const state = load();
      for (const list of ['same', 'skipped']) state[list] = all ? [] : state[list].filter((id) => id !== sent.id);
      if (sent.answer) state[sent.answer].push(sent.id);
      writeJson(file, state);
      return json(res, {});
    }),

    route('POST', '/app/api/linkedin/add', async (req, res) => {
      const job = await jsonBody(req, 4000);
      const id = jobId(job?.url);
      if (!id || !String(job.company || '').trim() || !String(job.role || '').trim() || !DAY.test(job.date)) {
        return json(res, { error: 'Unreadable request' }, 400);
      }
      try {
        const row = await addJob(root, { url: `https://www.linkedin.com/jobs/view/${id}`, company: job.company, role: job.role, date: job.date, status: job.applied ? APPLIED_STATUS : NEW_STATUS, text: '' });
        return json(res, { id: row }, 201);
      } catch (e) {
        if (e instanceof Duplicate) return json(res, { error: e.message }, 409);
        throw e;
      }
    }),
  ];
}
