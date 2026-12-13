// GET /api/confirm/?t=…  — step 2: the reader clicked the link in their confirm email.
// Adds them to the Resend list (or re-subscribes them), then sends them home with a note.
import { readToken, resend } from './_signup.js';

export default async function handler(req, res) {
  const back = (state) => { res.setHeader('Cache-Control', 'no-store'); res.redirect(303, `/?joined=${state}`); };
  const t = readToken(req.query && req.query.t);
  if (!t) return back('invalid');
  if (t.expired) return back('expired');

  let r = await resend('/contacts', 'POST', { email: t.email, unsubscribed: false });
  if (!r.ok) r = await resend(`/contacts/${encodeURIComponent(t.email)}`, 'PATCH', { unsubscribed: false });   // already on file
  if (!r.ok) {
    console.error('confirm: contact failed', r.status, r.data && r.data.message);
    return back('error');
  }
  // The newsletter goes to the "Subscribers" segment (RESEND_SUBSCRIBERS_ID), so every new reader joins it
  const seg = process.env.RESEND_SUBSCRIBERS_ID;
  if (seg) {
    const s = await resend(`/contacts/${encodeURIComponent(t.email)}/segments/${seg}`, 'POST');
    if (!s.ok) console.error('confirm: add to Subscribers failed', s.status, s.data && s.data.message);
  }
  return back('1');
}
