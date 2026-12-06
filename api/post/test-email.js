// POST /api/post/test-email/  { week: "2024-9" } → sends that archive week, laid out as the newsletter,
// to Shaka's own address only. Nothing here can reach subscribers. Behind the /post/ password.
import { resend, FROM, REPLY_TO, siteOrigin } from '../_signup.js';
import { validSession, sessionFrom } from '../_post-auth.js';
import { renderIssue } from '../_newsletter.js';

export const TEST_TO = 'shakadendy@gmail.com';

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (!validSession(sessionFrom(req.headers.cookie))) return res.status(401).json({ error: 'locked' });
  if (req.method !== 'POST') return res.status(405).json({ error: 'method' });
  if (!process.env.RESEND_API_KEY) return res.status(503).json({ error: 'no-sender' });

  // The archive's own data, as the home page carries it
  const page = await fetch(siteOrigin(req) + '/').then((r) => r.text()).catch(() => '');
  const m = page.match(/<script type="application\/json" id="weeks">([\s\S]*?)<\/script>/);
  if (!m) return res.status(502).json({ error: 'archive' });
  const weeks = JSON.parse(m[1]);
  const key = String((req.body || {}).week || Object.keys(weeks)[0]);
  const w = weeks[key];
  if (!w) return res.status(404).json({ error: 'week' });
  const [year, week] = key.split('-');

  const { subject, html, text } = renderIssue(
    { year, week, text: w.t, images: w.i.map((im) => ({ src: im.s || im.u })) },
    { unsubscribe: 'https://12fpw.com/?ref=email#test-unsubscribe', address: '[Postal address goes here]' },
  );
  const r = await resend('/emails', 'POST', { from: FROM, to: [TEST_TO], reply_to: REPLY_TO, subject: `[Test] ${subject}`, html, text });
  if (!r.ok) {
    console.error('test email failed', r.status, r.data && r.data.message);
    return res.status(502).json({ error: 'send', detail: r.data && r.data.message });
  }
  return res.status(200).json({ ok: true, to: TEST_TO, week: key, id: r.data && r.data.id });
}
