// POST /api/subscribe  { email }  — adds a reader to the list.
// Not connected to Resend yet: preview deployments answer as if it worked so the card can be tried;
// the live site says the list isn't open yet. The Resend step (confirm email, then add the contact) goes here.
export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'method' });
  const email = String((req.body && req.body.email) || '').trim().toLowerCase();
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return res.status(400).json({ error: 'email' });
  if (!process.env.RESEND_API_KEY) {
    if (process.env.VERCEL_ENV === 'production') return res.status(503).json({ error: 'not-open-yet' });
    return res.status(200).json({ ok: true, preview: true });
  }
  return res.status(501).json({ error: 'not-built' });
}
