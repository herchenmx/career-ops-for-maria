// Scanning job boards, its settings, and the devices to notify.
import { extractCellUrl } from '../../../tracker-parse.mjs';
import { FREQUENCIES, NEW_STATUS } from '../../public/shared.js';
import { json, jsonBody, route } from '../http.mjs';
import { PortalProblem, addCompany, readPortals, setEnabled, setKeywords } from '../portals.mjs';
import { readTracker } from '../tracker.mjs';

export function scanRoutes({ root, scanner, push, checkBoard }) {
  // Every change sends JSON; a problem with portals.yml is shown as it is.
  const change = (path, run) => route('POST', path, async (req, res) => {
    const sent = await jsonBody(req, 100_000) ?? {};
    if (typeof sent !== 'object') return json(res, { error: 'Unreadable request' }, 400);
    try {
      return await run(res, sent);
    } catch (e) {
      if (e instanceof PortalProblem) return json(res, { error: e.message }, 409);
      throw e;
    }
  });

  return [
    route('GET', '/app/api/scan', (req, res) => {
      let portals = { companies: [], keywords: { positive: [], negative: [] } };
      let problem = '';
      try { portals = readPortals(root); } catch (e) { problem = e instanceof PortalProblem ? e.message : 'portals.yml could not be read.'; }
      const matches = readTracker(root).rows.filter((r) => r.Status === NEW_STATUS)
        .map((r) => ({ id: r['#'], company: r.Company, role: r.Role, url: extractCellUrl(r.URL || '') }));
      return json(res, { ...scanner.state(), frequencies: Object.keys(FREQUENCIES).map(Number), pushKey: push.publicKey, ...portals, problem, matches });
    }),
    change('/app/api/push', (res, device) => (push.subscribe(device) ? json(res, {}) : json(res, { error: 'This device could not be registered.' }, 400))),
    change('/app/api/scan/run', (res) => { scanner.start(); return json(res, {}, 202); }),
    change('/app/api/scan/settings', (res, sent) => (scanner.set(sent) ? json(res, {}) : json(res, { error: 'Unknown setting' }, 400))),
    change('/app/api/scan/companies', async (res, sent) => { await addCompany(root, sent, checkBoard); return json(res, {}, 201); }),
    change('/app/api/scan/companies/toggle', (res, sent) => { setEnabled(root, String(sent.name), sent.enabled === true); return json(res, {}); }),
    change('/app/api/scan/keywords', (res, sent) => { setKeywords(root, sent); return json(res, {}); }),
  ];
}
