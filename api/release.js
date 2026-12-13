// GET /api/release/ → marks every scheduled week whose send time has passed as sent, in one commit, so the
// site rebuilds and the week appears in the archive. Called by Vercel's daily cron jobs (vercel.json: one
// per hour of the day, since the free plan allows each job only once a day) with CRON_SECRET, and by the
// /post/ page whenever it is open. Does nothing when no week is due.
import { signedIn } from './_post-common.js';
import { commit, hasToken } from './_github.js';
import { readQueue, readIssue, queueText, QUEUE } from './_issues.js';

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  const cron = process.env.CRON_SECRET && req.headers.authorization === `Bearer ${process.env.CRON_SECRET}`;
  if (!cron && !signedIn(req)) return res.status(401).json({ error: 'locked' });
  if (!hasToken()) return res.status(200).json({ released: [] });
  try {
    const due = (await readQueue()).filter((e) => e.status === 'scheduled' && Date.parse(e.sendAt) <= Date.now());
    if (!due.length) return res.status(200).json({ released: [] });
    const done = [];
    await commit(`Released: ${due.map((e) => `Week ${e.week}, ${e.year}`).join('; ')}`, async () => {
      const changes = [];
      done.length = 0;
      for (const e of due) {
        const issue = await readIssue(e.slug);
        if (!issue || issue.meta.status !== 'scheduled') continue;
        changes.push({ path: `issues/${e.slug}/issue.json`, text: JSON.stringify({ ...issue.meta, status: 'sent' }, null, 2) + '\n' });
        done.push(e.slug);
      }
      const q = (await readQueue()).filter((e) => !done.includes(e.slug));
      return [...changes, { path: QUEUE, text: queueText(q) }];
    });
    return res.status(200).json({ released: done });
  } catch (e) {
    console.error('release', e.message);
    return res.status(502).json({ error: 'github', detail: e.message });
  }
}
