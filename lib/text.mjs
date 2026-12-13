// The week's writing, from text.txt to HTML paragraphs. Shared by the site build (build.mjs) and the
// newsletter functions (api/), so the site and the email always read the same.
//   A blank line starts a new paragraph.
//   A paragraph wrapped in asterisks (*like this*) is the italic, muted "preface" style used in a few early weeks.
//   [words](https://address) is a link (opens in a new tab); [words](/a/page/) and [words](mailto:me@x.com) open in the same tab.

export const esc = (s = '') => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export const paragraphs = (text) => String(text || '').replace(/\r\n/g, '\n').trim().split(/\n{2,}/).filter(Boolean).map((p) => {
  const pre = /^\*[^*]([\s\S]*[^*])?\*$/.test(p.trim());
  const body = pre ? p.trim().slice(1, -1) : p;
  const html = esc(body).replace(/\[([^\]\n]+)\]\((https?:\/\/[^\s)]+|\/[^\s)]*|mailto:[^\s)]+)\)/g, (m, label, url) => (url[0] === '/' || url[0] === 'm'
    ? `<a class="text-link" href="${url}">${label}</a>`
    : `<a class="text-link" href="${url}" target="_blank" rel="noopener">${label}</a>`));
  return `<p${pre ? ' class="preface"' : ''}>${html.replace(/\n/g, '<br>')}</p>`;
}).join('\n');

// Which issues are public. An issue.json may carry "status": "draft" | "scheduled" | "sent" (the /post/ page
// sets it). No status means an archive week from before /post/ existed: public. A scheduled week turns public
// once its send time has passed, so any rebuild after the email goes out shows it.
export const isLive = (meta, now = Date.now()) => !meta.status || meta.status === 'sent'
  || (meta.status === 'scheduled' && !!meta.sendAt && Date.parse(meta.sendAt) <= now);
