import { clearBottom, onKeyFocus } from './jump';

// While the cookie banner is up, nothing that takes focus may end up under it (WCAG 2.4.11).
// scroll-padding handles most of the page, but it can't lift the last few controls
// (footer links) because the page can't scroll any further, so the body also gets
// real bottom space the size of the banner.
function initBannerSpace(): void {
  const banner = document.getElementById('cookieOverlay');
  if (!banner) return;
  const root = document.documentElement;
  const body = document.body;

  const shown = (): boolean => banner.classList.contains('active');

  // offsetHeight ignores the entrance transform, and the desktop panel floats
  // above the bottom edge, so add its bottom offset (which includes the safe area)
  const space = (): number => {
    if (!shown()) return 0;
    const bottom = parseFloat(getComputedStyle(banner).bottom) || 0;
    return Math.ceil(banner.offsetHeight + bottom);
  };

  const sync = (): void => {
    const h = space();
    root.style.scrollPaddingBottom = h ? `${h + 8}px` : '';
    body.style.paddingBottom = h ? `${h}px` : '';
  };

  // WebKit doesn't always honour scroll-padding when focus scrolls a field into
  // view, so nudge the page if the focused element still ends up underneath
  onKeyFocus((el) => {
    if (!banner.offsetHeight || banner.contains(el)) return;
    const over = el.getBoundingClientRect().bottom - clearBottom();
    if (over > 0) scrollBy({ top: over, behavior: 'instant' });
  });

  new MutationObserver(sync).observe(banner, { attributes: true, attributeFilter: ['class'] });
  new ResizeObserver(sync).observe(banner);
  addEventListener('resize', sync, { passive: true });
}

initBannerSpace();

export {};
