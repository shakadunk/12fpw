// A week made on /post/, as stored in the repo, and the short list of weeks not yet sent (issues/queue.json).
//   issues/<year>-w<NN>/issue.json  { year, week, subject, status: draft|scheduled|sent, sendAt, broadcast, date, lens, images }
//   issues/<year>-w<NN>/text.txt     the writing
//   issues/queue.json                [{ slug, year, week, subject, status, sendAt }] — drafts and scheduled weeks only
import { readText } from './_github.js';
import { paragraphs } from '../lib/text.mjs';
import { renderIssue } from './_newsletter.js';

export const QUEUE = 'issues/queue.json';
export const slugOf = (year, week) => `${year}-w${String(week).padStart(2, '0')}`;
export const validSlug = (s) => typeof s === 'string' && /^\d{4}-w\d{2}$/.test(s);
export const subjectOf = (meta) => (meta.subject && String(meta.subject).trim()) || `Week ${meta.week} ${meta.year}`;

export async function readQueue(ref) {
  const t = await readText(QUEUE, ref);
  try { return t ? JSON.parse(t) : []; } catch { return []; }
}
export const queueText = (q) => JSON.stringify(q.sort((a, b) => a.slug.localeCompare(b.slug)), null, 2) + '\n';
export const queueEntry = (slug, meta) => ({ slug, year: meta.year, week: meta.week, subject: subjectOf(meta), status: meta.status, ...(meta.sendAt ? { sendAt: meta.sendAt } : {}), ...(meta.plannedAt ? { plannedAt: meta.plannedAt } : {}) });

// → { meta, text } or null
export async function readIssue(slug, ref) {
  const raw = await readText(`issues/${slug}/issue.json`, ref);
  if (!raw) return null;
  const meta = JSON.parse(raw);
  const text = (await readText(`issues/${slug}/text.txt`, ref)) || '';
  return { meta, text: text.trim() };
}

// The email for a week. origin: where its photos are served (12fpw.com, or a preview address while testing).
export function issueEmail({ meta, text }, origin) {
  const base = `/${meta.year}/week-${meta.week}/`;
  const small = (im) => (im.m || im.l || im).file;   // the phone copy (1200px) is plenty for a 560px email
  // rev changes each time a draft is saved again, so a re-saved photo isn't shown from a mail app's cache
  const v = meta.rev ? `?v=${meta.rev}` : '';
  return renderIssue(
    { year: meta.year, week: meta.week, text: paragraphs(text), images: meta.images.map((im) => ({ src: base + small(im) + v })) },
    { origin, subject: subjectOf(meta) },
  );
}
