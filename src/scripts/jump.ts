// One rule for what may move the page, shared by nav.ts, motion.ts and banner-space.ts:
//   1. a link or jump bar press scrolls the page, and nothing may cut it short
//   2. Tab finishes that jump at once, so whatever gets focus is placed on a page
//      that has stopped moving
//   3. after that, only a control with visible focus may shift the page, to be seen
const calm = matchMedia('(prefers-reduced-motion: reduce)');

// lands the latest jump where it was going; null once the visitor has taken over
let land: (() => void) | null = null;
// and the one just landed early. Chromium can add the last step of the smooth scroll
// on top a frame later, so it gets landed once more
let landed: (() => void) | null = null;
// it can also put the page back at the end of that jump a few frames after focus has
// been placed, so for a moment the page is held where focus left it
let hold: number | null = null;
let holdUntil = 0;

export function jump(to: (behavior: ScrollBehavior) => void): void {
  hold = null;
  holdUntil = 0;
  land = () => to('instant');
  to(calm.matches ? 'instant' : 'smooth');
}

export function finishJump(): boolean {
  if (!land) return false;
  land();
  landed = land;
  land = null;
  return true;
}

export function relandJump(): boolean {
  if (!landed) return false;
  landed();
  landed = null;
  return true;
}

// calls back once a control the visitor reached by keyboard has focus and the browser
// has done its own scrolling. Sections that a link jumps to have tabindex=-1 and don't
// count, and neither does anything that focus has already left.
export function onKeyFocus(place: (el: HTMLElement) => void): void {
  document.addEventListener('focusin', (e) => {
    const el = e.target;
    if (!(el instanceof HTMLElement)) return;
    requestAnimationFrame(() => {
      if (document.activeElement !== el || !el.matches(':focus-visible:not([tabindex="-1"])')) return;
      if (relandJump()) {
        el.scrollIntoView({ block: 'nearest', behavior: 'instant' });
        holdUntil = performance.now() + 300;
      }
      place(el);
      // more than one script places focus; the last one to run has the final say
      if (performance.now() < holdUntil) hold = scrollY;
    });
  });
}

// the lowest point of the window that the cookie banner leaves clear. offsetTop
// ignores its entrance animation; the height is 0 while the open menu hides it
export function clearBottom(): number {
  const banner = document.getElementById('cookieOverlay');
  return banner?.offsetHeight ? banner.offsetTop - 8 : innerHeight;
}

addEventListener(
  'scroll',
  () => {
    if (hold === null || Math.abs(scrollY - hold) <= 1) return;
    if (performance.now() < holdUntil) scrollTo({ top: hold, behavior: 'instant' });
    else hold = null;
  },
  { passive: true },
);

const drop = (): void => {
  land = null;
  landed = null;
  hold = null;
  holdUntil = 0;
};
for (const type of ['wheel', 'touchstart', 'pointerdown']) addEventListener(type, drop, { capture: true, passive: true });
// capture, so it runs before the browser moves focus
addEventListener(
  'keydown',
  (e) => {
    if (e.key === 'Tab') {
      // the browser is about to scroll for the next control
      hold = null;
      finishJump();
    }
    // Shift and friends arrive on their own first, on the way to Shift+Tab
    else if (!['Shift', 'Alt', 'Control', 'Meta'].includes(e.key)) drop();
  },
  { capture: true },
);
