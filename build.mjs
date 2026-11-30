// Static site generator for 12 Frames Per Week. No dependencies.
//   node build.mjs   →   dist/
// Posts live in issues/<year>-w<week>/ (issue.json, text.txt, images). Make them with scripts/add-post.mjs.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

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
const INITIAL_POSTS = 2; // posts rendered into the Scroll view before infinite scroll takes over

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
const monthKey = (iso) => iso.slice(0, 7);
const monthLabel = (iso) => new Date(iso + 'T00:00:00Z').toLocaleDateString('en-US', { timeZone: 'UTC', month: 'long', year: 'numeric' });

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
    posts.push({ slug: d.name, dir, year, week, date, text, images, hero, lens: meta.lens !== false, url: `/${year}/week-${week}/` });   // meta.lens === false: the images are original photography, so no image-search links
  }
  posts.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : b.week - a.week));
  return posts;
}

// ---------- templates ----------
// A paragraph wrapped in asterisks (*like this*) is the italic, muted "preface" style used in a few early weeks.
const paragraphs = (text) => text.split(/\n{2,}/).filter(Boolean).map((p) => {
  const pre = /^\*[^*]([\s\S]*[^*])?\*$/.test(p.trim());
  const body = pre ? p.trim().slice(1, -1) : p;
  // [words](https://address) becomes a link: underlined, a touch heavier, opens in a new tab (see .text-link in style.css);
  // [words](/archive/) is a link to a page on this site and [words](mailto:me@example.com) an email link; both open in the same tab
  const html = esc(body).replace(/\[([^\]\n]+)\]\((https?:\/\/[^\s)]+|\/[^\s)]*|mailto:[^\s)]+)\)/g, (m, label, url) => (url[0] === '/' || url[0] === 'm'
    ? `<a class="text-link" href="${url}">${label}</a>`                                                    // a page on this site, or an email address: same tab
    : `<a class="text-link" href="${url}" target="_blank" rel="noopener">${label}</a>`));
  return `<p${pre ? ' class="preface"' : ''}>${html.replace(/\n/g, '<br>')}</p>`;
}).join('\n');
// Each image links to a Google reverse-image search (Google Lens) of that image, so viewers can trace where it came from.
// It needs the image's public address, so it only appears once the site's address is known (see siteUrl above).
const lensUrl = (imgUrl) => `https://lens.google.com/uploadbyurl?url=${encodeURIComponent(imgUrl)}`;
const weekLabel = (p) => `Week ${p.week}`;

function postArticle(p, { eager = false, heading = 'h2' } = {}) {
  const h = p.images[0];
  return `<article class="post" id="week-${p.year}-${p.week}">
  <header class="post-head">
    <${heading} class="week"><a href="${p.url}">${esc(weekLabel(p))}</a> <span class="year">${p.year}</span></${heading}>
  </header>
${p.text ? `  <div class="text">\n${paragraphs(p.text)}\n  </div>\n` : ''}${p.images.map((im, i) => {
    // lighter copies (scripts/variants.mjs): phone size (m) and desktop size (l); the browser downloads only the one it needs
    const sizes = [im.m, im.l].filter(Boolean);
    const srcset = sizes.length ? ` srcset="${sizes.map((v) => `${p.url}${esc(v.file)} ${v.w}w`).join(', ')}" sizes="(min-width: 720px) 640px, 100vw"` : '';
    const src = (im.l || im.m || im).file;
    const img = `<img src="${p.url}${esc(src)}"${srcset} alt="${esc(im.alt || `Image ${i + 1} of ${p.images.length}, ${weekLabel(p)} ${p.year}`)}"${dims(im.w, im.h)} loading="${eager && i === 0 ? 'eager' : 'lazy'}" decoding="async">`;
    return `  <figure id="img-${p.year}-${p.week}-${i + 1}">${im.href ? `<a class="img-link" href="${esc(im.href)}" target="_blank" rel="noopener">${img}</a>` : im.href === false ? img : cfg.siteUrl && p.lens ? `<a class="img-link" href="${esc(lensUrl(cfg.siteUrl + p.url + (im.l || im.m || im).file))}" target="_blank" rel="noopener">${img}</a>` : img}</figure>`;
  }).join('\n')}
</article>`;
}

