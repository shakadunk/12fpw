// POST /api/post/upload/?name=2027-w01/01-m.jpg   body: the photo's bytes (one copy of one photo)
// Stores the bytes in the repository and answers { sha }. Nothing is placed in a folder until /api/post/save/.
// The page makes the copies (desktop, phone, two grid sizes) in the browser, so each request stays small.
import { validSession, sessionFrom } from '../_post-auth.js';
import { putBlob, hasToken } from '../_github.js';

export const config = { api: { bodyParser: false } };
const MAX = 4.4 * 1024 * 1024;   // Vercel's request limit is 4.5 MB
export const NAME = /^\d{4}-w\d{2}\/\d{2}(-m|-g|-g2)?\.(jpg|gif)$/;

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (!validSession(sessionFrom(req.headers.cookie))) return res.status(401).json({ error: 'locked' });
  if (req.method !== 'POST') return res.status(405).json({ error: 'method' });
  if (!hasToken()) return res.status(503).json({ error: 'no-github' });
  const name = String((req.query || {}).name || '');
  if (!NAME.test(name)) return res.status(400).json({ error: 'name' });

  const parts = [];
  let size = 0;
  for await (const c of req) {
    size += c.length;
    if (size > MAX) return res.status(413).json({ error: 'too-big' });
    parts.push(c);
  }
  const buf = Buffer.concat(parts);
  const jpeg = buf[0] === 0xff && buf[1] === 0xd8, gif = buf.slice(0, 3).toString() === 'GIF';
  if (!(name.endsWith('.jpg') ? jpeg : gif)) return res.status(400).json({ error: 'not-an-image' });
  try {
    return res.status(200).json({ sha: await putBlob(buf) });
  } catch (e) {
    console.error('upload', e.message);
    return res.status(502).json({ error: 'github', detail: e.message });
  }
}
