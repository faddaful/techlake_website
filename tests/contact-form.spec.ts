import type { Page } from '@playwright/test';
import { test, expect, BROKEN_MOUSE_REASON, mockTurnstile, mockWeb3Forms, presetConsent } from './fixtures';

const SEND_TO = 'AW-17937524967/sOnwCLG1mvQbEOfRo-lC';
const EXPECTED_FIELDS = ['name', 'email', 'company', 'message', 'subject', 'website_url', 'access_key'];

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
  await page.fill('#contact-name', 'Test Person');
  await page.fill('#contact-email', 'test@example.com');
  await page.fill('#contact-company', 'Example Ltd');
  await page.fill('#contact-message', 'Automated test message. Please ignore.');
}

test.describe('Contact form', () => {
  test.beforeEach(async ({ page, mouseInputWorks }) => {
    test.skip(!mouseInputWorks, BROKEN_MOUSE_REASON);
    await presetConsent(page, 'rejected');
  });

  test('empty submit shows all three errors', async ({ page }) => {
    await page.goto('/#contact');
    await page.click('#mainFormBtn');
    await expect(page.locator('#name-error')).toBeVisible();
    await expect(page.locator('#email-error')).toBeVisible();
    await expect(page.locator('#message-error')).toBeVisible();
  });

  test('bad email shows only the email error', async ({ page }) => {
    await page.goto('/#contact');
    await page.fill('#contact-name', 'Test Person');
    await page.fill('#contact-email', 'not-an-email');
    await page.fill('#contact-message', 'Hello');
    await page.click('#mainFormBtn');
    await expect(page.locator('#email-error')).toBeVisible();
    await expect(page.locator('#name-error')).toBeHidden();
    await expect(page.locator('#message-error')).toBeHidden();
  });

  test('successful submission posts the right fields and fires the conversion once', async ({ page }) => {
    const posts = await mockWeb3Forms(page, { success: true, message: 'mocked' });
    await mockTurnstile(page);
    const dialogs: string[] = [];
    page.on('dialog', async (d) => {
      dialogs.push(d.message());
      await d.dismiss();
    });

    await page.goto('/#contact');
    await expect(page.locator('.cf-turnstile input[name="cf-turnstile-response"]')).toHaveCount(1);
    await spyOnConversion(page);

    await fillValid(page);
    await page.click('#mainFormBtn');

    await expect(page.locator('.contact-form-card .form-success')).toBeVisible();
    await expect(page.locator('.contact-form-card')).toContainText('Message sent');
    await expect(page.locator('#mainContactForm')).toHaveCount(0);

    expect(posts).toHaveLength(1);
    const fields = posts[0].fields;
    for (const f of EXPECTED_FIELDS) expect(fields, `posted body should include ${f}`).toContain(f);
    expect(fields).not.toContain('cf-turnstile-response');

    const counts = await conversionCounts(page);
    expect(counts.calls).toBe(1);
    expect(counts.events).toBe(1);
    expect(counts.sendTo).toEqual([SEND_TO]);
    expect(dialogs).toEqual([]);
  });

  test('failed submission does not fire the conversion and resets the button', async ({ page }) => {
    const posts = await mockWeb3Forms(page, { success: false, message: 'mocked failure' });
    await mockTurnstile(page);
    const dialog = page.waitForEvent('dialog');
    page.on('dialog', (d) => d.dismiss());

    await page.goto('/#contact');
    await expect(page.locator('.cf-turnstile input[name="cf-turnstile-response"]')).toHaveCount(1);
    await spyOnConversion(page);

    await fillValid(page);
    await page.click('#mainFormBtn');
    await dialog;

    expect(posts).toHaveLength(1);
    const btn = page.locator('#mainFormBtn');
    await expect(btn).toBeEnabled();
    await expect(btn).toHaveText('Send message');
    await expect(page.locator('#mainContactForm')).toBeVisible();
    await expect(page.locator('.form-success')).toHaveCount(0);

    const counts = await conversionCounts(page);
    expect(counts.calls).toBe(0);
    expect(counts.events).toBe(0);
  });
});
