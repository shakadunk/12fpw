// POST /api/post/discard/  { slug } → deletes a DRAFT week (its folder and its place in the queue).
// Only drafts: a scheduled week must be cancelled first, and a sent week stays in the archive.
import { guard } from '../_post-common.js';
import { commit, listDir, hasToken } from '../_github.js';
import { readIssue, validSlug, readQueue, queueText, QUEUE } from '../_issues.js';

export default async function handler(req, res) {
  if (!guard(req, res, 'POST')) return;
  if (!hasToken()) return res.status(503).json({ error: 'no-github' });
  const slug = String((req.body || {}).slug || '');
  if (!validSlug(slug)) return res.status(400).json({ error: 'week' });
  try {
    const issue = await readIssue(slug);
    if (issue && issue.meta.status !== 'draft') return res.status(409).json({ error: issue.meta.status || 'archive', detail: 'Only a draft can be deleted.' });
    await commit(`Deleted draft: ${slug}`, async () => {
      const files = await listDir(`issues/${slug}`);
      const q = (await readQueue()).filter((e) => e.slug !== slug);
      return [...files.map((f) => ({ path: `issues/${slug}/${f}`, remove: true })), { path: QUEUE, text: queueText(q) }];
    });
    return res.status(200).json({ ok: true });
  } catch (e) {
    console.error('discard', e.message);
    return res.status(502).json({ error: 'github', detail: e.message });
  }
}
