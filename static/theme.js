/* Light/dark toggle for the small pages (/post/, the 404), as on the site: the page crossfades. */
(() => {
  'use strict';
  const html = document.documentElement;
  // Light/dark, as on the site
  const paint = () => document.querySelector('.theme-toggle').setAttribute('aria-label', html.dataset.theme === 'light' ? 'Switch to dark theme' : 'Switch to light theme');
  document.querySelector('.theme-toggle').addEventListener('click', () => {
    const next = html.dataset.theme === 'dark' ? 'light' : 'dark', apply = () => { html.dataset.theme = next; paint(); };
    try { localStorage.setItem('theme', next); } catch {}
    if (document.startViewTransition && !matchMedia('(prefers-reduced-motion: reduce)').matches) document.startViewTransition(apply); else apply();
  });
  paint();
})();
