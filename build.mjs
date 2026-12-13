// Static site generator for 12 Frames Per Week. No dependencies.
//   node build.mjs   →   dist/
// Posts live in issues/<year>-w<week>/ (issue.json, text.txt, images). Make them with scripts/add-post.mjs.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { paragraphs, isLive } from './lib/text.mjs';

const root = path.dirname(fileURLToPath(import.meta.url));
const dist = path.join(root, 'dist');
const issuesDir = path.join(root, 'issues');

const cfg = {
  name: '12 Frames Per Week', short: '12FPW', blurb: '', siteUrl: '', defaultView: 'grid', subscribeAction: '',
  ...JSON.parse(fs.readFileSync(path.join(root, 'site.config.json'), 'utf8')),
};
if (!cfg.siteUrl) {
  if (process.env.SITE_URL) cfg.siteUrl = process.env.SITE_URL;
  else if (process.env.VERCEL_PROJECT_PRODUCTION_URL) cfg.siteUrl = `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`;
}
cfg.siteUrl = cfg.siteUrl.replace(/\/+$/, '');
if (!['grid', 'calendar'].includes(cfg.defaultView)) cfg.defaultView = 'grid';

// ---------- helpers ----------
const esc = (s = '') => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const dims = (w, h) => (w && h ? ` width="${w}" height="${h}"` : '');
const write = (rel, html) => { const out = path.join(dist, rel); fs.mkdirSync(path.dirname(out), { recursive: true }); fs.writeFileSync(out, html); };
const copyDir = (src, dst) => {
  fs.mkdirSync(dst, { recursive: true });
  for (const e of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, e.name), d = path.join(dst, e.name);
    e.isDirectory() ? copyDir(s, d) : fs.copyFileSync(s, d);
  }
};
// Thursday of ISO week `week` of `year`, as YYYY-MM-DD (UTC). The Thursday decides which year and month
// a week belongs to (so Week 1 of 2025, which starts Dec 30, files under January 2025).
// Put "date": "YYYY-MM-DD" in a post's issue.json to use the real send date instead.
function isoThursday(year, week) {
  const jan4 = new Date(Date.UTC(year, 0, 4));
  const d = new Date(jan4);
  d.setUTCDate(jan4.getUTCDate() - ((jan4.getUTCDay() + 6) % 7) + (week - 1) * 7 + 3);
  return d.toISOString().slice(0, 10);
}

// ---------- load posts ----------
function loadPosts() {
  if (!fs.existsSync(issuesDir)) return [];
  const posts = [];
  for (const d of fs.readdirSync(issuesDir, { withFileTypes: true })) {
    const m = d.isDirectory() && d.name.match(/^(\d{4})-w(\d{1,2})$/i);
    if (!m) continue;
    const dir = path.join(issuesDir, d.name);
    const metaPath = path.join(dir, 'issue.json');
    if (!fs.existsSync(metaPath)) { console.warn(`! ${d.name}: no issue.json; skipped`); continue; }
    let meta;
    try { meta = JSON.parse(fs.readFileSync(metaPath, 'utf8')); } catch (e) { console.warn(`! ${d.name}/issue.json is not valid JSON; skipped`); continue; }
    const year = Number(m[1]), week = Number(m[2]);
    const images = (meta.images || []).filter((im) => {
      const ok = im.file && fs.existsSync(path.join(dir, im.file));
      if (!ok) console.warn(`! ${d.name}: missing image ${im.file}; skipped`);
      return ok;
    });
    if (!images.length) { console.warn(`! ${d.name}: no images; skipped`); continue; }
    const textPath = path.join(dir, 'text.txt');
    const text = fs.existsSync(textPath) ? fs.readFileSync(textPath, 'utf8').replace(/\r\n/g, '\n').trim() : '';
    const hero = Math.min(Math.max(Number.isInteger(meta.hero) ? meta.hero : 0, 0), images.length - 1);
    const date = /^\d{4}-\d{2}-\d{2}$/.test(meta.date || '') ? meta.date : isoThursday(year, week);
    posts.push({ slug: d.name, dir, year, week, date, text, images, hero, lens: meta.lens !== false, url: `/${year}/week-${week}/`, live: isLive(meta) });   // meta.lens === false: the images are original photography, so no image-search links
  }
  posts.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : b.week - a.week));
  return posts;
}

