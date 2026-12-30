// Scroll choreography for the home page story.
//
// The story has three states, set as a class on #story:
//   still  what ships in the HTML: no JS, no WebGL, reduced motion, or a fallback
//   wait   a head check found WebGL, so the page is laid out as the scroll story
//          from first paint (no layout shift later) while the scene loads
//   live   the lake is running and both shader programs linked
// Anything that goes wrong drops back to still.
import type { FailReason, Lake } from './scene';
import { cssMs } from './css-time';
import { clearBottom, finishJump, jump as jumpTo, onKeyFocus, relandJump } from './jump';

// also read by the inline head check, so a slow device stays still for the visit
const STILL_FLAG = 'tl-still';
// phones, and phone landscape, get the shorter story (see .story in global.css)
const SMALL = matchMedia('(max-width: 760px), (max-height: 520px)');
const calm = matchMedia('(prefers-reduced-motion: reduce)');

// progress at which each step is fully in view; data-go values use the same numbers
const STOPS = [0, 0.25, 0.46, 0.65, 0.92];
// each step is visible between these two points
const WINDOWS: [number, number][] = [[-1, 0.07], [0.15, 0.3], [0.36, 0.5], [0.56, 0.73], [0.8, 2]];
// where each jump bar segment fills
const BAR: [number, number][] = [[0.1, 0.33], [0.33, 0.53], [0.53, 0.76], [0.76, 1]];

const ss = (x: number, y: number, v: number): number => {
  v = Math.min(1, Math.max(0, (v - x) / (y - x)));
  return v * v * (3 - 2 * v);
};
const clamp01 = (v: number): number => Math.min(1, Math.max(0, v));

function init(): void {
  const story = document.getElementById('story');
  const stage = document.getElementById('stage');
  const canvas = document.getElementById('gl');
  const mock = document.getElementById('mock');
  const jump = document.getElementById('jump');
  const top = document.getElementById('top');
  if (!story || !stage || !(canvas instanceof HTMLCanvasElement) || !mock || !jump) return;
  if (story.classList.contains('wait')) run(story, stage, canvas, mock, jump, top);
}

