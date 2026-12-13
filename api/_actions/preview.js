// GET /api/post/preview/?slug=2027-w01 → the week's email as it will look (HTML), for the preview frame on /post/.
import { guard, photoOrigin } from '../_post-common.js';
import { readIssue, issueEmail, validSlug } from '../_issues.js';

export default async function handler(req, res) {
  if (!guard(req, res, 'GET')) return;
  const slug = String((req.query || {}).slug || '');
  if (!validSlug(slug)) return res.status(400).send('Which week?');
  try {
    const issue = await readIssue(slug);
    if (!issue) return res.status(404).send('Not found');
    const { html } = issueEmail(issue, photoOrigin(req));
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    // links in the preview open in a new tab, not inside the frame
    return res.status(200).send(html.replace('<head>', '<head><base target="_blank">').replace(/\{\{\{RESEND_UNSUBSCRIBE_URL\}\}\}/g, '#'));
  } catch (e) {
    console.error('preview', e.message);
    return res.status(502).send('Could not load the week.');
  }
}
