// Saving to the site's own GitHub repository, so a week from /post/ lives where every other week lives
// (issues/<year>-w<week>/). Each save is one commit; Vercel rebuilds the site from it within a minute or two.
// Needs GITHUB_TOKEN in Vercel: a fine-grained token for this one repository, Contents: read and write.
// The branch is the one this deployment was built from, so a preview branch never writes to main.

const API = process.env.GITHUB_API || 'https://api.github.com';   // GITHUB_API: only the local test stand-in sets it
export const REPO = `${process.env.VERCEL_GIT_REPO_OWNER || 'shakadunk'}/${process.env.VERCEL_GIT_REPO_SLUG || '12fpw'}`;
export const BRANCH = process.env.VERCEL_GIT_COMMIT_REF || 'main';
export const hasToken = () => !!process.env.GITHUB_TOKEN;

export async function gh(path, method = 'GET', body) {
  const r = await fetch(API + path, {
    method,
    headers: {
      Authorization: `Bearer ${process.env.GITHUB_TOKEN}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': '12fpw-post',
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  let data = null;
  try { data = await r.json(); } catch {}
  if (!r.ok) {
    const e = new Error(`GitHub ${method} ${path.split('?')[0]}: ${r.status} ${data && data.message ? data.message : ''}`.trim());
    e.status = r.status;
    throw e;
  }
  return data;
}

// A file's text on the branch (or at one exact commit: ref), or null if it isn't there.
export async function readText(path, ref = BRANCH) {
  try {
    const d = await gh(`/repos/${REPO}/contents/${path}?ref=${encodeURIComponent(ref)}`);
    return Buffer.from(d.content || '', 'base64').toString('utf8');
  } catch (e) { if (e.status === 404) return null; throw e; }
}

// The file names in a folder on the branch ([] if it isn't there).
export async function listDir(path) {
  try {
    const d = await gh(`/repos/${REPO}/contents/${path}?ref=${encodeURIComponent(BRANCH)}`);
    return Array.isArray(d) ? d.filter((f) => f.type === 'file').map((f) => f.name) : [];
  } catch (e) { if (e.status === 404) return []; throw e; }
}

// Store one file's bytes; returns its blob sha, to be placed by commit() later.
export async function putBlob(buf) {
  const d = await gh(`/repos/${REPO}/git/blobs`, 'POST', { content: Buffer.from(buf).toString('base64'), encoding: 'base64' });
  return d.sha;
}

// One commit on the branch. changes: [{ path, text } | { path, sha } | { path, remove: true }].
// build(head) may be given instead, to work out the changes from the latest state (it is called again if
// someone else committed in between). Reading at `head` makes check-and-change safe: the commit only lands if
// nothing has changed since what build read. If build throws, nothing is committed. Returns the new commit's sha.
export async function commit(message, changesOrBuild) {
  for (let attempt = 0; attempt < 3; attempt++) {
    const ref = await gh(`/repos/${REPO}/git/ref/heads/${encodeURIComponent(BRANCH)}`);
    const head = ref.object.sha;
    const changes = typeof changesOrBuild === 'function' ? await changesOrBuild(head) : changesOrBuild;
    if (!changes || !changes.length) return head;
    const base = await gh(`/repos/${REPO}/git/commits/${head}`);
    const tree = await gh(`/repos/${REPO}/git/trees`, 'POST', {
      base_tree: base.tree.sha,
      tree: changes.map((c) => c.remove ? { path: c.path, mode: '100644', type: 'blob', sha: null }
        : c.sha ? { path: c.path, mode: '100644', type: 'blob', sha: c.sha }
        : { path: c.path, mode: '100644', type: 'blob', content: c.text }),
    });
    const made = await gh(`/repos/${REPO}/git/commits`, 'POST', { message, tree: tree.sha, parents: [head] });
    try {
      await gh(`/repos/${REPO}/git/refs/heads/${encodeURIComponent(BRANCH)}`, 'PATCH', { sha: made.sha, force: false });
      return made.sha;
    } catch (e) {
      if (e.status !== 422 || attempt === 2) throw e;   // the branch moved on meanwhile: start again from the new head
    }
  }
}
