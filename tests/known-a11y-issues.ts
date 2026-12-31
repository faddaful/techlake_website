// axe violations we know about and have accepted for now. The axe spec fails on
// anything not listed here, and also fails when a listed issue stops showing up,
// so remove the entry in the same change that fixes it. Never add a whole rule
// or a broad selector. New violations are bugs to fix, not entries for this list.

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

export const KNOWN_A11Y_ISSUES: readonly KnownIssue[] = [];