// ---------- templates ----------
// The writing's format (paragraphs, *preface*, [links](...)) is in lib/text.mjs, shared with the newsletter email.
// Each image links to a Google reverse-image search (Google Lens) of that image, so viewers can trace where it came from.
// It needs the image's public address, so it only appears once the site's address is known (see siteUrl above).
const lensUrl = (imgUrl) => `https://lens.google.com/uploadbyurl?url=${encodeURIComponent(imgUrl)}`;

// Which copy of a photo each place uses. The untouched original is used only when no smaller copy was
// made (it was already small), so most originals never reach the site (see "run" below).
const bigFile = (im) => (im.l || im.m || im).file;      // desktop: the week view, Lens links
const smallFile = (im) => (im.m || im.l || im).file;    // phones, link previews
const gridFiles = (im) => (im.g ? [im.g.file, im.g2.file] : [im.thumb || im.file]);
const usedFiles = (im) => new Set([bigFile(im), smallFile(im), ...gridFiles(im)]);
const weekLabel = (p) => `Week ${p.week}`;

// Sun (a small circle, eight rays) switches to light; moon (a larger plain circle) to dark. Each ray runs
// from the circle outward, so it grows out of it or draws back into it (see v5-final.css).
const rays = [0, 45, 90, 135, 180, 225, 270, 315].map((deg) => {
  const c = Math.cos((deg * Math.PI) / 180), s = Math.sin((deg * Math.PI) / 180), at = (r) => [(8 + r * c).toFixed(2), (8 + r * s).toFixed(2)];
  const [[x1, y1], [x2, y2]] = [at(4.4), at(6.6)];
  return `<line class="ic-ray" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"/>`;
}).join('');
const themeToggle = `<button type="button" class="theme-toggle" aria-label="Switch theme"><svg class="ic" viewBox="0 0 16 16" aria-hidden="true"><circle class="ic-disc" cx="8" cy="8" r="5"/>${rays}</svg></button>`;

// Description, canonical address and link preview (iMessage, Slack, search) for a public page.
const abs = (u) => (cfg.siteUrl ? cfg.siteUrl + u : u);
const shareMeta = ({ title, desc, url, image }) => [
  `<meta name="description" content="${esc(desc)}">`,
  cfg.siteUrl ? `<link rel="canonical" href="${esc(abs(url))}">` : '',
  `<meta property="og:title" content="${esc(title)}">`,
  `<meta property="og:description" content="${esc(desc)}">`,
  `<meta property="og:type" content="website">`,
  `<meta property="og:site_name" content="${esc(cfg.name)}">`,
  cfg.siteUrl ? `<meta property="og:url" content="${esc(abs(url))}">` : '',
  cfg.siteUrl && image ? `<meta property="og:image" content="${esc(abs(image))}">\n<meta name="twitter:card" content="summary_large_image">` : '',
].filter(Boolean).join('\n');

// The newsletter in a line, for first-time visitors (the header line on the home page, and link previews).
const INTRO = 'A weekly newsletter project by Shaka Dendy. Twelve images and a few thoughts in your inbox every week.';

