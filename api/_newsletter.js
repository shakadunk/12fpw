// The newsletter email: the week's title, its writing, then the 12 photos, each linking to the week on the site.
// Colourless on purpose: no text or background colours, so it follows each reader's light/dark mail setting.
// Every link and photo points at 12fpw.com addresses, which never change. (A test sent from a preview
// deployment passes that preview's address as opts.origin, so its photos show before 12fpw.com has them.)

export const SITE = 'https://12fpw.com';
// The postal address the law asks for in a newsletter's footer (Shaka, Dec 11, 2026).
export const ADDRESS = '12 Frames Per Week, 70 Forest Street, Boston, MA 02119';
const FONT = "-apple-system, BlinkMacSystemFont, 'SF Pro Text', 'Helvetica Neue', Helvetica, Arial, sans-serif";
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const absWith = (origin) => (u) => (/^(https?:|mailto:)/i.test(u) ? u : origin + (u.startsWith('/') ? u : '/' + u));
const tag = (u) => u + (u.includes('?') ? '&' : '?') + 'ref=email';   // arriving from an email: no subscribe popup

// The writing is HTML paragraphs (<p>, <a>, <br>); give them inline styles mail apps keep.
function styledText(html, abs) {
  return String(html || '')
    .replace(/<p class="preface">/g, '<p style="margin:0 0 1em;font-style:italic">')
    .replace(/<p>/g, '<p style="margin:0 0 1em">')
    .replace(/<a class="text-link" /g, '<a ')
    .replace(/<a href="([^"]+)"([^>]*)>/g, (_, href, rest) => `<a href="${esc(abs(href.replace(/&amp;/g, '&')))}"${rest.replace(/\s*style="[^"]*"/, '')} style="color:inherit;text-decoration:underline">`);
}
const plainText = (html, abs) => String(html || '')
  .replace(/<a [^>]*href="([^"]+)"[^>]*>(.*?)<\/a>/g, (_, href, words) => `${words} (${abs(href.replace(/&amp;/g, '&'))})`)
  .replace(/<\/p>\s*/g, '\n\n').replace(/<br\s*\/?>/g, '\n').replace(/<[^>]+>/g, '')
  .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").trim();

// issue: { year, week, text (HTML), images: [{ src }] } — src are site paths or full addresses.
// opts.unsubscribe: the reader's own link (Resend fills {{{RESEND_UNSUBSCRIBE_URL}}} in broadcasts).
// opts.address: the postal address for the footer (ADDRESS unless given). opts.subject: the subject line.
// opts.origin: where the photos and the week's page are (12fpw.com unless given).
export function renderIssue(issue, opts = {}) {
  const origin = (opts.origin || SITE).replace(/\/+$/, '');
  const abs = absWith(origin);
  const title = `Week ${issue.week} ${issue.year}`;
  const weekUrl = tag(`${origin}/${issue.year}/week-${issue.week}/`);
  const home = tag(origin + '/');
  const unsub = opts.unsubscribe || '{{{RESEND_UNSUBSCRIBE_URL}}}';
  const address = opts.address === undefined ? ADDRESS : opts.address;
  const photos = issue.images.map((im, i) => `<tr><td style="padding:0 0 14px"><a href="${esc(weekUrl)}" style="display:block"><img src="${esc(abs(im.src))}" width="560" alt="Image ${i + 1}, ${esc(title)}" style="display:block;width:100%;max-width:560px;height:auto;border:0"></a></td></tr>`).join('\n');

  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="color-scheme" content="light dark"><meta name="supported-color-schemes" content="light dark"><title>${esc(title)}</title></head>
<body style="margin:0;padding:0">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td align="center" style="padding:28px 20px 40px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:560px;font-family:${FONT}">
<tr><td align="center" style="padding:0 0 28px;font-size:12px;letter-spacing:.08em;text-transform:uppercase"><a href="${esc(home)}" style="color:inherit;text-decoration:none">12 Frames Per Week</a></td></tr>
<tr><td align="center" style="padding:0 0 24px;font-size:12px;letter-spacing:.08em;text-transform:uppercase">Week ${issue.week} <span style="opacity:.55">${issue.year}</span></td></tr>
${issue.text ? `<tr><td style="padding:0 0 18px;font-size:15px;line-height:1.7">${styledText(issue.text, abs)}</td></tr>` : ''}
${photos}
<tr><td align="center" style="padding:14px 0 0;font-size:13px;line-height:1.6"><a href="${esc(weekUrl)}" style="color:inherit;text-decoration:underline">See this week on 12fpw.com</a></td></tr>
<tr><td align="center" style="padding:28px 0 0;font-size:12px;line-height:1.6;opacity:.55">You're getting this because you joined the list at 12fpw.com.<br><a href="${esc(unsub)}" style="color:inherit;text-decoration:underline">Unsubscribe</a>${address ? `<br>${esc(address)}` : ''}</td></tr>
</table>
</td></tr></table>
</body></html>`;

  const text = `12 FRAMES PER WEEK

${title.toUpperCase()}

${plainText(issue.text, abs)}

${issue.images.map((im, i) => `Image ${i + 1}: ${abs(im.src)}`).join('\n')}

See this week on 12fpw.com: ${weekUrl}

You're getting this because you joined the list at 12fpw.com.
Unsubscribe: ${unsub}${address ? '\n' + address : ''}
`;
  return { subject: opts.subject || title, html, text };
}
