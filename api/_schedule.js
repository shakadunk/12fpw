// Sending a week to the list: the one step that reaches subscribers. Used by the /post/ page (Send now,
// Schedule) and by the Approve button in the proof email (api/approve.js).
// Makes a Resend broadcast of the week to RESEND_SEGMENT_ID, sent now or at `at`, then records it on the week
// (status scheduled or sent) in one commit. A scheduled week appears on the site once its time has passed.
import { resend, FROM, REPLY_TO } from './_signup.js';
import { etDate } from './_post-common.js';
import { commit, hasToken } from './_github.js';
import { readIssue, issueEmail, validSlug, readQueue, queueText, queueEntry, QUEUE } from './_issues.js';

const DAY = 864e5;

// → { code, body } — body is what the caller answers with
export async function sendWeek({ slug, at, origin, rev }) {
  if (!hasToken()) return { code: 503, body: { error: 'no-github' } };
  if (!process.env.RESEND_API_KEY) return { code: 503, body: { error: 'no-sender' } };
  const segment = process.env.RESEND_SEGMENT_ID;
  if (!segment) return { code: 503, body: { error: 'no-list', detail: 'RESEND_SEGMENT_ID is not set.' } };
  if (!validSlug(slug)) return { code: 400, body: { error: 'week' } };

  let when = null;
  if (at) {
    const t = Date.parse(at);
    if (!Number.isFinite(t)) return { code: 400, body: { error: 'time' } };
    if (t < Date.now() + 2 * 60e3) return { code: 400, body: { error: 'time', detail: 'That time has passed (or is only minutes away). Pick a new time on 12fpw.com/post/, or Send now.' } };
    if (t > Date.now() + 30 * DAY) return { code: 400, body: { error: 'time', detail: 'Pick a time within the next 30 days.' } };
    when = new Date(t).toISOString();
  }

  let issue;
  try { issue = await readIssue(slug); } catch (e) { return { code: 502, body: { error: 'github', detail: e.message } }; }
  if (!issue) return { code: 404, body: { error: 'week' } };
  if (issue.meta.status !== 'draft') return { code: 409, body: { error: issue.meta.status || 'archive', detail: issue.meta.status === 'scheduled' ? 'It is already scheduled.' : 'It has already gone out.' } };
  // An approve link belongs to one saved version: if the week was saved again since, its newer proof decides
  if (rev !== undefined && rev !== issue.meta.rev) return { code: 409, body: { error: 'stale', detail: 'This week was changed and saved again after this proof. Use the newest proof email.' } };

  const { subject, html, text } = issueEmail(issue, origin);
  const r = await resend('/broadcasts', 'POST', {
    segment_id: segment, from: FROM, reply_to: REPLY_TO, subject, html, text,
    name: `Week ${issue.meta.week} ${issue.meta.year}`, send: true, ...(when ? { scheduled_at: when } : {}),
  });
  if (!r.ok || !r.data || !r.data.id) {
    console.error('broadcast failed', r.status, r.data && r.data.message);
    return { code: 502, body: { error: 'send', detail: r.data && r.data.message } };
  }
  const id = r.data.id;
  const sendAt = when || new Date().toISOString();
  const meta = { ...issue.meta, status: when ? 'scheduled' : 'sent', sendAt, broadcast: id, date: etDate(new Date(sendAt)) };
  try {
    const sha = await commit(`${when ? 'Scheduled' : 'Sent'}: Week ${meta.week}, ${meta.year}`, async () => {
      const q = (await readQueue()).filter((e) => e.slug !== slug);
      if (when) q.push(queueEntry(slug, meta));
      return [
        { path: `issues/${slug}/issue.json`, text: JSON.stringify(meta, null, 2) + '\n' },
        { path: QUEUE, text: queueText(q) },
      ];
    });
    return { code: 200, body: { ok: true, status: meta.status, sendAt, broadcast: id, sha, week: meta.week, year: meta.year } };
  } catch (e) {
    console.error('send: record failed', e.message);
    // Don't leave a scheduled email behind that the site knows nothing about
    if (when) { await resend(`/broadcasts/${id}`, 'DELETE'); return { code: 502, body: { error: 'github', detail: `Nothing was scheduled. ${e.message}` } }; }
    return { code: 502, body: { error: 'record', detail: `The email went out, but the site wasn't updated (${e.message}). Tell Claude.` } };
  }
}
