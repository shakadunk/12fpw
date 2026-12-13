// POST /api/post/save/  { year, week, subject, plannedAt, text, own, images: [{ file, w, h, m?, g, g2 }], blobs: { "01.jpg": sha, ... } }
// Saves the week as a DRAFT in issues/<year>-w<NN>/ (one commit). A draft has no page on the site and
// goes to nobody; its photos are copied into the site so the test email can show them.
// Saving the same week again replaces the draft. A week that is scheduled or sent can't be replaced here.
import { validSession, sessionFrom } from '../_post-auth.js';
import { commit, listDir, hasToken } from '../_github.js';
import { slugOf, readIssue, readQueue, queueText, queueEntry, QUEUE } from '../_issues.js';

const FILE = /^\d{2}(-m|-g|-g2)?\.(jpg|gif)$/;
const int = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;
const etDate = (d = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(d);   // YYYY-MM-DD

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (!validSession(sessionFrom(req.headers.cookie))) return res.status(401).json({ error: 'locked' });
  if (req.method !== 'POST') return res.status(405).json({ error: 'method' });
  if (!hasToken()) return res.status(503).json({ error: 'no-github' });
  const b = req.body || {};
  const year = Number(b.year), week = Number(b.week);
  if (!int(year, 2023, 2100) || !int(week, 1, 53)) return res.status(400).json({ error: 'week' });
  const images = Array.isArray(b.images) ? b.images : [];
  const blobs = b.blobs && typeof b.blobs === 'object' ? b.blobs : {};
  if (images.length !== 12) return res.status(400).json({ error: 'photos', detail: 'A week has 12 photos.' });

  // Every file named must have been uploaded
  const clean = [];
  for (const [i, im] of images.entries()) {
    const n = String(i + 1).padStart(2, '0');
    const files = [im.file, im.m && im.m.file, im.g && im.g.file, im.g2 && im.g2.file].filter(Boolean);
    if (!files.every((f) => FILE.test(f) && f.startsWith(n) && /^[0-9a-f]{40}$/.test(String(blobs[f] || '')))) return res.status(400).json({ error: 'files', detail: `photo ${i + 1}` });
    if (!im.g || !im.g2 || !int(im.w, 1, 20000) || !int(im.h, 1, 20000)) return res.status(400).json({ error: 'files', detail: `photo ${i + 1}` });
    const big = im.file.endsWith('.jpg') ? { l: { file: im.file, w: im.w } } : {};   // the desktop copy (up to 2000px)
    clean.push({ file: im.file, w: im.w, h: im.h, ...big, ...(im.m ? { m: { file: im.m.file, w: im.m.w } } : {}),
      g: { file: im.g.file, w: im.g.w, h: im.g.h }, g2: { file: im.g2.file, w: im.g2.w, h: im.g2.h }, alt: '' });
  }

  const slug = slugOf(year, week);
  try {
    const before = await readIssue(slug);
    if (before && before.meta.status !== 'draft') {
      return res.status(409).json({ error: before.meta.status ? before.meta.status : 'archive', detail: before.meta.status === 'scheduled' ? 'This week is scheduled. Cancel the send first.' : 'This week has already gone out.' });
    }
    const subject = String(b.subject || '').trim().slice(0, 150);
    // When it should go out (picked in the form). Nothing is scheduled yet: the proof email's Approve button,
    // or Schedule on the page, does that.
    const planned = Date.parse(b.plannedAt || '');
    if (b.plannedAt && (!Number.isFinite(planned) || planned < Date.now() + 2 * 60e3 || planned > Date.now() + 30 * 864e5)) {
      return res.status(400).json({ error: 'time', detail: 'Pick a send time later than now and within the next 30 days.' });
    }
    const meta = { year, week, ...(subject ? { subject } : {}), status: 'draft', ...(b.plannedAt ? { plannedAt: new Date(planned).toISOString() } : {}), date: etDate(), rev: Date.now().toString(36), hero: 0, ...(b.own ? { lens: false } : {}), images: clean };
    const text = String(b.text || '').replace(/\r\n/g, '\n').trim();
    const keep = new Set(Object.keys(blobs).filter((f) => clean.some((im) => [im.file, im.m && im.m.file, im.g.file, im.g2.file].includes(f))));
    const sha = await commit(`Draft: Week ${week}, ${year}`, async () => {
      const old = await listDir(`issues/${slug}`);
      const q = (await readQueue()).filter((e) => e.slug !== slug);
      q.push(queueEntry(slug, meta));
      return [
        ...old.filter((f) => !keep.has(f) && f !== 'issue.json' && f !== 'text.txt').map((f) => ({ path: `issues/${slug}/${f}`, remove: true })),
        ...[...keep].map((f) => ({ path: `issues/${slug}/${f}`, sha: blobs[f] })),
        { path: `issues/${slug}/issue.json`, text: JSON.stringify(meta, null, 2) + '\n' },
        { path: `issues/${slug}/text.txt`, text: text + (text ? '\n' : '') },
        { path: QUEUE, text: queueText(q) },
      ];
    });
    return res.status(200).json({ ok: true, slug, sha });
  } catch (e) {
    console.error('save', e.message);
    return res.status(502).json({ error: 'github', detail: e.message });
  }
}
