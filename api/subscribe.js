// POST /api/subscribe/  { email, website }  — step 1 of joining the list: email a confirm link.
// Nobody is added until they click it (/api/confirm/). `website` is a hidden field only bots fill in.
import { validEmail, makeToken, resend, siteOrigin, confirmEmail, FROM, REPLY_TO } from './_signup.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'method' });
  const body = req.body || {};
  const email = String(body.email || '').trim().toLowerCase();
  if (!validEmail(email)) return res.status(400).json({ error: 'email' });
  if (body.website) return res.status(200).json({ ok: true });   // bot: say yes, send nothing

  if (!process.env.RESEND_API_KEY) {
    if (process.env.VERCEL_ENV === 'production') return res.status(503).json({ error: 'not-open-yet' });
    return res.status(200).json({ ok: true, preview: true });
  }

  const link = `${siteOrigin(req)}/api/confirm/?t=${encodeURIComponent(makeToken(email))}`;
  const { subject, html, text } = confirmEmail(link);
  const r = await resend('/emails', 'POST', { from: FROM, to: [email], reply_to: REPLY_TO, subject, html, text });
  if (!r.ok) {
    console.error('confirm email failed', r.status, r.data && r.data.message);
    return res.status(502).json({ error: 'send' });
  }
  return res.status(200).json({ ok: true });
}
