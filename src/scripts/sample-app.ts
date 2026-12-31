// "Robot rota" is already rendered in the HTML; this only makes it work.
// State lives in the DOM (aria-pressed), so there's nothing to keep in sync.
import { EXTRA, BAR_STEP, ringOffset, countText, type Job } from './sample-app-data';

function initSampleApp(): void {
  const mock = document.getElementById('mock');
  const list = document.getElementById('list');
  const add = document.getElementById('add');
  const cnt = document.getElementById('cnt');
  const arc = document.getElementById('arc');
  const today = document.querySelector<HTMLElement>('#bars .t u');
  if (!mock || !list || !(add instanceof HTMLButtonElement) || !cnt || !arc) return;

  const extra = [...EXTRA];
  const rows = (): HTMLButtonElement[] => [...list.querySelectorAll<HTMLButtonElement>('.v')];

  const update = (): void => {
    const all = rows();
    const done = all.filter((r) => r.getAttribute('aria-pressed') === 'true').length;
    cnt.textContent = countText(done, all.length);
    arc.style.strokeDashoffset = ringOffset(done, all.length);
    if (today) today.style.height = `${all.length * BAR_STEP}%`;
  };

  const row = (job: Job, i: number): HTMLButtonElement => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'v';
    b.dataset.w = '';
    b.dataset.i = String(i);
    b.setAttribute('aria-pressed', String(job.done));
    const title = document.createElement('b');
    title.textContent = job.title;
    const detail = document.createElement('small');
    detail.textContent = job.detail;
    const text = document.createElement('span');
    text.append(title, detail);
    b.append(document.createElement('i'), text);
    return b;
  };

  list.addEventListener('click', (e) => {
    const b = (e.target as Element | null)?.closest<HTMLButtonElement>('.v');
    if (!b) return;
    b.setAttribute('aria-pressed', String(b.getAttribute('aria-pressed') !== 'true'));
    update();
  });

  add.addEventListener('click', () => {
    const next = extra.shift();
    const added = next ? row(next, rows().length) : null;
    if (added) list.append(added);
    if (!extra.length) {
      add.disabled = true;
      add.textContent = 'Day is full';
      // a disabled button drops focus to <body>; keep keyboard users in the app
      added?.focus({ preventScroll: true });
    }
    update();
    list.scrollTop = list.scrollHeight;
  });

  const sw = document.getElementById('sw');
  sw?.addEventListener('click', (e) => {
    const b = (e.target as Element | null)?.closest<HTMLButtonElement>('button[data-c]');
    if (!b) return;
    mock.style.setProperty('--app', `var(${b.dataset.c})`);
    sw.querySelectorAll('button').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
  });
}

initSampleApp();

export {};
