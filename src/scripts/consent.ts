// Google Ads and Tawk.to load only after "Accept all". Nothing optional is in the
// HTML, so before a choice, and after "Reject optional", the page makes no request
// to either.
const STORAGE_KEY = 'cookie_consent';
const ACCEPTED = 'accepted';
const REJECTED = 'rejected';

const TAG_ID = 'AW-17937524967';
const GTAG_SRC = `https://www.googletagmanager.com/gtag/js?id=${TAG_ID}`;
const TAWK_SRC = 'https://embed.tawk.to/587cc162e8239e1d977994c5/default';

// cookies gtag and Tawk set on our own domain. Their cookies on google.com,
// doubleclick.net and tawk.to are third-party and out of our reach.
const OPTIONAL_COOKIE = /^(_ga($|_)|_gid$|_gat|_gcl_|__tawkuuid$|TawkConnectionTime$|twk_|tawk)/i;
const OPTIONAL_STORAGE = /^(twk_|tawk)/i;

declare global {
  interface Window {
    dataLayer?: unknown[];
    gtag?: (...args: unknown[]) => void;
    gtag_report_conversion?: (url?: string) => boolean;
  }
}

function readChoice(): string | null {
  try {
    return localStorage.getItem(STORAGE_KEY);
  } catch {
    // storage blocked (some private modes): treat as no choice, so nothing loads
    return null;
  }
}

function storeChoice(value: string): void {
  try {
    localStorage.setItem(STORAGE_KEY, value);
  } catch {
    // the choice still holds for this page view
  }
}

function addScript(src: string, attrs: Record<string, string> = {}): void {
  const s = document.createElement('script');
  s.async = true;
  s.src = src;
  for (const [k, v] of Object.entries(attrs)) s.setAttribute(k, v);
  document.head.append(s);
}

let loaded = false;

function loadGoogle(): void {
  window.dataLayer = window.dataLayer || [];
  // gtag.js reads Arguments objects off the dataLayer, not arrays, so this has to
  // stay a plain function pushing `arguments`, exactly like Google's snippet
  window.gtag = function gtag() {
    // eslint-disable-next-line prefer-rest-params
    window.dataLayer?.push(arguments);
  };
  window.gtag('js', new Date());
  window.gtag('config', TAG_ID);

  // same event as the old inline snippet; contact.ts calls it after a successful send
  window.gtag_report_conversion = (url?: string): boolean => {
    const callback = (): void => {
      if (typeof url !== 'undefined') window.location.href = url;
    };
    window.gtag?.('event', 'conversion', {
      send_to: 'AW-17937524967/sOnwCLG1mvQbEOfRo-lC',
      value: 1.0,
      currency: 'USD',
      transaction_id: '',
      event_callback: callback,
    });
    return false;
  };

  addScript(GTAG_SRC);
}

function loadOptional(): void {
  if (loaded) return;
  loaded = true;
  loadGoogle();
  addScript(TAWK_SRC, { charset: 'UTF-8', crossorigin: '*' });
}

// a cookie set with Domain=.techlake.co only goes if we expire it with that same
// domain, so try the bare host and every parent
function expireCookie(name: string): void {
  const parts = location.hostname.split('.');
  const domains = [''];
  for (let i = 0; i < parts.length - 1; i++) {
    const d = parts.slice(i).join('.');
    domains.push(`; domain=${d}`, `; domain=.${d}`);
  }
  for (const domain of domains) {
    document.cookie = `${name}=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/${domain}`;
  }
}

function clearOptional(): void {
  for (const pair of document.cookie.split(';')) {
    const name = pair.split('=')[0].trim();
    if (name && OPTIONAL_COOKIE.test(name)) expireCookie(name);
  }
  for (const store of [localStorage, sessionStorage]) {
    try {
      for (const key of Object.keys(store)) if (OPTIONAL_STORAGE.test(key)) store.removeItem(key);
    } catch {
      // nothing to clear if storage is blocked
    }
  }
}

function initConsent(): void {
  const overlay = document.getElementById('cookieOverlay');
  const acceptBtn = document.getElementById('cookieAccept');
  const rejectBtn = document.getElementById('cookieReject');
  if (!overlay || !acceptBtn || !rejectBtn) return;

  const settingsBtn = document.getElementById('cookieSettings');
  // where focus goes back to when the banner was opened from "Cookie settings"
  let returnTo: HTMLElement | null = null;

  const close = (): void => {
    overlay.classList.remove('active');
    returnTo?.focus();
    returnTo = null;
  };

  const choice = readChoice();
  if (choice === ACCEPTED) loadOptional();
  else if (choice !== REJECTED) setTimeout(() => overlay.classList.add('active'), 500);

  acceptBtn.addEventListener('click', () => {
    storeChoice(ACCEPTED);
    close();
    loadOptional();
  });

  rejectBtn.addEventListener('click', () => {
    storeChoice(REJECTED);
    if (loaded || choice === ACCEPTED) {
      // scripts already running can't be unloaded, so wipe what they left on
      // our domain and start a clean page that won't load them again
      clearOptional();
      location.reload();
      return;
    }
    close();
  });

  settingsBtn?.addEventListener('click', () => {
    returnTo = settingsBtn;
    overlay.classList.add('active');
    // move focus in, otherwise keyboard users have to tab past the whole page to reach it
    acceptBtn.focus();
  });
}

initConsent();

export {};
