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

    await page.goto('/app/');
    await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
    await shot('1-sign-in');

    await page.getByRole('button', { name: 'Try the demo' }).click();
    await expect(page.getByText('BA-1A', { exact: true })).toBeVisible();
    await shot('2-water-billing');

    await page.getByRole('tab', { name: /Rent & Overdue/i }).click();
    await expect(page.getByText('GP-T3-15C')).toBeVisible();
    await shot('3-rent-overdue');

    await page.getByRole('tab', { name: /Print Slips/i }).click();
    await expect(page.locator('.slip-card')).toHaveCount(24);
    await shot('4-print-slips');

    // Nothing may overflow sideways.
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(0);
  });
}
