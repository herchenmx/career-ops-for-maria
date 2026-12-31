// When the app is opened and closed, to tune the hours the server is kept awake.
import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { body, json, route } from '../http.mjs';
import { usageStats } from '../usage.mjs';

// The id tells apart the laptop, the phone and separate windows.
const LINE = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z,(open|close),[a-z0-9]{1,12}$/;

export function usageRoutes({ root }) {
  return [
    route('GET', '/app/api/usage', (req, res) => json(res, usageStats(root))),
    // A device sends what it has collected, one "time,open|close,window" per line.
    route('POST', '/app/api/usage', async (req, res) => {
      const lines = (await body(req, 100_000)).split('\n');
      if (!lines.every((line) => LINE.test(line))) return json(res, { error: 'Unknown event' }, 400);
      const file = path.join(root, 'data', 'app-usage.csv');
      mkdirSync(path.dirname(file), { recursive: true });
      // A batch sent again (the answer was lost) is not counted twice.
      const known = new Set((existsSync(file) ? readFileSync(file, 'utf8') : '').split('\n'));
      const fresh = lines.filter((line) => !known.has(line));
      if (fresh.length) appendFileSync(file, `${fresh.join('\n')}\n`);
      return json(res, {});
    }),
  ];
}
