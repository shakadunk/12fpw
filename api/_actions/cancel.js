// POST /api/post/cancel/  { slug } → calls off a scheduled send; the week goes back to being a draft, to edit,
// schedule again or send now. The work is in api/_schedule.js (shared with the proof email's page).
import { guard } from '../_post-common.js';
import { cancelWeek } from '../_schedule.js';

export default async function handler(req, res) {
  if (!guard(req, res, 'POST')) return;
  const { code, body } = await cancelWeek({ slug: String((req.body || {}).slug || '') });
  return res.status(code).json(body);
}
