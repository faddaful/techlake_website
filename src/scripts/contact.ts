// js/config.php prints these as top-level `const`s, so they're global lexical
// bindings and not window properties. Read them with typeof, never window.X.
declare global {
  const TECHLAKE_FORM_KEY: string | undefined;
  const CRIBFIN_FORM_KEY: string | undefined;
  const CRIBFIN_WHATSAPP: string | undefined;
  const CONTACT_EMAIL: string | undefined;
  const CRIBFIN_EMAIL: string | undefined;
  const TURNSTILE_VIA_WEB3FORMS: boolean | undefined;
  interface Window {
    turnstile?: {
      render(el: string | HTMLElement, opts: { sitekey: string; theme?: string; size?: 'normal' | 'compact' }): string | undefined;
      reset(id?: string): void;
    };
  }
}

const ENDPOINT = 'https://api.web3forms.com/submit';
const TURNSTILE_SRC = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
const SITEKEY = '0x4AAAAAAD0ibo2vWj5a3j8h';
const TIMEOUT_MS = 20000;
// Cloudflare's normal box is a fixed 300x65 and never shrinks; compact is 150x140
const NORMAL_WIDTH = 300;
// the hidden input Cloudflare's widget adds to the form
const TOKEN_FIELD = 'cf-turnstile-response';
// where Web3Forms Pro reads the token. their Turnstile docs don't name a field; their
// setup just posts the form with Cloudflare's widget in it, so it's the same name
const W3F_TOKEN_FIELD = 'cf-turnstile-response';

const SENT = 'Message sent. We will reply within one working day.';
const NO_TOKEN = 'The security check has not finished. Wait a moment, then send again.';

const contactEmail = (): string =>
  typeof CONTACT_EMAIL !== 'undefined' && CONTACT_EMAIL ? CONTACT_EMAIL : '';

const failMessage = (next = 'Try again'): string =>
  `Your message was not sent. ${next}, or email ${contactEmail() || 'info@techlake.co'}.`;

// order matters: the first failing field gets focus
const CHECKS: [field: string, error: string, ok: (v: string) => boolean, message: string][] = [
  ['nm', 'e1', (v) => v.trim() !== '', 'Enter your name.'],
  ['em', 'e2', (v) => /^\S+@\S+\.\S{2,}$/.test(v), 'Enter an email address like you@company.com.'],
  ['ms', 'e3', (v) => v.trim() !== '', 'Tell us a little about the idea.'],
];

let widgetId: string | undefined;

function loadTurnstile(): void {
  if (document.querySelector(`script[src="${TURNSTILE_SRC}"]`)) return;
  const s = document.createElement('script');
  s.src = TURNSTILE_SRC;
  s.async = true;
  // render from onload rather than turnstile.ready(), which throws when api.js
  // is loaded async. with render=explicit the global exists once the script runs.
  s.onload = () => {
    const mount = document.getElementById('ts');
    if (!mount || !window.turnstile) return;
    const size = mount.clientWidth < NORMAL_WIDTH ? 'compact' : 'normal';
    widgetId = window.turnstile.render(mount, { sitekey: SITEKEY, theme: 'dark', size });
  };
  document.head.append(s);
}

function resetTurnstile(): void {
  if (widgetId !== undefined) window.turnstile?.reset(widgetId);
}

async function post(data: FormData): Promise<void> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(ENDPOINT, { method: 'POST', body: data, signal: ctrl.signal });
    if (!res.ok) throw new Error(`http ${res.status}`);
    const json = (await res.json()) as { success?: boolean; message?: string };
    if (!json.success) throw new Error(json.message ?? 'rejected');
  } finally {
    clearTimeout(timer);
  }
}

function initContactForm(): void {
  const formEl = document.getElementById('form');
  const btnEl = document.getElementById('send');
  const said = document.getElementById('said');
  if (!(formEl instanceof HTMLFormElement) || !(btnEl instanceof HTMLButtonElement) || !said) return;
  const form: HTMLFormElement = formEl;
  const btn: HTMLButtonElement = btnEl;

  const say = (text: string, bad = false): void => {
    said.textContent = text;
    said.classList.toggle('bad', bad);
  };

  // the button is disabled while posting, but a second submit can still sneak in
  // via a script or a fast double press, and the conversion must fire only once
  let busy = false;

  async function send(): Promise<void> {
    const data = new FormData(form);

    // autofill can fill this box for a real person, so never claim it was sent. empty it
    // and let them press again; the Turnstile token is unused, so it's still good
    if (data.get('website_url')) {
      const trap = form.querySelector<HTMLInputElement>('[name="website_url"]');
      if (trap) trap.value = '';
      say(failMessage('Press Send message again'), true);
      return;
    }

    const token = data.get(TOKEN_FIELD);
    if (!token) {
      say(NO_TOKEN, true);
      return;
    }

    busy = true;
    btn.disabled = true;
    btn.textContent = 'Sending';
    try {
      const key = typeof TECHLAKE_FORM_KEY !== 'undefined' && TECHLAKE_FORM_KEY ? TECHLAKE_FORM_KEY : '';
      if (!key) throw new Error('no form key');
      // the free plan rejects the whole submission if the token is present; once Pro's
      // Turnstile check is switched on, Web3Forms needs it to verify with Cloudflare
      data.delete(TOKEN_FIELD);
      if (typeof TURNSTILE_VIA_WEB3FORMS !== 'undefined' && TURNSTILE_VIA_WEB3FORMS === true) {
        data.append(W3F_TOKEN_FIELD, token);
      }
      data.append('access_key', key);
      await post(data);
      say(SENT);
      form.reset();
      // consent.ts defines this only once the visitor has accepted, so no consent means no conversion
      window.gtag_report_conversion?.();
    } catch (err) {
      console.warn('form:', err instanceof Error ? err.message : err);
      say(failMessage(), true);
    } finally {
      btn.disabled = false;
      btn.textContent = 'Send message';
      resetTurnstile();
      busy = false;
    }
  }

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    if (busy) return;
    let firstBad: HTMLElement | null = null;
    for (const [fieldId, errorId, ok, message] of CHECKS) {
      const field = document.getElementById(fieldId) as HTMLInputElement | HTMLTextAreaElement | null;
      const error = document.getElementById(errorId);
      if (!field) continue;
      const valid = ok(field.value);
      if (error) error.textContent = valid ? '' : message;
      field.setAttribute('aria-invalid', String(!valid));
      if (!valid && !firstBad) firstBad = field;
    }
    say('');
    if (firstBad) firstBad.focus();
    else void send();
  });

  // Turnstile isn't needed for first paint, so wait until the page has loaded
  const later = (): void => {
    if ('requestIdleCallback' in window) requestIdleCallback(loadTurnstile, { timeout: 2000 });
    else setTimeout(loadTurnstile, 0);
  };
  if (document.readyState === 'complete') later();
  else addEventListener('load', later, { once: true });
}

function initEmailLinks(): void {
  const email = contactEmail();
  if (!email) return;
  document.querySelectorAll<HTMLAnchorElement>('.js-email-link').forEach((el) => {
    // only swap text that is the address itself, so "Email us" style links keep their words
    if (el.textContent?.trim() === el.href.replace(/^mailto:/, '')) el.textContent = email;
    el.href = 'mailto:' + email;
  });
}

initContactForm();
initEmailLinks();

export {};
