// The proof: the week's email as subscribers will get it, sent to Shaka only when he saves, with a header that
// says when it is set to go out and an APPROVE AND SCHEDULE button. The button is a signed link to
// /api/approve/, which shows a confirm page first (mail apps open links on their own to scan them; opening
// the link never schedules anything). The link is tied to one saved version of the week: saving again
// makes a new proof and the old button stops working. It also stops at the planned send time.
// Built so a guest poster's week can later send its proof to Shaka the same way.
import crypto from 'node:crypto';
import { issueEmail } from './_issues.js';

const secret = () => crypto.createHash('sha256')
  .update('12fpw-approve|' + (process.env.POST_PASSWORD || '') + '|' + (process.env.RESEND_API_KEY || '')).digest();
const b64 = (x) => Buffer.from(x).toString('base64url');

export function approveToken(slug, at, rev) {
  const payload = b64(JSON.stringify({ s: slug, a: at, r: rev }));
  return `${payload}.${b64(crypto.createHmac('sha256', secret()).update(payload).digest())}`;
}

// → { slug, at, rev } or null (forged, garbled, or no password set)
export function readApproveToken(token) {
  if (!process.env.POST_PASSWORD) return null;
  const [payload, sig] = String(token || '').split('.');
  if (!payload || !sig) return null;
  const want = crypto.createHmac('sha256', secret()).update(payload).digest(), got = Buffer.from(sig, 'base64url');
  if (got.length !== want.length || !crypto.timingSafeEqual(got, want)) return null;
  try {
    const d = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    return typeof d.s === 'string' && typeof d.a === 'string' ? { slug: d.s, at: d.a, rev: d.r } : null;
  } catch { return null; }
}

export const whenET = (iso) => new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', weekday: 'long', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit' }).format(new Date(iso));
const short = (iso) => new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }).format(new Date(iso));
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// slug: "2027-w01". issue: { meta, text } from readIssue. site: where /post/ and /api/approve/ are (12fpw.com, or a preview).
export function proofEmail(slug, issue, photoOrigin, site) {
  const mail = issueEmail(issue, photoOrigin);
  const at = issue.meta.plannedAt;
  const future = at && Date.parse(at) > Date.now() + 2 * 60e3;
  const link = future ? `${site}/api/approve/?t=${approveToken(slug, at, issue.meta.rev)}` : '';
  const line = !at ? 'No send time picked yet. Pick one on 12fpw.com/post/ and save again.'
    : future ? `Scheduled to go out ${whenET(at)} (Eastern)` : `The send time (${whenET(at)}) has passed. Pick a new one on 12fpw.com/post/ and save again.`;
  const header = `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td align="center" style="padding:24px 20px 26px;border-bottom:1px solid #8a8a8a;font-family:-apple-system,BlinkMacSystemFont,'Helvetica Neue',Helvetica,Arial,sans-serif">
<div style="font-size:11px;letter-spacing:.1em;text-transform:uppercase;opacity:.6">Proof · only you get this</div>
<div style="font-size:17px;line-height:1.4;margin:10px 0 ${link ? 18 : 4}px">${esc(line)}</div>
${link ? `<a href="${esc(link)}" style="display:inline-block;padding:13px 24px;background:#111111;color:#ffffff;border:1px solid #8a8a8a;text-decoration:none;font-size:12px;letter-spacing:.1em;text-transform:uppercase">Approve and schedule</a>
<div style="font-size:12px;line-height:1.5;opacity:.6;margin-top:14px">Not ready? Change it on 12fpw.com/post/ and save again. A new proof will come.</div>` : ''}
</td></tr></table>`;
  const html = mail.html.replace('<body style="margin:0;padding:0">', `<body style="margin:0;padding:0">\n${header}`);
  const text = `PROOF · ONLY YOU GET THIS\n${line}\n${link ? `Approve and schedule: ${link}\n` : ''}\n----------\n\n${mail.text}`;
  const subject = `[Proof] ${mail.subject}${future ? ` · goes out ${short(at)}` : ''}`;
  return { subject, html, text, link };
}
