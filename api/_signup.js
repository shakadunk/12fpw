// Shared by /api/subscribe and /api/confirm: the confirm-link token and the Resend calls.
// Files starting with _ in api/ are not routes.
import crypto from 'node:crypto';

export const FROM = '12 Frames Per Week <shaka@12fpw.com>';
export const REPLY_TO = 'shakadendy+12fpw@gmail.com';
const RESEND = process.env.RESEND_API || 'https://api.resend.com';   // RESEND_API: only the local test stand-in sets it
const WEEK = 7 * 24 * 3600;

export const validEmail = (e) => typeof e === 'string' && e.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);

// The signing secret is derived from the Resend key, so there's nothing extra to store.
const secret = () => crypto.createHash('sha256').update('12fpw-confirm|' + (process.env.CONFIRM_SECRET || process.env.RESEND_API_KEY || '')).digest();
const b64 = (buf) => Buffer.from(buf).toString('base64url');

export function makeToken(email, now = Math.floor(Date.now() / 1000)) {
  const payload = b64(JSON.stringify({ e: email, x: now + WEEK }));
  const sig = b64(crypto.createHmac('sha256', secret()).update(payload).digest());
  return `${payload}.${sig}`;
}

// → { email } | { expired: true } | null (forged or garbled)
export function readToken(token, now = Math.floor(Date.now() / 1000)) {
  const [payload, sig] = String(token || '').split('.');
  if (!payload || !sig) return null;
  const want = crypto.createHmac('sha256', secret()).update(payload).digest();
  const got = Buffer.from(sig, 'base64url');
  if (got.length !== want.length || !crypto.timingSafeEqual(got, want)) return null;
  let data;
  try { data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')); } catch { return null; }
  if (!validEmail(data.e)) return null;
  return data.x < now ? { expired: true } : { email: data.e };
}

export async function resend(path, method, body) {
  const r = await fetch(RESEND + path, {
    method,
    headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  let data = null;
  try { data = await r.json(); } catch {}
  return { ok: r.ok, status: r.status, data };
}

export const siteOrigin = (req) => `https://${req.headers['x-forwarded-host'] || req.headers.host}`;

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// Colourless on purpose (follows each reader's light/dark mail setting), like the newsletter.
export function confirmEmail(link) {
  const html = `<!doctype html><html><body style="margin:0;padding:24px;font-family:-apple-system,BlinkMacSystemFont,'Helvetica Neue',Helvetica,Arial,sans-serif;font-size:15px;line-height:1.5">
<p style="margin:0 0 20px;letter-spacing:.08em;text-transform:uppercase;font-size:12px">12 Frames Per Week</p>
<p style="margin:0 0 20px">Confirm your email and you're on the list: twelve images and a few thoughts in your inbox every week.</p>
<p style="margin:0 0 28px"><a href="${esc(link)}">Confirm my subscription</a></p>
<p style="margin:0;opacity:.6;font-size:13px">If you didn't ask to join, ignore this email and nothing happens. The link works for 7 days.</p>
</body></html>`;
  const text = `12 FRAMES PER WEEK

Confirm your email and you're on the list: twelve images and a few thoughts in your inbox every week.

Confirm my subscription:
${link}

If you didn't ask to join, ignore this email and nothing happens. The link works for 7 days.
`;
  return { subject: 'Confirm your subscription to 12 Frames Per Week', html, text };
}