function run(
  story: HTMLElement,
  stage: HTMLElement,
  canvas: HTMLCanvasElement,
  mock: HTMLElement,
  jump: HTMLElement,
  top: HTMLElement | null,
): void {
  // tells the inline safety net in Story.astro that this script arrived
  story.dataset.motion = '';

  const steps = [...story.querySelectorAll<HTMLElement>('.step')];
  const services = steps[1];
  const mark = story.querySelector<HTMLElement>('.mark');
  const labels = [...story.querySelectorAll<HTMLElement>('.cl')];
  const bar = [...jump.querySelectorAll<HTMLButtonElement>('button[data-go]')];
  const damp = cssMs(getComputedStyle(document.documentElement).getPropertyValue('--scroll-damp'), 110);

  let mode: 'wait' | 'live' | 'still' = 'wait';
  let lake: Lake | null = null;
  let p = 0;
  let last = -1;
  let top0 = 0;
  let range = 1;
  let storyH = 0;
  let stageH = 0;
  // the jump bar's own fade from the story progress, before it leaves with the stage
  let jumpIn = 0;
  // copy raised clear of the cookie banner, up under the header
  let lifted = false;

  const measure = (): void => {
    // not rect.top + scrollY: while a page is loading at a #link, Chromium redoes its
    // jump on every layout read, so the two can come from different scroll positions
    top0 = story.offsetTop;
    storyH = story.offsetHeight;
    // the stage has a min-height, so it can be taller than the window
    stageH = stage.offsetHeight;
    range = Math.max(1, storyH - stageH);
    last = -1;
  };
  const target = (): number => clamp01((scrollY - top0) / range);
  const at = (v: number): number => top0 + v * range;

  function dom(v: number): void {
    // a shorter story on phones means less scroll per fade, so widen the fades
    const fade = SMALL.matches ? 0.045 : 0.03;
    steps.forEach((el, i) => {
      const [x, y] = WINDOWS[i] ?? [0, 0];
      const o = ss(x - fade, x, v) * (1 - ss(y, y + fade, v));
      el.style.opacity = String(o);
      el.style.pointerEvents = o > 0.6 ? 'auto' : 'none';
    });

    // wireframe, then filled in, then the parts separate
    const w = ss(0.4, 0.47, v);
    const f = ss(0.52, 0.58, v);
    const e = ss(0.75, 0.83, v);
    mock.style.opacity = v > 0.38 ? '1' : '0';
    mock.style.setProperty('--w', String(w));
    mock.style.setProperty('--f', String(f));
    mock.style.setProperty('--e', String(e));
    mock.style.pointerEvents = f > 0.8 ? 'auto' : 'none';
    // no tabbing into an app that isn't there yet
    mock.inert = f < 0.8;

    const l = ss(0.2, 0.25, v) * (1 - ss(0.31, 0.35, v));
    labels.forEach((x) => (x.style.opacity = String(l)));

    jumpIn = ss(0.08, 0.13, v);
    paintJump();
    stage.style.setProperty('--sc', String(ss(0.08, 0.15, v)));
    BAR.forEach(([x, y], i) => {
      const b = bar[i];
      if (!b) return;
      b.style.setProperty('--k', String(clamp01((v - x) / (y - x))));
      if (v >= x && v < y) b.setAttribute('aria-current', 'step');
      else b.removeAttribute('aria-current');
    });
  }

  // once the story ends the stage scrolls away under the header; fade the bar out
  // first so it never crosses it. Runs on scroll too, because progress stops at 1.
  function paintJump(): void {
    const o = jumpIn * (1 - ss(top0 + range, top0 + range + stageH * 0.25, scrollY));
    jump.style.opacity = String(o);
    jump.style.pointerEvents = o > 0.5 ? 'auto' : 'none';
  }

  const apply = (v: number): void => {
    if (v === last) return;
    last = v;
    dom(v);
  };

  // clear while the stage is pinned, solid as soon as it starts to scroll away,
  // or the last step and the app would slide up under a see-through bar.
  // 1px spare, because scrollY can round past the end
  const header = (): void => {
    top?.classList.toggle('clear', mode !== 'still' && !lifted && scrollY <= top0 + range + 1);
  };

  // eased so the scene moves like something with weight, not 1:1 with the wheel
  const progress = (dt: number): number => {
    const g = target();
    p += (g - p) * (1 - Math.exp(-Math.min(Math.max(dt, 0), 100) / damp));
    // the second test: a bad number here would otherwise stick for the whole visit
    if (Math.abs(g - p) < 2e-4 || !Number.isFinite(p)) p = g;
    apply(p);
    return p;
  };

  const go = (v: number, focus?: HTMLElement | null): void => {
    if (focus) {
      if (!focus.hasAttribute('tabindex')) focus.setAttribute('tabindex', '-1');
      focus.focus({ preventScroll: true });
    }
    jumpTo((behavior) => {
      // the story can drop to still on the way there
      if (mode === 'still') steps[STOPS.indexOf(v)]?.scrollIntoView({ behavior });
      else scrollTo({ top: at(v), behavior });
    });
  };

  function toStill(why: FailReason | 'error' | 'calm'): void {
    if (mode === 'still') return;
    if (why === 'slow' || why === 'error') {
      try {
        sessionStorage.setItem(STILL_FLAG, '1');
      } catch {
        // private mode can refuse storage; still works for this page
      }
    }
    // remember where the visitor was, so the switch doesn't throw them somewhere else
    const y = scrollY;
    const inStory = y < top0 + storyH;
    const below = y - (top0 + storyH);
    let showing = 0;
    steps.forEach((el, i) => {
      if (Number(el.style.opacity) > Number(steps[showing].style.opacity)) showing = i;
    });

    lake?.stop();
    lake = null;
    mode = 'still';
    story.className = 'story still';
    // the step is a normal block again, so it can be the link target itself
    mark?.remove();
    services.id = 'services';
    for (const el of [...steps, ...labels, mock, jump]) {
      el.style.removeProperty('opacity');
      el.style.removeProperty('pointer-events');
      el.style.removeProperty('left');
      el.style.removeProperty('top');
      el.style.removeProperty('translate');
    }
    for (const prop of ['--w', '--f', '--e']) mock.style.removeProperty(prop);
    mock.inert = false;
    stage.style.removeProperty('--sc');
    bar.forEach((b) => {
      b.style.removeProperty('--k');
      b.removeAttribute('aria-current');
    });
    header();
    measure();

    // on the way somewhere: go there, not to the step that was passing by
    if (finishJump()) {
      requestAnimationFrame(() => relandJump());
      return;
    }
    if (y <= top0) return;
    if (inStory) steps[showing]?.scrollIntoView({ block: 'start', behavior: 'instant' });
    else scrollTo({ top: top0 + storyH + below, behavior: 'instant' });
  }

  measure();
  // any jump to #services, ours or the browser's, scrolls to the mark. Pass the focus
  // on to the copy, so Tab and screen readers carry on from there.
  if (mark && services) {
    services.removeAttribute('id');
    services.tabIndex = -1;
    const passFocus = (): void => services.focus({ preventScroll: true });
    mark.addEventListener('focus', passFocus);
    if (document.activeElement === mark) passFocus();
  }
  p = target();
  apply(p);
  header();

  addEventListener(
    'scroll',
    () => {
      header();
      if (mode !== 'still') paintJump();
      // while the scene loads, steps follow the scroll directly
      if (mode === 'wait') {
        p = target();
        apply(p);
      }
    },
    { passive: true },
  );
  new ResizeObserver(() => {
    measure();
    header();
    if (mode === 'wait') apply(target());
  }).observe(story);

  // keyboard: tabbing into a faded step brings it into view
  onKeyFocus((control) => {
    const i = steps.findIndex((el) => el.contains(control));
    if (mode === 'still' || i < 0) return;
    // where the scroll is, not the opacity, which eases along behind it
    const [from, to] = WINDOWS[i];
    if (target() < from || target() > to) scrollTo({ top: at(STOPS[i]), behavior: 'instant' });
    // the open cookie banner covers the foot of the sticky stage, and scrolling
    // can't move a sticky box. The last step stays visible past the end of the
    // story, so scroll on until the stage carries it clear of the banner. The others
    // would fade, so lift the copy instead, for as long as the control has focus.
    const over = control.getBoundingClientRect().bottom - clearBottom();
    if (over <= 0) return;
    if (i === steps.length - 1) {
      scrollTo({ top: Math.max(scrollY, at(1)) + over, behavior: 'instant' });
      return;
    }
    steps[i].style.translate = `0 ${-over}px`;
    lifted = true;
    header();
    const lower = (): void => {
      steps[i].style.removeProperty('translate');
      lifted = false;
      header();
    };
    control.addEventListener('blur', lower, { once: true });
  });

  jump.addEventListener('click', (e) => {
    const b = (e.target as Element | null)?.closest<HTMLButtonElement>('button[data-go]');
    if (b && mode !== 'still') go(Number(b.dataset.go));
  });

  // nav.ts asks before jumping to a data-go link inside the story
  story.addEventListener('story:go', (e) => {
    if (mode === 'still' || !(e instanceof CustomEvent) || !(e.target instanceof HTMLElement)) return;
    e.preventDefault();
    go(Number(e.detail), e.target);
  });
  calm.addEventListener('change', () => {
    if (calm.matches) toStill('calm');
  });

  const loaded = new Promise<void>((resolve) => {
    if (document.readyState === 'complete') resolve();
    else addEventListener('load', () => resolve(), { once: true });
  });
  const idle = (): Promise<void> =>
    new Promise((resolve) => {
      if ('requestIdleCallback' in window) requestIdleCallback(() => resolve(), { timeout: 1000 });
      else setTimeout(resolve, 50);
    });

  loaded
    .then(idle)
    .then(() => import('./scene'))
    .then(({ startLake }) => {
      if (mode !== 'wait') return;
      lake = startLake({
        stage,
        canvas,
        mock,
        labels,
        small: SMALL.matches,
        progress,
        fail: (why) => toStill(why),
      });
      if (!lake) {
        toStill('error');
        return;
      }
      mode = 'live';
      story.classList.replace('wait', 'live');
    })
    .catch(() => toStill('error'));
}

init();

export {};
