// Locks /post/ and its functions behind the password (see api/_post-auth.js).
// Without a valid session: /post/ shows a password box, /api/post/* answers 401. The login itself stays open.
import { validSession, sessionFrom } from './api/_post-auth.js';

export const config = { matcher: ['/post', '/post/:path*', '/api/post/:path*'] };

const LOGIN = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>12 Frames Per Week</title>
<meta name="robots" content="noindex, nofollow">
<meta name="color-scheme" content="dark light">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="stylesheet" href="/v5-final.css">
<script>
(function(){var d=document.documentElement,t=null;try{t=localStorage.getItem('theme');}catch(e){}
d.dataset.theme=t==='light'||t==='dark'?t:matchMedia('(prefers-color-scheme: light)').matches?'light':'dark';})();
</script>
<style>
.gate { min-height: 70vh; display: flex; align-items: center; justify-content: center; padding: 24px; }
.gate form { width: min(300px, 100%); display: flex; flex-direction: column; align-items: center; gap: 14px; }
.gate input { width: 100%; height: 38px; padding: 0 10px; font: inherit; font-size: 16px; text-align: center; color: var(--fg); background: transparent; border: 1px solid var(--line); border-radius: 0; }
.gate input:focus { outline: none; border-color: var(--mute); }
.gate button { height: 34px; padding: 0 18px; font: inherit; font-size: 12px; letter-spacing: .08em; text-transform: uppercase; color: var(--bg); background: var(--fg); border: 0; cursor: pointer; }
.gate p { min-height: 1.4em; font-size: 13px; color: var(--mute); }
</style>
</head>
<body>
<header class="site-head">
  <a class="year-pick back" href="/" style="color:var(--fg);text-decoration:none">&larr; ARCHIVE</a>
  <span class="site-name">NEW POST</span>
  <span></span>
</header>
<main class="gate">
  <form id="f">
    <input id="pw" type="password" autocomplete="current-password" placeholder="Password" aria-label="Password" autofocus required>
    <button type="submit">ENTER</button>
    <p id="msg" role="status"></p>
  </form>
</main>
<script>
document.getElementById('f').addEventListener('submit', async function (e) {
  e.preventDefault();
  var msg = document.getElementById('msg'), b = this.querySelector('button');
  b.disabled = true; msg.textContent = '';
  try {
    var r = await fetch('/api/post/login/', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: document.getElementById('pw').value }) });
    if (r.ok) { location.reload(); return; }
    msg.textContent = r.status === 401 ? 'That isn\\'t it.' : 'Something went wrong. Try again.';
  } catch (_) { msg.textContent = 'Something went wrong. Try again.'; }
  b.disabled = false;
});
</script>
</body>
</html>`;

export default function middleware(request) {
  const path = new URL(request.url).pathname.replace(/\/+$/, '');
  if (path === '/api/post/login') return;                          // the login itself
  if (validSession(sessionFrom(request.headers.get('cookie')))) return;   // signed in: carry on
  const headers = { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow' };
  if (path.startsWith('/api/')) return Response.json({ error: 'locked' }, { status: 401, headers });
  return new Response(LOGIN, { status: 401, headers: { ...headers, 'Content-Type': 'text/html; charset=utf-8' } });
}
