import type { Page } from '@playwright/test';
import {
  test,
  expect,
  BROKEN_MOUSE_REASON,
  mockTurnstile,
  mockWeb3Forms,
  presetConsent,
  type Web3FormsMock,
  type Web3FormsReply,
} from './fixtures';

const SEND_TO = 'AW-17937524967/sOnwCLG1mvQbEOfRo-lC';
const EXPECTED_FIELDS = ['name', 'email', 'company', 'message', 'subject', 'website_url', 'access_key'];

// word for word from src/scripts/contact.ts
const MSG = {
  name: 'Enter your name.',
  email: 'Enter an email address like you@company.com.',
  message: 'Tell us a little about the idea.',
  noToken: 'The security check has not finished. Wait a moment, then send again.',
  sent: 'Message sent. We will reply within one working day.',
};

// the fallback address is the one agreed exception allowed in the HTML
const failText = (email: string) => `Your message was not sent. Try again, or email ${email}.`;

// after the hidden box caught a message
const trapText = (email: string) => `Your message was not sent. Press Send message again, or email ${email}.`;

// read from the page so no config.php value is ever written into a test
async function contactEmail(page: Page): Promise<string> {
  return String(await page.evaluate("typeof CONTACT_EMAIL === 'string' && CONTACT_EMAIL ? CONTACT_EMAIL : 'info@techlake.co'"));
}

// counts calls to gtag_report_conversion and conversion events pushed to dataLayer
async function spyOnConversion(page: Page): Promise<void> {
  await page.evaluate(() => {
    const w = window as unknown as {
      gtag_report_conversion?: (url?: string) => boolean;
      __conversionCalls: number;
    };
    w.__conversionCalls = 0;
    const original = w.gtag_report_conversion;
    if (typeof original !== 'function') return;
    w.gtag_report_conversion = (url?: string) => {
      w.__conversionCalls += 1;
      return original(url);
    };
  });
}

async function conversionCounts(page: Page): Promise<{ calls: number; events: number; sendTo: string[] }> {
  return page.evaluate(() => {
    const w = window as unknown as { __conversionCalls: number; dataLayer?: unknown[] };
    const events = (w.dataLayer ?? []).filter(
      (e) => (e as ArrayLike<unknown>)[0] === 'event' && (e as ArrayLike<unknown>)[1] === 'conversion',
    ) as ArrayLike<unknown>[];
    return {
      calls: w.__conversionCalls,
      events: events.length,
      sendTo: events.map((e) => String((e[2] as { send_to?: string } | undefined)?.send_to ?? '')),
    };
  });
}

async function fillValid(page: Page): Promise<void> {
  await page.fill('#nm', 'Test Person');
  await page.fill('#em', 'test@example.com');
  await page.fill('#co', 'Example Ltd');
  await page.fill('#ms', 'Automated test message. Please ignore.');
}

// Turnstile loads after `load` at idle, capped at 2s. Wait for the stub's token.
async function openForm(page: Page): Promise<void> {
  await page.goto('/#contact');
  await expect(page.locator('#ts input[name="cf-turnstile-response"]')).toHaveCount(1, { timeout: 10_000 });
  await spyOnConversion(page);
}

