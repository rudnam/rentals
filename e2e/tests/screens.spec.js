// Screenshots of the main screens at phone and desktop width.
const { test, expect } = require('./fixtures');

for (const [name, viewport] of [
  ['phone', { width: 390, height: 844 }],
  ['desktop', { width: 1280, height: 800 }],
]) {
  test(`screens at ${name} width`, async ({ page }) => {
    await page.setViewportSize(viewport);
    const shot = (label) => page.screenshot({ path: test.info().outputPath(`${name}-${label}.png`), fullPage: true });

    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await shot('0-introduction');

    await page.goto('/privacy');
    await expect(page.getByRole('heading', { name: 'Privacy', level: 1 })).toBeVisible();
    await shot('0-privacy');

    await page.goto('/app/');
    await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
    await shot('1-sign-in');

    await page.getByRole('button', { name: 'Try the demo' }).click();
    const heading = (text) => page.getByRole('heading', { name: text, level: 1 });
    const overflow = () => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    await expect(page.getByRole('heading', { name: /December rent$/, level: 1 })).toBeVisible();
    await page.waitForTimeout(300);
    await shot('2-home');
    for (const [i, name] of ['Units', 'Water', 'History', 'Slips'].entries()) {
      await page.getByRole('navigation').getByRole('button', { name }).click();
      await expect(heading(name)).toBeVisible();
      await page.waitForTimeout(300); // let it settle
      await shot(`${i + 3}-${name.toLowerCase()}`);
      expect(await overflow(), name).toBeLessThanOrEqual(0);
    }
    await page.goto('/app/#/settings');
    await expect(heading('Settings')).toBeVisible();
    await page.locator('summary').first().click();
    await page.waitForTimeout(300);
    await shot('7-settings');
    await page.getByRole('button', { name: 'Dark', exact: true }).click();
    await page.goto('/app/#/home');
    await page.waitForTimeout(300);
    await shot('2-home-dark');
    await page.goto('/app/#/settings');
    await page.getByRole('button', { name: 'Light', exact: true }).click();
    await page.goto('/app/#/units');
    await page.locator('.unit-list button').first().click();
    await page.waitForTimeout(500);
    await page.screenshot({ path: test.info().outputPath(`${name}-8-unit.png`) });
    await page.getByRole('button', { name: 'Edit', exact: true }).click();
    await page.waitForTimeout(300);
    await page.screenshot({ path: test.info().outputPath(`${name}-9-edit-unit.png`) });

    // Nothing may overflow sideways.
    expect(await overflow()).toBeLessThanOrEqual(0);
  });
}
