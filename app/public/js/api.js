// Talking to the server.
export class SignedOut extends Error {}

async function request(path, options) {
  const res = await fetch(path, options);
  if (res.status === 401) { location.href = '/app/login.html'; throw new SignedOut('Signed out'); }
  const answer = await res.json().catch(() => null);
  if (!res.ok) throw new Error(answer?.error || 'That did not work. Try again.');
  if (answer === null) throw new Error('The server’s answer could not be read. Try again.');
  return answer;
}

export const get = (path) => request(path);
export const post = (path, content) => request(path, { method: 'POST', body: content });

export const jobPath = (id, rest) => `/app/api/jobs/${encodeURIComponent(id)}/${rest}`;