// ARCHIVE dropdown, used in the header and in the scroll-up bar. On the archive page JS switches the view in place;
// everywhere else the links simply open the archive in that view.
// The name as plain text, always a link to the home page: full name on tablets and desktops, short form on phones.
const brandLink = (cls, id) => `<a class="${cls}" id="${id}" href="/" aria-label="${esc(cfg.name)}, home"><span class="long">${esc(cfg.name)}</span><span class="short">${esc(cfg.short || '12FPW')}</span></a>`;
const VIEWS = ['grid', 'calendar'];   // the ARCHIVE dropdown. The scrolling feed is the home page itself.
const archiveMenu = (id, { current = false } = {}) => `<div class="nav-archive">
      <button type="button" class="link-btn nav-archive-btn" id="${id}-btn" aria-haspopup="true" aria-expanded="false" aria-controls="${id}-menu"${current ? ' aria-current="page"' : ''}>Archive</button>
      <ul class="nav-menu" id="${id}-menu" hidden>
${VIEWS.map((v) => `        <li><a href="/archive/#${v}" data-view="${v}">${v[0].toUpperCase() + v.slice(1)}</a></li>`).join('\n')}
      </ul>
    </div>`;

// Footer: only the home page has one (today's date). Every other page gets an empty, hidden block that just keeps the space at the bottom.
function layout({ title, description, path: urlPath, body, ogImage = '/og.png', page }) {
  const full = title ? `${title} — ${cfg.name}` : cfg.name;
  const desc = description || cfg.blurb || cfg.name;
  const abs = (u) => (cfg.siteUrl ? cfg.siteUrl + u : u);
  return `<!doctype html>
<html lang="en" data-theme="dark" data-view="${cfg.defaultView}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${esc(full)}</title>
<meta name="description" content="${esc(desc)}">
<meta name="color-scheme" content="dark light">
<meta name="theme-color" content="#000000">
<meta property="og:title" content="${esc(full)}">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:type" content="website">
${cfg.siteUrl ? `<meta property="og:url" content="${esc(abs(urlPath))}">` : ''}
${ogImage && cfg.siteUrl ? `<meta property="og:image" content="${esc(abs(ogImage))}"><meta name="twitter:card" content="summary_large_image">` : ''}
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="stylesheet" href="/style.css">
<script>
(function(){var d=document.documentElement;try{var t=localStorage.getItem('theme');if(t==='light'||t==='dark')d.dataset.theme=t;
var h=location.hash.replace('#','');var v=(h==='grid'||h==='calendar')?h:localStorage.getItem('archiveView');
if(v==='grid'||v==='calendar')d.dataset.view=v;}catch(e){}})();
</script>
</head>
<body data-page="${esc(page || '')}">
<a class="skip" href="#main">Skip to content</a>
<header class="site-header">
  ${brandLink('site-name', 'site-name')}
  <nav aria-label="Main">
    ${archiveMenu('nav', { current: page === 'archive' })}
    <button type="button" class="link-btn theme-toggle" id="theme-toggle"></button>
  </nav>
</header>
<div class="slimbar" id="slimbar">
  ${brandLink('slim-name', 'slim-name')}
  <div class="slim-grp" id="slim-grp">
    ${archiveMenu('slim')}
    <button type="button" class="link-btn" id="slim-top">Top</button>
    <button type="button" class="link-btn theme-toggle" id="slim-theme"></button>
  </div>
</div>
<main id="main">
${body}
</main>
${page === 'home'
  ? `<footer class="site-footer site-footer-date">
  <time class="today" id="today"></time>
</footer>`
  : `<div class="site-footer" aria-hidden="true"></div>`}
<script src="/app.js" defer></script>
</body>
</html>
`;
}

