// Local stand-in for the whole /post/ flow, for tests/post-flow/test_post_flow.py:
// serves the built site and the real api/ functions, with fake GitHub and Resend APIs behind them.
// A "commit" writes into a scratch copy of the site and rebuilds it, like a Vercel deploy.
//   node --preserve-symlinks tests/post-flow/server.mjs <scratch dir> <port>
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const work = path.resolve(process.argv[2] || '/tmp/postflow');
const port = Number(process.argv[3] || 4317);
const origin = `http://localhost:${port}`;

// scratch site: links to the repo's code, its own issues/ (links to the archive weeks, real folders for new ones)
fs.rmSync(work, { recursive: true, force: true });
fs.mkdirSync(path.join(work, 'issues'), { recursive: true });
for (const f of ['build.mjs', 'lib', 'static', 'site.config.json', 'package.json']) fs.symlinkSync(path.join(repo, f), path.join(work, f));
// archive weeks only: leave out the queue and any week made on /post/ (it has a status), so the test starts clean
for (const d of fs.readdirSync(path.join(repo, 'issues'))) {
  const meta = path.join(repo, 'issues', d, 'issue.json');
  if (!fs.existsSync(meta) || JSON.parse(fs.readFileSync(meta, 'utf8')).status) continue;
  fs.symlinkSync(path.join(repo, 'issues', d), path.join(work, 'issues', d));
}

let head = 'a'.repeat(40), building = Promise.resolve();
const build = (sha) => { building = building.then(() => new Promise((ok) => setTimeout(() => {
  execFileSync(process.execPath, ['--preserve-symlinks', '--preserve-symlinks-main', path.join(work, 'build.mjs')], { cwd: work, env: { ...process.env, VERCEL_GIT_COMMIT_SHA: sha }, stdio: 'ignore' });
  ok();
}, 1500))); };
build(head);

process.env.GITHUB_TOKEN = 'test'; process.env.GITHUB_API = `${origin}/gh`;
process.env.RESEND_API_KEY = 'test'; process.env.RESEND_API = `${origin}/rs`;
process.env.POST_PASSWORD = 'pw'; process.env.RESEND_SEGMENT_ID = 'seg-test';
process.env.VERCEL_ENV = 'preview'; process.env.VERCEL_GIT_COMMIT_REF = 'test'; process.env.CRON_SECRET = 'cron';

const log = { emails: [], broadcasts: [], deleted: [], commits: [] };
const drafts = new Map();   // broadcasts made but not sent: they reach nobody
const blobs = new Map(), trees = new Map(), commits = new Map();
const sha = () => crypto.randomBytes(20).toString('hex');
const body = (req) => new Promise((ok) => { const p = []; req.on('data', (c) => p.push(c)); req.on('end', () => ok(Buffer.concat(p))); });
const json = (res, code, data) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(data)); };

async function github(req, res, p, q) {
  const m = p.match(/^\/repos\/[^/]+\/[^/]+\/(.*)$/);
  const rest = m ? m[1] : '';
  if (req.method === 'GET' && rest.startsWith('contents/')) {
    const f = path.join(work, decodeURIComponent(rest.slice(9)));
    if (!fs.existsSync(f)) return json(res, 404, { message: 'Not Found' });
    if (fs.statSync(f).isDirectory()) return json(res, 200, fs.readdirSync(f).map((name) => ({ name, type: fs.statSync(path.join(f, name)).isDirectory() ? 'dir' : 'file' })));
    return json(res, 200, { content: fs.readFileSync(f).toString('base64') });
  }
  if (req.method === 'GET' && rest.startsWith('git/ref/heads/')) return json(res, 200, { object: { sha: head } });
  if (req.method === 'GET' && rest.startsWith('git/commits/')) return json(res, 200, { tree: { sha: 'tree-' + rest.slice(12) } });
  const b = req.method === 'GET' ? null : JSON.parse((await body(req)).toString() || 'null');
  if (rest === 'git/blobs') { const s = sha(); blobs.set(s, Buffer.from(b.content, 'base64')); return json(res, 201, { sha: s }); }
  if (rest === 'git/trees') { const s = sha(); trees.set(s, b.tree); return json(res, 201, { sha: s }); }
  if (rest === 'git/commits') { const s = sha(); commits.set(s, { tree: b.tree, message: b.message, parent: b.parents[0] }); return json(res, 201, { sha: s }); }
  if (req.method === 'PATCH' && rest.startsWith('git/refs/heads/')) {
    const c = commits.get(b.sha);
    if (!c || c.parent !== head) return json(res, 422, { message: 'Update is not a fast forward' });
    for (const t of trees.get(c.tree)) {
      const f = path.join(work, t.path);
      // never write or delete through a link into the real repo
      if (fs.existsSync(path.dirname(f)) && fs.lstatSync(path.dirname(f)).isSymbolicLink()) return json(res, 500, { message: 'would change the real repo' });
      if (t.sha === null) { fs.rmSync(f, { force: true }); continue; }
      fs.mkdirSync(path.dirname(f), { recursive: true });
      // an archive week is a link into the repo: never write through it
      if (fs.existsSync(path.dirname(f)) && fs.lstatSync(path.dirname(f)).isSymbolicLink()) return json(res, 500, { message: 'would write into the real repo' });
      fs.writeFileSync(f, t.content !== undefined ? t.content : blobs.get(t.sha));
    }
    head = b.sha;
    log.commits.push(c.message);
    build(head);
    return json(res, 200, { object: { sha: head } });
  }
  json(res, 404, { message: `stand-in has no ${req.method} ${rest}` });
}

