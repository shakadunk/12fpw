// The /post/ password: checked once at /api/post/login, then a signed cookie (30 days) lets you in.
// The password lives only in Vercel (POST_PASSWORD), never in this public repo. Changing it signs everyone out.
import crypto from 'node:crypto';

export const COOKIE = 'fpw_post';
export const MAX_AGE = 30 * 24 * 3600;

const secret = () => crypto.createHash('sha256')
  .update('12fpw-post|' + (process.env.POST_PASSWORD || '') + '|' + (process.env.RESEND_API_KEY || '')).digest();
const sign = (x) => crypto.createHmac('sha256', secret()).update('post|' + x).digest();

export function makeSession(now = Math.floor(Date.now() / 1000)) {
  const x = String(now + MAX_AGE);
  return `${x}.${sign(x).toString('base64url')}`;
}

export function validSession(value, now = Math.floor(Date.now() / 1000)) {
  if (!process.env.POST_PASSWORD) return false;   // no password set: locked, not open
  const [x, sig] = String(value || '').split('.');
  if (!/^\d+$/.test(x || '') || !sig) return false;
  const want = sign(x), got = Buffer.from(sig, 'base64url');
  if (got.length !== want.length || !crypto.timingSafeEqual(got, want)) return false;
  return +x > now;
}

export function sessionFrom(cookieHeader) {
  const m = String(cookieHeader || '').match(new RegExp(`(?:^|;\\s*)${COOKIE}=([^;]+)`));
  return m ? decodeURIComponent(m[1]) : '';
}

export function passwordOk(given) {
  const want = process.env.POST_PASSWORD || '';
  if (!want) return false;
  const h = (s) => crypto.createHash('sha256').update(String(s)).digest();
  return crypto.timingSafeEqual(h(given || ''), h(want));
}

export const sessionCookie = () => `${COOKIE}=${makeSession()}; Path=/; Max-Age=${MAX_AGE}; HttpOnly; Secure; SameSite=Strict`;
