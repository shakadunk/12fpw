/* The weekly posting page (/post/).
   1. Write the week, drop in 12 photos (drag to reorder), press SAVE. A proof comes to Shaka's inbox right away, with an Approve and schedule button.
      The browser makes each photo's copies (desktop up to 2000px, phone 1200px, grid 240px and 480px),
      uploads them, and saves the week as a draft. Once the site has it (a minute or two), the test email
      goes to Shaka only.
   2. Look at the preview and the test, then Schedule (next Saturday 11:00 am Eastern is filled in) or Send now.
      Both ask once more before anything reaches the list. A scheduled send can be cancelled until its time. */
(() => {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const MAX = 12;
  const TZ = 'America/New_York';
  const slots = $('slots'), drop = $('drop'), pick = $('pick'), status = $('status');
  let files = [];        // the photos, in posting order
  let queue = [];        // weeks not sent yet (from /api/post/queue/)
  let ready = true;      // false until the GitHub key is set up in Vercel
  let busy = false;
  let audience = 'everyone on the list';   // set by /api/post/queue/: only Shaka on a preview
  let current = null;    // the week open in the panel: { slug, year, week, subject, status, sendAt }
  const known = JSON.parse(($('known') || {}).textContent || '[]');   // [year, week] of every week on the site

  const say = (el, t) => { el.textContent = t; };
  const pad = (n) => String(n).padStart(2, '0');
  const slugOf = (y, w) => `${y}-w${pad(w)}`;
  const post = (url, body) => fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
    .then(async (r) => ({ ok: r.ok, status: r.status, data: await r.json().catch(() => ({})) }));
  const why = (r) => r.status === 401 ? 'Signed out. Reload the page and enter the password.'
    : r.data && r.data.detail ? r.data.detail
    : r.data && r.data.error === 'no-github' ? "Publishing isn't switched on yet: the site needs its GitHub key (GITHUB_TOKEN in Vercel)."
    : r.data && r.data.error === 'no-list' ? "Sending to the list isn't switched on yet (RESEND_SEGMENT_ID in Vercel)."
    : `Something went wrong (${(r.data && r.data.error) || r.status}).`;
  addEventListener('beforeunload', (e) => { if (busy) { e.preventDefault(); e.returnValue = ''; } });

  // ---------- Eastern time ----------
  const partsET = (d) => Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: TZ, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', weekday: 'short' })
    .formatToParts(d).map((p) => [p.type, p.value]));
  const offsetET = (d) => { const p = partsET(d); return (Date.UTC(+p.year, p.month - 1, +p.day, +p.hour % 24, +p.minute) - Math.floor(d / 6e4) * 6e4) / 6e4; };
  // "2027-01-02T11:00" (Eastern wall time) → ISO
  function etToISO(local) {
    const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(local || '');
    if (!m) return null;
    const wall = Date.UTC(+m[1], m[2] - 1, +m[3], +m[4], +m[5]);
    let t = wall - offsetET(new Date(wall)) * 6e4;
    t = wall - offsetET(new Date(t)) * 6e4;
    return new Date(t).toISOString();
  }
  // The coming Saturday at 11:00 am Eastern (today if it's Saturday before 11), as a datetime-local value
  function nextSaturday() {
    const p = partsET(new Date());
    const dow = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(p.weekday);
    let add = (6 - dow + 7) % 7;
    if (add === 0 && +p.hour >= 11) add = 7;
    const d = new Date(Date.UTC(+p.year, p.month - 1, +p.day + add));
    return `${d.toISOString().slice(0, 10)}T11:00`;
  }
  const toLocalET = (iso) => { if (!iso) return ''; const p = partsET(new Date(iso)); return `${p.year}-${p.month}-${p.day}T${String(+p.hour % 24).padStart(2, '0')}:${p.minute}`; };
  const whenText = (iso) => new Intl.DateTimeFormat('en-US', { timeZone: TZ, weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }).format(new Date(iso));

  // ---------- the week number: the next free week ----------
  let picked = false;   // once Shaka types a week or year, leave them alone
  $('week').addEventListener('change', () => { picked = true; });
  $('year').addEventListener('change', () => { picked = true; });
  function defaultWeek() {
    if (picked) return subjectHint();
    const sat = nextSaturday().slice(0, 4);
    const year = Math.max(2027, +sat);   // 2027 starts again at Week 1 (Shaka, Dec 12, 2026)
    const used = [...known, ...queue.map((e) => [e.year, e.week])].filter(([y]) => y === year).map(([, w]) => w);
    $('year').value = year;
    $('week').value = used.length ? Math.max(...used) + 1 : 1;
    subjectHint();
  }
  const subjectHint = () => { $('subject').placeholder = `Week ${$('week').value} ${$('year').value}`; };
  $('week').addEventListener('input', subjectHint);
  $('year').addEventListener('input', subjectHint);

  // ---------- photos: add, order, remove ----------
  const byName = (a, b) => a.name.localeCompare(b.name, undefined, { numeric: true });
  function add(list) {
    const imgs = [...list].filter((f) => f.type.startsWith('image/') || /\.(heic|heif)$/i.test(f.name)).sort(byName);
    const room = MAX - files.length;
    files.push(...imgs.slice(0, room));
    say(status, imgs.length > room ? `Only 12 photos fit; ${imgs.length - room} left out.` : '');
    render();
  }
  let dragFrom = -1;
  function render() {
    for (const u of slots.querySelectorAll('img')) URL.revokeObjectURL(u.src);
    slots.textContent = '';
    for (let i = 0; i < MAX; i++) {
      const li = Object.assign(document.createElement('li'), { className: 'slot' });
      li.dataset.i = i;
      li.append(Object.assign(document.createElement('b'), { textContent: i + 1 }));
      if (files[i]) {
        const img = Object.assign(document.createElement('img'), { src: URL.createObjectURL(files[i]), alt: `Photo ${i + 1}: ${files[i].name}`, draggable: true });
        const x = Object.assign(document.createElement('button'), { type: 'button', textContent: '×', ariaLabel: `Remove photo ${i + 1}` });
        x.addEventListener('click', () => { if (!busy) { files.splice(i, 1); render(); } });
        li.append(img, x);
      }
      slots.append(li);
    }
    $('count').textContent = `${files.length} of ${MAX}`;
    $('publish').disabled = busy || files.length !== MAX || !ready;
  }
  slots.addEventListener('dragstart', (e) => {
    const li = e.target.closest('.slot');
    if (busy || !li || !e.target.matches('img')) return;
    dragFrom = +li.dataset.i;
    li.classList.add('dragging');
    e.dataTransfer.effectAllowed = 'move';
  });
  slots.addEventListener('dragover', (e) => {
    const li = e.target.closest('.slot');
    if (dragFrom < 0 || !li) return;
    e.preventDefault();
    for (const s of slots.children) s.classList.toggle('target', s === li);
  });
  slots.addEventListener('drop', (e) => {
    const li = e.target.closest('.slot');
    if (dragFrom < 0 || !li) return;
    e.preventDefault();
    e.stopPropagation();
    const to = Math.min(+li.dataset.i, files.length - 1);
    files.splice(to, 0, files.splice(dragFrom, 1)[0]);
    dragFrom = -1;
    render();
  });
  slots.addEventListener('dragend', () => { dragFrom = -1; render(); });
  drop.addEventListener('dragover', (e) => { if (dragFrom < 0) { e.preventDefault(); drop.classList.add('over'); } });
  drop.addEventListener('dragleave', () => drop.classList.remove('over'));
  drop.addEventListener('drop', (e) => { e.preventDefault(); drop.classList.remove('over'); if (!busy) add(e.dataTransfer.files); });
  $('choose').addEventListener('click', () => pick.click());
  drop.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick.click(); } });
  pick.addEventListener('change', () => { add(pick.files); pick.value = ''; });
  addEventListener('dragover', (e) => e.preventDefault());
  addEventListener('drop', (e) => { e.preventDefault(); if (!busy && e.dataTransfer.files.length) add(e.dataTransfer.files); });

  // ---------- making the copies, in the browser ----------
  async function decode(file) {
    try { return await createImageBitmap(file, { imageOrientation: 'from-image' }); } catch (_) {}
    const url = URL.createObjectURL(file);   // Safari decodes some files (HEIC) only through an <img>
    try {
      const img = new Image();
      img.src = url;
      await img.decode();
      return await createImageBitmap(img);
    } finally { URL.revokeObjectURL(url); }
  }
  // Draw the photo at w×h on black (like the archive's copies), halving step by step for a clean shrink
  function draw(src, w, h) {
    let cur = src, cw = src.width, ch = src.height;
    while (cw / 2 >= w && ch / 2 >= h) {
      const c = Object.assign(document.createElement('canvas'), { width: Math.round(cw / 2), height: Math.round(ch / 2) });
      const x = c.getContext('2d');
      x.imageSmoothingQuality = 'high';
      x.drawImage(cur, 0, 0, c.width, c.height);
      cur = c; cw = c.width; ch = c.height;
    }
    const out = Object.assign(document.createElement('canvas'), { width: w, height: h });
    const x = out.getContext('2d');
    x.fillStyle = '#000';
    x.fillRect(0, 0, w, h);
    x.imageSmoothingQuality = 'high';
    x.drawImage(cur, 0, 0, w, h);
    return out;
  }
  const jpeg = (canvas, q) => new Promise((ok, no) => canvas.toBlob((b) => (b ? ok(b) : no(new Error('encode'))), 'image/jpeg', q));
  const LIMIT = 4.2 * 1024 * 1024;   // one upload must stay under Vercel's 4.5 MB
  async function copies(file, n) {
    const bmp = await decode(file);
    const W = bmp.width, H = bmp.height;
    const out = [], meta = { w: W, h: H };
    const fit = (maxW) => { const w = Math.min(maxW, W); return [w, Math.max(1, Math.round(H * w / W))]; };
    const inside = (s) => { const k = Math.min(1, s / Math.max(W, H)); return [Math.max(1, Math.round(W * k)), Math.max(1, Math.round(H * k))]; };
    if (file.type === 'image/gif' && file.size <= LIMIT) {          // a GIF stays as it is (it may move)
      meta.file = `${n}.gif`; out.push([meta.file, file]);
    } else {
      const [w, h] = fit(2000);
      let q = 0.88, b = await jpeg(draw(bmp, w, h), q);
      while (b.size > LIMIT && q > 0.5) { q -= 0.08; b = await jpeg(draw(bmp, w, h), q); }
      meta.file = `${n}.jpg`; meta.w = w; meta.h = h; out.push([meta.file, b]);
      if (W > 1200) {
        const [mw, mh] = fit(1200);
        meta.m = { file: `${n}-m.jpg`, w: mw };
        out.push([meta.m.file, await jpeg(draw(bmp, mw, mh), 0.88)]);
      }
    }
    for (const [key, s] of [['g', 240], ['g2', 480]]) {
      const [gw, gh] = inside(s);
      meta[key] = { file: `${n}-${key}.jpg`, w: gw, h: gh };
      out.push([meta[key].file, await jpeg(draw(bmp, gw, gh), 0.82)]);
    }
    bmp.close && bmp.close();
    return { meta, out };
  }

  // ---------- 1. save the draft, wait for the site, send the test ----------
  async function waitForSite(sha, onTick) {
    const until = Date.now() + 6 * 60e3;
    while (Date.now() < until) {
      const b = await fetch(`/build.json?t=${Date.now()}`, { cache: 'no-store' }).then((r) => r.json()).catch(() => ({}));
      if (b.sha === sha) return true;
      onTick && onTick();
      await new Promise((r) => setTimeout(r, 6000));
    }
    return false;
  }
  async function sendTest(slug, el) {
    say(el, 'Sending the test…');
    const r = await post('/api/post/test-email/', { slug });
    say(el, r.ok ? `Test sent to ${r.data.to}. Check your inbox.` : `The test didn't send: ${why(r)}`);
    return r.ok;
  }

  $('publish').addEventListener('click', async () => {
    const year = +$('year').value, week = +$('week').value;
    if (!(year >= 2023 && week >= 1 && week <= 53)) return say(status, 'Check the week and year.');
    const slug = slugOf(year, week);
    const q = queue.find((e) => e.slug === slug);
    if (q && q.status === 'scheduled') return say(status, `Week ${week} ${year} is scheduled. Cancel the send first to change it.`);
    if (known.some(([y, w]) => y === year && w === week)) return say(status, `Week ${week} ${year} is already on the site. Check the week number.`);
    const plannedAt = etToISO($('planAt').value);
    if (!plannedAt) return say(status, 'Pick when it goes out.');
    if (Date.parse(plannedAt) < Date.now() + 5 * 60e3) return say(status, 'Pick a send time at least a few minutes from now.');
    busy = true; render(); closePanel();
    try {
      // copies and uploads, a few at a time
      const images = new Array(MAX), blobs = {};
      let made = 0, sent = 0, total = 0;
      const progress = () => say(status, `Preparing photos: ${made} of ${MAX} ready, ${sent}${total ? ` of ${total}` : ''} files uploaded…`);
      progress();
      const jobs = files.map((f, i) => async () => {
        const { meta, out } = await copies(f, pad(i + 1));
        images[i] = meta; made++; total += out.length; progress();
        for (const [name, blob] of out) {
          let r;
          for (let a = 0; a < 3; a++) {
            r = await fetch(`/api/post/upload/?name=${encodeURIComponent(`${slug}/${name}`)}`, { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: blob })
              .then(async (x) => ({ ok: x.ok, status: x.status, data: await x.json().catch(() => ({})) })).catch(() => ({ ok: false, status: 0, data: {} }));
            if (r.ok || r.status === 401 || r.status === 400 || r.status === 503) break;
          }
          if (!r.ok) throw new Error(`Photo ${i + 1} didn't upload. ${why(r)}`);
          blobs[name] = r.data.sha; sent++; progress();
        }
      });
      const run = async () => { while (jobs.length) await jobs.shift()(); };
      await Promise.all([run(), run(), run()]);

      say(status, 'Saving the draft…');
      const r = await post('/api/post/save/', { year, week, subject: $('subject').value.trim(), plannedAt, text: $('text').value, own: $('own').checked, images, blobs });
      if (!r.ok) throw new Error(`The draft wasn't saved. ${why(r)}`);
      await loadQueue();
      let dots = 0;
      say(status, 'Saved as a draft. Waiting for the site to pick it up (usually a minute or two)…');
      const live = await waitForSite(r.data.sha, () => say(status, `Saved as a draft. Waiting for the site to pick it up (usually a minute or two)${'.'.repeat(1 + (dots++ % 3))}`));
      if (!live) say(status, 'Saved as a draft, but the site is slow to update. Wait a minute, then open the week under "In progress".');
      else {
        say(status, '');
        openWeek(slug, 'Saved. Sending the proof to your inbox…');
        const t = await post('/api/post/test-email/', { slug });
        panelSay(t.ok ? `Saved. The proof went to ${t.data.to}. Approve it there, or schedule it here.` : `Saved, but the proof didn't send (${why(t)}). Use "Send me another proof".`);
      }
    } catch (e) {
      say(status, e.message || String(e));
    } finally {
      busy = false; render();
    }
  });

  // ---------- 2. the open week: schedule or send, the email preview, test again ----------
  // While a week is open, it has the page to itself (the writing form is hidden), sending choices first.
  const panelSay = (t) => say($('issueStatus'), t);
  function openWeek(slug, note) {
    const e = queue.find((x) => x.slug === slug);
    if (!e) return;
    current = e;
    $('compose').hidden = true;
    $('queueBox').hidden = true;
    $('issue').hidden = false;
    say($('issueTitle'), e.subject || `Week ${e.week} ${e.year}`);
    say($('issueState'), e.status === 'scheduled' ? `Scheduled to go out ${whenText(e.sendAt)} (Eastern)` : 'Draft · not sent to anyone yet');
    $('issueState').classList.toggle('on', e.status === 'scheduled');
    $('preview').src = `/api/post/preview/?slug=${slug}&t=${Date.now()}`;
    $('approve').hidden = e.status !== 'draft';
    $('queuedRow').hidden = e.status !== 'scheduled';
    $('discard').hidden = e.status !== 'draft';
    $('sendAt').value = toLocalET(e.plannedAt || e.sendAt) || $('sendAt').value || nextSaturday();
    $('timeRow').hidden = true; $('changeTime').hidden = false;
    hideConfirm();
    labelLater();
    panelSay(note || '');
    scrollTo({ top: 0, behavior: 'smooth' });
  }
  function closePanel() {
    current = null;
    $('issue').hidden = true;
    $('preview').removeAttribute('src');
    $('compose').hidden = false;
    $('queueBox').hidden = !queue.length;
  }
  $('closeIssue').addEventListener('click', closePanel);
  $('testAgain').addEventListener('click', async () => {
    if (!current) return;
    $('testAgain').disabled = true;
    await sendTest(current.slug, $('issueStatus'));
    $('testAgain').disabled = false;
  });

  const laterISO = () => etToISO($('sendAt').value);
  function labelLater() {
    const at = laterISO();
    $('goLater').textContent = at ? `SCHEDULE · ${whenText(at).toUpperCase()}` : 'SCHEDULE';
  }
  $('sendAt').addEventListener('input', labelLater);
  $('changeTime').addEventListener('click', () => { $('timeRow').hidden = false; $('changeTime').hidden = true; $('sendAt').focus(); });

  // Every step that reaches subscribers, or can't be undone, asks once in plain words first
  let pending = null;
  function ask(kind, text, yes) {
    pending = kind;
    say($('confirmText'), text);
    $('yes').textContent = yes;
    $('confirm').hidden = false;
    $('approve').hidden = $('queuedRow').hidden = true;
    panelSay('');
    $('confirm').scrollIntoView({ behavior: 'smooth', block: 'center' });
  }
  function hideConfirm() {
    pending = null;
    $('confirm').hidden = true;
    if (current) { $('approve').hidden = current.status !== 'draft'; $('queuedRow').hidden = current.status !== 'scheduled'; }
  }
  $('no').addEventListener('click', hideConfirm);
  $('goLater').addEventListener('click', () => {
    const at = laterISO();
    if (!at) { $('timeRow').hidden = false; $('changeTime').hidden = true; return panelSay('Pick a day and time.'); }
    if (Date.parse(at) < Date.now() + 3 * 60e3) { $('timeRow').hidden = false; $('changeTime').hidden = true; return panelSay('Pick a time at least a few minutes from now, or use Send now.'); }
    ask('later', `Send ${current.subject || 'this week'} to ${audience} on ${whenText(at)} (Eastern)? You can cancel until then.`, 'YES, SCHEDULE IT');
  });
  $('goNow').addEventListener('click', () => ask('now', `Send ${current.subject || 'this week'} to ${audience} right now? This can’t be undone.`, 'YES, SEND IT NOW'));
  $('unschedule').addEventListener('click', () => ask('cancel', 'Cancel this send? It goes back to being a draft and nobody gets it.', 'YES, CANCEL THE SEND'));
  const askDelete = () => ask('discard', `Delete the draft “${current.subject || 'this week'}” and its photos? Nothing has been sent. This can’t be undone here.`, 'YES, DELETE IT');
  $('discard').addEventListener('click', askDelete);

  $('yes').addEventListener('click', async () => {
    if (!current || !pending) return;
    const kind = pending, slug = current.slug;
    $('yes').disabled = $('no').disabled = true;
    say($('confirmText'), { later: 'Scheduling…', now: 'Sending…', cancel: 'Cancelling…', discard: 'Deleting…' }[kind]);
    let r;
    if (kind === 'later' || kind === 'now') r = await post('/api/post/send/', { slug, at: kind === 'later' ? laterISO() : null });
    else r = await post(`/api/post/${kind === 'cancel' ? 'cancel' : 'discard'}/`, { slug });
    $('yes').disabled = $('no').disabled = false;
    hideConfirm();
    if (!r.ok) return panelSay(why(r));
    await loadQueue();
    if (kind === 'later') return openWeek(slug, `Done. It goes out ${whenText(r.data.sendAt)} and shows up on the site after that.`);
    if (kind === 'cancel') return openWeek(slug, 'Cancelled. It’s a draft again: schedule it, send it now, or go back to the writing to change it and save again.');
    closePanel();
    picked = false; defaultWeek();
    say(status, kind === 'now' ? `Sent to the list. Week ${+slug.slice(6)} ${slug.slice(0, 4)} will be on the site in a minute or two.` : 'Draft deleted.');
  });

  // ---------- the list of weeks in progress ----------
  async function loadQueue() {
    const r = await fetch('/api/post/queue/', { cache: 'no-store' }).then(async (x) => ({ ok: x.ok, status: x.status, data: await x.json().catch(() => ({})) })).catch(() => ({ ok: false, status: 0, data: {} }));
    if (!r.ok) { say(status, r.status === 401 ? 'Signed out. Reload the page and enter the password.' : 'Couldn’t load the weeks in progress.'); return; }
    ready = r.data.ready !== false;
    queue = r.data.queue || [];
    if (r.data.audience) audience = r.data.audience;
    if (!ready) say(status, "Publishing isn't switched on yet: the site needs its GitHub key (GITHUB_TOKEN in Vercel). Everything else on this page works.");
    const ul = $('queue');
    ul.textContent = '';
    for (const e of queue) {
      const li = document.createElement('li');
      const b = Object.assign(document.createElement('button'), { type: 'button', className: 'q-open' });
      b.append(Object.assign(document.createElement('span'), { textContent: e.subject || `Week ${e.week} ${e.year}` }),
        Object.assign(document.createElement('span'), { className: 'q-state', textContent: e.status === 'scheduled' ? `Scheduled · ${whenText(e.sendAt)}` : 'Draft' }));
      b.addEventListener('click', () => openWeek(e.slug));
      li.append(b);
      if (e.status === 'draft') {   // a scheduled week has to be cancelled first
        const d = Object.assign(document.createElement('button'), { type: 'button', className: 'text-btn q-delete', textContent: 'Delete' });
        d.setAttribute('aria-label', `Delete the draft ${e.subject || `Week ${e.week} ${e.year}`}`);
        d.addEventListener('click', () => { openWeek(e.slug); if (current && current.slug === e.slug) askDelete(); });
        li.append(d);
      }
      ul.append(li);
    }
    $('queueBox').hidden = !queue.length || !$('issue').hidden;
    render();
  }

  render();
  $('planAt').value = nextSaturday();
  defaultWeek();
  loadQueue().then(defaultWeek);
  fetch('/api/release/', { cache: 'no-store' }).catch(() => {});   // a scheduled week whose time has passed goes onto the site
})();
