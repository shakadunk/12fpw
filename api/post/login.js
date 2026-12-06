// POST /api/post/login/  { password } → sets the /post/ session cookie.
import { passwordOk, sessionCookie } from '../_post-auth.js';

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ error: 'method' });
  if (!passwordOk((req.body || {}).password)) {
    await new Promise((r) => setTimeout(r, 800));   // slows down guessing
    return res.status(401).json({ error: 'password' });
  }
  res.setHeader('Set-Cookie', sessionCookie());
  return res.status(200).json({ ok: true });
}
