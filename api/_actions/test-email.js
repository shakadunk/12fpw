// POST /api/post/test-email/  { slug: "2027-w01" } → sends that week to Shaka's own address only. A draft goes
// as a PROOF (api/_proof.js): a header with its planned send time and an Approve and schedule button. { week: "2024-9" } still sends an archive week the same way.
// Nothing here can reach subscribers: the address is fixed below. Behind the /post/ password.
import { resend, FROM, REPLY_TO, siteOrigin } from '../_signup.js';
import { guard, photoOrigin } from '../_post-common.js';
import { renderIssue } from '../_newsletter.js';
import { readIssue, issueEmail, validSlug } from '../_issues.js';
import { proofEmail } from '../_proof.js';

export const TEST_TO = 'shakadendy@gmail.com';
const TEST_UNSUB = 'https://12fpw.com/?ref=email#test-unsubscribe';

export default async function handler(req, res) {
  if (!guard(req, res, 'POST')) return;
  if (!process.env.RESEND_API_KEY) return res.status(503).json({ error: 'no-sender' });
  const b = req.body || {};

  let mail, label;
  if (b.slug) {
    if (!validSlug(String(b.slug))) return res.status(400).json({ error: 'week' });
    let issue;
    try { issue = await readIssue(b.slug); } catch (e) { return res.status(502).json({ error: 'github', detail: e.message }); }
    if (!issue) return res.status(404).json({ error: 'week' });
    mail = issue.meta.status === 'draft' ? { ...proofEmail(b.slug, issue, photoOrigin(req), siteOrigin(req)), proof: true } : issueEmail(issue, photoOrigin(req));
    label = b.slug;
  } else {
    // An archive week, from the home page's own data
    const page = await fetch(siteOrigin(req) + '/').then((r) => r.text()).catch(() => '');
    const m = page.match(/<script type="application\/json" id="weeks">([\s\S]*?)<\/script>/);
    if (!m) return res.status(502).json({ error: 'archive' });
    const weeks = JSON.parse(m[1]);
    const key = String(b.week || Object.keys(weeks)[0]);
    const w = weeks[key];
    if (!w) return res.status(404).json({ error: 'week' });
    const [year, week] = key.split('-');
    mail = renderIssue({ year, week, text: w.t, images: w.i.map((im) => ({ src: im.s || im.u })) });
    label = key;
  }
  const html = mail.html.replace(/\{\{\{RESEND_UNSUBSCRIBE_URL\}\}\}/g, TEST_UNSUB);
  const text = mail.text.replace(/\{\{\{RESEND_UNSUBSCRIBE_URL\}\}\}/g, TEST_UNSUB);
  const r = await resend('/emails', 'POST', { from: FROM, to: [TEST_TO], reply_to: REPLY_TO, subject: mail.proof ? mail.subject : `[Test] ${mail.subject}`, html, text });
  if (!r.ok) {
    console.error('test email failed', r.status, r.data && r.data.message);
    return res.status(502).json({ error: 'send', detail: r.data && r.data.message });
  }
  return res.status(200).json({ ok: true, to: TEST_TO, week: label, id: r.data && r.data.id, proof: !!mail.proof, approve: !!mail.link });
}