// Parked: the signup form is not shown anywhere for now (Shaka is choosing a new spot for it).
function subscribeForm() {
  const a = cfg.subscribeAction;
  return `<form class="signup" id="subscribe-form" action="${esc(a)}" method="post"${a ? '' : ' data-unconfigured'} novalidate>
    <label class="sr" for="email">Email address</label>
    <input type="email" id="email" name="email" placeholder="Email address" autocomplete="email" required>
    <button type="submit">Subscribe</button>
  </form>
  <p class="form-note" id="form-note" role="status"></p>`;
}

// The home page is the feed: the most recent post first, then older posts one after another (infinite scroll, see app.js),
// with a thin rule between posts. The first post carries the page's h1.
function homePage(posts) {
  if (!posts.length) {
    return layout({ title: '', path: '/', page: 'home', body: `<div class="col"><p class="empty">No posts yet.</p></div>` });
  }
  const first = posts.slice(0, INITIAL_POSTS);
  const manifest = JSON.stringify(posts.map((p) => p.url));
  return layout({
    title: '', path: '/', page: 'home',
    body: `<div class="col" id="scroll-list" data-loaded="${first.length}">
${first.map((p, i) => postArticle(p, { eager: i === 0, heading: i === 0 ? 'h1' : 'h2' })).join('\n')}
</div>
<div class="col scroll-end" id="scroll-end"><span id="scroll-status" class="label"></span></div>
<noscript><p class="col label">Turn on JavaScript to keep scrolling, or open the <a href="/archive/">Archive</a>.</p></noscript>
<script type="application/json" id="manifest">${manifest.replace(/</g, '\\u003c')}</script>`,
  });
}

const thumbCell = (p) => {
  const h = p.images[p.hero];
  return `    <li><a href="${p.url}"><img src="${p.url}${esc(h.thumb || h.file)}" alt="${esc(h.alt || `${weekLabel(p)}, ${p.year}`)}"${dims(h.tw || h.w, h.th || h.h)} loading="lazy" decoding="async"><span class="tag"><b>${esc(weekLabel(p))}</b> ${p.year}</span></a></li>`;
};

// FULL grid: every image of every week, newest week first, one week per row (12 across on wide screens, 3 across on phones).
// Each image links to that image inside its week's page.
const fullWeek = (p) => `  <div class="fg-week">
    <p class="fg-label"><b>${p.week}</b> <span>${p.year}</span></p>
    <ul class="fg-row">
${p.images.map((im, i) => `      <li><a href="${p.url}#img-${p.year}-${p.week}-${i + 1}"><img src="${p.url}${esc(im.thumb || im.file)}" alt="${esc(`Image ${i + 1}, ${weekLabel(p)} ${p.year}`)}"${dims(im.tw || im.w, im.th || im.h)} loading="lazy" decoding="async"></a></li>`).join('\n')}
    </ul>
  </div>`;

function archivePage(posts) {
  const full = `<div class="fullgrid">\n${posts.map(fullWeek).join('\n')}\n</div>`;
  const months = [];
  for (const p of posts) {
    const k = monthKey(p.date);
    let m = months[months.length - 1];
    if (!m || m.key !== k) { m = { key: k, label: monthLabel(p.date), items: [] }; months.push(m); }
    m.items.push(p);
  }
  const calendar = months.map((m) => `<section class="month">
  <h2 class="label">${esc(m.label)}</h2>
  <ul class="grid">
${m.items.map(thumbCell).join('\n')}
  </ul>
</section>`).join('\n');
  const empty = '<p class="empty">No posts yet.</p>';
  return layout({
    title: 'Archive', path: '/archive/', page: 'archive',
    body: `<div class="view view-grid">
  <div class="wide">${posts.length ? full : empty}</div>
</div>
<div class="view view-calendar">
  <div class="wide">${posts.length ? calendar : empty}</div>
</div>`,
  });
}

