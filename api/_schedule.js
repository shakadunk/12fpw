// Sending a week to the list: the one step that reaches subscribers. Used by the /post/ page (Send now,
// Schedule) and by the Approve button in the proof email (api/approve.js).
// One week goes out once, however many times the button is pressed:
//   1. make the Resend broadcast as a draft (reaches nobody)
//   2. claim the week: one commit that turns it from draft to scheduled/sent. It only lands if the week is still
//      a draft at that very commit, so of two presses at once, one wins and the other throws its draft away
//   3. only the winner tells Resend to send (now or at `at`)
// (Dec 28, 2026: it used to send first and record after; two presses 3 seconds apart sent the test twice.)
// A scheduled week appears on the site once its time has passed.
import { resend, FROM, REPLY_TO } from './_signup.js';
import { etDate } from './_post-common.js';
import { commit, hasToken } from './_github.js';
import { readIssue, issueEmail, validSlug, readQueue, queueText, queueEntry, QUEUE } from './_issues.js';

const DAY = 864e5;
const NOT_DRAFT = { scheduled: 'It is already scheduled.' };

// Resend, but a dropped connection is an answer too ({ ok: false }) instead of an exception
const call = (...a) => resend(...a).catch((e) => ({ ok: false, status: 0, data: { message: e.message } }));

// The two files that hold a week's state, with the week set to `meta`
async function record(slug, meta, head, listed) {
  const q = (await readQueue(head)).filter((e) => e.slug !== slug);
  if (listed) q.push(queueEntry(slug, meta));
  return [
    { path: `issues/${slug}/issue.json`, text: JSON.stringify(meta, null, 2) + '\n' },
    { path: QUEUE, text: queueText(q) },
  ];
}

// → { code, body } — body is what the caller answers with
export async function sendWeek({ slug, at, origin, rev, auto = false }) {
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
  const refuse = (m) => {
    if (m.status !== 'draft') return { code: 409, body: { error: m.status || 'archive', detail: NOT_DRAFT[m.status] || 'It has already gone out.' } };
    // An approve link belongs to one saved version: if the week was saved again since, its newer proof decides
    if (rev !== undefined && rev !== m.rev) return { code: 409, body: { error: 'stale', detail: 'This week was changed and saved again after this proof. Use the newest proof email.' } };
    // Opening the proof's link schedules by itself, but not again after a cancel (a reloaded tab would undo it)
    if (auto && m.cancelled && m.cancelled === m.rev) return { code: 409, body: { error: 'cancelled', detail: 'This send was cancelled.' } };
    return null;
  };
  const no = refuse(issue.meta);
  if (no) return no;

  // 1. the draft broadcast
  const { subject, html, text } = issueEmail(issue, origin);
  const r = await call('/broadcasts', 'POST', {
    segment_id: segment, from: FROM, reply_to: REPLY_TO, subject, html, text, name: `Week ${issue.meta.week} ${issue.meta.year}`,
  });
  if (!r.ok || !r.data || !r.data.id) {
    console.error('broadcast failed', r.status, r.data && r.data.message);
    return { code: 502, body: { error: 'send', detail: `Nothing was sent. ${(r.data && r.data.message) || ''}`.trim() } };
  }
  const id = r.data.id;

  // 2. the claim
  const sendAt = when || new Date().toISOString();
  const { cancelled, ...was } = issue.meta;
  const meta = { ...was, status: when ? 'scheduled' : 'sent', sendAt, broadcast: id, date: etDate(new Date(sendAt)) };
  const name = `Week ${meta.week}, ${meta.year}`;
  let sha;
  try {
    sha = await commit(`${when ? 'Scheduled' : 'Sent'}: ${name}`, async (head) => {
      const now = await readIssue(slug, head);
      const taken = !now ? { code: 404, body: { error: 'week' } } : refuse(now.meta)
        || (now.meta.rev !== issue.meta.rev ? { code: 409, body: { error: 'stale', detail: 'This week was just saved again. Try once more.' } } : null);
      if (taken) throw Object.assign(new Error('taken'), { taken });
      return record(slug, meta, head, !!when);
    });
  } catch (e) {
    await call(`/broadcasts/${id}`, 'DELETE');
    if (e.taken) return e.taken;
    console.error('send: claim failed', e.message);
    return { code: 502, body: { error: 'github', detail: `Nothing was sent. ${e.message}` } };
  }

  // 3. the send
  const s = await call(`/broadcasts/${id}/send`, 'POST', when ? { scheduled_at: when } : {});
  if (!s.ok) {
    console.error('broadcast send failed', s.status, s.data && s.data.message);
    // Take it back. If Resend won't delete it, it may really be on its way: keep the record, so nobody sends twice
    const gone = await call(`/broadcasts/${id}`, 'DELETE');
    if (!gone.ok && gone.status !== 404) return { code: 502, body: { error: 'unsure', detail: 'Resend didn\u2019t confirm the send. Don\u2019t send it again yet: ask Claude to check.' } };
    try { await commit(`Not sent, back to draft: ${name}`, (head) => record(slug, issue.meta, head, true)); } catch (e) {
      console.error('send: undo failed', e.message);
      return { code: 502, body: { error: 'record', detail: 'Nothing was sent, but the site lists it as if it was. Tell Claude.' } };
    }
    return { code: 502, body: { error: 'send', detail: `Nothing was sent. ${(s.data && s.data.message) || ''}`.trim() } };
  }
  return { code: 200, body: { ok: true, status: meta.status, sendAt, broadcast: id, sha, week: meta.week, year: meta.year } };
}

// Calls off a scheduled week: deletes the broadcast (which cancels its delivery), and the week is a draft again.
// Used by /post/ and by the Cancel button on the page the proof email opens (rev: that proof's version).
export async function cancelWeek({ slug, rev }) {
  if (!hasToken()) return { code: 503, body: { error: 'no-github' } };
  if (!validSlug(slug)) return { code: 400, body: { error: 'week' } };
  let issue;
  try { issue = await readIssue(slug); } catch (e) { return { code: 502, body: { error: 'github', detail: e.message } }; }
  if (!issue) return { code: 404, body: { error: 'week' } };
  const m = issue.meta;
  if (m.status !== 'scheduled') return { code: 409, body: { error: m.status || 'archive', detail: 'This week is not scheduled.' } };
  if (rev !== undefined && rev !== m.rev) return { code: 409, body: { error: 'stale', detail: 'This week was changed and saved again after this proof.' } };
  if (Date.parse(m.sendAt) <= Date.now()) return { code: 409, body: { error: 'sent', detail: 'Its send time has passed; it has gone out.' } };
  if (m.broadcast) {
    const r = await call(`/broadcasts/${m.broadcast}`, 'DELETE');
    if (!r.ok && r.status !== 404) {
      console.error('cancel failed', r.status, r.data && r.data.message);
      return { code: 502, body: { error: 'resend', detail: (r.data && r.data.message) || `Resend said ${r.status}. Nothing changed.` } };
    }
  }
  const { sendAt, broadcast, ...rest } = m;
  try {
    await commit(`Unscheduled: Week ${m.week}, ${m.year}`, (head) => record(slug, { ...rest, status: 'draft', cancelled: m.rev }, head, true));
    return { code: 200, body: { ok: true, status: 'draft' } };
  } catch (e) {
    console.error('cancel: record failed', e.message);
    return { code: 502, body: { error: 'record', detail: `The send is cancelled in Resend, but the site still lists it as scheduled (${e.message}).` } };
  }
}
