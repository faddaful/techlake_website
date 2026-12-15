// js/config.php prints these as top-level `const`s, so they're global lexical
// bindings and not window properties. Read them with typeof, never window.X.
declare global {
  const TECHLAKE_FORM_KEY: string | undefined;
  const CRIBFIN_FORM_KEY: string | undefined;
  const CRIBFIN_WHATSAPP: string | undefined;
  const CONTACT_EMAIL: string | undefined;
  const CRIBFIN_EMAIL: string | undefined;
  // only defined on pages that render ThirdPartyHead with forms={true}
  function gtag_report_conversion(url?: string): boolean;
}

const EMAIL_PATTERN = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;

const SUCCESS_HTML =
  '<div class="form-success">' +
  '<div class="form-success-icon"><svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg></div>' +
  '<h3>Message sent</h3>' +
  '<p>Thanks for reaching out. We will be back within one working day.</p>' +
  '</div>';

function showError(id: string): void {
  document.getElementById(id)?.classList.add('visible');
}

function initContactForm(): void {
  const form = document.getElementById('mainContactForm');
  if (!(form instanceof HTMLFormElement)) return;

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    let valid = true;
    const nameEl = document.getElementById('contact-name') as HTMLInputElement | null;
    const emailEl = document.getElementById('contact-email') as HTMLInputElement | null;
    const messageEl = document.getElementById('contact-message') as HTMLTextAreaElement | null;

    document.querySelectorAll('.form-error').forEach((el) => el.classList.remove('visible'));

    const name = nameEl?.value.trim() ?? '';
    const email = emailEl?.value.trim() ?? '';
    const message = messageEl?.value.trim() ?? '';

    if (!name) {
      showError('name-error');
      valid = false;
    }
    if (!email || !EMAIL_PATTERN.test(email)) {
      showError('email-error');
      valid = false;
    }
    if (!message) {
      showError('message-error');
      valid = false;
    }
    if (!valid) return;

    const btn = document.getElementById('mainFormBtn') as HTMLButtonElement | null;
    const resetButton = (): void => {
      if (!btn) return;
      btn.disabled = false;
      btn.textContent = 'Send message';
    };
    if (btn) {
      btn.disabled = true;
      btn.textContent = 'Sending...';
    }

    const data = new FormData(form);
    data.append(
      'access_key',
      typeof TECHLAKE_FORM_KEY !== 'undefined' && TECHLAKE_FORM_KEY ? TECHLAKE_FORM_KEY : '',
    );

    if (!data.get('cf-turnstile-response')) {
      resetButton();
      alert('Security check not completed. Please wait a moment and try again.');
      return;
    }
    // Web3Forms rejects the whole submission if this field is present
    data.delete('cf-turnstile-response');

    try {
      const res = await fetch('https://api.web3forms.com/submit', { method: 'POST', body: data });
      const json = (await res.json()) as { success?: boolean };
      if (json.success) {
        const card = form.closest('.contact-form-card');
        if (card) card.innerHTML = SUCCESS_HTML;
        if (typeof gtag_report_conversion === 'function') gtag_report_conversion();
      } else {
        resetButton();
        alert('Something went wrong. Please try again or contact us directly.');
      }
    } catch {
      resetButton();
      alert('Something went wrong. Please email info@techlake.co directly.');
    }
  });
}

function initEmailLinks(): void {
  const email = typeof CONTACT_EMAIL !== 'undefined' && CONTACT_EMAIL ? CONTACT_EMAIL : '';
  if (!email) return;
  document.querySelectorAll<HTMLAnchorElement>('.js-email-link').forEach((el) => {
    el.href = 'mailto:' + email;
  });
}

initContactForm();
initEmailLinks();

export {};
