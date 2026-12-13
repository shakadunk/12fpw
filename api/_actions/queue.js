// GET /api/post/queue/ → { queue: [{ slug, year, week, subject, status, sendAt }], ready }
// The weeks not sent yet: drafts and scheduled ones. ready: false when the GitHub key isn't set up yet.
import { guard } from '../_post-common.js';
import { hasToken } from '../_github.js';
import { readQueue } from '../_issues.js';

// Who a send reaches, in words for the confirm box: the real list on 12fpw.com, only Shaka on a preview.
const audience = () => (process.env.VERCEL_ENV === 'production' ? 'everyone on the list' : 'only you (this is the preview, so it uses your test list)');

export default async function handler(req, res) {
  if (!guard(req, res, 'GET')) return;
  if (!hasToken()) return res.status(200).json({ queue: [], ready: false, sender: !!process.env.RESEND_API_KEY, audience: audience() });
  try {
    return res.status(200).json({ queue: await readQueue(), ready: true, sender: !!process.env.RESEND_API_KEY, list: !!process.env.RESEND_SEGMENT_ID, audience: audience() });
  } catch (e) {
    console.error('queue', e.message);
    return res.status(502).json({ error: 'github', detail: e.message });
  }
}