test.describe('Contact form', () => {
  // the conversion only exists once the visitor has accepted, so the main path
  // runs accepted. Google and Tawk are still aborted by the fixture.
  test.beforeEach(async ({ page, mouseInputWorks }) => {
    test.skip(!mouseInputWorks, BROKEN_MOUSE_REASON);
    await presetConsent(page, 'accepted');
  });

  test('form is set up for inline, announced errors', async ({ page }) => {
    await page.goto('/#contact');
    await expect(page.locator('form#form')).toHaveAttribute('novalidate', '');
    for (const [field, err] of [['#nm', 'e1'], ['#em', 'e2'], ['#ms', 'e3']]) {
      await expect(page.locator(`#${err}`)).toHaveAttribute('role', 'alert');
      await expect(page.locator(`#${err}`)).toHaveText('');
      await expect(page.locator(field)).toHaveAttribute('aria-describedby', err);
    }
    await expect(page.locator('#said')).toHaveAttribute('role', 'status');
    await expect(page.locator('#send')).toHaveText('Send message');
    await expect(page.locator('#send')).toHaveAttribute('type', 'submit');
    await expect(page.locator('input[name="subject"][type="hidden"]')).toHaveCount(1);
    await expect(page.locator('#website_url[name="website_url"]')).toHaveCount(1);
  });

  test('empty submit shows all three errors, marks fields invalid and focuses the first', async ({ page }) => {
    const { posts } = await mockWeb3Forms(page, { json: { success: true } });
    const dialogs: string[] = [];
    page.on('dialog', (d) => {
      dialogs.push(d.message());
      void d.dismiss();
    });
    await page.goto('/#contact');
    await page.click('#send');
    await expect(page.locator('#e1')).toHaveText(MSG.name);
    await expect(page.locator('#e2')).toHaveText(MSG.email);
    await expect(page.locator('#e3')).toHaveText(MSG.message);
    for (const f of ['#nm', '#em', '#ms']) await expect(page.locator(f)).toHaveAttribute('aria-invalid', 'true');
    await expect(page.locator('#nm')).toBeFocused();
    expect(posts).toHaveLength(0);
    expect(dialogs).toEqual([]);
  });

  test('bad email shows only the email error, and errors clear once fixed', async ({ page }) => {
    await page.goto('/#contact');
    await page.fill('#nm', 'Test Person');
    await page.fill('#em', 'not-an-email');
    await page.fill('#ms', 'Hello');
    await page.click('#send');
    await expect(page.locator('#e2')).toHaveText(MSG.email);
    await expect(page.locator('#e1')).toHaveText('');
    await expect(page.locator('#e3')).toHaveText('');
    await expect(page.locator('#em')).toHaveAttribute('aria-invalid', 'true');
    await expect(page.locator('#nm')).toHaveAttribute('aria-invalid', 'false');
    await expect(page.locator('#em')).toBeFocused();

    // no token yet is fine here: the next message proves validation passed
    await page.fill('#em', 'test@example.com');
    await page.click('#send');
    await expect(page.locator('#e2')).toHaveText('');
    await expect(page.locator('#em')).toHaveAttribute('aria-invalid', 'false');
  });

  test('successful submission posts the right fields and fires the conversion once, after the reply', async ({ page }) => {
    const mock = await mockWeb3Forms(page, { json: { success: true, message: 'mocked' } }, { hold: true });
    await mockTurnstile(page);
    await openForm(page);

    const opts = await page.evaluate(() => (window as unknown as { __turnstile: { lastOpts: unknown } }).__turnstile.lastOpts);
    const size = await page.locator('#ts').evaluate((el) => (el.clientWidth < 300 ? 'compact' : 'normal'));
    expect(opts, 'turnstile.render gets a sitekey and a size that fits').toEqual({ hasSitekey: true, size });

    await fillValid(page);
    await page.click('#send');

    // in flight: button says Sending, is disabled, no conversion yet
    await expect(page.locator('#send')).toHaveText('Sending');
    await expect(page.locator('#send')).toBeDisabled();
    await expect.poll(() => mock.posts.length).toBe(1);
    expect((await conversionCounts(page)).calls).toBe(0);

    mock.release();
    await expect(page.locator('#said')).toHaveText(MSG.sent);
    await expect(page.locator('#said')).not.toHaveClass(/\bbad\b/);
    await expect(page.locator('#send')).toHaveText('Send message');
    await expect(page.locator('#send')).toBeEnabled();
    await expect(page.locator('#nm')).toHaveValue('');
    await expect(page.locator('#ms')).toHaveValue('');

    const fields = mock.posts[0].fields;
    for (const f of EXPECTED_FIELDS) expect(fields, `posted body should include ${f}`).toContain(f);
    expect(fields).not.toContain('cf-turnstile-response');

    const counts = await conversionCounts(page);
    expect(counts.calls).toBe(1);
    expect(counts.events).toBe(1);
    expect(counts.sendTo).toEqual([SEND_TO]);

    // the widget is reset so a second message gets a fresh token
    const resets = await page.evaluate(() => (window as unknown as { __turnstile: { resets: number } }).__turnstile.resets);
    expect(resets).toBeGreaterThanOrEqual(1);
  });

  test('a double submit posts once and converts once', async ({ page }) => {
    const mock = await mockWeb3Forms(page, { json: { success: true } }, { hold: true });
    await mockTurnstile(page);
    await openForm(page);
    await fillValid(page);
    await page.evaluate(() => {
      const f = document.getElementById('form') as HTMLFormElement;
      f.requestSubmit();
      f.requestSubmit();
    });
    await expect.poll(() => mock.posts.length).toBe(1);
    mock.release();
    await expect(page.locator('#said')).toHaveText(MSG.sent);
    await page.waitForTimeout(300);
    expect(mock.posts).toHaveLength(1);
    expect((await conversionCounts(page)).calls).toBe(1);
  });

  const failures: [string, Web3FormsReply][] = [
    ['success:false', { json: { success: false, message: 'mocked failure' } }],
    ['HTTP 500', { json: { success: false }, status: 500 }],
    ['a non-JSON reply', { text: '<html>oops</html>' }],
    ['a network error', { abort: true }],
  ];

  for (const [label, reply] of failures) {
    test(`${label} shows the failure message, keeps the input and does not convert`, async ({ page }) => {
      const mock = await mockWeb3Forms(page, reply);
      await mockTurnstile(page);
      await openForm(page);
      await fillValid(page);
      await page.click('#send');

      await expect(page.locator('#said')).toHaveText(failText(await contactEmail(page)));
      await expect(page.locator('#said')).toHaveClass(/\bbad\b/);
      await expect(page.locator('#send')).toHaveText('Send message');
      await expect(page.locator('#send')).toBeEnabled();
      await expect(page.locator('#nm')).toHaveValue('Test Person');
      expect(mock.posts).toHaveLength(1);
      expect(mock.posts[0].fields).not.toContain('cf-turnstile-response');
      expect(await conversionCounts(page)).toMatchObject({ calls: 0, events: 0 });
    });
  }

  test('no reply within 20s counts as a failure', async ({ page }) => {
    const mock = await mockWeb3Forms(page, { hang: true });
    await mockTurnstile(page);
    await openForm(page);
    // fake timers from here on, so the page's 20s abort can be skipped ahead
    await page.clock.install();
    await fillValid(page);
    await page.click('#send');
    await expect.poll(() => mock.posts.length).toBe(1);
    await expect(page.locator('#send')).toHaveText('Sending');

    await page.clock.runFor(19_000);
    await expect(page.locator('#send')).toHaveText('Sending');
    await page.clock.runFor(1_500);
    await expect(page.locator('#said')).toHaveText(failText(await contactEmail(page)));
    await expect(page.locator('#send')).toBeEnabled();
    expect(await conversionCounts(page)).toMatchObject({ calls: 0, events: 0 });
  });

  test('no Turnstile token: asks to wait, posts nothing', async ({ page }) => {
    const mock = await mockWeb3Forms(page, { json: { success: true } });
    await mockTurnstile(page, { withToken: false });
    await page.goto('/#contact');
    await expect
      .poll(() => page.evaluate(() => (window as unknown as { __turnstile?: { renders: number } }).__turnstile?.renders ?? 0))
      .toBe(1);
    await spyOnConversion(page);
    await fillValid(page);
    await page.click('#send');
    await expect(page.locator('#said')).toHaveText(MSG.noToken);
    await expect(page.locator('#said')).toHaveClass(/\bbad\b/);
    expect(mock.posts).toHaveLength(0);
    expect((await conversionCounts(page)).calls).toBe(0);
  });

  // password managers can fill the hidden box for a real person, so a caught message
  // must say it wasn't sent, and sending it again has to work
  const fillTrap = (page: Page) =>
    page.evaluate(() => {
      (document.getElementById('website_url') as HTMLInputElement).value = 'http://spam.example';
    });

  async function expectCaught(page: Page, posts: unknown[]): Promise<void> {
    // role=status is what gets it read out
    const said = page.getByRole('status');
    await expect(said).toHaveText(trapText(await contactEmail(page)));
    await expect(said).toHaveAttribute('id', 'said');
    await expect(said).toHaveClass(/\bbad\b/);
    await expect(said).toBeVisible();
    await expect(page.locator('#website_url')).toHaveValue('');
    await expect(page.locator('#nm')).toHaveValue('Test Person');
    await expect(page.locator('#em')).toHaveValue('test@example.com');
    await expect(page.locator('#co')).toHaveValue('Example Ltd');
    await expect(page.locator('#ms')).toHaveValue('Automated test message. Please ignore.');
    await expect(page.locator('#send')).toHaveText('Send message');
    await expect(page.locator('#send')).toBeEnabled();
    // long enough for a stray post to show up
    await page.waitForTimeout(300);
    expect(posts).toHaveLength(0);
    expect(await conversionCounts(page)).toMatchObject({ calls: 0, events: 0 });
    const resets = await page.evaluate(() => (window as unknown as { __turnstile: { resets: number } }).__turnstile.resets);
    expect(resets, 'the unused Turnstile token is kept').toBe(0);
  }

  async function expectSentOnce(page: Page, mock: Web3FormsMock): Promise<void> {
    await expect(page.locator('#said')).toHaveText(MSG.sent);
    await expect(page.locator('#said')).not.toHaveClass(/\bbad\b/);
    await expect(page.locator('#nm')).toHaveValue('');
    await page.waitForTimeout(300);
    expect(mock.posts).toHaveLength(1);
    for (const f of EXPECTED_FIELDS) expect(mock.posts[0].fields, `posted body should include ${f}`).toContain(f);
    expect(mock.posts[0].trap, 'website_url goes out empty').toBe('');
    expect(await conversionCounts(page)).toMatchObject({ calls: 1, events: 1, sendTo: [SEND_TO] });
  }

  test('hidden box filled: says it was not sent and keeps the input, then a second press sends once', async ({ page }) => {
    const mock = await mockWeb3Forms(page, { json: { success: true } });
    await mockTurnstile(page);
    await openForm(page);
    await fillValid(page);
    await fillTrap(page);
    await page.click('#send');
    await expectCaught(page, mock.posts);

    await page.click('#send');
    await expectSentOnce(page, mock);
  });

  test('hidden box filled again before the second press: caught again, and the third press sends once', async ({ page }) => {
    const mock = await mockWeb3Forms(page, { json: { success: true } });
    await mockTurnstile(page);
    await openForm(page);
    await fillValid(page);
    for (let i = 0; i < 2; i++) {
      await fillTrap(page);
      await page.click('#send');
      await expectCaught(page, mock.posts);
    }
    await page.click('#send');
    await expectSentOnce(page, mock);
  });

  test('the hidden box asks browsers and password managers to leave it alone', async ({ page }) => {
    await page.goto('/#contact');
    const trap = page.locator('#website_url');
    await expect(trap).toHaveAttribute('autocomplete', 'off');
    await expect(trap).toHaveAttribute('tabindex', '-1');
    await expect(trap).toHaveAttribute('data-1p-ignore', /.*/);
    await expect(trap).toHaveAttribute('data-lpignore', 'true');
    await expect(trap).toHaveAttribute('data-bwignore', 'true');
  });

  test('missing TECHLAKE_FORM_KEY fails without posting', async ({ page }) => {
    // a config with no form key; the address is a placeholder, not a real value
    await page.route('**/js/config.php', (route) =>
      route.fulfill({ status: 200, contentType: 'application/javascript', body: 'const CONTACT_EMAIL = "test@example.com";' }),
    );
    const mock = await mockWeb3Forms(page, { json: { success: true } });
    await mockTurnstile(page);
    await openForm(page);
    await fillValid(page);
    await page.click('#send');
    await expect(page.locator('#said')).toHaveText(failText('test@example.com'));
    await expect(page.locator('#said')).toHaveClass(/\bbad\b/);
    expect(mock.posts).toHaveLength(0);
    expect((await conversionCounts(page)).calls).toBe(0);
  });

  test('the contact email link swaps to CONTACT_EMAIL', async ({ page }) => {
    await page.goto('/#contact');
    const email = String(await page.evaluate("typeof CONTACT_EMAIL === 'string' ? CONTACT_EMAIL : ''"));
    expect(email, 'config.php should define CONTACT_EMAIL').not.toBe('');
    const link = page.locator('#contact a.js-email-link');
    await expect(link).toHaveAttribute('href', `mailto:${email}`);
    await expect(link).toHaveText(email);
  });

  test('with TURNSTILE_VIA_WEB3FORMS on, the token is posted once', async ({ page }) => {
    // stand-in config; none of these are real values
    await page.route('**/js/config.php', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/javascript',
        body: 'const TURNSTILE_VIA_WEB3FORMS = true;\nconst TECHLAKE_FORM_KEY = "test-key-not-real";\nconst CONTACT_EMAIL = "test@example.com";',
      }),
    );
    const mock = await mockWeb3Forms(page, { json: { success: true } });
    await mockTurnstile(page);
    await openForm(page);
    await fillValid(page);
    await page.click('#send');
    await expect(page.locator('#said')).toHaveText(MSG.sent);
    expect(mock.posts).toHaveLength(1);
    expect(mock.posts[0].fields.filter((f) => f === 'cf-turnstile-response')).toHaveLength(1);
    for (const f of EXPECTED_FIELDS) expect(mock.posts[0].fields).toContain(f);
  });
});

