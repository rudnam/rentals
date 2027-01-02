// Screenshots of the main screens at phone and desktop width.
const { test, expect, openSample } = require('./fixtures');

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

    await openSample(page);
    const heading = (text) => page.getByRole('heading', { name: text, level: 1 });
    const overflow = () => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    await page.waitForTimeout(300);
    await shot('2-home');
    for (const data of [
      { kind: 'income', name: 'Pension', amount: 10651.22, on: '2026-10-05', monthly: true },
      { kind: 'income', name: 'Governors Place condo', amount: 15329, on: '2026-12-03' },
      { kind: 'expense', name: 'Repairs', amount: 3500, on: '2026-12-04' },
    ]) expect((await page.request.post('/api/rentals/money', { data })).status()).toBe(200);
    await page.reload();
    for (const [i, name] of ['Units', 'Water'].entries()) {
      await page.getByRole('navigation').getByRole('button', { name }).click();
      await expect(heading(name)).toBeVisible();
      await page.waitForTimeout(300); // let it settle
      await shot(`${i + 3}-${name.toLowerCase()}`);
      expect(await overflow(), name).toBeLessThanOrEqual(0);
    }
    await page.locator('.to-slips').click();
    await expect(heading('Slips')).toBeVisible();
    await page.waitForTimeout(300);
    await shot('5-slips');
    await page.getByRole('navigation').getByRole('button', { name: 'Money' }).click();
    await expect(heading('December 2026')).toBeVisible();
    await page.waitForTimeout(400);
    await shot('6-money');
    expect(await overflow(), 'Money').toBeLessThanOrEqual(0);
    await page.getByRole('button', { name: 'Add income or expense' }).click();
    await page.waitForTimeout(400);
    await page.screenshot({ path: test.info().outputPath(`${name}-6-money-add.png`) });
    await page.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click();
    await page.getByRole('button', { name: 'All payments' }).click();
    await expect(heading('Payments')).toBeVisible();
    await page.waitForTimeout(300);
    await shot('6-payments');
    await page.goto('/app/#/settings');
    await expect(heading('Settings')).toBeVisible();
    await page.locator('summary').first().click();
    await page.waitForTimeout(300);
    await shot('7-settings');
    await page.getByRole('button', { name: 'What’s new' }).click();
    await page.waitForTimeout(300);
    await page.screenshot({ path: test.info().outputPath(`${name}-7-whats-new.png`) });
    await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click();
    await page.getByRole('button', { name: 'Dark', exact: true }).click();
    await page.goto('/app/#/home');
    await page.waitForTimeout(300);
    await shot('2-home-dark');
    await page.goto('/app/#/money');
    await page.waitForTimeout(400);
    await shot('6-money-dark');
    await page.goto('/app/#/settings');
    await page.getByRole('button', { name: 'Light', exact: true }).click();
    await page.goto('/app/#/units');
    await page.locator('.tile').first().click();
    await page.waitForTimeout(500);
    await page.screenshot({ path: test.info().outputPath(`${name}-8-unit.png`) });
    await page.getByRole('button', { name: 'Edit', exact: true }).click();
    await page.waitForTimeout(300);
    await page.screenshot({ path: test.info().outputPath(`${name}-9-edit-unit.png`) });

    // Nothing may overflow sideways.
    expect(await overflow()).toBeLessThanOrEqual(0);
  });
}

// The owner's phone folds: a narrow screen closed, a nearly square one open.
for (const [name, viewport] of [
  ['fold-closed', { width: 344, height: 882 }],
  ['fold-open', { width: 690, height: 829 }],
]) {
  for (const language of ['en', 'fil']) {
    test(`nothing is cut off, ${name}, ${language}`, async ({ page }) => {
      await page.setViewportSize(viewport);
      await page.clock.setFixedTime(new Date('2026-12-08T09:00:00'));
      await openSample(page);
      await page.evaluate((l) => localStorage.setItem('rentals:language', l), language);
      await page.reload();
      const check = async (label) => {
        await page.waitForTimeout(350); // let it settle
        await page.screenshot({ path: test.info().outputPath(`${name}-${language}-${label}.png`) });
        const cut = await page.evaluate(() => {
          const wide = [...document.querySelectorAll('dialog, .pane-body, button, h1, h2, h3, label, .choice, .tile span, .bit')].filter(
            (e) => e.offsetParent && !e.closest('[inert], .track, .history') && e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).display !== 'inline',
          );
          return [document.documentElement.scrollWidth > innerWidth && 'the page', ...wide.map((e) => `${e.tagName}.${e.className} ${e.textContent}`)].filter(Boolean);
        });
        expect.soft(cut, label).toEqual([]);
      };
      const nav = page.locator('nav button');
      for (const view of ['home', 'units', 'water', 'money']) {
        await nav.and(page.locator(`.${view}`)).click();
        await check(view);
        if (view === 'units') {
          await page.locator('.choice').first().locator('button').last().click();
          for (const tab of [0, 1, 2]) {
            await page.locator('.choice').last().locator('button').nth(tab).click();
            await check(`months-${tab}`);
          }
        }
        if (view === 'water') {
          await page.locator('.to-slips').click();
          await check('slips');
        }
        if (view === 'money') {
          await page.locator('nav .add').click();
          await check('money-add');
          await page.locator('.dialog-top .round').last().click();
          await page.goto('/app/#/history');
          await check('payments');
          await page.goto('/app/#/changes');
          await expect(page.locator('.change').first()).toBeVisible();
          await check('changes');
        }
      }
      await page.locator('nav button').first().click();
      await page.locator('nav .add').click();
      await check('who-paid');
      await page.getByRole('dialog').getByRole('button', { name: /^BA-1B/ }).click();
      await check('payment');
      await page.locator('.dialog-top .round').last().click();
      await nav.and(page.locator('.units')).click();
      await page.locator('.tile[aria-label^="BA-1B,"]').click();
      await check('unit');
      await page.locator('.pane header .round').last().click();
      await page.locator('.month .label').click();
      await check('months');
      await page.locator('.dialog-top .round, .dialog-buttons .btn').last().click();
      await page.locator('.month .round').nth(2).click();
      await check('how-to');
      await page.locator('.questions .item').nth(3).click();
      await check('how-to-shown');
      await page.locator('.how-to .round').last().click();
      await page.locator('.month .round').last().click();
      await check('settings');
      await page.locator('.head .btn').click();
      await check('whats-new');
    });
  }
}
