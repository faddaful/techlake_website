// Phase 1 keeps today's behaviour: consent gates Tawk.to only. Google loads
// from the head regardless, which is a known problem to fix later.
const STORAGE_KEY = 'cookie_consent';
const TAWK_SRC = 'https://embed.tawk.to/587cc162e8239e1d977994c5/default';

function loadTawkTo(): void {
  const s1 = document.createElement('script');
  const s0 = document.getElementsByTagName('script')[0];
  s1.async = true;
  s1.src = TAWK_SRC;
  s1.setAttribute('charset', 'UTF-8');
  s1.setAttribute('crossorigin', '*');
  if (s0?.parentNode) {
    s0.parentNode.insertBefore(s1, s0);
  } else {
    document.head.appendChild(s1);
  }
}

function initConsent(): void {
  const overlay = document.getElementById('cookieOverlay');
  const acceptBtn = document.getElementById('cookieAccept');
  const rejectBtn = document.getElementById('cookieReject');
  if (!overlay || !acceptBtn || !rejectBtn) return;

  const consent = localStorage.getItem(STORAGE_KEY);
  if (!consent) {
    setTimeout(() => overlay.classList.add('active'), 500);
  } else if (consent === 'accepted') {
    loadTawkTo();
  }

  acceptBtn.addEventListener('click', () => {
    localStorage.setItem(STORAGE_KEY, 'accepted');
    overlay.classList.remove('active');
    loadTawkTo();
  });

  rejectBtn.addEventListener('click', () => {
    localStorage.setItem(STORAGE_KEY, 'rejected');
    overlay.classList.remove('active');
  });
}

initConsent();
