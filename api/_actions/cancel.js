// POST /api/post/cancel/  { slug } → calls off a scheduled send. The Resend broadcast is deleted (which cancels
// its delivery) and the week goes back to being a draft, to edit, schedule again or send now.
import { resend } from '../_signup.js';
import { guard } from '../_post-common.js';
import { commit, hasToken } from '../_github.js';
import { readIssue, validSlug, readQueue, queueText, queueEntry, QUEUE } from '../_issues.js';

export default async function handler(req, res) {
  if (!guard(req, res, 'POST')) return;
  if (!hasToken()) return res.status(503).json({ error: 'no-github' });
  const slug = String((req.body || {}).slug || '');
  if (!validSlug(slug)) return res.status(400).json({ error: 'week' });
  let issue;
  try { issue = await readIssue(slug); } catch (e) { return res.status(502).json({ error: 'github', detail: e.message }); }
  if (!issue) return res.status(404).json({ error: 'week' });
  const m = issue.meta;
  if (m.status !== 'scheduled') return res.status(409).json({ error: m.status || 'archive', detail: 'This week is not scheduled.' });
  if (Date.parse(m.sendAt) <= Date.now()) return res.status(409).json({ error: 'sent', detail: 'Its send time has passed; it has gone out.' });

  if (m.broadcast) {
    const r = await resend(`/broadcasts/${m.broadcast}`, 'DELETE');
    if (!r.ok && r.status !== 404) {
      console.error('cancel failed', r.status, r.data && r.data.message);
      return res.status(502).json({ error: 'resend', detail: (r.data && r.data.message) || `Resend said ${r.status}. Nothing changed.` });
    }
  }
  const { sendAt, broadcast, ...rest } = m;
  const meta = { ...rest, status: 'draft' };
  try {
    await commit(`Unscheduled: Week ${m.week}, ${m.year}`, async () => {
      const q = (await readQueue()).filter((e) => e.slug !== slug);
      q.push(queueEntry(slug, meta));
      return [
        { path: `issues/${slug}/issue.json`, text: JSON.stringify(meta, null, 2) + '\n' },
        { path: QUEUE, text: queueText(q) },
      ];
    });
    return res.status(200).json({ ok: true, status: 'draft' });
  } catch (e) {
    console.error('cancel: record failed', e.message);
    return res.status(502).json({ error: 'record', detail: `The send is cancelled in Resend, but the site still lists it as scheduled (${e.message}).` });
  }
}