async function resendApi(req, res, p) {
  const b = req.method === 'GET' || req.method === 'DELETE' ? null : JSON.parse((await body(req)).toString() || 'null');
  if (p === '/emails' && req.method === 'POST') { log.emails.push(b); return json(res, 200, { id: 'em-' + log.emails.length }); }
  if (p === '/broadcasts' && req.method === 'POST') { const id = 'br-' + sha().slice(0, 8); drafts.set(id, { id, ...b }); if (b.send) log.broadcasts.push(drafts.get(id)); return json(res, 200, { id }); }
  const s = p.match(/^\/broadcasts\/([^/]+)\/send$/);
  if (s && req.method === 'POST') {
    if (fs.existsSync(path.join(work, 'FAIL_SEND'))) return json(res, 500, { message: 'stand-in: send failed' });
    if (!drafts.has(s[1])) return json(res, 404, { message: 'no such broadcast' });
    log.broadcasts.push({ ...drafts.get(s[1]), send: true, ...b }); drafts.delete(s[1]); return json(res, 200, { id: s[1] });
  }
  const d = p.match(/^\/broadcasts\/([^/]+)$/);
  if (d && req.method === 'DELETE') { if (!drafts.delete(d[1])) log.deleted.push(d[1]); return json(res, 200, { id: d[1], deleted: true }); }
  json(res, 404, { message: 'no such route' });
}

// the real functions, called the way Vercel calls them
async function fn(req, res, file, q) {
  const mod = await import(pathToFileURL(file).href);
  const raw = /octet-stream/.test(req.headers['content-type'] || '');
  if (!raw && req.method !== 'GET') { const t = (await body(req)).toString(); if (/urlencoded/.test(req.headers['content-type'] || '')) req.body = Object.fromEntries(new URLSearchParams(t)); else { try { req.body = t ? JSON.parse(t) : {}; } catch { req.body = {}; } } }
  req.query = q;
  res.status = (c) => { res.statusCode = c; return res; };
  res.json = (d) => { if (!res.getHeader('Content-Type')) res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(d)); return res; };
  res.send = (d) => { res.end(d); return res; };
  await mod.default(req, res);
}

const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.jpg': 'image/jpeg', '.png': 'image/png', '.gif': 'image/gif', '.svg': 'image/svg+xml' };
const middleware = (await import(pathToFileURL(path.join(repo, 'middleware.js')).href)).default;

http.createServer(async (req, res) => {
  try {
    const u = new URL(req.url, origin);
    const p = u.pathname, q = Object.fromEntries(u.searchParams);
    if (p.startsWith('/gh/')) return await github(req, res, p.slice(3), q);
    if (p.startsWith('/rs/')) return await resendApi(req, res, p.slice(3));
    if (p === '/__log') return json(res, 200, { ...log, head });
    if (p === '/__built') { await building; return json(res, 200, { head }); }
    if (/^\/(post|api\/post)(\/|$)/.test(p)) {
      const r = await middleware(new Request(origin + req.url, { headers: { cookie: req.headers.cookie || '' } }));
      if (r) { res.writeHead(r.status, Object.fromEntries(r.headers)); return res.end(await r.text()); }
    }
    if (p.startsWith('/api/')) {
      const name = p.replace(/^\/api\//, '').replace(/\/$/, '');
      let file = path.join(repo, 'api', name + '.js');
      // vercel.json's rewrite: /api/post/<action>/ → /api/postaction/?action=<action>
      const rw = name.match(/^post\/([^/]+)$/);
      if (rw) { file = path.join(repo, 'api', 'postaction.js'); q.action = rw[1]; }
      if (!fs.existsSync(file) || path.basename(file).startsWith('_')) return json(res, 404, { error: 'no route' });
      return await fn(req, res, file, q);
    }
    let f = path.join(work, 'dist', decodeURIComponent(p));
    if (fs.existsSync(f) && fs.statSync(f).isDirectory()) f = path.join(f, 'index.html');
    if (!fs.existsSync(f)) { res.writeHead(404, { 'Content-Type': 'text/html' }); return res.end(fs.readFileSync(path.join(work, 'dist', '404.html'))); }
    res.writeHead(200, { 'Content-Type': types[path.extname(f)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    fs.createReadStream(f).pipe(res);
  } catch (e) {
    console.error(e);
    if (!res.headersSent) json(res, 500, { error: String(e.message || e) }); else res.end();
  }
}).listen(port, () => console.log(`post-flow stand-in on ${origin} (scratch: ${work})`));
