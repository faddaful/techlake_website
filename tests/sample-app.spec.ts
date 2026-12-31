import { test, expect, presetConsent, reachSampleApp, BROKEN_MOUSE_REASON, type StoryMode } from './fixtures';

// "Robot rota", the made-up app in the services sequence. It has to work by
// pointer and keyboard, and keep its state in aria-pressed. Runs twice: once in
// the scroll story (the app is reached at the Personal stage, the swatches at
// Industrial) and once still, under reduced motion.

for (const variant of ['story', 'still'] as const) {
  test.describe(`Sample app (${variant})`, () => {
    if (variant === 'still') test.use({ reducedMotion: 'reduce' });

    test.beforeEach(async ({ page }, info) => {
      await presetConsent(page, 'rejected');
      await page.goto('/');
      const mode: StoryMode = await reachSampleApp(page);
      info.annotations.push({ type: 'story mode', description: mode });
      if (variant === 'still') expect(mode).toBe('still');
    });

    test('is the robot jobs app, with its five jobs', async ({ page }) => {
      const mock = page.locator('#mock');
      await expect(mock.locator('.pn b')).toHaveText('Robot rota');
      await expect(mock.locator('.pn span:not(.tag)')).toHaveText(['Today', 'Calendar', 'Robots', 'Reports']);
      await expect(mock.locator('.ph b')).toHaveText("Tuesday's jobs");
      await expect(mock.locator('.pr small')).toHaveText('jobs done');
      await expect(mock.locator('#list .v b')).toHaveText(['Pallet move', 'Arm calibration', 'Coding lesson', 'Roof survey', 'Floor clean']);
      await expect(mock.locator('#list .v small')).toHaveText([
        '09:00, Warehouse rover',
        '10:30, Factory arm 2',
        '12:15, Classroom robot',
        '14:00, Drone 1',
        '15:30, Home robot',
      ]);
    });

    test('starts at 2 of 5 with the right rows ticked', async ({ page }) => {
      await expect(page.locator('#cnt')).toHaveText('2 of 5');
      await expect(page.locator('#list .v')).toHaveCount(5);
      const pressed = await page.locator('#list .v').evaluateAll((els) => els.map((e) => e.getAttribute('aria-pressed')));
      expect(pressed).toEqual(['true', 'true', 'false', 'false', 'false']);
      await expect(page.getByText('Sample app, made up for this page.')).toBeVisible();
    });

    test('ticking and unticking a job updates the count and the ring', async ({ page, mouseInputWorks }) => {
      test.skip(!mouseInputWorks, BROKEN_MOUSE_REASON);
      const row = page.locator('#list .v[data-i="2"]');
      const ring = () => page.locator('#arc').evaluate((el) => (el as SVGElement).style.strokeDashoffset);
      const before = await ring();

      await row.click();
      await expect(row).toHaveAttribute('aria-pressed', 'true');
      await expect(page.locator('#cnt')).toHaveText('3 of 5');
      expect(await ring()).not.toBe(before);

      await row.click();
      await expect(row).toHaveAttribute('aria-pressed', 'false');
      await expect(page.locator('#cnt')).toHaveText('2 of 5');
      expect(await ring()).toBe(before);
    });

    test('rows toggle from the keyboard', async ({ page }) => {
      const row = page.locator('#list .v[data-i="3"]');
      await row.focus();
      await page.keyboard.press('Space');
      await expect(row).toHaveAttribute('aria-pressed', 'true');
      await page.keyboard.press('Enter');
      await expect(row).toHaveAttribute('aria-pressed', 'false');
      await expect(page.locator('#cnt')).toHaveText('2 of 5');
    });

    test('Add job adds two rows, then the day is full and focus stays in the app', async ({ page, mouseInputWorks }) => {
      test.skip(!mouseInputWorks, BROKEN_MOUSE_REASON);
      const add = page.locator('#add');
      await expect(add).toHaveText('Add job');

      await add.click();
      await expect(page.locator('#list .v')).toHaveCount(6);
      await expect(page.locator('#cnt')).toHaveText('2 of 6');
      await expect(add).toBeEnabled();

      await add.focus();
      await page.keyboard.press('Enter');
      await expect(page.locator('#list .v')).toHaveCount(7);
      await expect(page.locator('#cnt')).toHaveText('2 of 7');
      await expect(page.locator('#list .v b').nth(5)).toHaveText('Battery swap');
      await expect(page.locator('#list .v b').nth(6)).toHaveText('Safety check');
      await expect(add).toHaveText('Day is full');
      await expect(add).toBeDisabled();
      // the disabled button drops focus, so it moves to the new row
      await expect(page.locator('#list .v').last()).toBeFocused();

      // new rows work like the first five
      await page.locator('#list .v').last().click();
      await expect(page.locator('#cnt')).toHaveText('3 of 7');
    });

    test('colour swatches switch the app colour, one pressed at a time', async ({ page, mouseInputWorks }) => {
      test.skip(!mouseInputWorks, BROKEN_MOUSE_REASON);
      const sw = page.locator('#sw');
      await reachSampleApp(page, 'industrial');
      await expect(sw).toBeVisible();
      for (const name of ['Blue', 'Green', 'Red']) {
        await expect(sw.getByRole('button', { name, exact: true })).toBeVisible();
      }
      await expect(sw.getByRole('button', { name: 'Blue' })).toHaveAttribute('aria-pressed', 'true');

      const appColour = () => page.locator('#mock').evaluate((el) => getComputedStyle(el).getPropertyValue('--app').trim());
      const blue = await appColour();

      await sw.getByRole('button', { name: 'Green' }).click();
      await expect(sw.getByRole('button', { name: 'Green' })).toHaveAttribute('aria-pressed', 'true');
      await expect(sw.getByRole('button', { name: 'Blue' })).toHaveAttribute('aria-pressed', 'false');
      await expect(sw.getByRole('button', { name: 'Red' })).toHaveAttribute('aria-pressed', 'false');
      expect(await appColour()).not.toBe(blue);

      await sw.getByRole('button', { name: 'Red' }).focus();
      await page.keyboard.press('Enter');
      await expect(sw.getByRole('button', { name: 'Red' })).toHaveAttribute('aria-pressed', 'true');
      await expect(sw.getByRole('button', { name: 'Green' })).toHaveAttribute('aria-pressed', 'false');
    });
  });
}
