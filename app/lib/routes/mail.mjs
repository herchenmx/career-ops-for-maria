// The job emails and which job each belongs to.
import { json, jsonBody, route } from '../http.mjs';
import { findRow } from '../tracker.mjs';

export function mailRoutes({ root, mail }) {
  const answer = (res, extra) => json(res, { ...mail.list(), ready: mail.ready, ...extra });
  return [
    route('GET', '/app/api/mail', (req, res) => answer(res)),
    route('POST', '/app/api/mail/check', async (req, res) => { const added = await mail.check(); return answer(res, { added }); }),
    route('POST', '/app/api/mail/change', async (req, res) => {
      const sent = await jsonBody(req, 4000);
      const job = sent?.job === null || sent?.job === undefined ? null : String(sent.job);
      if (typeof sent?.id !== 'string' || (job !== null && !findRow(root, job))) return json(res, { error: 'Unreadable request' }, 400);
      if (!mail.change(sent.id, { job, hidden: sent.hidden === true })) return json(res, { error: 'Not found' }, 404);
      return answer(res);
    }),
  ];
}
