// The CV and cover letter written for a job.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { documentHtml, makePdf, pdfPath, readDocument, saveDraft, startWriting } from '../documents.mjs';
import { EvaluationError } from '../claude.mjs';
import { body, json, jsonBody, route, send } from '../http.mjs';

/** A preview may load our fonts and its own styles, and run nothing. */
export const PREVIEW_CSP = "default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src 'self'; frame-ancestors 'self'";

export function documentRoutes({ root, write }) {
  const one = (method, action, run) => route(method, new RegExp(`^/app/api/jobs/(\\d+)/(cv|letter)${action && `/${action}`}$`),
    async (req, res, [, id, kind]) => {
      try {
        return await run(req, res, id, kind);
      } catch (e) {
        if (e instanceof EvaluationError) return json(res, { error: e.message }, 409);
        throw e;
      }
    });

  return [
    one('GET', '', (req, res, id, kind) => json(res, readDocument(root, id, kind))),
    one('GET', 'preview', async (req, res, id, kind) => send(res, 200, 'text/html', await documentHtml(root, id, kind, { preview: true }), { 'Content-Security-Policy': PREVIEW_CSP })),
    one('GET', 'pdf', (req, res, id, kind) => {
      const file = pdfPath(root, id, kind);
      return file
        ? send(res, 200, 'application/pdf', readFileSync(file), { 'Content-Type': 'application/pdf', 'Content-Disposition': `inline; filename="${path.basename(file)}"` })
        : json(res, { error: 'Not found' }, 404);
    }),
    one('POST', 'write', async (req, res, id, kind) => {
      const language = await body(req, 10);
      readDocument(root, id, kind); // the job must exist
      startWriting(root, id, kind, language, write);
      return json(res, {}, 202);
    }),
    one('POST', 'draft', async (req, res, id, kind) => {
      const sent = await jsonBody(req, 200_000);
      if (!sent) return json(res, { error: 'Unreadable request' }, 400);
      saveDraft(root, id, kind, sent);
      return json(res, {});
    }),
    one('POST', 'pdf', async (req, res, id, kind) => json(res, { warnings: await makePdf(root, id, kind) })),
  ];
}
