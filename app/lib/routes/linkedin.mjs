// Signing in to the user's own LinkedIn developer app to get a data portability token.
// The token is shown once, to be entered in Render; nothing here stores or logs it.
import { randomBytes } from 'node:crypto';
import { redirect, route, send } from '../http.mjs';

const AUTHORIZE = 'https://www.linkedin.com/oauth/v2/authorization';
const TOKEN = 'https://www.linkedin.com/oauth/v2/accessToken';
const SCOPE = 'r_dma_portability_self_serve';

const escape = (text) => String(text).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

const page = (res, html) => send(res, 200, 'text/html', `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>LinkedIn</title><link rel="stylesheet" href="/app/styles.css"></head>
<body class="plain"><h1>LinkedIn</h1>${html}<p><a href="/app/">Back to jobs</a></p></body></html>`);

export function linkedinRoutes({ linkedin: { clientId, clientSecret, baseUrl, request = fetch } }) {
  let expected = null; // the one sign-in under way
  const callback = (req) => `${baseUrl || `http://${req.headers.host}`}/app/linkedin/callback`;
  const failed = (res, why) => page(res, `<p class="problem">No token: ${escape(why)}</p><p><a href="/app/linkedin/connect">Try again</a></p>`);

  return [
    route('GET', '/app/linkedin/connect', (req, res) => {
      if (!clientId || !clientSecret) return failed(res, 'LINKEDIN_CLIENT_ID and LINKEDIN_CLIENT_SECRET must be set on the server.');
      expected = randomBytes(16).toString('hex');
      const query = new URLSearchParams({ response_type: 'code', client_id: clientId, redirect_uri: callback(req), scope: SCOPE, state: expected });
      return redirect(res, `${AUTHORIZE}?${query}`);
    }),
    route('GET', '/app/linkedin/callback', async (req, res) => {
      const query = new URL(req.url, 'http://app').searchParams;
      if (!expected || query.get('state') !== expected) return failed(res, 'this sign-in has expired.');
      expected = null; // good for one use
      if (query.get('error')) return failed(res, `LinkedIn said: ${query.get('error_description') || query.get('error')}`);
      let answer;
      let status;
      try {
        const response = await request(TOKEN, {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams({ grant_type: 'authorization_code', code: query.get('code') || '', redirect_uri: callback(req), client_id: clientId, client_secret: clientSecret }).toString(),
          signal: AbortSignal.timeout(20_000),
        });
        status = response.status;
        answer = await response.json();
      } catch {
        return failed(res, `LinkedIn did not answer properly${status ? ` (${status})` : ''}.`);
      }
      if (!answer.access_token) return failed(res, `LinkedIn said: ${answer.error_description || answer.error || status}`);
      const days = Math.floor((answer.expires_in || 0) / 86_400);
      return page(res, `<p>Copy this token into Render as <strong>LINKEDIN_KEY</strong>. It is shown only now${days ? ` and lasts ${days} days` : ''}.</p>
<p><textarea class="token" rows="8" readonly aria-label="Access token">${escape(answer.access_token)}</textarea></p>`);
    }),
  ];
}
