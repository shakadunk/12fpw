// /api/approve/?t=…  — where APPROVE AND SCHEDULE in a proof email goes (see api/_proof.js). One tap (Shaka,
// Dec 28, 2026): the page schedules the week by itself as it opens, then says so, with a CANCEL button.
// GET never schedules: mail apps and scanners fetch links on their own. The page's script does it with a POST,
// so only a real, visible browser page gets that far. Without scripts there is a button instead.
// After a cancel, opening the link again asks first, so a reloaded tab can't quietly put it back.
// The signed link is the permission here: it names one week, one saved version of it, and one send time.
import { readApproveToken, whenET } from './_proof.js';
import { sendWeek, cancelWeek } from './_schedule.js';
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

const open = '<p><a class="text-btn" href="/post/">Open the posting page</a></p>';
const form = (t, act, label, solid) => `<form method="post" action="/api/approve/">
  <input type="hidden" name="t" value="${esc(t)}"><input type="hidden" name="do" value="${act}">
  <button type="submit" class="big${solid ? ' solid' : ''}">${label}</button>
</form>`;
// Submits once the page is really on screen (not while a browser preloads it in the background)
const GO = `<script>(function(){var f=document.getElementById('go').querySelector('form'),done=false;
function go(){if(done||document.visibilityState!=='visible'||document.prerendering)return;done=true;f.elements['do'].value='auto';f.submit();}
document.getElementById('go').hidden=true;document.getElementById('wait').hidden=false;
document.addEventListener('visibilitychange',go);document.addEventListener('prerenderingchange',go);go();
setTimeout(function(){document.getElementById('go').hidden=false;},15000);})();</script>`;

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  const b = (req.method === 'POST' && req.body) || {};
  const t = String(b.t || (req.query || {}).t || '');
  const tok = readApproveToken(t);
  const say = (code, title, msg, more = '') => res.status(code).send(page(title, `<h2 class="issue-title">${esc(title)}</h2>\n<p class="note">${esc(msg)}</p>\n${more}\n${open}`));
  if (!tok) return say(400, 'This link doesn\u2019t work', 'It may be incomplete. Open the newest proof email, or schedule from the posting page.');

  let issue;
  try { issue = await readIssue(tok.slug); } catch (e) { return say(502, 'Couldn\u2019t load the week', 'Try again in a minute.'); }
  if (!issue) return say(404, 'This week isn\u2019t there anymore', 'It may have been deleted on the posting page.');
  const m = issue.meta;
  const name = m.subject || `Week ${m.week} ${m.year}`;
  const passed = Date.parse(tok.at) < Date.now() + 2 * 60e3;
  const stale = () => say(409, 'This proof is out of date', 'The week was changed and saved again after this proof. Use the newest proof email.');
  const scheduled = (at) => res.status(200).send(page(`${name} is scheduled`, `<h2 class="issue-title">Scheduled</h2>
<p class="note">${esc(name)} goes out ${esc(whenET(at))} (Eastern).</p>
<p class="issue-state">To ${esc(who())}</p>
${form(t, 'cancel', 'Cancel this send')}
${open}`));
  const askAgain = () => say(200, 'Cancelled', `${name} is a draft again. Nobody gets it.`, passed ? '' : `${form(t, 'schedule', 'Schedule it again')}\n<p class="hint">For ${esc(whenET(tok.at))} (Eastern)</p>`);

  if (req.method === 'POST' && b.do === 'cancel') {
    const { code, body } = await cancelWeek({ slug: tok.slug, rev: tok.rev });
    if (code === 200 || body.error === 'draft') return askAgain();
    if (body.error === 'stale') return stale();
    return say(code, 'Not cancelled', body.detail || 'Something went wrong. Try it on the posting page.');
  }
  if (m.rev !== tok.rev) return stale();
  if (m.status === 'scheduled') return scheduled(m.sendAt);
  if (m.status !== 'draft') return say(200, `${name} has already gone out`, 'Nothing else to do.');

  if (req.method === 'POST') {
    const { code, body } = await sendWeek({ slug: tok.slug, at: tok.at, origin: photoOrigin(req), rev: tok.rev, auto: b.do !== 'schedule' });
    if (code === 200) return scheduled(body.sendAt);
    if (body.error === 'scheduled') return scheduled(tok.at);   // another tap got there first: same result
    if (body.error === 'cancelled') return askAgain();
    if (body.error === 'stale') return stale();
    return say(code, 'Not scheduled', body.detail || `Something went wrong (${body.error}). Nothing was sent.`);
  }
  if (m.cancelled && m.cancelled === m.rev) return askAgain();
  if (passed) return say(409, 'The send time has passed', `It was set for ${whenET(tok.at)}. Pick a new time on the posting page and save again, or send it now from there.`);
  return res.status(200).send(page(`Approve ${name}`, `<h2 class="issue-title">${esc(name)}</h2>
<p class="note" id="wait" hidden>Scheduling for ${esc(whenET(tok.at))} (Eastern)\u2026</p>
<div id="go">
<p class="note">${esc(whenET(tok.at))} (Eastern)</p>
<p class="issue-state">Goes to ${esc(who())}</p>
${form(t, 'schedule', 'Yes, schedule it', true)}
</div>
${GO}`));
}
