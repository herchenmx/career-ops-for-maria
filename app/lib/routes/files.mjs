// Editing the CV and profile files.
import { cvDocument } from '../cv-markdown.mjs';
import { ON_SCREEN_CSS } from '../documents.mjs';
import { FILES, FileProblem, readUserFile, saveUserFile } from '../files.mjs';
import { json, jsonBody, route, send } from '../http.mjs';
import { PREVIEW_CSP } from './documents.mjs';

export function fileRoutes({ root }) {
  const path = new RegExp(`^/app/api/files/(${Object.keys(FILES).join('|')})$`);
  return [
    route('GET', '/app/api/files/cv/preview', (req, res) => {
      const page = cvDocument(readUserFile(root, 'cv').text, 'CV', { fontBase: '/app/fonts', extraCss: ON_SCREEN_CSS });
      return send(res, 200, 'text/html', page, { 'Content-Security-Policy': PREVIEW_CSP });
    }),
    route('GET', path, (req, res, [, key]) => json(res, readUserFile(root, key))),
    route('POST', path, async (req, res, [, key]) => {
      const sent = await jsonBody(req, 200_000);
      if (!sent) return json(res, { error: 'Unreadable request' }, 400);
      try {
        return json(res, saveUserFile(root, key, sent.text, sent.version));
      } catch (e) {
        if (e instanceof FileProblem) return json(res, { error: e.message }, 409);
        throw e;
      }
    }),
  ];
}
