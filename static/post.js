/* The weekly posting page: 12 photo slots in order, drag to reorder. Publishing is not connected yet. */
(() => {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const MAX = 12;
  const slots = $('slots'), drop = $('drop'), pick = $('pick'), status = $('status');
  let files = [];   // the photos, in posting order

  // A batch lands in file-name order (12 before 2 would be wrong, so numbers compare as numbers)
  const byName = (a, b) => a.name.localeCompare(b.name, undefined, { numeric: true });
  function add(list) {
    const imgs = [...list].filter((f) => f.type.startsWith('image/')).sort(byName);
    const room = MAX - files.length;
    files.push(...imgs.slice(0, room));
    status.textContent = imgs.length > room ? `Only 12 photos fit; ${imgs.length - room} left out.` : '';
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
        x.addEventListener('click', () => { files.splice(i, 1); render(); });
        li.append(img, x);
      }
      slots.append(li);
    }
    $('count').textContent = `${files.length} of ${MAX}`;
    $('publish').disabled = true;   // not connected yet
    if (!status.textContent) status.textContent = "Publishing isn't connected yet; this page is the form.";
  }

  // Reordering: drag a photo onto another slot and it takes that place, the rest shift along
  slots.addEventListener('dragstart', (e) => {
    const li = e.target.closest('.slot');
    if (!li || !e.target.matches('img')) return;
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
    e.stopPropagation();   // a reorder, not new files
    const to = Math.min(+li.dataset.i, files.length - 1);
    files.splice(to, 0, files.splice(dragFrom, 1)[0]);
    dragFrom = -1;
    render();
  });
  slots.addEventListener('dragend', () => { dragFrom = -1; render(); });

  // Adding photos: drop them anywhere on the box, or choose them
  drop.addEventListener('dragover', (e) => { if (dragFrom < 0) { e.preventDefault(); drop.classList.add('over'); } });
  drop.addEventListener('dragleave', () => drop.classList.remove('over'));
  drop.addEventListener('drop', (e) => { e.preventDefault(); drop.classList.remove('over'); add(e.dataTransfer.files); });
  $('choose').addEventListener('click', () => pick.click());
  drop.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick.click(); } });
  pick.addEventListener('change', () => { add(pick.files); pick.value = ''; });
  // Dropping on the page outside the box must not make the browser open the photo
  addEventListener('dragover', (e) => e.preventDefault());
  addEventListener('drop', (e) => { e.preventDefault(); if (e.dataTransfer.files.length) add(e.dataTransfer.files); });

  render();

  // Test email: one archive week, as the newsletter, to Shaka only (the function fixes the address)
  const testBtn = $('sendTest'), testStatus = $('testStatus');
  testBtn.addEventListener('click', async () => {
    testBtn.disabled = true;
    testStatus.textContent = 'Sending…';
    try {
      const r = await fetch('/api/post/test-email/', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ week: $('testWeek').value }) });
      const d = await r.json().catch(() => ({}));
      testStatus.textContent = r.ok ? `Sent to ${d.to}. Check your inbox (and spam, the first time).`
        : r.status === 401 ? 'Signed out. Reload the page and enter the password.'
        : `Didn't send (${d.error || r.status}${d.detail ? ': ' + d.detail : ''}).`;
    } catch (_) { testStatus.textContent = "Didn't send: no connection."; }
    testBtn.disabled = false;
  });
})();
