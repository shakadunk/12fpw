/* V5-FINAL (hidden preview at /v5-final/): V5 rewritten clean, same look and feel.
   The archive is V2's page. Touch or click a photo and its week opens in place, the photo zooming out of
   its thumbnail; leave, and it flies home. One gesture at every width. */
(() => {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const $$ = (sel) => [...document.querySelectorAll(sel)];
  let data;
  try { data = JSON.parse($('weeks').textContent); } catch { return; }

  const html = document.documentElement;
  const archive = $('archive'), view = $('postView'), scrim = $('postScrim'), stack = $('postStack');
  const head = $('postHead'), text = $('postText'), slimbar = $('slimbar'), weekBar = $('weekBar');
  const siteHead = document.querySelector('.site-head');
  const wide = matchMedia('(min-width: 720px)');
  const mouse = matchMedia('(hover: hover) and (pointer: fine)');
  const still = matchMedia('(prefers-reduced-motion: reduce)');
  const lightOS = matchMedia('(prefers-color-scheme: light)');
  const reflow = (el) => void el.offsetWidth;

  // The page places the grid itself for the flight home; a browser restoring its own scroll on Back
  // afterwards would move the grid out from under the landing photo.
  if ('scrollRestoration' in history) history.scrollRestoration = 'manual';

  // The flight and the week's photo share one file per width, so the zoom never re-downloads or pops.
  const bigOf = (im) => (wide.matches ? im.u : im.s || im.u);
  const imageOf = (thumb) => data[thumb.dataset.k]?.i[thumb.dataset.n - 1];
  const thumbFor = (key, n) => document.querySelector(`.fg-cell img[data-k="${key}"][data-n="${n}"]`);

  // ---------- theme ----------
  // Follows the device unless chosen here; choosing the device's own setting clears the override.
  const toggles = $$('.theme-toggle');
  const osTheme = () => (lightOS.matches ? 'light' : 'dark');
  const savedTheme = () => { try { const t = localStorage.getItem('theme'); return t === 'light' || t === 'dark' ? t : null; } catch { return null; } };
  function paintTheme() {
    const dark = html.dataset.theme !== 'light';
    for (const t of toggles) t.setAttribute('aria-label', dark ? 'Switch to light theme' : 'Switch to dark theme');
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#000000' : '#ffffff');
  }
  let fadeTimer = 0;
  function setTheme(next) {
    const apply = () => { html.dataset.theme = next; paintTheme(); };
    if (still.matches) return apply();
    // One crossfade of the whole page drawn by the browser; fading each element's colours repaints everything
    // every frame. But not over an open week: Safari's picture of the week keeps the old text colour, which
    // then catches up a beat late. Only the week and its bar are on screen then, so just their colours fade.
    // window.__noViewTransition lets the tests exercise the fallback.
    const week = view.classList.contains('open');
    if (!week && document.startViewTransition && !window.__noViewTransition) { document.startViewTransition(apply); return; }
    const cls = week ? 'week-fading' : 'theme-fading';
    html.classList.remove('week-fading', 'theme-fading');
    html.classList.add(cls);
    clearTimeout(fadeTimer);
    fadeTimer = setTimeout(() => html.classList.remove(cls), 650);
    apply();
  }
  for (const t of toggles) {
    t.addEventListener('click', () => {
      const next = html.dataset.theme === 'dark' ? 'light' : 'dark';
      setTheme(next);
      try { if (next === osTheme()) localStorage.removeItem('theme'); else localStorage.setItem('theme', next); } catch {}
    });
  }
  lightOS.addEventListener('change', () => { if (!savedTheme()) setTheme(osTheme()); });
  paintTheme();

  // ---------- YEAR menu ----------
  // In the header and again in the scroll-up bar, so a choice marks both. The label names the year shown.
  const picks = $$('.year-pick');
  let menuOpenedAt = 0;
  const setMenu = (pick, on) => {
    pick.querySelector('.years').hidden = !on;
    pick.querySelector('.year-btn').setAttribute('aria-expanded', on);
  };
  const closeYears = (except) => { for (const p of picks) if (p !== except) setMenu(p, false); };
  for (const p of picks) {
    p.querySelector('.year-btn').addEventListener('click', (e) => {
      e.stopPropagation();
      const opening = p.querySelector('.years').hidden;
      closeYears(p);
      setMenu(p, opening);
      menuOpenedAt = scrollY;
    });
  }
  document.addEventListener('click', (e) => { if (!e.target.closest('.year-pick')) closeYears(); });
  // Only a real scroll closes it: a page still settling (iPhone momentum) must not shut it as it opens.
  addEventListener('scroll', () => { if (Math.abs(scrollY - menuOpenedAt) > 60) closeYears(); }, { passive: true });
  for (const b of $$('.years button')) {
    b.addEventListener('click', () => {
      const f = b.dataset.filter;
      for (const x of $$('.years button')) { x.classList.toggle('active', x.dataset.filter === f); x.setAttribute('aria-pressed', x.dataset.filter === f); }
      for (const x of $$('.year-btn')) x.textContent = f === 'all' ? 'YEAR' : f;
      closeYears();
      for (const s of $$('.fg-year')) s.style.display = f === 'all' || s.dataset.year === f ? '' : 'none';
    });
  }

  // ---------- the bars ----------
  // The archive's scroll-up bar and the week's bar have the same manners: in on the way up; on the way down
  // they linger (longer on a desktop), then slide away; a resting mouse holds them.
  function autoBar(el, { scroller, y, top, atTop, tick, firstDown, leaveHides }) {
    let lastY = y(), timer = 0, pending = false, over = false, ticking = false;
    const cancel = () => { clearTimeout(timer); timer = 0; pending = false; };
    const show = () => { cancel(); el.classList.add('show'); };
    const hide = () => { cancel(); el.classList.remove('show'); };
    const later = () => {
      if (timer || !el.classList.contains('show')) return;
      pending = true;
      timer = setTimeout(() => { timer = 0; if (!over && y() > top()) hide(); }, wide.matches ? 1800 : 1400);
    };
    el.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse') { over = true; clearTimeout(timer); timer = 0; } });
    el.addEventListener('pointerleave', (e) => {
      if (e.pointerType !== 'mouse') return;
      over = false;
      if (pending || (leaveHides && y() > top())) later();
    });
    scroller.addEventListener('scroll', () => {
      if (ticking) return;
      ticking = true;
      requestAnimationFrame(() => {
        ticking = false;
        const cur = y(), dy = cur - lastY;
        tick?.(cur);
        if (cur <= top()) { atTop(); lastY = cur; return; }
        if (Math.abs(dy) < 6) return;   // ignore tiny movements
        if (dy < 0) show();
        else if (firstDown?.()) later();
        else if (over) pending = true;
        else later();
        lastY = cur;
      });
    }, { passive: true });
    return {
      show, hide,
      cancel() { clearTimeout(timer); timer = 0; },
      sync() { lastY = y(); },
      // At once, no slide or fade, frost included: one bar handing over to the other in place.
      now(on) { cancel(); el.classList.add('snap'); el.classList.toggle('show', on); reflow(el); el.classList.remove('snap'); lastY = y(); },
    };
  }

  // The archive's bar: hidden while the header itself is on screen. The first time you scroll down from the
  // top it slides in briefly and leaves again, so you learn it is there.
  let hinted = false;
  const topZone = () => siteHead.offsetHeight;
  const slim = autoBar(slimbar, {
    scroller: window, y: () => scrollY, top: topZone,
    atTop: () => slim.hide(),
    firstDown() {
      if (hinted || slimbar.classList.contains('show')) return false;
      hinted = true;
      slimbar.classList.add('show');
      return true;
    },
  });

  // The week's bar: always in at the top of the week, and clear there (nothing under it to frost, and the
  // feather would blur the title).
  const WEEK_TOP = 40;
  const week = autoBar(weekBar, {
    scroller: view, y: () => view.scrollTop, top: () => WEEK_TOP,
    atTop: () => week.show(),
    tick: (cur) => weekBar.classList.toggle('at-top', cur <= WEEK_TOP),
    leaveHides: true,
  });

  // Handing over between the two: if the archive's bar is in as a week opens, the week's bar takes its place
  // in the same frame, frosted like it, so the band and the theme icon never move; only YEAR becomes
  // ← ARCHIVE. Otherwise the week's bar fades in with the week. Leaving is the mirror image.
  let barTimer = 0;
  function barsOpen() {
    clearTimeout(barTimer);
    weekBar.classList.remove('leaving');
    if (weekBar.classList.contains('live')) {
      week.show();
    } else if (slimbar.classList.contains('show')) {
      weekBar.classList.remove('at-top');
      weekBar.classList.add('live');
      week.now(true);
      slim.now(false);
    } else {
      weekBar.classList.add('at-top');
      week.now(true);
      weekBar.classList.add('arriving', 'live');
      barTimer = setTimeout(() => weekBar.classList.remove('arriving'), 600);
    }
    // A frame later, once the week has scrolled to its photo, so that move is not read as scrolling down
    requestAnimationFrame(() => { week.sync(); weekBar.classList.toggle('at-top', view.scrollTop <= WEEK_TOP); });
  }
  function barsClose() {
    clearTimeout(barTimer);
    week.cancel();
    weekBar.classList.remove('arriving');
    if (!weekBar.classList.contains('live')) return;
    if (weekBar.classList.contains('show') && scrollY > topZone()) {
      slim.now(true);   // the archive's bar is back in the same frame, where this one was
      weekBar.classList.add('snap');
      weekBar.classList.remove('live', 'show');
      reflow(weekBar);
      weekBar.classList.remove('snap');
    } else {
      weekBar.classList.add('leaving');
      weekBar.classList.remove('live');
      barTimer = setTimeout(() => weekBar.classList.remove('leaving', 'show'), 600);
    }
  }

  // TOP glides back up rather than jumping, so you keep your bearings; any wheel, touch, key or press stops it.
  let glide = 0;
  const stopGlide = () => { cancelAnimationFrame(glide); glide = 0; };
  for (const ev of ['wheel', 'touchstart', 'keydown', 'mousedown']) addEventListener(ev, stopGlide, { passive: true });
  $('slimTop').addEventListener('click', () => {
    const from = scrollY;
    if (from <= 0) return;
    if (still.matches) return scrollTo(0, 0);
    const dur = Math.min(1400, Math.max(450, 350 + from * 0.04));
    const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
    let t0 = null;
    const step = (ts) => {
      t0 ??= ts;
      const t = Math.min(1, (ts - t0) / dur);
      scrollTo(0, Math.round(from * (1 - ease(t))));
      glide = t < 1 ? requestAnimationFrame(step) : 0;
    };
    glide = requestAnimationFrame(step);
  });

  // ---------- page scrolling while a week is open ----------
  // Computers: the page under the week stops scrolling, so it does not show a second scrollbar. Where
  // scrollbars take room, the same width is held as padding so the grid does not shift. Phones are left
  // alone: their scrollbars only flash, and changing overflow on iOS can move the toolbar.
  function lockPage() {
    if (!mouse.matches || html.classList.contains('week-open')) return;
    const bar = innerWidth - html.clientWidth;
    html.classList.add('week-open');
    if (bar > 0) html.style.paddingRight = bar + 'px';
  }
  function unlockPage() {
    html.classList.remove('week-open');
    html.style.paddingRight = '';
  }

  // The grid stays drawn under an open week, ready for the flight home (Safari drops the pixels of anything
  // hidden for a while). It is hidden only while the page is pinch- or Smart-Zoomed, when Safari's fixed
  // overlay can slip and show it, and comes back a moment after the zoom settles at 100%.
  const vv = window.visualViewport;
  const zoomed = () => !!vv && vv.scale > 1.01;
  let gridBack = 0;
  function syncGridForZoom(gesture) {
    if (!view.classList.contains('open') || view.classList.contains('leaving')) return;
    if (gesture || zoomed()) {
      clearTimeout(gridBack); gridBack = 0;
      archive.style.visibility = 'hidden';
    } else if (archive.style.visibility === 'hidden' && !gridBack) {
      gridBack = setTimeout(() => { gridBack = 0; if (!zoomed()) archive.style.visibility = ''; }, 300);
    }
  }
  vv?.addEventListener('resize', () => syncGridForZoom(false));
  addEventListener('gesturestart', () => syncGridForZoom(true));   // Safari: before the viewport reports anything
  addEventListener('gestureend', () => syncGridForZoom(false));
  function showGrid() { clearTimeout(gridBack); gridBack = 0; archive.style.visibility = ''; }

  // ---------- the flight ----------
  let flight = null;   // { el, target }: the copy in the air, and the real photo it hides until it lands

  // Where the photo really is inside its square cell (shown whole, not filling it), so the zoom stays even.
  function thumbPhotoRect(thumb) {
    const t = thumb.getBoundingClientRect(), im = imageOf(thumb);
    if (!im?.w || !im.h) return t;
    const s = Math.min(t.width / im.w, t.height / im.h), w = im.w * s, h = im.h * s;
    return { left: t.left + (t.width - w) / 2, top: t.top + (t.height - h) / 2, width: w, height: h };
  }
  function land() {
    if (!flight) return;
    if (flight.target) flight.target.style.visibility = '';
    flight.el.remove();
    flight = null;
  }
  // A copy laid out at `to` and transformed back to `from`, then released. `onPage` pins it to the document,
  // which the flight home needs: if anything scrolls mid-flight, it moves with the grid it is landing on.
  function fly(from, to, src, hide, done, onPage) {
    land();
    if (!to?.width || !to.height || !from.width || !from.height) { done?.(); return; }
    const ox = onPage ? scrollX : 0, oy = onPage ? scrollY : 0;
    const el = Object.assign(document.createElement('img'), { className: onPage ? 'post-fly on-page' : 'post-fly', src, alt: '' });
    Object.assign(el.style, {
      left: to.left + ox + 'px', top: to.top + oy + 'px', width: to.width + 'px', height: to.height + 'px',
      transform: `translate(${from.left - to.left}px, ${from.top - to.top}px) scale(${from.width / to.width}, ${from.height / to.height})`,
    });
    document.body.appendChild(el);
    if (hide) hide.style.visibility = 'hidden';
    flight = { el, target: hide };
    reflow(el);
    el.style.transition = 'transform .55s var(--ease-open)';
    el.style.transform = 'none';
    const fin = () => { if (flight?.el === el) { done?.(); land(); } };
    el.addEventListener('transitionend', fin, { once: true });
    setTimeout(fin, 800);
    return el;
  }

  // ---------- a week ----------
  let routeKey = '';      // the hash the view is showing
  let fromGrid = false;   // opened from the grid, so Back drops our own history entry
  let post = null, postKey = '';
  let opener = null;      // what had the keyboard when the week opened, to give it back on closing
  let closeTimer = 0, guardTimer = 0;

  const weekKeys = $$('.fg-label').map((b) => b.dataset.k);   // newest first
  const neighbour = (key, dir) => { const i = weekKeys.indexOf(key); return i < 0 ? null : weekKeys[i - dir] || null; };   // dir -1 older, +1 newer
  const photoNode = (n) => stack.children[n];
  const photoImg = (node) => (node?.tagName === 'IMG' ? node : node?.querySelector('img'));

  // The photo you are on: the one whose centre is nearest the middle of the screen.
  function currentIndex() {
    let best = 0, bestD = Infinity;
    [...stack.children].forEach((node, i) => {
      const r = node.getBoundingClientRect(), d = Math.abs(r.top + r.height / 2 - innerHeight / 2);
      if (d < bestD) { bestD = d; best = i; }
    });
    return best;
  }

  function showPost(year, wk, imageNum, start) {
    const key = year + '-' + +wk, p = data[key];
    if (!p) return false;

    $('postPrev').hidden = !neighbour(key, -1);
    $('postNext').hidden = !neighbour(key, 1);
    head.textContent = 'Week ' + +wk + ' ';
    head.appendChild(Object.assign(document.createElement('span'), { className: 'post-year', textContent: year }));
    text.innerHTML = p.t || '';
    text.hidden = !p.t;

    // The whole week at once, at high priority, asked for nearest-first from the photo you touched.
    const focus = imageNum ? imageNum - 1 : 0;
    stack.textContent = '';
    const imgs = p.i.map((im, i) => {
      const img = Object.assign(document.createElement('img'), {
        alt: `Image ${i + 1} of ${p.i.length}, Week ${+wk} ${year}`, loading: 'eager', decoding: 'async', fetchPriority: 'high',
      });
      img.dataset.src = bigOf(im);
      if (im.w && im.h) { img.width = im.w; img.height = im.h; }   // holds its space before it arrives
      if (im.l) {   // reverse-image search, or the week's own link
        const a = Object.assign(document.createElement('a'), { href: im.l, target: '_blank', rel: 'noopener' });
        a.appendChild(img);
        stack.appendChild(a);
      } else stack.appendChild(img);
      return img;
    });
    imgs.map((img, i) => [img, Math.abs(i - focus)]).sort((a, b) => a[1] - b[1]).forEach(([img]) => { img.src = img.dataset.src; });

    const animate = !!start && !still.matches;
    clearTimeout(closeTimer);
    view.style.transform = view.style.transition = '';
    view.classList.remove('leaving');
    scrim.classList.remove('leaving');
    view.classList.toggle('instant', !animate);
    lockPage();
    barsOpen();
    view.classList.add('open');
    syncGridForZoom();
    view.setAttribute('aria-hidden', 'false');
    view.scrollTop = 0;
    post = p;
    postKey = key;

    // No photo number means the week from the top, at its writing; otherwise centred on that photo.
    const target = photoNode(Math.min(Math.max(imageNum || 1, 1), p.i.length) - 1);
    if (imageNum) {
      const r = target.getBoundingClientRect(), c = view.getBoundingClientRect();
      view.scrollTop += r.top + r.height / 2 - (c.top + c.height / 2);
    }
    view.focus({ preventScroll: true });

    // A fast double-tap on a thumbnail must not land on the photo and open its link
    stack.classList.add('guard');
    clearTimeout(guardTimer);
    guardTimer = setTimeout(() => stack.classList.remove('guard'), 600);

    const reveal = () => { view.classList.add('shown'); scrim.classList.add('fx'); };
    if (animate) {
      // From the grid's small copy, which is on screen already; the full-size photo is swapped in as soon
      // as it is decoded, so it is sharp for most of the way.
      const to = photoImg(target);
      const el = fly(start.rect, to.getBoundingClientRect(), start.src, to);
      const big = to.currentSrc || to.src;
      if (el && big && big !== start.src) {
        const pre = new Image();
        pre.src = big;
        pre.decode().then(() => { if (flight?.el === el) el.src = big; }, () => {});
      }
      requestAnimationFrame(reveal);
    } else {
      land();
      reveal();
    }
    return true;
  }

  // Photos still on their way in, off screen, are paused as soon as you start to leave the week, so none
  // is drawn into it while it moves; settling back into the week resumes them.
  function quietWeek() {
    for (const im of stack.querySelectorAll('img')) {
      if (im.complete || !im.getAttribute('src')) continue;
      const r = im.getBoundingClientRect();
      if (r.bottom > 0 && r.top < innerHeight) continue;
      im.removeAttribute('src');   // cancels the download
      im.setAttribute('data-held', '');
    }
  }
  function resumeWeek() {
    for (const im of stack.querySelectorAll('img[data-held]')) { im.removeAttribute('data-held'); im.src = im.dataset.src; }
  }

  function closePostView() {
    endWipe();
    quietWeek();
    if (view.classList.contains('leaving')) return;   // already flying home
    const wasOpen = view.classList.contains('open');
    const closingKey = postKey;
    routeKey = ''; fromGrid = false;
    if (!wasOpen) { land(); post = null; postKey = ''; return; }

    unlockPage();
    barsClose();
    showGrid();   // before anything flies, so the photo has a grid to land on

    // The flight home: the photo you are on, from where it is to its own thumbnail, put on screen first.
    let ret = null;
    if (post && !still.matches) {
      const n = currentIndex(), im = post.i[n], imgEl = photoImg(photoNode(n)), thumb = thumbFor(postKey, n + 1);
      if (im && imgEl && thumb) {
        const r = thumb.offsetParent && thumb.getBoundingClientRect();
        if (r && (r.top < 16 || r.bottom > innerHeight - 16)) scrollBy(0, r.top + r.height / 2 - innerHeight / 2);
        ret = { from: imgEl.getBoundingClientRect(), to: thumbPhotoRect(thumb), src: bigOf(im), imgEl, thumb };
      }
    }

    // The keyboard goes back where it came from: what opened the week, or (after stepping weeks) the photo
    // flying home, or that week's number. Only if focus was in the week, so a click elsewhere wins. A
    // thumbnail being landed on is hidden and cannot hold focus, so then it moves there on landing.
    const active = document.activeElement;
    let back = null;
    if (view.contains(active) || active === document.body || !active) {
      back = opener?.isConnected && opener.offsetParent && opener.dataset.k === closingKey ? opener
        : ret ? ret.thumb : document.querySelector(`.fg-label[data-k="${closingKey}"]`);
    }
    opener = null;
    const refocus = () => { if (back?.offsetParent) back.focus({ preventScroll: true }); };
    if (!ret || back !== ret.thumb) refocus();

    post = null;
    postKey = '';
    view.classList.remove('shown', 'instant');
    scrim.classList.remove('fx');
    scrim.classList.add('leaving');   // the blur fades out at full strength rather than snapping off
    view.setAttribute('aria-hidden', 'true');
    if (ret) {
      view.classList.add('leaving');   // fades at the flight's pace, uncovering the grid as the photo lands
      ret.thumb.style.visibility = 'hidden';
      fly(ret.from, ret.to, ret.src, ret.imgEl, () => {
        ret.thumb.style.visibility = '';
        if (back === ret.thumb) refocus();
      }, true);
    } else {
      land();
    }

    clearTimeout(closeTimer);
    closeTimer = setTimeout(() => {
      if (view.classList.contains('shown')) return;
      view.classList.remove('open', 'leaving');
      archive.style.visibility = '';
      view.style.transform = '';   // a swipe home leaves the week where the finger let go
      scrim.classList.remove('leaving');
      stack.textContent = '';
      text.innerHTML = '';
    }, ret ? 650 : 260);
  }

  // The address drives the view, so Back and shared links both work: #2024-w5-i5 opens on that photo,
  // #2024-w5 opens the week at its writing.
  let pendingStart = null;
  function route() {
    const m = /^#(\d{4})-w(\d{1,2})(?:-i(\d{1,2}))?$/.exec(location.hash);
    const start = pendingStart;
    pendingStart = null;
    if (m) {
      if (routeKey === m[0] && view.classList.contains('open')) return;
      if (showPost(m[1], m[2], m[3] ? +m[3] : 0, start)) { routeKey = m[0]; return; }
    }
    closePostView();
  }
  addEventListener('hashchange', route);

  function open(hash, start) {
    const a = document.activeElement;
    opener = a && archive.contains(a) ? a : null;
    pendingStart = start;
    fromGrid = true;
    location.hash = hash;
    route();
  }
  const openPhoto = (img) => open(img.dataset.k.replace('-', '-w') + '-i' + img.dataset.n,
    still.matches ? null : { rect: thumbPhotoRect(img), src: img.currentSrc || img.src });
  const openWeek = (key) => open(key.replace('-', '-w'), null);   // from the top, where its writing is

  function leaveWeek() {
    if (fromGrid) history.back();                 // drops our entry; hashchange then closes the view
    else if (location.hash) location.hash = '';   // let the hashchange route, exactly once
    else route();
  }
  $('postBack').addEventListener('click', (e) => { e.preventDefault(); leaveWeek(); });

  // ---------- the weeks either side ----------
  // < and > step through the whole archive whatever year is showing. The address is replaced, not added to,
  // so Back still goes straight home to the grid.
  let wipe = null, wipeTimer = 0;
  const col = () => view.querySelector('.col');
  function endWipe() {
    clearTimeout(wipeTimer);
    wipe?.remove();
    wipe = null;
    col().classList.remove('arriving');
    col().style.transform = col().style.opacity = '';
  }
  function stepWeek(dir) {
    if (!view.classList.contains('shown') || view.classList.contains('leaving')) return;
    const k = neighbour(postKey, dir);
    if (!k) return;
    const hash = '#' + k.replace('-', '-w');
    history.replaceState(history.state, '', hash);
    routeKey = hash;
    endWipe();
    // A copy of the week as it is, on the page colour, wipes off sideways while the next eases in under it:
    // > goes left, < goes right.
    if (!still.matches) {
      const copy = col().cloneNode(true);
      for (const n of copy.querySelectorAll('[id]')) n.removeAttribute('id');
      copy.style.top = col().getBoundingClientRect().top + 'px';
      wipe = Object.assign(document.createElement('div'), { className: 'week-wipe' });
      wipe.setAttribute('aria-hidden', 'true');
      wipe.appendChild(copy);
      view.appendChild(wipe);
    }
    const [y, w] = k.split('-');
    showPost(y, w, 0, null);
    if (!wipe) return;
    const away = dir > 0 ? -1 : 1, c = col(), w2 = wipe;
    c.style.transform = `translateX(${-away * 8}vw)`;
    c.style.opacity = '0.4';
    reflow(c);
    requestAnimationFrame(() => {
      c.classList.add('arriving');
      c.style.transform = c.style.opacity = '';
      w2.style.transform = `translateX(${away * 100}vw)`;
    });
    wipeTimer = setTimeout(endWipe, 560);
  }
  $('postPrev').addEventListener('click', () => stepWeek(-1));
  $('postNext').addEventListener('click', () => stepWeek(1));

  // ---------- the grid: touch, click and keyboard ----------
  // One gesture everywhere: a photo opens its week at it; a week number, or its writing, opens it from the top.
  archive.addEventListener('click', (e) => {
    const label = e.target.closest('.fg-label, .fg-text');
    if (label) {
      if (e.target.closest('a')) return;   // a link in the writing goes to its own page
      e.preventDefault();
      return openWeek(label.dataset.k);
    }
    const cell = e.target.closest('.fg-cell');   // the margin around a photo in its square counts as the photo
    if (!cell) return;
    e.preventDefault();
    openPhoto(cell.querySelector('img'));
  });

  // Tab goes week to week; the arrows move between photos (up and down follow the rows on screen, so 12
  // across or 3); Enter or Space opens.
  const shownThumbs = () => $$('.fg-cell img').filter((i) => i.offsetParent);
  function photoBeside(img, down) {
    const r = img.parentNode.getBoundingClientRect(), cx = r.left + r.width / 2;
    let rowTop = null, best = null, bestD = Infinity;
    for (const i of shownThumbs()) {
      const c = i.parentNode.getBoundingClientRect();
      if (down ? c.top < r.bottom - 1 : c.bottom > r.top + 1) continue;
      if (rowTop === null || (down ? c.top < rowTop - 2 : c.top > rowTop + 2)) { rowTop = c.top; best = null; bestD = Infinity; }
      if (Math.abs(c.top - rowTop) > 2) continue;
      const d = Math.abs(c.left + c.width / 2 - cx);
      if (d < bestD) { bestD = d; best = i; }
    }
    return best;
  }
  archive.addEventListener('keydown', (e) => {
    const t = e.target, k = e.key;
    if ((k === 'Enter' || k === ' ') && t.matches('.fg-cell img, .fg-text')) {
      e.preventDefault();
      return t.matches('.fg-text') ? openWeek(t.dataset.k) : openPhoto(t);
    }
    if (!k.startsWith('Arrow') || !t.matches('.fg-label, .fg-cell img')) return;
    e.preventDefault();   // the page does not scroll under the arrows while you are in the grid
    let next = null;
    if (t.matches('.fg-label')) {
      if (k === 'ArrowRight' || k === 'ArrowDown') next = t.closest('.fg-week').querySelector('.fg-cell img');
    } else if (k === 'ArrowLeft' || k === 'ArrowRight') {
      const all = shownThumbs();
      next = all[all.indexOf(t) + (k === 'ArrowRight' ? 1 : -1)];
    } else {
      next = photoBeside(t, k === 'ArrowDown');
    }
    if (!next) return;
    next.focus({ preventScroll: true });
    next.parentNode.scrollIntoView({ block: 'nearest' });
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { closeYears(); if (view.classList.contains('open')) leaveWeek(); }
    else if (e.key === 'ArrowLeft') stepWeek(-1);
    else if (e.key === 'ArrowRight') stepWeek(1);
  });

  // ---------- swiping a week away ----------
  // Safari's own back-swipe slides in a snapshot of the grid and only reports "back" after the finger lifts,
  // so the flight home would play hidden behind it. Inside a week the page takes the gesture over: the week
  // follows the finger with the blurred grid showing through; far or fast enough leaves as Back does, the
  // photo flying home from where it is; short and slow settles back.
  const weekShown = () => view.classList.contains('shown') && !view.classList.contains('leaving');
  let touch = null, pan = null, panIdle = 0;
  function dragTo(dx) {
    view.style.transition = scrim.style.transition = 'none';
    view.style.transform = `translateX(${dx}px)`;
    scrim.style.opacity = 1 - 0.6 * Math.min(1, dx / innerWidth);
  }
  function dragLeave() {
    view.style.transition = scrim.style.transition = scrim.style.opacity = '';   // fades on from where the drag left it
    leaveWeek();
  }
  function dragSettle() {
    resumeWeek();
    view.style.transition = 'transform .25s var(--ease-open)';
    scrim.style.transition = 'opacity .25s var(--ease-open)';
    view.style.transform = scrim.style.opacity = '';
    setTimeout(() => { if (!touch) view.style.transition = scrim.style.transition = ''; }, 260);
  }

  // Phones: since iOS 13.4 a page may stop Safari's swipe by cancelling the touch that starts at the edge.
  // The bar sits outside the week, so it listens too. Taps and up-and-down drags from the strip still work.
  const EDGE = 24;
  for (const el of [view, weekBar]) {
    el.addEventListener('touchstart', (e) => {
      if (!weekShown() || e.touches.length !== 1 || e.touches[0].clientX > EDGE) return;
      e.preventDefault();
      const t = e.touches[0];
      touch = { x: t.clientX, y: t.clientY, ly: t.clientY, at: Date.now(), mode: '', dx: 0 };
    }, { passive: false });
    el.addEventListener('touchmove', (e) => {
      if (!touch) return;
      e.preventDefault();
      const t = e.touches[0], dx = t.clientX - touch.x, dy = t.clientY - touch.y;
      if (!touch.mode && Math.abs(dx) + Math.abs(dy) > 8) {
        touch.mode = Math.abs(dx) >= Math.abs(dy) ? 'back' : 'scroll';
        if (touch.mode === 'back') quietWeek();
      }
      if (touch.mode === 'back') dragTo(touch.dx = Math.max(0, dx));
      else if (touch.mode === 'scroll') view.scrollTop -= t.clientY - touch.ly;   // the touch was taken, so scroll here
      touch.ly = t.clientY;
    }, { passive: false });
    el.addEventListener('touchend', (e) => {
      const t = touch;
      touch = null;
      if (!t) return;
      e.preventDefault();
      if (!t.mode) return document.elementFromPoint(t.x, t.y)?.click();   // a tap: its click was cancelled too
      if (t.mode !== 'back') return;
      const speed = t.dx / Math.max(1, Date.now() - t.at);   // px per ms
      if (t.dx > innerWidth * 0.3 || (t.dx > 40 && speed > 0.45)) dragLeave(); else dragSettle();
    }, { passive: false });
    el.addEventListener('touchcancel', () => { if (touch) { touch = null; dragSettle(); } });
  }

  // Mac trackpads: two fingers to the right is the browser's back. Cancelling its wheel events takes it over.
  // Safari waits only ~50ms for the first one, so nothing heavy runs before preventDefault.
  addEventListener('wheel', (e) => {
    if (e.ctrlKey) return;   // a pinch
    if (pan?.left) {         // already on its way home: swallow the rest of this gesture and its momentum
      e.preventDefault();
      clearTimeout(panIdle);
      panIdle = setTimeout(() => { pan = null; }, 250);
      return;
    }
    if (!pan) {
      if (!weekShown() || Math.abs(e.deltaX) <= Math.abs(e.deltaY)) return;   // up and down: scroll as usual
      pan = { dx: 0, trail: [], left: false };
    }
    e.preventDefault();
    if (!pan.trail.length) quietWeek();
    pan.dx = Math.max(0, pan.dx - e.deltaX * (e.deltaMode === 1 ? 16 : 1));   // fingers to the right: deltaX < 0
    const now = Date.now();
    pan.trail.push([now, pan.dx]);
    while (pan.trail.length > 2 && now - pan.trail[0][0] > 100) pan.trail.shift();
    const [a, b] = [pan.trail[0], pan.trail[pan.trail.length - 1]];
    const speed = b[0] > a[0] ? (b[1] - a[1]) / (b[0] - a[0]) : 0;   // px per ms over the last 100ms
    dragTo(pan.dx);
    if (pan.dx > innerWidth * 0.3 || (pan.dx > 60 && speed > 0.6)) { pan.left = true; dragLeave(); }
    clearTimeout(panIdle);
    panIdle = setTimeout(() => { const p = pan; pan = null; if (p && !p.left) dragSettle(); }, 260);
  }, { passive: false });

  // ---------- keeping your place when the page is zoomed or resized ----------
  // Safari has no scroll anchoring, so remember which photo (in a week) or row (in the grid) sits at the
  // reference line, and how far into it, and put it back after the reflow.
  let anchorPost = null, anchorGrid = null, resizing = false, queued = false, restoreTimer = 0;
  const GRID_PROBE = 12;   // just inside the top of the screen: nothing is pinned over the grid
  function postAnchor() {
    if (!stack.children.length || !view.classList.contains('open')) return null;
    const cy = view.getBoundingClientRect().top + view.clientHeight / 2, kids = [...stack.children];
    const i = kids.findIndex((n, j) => n.getBoundingClientRect().bottom >= cy || j === kids.length - 1);
    const r = kids[i].getBoundingClientRect();
    return { i, f: r.height ? (cy - r.top) / r.height : 0 };
  }
  function gridAnchor() {
    const rows = $$('.fg-week');
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i].getBoundingClientRect();
      if (r.height && r.bottom >= GRID_PROBE) return { i, f: Math.min(1, Math.max(0, (GRID_PROBE - r.top) / r.height)) };
    }
    return null;
  }
  function remember() {
    if (resizing) return;   // the browser's own scrolling mid-resize must not overwrite the place we hold
    anchorPost = postAnchor();
    anchorGrid = gridAnchor() || anchorGrid;
  }
  const rememberSoon = () => { if (!queued) { queued = true; requestAnimationFrame(() => { queued = false; remember(); }); } };
  addEventListener('scroll', rememberSoon, { passive: true });
  view.addEventListener('scroll', rememberSoon, { passive: true });
  function restore() {
    if (anchorPost && view.classList.contains('open')) {
      const node = stack.children[anchorPost.i];
      if (node) {
        const r = node.getBoundingClientRect();
        view.scrollTop += r.top + anchorPost.f * r.height - (view.getBoundingClientRect().top + view.clientHeight / 2);
      }
    }
    if (anchorGrid && !flight && !view.classList.contains('open')) {
      const row = $$('.fg-week')[anchorGrid.i];
      if (row) { const r = row.getBoundingClientRect(); scrollBy(0, r.top + anchorGrid.f * r.height - GRID_PROBE); }
    }
    resizing = false;
    remember();
  }
  // Only a width change is a zoom: a phone's toolbar collapsing changes only the height, and treating that
  // as a zoom pulled the page back against your finger. A zoom fires dozens of resizes; restore once it is quiet.
  let lastWidth = innerWidth;
  addEventListener('resize', () => {
    if (innerWidth === lastWidth) return;
    lastWidth = innerWidth;
    resizing = true;
    clearTimeout(restoreTimer);
    restoreTimer = setTimeout(restore, 150);
  });
  setTimeout(remember, 0);

  route();   // a link ending in #2024-w5-i5 opens straight to that photo
})();