// ---------- V3 landing (hidden preview at /v3/) ----------
// A redesign being tried out live: a dense grid of every image, a preview above it, and the week's post
// opening in place with a zoom. Nothing on the site links here and the page asks not to be indexed.
// It reuses the same posts and the same image copies as the rest of the site; no V2 page is affected.
function v3Page(posts) {
  const years = [...new Set(posts.map((p) => p.year))].sort((a, b) => b - a);
  // Everything the post view needs, keyed "<year>-<week>". The grid only carries thumbnails.
  const manifest = {};
  for (const p of posts) {
    manifest[`${p.year}-${p.week}`] = {
      t: p.text ? paragraphs(p.text) : '',
      i: p.images.map((im) => {
        const big = (im.l || im.m || im).file;     // desktop copy: preview and post image share this file
        const small = (im.m || im.l || im).file;   // phone copy, used the same way on narrow screens
        const e = { u: p.url + big, w: im.w || 0, h: im.h || 0 };
        if (small !== big) e.s = p.url + small;
        const href = im.href ? im.href : im.href === false ? null : cfg.siteUrl && p.lens ? lensUrl(cfg.siteUrl + p.url + big) : null;
        if (href) e.l = href;
        return e;
      }),
    };
  }
  const section = (year) => `  <div class="year-section" data-year="${year}">
    <div class="year-header">${year}</div>
${posts.filter((p) => p.year === year).map((p) => `    <div class="week-row">
      <button type="button" class="week-num" data-k="${p.year}-${p.week}" title="Open week ${p.week} from the top"><b>${p.week}</b> <span>${p.year}</span></button>
      <ul class="week-images">
${p.images.map((im, i) => `        <li class="grid-cell"><img src="${p.url}${esc(im.thumb || im.file)}" alt="${esc(`Image ${i + 1}, ${weekLabel(p)} ${p.year}`)}"${dims(im.tw || im.w, im.th || im.h)} loading="lazy" decoding="async" data-k="${p.year}-${p.week}" data-n="${i + 1}"></li>`).join('\n')}
      </ul>
    </div>`).join('\n')}
  </div>`;

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${esc(cfg.name)} — V4 preview</title>
<meta name="robots" content="noindex, nofollow">
<meta name="color-scheme" content="dark light">
<meta name="theme-color" content="#000000">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="stylesheet" href="/v3.css">
<script>
/* Follow the device's own light or dark setting, unless this person has chosen one here.
   Runs before the page is painted, so there is no flash of the wrong theme. */
(function(){var d=document.documentElement,t=null;try{t=localStorage.getItem('theme');}catch(e){}
var sys=window.matchMedia&&matchMedia('(prefers-color-scheme: light)').matches?'light':'dark';
d.dataset.theme=(t==='light'||t==='dark')?t:sys;})();
</script>
</head>
<body>

<header class="site-head">
  <div class="site-desc">
    <span class="site-title">${esc(cfg.name)}</span>
    ${esc(cfg.blurb || 'Twelve images, once a week. No ads. No spam.')}
  </div>

  <div class="header-right">
    <div class="year-filters">
      <button type="button" class="active" data-filter="all" aria-pressed="true">ALL</button>
${years.map((y) => `      <button type="button" data-filter="${y}" aria-pressed="false">${y}</button>`).join('\n')}
    </div>
    <button type="button" class="theme-toggle">LIGHT</button>
  </div>
</header>

<!-- Appears on scroll up, hides on scroll down; TOP glides back to the start. -->
<div class="slimbar" id="slimbar">
  <button type="button" class="theme-toggle">LIGHT</button>
  <button type="button" class="slim-top" id="slimTop">TOP</button>
  <div class="year-filters">
    <button type="button" class="active" data-filter="all" aria-pressed="true">ALL</button>
${years.map((y) => `    <button type="button" data-filter="${y}" aria-pressed="false">${y}</button>`).join('\n')}
  </div>
</div>

<div class="preview-scrim" id="previewScrim"></div>
<div class="hover-preview" id="hoverPreview"><img id="previewImg" src="data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==" alt=""></div>

<div class="archive" id="archive">
${years.map(section).join('\n')}
</div>

<div class="v3-badge">V4 PREVIEW</div>

<div class="post-scrim" id="postScrim"></div>
<div class="post-view" id="postView" role="dialog" aria-label="Week" aria-hidden="true" tabindex="-1">
  <button type="button" class="post-back" id="postBack">&larr; ARCHIVE</button>
  <div class="post-inner">
    <h1 class="post-head" id="postHead"></h1>
    <div class="post-text" id="postText" hidden></div>
    <div class="post-stack" id="postStack"></div>
  </div>
</div>

<script type="application/json" id="v3data">${JSON.stringify(manifest).replace(/</g, '\\u003c')}</script>
<script src="/v3.js" defer></script>
</body>
</html>
`;
}

// ---------- V5 landing (hidden preview at /v5/) ----------
// V2's page, with V3's motion. The archive grid, the header and the scroll-up bar are V2's, down to the
// measurements; what V3 brought is that a week opens in place, zooming out of the thumbnail you clicked
// rather than loading a new page. There is no hover step on either a mouse or a finger: the phone's one
// gesture — touch a photo, go to it — is now the whole interaction, which is what lets the two layouts
// be one layout at two column counts.
function v5Page(posts) {
  const years = [...new Set(posts.map((p) => p.year))].sort((a, b) => b - a);
  const manifest = {};
  for (const p of posts) {
    manifest[`${p.year}-${p.week}`] = {
      t: p.text ? paragraphs(p.text) : '',
      i: p.images.map((im) => {
        const big = (im.l || im.m || im).file;
        const small = (im.m || im.l || im).file;
        const e = { u: p.url + big, w: im.w || 0, h: im.h || 0 };
        if (small !== big) e.s = p.url + small;
        const href = im.href ? im.href : im.href === false ? null : cfg.siteUrl && p.lens ? lensUrl(cfg.siteUrl + p.url + big) : null;
        if (href) e.l = href;
        return e;
      }),
    };
  }

  // The year sits in its own column and stays put while its weeks scroll past, until the next year
  // arrives and pushes it off. The week number travels with its own line of photos. On a phone there is
  // no room for a year column, so each week carries its year inline instead, as V2 did.
  // The blurb itself only shows on a phone (fg-text is display:none past 900px) — the desktop row is
  // one line per week and has no room for it, and tapping a photo already opens the week with its
  // writing at the top there. On a phone it reads as part of the grid and is itself a tap target: either
  // one opens the same place the week number does, the full week from the top.
  const week = (p) => `      <div class="fg-week" data-year="${p.year}">
        <button type="button" class="fg-label" data-k="${p.year}-${p.week}" aria-label="Open week ${p.week}, ${p.year}, from the top"><b><span class="fg-wk">Week </span>${p.week}</b> <span class="fg-yr">${p.year}</span></button>
${p.text ? `        <div class="fg-text" data-k="${p.year}-${p.week}" role="button" tabindex="0" aria-label="Open week ${p.week}, ${p.year}, from the top">\n${paragraphs(p.text)}\n        </div>\n` : ''}        <ul class="fg-row">
${p.images.map((im, i) => `          <li class="fg-cell"><img ${gridSrc(p, im)} tabindex="-1" role="button" alt="${esc(`Image ${i + 1}, ${weekLabel(p)} ${p.year}`)}"${dims(im.tw || im.w, im.th || im.h)} loading="lazy" decoding="async" data-k="${p.year}-${p.week}" data-n="${i + 1}"></li>`).join('\n')}
        </ul>
      </div>`;

  // The grid draws each photo inside a square about 110px across on a desktop and 120px on a phone. Drawing
  // the 700px thumbnails that small meant the browser shrank a screenful of large photos every time the
  // grid came back into view, which froze the flight home from a week for most of its length. The grid's
  // own copies are sized to the cell (see scripts/gridthumbs.mjs). They are described by their long side,
  // because that is the side that spans the cell, so the browser picks the copy that matches the cell.
  const gridSrc = (p, im) => {
    if (!im.g) return `src="${p.url}${esc(im.thumb || im.file)}"`;
    const long = (c) => Math.max(c.w, c.h);
    return `src="${p.url}${esc(im.g.file)}" srcset="${p.url}${esc(im.g.file)} ${long(im.g)}w, ${p.url}${esc(im.g2.file)} ${long(im.g2)}w" sizes="(min-width: 900px) calc((100vw - 150px) / 12), calc((100vw - 40px) / 3)"`;
  };

  const yearBlock = (y) => `  <section class="fg-year" data-year="${y}">
    <div class="fg-sticky" aria-hidden="true">${y}</div>
    <div class="fg-weeks">
${posts.filter((p) => p.year === y).map(week).join('\n')}
    </div>
  </section>`;

  // The page lands on the whole archive, so the left corner is a YEAR menu rather than a row of years:
  // ALL, then the years oldest to newest, made from the posts themselves, so a new year appears on its
  // own once it has a post. The same menu is in the header and in the scroll-up bar.
  const yearPick = `  <div class="year-pick">
    <button type="button" class="year-btn" aria-haspopup="true" aria-expanded="false">YEAR</button>
    <div class="years" hidden>
      <button type="button" class="active" data-filter="all" aria-pressed="true">ALL</button>
${[...years].sort().map((y) => `      <button type="button" data-filter="${y}" aria-pressed="false">${y}</button>`).join('\n')}
    </div>
  </div>`;

  // Light and dark as one small drawn icon that changes between them: the sun (a small circle with eight
  // rays) where the button would switch to light, the moon (just a larger circle) where it would switch to
  // dark. Each ray is drawn from its inner end outward, so switching to dark grows the rays out from the
  // circle, and switching to light draws them back in from their tips to nothing (see v5.css). The theme
  // is set before the first paint, so the icon arrives in the right state without animating.
  const themeToggle = `<button type="button" class="theme-toggle" aria-label="Switch theme"><svg class="ic" viewBox="0 0 16 16" aria-hidden="true"><circle class="ic-disc" cx="8" cy="8" r="5"/><line class="ic-ray" x1="12.40" y1="8.00" x2="14.60" y2="8.00"/><line class="ic-ray" x1="11.11" y1="11.11" x2="12.67" y2="12.67"/><line class="ic-ray" x1="8.00" y1="12.40" x2="8.00" y2="14.60"/><line class="ic-ray" x1="4.89" y1="11.11" x2="3.33" y2="12.67"/><line class="ic-ray" x1="3.60" y1="8.00" x2="1.40" y2="8.00"/><line class="ic-ray" x1="4.89" y1="4.89" x2="3.33" y2="3.33"/><line class="ic-ray" x1="8.00" y1="3.60" x2="8.00" y2="1.40"/><line class="ic-ray" x1="11.11" y1="4.89" x2="12.67" y2="3.33"/></svg></button>`;

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${esc(cfg.name)} — V5 preview</title>
<meta name="robots" content="noindex, nofollow">
<meta name="color-scheme" content="dark light">
<meta name="theme-color" content="#000000">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="stylesheet" href="/v5.css">
<script>
(function(){var d=document.documentElement,t=null;try{t=localStorage.getItem('theme');}catch(e){}
var sys=window.matchMedia&&matchMedia('(prefers-color-scheme: light)').matches?'light':'dark';
d.dataset.theme=(t==='light'||t==='dark')?t:sys;})();
</script>
</head>
<body>

<header class="site-head">
${yearPick}
  <span class="site-name"><span class="long">${esc(cfg.name)}</span><span class="short">${esc(cfg.short || cfg.name)}</span></span>
  ${themeToggle}
</header>

<!-- Appears on the way back up, hides on the way down; TOP glides to the start. -->
<div class="slimbar" id="slimbar">
${yearPick}
  <button type="button" class="slim-top" id="slimTop">TOP</button>
  ${themeToggle}
</div>

<main class="fullgrid" id="archive">
${years.map(yearBlock).join('\n')}
</main>

<div class="v5-badge">V5 PREVIEW</div>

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
<!-- The week's bar stands outside the week, so it does not fade with it: when the archive's bar is showing
     as a week opens, this one takes its place where it is (see v5.js, handBarTo*). -->
<div class="week-bar at-top" id="weekBar">
  <button type="button" class="post-back" id="postBack">&larr; ARCHIVE</button>
  ${themeToggle}
</div>

<script type="application/json" id="v5data">${JSON.stringify(manifest).replace(/</g, '\\u003c')}</script>
<script src="/v5.js" defer></script>
</body>
</html>
`;
}

