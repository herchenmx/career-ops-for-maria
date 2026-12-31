// When the app is opened and closed, to tune the hours the server is kept awake.
import { appendFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { body, json, route, send } from '../http.mjs';
import { usageStats } from '../usage.mjs';

export function usageRoutes({ root }) {
  return [
    route('GET', '/app/api/usage', (req, res) => json(res, usageStats(root))),
    route('POST', '/app/api/usage', async (req, res) => {
      // The id tells apart the laptop, the phone and separate windows.
      const [event, id, ...rest] = (await body(req, 20)).split(' ');
      if ((event !== 'open' && event !== 'close') || (id !== undefined && !/^[a-z0-9]{1,12}$/.test(id)) || rest.length) return json(res, { error: 'Unknown event' }, 400);
      mkdirSync(path.join(root, 'data'), { recursive: true });
      appendFileSync(path.join(root, 'data', 'app-usage.csv'), `${new Date().toISOString()},${event}${id ? `,${id}` : ''}\n`);
      return send(res, 204, 'text/plain', '');
    }),
  ];
}
