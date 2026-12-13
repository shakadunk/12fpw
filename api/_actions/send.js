// POST /api/post/send/  { slug, at }   at: an ISO time to schedule for, or null/absent to send now.
// The page's own Schedule / Send now. The work is in api/_schedule.js (shared with the proof email's Approve).
import { guard, photoOrigin } from '../_post-common.js';
import { sendWeek } from '../_schedule.js';

export default async function handler(req, res) {
  if (!guard(req, res, 'POST')) return;
  const b = req.body || {};
  const { code, body } = await sendWeek({ slug: String(b.slug || ''), at: b.at || null, origin: photoOrigin(req) });
  return res.status(code).json(body);
}
