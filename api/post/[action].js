// Every /api/post/<action>/ address, in one function (Vercel's free plan allows 12 functions per deployment).
// The actions live in api/_actions/. The middleware keeps all of them, except login, behind the /post/ password.
import login from '../_actions/login.js';
import testEmail from '../_actions/test-email.js';
import upload from '../_actions/upload.js';
import save from '../_actions/save.js';
import queue from '../_actions/queue.js';
import preview from '../_actions/preview.js';
import send from '../_actions/send.js';
import cancel from '../_actions/cancel.js';
import discard from '../_actions/discard.js';

const actions = { login, 'test-email': testEmail, upload, save, queue, preview, send, cancel, discard };

export default async function handler(req, res) {
  const name = String((req.query || {}).action || '').replace(/\/+$/, '');
  const fn = Object.hasOwn(actions, name) && actions[name];
  if (!fn) { res.setHeader('Cache-Control', 'no-store'); return res.status(404).json({ error: 'no such action' }); }
  return fn(req, res);
}
