// Sign-in that lasts for months: a cookie holding its expiry time, signed with
// the app password. Nothing is stored on the server, so it survives restarts.
// Changing APP_PASSWORD signs every device out.
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';

export const COOKIE = 'app_session';
export const MAX_AGE = 180 * 24 * 60 * 60; // seconds

const digest = (s) => createHash('sha256').update(s).digest();
const same = (a, b) => timingSafeEqual(digest(a), digest(b));
const sign = (password, expiry) => createHmac('sha256', password).update(`app:${expiry}`).digest('hex');

export const passwordMatches = (password, given) => same(password, String(given));

export function issueToken(password, now = Date.now()) {
  const expiry = Math.floor(now / 1000) + MAX_AGE;
  return `${expiry}.${sign(password, expiry)}`;
}

export function signedIn(password, cookieHeader, now = Date.now()) {
  const match = String(cookieHeader || '').match(new RegExp(`(?:^|;\\s*)${COOKIE}=(\\d+)\\.([0-9a-f]+)`));
  if (!match) return false;
  const [, expiry, mac] = match;
  return Number(expiry) > now / 1000 && same(mac, sign(password, expiry));
}
