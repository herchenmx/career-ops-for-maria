// Reading requests and writing responses.

export function send(res, status, type, content, extra = {}) {
  res.writeHead(status, {
    'Content-Type': type.startsWith('image/') ? type : `${type}; charset=utf-8`,
    'Cache-Control': 'no-store',
    'Content-Security-Policy': "default-src 'self'; frame-ancestors 'none'",
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    ...extra,
  });
  res.end(content);
}

export const json = (res, value, status = 200) => send(res, status, 'application/json', JSON.stringify(value));

export const redirect = (res, to, extra = {}) => { res.writeHead(303, { Location: to, ...extra }); res.end(); };

export const body = (req, limit = 10_000) => new Promise((resolve, reject) => {
  let data = '';
  req.on('data', (c) => { data += c; if (data.length > limit) { reject(new Error('too large')); req.destroy(); } });
  req.on('end', () => resolve(data));
  req.on('error', reject);
});

/** The request's JSON; null if it cannot be read. */
export async function jsonBody(req, limit) {
  const text = await body(req, limit);
  try { return JSON.parse(text || 'null'); } catch { return null; }
}

/** One route: a method, an exact path or a pattern, and what to do. */
export const route = (method, path, run) => ({ method, path, run });