// ---------- the home page: the archive ----------
// Every week in a grid; touch a photo and its week opens in place, zooming out of the thumbnail.
function homePage(posts) {
  const years = [...new Set(posts.map((p) => p.year))].sort((a, b) => b - a);
  const key = (p) => `${p.year}-${p.week}`;

  // What the page script needs to open a week without loading a page: its writing, and each photo's
  // desktop (u) and phone (s) copies, size, and link (reverse-image search, or the week's own).
  const manifest = Object.fromEntries(posts.map((p) => [key(p), {
    t: p.text ? paragraphs(p.text) : '',
    i: p.images.map((im) => {
      const big = bigFile(im), small = smallFile(im);
      const e = { u: p.url + big, w: im.w || 0, h: im.h || 0 };
      if (small !== big) e.s = p.url + small;
      const href = im.href ? im.href : im.href === false ? null : cfg.siteUrl && p.lens ? lensUrl(cfg.siteUrl + p.url + big) : null;
      if (href) e.l = href;
      return e;
    }),
  }]));

  // The grid's own small copies, described by their long side (the side that spans the cell), so the
  // browser picks the one that matches the cell rather than shrinking big photos every time it redraws.
  const gridSrc = (p, im) => {
    if (!im.g) return `src="${p.url}${esc(im.thumb || im.file)}"`;
    const long = (c) => Math.max(c.w, c.h);
    return `src="${p.url}${esc(im.g.file)}" srcset="${p.url}${esc(im.g.file)} ${long(im.g)}w, ${p.url}${esc(im.g2.file)} ${long(im.g2)}w" sizes="(min-width: 900px) calc((100vw - 150px) / 12), calc((100vw - 40px) / 3)"`;
  };

  // A week: its number (which opens it from the top), its writing (phone only; also opens it), its 12 photos.
  const openLabel = (p) => `aria-label="Open week ${p.week}, ${p.year}, from the top"`;
  const week = (p) => `      <div class="fg-week" data-year="${p.year}">
        <button type="button" class="fg-label" data-k="${key(p)}" ${openLabel(p)}><b><span class="fg-wk">Week </span>${p.week}</b> <span class="fg-yr">${p.year}</span></button>
${p.text ? `        <div class="fg-text" data-k="${key(p)}" role="button" tabindex="0" ${openLabel(p)}>\n${paragraphs(p.text)}\n        </div>\n` : ''}        <ul class="fg-row">
${p.images.map((im, i) => `          <li class="fg-cell"><img ${gridSrc(p, im)} tabindex="-1" role="button" alt="${esc(`Image ${i + 1}, ${weekLabel(p)} ${p.year}`)}"${dims(im.tw || im.w, im.th || im.h)} loading="lazy" decoding="async" data-k="${key(p)}" data-n="${i + 1}"></li>`).join('\n')}
        </ul>
      </div>`;

  // The year is one cell spanning its section, so it stays put on a desktop until the next year pushes it off.
  const yearBlock = (y) => `  <section class="fg-year" data-year="${y}">
    <div class="fg-sticky" aria-hidden="true">${y}</div>
    <div class="fg-weeks">
${posts.filter((p) => p.year === y).map(week).join('\n')}
    </div>
  </section>`;

  // ALL, then the years oldest first, made from the posts, so a new year appears once it has a post.
  const yearPick = `  <div class="year-pick">
    <button type="button" class="year-btn" aria-haspopup="true" aria-expanded="false">YEAR</button>
    <div class="years" hidden>
      <button type="button" class="active" data-filter="all" aria-pressed="true">ALL</button>
${[...years].sort().map((y) => `      <button type="button" data-filter="${y}" aria-pressed="false">${y}</button>`).join('\n')}
    </div>
  </div>`;

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${esc(cfg.name)}</title>
${shareMeta({ title: cfg.name, desc: INTRO, url: '/', image: '/og.png' })}
<meta name="color-scheme" content="dark light">
<meta name="theme-color" content="#000000">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="stylesheet" href="/v5-final.css">
<script>
(function(){var d=document.documentElement,t=null;try{t=localStorage.getItem('theme');}catch(e){}
d.dataset.theme=t==='light'||t==='dark'?t:matchMedia('(prefers-color-scheme: light)').matches?'light':'dark';})();
</script>
</head>
<body>

<header class="site-head">
${yearPick}
  <span class="site-name"><span class="long">${esc(cfg.name)}</span><span class="short">${esc(cfg.short || cfg.name)}</span></span>
  ${themeToggle}
</header>
<p class="intro"><span>A weekly newsletter project by Shaka Dendy.</span>
<span>Twelve images and a few thoughts in your inbox every week.</span>
<span>No ads, no spam, just beauty.</span>
<span class="intro-join"><a href="/subscribe/" data-join>Join the list</a></span></p>

<div class="join" id="join" hidden>
  <form class="join-card" id="joinForm" role="dialog" aria-modal="true" aria-label="Join the list" novalidate>
    <button type="button" class="join-x" aria-label="Close"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3.5 3.5l9 9M12.5 3.5l-9 9"/></svg></button>
    <div class="join-row">
      <input type="email" name="email" placeholder="Email address" autocomplete="email" inputmode="email" aria-label="Email address" required>
      <input type="text" name="website" class="hp" tabindex="-1" autocomplete="off" aria-hidden="true">
      <button type="submit">Subscribe</button>
    </div>
    <p class="join-msg" aria-live="polite"></p>
  </form>
</div>

<div class="bar slimbar" id="slimbar">
${yearPick}
  <button type="button" class="slim-top" id="slimTop">TOP</button>
  ${themeToggle}
</div>

<main class="fullgrid" id="archive">
${years.map(yearBlock).join('\n')}
</main>

<div class="post-scrim" id="postScrim"></div>
<div class="post-view" id="postView" role="dialog" aria-label="Week" aria-hidden="true" tabindex="-1">
  <div class="col">
    <div class="post-head">
      <button type="button" class="post-step" id="postPrev" aria-label="Previous week">&lt;</button>
      <h1 class="post-title" id="postHead"></h1>
      <button type="button" class="post-step" id="postNext" aria-label="Next week">&gt;</button>
    </div>
    <div class="post-text" id="postText" hidden></div>
    <div class="post-stack" id="postStack"></div>
  </div>
</div>
<!-- Outside the week, so it does not fade with it and can take over from the archive's bar in place. -->
<div class="bar week-bar at-top" id="weekBar">
  <button type="button" class="post-back" id="postBack">&larr; ARCHIVE</button>
  ${themeToggle}
</div>

<script type="application/json" id="weeks">${JSON.stringify(manifest).replace(/</g, '\\u003c')}</script>
<script src="/v5-final.js" defer></script>
<script src="/join.js" defer></script>
</body>
</html>
`;
}

// The 404, in the V5 look: same header and theme, a plain way home.
function notFoundPage() {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>Not found — ${esc(cfg.name)}</title>
<meta name="robots" content="noindex">
<meta name="color-scheme" content="dark light">
<meta name="theme-color" content="#000000">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="stylesheet" href="/v5-final.css">
<link rel="stylesheet" href="/post.css">
<script>
(function(){var d=document.documentElement,t=null;try{t=localStorage.getItem('theme');}catch(e){}
d.dataset.theme=t==='light'||t==='dark'?t:matchMedia('(prefers-color-scheme: light)').matches?'light':'dark';})();
</script>
</head>
<body>
<header class="site-head">
  <a class="year-pick back" href="/">&larr; ARCHIVE</a>
  <a class="site-name back" href="/"><span class="long">${esc(cfg.name)}</span><span class="short">${esc(cfg.short || cfg.name)}</span></a>
  ${themeToggle}
</header>
<main class="lost">
  <h1>Not found.</h1>
  <p><a href="/">Home</a></p>
</main>
<script src="/theme.js" defer></script>
</body>
</html>
`;
}

