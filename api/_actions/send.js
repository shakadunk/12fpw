// POST /api/post/send/  { slug, at }   at: an ISO time to schedule for, or null/absent to send now.
// The one step that reaches subscribers. Makes a Resend broadcast of the week to the list (RESEND_SEGMENT_ID),
// sent now or at that time, then records it on the week (status scheduled or sent) in one commit.
// A scheduled week appears on the site once its time has passed (the next rebuild; /api/release/ makes one).
import { resend, FROM, REPLY_TO } from '../_signup.js';
import { guard, photoOrigin, etDate } from '../_post-common.js';
import { commit, hasToken } from '../_github.js';
import { readIssue, issueEmail, validSlug, readQueue, queueText, queueEntry, QUEUE } from '../_issues.js';

const DAY = 864e5;

export default async function handler(req, res) {
  if (!guard(req, res, 'POST')) return;
  if (!hasToken()) return res.status(503).json({ error: 'no-github' });
  if (!process.env.RESEND_API_KEY) return res.status(503).json({ error: 'no-sender' });
  const segment = process.env.RESEND_SEGMENT_ID;
  if (!segment) return res.status(503).json({ error: 'no-list', detail: 'RESEND_SEGMENT_ID is not set.' });
  const b = req.body || {};
  const slug = String(b.slug || '');
  if (!validSlug(slug)) return res.status(400).json({ error: 'week' });

  let at = null;
  if (b.at) {
    const t = Date.parse(b.at);
    if (!Number.isFinite(t)) return res.status(400).json({ error: 'time' });
    if (t < Date.now() + 2 * 60e3) return res.status(400).json({ error: 'time', detail: 'Pick a time at least a few minutes from now, or Send now.' });
    if (t > Date.now() + 30 * DAY) return res.status(400).json({ error: 'time', detail: 'Pick a time within the next 30 days.' });
    at = new Date(t).toISOString();
  }

  let issue;
  try { issue = await readIssue(slug); } catch (e) { return res.status(502).json({ error: 'github', detail: e.message }); }
  if (!issue) return res.status(404).json({ error: 'week' });
  if (issue.meta.status !== 'draft') return res.status(409).json({ error: issue.meta.status || 'archive', detail: issue.meta.status === 'scheduled' ? 'Already scheduled.' : 'Already sent.' });

  const { subject, html, text } = issueEmail(issue, photoOrigin(req));
  const r = await resend('/broadcasts', 'POST', {
    segment_id: segment, from: FROM, reply_to: REPLY_TO, subject, html, text,
    name: `Week ${issue.meta.week} ${issue.meta.year}`, send: true, ...(at ? { scheduled_at: at } : {}),
  });
  if (!r.ok || !r.data || !r.data.id) {
    console.error('broadcast failed', r.status, r.data && r.data.message);
    return res.status(502).json({ error: 'send', detail: r.data && r.data.message });
  }
  const id = r.data.id;
  const sendAt = at || new Date().toISOString();
  const meta = { ...issue.meta, status: at ? 'scheduled' : 'sent', sendAt, broadcast: id, date: etDate(new Date(sendAt)) };
  try {
    const sha = await commit(`${at ? 'Scheduled' : 'Sent'}: Week ${meta.week}, ${meta.year}`, async () => {
      const q = (await readQueue()).filter((e) => e.slug !== slug);
      if (at) q.push(queueEntry(slug, meta));
      return [
        { path: `issues/${slug}/issue.json`, text: JSON.stringify(meta, null, 2) + '\n' },
        { path: QUEUE, text: queueText(q) },
      ];
    });
    return res.status(200).json({ ok: true, status: meta.status, sendAt, broadcast: id, sha });
  } catch (e) {
    console.error('send: record failed', e.message);
    // Don't leave a scheduled email behind that the site knows nothing about
    if (at) { await resend(`/broadcasts/${id}`, 'DELETE'); return res.status(502).json({ error: 'github', detail: `Nothing was scheduled. ${e.message}` }); }
    return res.status(502).json({ error: 'record', detail: `The email went out, but the site wasn't updated (${e.message}). Tell Claude.` });
  }
}
