// /api/approve/?t=…  — the APPROVE AND SCHEDULE button in a proof email (see api/_proof.js).
// GET shows what will happen and one button; only the POST from that button schedules. (Mail apps open links
// on their own to check them for safety, so opening the link must never send anything.)
// The signed link is the permission here: it names one week, one saved version of it, and one send time.
import { readApproveToken, whenET } from './_proof.js';
import { sendWeek } from './_schedule.js';
import { readIssue } from './_issues.js';
import { photoOrigin } from './_post-common.js';

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const who = () => (process.env.VERCEL_ENV === 'production' ? 'everyone on the list' : 'only you (this is the preview, so it uses your test list)');

function page(title, body) {
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${esc(title)} — 12 Frames Per Week</title><meta name="robots" content="noindex, nofollow"><meta name="color-scheme" content="dark light">
<link rel="icon" href="/favicon.svg" type="image/svg+xml"><link rel="stylesheet" href="/v5-final.css"><link rel="stylesheet" href="/post.css">
<script>(function(){var d=document.documentElement,t=null;try{t=localStorage.getItem('theme');}catch(e){}d.dataset.theme=t==='light'||t==='dark'?t:matchMedia('(prefers-color-scheme: light)').matches?'light':'dark';})();</script>
</head><body>
<header class="site-head"><a class="year-pick back" href="/">&larr; ARCHIVE</a><span class="site-name">12FPW</span><span></span></header>
<main class="compose approve-page">
${body}
</main></body></html>`;
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  const t = String(((req.method === 'POST' ? req.body : req.query) || {}).t || (req.query || {}).t || '');
  const tok = readApproveToken(t);
  const fail = (code, title, msg) => res.status(code).send(page(title, `<h2 class="issue-title">${esc(title)}</h2>\n<p class="note">${esc(msg)}</p>\n<p><a class="text-btn" href="/post/">Open 12fpw.com/post/</a></p>`));
  if (!tok) return fail(400, 'This link doesn’t work', 'It may be incomplete. Open the newest proof email, or schedule from 12fpw.com/post/.');

  let issue;
  try { issue = await readIssue(tok.slug); } catch (e) { return fail(502, 'Couldn’t load the week', 'Try again in a minute.'); }
  if (!issue) return fail(404, 'This week isn’t there anymore', 'It may have been deleted on 12fpw.com/post/.');
  const m = issue.meta;
  const name = m.subject || `Week ${m.week} ${m.year}`;
  if (m.status === 'scheduled') return fail(200, `${name} is already scheduled`, `It goes out ${whenET(m.sendAt)} (Eastern). Nothing else to do.`);
  if (m.status !== 'draft') return fail(200, `${name} has already gone out`, 'Nothing else to do.');
  if (m.rev !== tok.rev) return fail(409, 'This proof is out of date', 'The week was changed and saved again after this proof. Use the newest proof email.');
  if (Date.parse(tok.at) < Date.now() + 2 * 60e3) return fail(409, 'The send time has passed', `It was set for ${whenET(tok.at)}. Pick a new time on 12fpw.com/post/ and save again, or send it now from there.`);

  if (req.method !== 'POST') {
    return res.status(200).send(page(`Approve ${name}`, `<h2 class="issue-title">${esc(name)}</h2>
<p class="issue-state">Goes to ${esc(who())}</p>
<p class="note">${esc(whenET(tok.at))} (Eastern)</p>
<form method="post" action="/api/approve/">
  <input type="hidden" name="t" value="${esc(t)}">
  <button type="submit" class="big solid">YES, SCHEDULE IT</button>
</form>
<p class="hint">You can cancel it on 12fpw.com/post/ until then.</p>`));
  }

  const { code, body } = await sendWeek({ slug: tok.slug, at: tok.at, origin: photoOrigin(req), rev: tok.rev });
  if (code !== 200) return fail(code, 'Not scheduled', body.detail || `Something went wrong (${body.error}). Nothing was sent.`);
  return res.status(200).send(page(`${name} is scheduled`, `<h2 class="issue-title">Scheduled</h2>
<p class="issue-state on">${esc(name)} goes to ${esc(who())} ${esc(whenET(body.sendAt))} (Eastern).</p>
<p class="note">It shows up on the site after it goes out. To call it off, open 12fpw.com/post/ before then.</p>
<p><a class="text-btn" href="/post/">Open 12fpw.com/post/</a></p>`));
}