// ---------- the weekly posting page (/post/) ----------
// Make a week: writing + 12 photos → saved as a draft → test email to Shaka → Send now or Schedule.
// The page script is static/post.js; the functions are in api/post/. Nothing reaches subscribers before
// Shaka presses Send now or Schedule. The week number and year are filled in by post.js (next free week).
function composePage(posts) {
  const known = posts.map((p) => [p.year, p.week]);
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${esc(cfg.name)} — new post</title>
<meta name="robots" content="noindex, nofollow">
<meta name="color-scheme" content="dark light">
<meta name="theme-color" content="#000000">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="stylesheet" href="/v5-final.css">
<link rel="stylesheet" href="/post.css">
<script>
(function(){var d=document.documentElement,t=null;try{t=localStorage.getItem('theme');}catch(e){}
d.dataset.theme=t==='light'||t==='dark'?t:matchMedia('(prefers-color-scheme: light)').matches?'light':'dark';})();
</script>
</head>
<body>
<header class="site-head">
  <a class="year-pick back" href="/">&larr; ARCHIVE</a>
  <span class="site-name">NEW POST</span>
  ${themeToggle}
</header>
<main class="compose">
  <section class="queue" id="queueBox" hidden>
    <div class="field"><span>In progress</span></div>
    <ul id="queue"></ul>
  </section>

  <section id="issue" class="issue" hidden>
    <button type="button" class="back-link" id="closeIssue">&larr; Back to writing</button>
    <h2 class="issue-title" id="issueTitle"></h2>
    <p class="issue-state" id="issueState"></p>
    <p class="note" id="issueStatus" role="status"></p>

    <div id="approve">
      <button type="button" class="big solid" id="goLater"></button>
      <button type="button" class="text-btn" id="changeTime">Change the day or time</button>
      <div class="time-row" id="timeRow" hidden>
        <input id="sendAt" type="datetime-local" step="60"> <span class="hint inline">Eastern time</span>
      </div>
      <button type="button" class="big" id="goNow">SEND NOW</button>
    </div>
    <div id="queuedRow" hidden>
      <button type="button" class="big" id="unschedule">CANCEL THE SEND</button>
    </div>

    <div class="confirm" id="confirm" hidden>
      <p id="confirmText"></p>
      <button type="button" class="big solid" id="yes"></button>
      <button type="button" class="big" id="no">NO, GO BACK</button>
    </div>

    <div class="field email-head"><span>The email</span><button type="button" class="text-btn" id="testAgain">Send me another proof</button></div>
    <iframe id="preview" class="preview" title="Email preview"></iframe>
    <button type="button" class="text-btn danger" id="discard">Delete this draft</button>
  </section>

  <section id="compose">
    <div class="when">
      <label>Week <input id="week" type="number" min="1" max="53"></label>
      <label>Year <input id="year" type="number" min="2023" max="2100"></label>
    </div>
    <label class="field" for="subject">Subject</label>
    <input id="subject" class="line" type="text" maxlength="150" placeholder="Week 1 2027">
    <label class="field" for="planAt">Goes out</label>
    <div class="time-row plan"><input id="planAt" type="datetime-local" step="60"> <span class="hint inline">Eastern time</span></div>
    <label class="field" for="text">Writing</label>
    <textarea id="text" rows="8" placeholder="Paste the week's text. A blank line starts a new paragraph."></textarea>
    <p class="hint below">A link: [the words](https://the-address). Italic opening note: wrap the paragraph in *asterisks*.</p>
    <div class="field"><label for="pick">Photos</label><span id="count">0 of 12</span></div>
    <div class="drop" id="drop" tabindex="0">
      <input id="pick" type="file" accept="image/*" multiple hidden>
      <p>Drop the 12 photos here, or <button type="button" id="choose">choose them</button>.</p>
      <p class="hint">They are placed in file-name order. Drag one to move it.</p>
    </div>
    <ol class="slots" id="slots"></ol>
    <label class="choice"><input type="checkbox" id="own"> My own photos (no image-search links on the site)</label>
    <p class="status" id="status" role="status"></p>
    <button type="button" class="publish" id="publish" disabled>SAVE</button>
    <p class="hint">Saves the week as a draft and emails you a proof right away. Approve it from the proof (or here) to schedule it. Until then it goes to nobody.</p>
  </section>
</main>
<script type="application/json" id="known">${JSON.stringify(known)}</script>
<script src="/theme.js" defer></script>
<script src="/post.js" defer></script>
</body>
</html>
`;
}

// ---------- a week's own address (/2024/week-5/) ----------
// The address people share. It carries that week's link preview (its first photo, its words), then hands
// over to the archive opened at that week. Without JavaScript it shows the writing and a link.
function weekPage(p) {
  const title = `${weekLabel(p)}, ${p.year} — ${cfg.name}`;
  const plain = p.text.replace(/\[([^\]\n]+)\]\([^)\s]+\)/g, '$1').replace(/\s+/g, ' ').replace(/^\*|\*$/g, '').trim();
  const desc = plain ? (plain.length > 160 ? plain.slice(0, 157).replace(/\s+\S*$/, '') + '…' : plain) : INTRO;
  const h = p.images[p.hero];
  const target = `/#${p.year}-w${p.week}`;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${esc(title)}</title>
${shareMeta({ title, desc, url: p.url, image: p.url + smallFile(h) })}
<meta name="color-scheme" content="dark light">
<meta name="theme-color" content="#000000">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<script>location.replace(${JSON.stringify(target)});</script>
<link rel="stylesheet" href="/v5-final.css">
<link rel="stylesheet" href="/post.css">
</head>
<body>
<main class="lost">
  <h1>${esc(weekLabel(p))} ${p.year}</h1>
${p.text ? paragraphs(p.text) : ''}
  <p><a href="${target}">Open this week</a></p>
</main>
</body>
</html>
`;
}

// ---------- run ----------
fs.rmSync(dist, { recursive: true, force: true });
fs.mkdirSync(dist, { recursive: true });
copyDir(path.join(root, 'static'), dist);

// Every week in issues/, drafts and scheduled weeks from /post/ included. Only the live ones get pages,
// but every week's photos are copied, so a test email can show a draft's photos before it is public.
const allPosts = loadPosts();
const posts = allPosts.filter((p) => p.live);
const seen = new Set();
for (const p of posts) { if (seen.has(p.url)) console.warn(`! duplicate post URL ${p.url}`); seen.add(p.url); }

let copied = 0;   // bytes of photos put in the site
write('index.html', homePage(posts));   // the archive is the home page
write('post/index.html', composePage(posts));   // private weekly posting page
allPosts.forEach((p) => {
  if (p.live) write(`${p.url.slice(1)}index.html`, weekPage(p));
  fs.mkdirSync(path.join(dist, p.url.slice(1)), { recursive: true });
  // Only the copies the pages use. Originals stay in issues/ (the backup) and are left out of the
  // site unless one is the only copy, which keeps every deployment small.
  const files = new Set(p.images.flatMap((im) => [...usedFiles(im)]));
  for (const f of files) {
    const src = path.join(p.dir, f);
    if (fs.existsSync(src)) { copied += fs.statSync(src).size; fs.copyFileSync(src, path.join(dist, p.url.slice(1), f)); }
    else console.warn(`! ${p.slug}: missing ${f}`);
  }
});
write('404.html', notFoundPage());
// Which commit this build is, so /post/ can tell when a week it saved has reached the site.
write('build.json', JSON.stringify({ sha: process.env.VERCEL_GIT_COMMIT_SHA || '' }) + '\n');
const unsent = allPosts.filter((p) => !p.live);
if (unsent.length) console.log(`Not on the pages yet (draft or scheduled): ${unsent.map((p) => p.slug).join(', ')}`);
write('robots.txt', `User-agent: *\nDisallow: /post/\n${cfg.siteUrl ? `Sitemap: ${cfg.siteUrl}/sitemap.xml\n` : ''}`);
if (cfg.siteUrl) {
  const urls = ['/', ...posts.map((p) => p.url)];
  write('sitemap.xml', `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map((u) => `  <url><loc>${esc(abs(u))}</loc></url>`).join('\n')}\n</urlset>\n`);
}

console.log(`Built ${posts.length} post${posts.length === 1 ? '' : 's'}, ${posts.reduce((a, p) => a + p.images.length, 0)} images (${(copied / 1e6).toFixed(0)} MB of photo files) → dist/`);