// Sun (a small circle, eight rays) switches to light; moon (a larger plain circle) to dark. Each ray runs
// from the circle outward, so it grows out of it or draws back into it (see v5-final.css).
const rays = [0, 45, 90, 135, 180, 225, 270, 315].map((deg) => {
  const c = Math.cos((deg * Math.PI) / 180), s = Math.sin((deg * Math.PI) / 180), at = (r) => [(8 + r * c).toFixed(2), (8 + r * s).toFixed(2)];
  const [[x1, y1], [x2, y2]] = [at(4.4), at(6.6)];
  return `<line class="ic-ray" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"/>`;
}).join('');
const themeToggle = `<button type="button" class="theme-toggle" aria-label="Switch theme"><svg class="ic" viewBox="0 0 16 16" aria-hidden="true"><circle class="ic-disc" cx="8" cy="8" r="5"/>${rays}</svg></button>`;

// ---------- V5-FINAL (hidden preview at /v5-final/) ----------
// V5 rewritten clean: the same page, look and motion. The archive is V2's grid; touch a photo and its week
// opens in place, zooming out of the thumbnail. When this goes live it replaces v5Page.
function v5FinalPage(posts) {
  const years = [...new Set(posts.map((p) => p.year))].sort((a, b) => b - a);
  const key = (p) => `${p.year}-${p.week}`;

  // What the page script needs to open a week without loading a page: its writing, and each photo's
  // desktop (u) and phone (s) copies, size, and link (reverse-image search, or the week's own).
  const manifest = Object.fromEntries(posts.map((p) => [key(p), {
    t: p.text ? paragraphs(p.text) : '',
    i: p.images.map((im) => {
      const big = (im.l || im.m || im).file, small = (im.m || im.l || im).file;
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
<title>${esc(cfg.name)} — V5-FINAL preview</title>
<meta name="robots" content="noindex, nofollow">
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

<div class="bar slimbar" id="slimbar">
${yearPick}
  <button type="button" class="slim-top" id="slimTop">TOP</button>
  ${themeToggle}
</div>

<main class="fullgrid" id="archive">
${years.map(yearBlock).join('\n')}
</main>

<div class="v5-badge">V5-FINAL PREVIEW</div>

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
  <a class="year-pick back" href="/v5-final/">&larr; ARCHIVE</a>
  <a class="site-name back" href="/"><span class="long">${esc(cfg.name)}</span><span class="short">${esc(cfg.short || cfg.name)}</span></a>
  ${themeToggle}
</header>
<main class="lost">
  <h1>Not found.</h1>
  <p><a href="/">Home</a><a href="/v5-final/">Archive</a></p>
</main>
<script src="/theme.js" defer></script>
</body>
</html>
`;
}

// ---------- the weekly posting page (/post/) ----------
// A text box and 12 photo slots in order. Publishing is not connected yet (see static/post.js).
function composePage(posts) {
  const last = posts[0];
  const [year, week] = last ? (last.week >= 52 ? [last.year + 1, 1] : [last.year, last.week + 1]) : [new Date().getFullYear(), 1];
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
  <a class="year-pick back" href="/v5-final/">&larr; ARCHIVE</a>
  <span class="site-name">NEW POST</span>
  ${themeToggle}
</header>
<main class="compose">
  <div class="when">
    <label>Week <input id="week" type="number" min="1" max="53" value="${week}"></label>
    <label>Year <input id="year" type="number" min="2023" max="2100" value="${year}"></label>
  </div>
  <label class="field" for="text">Writing</label>
  <textarea id="text" rows="8" placeholder="Paste the week's text. A blank line starts a new paragraph."></textarea>
  <div class="field"><label for="pick">Photos</label><span id="count">0 of 12</span></div>
  <div class="drop" id="drop" tabindex="0">
    <input id="pick" type="file" accept="image/*" multiple hidden>
    <p>Drop the 12 photos here, or <button type="button" id="choose">choose them</button>.</p>
    <p class="hint">They are placed in file-name order. Drag one to move it.</p>
  </div>
  <ol class="slots" id="slots"></ol>
  <p class="status" id="status" role="status"></p>
  <button type="button" class="publish" id="publish" disabled>PUBLISH</button>
</main>
<script src="/theme.js" defer></script>
<script src="/post.js" defer></script>
</body>
</html>
`;
}

function postPage(p, newer, older) {
  const nav = (q, dir) => (q ? `<a href="${q.url}">${dir === 'older' ? '← ' : ''}${esc(weekLabel(q))}, ${q.year}${dir === 'newer' ? ' →' : ''}</a>` : '<span></span>');
  return layout({
    title: `${weekLabel(p)}, ${p.year}`, path: p.url, page: 'post', ogImage: p.url + (p.images[p.hero].thumb || p.images[p.hero].file),
    body: `<div class="col">
  <p class="back label"><a href="/archive/">← Archive</a></p>
${postArticle(p, { eager: true, heading: 'h1' })}
  <nav class="pager label" aria-label="Posts">
    ${nav(older, 'older')}
    ${nav(newer, 'newer')}
  </nav>
</div>`,
  });
}

// ---------- run ----------
fs.rmSync(dist, { recursive: true, force: true });
fs.mkdirSync(dist, { recursive: true });
copyDir(path.join(root, 'static'), dist);

const posts = loadPosts();
const seen = new Set();
for (const p of posts) { if (seen.has(p.url)) console.warn(`! duplicate post URL ${p.url}`); seen.add(p.url); }

write('index.html', homePage(posts));
write('archive/index.html', archivePage(posts));
write('v3/index.html', v3Page(posts));   // hidden redesign preview; nothing links to it
write('v5/index.html', v5Page(posts));   // the same, one step further back towards V2
write('post/index.html', composePage(posts));   // private weekly posting page
write('v5-final/index.html', v5FinalPage(posts));   // V5 rewritten clean
posts.forEach((p, i) => {
  write(`${p.url.slice(1)}index.html`, postPage(p, posts[i - 1], posts[i + 1]));
  for (const f of fs.readdirSync(p.dir)) {
    if (/\.(jpe?g|png|webp|gif|avif)$/i.test(f)) fs.copyFileSync(path.join(p.dir, f), path.join(dist, p.url.slice(1), f));
  }
});
write('404.html', notFoundPage());

console.log(`Built ${posts.length} post${posts.length === 1 ? '' : 's'}, ${posts.reduce((a, p) => a + p.images.length, 0)} images → dist/`);

