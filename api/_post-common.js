// Small pieces shared by the /post/ functions.
import { validSession, sessionFrom } from './_post-auth.js';
import { SITE } from './_newsletter.js';
import { siteOrigin } from './_signup.js';

export const signedIn = (req) => validSession(sessionFrom(req.headers.cookie));

// Where a week's photos are served for emails: 12fpw.com in production; on a preview deployment, that
// preview's own address (its photos aren't on 12fpw.com).
export const photoOrigin = (req) => (process.env.VERCEL_ENV === 'production' ? SITE : siteOrigin(req));

// The day (YYYY-MM-DD) a moment falls on in Boston.
export const etDate = (d = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(d);

export function guard(req, res, method) {
  res.setHeader('Cache-Control', 'no-store');
  if (!signedIn(req)) { res.status(401).json({ error: 'locked' }); return false; }
  if (req.method !== method) { res.status(405).json({ error: 'method' }); return false; }
  return true;
}