// a successful send without consent must not convert, and there's nothing to call
test.describe('Contact form conversion needs consent', () => {
  for (const choice of ['rejected', 'none'] as const) {
    test(`success with ${choice === 'none' ? 'no choice made' : 'optional cookies rejected'} gives 0 conversions`, async ({ page, blocked }) => {
      if (choice === 'rejected') await presetConsent(page, 'rejected');
      const mock = await mockWeb3Forms(page, { json: { success: true } });
      await mockTurnstile(page);
      await openForm(page);
      expect(await page.evaluate(() => typeof (window as unknown as { gtag_report_conversion?: unknown }).gtag_report_conversion)).toBe('undefined');
      await fillValid(page);
      // the open banner can sit over the button on small screens; submit the way Enter would
      await page.evaluate(() => (document.getElementById('form') as HTMLFormElement).requestSubmit());
      await expect(page.locator('#said')).toHaveText(MSG.sent);
      expect(mock.posts).toHaveLength(1);
      expect(mock.posts[0].fields).not.toContain('cf-turnstile-response');
      expect(await conversionCounts(page)).toMatchObject({ calls: 0, events: 0 });
      expect(await page.evaluate(() => typeof (window as unknown as { dataLayer?: unknown }).dataLayer)).toBe('undefined');
      expect(blocked.filter((b) => b.label === 'google' || b.label === 'tawk')).toEqual([]);
    });
  }
});
