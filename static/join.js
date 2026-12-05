// Join the list: a small card over the page with an email field. Subscribe sends the address to
// /api/subscribe; on success the card says thanks and fades away. Esc, the X or a click outside closes it.
(() => {
  const wrap = document.getElementById('join');
  if (!wrap) return;
  const form = document.getElementById('joinForm');
  const input = form.querySelector('input');
  const btn = form.querySelector('button[type=submit]');
  const msg = form.querySelector('.join-msg');
  let lastFocus = null, closing = 0;

  const open = () => {
    clearTimeout(closing);
    lastFocus = document.activeElement;
    form.classList.remove('done'); msg.textContent = ''; btn.disabled = false;
    wrap.hidden = false;
    requestAnimationFrame(() => { wrap.classList.add('on'); input.focus({ preventScroll: true }); });
  };
  const close = () => {
    wrap.classList.remove('on');
    closing = setTimeout(() => { wrap.hidden = true; }, 220);
    if (lastFocus && lastFocus.focus) lastFocus.focus({ preventScroll: true });
  };

  document.addEventListener('click', (e) => {
    const a = e.target.closest('[data-join]');
    if (a) { e.preventDefault(); open(); }
  });
  wrap.addEventListener('click', (e) => { if (!e.target.closest('.join-card')) close(); });
  form.querySelector('.join-x').addEventListener('click', close);
  // While the card is open, Esc closes it and the archive's keys (arrows step weeks) stay out of the way.
  document.addEventListener('keydown', (e) => {
    if (wrap.hidden) return;
    if (e.key === 'Escape') { e.stopPropagation(); close(); }
    else if (e.key.startsWith('Arrow')) e.stopPropagation();
  }, true);

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const email = input.value.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { msg.textContent = 'That doesn’t look like an email address.'; input.focus(); return; }
    btn.disabled = true; msg.textContent = '';
    try {
      // Trailing slash: the site adds one to every address, so this skips a redirect.
      const r = await fetch('/api/subscribe/', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, website: form.elements.website.value }) });
      if (!r.ok) throw new Error(r.status);
      form.classList.add('done'); input.value = '';
      msg.innerHTML = '<span>Thank you for subscribing.</span> <span>A confirmation has been sent to your inbox.</span>';
      closing = setTimeout(close, 2800);   // long enough to read, then it fades
    } catch (_) {
      btn.disabled = false;
      msg.textContent = 'Something went wrong. Please try again in a moment.';
    }
  });

  // Back from the confirm link (/api/confirm/ sends people to /?joined=…): say how it went.
  const joined = new URLSearchParams(location.search).get('joined');
  if (joined) {
    history.replaceState(null, '', location.pathname + location.hash);
    open();
    if (joined === '1') {
      try { localStorage.setItem('fpw-joined', '1'); } catch (_) {}
      form.classList.add('done');
      msg.innerHTML = '<span>You’re on the list.</span> <span>Thank you for subscribing.</span>';
      closing = setTimeout(close, 2800);
    } else {
      msg.textContent = joined === 'expired' ? 'That link has expired. Enter your email for a new one.'
        : joined === 'error' ? 'Something went wrong. Please try again in a moment.'
        : 'That link didn’t work. Enter your email for a new one.';
    }
  }
})();
