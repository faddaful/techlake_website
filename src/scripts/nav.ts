const PHONE = matchMedia('(max-width: 760px)');
const calm = matchMedia('(prefers-reduced-motion: reduce)');

function initMenu(): (open: boolean) => void {
  const top = document.getElementById('top');
  const menu = document.getElementById('menu');
  const nav = document.getElementById('nav');
  if (!top || !menu || !nav) return () => {};

  const isOpen = (): boolean => nav.classList.contains('open');

  const set = (open: boolean): void => {
    nav.classList.toggle('open', open);
    top.classList.toggle('open', open);
    document.documentElement.classList.toggle('menu-open', open);
    menu.setAttribute('aria-expanded', String(open));
    // the panel covers the page, so keep focus and screen readers inside it
    document.querySelectorAll<HTMLElement>('main, body > footer, .skip').forEach((el) => {
      el.inert = open;
    });
  };

  menu.addEventListener('click', () => set(!isOpen()));

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && isOpen()) {
      set(false);
      menu.focus();
    }
  });

  // rotating a phone to a wide landscape hides the button, so don't leave the page inert
  PHONE.addEventListener('change', (e) => {
    if (!e.matches && isOpen()) set(false);
  });

  return set;
}

function initAnchors(close: (open: boolean) => void): void {
  document.addEventListener('click', (e) => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const a = (e.target as Element | null)?.closest<HTMLAnchorElement>('a[href]');
    if (!a) return;
    close(false);
    if (a.origin !== location.origin || a.pathname !== location.pathname || !a.hash) return;
    const target = document.getElementById(decodeURIComponent(a.hash.slice(1)));
    if (!target) return;

    e.preventDefault();
    if (location.hash !== a.hash) history.pushState(null, '', a.hash);

    // while the home page story is moving, its steps sit in a sticky stage and a
    // plain jump would land on the hero; motion.ts cancels this and scrolls to the stage
    if (a.dataset.go) {
      const go = new CustomEvent('story:go', { bubbles: true, cancelable: true, detail: Number(a.dataset.go) });
      if (!target.dispatchEvent(go)) return;
    }

    const behavior: ScrollBehavior = calm.matches ? 'auto' : 'smooth';
    if (target.id === 'main') scrollTo({ top: 0, behavior });
    else target.scrollIntoView({ behavior });

    // match what a normal jump does for keyboard users: the next Tab starts from the target
    if (!target.hasAttribute('tabindex')) target.setAttribute('tabindex', '-1');
    target.focus({ preventScroll: true });
  });
}

initAnchors(initMenu());

export {};
