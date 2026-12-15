// WCAG violations the pre-redesign site already has. The redesign (phases 3 to
// 5) has to fix every one. The axe spec fails on anything not listed here, and
// also fails when a listed issue stops showing up, so remove the entry in the
// same change that fixes it. Never add a whole rule or a broad selector.
//
// All of these are --text-muted (#71717a) on the dark surfaces. Same result in
// Chromium, WebKit and Firefox at every size and in every scan state.

export type ScanState = 'banner-open' | 'banner-dismissed' | 'menu-open';

export interface KnownIssue {
  rule: string;
  // axe's target for the node, as printed in a failing run
  target: string;
  pages: readonly string[];
  // leave out to mean every state the page is scanned in
  states?: readonly ScanState[];
  // phone | tablet | desktop; leave out to mean every size
  sizes?: readonly string[];
  note: string;
}

const ALL = ['/', '/privacy-policy.html', '/terms-and-conditions.html', '/thank-you.html'] as const;

export const KNOWN_A11Y_ISSUES: readonly KnownIssue[] = [
  // footer, on every page: 3.87:1 on #121214
  { rule: 'color-contrast', target: '.footer-brand > p', pages: ALL, note: 'footer tagline, 3.87:1' },
  { rule: 'color-contrast', target: '.footer-links:nth-child(2) > h4', pages: ALL, note: 'footer column heading, 3.87:1' },
  { rule: 'color-contrast', target: '.footer-links:nth-child(3) > h4', pages: ALL, note: 'footer column heading, 3.87:1' },
  { rule: 'color-contrast', target: '.footer-links:nth-child(4) > h4', pages: ALL, note: 'footer column heading, 3.87:1' },
  { rule: 'color-contrast', target: '.footer-bottom > p', pages: ALL, note: 'copyright line, 3.87:1' },
  {
    rule: 'color-contrast',
    target: '.footer-legal-links > a[href$="privacy-policy.html"]',
    pages: ALL,
    note: 'footer legal link, 3.87:1',
  },
  {
    rule: 'color-contrast',
    target: '.footer-legal-links > a[href$="terms-and-conditions.html"]',
    pages: ALL,
    note: 'footer legal link, 3.87:1',
  },

  // home only
  {
    rule: 'color-contrast',
    target: '.contact-detail:nth-child(4) > div:nth-child(2) > h4',
    pages: ['/'],
    note: 'contact detail label, 4.09:1 on #0a0a0b',
  },
  {
    rule: 'color-contrast',
    target: '.contact-detail:nth-child(5) > div:nth-child(2) > h4',
    pages: ['/'],
    note: 'contact detail label, 4.09:1 on #0a0a0b',
  },
  {
    rule: 'color-contrast',
    target: '.product-own-placeholder:nth-child(2)',
    pages: ['/'],
    note: '"More products coming" box, 3.73:1; the box itself is being dropped',
  },
  {
    rule: 'color-contrast',
    target: '.product-own-placeholder:nth-child(3)',
    pages: ['/'],
    note: '"More products coming" box, 3.73:1; the box itself is being dropped',
  },
];
